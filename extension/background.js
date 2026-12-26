import { DEFAULTS, normalizeLead, decide, formatAlert, formatHealth, nextDelay, telegram, esc, UPDATE_REPO, isNewer, buyBlock, parseBuyText, readBuyReply, pickContact, formatBuy, whatsapp } from './lib.js';
import { log as record, flush } from './logger.js';

const BL_URL = 'https://seller.indiamart.com/bltxn/*';
const get = async k => (await chrome.storage.local.get(k))[k];
const settings = async () => ({ ...DEFAULTS, ...(await get('settings')) });
const crash = (where, e) => record('error', 'code error', '', `${where}: ${e?.message || e}`, { stack: String(e?.stack || '').slice(0, 2000) });
globalThis.addEventListener?.('error', e => crash('background', e.error || e.message));
globalThis.addEventListener?.('unhandledrejection', e => crash('background', e.reason));
// Every Telegram message goes through here, so a failed one is always in the log.
async function send(s, chatId, html) {
  const error = await telegram(s.tgToken, chatId, html);
  if (error) record('error', 'telegram failed', '', error, { text: html.slice(0, 500) });
  return error;
}
// Messages go out one by one in the background. Reading and buying leads must never wait for Telegram or WhatsApp.
let outgoing = Promise.resolve();
const later = job => { outgoing = outgoing.then(job).catch(e => crash('message', e)); };
// One change to the decisions table at a time: scans add rows while the background marks earlier ones as sent.
let logChain = Promise.resolve();
const editLog = change => {
  logChain = logChain.then(async () => chrome.storage.local.set({ log: change((await get('log')) || []).slice(0, 300) })).catch(e => crash('decisions table', e));
};

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
chrome.runtime.onInstalled.addListener(d => {
  record('info', 'extension', '', d?.reason === 'update' ? 'updated or reloaded' : d?.reason || 'installed');
  chrome.alarms.create('heartbeat', { periodInMinutes: 1 });
  reloadAll(); // after an update the open BuyLeads tabs still run the old page scripts
  refreshBadge();
});
chrome.runtime.onStartup.addListener(() => { record('info', 'extension', '', 'Chrome started'); chrome.alarms.create('heartbeat', { periodInMinutes: 1 }); refreshBadge(); });
chrome.storage.onChanged.addListener(ch => { if (ch.settings || ch.buyState || ch.updateAvailable) refreshBadge(); });
chrome.storage.onChanged.addListener(ch => { if (ch.settings) logSettings(ch.settings.oldValue, ch.settings.newValue); });

// Which settings changed, whoever changed them. Secrets are named, never shown.
function logSettings(before, after) {
  const a = { ...DEFAULTS, ...before }, b = { ...DEFAULTS, ...after }, changed = {};
  for (const k in b) {
    if (JSON.stringify(a[k]) === JSON.stringify(b[k])) continue;
    changed[k] = /token|logUrl/i.test(k) ? '(changed)' : [a[k], b[k]];
  }
  if (Object.keys(changed).length) record('info', 'settings changed', '', Object.keys(changed).join(', '), changed);
}

// Scans are serialised so two tabs can't race on the seen-list and double-alert (or double-buy).
let queue = Promise.resolve();
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type === 'scan' && sender.tab) queue = queue.then(() => onScan(msg, sender.tab)).catch(e => { console.error('scan failed', e); crash('scan', e); });
  if (msg.type === 'buyreply' && sender.tab) onBuyReply(msg, sender.tab);
  if (msg.type === 'kick') { reloadAll(); clearBuyStop(); }
  if (msg.type === 'error') crash(msg.where, msg);
});

