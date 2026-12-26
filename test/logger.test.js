import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const store = { settings: { logUrl: 'https://script.google.com/x', logName: 'laptop A' } };
globalThis.chrome = {
  runtime: { getManifest: () => ({ version: '1' }) },
  storage: { local: {
    get: async k => structuredClone(Object.fromEntries([k].flat().filter(x => x in store).map(x => [x, store[x]]))),
    set: async o => { Object.assign(store, structuredClone(o)); },
  } },
};
globalThis.setTimeout = () => 1; // flush is called by hand here
let answer = 'nope';
const got = [];
globalThis.fetch = async (_url, o) => { if (answer === 'ok') got.push(...JSON.parse(o.body).rows); return new Response(answer); };
const { log, flush } = await import('../extension/logger.js');

test('rows wait until the sheet confirms them, then are sent once, in order', async () => {
  log('info', 'new lead', 1, 'first');
  await log('error', 'click', 1, 'second', { a: 1 });
  await flush();
  assert.equal(store.outbox.length, 2);
  assert.match(store.logError, /nope/);
  answer = 'ok';
  await flush();
  await flush();
  assert.deepEqual(got.map(r => [r[1], r[5], r[7], r[8]]), [['laptop A', 'new lead', 'first', ''], ['laptop A', 'click', 'second', '{"a":1}']]);
  assert.deepEqual([store.outbox.length, store.logError], [0, '']);
});

test('the sheet script refuses a wrong key and never turns buyer text into a formula', () => {
  const written = [];
  const sheet = { getLastRow: () => 1, getRange: () => ({ setValues: v => written.push(...v) }) };
  const doPost = new Function('ContentService', 'LockService', 'PropertiesService', 'SpreadsheetApp',
    readFileSync(new URL('../logging/Code.gs', import.meta.url), 'utf8').replace("'CHANGE-ME';", "'k';") + '\nreturn doPost;')(
    { createTextOutput: t => t }, { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    { getScriptProperties: () => ({ getProperty: () => null }) }, { getActiveSpreadsheet: () => ({ getSheetByName: () => sheet }) });
  const post = key => doPost({ parameter: { key }, postData: { contents: JSON.stringify({ rows: [[0, 'a', 'b', '1', 'info', 'x', '9', '=IMPORTXML("x")', '']] }) } });
  assert.equal(post('wrong'), 'wrong key');
  assert.equal(post('k'), 'ok');
  assert.equal(written.length, 1);
  assert.equal(written[0][7], '\'=IMPORTXML("x")');
});
