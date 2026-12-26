import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULTS, extractBlData, normalizeLead, decide, parseAge, parseQty, nextDelay, formatAlert, formatHealth, telegram, whatsapp, seal, unseal } from '../extension/lib.js';

// Fixture: the BuyLeads page saved from the real account (Relevant tab, 5 Dec 2026).
const html = readFileSync(new URL('../BuyLeads.html', import.meta.url), 'utf8');
const data = extractBlData(html);
const leads = data.response.DisplayList.map(normalizeLead);
const byTitle = t => leads.find(l => l.title.startsWith(t));
// Its real ID ends in 99 (a catalog view, always ignored), so the tier tests use it with an ordinary ID.
const tree = () => ({ ...byTitle('Seven Chakra Tree'), id: '155700000001' });
const fresh = l => ({ ...l, ageMin: 2, ageText: '2 mins ago' });

test('extracts the embedded lead data from the saved page', () => {
  assert.equal(data.rateLimit.isActive, false);
  assert.equal(leads.length, 20);
  assert.ok(leads.every(l => /^\d+$/.test(l.id)));
});

test('quantity comes from the enrichment info, since ETO_OFR_QTY is blank', () => {
  assert.equal(byTitle('Alum Crystals').qty.text, '1000 kg');
  assert.equal(byTitle('Alum Crystals').qty.pieces, null);
  assert.equal(byTitle('Natural Citrine').qty.pieces, 2);
});

test('parseAge', () => {
  assert.equal(parseAge('3 hrs ago'), 180);
  assert.equal(parseAge('1 hr ago'), 60);
  assert.equal(parseAge('5 mins ago'), 5);
  assert.equal(parseAge(' ( Yesterday ) '), 1440);
  assert.equal(parseAge('Just now'), 0);
  assert.equal(parseAge('05 Dec'), null);
});

test('parseQty', () => {
  assert.equal(parseQty('50 piece').pieces, 50);
  assert.equal(parseQty('1,200 Pcs').pieces, 1200);
  assert.equal(parseQty('2 dozen').pieces, 24);
  assert.equal(parseQty('1000 kg').pieces, null);
  assert.equal(parseQty(''), null);
});

test('decisions on real leads', () => {
  const s = DEFAULTS;
  assert.match(decide(fresh(byTitle('Alum Crystals')), s).reason, /alum/); // ammonium alum chemical, mis-filed as crystal
  const treeD = decide(fresh(tree()), s);
  assert.equal(treeD.action, 'alert');
  assert.equal(treeD.tier, 'medium'); // GST alone no longer makes it hot
  const qty = q => fresh({ ...byTitle('Black Agate Bead'), qty: parseQty(q) });
  assert.equal(decide(qty('50 pcs'), s).tier, 'hot');
  assert.equal(decide(qty('49 pcs'), s).tier, 'low');
  assert.equal(decide({ ...qty('500 pcs'), countryIso: 'US' }, s).reason, 'international lead'); // India only
  assert.match(decide(tree(), s).reason, /^old/); // the real one is 4 hrs old
  assert.match(decide(fresh(byTitle('Natural Citrine')), s).reason, /qty 2 < 50/);
  const silver = decide(fresh(byTitle('Magnetic Silver Heart')), s);
  assert.equal(silver.reason, 'no keyword');
  assert.equal(silver.tier, 'low'); // skipped leads are still sent, as LOW
  const agate = decide(fresh(byTitle('Black Agate Bead')), s);
  assert.equal(agate.action, 'alert');
  assert.equal(agate.tier, 'medium');
});

test('each tier has its own alert header; LOW shows why', () => {
  const head = l => formatAlert(l, decide(l, DEFAULTS), DEFAULTS).split('\n')[0];
  assert.match(head(fresh({ ...tree(), qty: parseQty('60 pcs') })), /^<b>HOT LEAD<\/b> · <i>qty 60/);
  assert.equal(head(fresh(byTitle('Black Agate Bead'))), '<b>MEDIUM LEAD</b>');
  assert.equal(head(fresh(byTitle('Magnetic Silver Heart'))), '<b>LOW LEAD</b> · <i>no keyword</i>');
  assert.match(formatAlert(fresh(byTitle('Magnetic Silver Heart')), { tier: 'low', reason: 'no keyword' }, DEFAULTS), /No keyword match/);
});

test('words match whole words only', () => {
  const lead = fresh({ ...byTitle('Black Agate Bead'), desc: 'current stock, different colours' });
  assert.equal(decide(lead, DEFAULTS).action, 'alert'); // "rent" must not hit "current"/"different"
  assert.match(decide({ ...lead, desc: 'for rent' }, DEFAULTS).reason, /rent/);
  assert.match(decide({ ...lead, specs: [['Probable Requirement Type', 'Personal Use']] }, DEFAULTS).reason, /personal use/);
});