chrome.alarms.onAlarm.addListener(a => {
  if (a.name === 'heartbeat') { heartbeat(); checkUpdate(); refreshBadge(); logHealth().then(flush); }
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
  const { stats = {}, lastScanAt = 0, lastPage } = await chrome.storage.local.get(['stats', 'lastScanAt', 'lastPage']);
  const bump = k => { stats[k] = (stats[k] || 0) + 1; };
  if (source === 'push') bump('via_push');
  else { bump(`${problem ? 'empty' : 'ok'}_${visible || '?'}`); if (!problem) bump('via_' + source); }
  await chrome.storage.local.set({ stats, lastPage: { t: Date.now(), url: tab.url, problem, source, visible, count: data?.response?.DisplayList?.length ?? 0, diag } });
  // Only when it changes: a logged-out tab would otherwise write a row every minute.
  if (problem && problem !== lastPage?.problem) record('warning', 'page problem', '', problem, { url: tab.url, visible, diag });
  if (!problem && lastPage?.problem) record('info', 'page ok', '', `lead data is readable again (via ${source})`);
  if (problem) {
    // One empty load is common; only warn, and slow down, once nothing has worked for 3 minutes.
    const stale = Date.now() - lastScanAt > 3 * 60_000;
    if (stale) await warn(s, 'nodata', `<b>WARNING:</b> ${esc(problem)} for 3+ min. <i>Logged out? Retrying every minute.</i>`);
    return schedule(tab.id, stale ? 60_000 : nextDelay(s.refreshSec, s.slotSec, Date.now()));
  }
  const list = Array.isArray(data.response?.DisplayList) ? data.response.DisplayList : []; // no new leads is normal, not an error
  if (data.rateLimit?.isActive) {
    const sec = (+data.rateLimit.retryAfterSeconds || 900) + 60;
    record('warning', 'rate limit', '', `IndiaMART blocked reloads for ${sec} s`, data.rateLimit);
    await warn(s, 'ratelimit', `<b>RATE LIMIT:</b> IndiaMART blocked reloads. Pausing <code>${Math.ceil(sec / 60)} min</code>.`);
    return schedule(tab.id, sec * 1000);
  }

  const now = Date.now();
  const { seen = {}, warned = {}, lockSeen } = await chrome.storage.local.get(['seen', 'warned', 'lockSeen']);
  const firstRun = Object.keys(seen).length === 0;
  const fresh = [];
  for (const raw of list) {
    const lead = normalizeLead(raw);
    if (!lead.id || seen[lead.id] || fresh.some(x => x.lead.id === lead.id)) continue;
    // Every new lead is sent (low ones too), except old ones: IndiaMART can swap in a list of old leads we never saw.
    fresh.push({ lead, d: decide(lead, s), backlog: lead.ageMin == null ? firstRun : lead.ageMin > s.maxAgeMin });
  }
  // At most one purchase per scan, started before the alerts go out: being among the first 6 buyers is the race.
  const st = await buyState();
  // With the profile lock helper: the daily count is shared by all profiles, and the first profile to claim a lead buys it.
  const shared = fresh.length ? await ask('count', `spent_${st.day}_`) : null;
  if (shared) st.count = shared.n;
  if (shared && !lockSeen) await chrome.storage.local.set({ lockSeen: true });
  // Once this profile has used the helper, never buy without it: other profiles could buy the same lead.
  const lockDown = s.autoBuy && !shared && lockSeen && fresh.length;
  if (lockDown) await warn(s, 'nolock', '<b>AUTO-BUY PAUSED:</b> the profile lock helper is not answering. <i>Run BuyLeadWatcher-Setup.bat again, then click Reload in the settings.</i>');
  let pick = null;
  for (const x of fresh) {
    if (x.backlog || pick) continue;
    x.why = buyBlock(x.lead, x.d, s, st, now) || (lockDown ? 'the profile lock helper is not answering' : '');
    if (x.why) continue;
    const c = shared && await ask('claim', 'buy_' + x.lead.id);
    if (shared && !c?.ok) { x.taken = !!c; x.why = c ? '' : 'the profile lock helper stopped answering'; continue; }
    pick = x;
  }
  if (pick) { seen[pick.lead.id] = now; await chrome.storage.local.set({ seen }); } // never buy the same lead twice
  const buying = pick ? buy(tab, pick.lead, s, now) : null;
  const rows = [], alerts = [];
  for (const x of fresh) {
    const { lead, d, backlog } = x;
    // shortcut: "via" line is for diagnosing data sources; drop it once the source question is settled
    const alert = !backlog && d.action !== 'ignore'; // catalog views: no alert at all
    // Another profile already sent this lead (and buys it, if a profile can): stay quiet.
    if (alert && (await ask('claim', 'msg_' + lead.id))?.ok === false) d.dup = true;
    // The full lead is logged once per PC; the other profiles only note that they saw it.
    if (d.dup || (!alert && (await ask('claim', 'log_' + lead.id))?.ok === false)) record('info', 'duplicate lead', lead.id, lead.title);
    else record('info', 'new lead', lead.id, lead.title, { tier: d.tier, reason: d.reason, keyword: d.keyword, old: backlog, via: source, category: lead.category, qty: lead.qty?.text, value: lead.orderValue, city: lead.city, state: lead.state, age: lead.ageText, desc: lead.desc, specs: lead.specs });
    if (!backlog && (x === pick || d.action === 'alert')) {
      const why = x === pick ? 'buying' : 'not buying: ' + (x.taken ? 'another profile is buying it' : x.why || buyBlock(lead, d, s, st, now) || 'already buying another lead from the same page load');
      record('info', 'buy decision', lead.id, why, { autoBuy: s.autoBuy, boughtToday: st.count, cap: s.buyDailyCap });
    }
    if (alert && !d.dup) {
      let note = '';
      if (x === pick) note = '\n<b>Auto-buy: clicking Contact Buyer Now…</b>';
      else if (d.action === 'alert' && !x.taken) { // a match we don't buy: say why
        const why = x.why || buyBlock(lead, d, s, st, now) || 'already buying another lead from the same page load';
        // With the helper, another profile may still buy it, so this profile being off or paused is no reason.
        if (!(shared && /^(auto-buy off|paused)$/.test(why))) {
          note = `\n<i>Not auto-buying: ${esc(why)}${!s.autoBuy && st.offReason ? ` (it stopped itself: ${esc(st.offReason)})` : ''}</i>`;
        }
      }
      const html = formatAlert(lead, d, s, tab.url) + `\n<i>via ${source}</i>` + note;
      alerts.push(async () => {
        const sendError = await send(s, s.tgLeadChatId || s.tgChatId, html);
        if (!sendError) record('info', 'alert sent', lead.id, lead.title, { msSinceSeen: Date.now() - now });
        editLog(log => log.map(e => (e.id === lead.id ? { ...e, sent: !sendError, sendError } : e)));
      });
    }
    rows.unshift({ t: now, id: lead.id, title: lead.title, age: lead.ageText, qty: lead.qty?.text || '', place: [lead.city, lead.state].filter(Boolean).join(', '), via: source, backlog, ...d });
    seen[lead.id] = now;
  }
  const ids = Object.keys(seen);
  if (ids.length > 5000) ids.sort((a, b) => seen[a] - seen[b]).slice(0, ids.length - 5000).forEach(id => delete seen[id]);
  // Saved before the alerts go out: if Chrome stops the worker while they are sent, no lead is sent twice.
  await chrome.storage.local.set({ seen, lastScanAt: now, warned: {} });
  if (rows.length) editLog(log => [...rows, ...log]);
  alerts.forEach(later);
  if (Object.keys(warned).length) {
    record('info', 'recovered', '', 'reading leads again');
    later(() => send(s, s.tgChatId, '<b>RECOVERED:</b> reading leads again.'));
  }
  await buying?.catch(e => { console.error('buy failed', e); crash('buy', e); }); // reload only after the purchase is settled
  schedule(tab.id, nextDelay(s.refreshSec, s.slotSec, Date.now()));
}

// ---- Auto-buy ----
// buyState: { day, count, pausedUntil, fails, offReason, capTold, rawSent }. Counts reset each calendar day.
const today = () => new Date().toLocaleDateString('en-CA');
async function buyState() {
  const st = (await get('buyState')) || {};
  if (st.day !== today()) Object.assign(st, { day: today(), count: 0, capTold: false });
  return st;
}

async function clearBuyStop() { // the user saved settings with auto-buy on: forget why it stopped last time
  if (!(await settings()).autoBuy) return;
  const st = await buyState();
  await chrome.storage.local.set({ buyState: { ...st, offReason: '', fails: 0 } });
}

let pending = null; // the purchase waiting for IndiaMART's answer
function onBuyReply(msg, tab) {
  chrome.storage.local.set({ lastBuyReply: { t: Date.now(), ...msg } }); // also manual purchases: for diagnosis
  record('info', pending?.tabId === tab.id ? 'buy reply' : 'manual purchase (or late reply)', msg.ofrid, `HTTP ${msg.status}`, { raw: msg.text });
  if (pending?.tabId === tab.id) pending.done(msg);
}

async function attemptBuy(tab, lead) {
  const replied = new Promise(done => { pending = { tabId: tab.id, done }; setTimeout(() => done(null), 20_000); });
  try {
    let click;
    try { click = await chrome.tabs.sendMessage(tab.id, { type: 'buy', id: lead.id, title: lead.title }); } catch { /* tab gone */ }
    record(click?.ok ? 'info' : 'error', 'click', lead.id, click?.ok ? `clicked, button found by ${click.how}` : click?.error || 'the BuyLeads tab did not answer');
    if (click?.error === 'locked') return { result: 'limit', msg: 'IndiaMART is blocking purchases for now', until: click.retryAt };
    if (!click?.ok) return { result: 'failed', msg: click?.error || 'the BuyLeads tab did not answer' };
    const reply = await replied;
    if (!reply?.status) return { result: 'unconfirmed', how: click.how, msg: 'clicked, but the watcher did not see IndiaMART\'s answer. The lead may well be bought: check your IndiaMART account. Counted toward today\'s limit.' };
    const body = parseBuyText(reply.text);
    const r = { ...readBuyReply(reply.status, body), how: click.how, body };
    if (reply.ofrid !== lead.id) {
      return { ...r, result: 'wronglead', bought: r.result === 'bought', msg: `IndiaMART was asked for lead ${reply.ofrid || '(unknown)'}, not ${lead.id}` };
    }
    return r;
  } finally {
    pending = null;
  }
}

async function buy(tab, lead, s, seenAt) {
  const r = await attemptBuy(tab, lead);
  const took = Date.now() - seenAt;
  const st = await buyState();
  const now = Date.now();
  // An unanswered click has usually bought the lead, so it counts against the daily limit.
  const spent = r.result === 'bought' || r.result === 'unconfirmed' || r.bought;
  if (spent) {
    const n = (await ask('claim', `spent_${st.day}_${lead.id}`)) && (await ask('count', `spent_${st.day}_`))?.n;
    st.count = n || st.count + 1; // all profiles' purchases today, or this profile's without the helper
    Object.assign(r, pickContact(r.body));
  }
  let stop = '';
  if (['bought', 'missed', 'unconfirmed'].includes(r.result)) st.fails = 0;
  else if (r.result === 'limit') st.pausedUntil = (r.until || now + 15 * 60_000) + 60_000;
  else if (r.result === 'nocredit') stop = 'out of credits';
  else if (r.result === 'loggedout') stop = 'IndiaMART logged you out';
  else if (r.result === 'wronglead') stop = 'it may have clicked the wrong lead';
  else if ((st.fails = (st.fails || 0) + 1) >= 3) stop = '3 purchase attempts failed in a row';

  const capHit = spent && st.count >= s.buyDailyCap && !st.capTold;
  if (capHit) st.capTold = true;
  // shortcut: one-time dump of IndiaMART's raw reply so the BOUGHT message can be tidied; remove once fields are known
  const firstReply = spent && r.body && !st.rawSent;
  if (firstReply) st.rawSent = true;
  const { buys = [] } = await chrome.storage.local.get('buys');
  buys.unshift({ t: now, id: lead.id, title: lead.title, result: r.result, msg: r.msg, how: r.how || '' });
  if (stop) st.offReason = stop;
  await chrome.storage.local.set({ buyState: st, buys: buys.slice(0, 100) });
  record(r.result === 'bought' || r.result === 'missed' ? 'info' : 'warning', 'purchase', lead.id, `${r.result}${r.msg ? ': ' + r.msg : ''}`,
    { title: lead.title, how: r.how, msSinceSeen: took, boughtToday: st.count, cap: s.buyDailyCap, contact: r.contact, phone: r.phone });
  if (stop) record('error', 'auto-buy stopped', lead.id, stop);
  if (r.result === 'limit') record('warning', 'auto-buy paused', lead.id, `until ${new Date(st.pausedUntil).toLocaleTimeString()}`);
  if (capHit) record('info', 'daily limit', lead.id, `${st.count}/${s.buyDailyCap}`);
  if (stop) {
    const cur = (await get('settings')) || {};
    await chrome.storage.local.set({ settings: { ...cur, autoBuy: false } });
  }

  later(() => reportBuy(lead, r, s, st, { spent, stop, capHit, firstReply, now }));
}

// The messages about one purchase attempt. Runs in the background, so it must not change buyState: a newer purchase may have.
async function reportBuy(lead, r, s, st, { spent, stop, capHit, firstReply, now }) {
  const report = formatBuy(lead, r, s, st.count);
  await send(s, s.tgLeadChatId || s.tgChatId, report);
  const warnChat = msg => send(s, s.tgChatId, msg + who(s));
  const waError = spent ? await whatsapp(s, report) : '';
  if (spent && s.waToken) record(waError ? 'error' : 'info', 'whatsapp', lead.id, waError || 'sent');
  if (waError) await warnChat(`<b>WHATSAPP FAILED:</b> ${esc(waError)}`);
  // Out of credits and IndiaMART's purchase limit hit every profile: one message, not one per profile.
  if (stop && (r.result !== 'nocredit' || await once(`note_${st.day}_nocredit`))) await warnChat(`<b>AUTO-BUY STOPPED:</b> ${esc(stop)}.\n<i>${esc(r.msg || '')}</i>\nCheck the BuyLeads tab, then turn auto-buy back on in the settings.`);
  if (r.result === 'limit' && await once(`note_limit_${Math.floor(now / 900_000)}`)) await warnChat(`<b>AUTO-BUY PAUSED</b> until <code>${new Date(st.pausedUntil).toLocaleTimeString()}</code>: IndiaMART is limiting purchases. Watching continues.`);
  if (capHit) await warnChat(`<b>DAILY LIMIT REACHED</b> (${st.count}/${s.buyDailyCap}). No more auto-buys today; alerts continue.`);
  if (firstReply && await once('note_rawreply')) {
    await warnChat(`<b>FIRST PURCHASE: IndiaMART's raw reply</b> <i>(send this to the developer)</i>\n<pre>${esc(JSON.stringify(r.body).slice(0, 3500))}</pre>`);
  }
}

// Icon badge: NEW = update ready, BUY = auto-buy on, WAIT = paused by IndiaMART, ! = auto-buy stopped itself.
async function refreshBadge() {
  const s = await settings();
  const { buyState: st = {}, updateAvailable } = await chrome.storage.local.get(['buyState', 'updateAvailable']);
  const [text, color] = isNewer(updateAvailable, chrome.runtime.getManifest().version) ? ['NEW', '#555']
    : s.autoBuy ? ((st.pausedUntil || 0) > Date.now() ? ['WAIT', '#d33'] : ['BUY', '#1a8f3c'])
      : st.offReason ? ['!', '#d33'] : ['', '#555'];
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color });
}

