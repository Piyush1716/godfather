import { DEFAULTS, normalizeLead, decide, formatAlert, nextDelay, telegram, esc } from './lib.js';

const BL_URL = 'https://seller.indiamart.com/bltxn/*';
const get = async k => (await chrome.storage.local.get(k))[k];
const settings = async () => ({ ...DEFAULTS, ...(await get('settings')) });

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
chrome.runtime.onInstalled.addListener(() => chrome.alarms.create('heartbeat', { periodInMinutes: 1 }));
chrome.runtime.onStartup.addListener(() => chrome.alarms.create('heartbeat', { periodInMinutes: 1 }));

// Scans are serialised so two tabs can't race on the seen-list and double-alert.
let queue = Promise.resolve();
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type === 'scan' && sender.tab) queue = queue.then(() => onScan(msg, sender.tab)).catch(e => console.error('scan failed', e));
  if (msg.type === 'kick') reloadAll();
});

chrome.alarms.onAlarm.addListener(a => {
  if (a.name === 'heartbeat') heartbeat();
  if (a.name.startsWith('reload:')) reloadTab(+a.name.slice(7));
});

async function onScan({ json, source, diag, visible }, tab) {
  const s = await settings();
  if (!s.enabled) return;
  let data = null, problem = '';
  if (!json) problem = 'no lead data found on the page';
  else {
    try { data = JSON.parse(json); } catch { /* reported below */ }
    if (!data) problem = 'lead data found but could not be read';
  }
  // Counters to learn how often loads come back empty, and whether tab visibility matters.
  const { stats = {}, lastScanAt = 0 } = await chrome.storage.local.get(['stats', 'lastScanAt']);
  const bump = k => { stats[k] = (stats[k] || 0) + 1; };
  if (source === 'push') bump('via_push');
  else { bump(`${problem ? 'empty' : 'ok'}_${visible || '?'}`); if (!problem) bump('via_' + source); }
  await chrome.storage.local.set({ stats, lastPage: { t: Date.now(), url: tab.url, problem, source, visible, count: data?.response?.DisplayList?.length ?? 0, diag } });
  if (problem) {
    // One empty load is common; only warn, and slow down, once nothing has worked for 3 minutes.
    const stale = Date.now() - lastScanAt > 3 * 60_000;
    if (stale) await warn(s, 'nodata', `⚠️ BuyLeads: ${problem} for 3+ minutes.\nPage: ${esc(tab.url)}\nLogged out, or IndiaMART changed the page? Retrying every minute.${diag ? `\nDiagnostics: ${esc(JSON.stringify(diag))}` : ''}`);
    return schedule(tab.id, stale ? 60_000 : nextDelay(s.refreshSec, s.slotSec, Date.now()));
  }
  const list = Array.isArray(data.response?.DisplayList) ? data.response.DisplayList : []; // no new leads is normal, not an error
  if (data.rateLimit?.isActive) {
    const sec = (+data.rateLimit.retryAfterSeconds || 900) + 60;
    await warn(s, 'ratelimit', `⛔ IndiaMART rate limit hit. Pausing ${Math.ceil(sec / 60)} min.`);
    return schedule(tab.id, sec * 1000);
  }

  const now = Date.now();
  const { seen = {}, log = [], warned = {} } = await chrome.storage.local.get(['seen', 'log', 'warned']);
  const firstRun = Object.keys(seen).length === 0;
  for (const raw of list) {
    const lead = normalizeLead(raw);
    if (!lead.id || seen[lead.id]) continue;
    seen[lead.id] = now;
    let d = decide(lead, s);
    // On the very first scan every lead is "new"; only alert those we know are fresh.
    if (d.action === 'alert' && firstRun && lead.ageMin == null) d = { action: 'skip', reason: 'first scan, age unknown' };
    // shortcut: "via" line is for diagnosing data sources; drop it once the source question is settled
    if (d.action === 'alert') d.sent = await telegram(s.tgToken, s.tgChatId, formatAlert(lead, d, s, tab.url) + `\n📡 via ${source}`);
    log.unshift({ t: now, id: lead.id, title: lead.title, age: lead.ageText, qty: lead.qty?.text || '', place: [lead.city, lead.state].filter(Boolean).join(', '), via: source, ...d });
  }
  const ids = Object.keys(seen);
  if (ids.length > 5000) ids.sort((a, b) => seen[a] - seen[b]).slice(0, ids.length - 5000).forEach(id => delete seen[id]);
  await chrome.storage.local.set({ seen, log: log.slice(0, 300), lastScanAt: now, warned: {} });
  if (Object.keys(warned).length) await telegram(s.tgToken, s.tgChatId, '✅ BuyLead Watcher is reading leads again.');
  schedule(tab.id, nextDelay(s.refreshSec, s.slotSec, now));
}

// One Telegram warning per problem per 30 min; cleared by the next healthy scan.
async function warn(s, key, text) {
  const warned = (await get('warned')) || {};
  if (Date.now() - (warned[key] || 0) < 30 * 60_000) return;
  warned[key] = Date.now();
  await chrome.storage.local.set({ warned });
  await telegram(s.tgToken, s.tgChatId, text);
}

const timers = {};
function schedule(tabId, ms) {
  clearTimeout(timers[tabId]);
  chrome.alarms.clear('reload:' + tabId);
  // The worker can be stopped after ~30 s idle, so long waits go through an alarm.
  if (ms > 25_000) chrome.alarms.create('reload:' + tabId, { when: Date.now() + ms });
  else timers[tabId] = setTimeout(() => reloadTab(tabId), ms);
}

async function reloadTab(tabId) {
  try {
    if ((await chrome.tabs.sendMessage(tabId, { type: 'reload' })) === 'busy') schedule(tabId, 5000);
  } catch { /* tab closed or left the BuyLeads page; heartbeat will notice */ }
}

async function reloadAll() {
  for (const t of await chrome.tabs.query({ url: BL_URL })) chrome.tabs.reload(t.id);
}

async function heartbeat() {
  const s = await settings();
  if (!s.enabled) return;
  const idle = Date.now() - ((await get('lastScanAt')) || 0);
  if (idle < 3 * 60_000) return;
  const tabs = await chrome.tabs.query({ url: BL_URL });
  if (!tabs.length) return warn(s, 'notab', '⚠️ No BuyLeads tab is open (closed, or logged out). The watcher is not running.');
  tabs.forEach(t => chrome.tabs.reload(t.id)); // restart a stalled loop
  if (idle > 10 * 60_000) await warn(s, 'stale', '⚠️ No leads read for 10+ minutes. Check the BuyLeads tab and that the PC is awake.');
}
