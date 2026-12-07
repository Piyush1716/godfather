import { DEFAULTS, normalizeLead, decide, formatAlert, formatHealth, nextDelay, telegram, esc, UPDATE_REPO, isNewer } from './lib.js';

const BL_URL = 'https://seller.indiamart.com/bltxn/*';
const get = async k => (await chrome.storage.local.get(k))[k];
const settings = async () => ({ ...DEFAULTS, ...(await get('settings')) });

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create('heartbeat', { periodInMinutes: 1 });
  reloadAll(); // after an update the open BuyLeads tabs still run the old page scripts
});
chrome.runtime.onStartup.addListener(() => chrome.alarms.create('heartbeat', { periodInMinutes: 1 }));

// Scans are serialised so two tabs can't race on the seen-list and double-alert.
let queue = Promise.resolve();
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type === 'scan' && sender.tab) queue = queue.then(() => onScan(msg, sender.tab)).catch(e => console.error('scan failed', e));
  if (msg.type === 'kick') reloadAll();
});

chrome.alarms.onAlarm.addListener(a => {
  if (a.name === 'heartbeat') { heartbeat(); checkUpdate(); }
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
    if (stale) await warn(s, 'nodata', `<b>WARNING:</b> ${esc(problem)} for 3+ min. <i>Logged out? Retrying every minute.</i>`);
    return schedule(tab.id, stale ? 60_000 : nextDelay(s.refreshSec, s.slotSec, Date.now()));
  }
  const list = Array.isArray(data.response?.DisplayList) ? data.response.DisplayList : []; // no new leads is normal, not an error
  if (data.rateLimit?.isActive) {
    const sec = (+data.rateLimit.retryAfterSeconds || 900) + 60;
    await warn(s, 'ratelimit', `<b>RATE LIMIT:</b> IndiaMART blocked reloads. Pausing <code>${Math.ceil(sec / 60)} min</code>.`);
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
    if (d.action === 'alert') {
      d.sendError = await telegram(s.tgToken, s.tgLeadChatId || s.tgChatId, formatAlert(lead, d, s, tab.url) + `\n<i>via ${source}</i>`);
      d.sent = !d.sendError;
    }
    log.unshift({ t: now, id: lead.id, title: lead.title, age: lead.ageText, qty: lead.qty?.text || '', place: [lead.city, lead.state].filter(Boolean).join(', '), via: source, ...d });
  }
  const ids = Object.keys(seen);
  if (ids.length > 5000) ids.sort((a, b) => seen[a] - seen[b]).slice(0, ids.length - 5000).forEach(id => delete seen[id]);
  await chrome.storage.local.set({ seen, log: log.slice(0, 300), lastScanAt: now, warned: {} });
  if (Object.keys(warned).length) await telegram(s.tgToken, s.tgChatId, '<b>RECOVERED:</b> reading leads again.');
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

// Every 6 h: is there a newer version in the public repo? Telegram says so once per version.
async function checkUpdate() {
  const { updateCheckAt = 0, updateTold } = await chrome.storage.local.get(['updateCheckAt', 'updateTold']);
  if (Date.now() - updateCheckAt < 6 * 3600_000) return;
  await chrome.storage.local.set({ updateCheckAt: Date.now() });
  try {
    const r = await fetch(`https://raw.githubusercontent.com/${UPDATE_REPO}/main/extension/manifest.json`, { cache: 'no-store' });
    const latest = String((await r.json()).version);
    const mine = chrome.runtime.getManifest().version;
    if (!isNewer(latest, mine)) return;
    chrome.action.setBadgeText({ text: 'NEW' });
    await chrome.storage.local.set({ updateAvailable: latest });
    if (updateTold === latest) return;
    await chrome.storage.local.set({ updateTold: latest });
    const s = await settings();
    await telegram(s.tgToken, s.tgChatId, `<b>UPDATE:</b> BuyLead Watcher ${esc(latest)} is ready (you have ${esc(mine)}).\n`
      + `1. Double-click <b>Update BuyLead Watcher</b> on your Desktop <i>(lost it? open <a href="https://github.com/${UPDATE_REPO}/blob/main/BuyLeadWatcher-Setup.bat">this page</a> and click the ↓ download button)</i>.\n`
      + `2. Open the watcher settings in Chrome and click <b>Reload</b>.`);
  } catch { /* offline or repo unreachable: try again next time */ }
}

async function heartbeat() {
  const s = await settings();
  if (!s.enabled) return;
  const now = Date.now();
  const { lastScanAt = 0, lastHealthAt = 0, log = [] } = await chrome.storage.local.get(['lastScanAt', 'lastHealthAt', 'log']);
  const idle = now - lastScanAt;
  if (idle < 3 * 60_000) {
    if (!s.healthMin) return;
    // The first healthy check only starts the clock, so installing or restarting doesn't send a ping.
    if (!lastHealthAt) return chrome.storage.local.set({ lastHealthAt: now });
    if (now - lastHealthAt < s.healthMin * 60_000) return;
    await chrome.storage.local.set({ lastHealthAt: now });
    return telegram(s.tgToken, s.tgChatId, formatHealth(log, lastHealthAt, lastScanAt, now));
  }
  const tabs = await chrome.tabs.query({ url: BL_URL });
  if (!tabs.length) return warn(s, 'notab', '<b>STOPPED:</b> no BuyLeads tab open <i>(closed or logged out)</i>.');
  tabs.forEach(t => chrome.tabs.reload(t.id)); // restart a stalled loop
  if (idle > 10 * 60_000) await warn(s, 'stale', '<b>STALLED:</b> no page read for 10+ min. <i>Check the BuyLeads tab and that the PC is awake.</i>');
}