// One Telegram warning per problem per 30 min; cleared by the next healthy scan.
async function warn(s, key, text) {
  const warned = (await get('warned')) || {};
  if (Date.now() - (warned[key] || 0) < 30 * 60_000) return;
  warned[key] = Date.now();
  await chrome.storage.local.set({ warned });
  record('warning', 'warning', '', text.replace(/<[^>]+>/g, ''));
  later(() => send(s, s.tgChatId, text + who(s)));
}

// Which profile a status message comes from, when several run.
const who = s => `\n<i>(profile slot ${s.slotSec} s)</i>`;

// ---- Lock shared by all Chrome profiles on this PC: host/blw-lock.ps1, registered by BuyLeadWatcher-Setup.bat ----
// One connection per profile, kept open: answers take ~5 ms. Resolves null when the helper isn't installed or running.
let lockPort = null, lockSeq = 0;
const lockWait = {};
function ask(op, key) {
  return new Promise(done => {
    try {
      if (!lockPort) {
        lockPort = chrome.runtime.connectNative('com.blw.lock');
        lockPort.onMessage.addListener(m => { lockState(!m.err); lockWait[m.id]?.(m.err ? null : m); delete lockWait[m.id]; });
        lockPort.onDisconnect.addListener(() => {
          void chrome.runtime.lastError; // "host not found" when not installed
          lockPort = null;
          lockState(false);
          for (const id in lockWait) { lockWait[id](null); delete lockWait[id]; }
        });
      }
      const id = ++lockSeq;
      lockWait[id] = done;
      setTimeout(() => { if (lockWait[id]) { delete lockWait[id]; done(null); } }, 8000); // PowerShell takes ~3 s to start
      lockPort.postMessage({ id, op, key });
    } catch {
      lockPort = null;
      done(null);
    }
  });
}
// Logged only when it changes, not on every question.
let lockUp;
async function lockState(up) {
  if (up === lockUp) return;
  lockUp = up;
  const before = await get('lockUp');
  if (before === up) return;
  await chrome.storage.local.set({ lockUp: up });
  record(up ? 'info' : 'warning', 'lock helper', '', up ? 'answering' : 'not answering');
}

