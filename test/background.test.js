import { test } from 'node:test';
import assert from 'node:assert/strict';

// Runs the real background.js against a stand-in chrome and Telegram.
const store = { settings: { tgToken: 't', tgChatId: '1' }, seen: { 1: 1 } };
const ev = { addListener() {} };
let onMessage, sent = [], waSent = [], hangAfter = Infinity, clicks = [], reloads = 0;
let tgGate = null, waGate = null; // set to a promise to make that service not answer until it resolves
// Stand-in for the profile lock helper; `claims` holds what other profiles already claimed.
let helperOn = false;
const claims = new Set();
const connectNative = () => {
  if (!helperOn) throw new Error('host not found');
  let reply, gone;
  return {
    onMessage: { addListener: f => { reply = f; } },
    onDisconnect: { addListener: f => { gone = f; } },
    postMessage: ({ id, op, key }) => queueMicrotask(() => {
      if (!helperOn) return gone();
      reply(op === 'claim' ? { id, ok: !claims.has(key) && !!claims.add(key) } : { id, ok: true, n: [...claims].filter(k => k.startsWith(key)).length });
    }),
  };
};
globalThis.chrome = {
  storage: {
    onChanged: ev,
    local: {
      get: async k => structuredClone(Object.fromEntries([k].flat().filter(x => x in store).map(x => [x, store[x]]))),
      set: async o => { Object.assign(store, structuredClone(o)); },
    },
  },
  action: { onClicked: ev, setBadgeText() {}, setBadgeBackgroundColor() {} },
  runtime: { getManifest: () => ({ version: '1' }), onInstalled: ev, onStartup: ev, onMessage: { addListener: f => { onMessage = f; } }, connectNative },
  alarms: { onAlarm: ev, create() {}, clear() { reloads++; } }, // schedule() clears the old alarm first
  tabs: { sendMessage: async (_tab, m) => { if (m.type === 'buy') clicks.push(m.id); return 'ok'; } },
};
globalThis.setTimeout = (real => (f, ms) => real(f, ms).unref())(setTimeout); // a pending reload must not hold the test open
globalThis.fetch = async (url, o) => {
  if (url.includes('/waInstance')) { await waGate; waSent.push(JSON.parse(o.body)); return new Response('{}'); }
  await tgGate;
  if (sent.length >= hangAfter) return new Promise(() => {}); // as if Chrome stopped the worker here
  sent.push(JSON.parse(o.body).text);
  return new Response('{}');
};
await import('../extension/background.js');

