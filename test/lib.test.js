import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULTS, extractBlData, normalizeLead, decide, parseAge, parseQty, nextDelay, formatAlert, isPriorityState } from '../extension/lib.js';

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
  assert.equal(tree.tier, 'hot'); // GST-verified buyer
  assert.match(decide(byTitle('Seven Chakra Tree'), s).reason, /^old/); // the real one is 4 hrs old
  assert.match(decide(fresh(byTitle('Natural Citrine')), s).reason, /qty 2 < 50/);
  assert.equal(decide(fresh(byTitle('Magnetic Silver Heart')), s).reason, 'no keyword');
  const agate = decide(fresh(byTitle('Black Agate Bead')), s);
  assert.equal(agate.action, 'alert');
  assert.equal(agate.tier, 'match');
});

test('words match whole words only', () => {
  const lead = fresh({ ...byTitle('Black Agate Bead'), desc: 'current stock, different colours' });
  assert.equal(decide(lead, DEFAULTS).action, 'alert'); // "rent" must not hit "current"/"different"
  assert.match(decide({ ...lead, desc: 'for rent' }, DEFAULTS).reason, /rent/);
  assert.match(decide({ ...lead, specs: [['Probable Requirement Type', 'Personal Use']] }, DEFAULTS).reason, /personal use/);
});

test('priority states', () => {
  assert.ok(isPriorityState('Delhi', DEFAULTS));
  assert.ok(isPriorityState('Tamil Nadu', DEFAULTS));
  assert.ok(!isPriorityState('Assam', DEFAULTS));
  assert.ok(!isPriorityState('', DEFAULTS));
});

test('alert text is valid Telegram HTML and carries the key facts', () => {
  const lead = fresh({ ...byTitle('Seven Chakra Tree'), title: 'Tree <300> & beads' });
  const msg = formatAlert(lead, decide(lead, DEFAULTS), DEFAULTS, 'https://seller.indiamart.com/bltxn/?pref=recent');
  assert.match(msg, /Tree &lt;300&gt; &amp; beads/);
  assert.match(msg, /HOT LEAD/);
  assert.match(msg, /Raigad, Maharashtra ⭐/);
  assert.match(msg, /49 requirements/);
  assert.ok(msg.length < 4096);
});

test('Recent tab page: same data format, ages in minutes, nothing stale alerts', () => {
  const recent = extractBlData(readFileSync(new URL('../BuyLeads-recent.html', import.meta.url), 'utf8'));
  assert.equal(recent.landingPage, 'Recent');
  const rl = recent.response.DisplayList.map(normalizeLead);
  assert.equal(rl.length, 20);
  assert.equal(rl[0].ageMin, 25); // "25 mins ago", newest first
  assert.ok(rl.every(l => decide(l, DEFAULTS).action === 'skip'));
});

test('page hook keeps the lead data after the page deletes it', async () => {
  globalThis.window = globalThis;
  globalThis.document = new EventTarget();
  await import('../extension/page-hook.js');
  window.__BL_DATA__ = { response: { DisplayList: [1, 2] } }; // what IndiaMART's inline script does
  delete window.__BL_DATA__; // what the page appears to do after rendering
  let got = '';
  document.addEventListener('blw:data', e => { got = e.detail; }, { once: true });
  document.dispatchEvent(new CustomEvent('blw:get'));
  assert.deepEqual(JSON.parse(got).response.DisplayList, [1, 2]);
});

test('nextDelay keeps profiles on their own staggered slots', () => {
  assert.equal(nextDelay(10, 0, 1_000_000_002_000), 8000);
  assert.equal(nextDelay(10, 5, 1_000_000_002_000), 3000);
  assert.equal(nextDelay(10, 0, 1_000_000_009_000), 11000); // too close to the slot: skip to the next one
  assert.equal(nextDelay(3, 0, 1_000_000_002_000), 8000); // below 10 s is clamped
});