// Claims a one-off message for all profiles; true when this profile should send it (or there is no helper).
const once = async key => (await ask('claim', key))?.ok !== false;
// Also starts the helper now, not when the first lead arrives. The computer name labels this laptop's log rows.
ask('name', 'pc').then(m => m?.name && chrome.storage.local.set({ pcName: m.name }));

const timers = {};
function schedule(tabId, ms) {
  clearTimeout(timers[tabId]);
  chrome.alarms.clear('reload:' + tabId);
  // The worker can be stopped after ~30 s idle, so long waits go through an alarm.
  if (ms > 25_000) chrome.alarms.create('reload:' + tabId, { when: Date.now() + ms });
  else timers[tabId] = setTimeout(() => reloadTab(tabId), ms);
}

const busy = {};
async function reloadTab(tabId) {
  try {
    if ((await chrome.tabs.sendMessage(tabId, { type: 'reload' })) !== 'busy') return void delete busy[tabId];
    busy[tabId] = (busy[tabId] || 0) + 1;
    if (busy[tabId] === 12) record('warning', 'reload postponed', '', 'for over a minute: the tab is being used');
    schedule(tabId, 5000);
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
    await chrome.storage.local.set({ updateAvailable: latest });
    if (updateTold === latest) return;
    await chrome.storage.local.set({ updateTold: latest });
    if (!(await once('note_update_' + latest))) return; // another profile already told you
    const s = await settings();
    await send(s, s.tgChatId, `<b>UPDATE:</b> BuyLead Watcher ${esc(latest)} is ready (you have ${esc(mine)}).\n`
      + `1. Double-click <b>Update BuyLead Watcher</b> on your Desktop <i>(lost it? open <a href="https://github.com/${UPDATE_REPO}/blob/main/BuyLeadWatcher-Setup.bat">this page</a> and click the ↓ download button)</i>.\n`
      + `2. Open the watcher settings in Chrome and click <b>Reload</b>.`);
  } catch { /* offline or repo unreachable: try again next time */ }
}