const scan = async leads => {
  const DisplayList = leads.map(([id, age, qty = '']) => ({ ETO_OFR_ID: id, ETO_OFR_TITLE: 'Agate', BLDATETIME: age, ETO_OFR_QTY: qty }));
  onMessage({ type: 'scan', source: 'xhr', json: JSON.stringify({ response: { DisplayList } }) }, { tab: { id: 1, url: 'u' } });
  for (let i = 0; i < 60; i++) await new Promise(setImmediate);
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

test('several profiles: the first to claim a lead alerts and buys it; the daily count is shared', async () => {
  hangAfter = Infinity;
  helperOn = true;
  store.settings.autoBuy = true;
  store.buyState = {};
  sent = [];
  clicks = []; // earlier tests clicked lead 32
  claims.add('msg_50').add('buy_50'); // another profile saw lead 50 first
  await scan([['50', '0 sec', '100 piece']]);
  assert.deepEqual([sent.length, clicks.length], [0, 0]);
  assert.equal(store.log[0].dup, true);

  await scan([['51', '0 sec', '100 piece']]);
  assert.match(sent[0], /ID 51[\s\S]*clicking Contact Buyer Now/);
  assert.deepEqual(clicks, ['51']);
  assert.ok(claims.has('buy_51') && claims.has('msg_51'));

  const day = new Date().toLocaleDateString('en-CA');
  for (let i = 0; i < 5; i++) claims.add(`spent_${day}_x${i}`); // other profiles bought 5 today: the cap
  sent = [];
  await scan([['52', '0 sec', '100 piece']]);
  assert.match(sent[0], /Not auto-buying: daily limit reached/);
  assert.deepEqual(clicks, ['51']);

  helperOn = false; // helper gone after it worked: don't buy blind
  sent = [];
  await scan([['53', '0 sec', '100 piece']]);
  assert.match(sent.find(m => m.includes('ID 53')), /lock helper is not answering/);
  assert.ok(sent.some(m => m.includes('AUTO-BUY PAUSED')));
  assert.deepEqual(clicks, ['51']);
  store.settings.autoBuy = false;
});

test('clicks with no answer count toward the daily limit and never switch auto-buy off', async () => {
  claims.clear(); // earlier tests left shared purchases behind
  Object.assign(store, { buyState: {}, buys: [], seen: { old: 1 } });
  Object.assign(store.settings, { autoBuy: true, buyDailyCap: 10, waUrl: 'https://x.green-api.com', waId: '1', waToken: 't', waChatId: '123@g.us' });
  waSent = [];
  helperOn = true;
  store.lockSeen = false;
  chrome.tabs.sendMessage = async (_tab, m) => (m.type === 'buy' ? { ok: true, how: 'id' } : 'ok');
  const real = globalThis.setTimeout;
  globalThis.setTimeout = (f, ms) => real(f, ms === 20_000 ? 0 : ms); // don't wait out the reply timeout
  for (const id of ['90', '91', '92', '93']) {
    await scan([[id, '1 min ago', '500 piece']]);
    await new Promise(r => real(r, 20));
  }
  globalThis.setTimeout = real;
  assert.deepEqual(store.buys.map(b => b.result), Array(4).fill('unconfirmed'));
  assert.equal(store.settings.autoBuy, true);
  assert.equal(store.buyState.count, 4);
  assert.equal(waSent.length, 4); // one per bought lead, none for plain alerts
  assert.equal(waSent[0].chatId, '123@g.us');
  assert.match(waSent[0].message, /^\*CLICKED, NOT CONFIRMED\*/);
});

test('a stuck Telegram or WhatsApp never delays a click or the next page reload', async () => {
  const buyNow = async (_tab, m) => {
    if (m.type !== 'buy') return 'ok';
    clicks.push(m.id);
    queueMicrotask(() => onMessage({ type: 'buyreply', ofrid: m.id, status: 200, text: '{"Flag":1,"Status":"Success"}' }, { tab: { id: 1 } }));
    return { ok: true, how: 'id' };
  };
  chrome.tabs.sendMessage = buyNow;
  claims.clear();
  Object.assign(store, { buyState: {}, buys: [], log: [] });
  for (const [service, block] of [['telegram', p => { tgGate = p; }], ['whatsapp', p => { waGate = p; }]]) {
    const n = service === 'telegram' ? 70 : 80;
    let release;
    block(new Promise(ok => { release = ok; }));
    sent = []; waSent = []; clicks = []; reloads = 0;
    await scan([[`${n}`, '1 min ago', '5 piece'], [`${n + 1}`, '1 min ago', '100 piece']]); // an alert and a purchase report get stuck
    await scan([[`${n + 2}`, '1 min ago', '100 piece']]);
    assert.deepEqual(clicks, [`${n + 1}`, `${n + 2}`], service);
    assert.equal(reloads, 2, service);
    assert.equal(waSent.length, 0, service);
    block(null);
    release();
    for (let i = 0; i < 100; i++) await new Promise(setImmediate);
    assert.equal(waSent.length, 2, service); // nothing is lost, only later
    assert.equal(sent.filter(m => m.includes('BOUGHT')).length, 2, service);
    assert.ok(store.log.filter(e => +e.id >= n && +e.id <= n + 2).every(e => e.sent === true), service);
  }
  assert.equal(store.buyState.count, 4);
  assert.equal(store.buyState.rawSent, true);
});

// Last: it leaves the message queue hanging on purpose.
test('leads are saved before their alerts go out, so a worker that dies mid-batch never sends them twice', async () => {
  sent = [];
  hangAfter = 2;
  await scan([['20', '1 min ago'], ['21', '1 min ago'], ['22', '1 min ago']]);
  assert.deepEqual(['20', '21', '22'].map(id => !!store.seen[id]), [true, true, true]);
  assert.equal(sent.length, 2);
});
