import { test } from 'node:test';
import assert from 'node:assert/strict';

// Runs the real background.js against a stand-in chrome and Telegram.
const store = { settings: { tgToken: 't', tgChatId: '1' }, seen: { 1: 1 } };
const ev = { addListener() {} };
let onMessage, sent = [], hangAfter = Infinity;
globalThis.chrome = {
  storage: {
    onChanged: ev,
    local: {
      get: async k => structuredClone(Object.fromEntries([k].flat().filter(x => x in store).map(x => [x, store[x]]))),
      set: async o => { Object.assign(store, structuredClone(o)); },
    },
  },
  action: { onClicked: ev, setBadgeText() {}, setBadgeBackgroundColor() {} },
  runtime: { onInstalled: ev, onStartup: ev, onMessage: { addListener: f => { onMessage = f; } } },
  alarms: { onAlarm: ev, create() {}, clear() {} },
  tabs: { sendMessage: async () => 'ok' },
};
globalThis.setTimeout = (real => (f, ms) => real(f, ms).unref())(setTimeout); // a pending reload must not hold the test open
globalThis.fetch = async (_url, o) => {
  if (sent.length >= hangAfter) return new Promise(() => {}); // as if Chrome stopped the worker here
  sent.push(JSON.parse(o.body).text);
  return new Response('{}');
};
await import('../extension/background.js');

const scan = async leads => {
  const DisplayList = leads.map(([id, age, qty = '']) => ({ ETO_OFR_ID: id, ETO_OFR_TITLE: 'Agate', BLDATETIME: age, ETO_OFR_QTY: qty }));
  onMessage({ type: 'scan', source: 'xhr', json: JSON.stringify({ response: { DisplayList } }) }, { tab: { id: 1, url: 'u' } });
  for (let i = 0; i < 20; i++) await new Promise(setImmediate);
};

test('old leads that show up later are logged, not sent; new ones are sent once', async () => {
  await scan([['10', '3 hrs ago'], ['11', ' ( Yesterday ) '], ['12', '1 min ago'], ['12', '1 min ago'], ['13', '']]);
  assert.equal(sent.length, 2); // 12, and 13 whose age is unknown
  assert.equal(store.log.length, 4);
  await scan([['10', '3 hrs ago'], ['12', '2 mins ago']]);
  assert.equal(sent.length, 2);
});

test('a hot lead that is not auto-bought says why', async () => {
  const hot = async id => { sent = []; await scan([[id, '0 sec', '100 piece']]); return sent.find(m => m.includes('HOT LEAD')); };
  store.buyState = { offReason: 'out of credits' };
  assert.match(await hot('30'), /Not auto-buying: auto-buy off \(it stopped itself: out of credits\)/);
  store.settings.autoBuy = true;
  store.buyState = { pausedUntil: Date.now() + 60_000 };
  assert.match(await hot('31'), /Not auto-buying: paused/);
  store.buyState = {};
  sent = [];
  await scan([['32', '0 sec', '100 piece'], ['33', '0 sec', '100 piece']]);
  assert.match(sent.find(m => m.includes('ID 32') && m.includes('HOT')), /clicking Contact Buyer Now/);
  assert.match(sent.find(m => m.includes('ID 33')), /Not auto-buying: already buying another lead/);
  store.settings.autoBuy = false;
});

test('alerts already sent are remembered even if the worker dies mid-batch', async () => {
  sent = [];
  hangAfter = 2;
  await scan([['20', '1 min ago'], ['21', '1 min ago'], ['22', '1 min ago']]);
  assert.deepEqual(['20', '21', '22'].map(id => !!store.seen[id]), [true, true, false]);
});