// Every 15 min one row in the sheet: a laptop whose rows stop is off, asleep or broken.
async function logHealth() {
  const s = await settings();
  const now = Date.now();
  const { healthLog = { at: 0 }, stats = {}, log = [], lastScanAt = 0 } = await chrome.storage.local.get(['healthLog', 'stats', 'log', 'lastScanAt']);
  if (now - healthLog.at < 15 * 60_000) return;
  await chrome.storage.local.set({ healthLog: { at: now, stats } });
  const loads = Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, v - (healthLog.stats?.[k] || 0)]).filter(([, v]) => v > 0));
  await record('info', 'health', '', s.enabled ? (lastScanAt ? `last lead data ${Math.round((now - lastScanAt) / 1000)} s ago` : 'no lead data yet') : 'watching is OFF',
    { newLeads: log.filter(e => e.t > healthLog.at).length, loads, autoBuy: s.autoBuy });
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
    return send(s, s.tgChatId, formatHealth(log, lastHealthAt, lastScanAt, now) + who(s));
  }
  const tabs = await chrome.tabs.query({ url: BL_URL });
  if (!tabs.length) return warn(s, 'notab', '<b>STOPPED:</b> no BuyLeads tab open <i>(closed or logged out)</i>.');
  tabs.forEach(t => chrome.tabs.reload(t.id)); // restart a stalled loop
  if (idle > 10 * 60_000) await warn(s, 'stale', '<b>STALLED:</b> no page read for 10+ min. <i>Check the BuyLeads tab and that the PC is awake.</i>');
}