test('alert text is valid Telegram HTML and carries the key facts', () => {
  const lead = fresh({ ...tree(), title: 'Tree <300> & beads', qty: parseQty('100 pcs') });
  const msg = formatAlert(lead, decide(lead, DEFAULTS), DEFAULTS, 'https://seller.indiamart.com/bltxn/?pref=recent');
  assert.match(msg, /Tree &lt;300&gt; &amp; beads/);
  assert.match(msg, /HOT LEAD/);
  assert.doesNotMatch(msg, /Location|Verified|Buyer:|Raigad/);
  assert.doesNotMatch(msg, /\p{Extended_Pictographic}/u);
  // Every tag opened is closed, or Telegram rejects the whole message.
  for (const t of ['b', 'i', 'u', 'code', 'blockquote', 'a']) {
    assert.equal(msg.split(`<${t}>`).length + msg.split(`<${t} `).length - 2, msg.split(`</${t}>`).length - 1, t);
  }
  assert.ok(msg.length < 4096);
});

test('health message is short and counts the window', () => {
  const now = 10 * 3600_000;
  const log = [{ t: now - 5 * 60_000, action: 'alert', tier: 'hot' }, { t: now - 6 * 60_000, action: 'alert', tier: 'medium' },
    { t: now - 50 * 60_000, action: 'skip', tier: 'low' }, { t: now - 90 * 60_000, action: 'alert' }];
  const msg = formatHealth(log, now - 60 * 60_000, now - 30_000, now);
  assert.match(msg, /last 60 min: <code>3<\/code> new leads \(hot <code>1<\/code>, medium <code>1<\/code>, low <code>1<\/code>\) · page read just now/);
});

test('Recent tab page: same data format, ages in minutes, nothing stale alerts', () => {
  const recent = extractBlData(readFileSync(new URL('../BuyLeads-recent.html', import.meta.url), 'utf8'));
  assert.equal(recent.landingPage, 'Recent');
  const rl = recent.response.DisplayList.map(normalizeLead);
  assert.equal(rl.length, 20);
  assert.equal(rl[0].ageMin, 25); // "25 mins ago", newest first
  assert.ok(rl.every(l => decide(l, DEFAULTS).action !== 'alert'));
});

test('page hook captures leads from page data, fetched lists and live pushes', async () => {
  const lead = { ETO_OFR_ID: '42', ETO_OFR_TITLE: 'Agate slices' };
  globalThis.window = globalThis;
  globalThis.document = new EventTarget();
  globalThis.location = { href: 'https://seller.indiamart.com/bltxn/?pref=recent' };
  globalThis.fetch = async () => new Response(JSON.stringify({ Response: { Data: { DisplayList: [lead] } } }));
  let channel; // stand-in for IndiaMART's push channel
  globalThis.BroadcastChannel = class { constructor(name) { assert.equal(name, 'WebSocketChannel'); channel = this; } };
  globalThis.Document = class { get visibilityState() { return 'hidden'; } get hidden() { return true; } };
  globalThis.XMLHttpRequest = class extends EventTarget { open() {} send() {} }; // stand-in, used by the auto-buy test below
  const got = [];
  document.addEventListener('blw:data', e => got.push(JSON.parse(e.detail)));
  await import('../extension/page-hook.js');
  const doc = new Document(); // a background tab, as IndiaMART's code would see it
  assert.equal(doc.visibilityState, 'visible');
  assert.equal(doc.hidden, false);

  window.__BL_DATA__ = { response: { DisplayList: [lead] } }; // inline page data, before content.js is ready
  delete window.__BL_DATA__;
  assert.equal(got.length, 0); // held until content.js says ready
  document.dispatchEvent(new CustomEvent('blw:ready'));
  await fetch('/blreact/getBLDisplayData');
  await new Promise(r => setTimeout(r, 20));
  channel.onmessage({ data: '<message><body>{&quot;DisplayList&quot;:[{&quot;ETO_OFR_ID&quot;:&quot;42&quot;}]}</body></message>' });
  channel.onmessage({ data: '<presence/>' }); // unrelated chat traffic is ignored

  assert.deepEqual(got.map(g => g.source), ['page', 'fetch', 'push']);
  assert.ok(got.every(g => JSON.parse(g.json).response.DisplayList[0].ETO_OFR_ID === '42'));
  assert.equal(typeof globalThis.data, 'undefined'); // nothing leaks into the page's globals
});

test('nextDelay keeps profiles on their own staggered slots', () => {
  assert.equal(nextDelay(10, 0, 1_000_000_002_000), 8000);
  assert.equal(nextDelay(10, 5, 1_000_000_002_000), 3000);
  assert.equal(nextDelay(10, 0, 1_000_000_009_000), 11000); // too close to the slot: skip to the next one
  assert.equal(nextDelay(3, 0, 1_000_000_002_000), 8000); // below 10 s is clamped
});

