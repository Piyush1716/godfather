import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULTS, extractBlData, normalizeLead, decide, parseAge, parseQty, nextDelay, formatAlert, formatHealth } from '../extension/lib.js';

// Fixture: the BuyLeads page saved from the real account (Relevant tab, 5 Dec 2026).
const html = readFileSync(new URL('../BuyLeads.html', import.meta.url), 'utf8');
const data = extractBlData(html);
const leads = data.response.DisplayList.map(normalizeLead);
const byTitle = t => leads.find(l => l.title.startsWith(t));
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
  const tree = decide(fresh(byTitle('Seven Chakra Tree')), s);
  assert.equal(tree.action, 'alert');
  assert.equal(tree.tier, 'medium'); // GST alone no longer makes it hot
  const qty = q => fresh({ ...byTitle('Black Agate Bead'), qty: parseQty(q) });
  assert.equal(decide(qty('50 pcs'), s).tier, 'hot');
  assert.equal(decide(qty('49 pcs'), s).tier, 'low');
  assert.equal(decide({ ...qty('500 pcs'), countryIso: 'US' }, s).reason, 'international lead'); // India only
  assert.match(decide(byTitle('Seven Chakra Tree'), s).reason, /^old/); // the real one is 4 hrs old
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
  assert.match(head(fresh({ ...byTitle('Seven Chakra Tree'), qty: parseQty('60 pcs') })), /^<b>HOT LEAD<\/b> · <i>qty 60/);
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
  const lead = fresh({ ...byTitle('Seven Chakra Tree'), title: 'Tree <300> & beads', qty: parseQty('100 pcs') });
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
  assert.ok(rl.every(l => decide(l, DEFAULTS).action === 'skip'));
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