import { isNewer } from '../extension/lib.js';
test('version compare is numeric', () => {
  assert.equal(isNewer('0.2.10', '0.2.9'), true);
  assert.equal(isNewer('0.3', '0.2.9'), true);
  assert.equal(isNewer('0.2.2', '0.2.2'), false);
  assert.equal(isNewer('0.2.1', '0.2.2'), false);
});

import { buyBlock, parseBuyText, readBuyReply, pickContact, formatBuy } from '../extension/lib.js';

test('"This might just be a catalog view" leads (ID ends in 99) are ignored', () => {
  const recent = extractBlData(readFileSync(new URL('../BuyLeads-recent.html', import.meta.url), 'utf8'));
  const rl = recent.response.DisplayList.map(normalizeLead);
  const catalog = rl.find(l => l.title === 'super dhanyog bracelet'); // shown with that label on the saved page
  assert.equal(catalog.id, '5122170727799');
  assert.equal(decide(fresh(catalog), DEFAULTS).action, 'ignore');
  assert.equal(decide(fresh({ ...byTitle('Black Agate Bead'), id: '155745704499' }), DEFAULTS).action, 'ignore'); // even a perfect match
  assert.notEqual(decide(fresh(byTitle('Black Agate Bead')), DEFAULTS).action, 'ignore');
  const log = [{ t: 2, action: 'ignore' }, { t: 2, action: 'skip', tier: 'low' }];
  assert.match(formatHealth(log, 1, 2, 2), /<code>1<\/code> new leads/); // not counted as a lead
});

test('auto-buy only clicks allowed, fresh leads, under the cap, when on', () => {
  const on = { ...DEFAULTS, autoBuy: true };
  const hot = fresh({ ...byTitle('Black Agate Bead'), qty: parseQty('500 pcs') });
  const med = fresh(byTitle('Black Agate Bead'));
  const st = { count: 0 }, now = 1000;
  assert.equal(buyBlock(hot, decide(hot, DEFAULTS), DEFAULTS, st, now), 'auto-buy off'); // off by default
  assert.equal(buyBlock(hot, decide(hot, on), on, st, now), '');
  assert.equal(buyBlock(med, decide(med, on), on, st, now), 'medium leads are not bought');
  assert.equal(buyBlock(med, decide(med, on), { ...on, buyMedium: true }, st, now), '');
  const low = fresh(byTitle('Magnetic Silver Heart'));
  assert.notEqual(buyBlock(low, decide(low, on), { ...on, buyMedium: true }, st, now), '');
  assert.equal(buyBlock({ ...hot, ageMin: null }, decide(hot, on), on, st, now), 'age unknown');
  assert.equal(buyBlock(hot, decide(hot, on), on, { count: 5 }, now), 'daily limit reached');
  assert.equal(buyBlock(hot, decide(hot, on), on, { count: 0, pausedUntil: now + 1 }, now), 'paused');
});

test("IndiaMART's purchase answers are read the way its page reads them", () => {
  assert.equal(readBuyReply(200, { Flag: 1, Status: 'Success' }).result, 'bought');
  assert.equal(readBuyReply(200, { Flag: '1', Status: 'Success' }).result, 'bought');
  assert.equal(readBuyReply(200, { Flag: 3 }).result, 'nocredit');
  assert.deepEqual(readBuyReply(200, { Flag: 2, Status: 'This lead is no longer available' }), { result: 'missed', msg: 'This lead is no longer available' });
  assert.equal(readBuyReply(200, { Flag: 1, Status: 'FAILURE' }).result, 'error'); // never "bought" unless Status is Success
  assert.equal(readBuyReply(429, { CODE: 429 }).result, 'limit');
  assert.equal(readBuyReply(200, { code: '429' }).result, 'limit');
  assert.equal(readBuyReply(200, { status: 401 }).result, 'loggedout');
  assert.equal(readBuyReply(500, null).result, 'error');
  assert.equal(readBuyReply(200, null).result, 'error');
  assert.equal(readBuyReply(200, { hello: 1 }).result, 'unknown');
  assert.equal(readBuyReply(200, parseBuyText('{"Flag":1,"Status":"Success"}#99#x')).result, 'bought');
  assert.equal(readBuyReply(200, parseBuyText('401')).result, 'loggedout');
  assert.equal(parseBuyText('<html>'), null);
});

test('BOUGHT message shows whatever buyer details the reply holds', () => {
  const reply = { Flag: 1, Status: 'Success', DATA: { GLUSR_USR_FIRSTNAME: 'Ravi', GLUSR_USR_COMPANYNAME: 'Ravi Gems', GLUSR_USR_PH_MOBILE: '98765 43210', GLUSR_USR_EMAIL: 'r@x.in', PRIME_MCAT_NAME: 'Agate' } };
  const c = pickContact(reply);
  assert.deepEqual(c.contact.map(([, v]) => v), ['Ravi', 'Ravi Gems', '98765 43210', 'r@x.in']);
  assert.equal(c.phone, '919876543210');
  const lead = fresh(byTitle('Black Agate Bead'));
  const msg = formatBuy(lead, { result: 'bought', ...c }, DEFAULTS, 2);
  assert.match(msg, /^<b>BOUGHT<\/b>/);
  assert.match(msg, /wa\.me\/919876543210/);
  assert.match(msg, /Used today: 2\/5/);
  assert.match(formatBuy(lead, { result: 'failed', msg: 'button <x>' }, DEFAULTS, 0), /^<b>NOT BOUGHT<\/b>[\s\S]*button &lt;x&gt;/);
});

test('page hook clicks the right button and passes on the purchase answer', async () => {
  let clicks = 0;
  const button = { disabled: false, click: () => clicks++ };
  document.querySelector = sel => (sel === 'button[data-lead-id="42"]' ? button : null);
  document.querySelectorAll = () => [];
  globalThis.CSS = { escape: s => s };
  globalThis.localStorage = Object.create({ getItem(k) { return this[k]; } });
  const ask = id => new Promise(ok => {
    document.addEventListener('blw:buyclick', e => ok(JSON.parse(e.detail)), { once: true });
    document.dispatchEvent(new CustomEvent('blw:buy', { detail: JSON.stringify({ id, title: 'Agate slices' }) }));
  });
  assert.deepEqual(await ask('42'), { ok: true, how: 'id' });
  assert.equal(clicks, 1);
  localStorage['buylead:contactBuyNow:retryAt:7'] = String(Date.now() + 60_000); // IndiaMART's own purchase block
  assert.equal((await ask('42')).error, 'locked');
  assert.equal(clicks, 1);

  const replies = [];
  document.addEventListener('blw:buyreply', e => replies.push(JSON.parse(e.detail)));
  const x = new XMLHttpRequest();
  x.open('POST', 'https://seller.indiamart.com/blreact/contactBuyNow');
  Object.assign(x, { status: 200, responseText: '{"Flag":1,"Status":"Success"}' });
  x.send('glusrId=7&ofrid=42&action=purchase');
  x.dispatchEvent(new Event('loadend'));
  assert.deepEqual(replies, [{ ofrid: '42', status: 200, text: '{"Flag":1,"Status":"Success"}' }]);
});

test('WhatsApp: off when blank, plain text with *bold*, errors returned', async () => {
  const s = { waUrl: 'https://x.green-api.com/', waId: '1', waToken: 't', waChatId: '+91 98765-43210' };
  const real = globalThis.fetch;
  let call;
  globalThis.fetch = async (url, o) => { call = { url, ...JSON.parse(o.body) }; return new Response('{}'); };
  try {
    assert.equal(await whatsapp({}, 'x'), '');
    assert.equal(await whatsapp({ ...s, waToken: '' }, 'x'), 'fill all four WhatsApp fields');
    assert.equal(call, undefined);
    assert.equal(await whatsapp(s, '<b><u>A &amp; B</u></b>\n<i>ok</i> <a href="https://wa.me/91"><b>WhatsApp the buyer</b></a>'), '');
    assert.deepEqual(call, { url: 'https://x.green-api.com/waInstance1/sendMessage/t', chatId: '919876543210@c.us', message: '*A & B*\n_ok_ *WhatsApp the buyer*: https://wa.me/91' });
    globalThis.fetch = async () => new Response('bad token', { status: 401 });
    assert.equal(await whatsapp(s, 'x'), 'HTTP 401 bad token');
  } finally {
    globalThis.fetch = real;
  }
});

test('sealed settings open only with the right password', async () => {
  const sealed = await seal({ tgToken: 'abc' }, 'right');
  assert.deepEqual(await unseal(sealed, 'right'), { tgToken: 'abc' });
  await assert.rejects(unseal(sealed, 'wrong'));
});

test('Telegram: a message that gets no answer is given up after 10 s', async () => {
  const { fetch } = globalThis, { timeout } = AbortSignal;
  let ms;
  AbortSignal.timeout = n => { ms = n; return AbortSignal.abort(); };
  globalThis.fetch = async (_url, o) => { o.signal.throwIfAborted(); return new Response('{}'); };
  try {
    assert.equal(await telegram('t', '1', 'x'), 'could not reach Telegram');
    assert.equal(ms, 10_000);
  } finally {
    globalThis.fetch = fetch;
    AbortSignal.timeout = timeout;
  }
});
