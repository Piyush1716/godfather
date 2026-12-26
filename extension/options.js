import { DEFAULTS, SEALED, unseal, telegram, whatsapp, isNewer, buyLabel } from './lib.js';
import { postRows, makeRow } from './logger.js';

const $ = id => document.getElementById(id);
const LISTS = ['keywords', 'skipWords'];
const NUMS = ['refreshSec', 'slotSec', 'maxAgeMin', 'minQtyPieces', 'hotQtyPieces', 'healthMin', 'buyDailyCap'];
const BOOLS = ['enabled', 'autoBuy', 'buyHot', 'buyMedium'];
const TEXTS = ['tgToken', 'tgChatId', 'tgLeadChatId', 'waUrl', 'waId', 'waToken', 'waChatId', 'logName', 'logUrl'];
const status = msg => { $('status').textContent = msg; setTimeout(() => ($('status').textContent = ''), 4000); };

async function load() {
  const s = { ...DEFAULTS, ...(await chrome.storage.local.get('settings')).settings };
  LISTS.forEach(k => ($(k).value = s[k].join('\n')));
  NUMS.forEach(k => ($(k).value = s[k]));
  BOOLS.forEach(k => ($(k).checked = s[k]));
  TEXTS.forEach(k => ($(k).value = s[k]));
}

function read() {
  const s = {};
  LISTS.forEach(k => (s[k] = $(k).value.split('\n').map(x => x.trim()).filter(Boolean)));
  NUMS.forEach(k => (s[k] = Number($(k).value) || 0));
  BOOLS.forEach(k => (s[k] = $(k).checked));
  TEXTS.forEach(k => (s[k] = $(k).value.trim()));
  s.refreshSec = Math.max(10, s.refreshSec);
  return s;
}

$('save').onclick = async () => {
  const s = read();
  const before = (await chrome.storage.local.get('settings')).settings || {};
  if (s.autoBuy && !before.autoBuy && !confirm(`Turn ON auto-buy?\n\nThe watcher will click "Contact Buyer Now" on ${s.buyHot && s.buyMedium ? 'HOT and MEDIUM' : s.buyMedium ? 'MEDIUM' : 'HOT'} leads and spend credits, up to ${s.buyDailyCap} a day.\nSeveral Chrome profiles: only if this page says the profile lock helper is working.`)) return;
  await chrome.storage.local.set({ settings: s });
  chrome.runtime.sendMessage({ type: 'kick' }); // restart the reload loop with the new settings
  status('Saved ✓');
};

$('unlock').onclick = async () => {
  try {
    for (const [k, v] of Object.entries(await unseal(SEALED, $('sealPass').value))) $(k).value = v;
    status('Filled ✓ Now click Save.');
  } catch {
    status('Wrong password');
  }
};

$('findChat').onclick = async () => {
  const token = $('tgToken').value.trim();
  if (!token) return status('Paste the bot token first');
  try {
    const r = await (await fetch(`https://api.telegram.org/bot${token}/getUpdates`)).json();
    const chat = r.result?.map(u => u.message?.chat).filter(Boolean).pop();
    if (!chat) return status(r.ok ? 'No messages yet: send your bot a message in Telegram, then retry' : 'Token rejected by Telegram');
    $('tgChatId').value = chat.id;
    status(`Found chat with ${chat.first_name || chat.title || chat.id}. Click Save.`);
  } catch {
    status('Could not reach Telegram');
  }
};

$('test').onclick = async () => {
  const s = read();
  const saved = async () => (await chrome.storage.local.get('settings')).settings || {};
  const before = await saved();
  const lead = s.tgLeadChatId && s.tgLeadChatId !== s.tgChatId;
  const err = await telegram(s.tgToken, s.tgChatId, `<b>BuyLead Watcher connected.</b>\n<i>${lead ? 'Warnings and status' : 'Matching leads'} will arrive here.</i>`)
    || (lead && await telegram(s.tgToken, s.tgLeadChatId, '<b>BuyLead Watcher connected.</b>\n<i>Matching leads will arrive here.</i>').then(e => e && `lead chat: ${e}`));
  const after = await saved();
  ['tgChatId', 'tgLeadChatId'].forEach(k => { if (after[k] !== before[k]) $(k).value = after[k]; }); // Telegram moved a group to a new ID
  const waErr = await whatsapp(s, '<b>BuyLead Watcher connected.</b>\n<i>Bought leads will arrive here.</i>');
  const logErr = s.logUrl && await postRows(s.logUrl, [await makeRow(s, 'info', 'test', '', 'test row from the settings page')]);
  const failed = [err && `Telegram: ${err}`, waErr && `WhatsApp: ${waErr}`, logErr && `Log sheet: ${logErr}`].filter(Boolean).join(' · ');
  status(failed ? `Failed: ${failed}` : 'Test alert sent ✓ (alerts use the saved settings: click Save if you changed them)');
};

async function renderLog() {
  const { log = [] } = await chrome.storage.local.get('log');
  $('log').replaceChildren(...log.slice(0, 150).map(e => {
    const tr = document.createElement('tr');
    tr.className = e.tier === 'hot' ? 'hot' : e.action === 'alert' ? 'alert' : e.action === 'ignore' ? 'ignored' : '';
    const tier = e.tier === 'hot' ? '🔥 hot' : e.action === 'alert' ? '✅ medium' : 'low';
    const result = e.action === 'ignore' ? 'catalog view – ignored'
      : tier + (e.dup ? ' (sent by another profile)' : e.sent === false ? ` (send failed${e.sendError ? ': ' + e.sendError : ''})` : e.sent ? '' : ' (not sent)');
    [new Date(e.t).toLocaleTimeString(), result, e.title, e.qty, e.place, e.age, e.reason, e.via].forEach(v => {
      const td = document.createElement('td');
      td.textContent = v ?? '';
      tr.append(td);
    });
    return tr;
  }));
}

async function renderPage() {
  const { lastPage: p, stats = {} } = await chrome.storage.local.get(['lastPage', 'stats']);
  const n = k => stats[k] || 0;
  $('stats').textContent = `Page loads with leads: ${n('ok_visible')} on screen, ${n('ok_hidden')} in background · `
    + `without leads: ${n('empty_visible')} on screen, ${n('empty_hidden')} in background · `
    + `leads arrived via page ${n('via_page')}, xhr ${n('via_xhr')}, fetch ${n('via_fetch')}, live push ${n('via_push')}`;
  if (!p) return;
  $('page').textContent = `${new Date(p.t).toLocaleTimeString()} · ${p.problem ? '⚠️ ' + p.problem : `✅ ${p.count} leads received (via ${p.source})`} · ${p.url}${p.diag ? ' · Diagnostics: ' + JSON.stringify(p.diag) : ''}`;
}

async function renderBuys() {
  const { buys = [], buyState: st = {}, settings: cur } = await chrome.storage.local.get(['buys', 'buyState', 'settings']);
  const s = { ...DEFAULTS, ...cur };
  const count = st.day === new Date().toLocaleDateString('en-CA') ? st.count || 0 : 0;
  $('buyStatus').textContent = !s.autoBuy ? (st.offReason ? `⛔ Auto-buy OFF: it stopped itself because ${st.offReason}. Check the BuyLeads tab, then tick it and Save.` : 'Auto-buy is OFF.')
    : (st.pausedUntil || 0) > Date.now() ? `⏸ Auto-buy PAUSED until ${new Date(st.pausedUntil).toLocaleTimeString()} (IndiaMART is limiting purchases).`
      : `🟢 Auto-buy ON · bought ${count}/${s.buyDailyCap} today.`;
  $('buys').replaceChildren(...buys.map(b => {
    const tr = document.createElement('tr');
    tr.className = b.result === 'bought' ? 'bought' : b.result === 'missed' ? '' : 'failed';
    [new Date(b.t).toLocaleString(), buyLabel(b.result), b.title, (b.msg || '') + (b.how ? ` (found by ${b.how})` : '')].forEach(v => {
      const td = document.createElement('td');
      td.textContent = v ?? '';
      tr.append(td);
    });
    return tr;
  }));
}

addEventListener('error', e => chrome.runtime.sendMessage({ type: 'error', where: 'settings page', message: e.message }));

async function renderLogSheet() {
  const { outbox = [], logError, settings: cur, pcName } = await chrome.storage.local.get(['outbox', 'logError', 'settings', 'pcName']);
  if (pcName) $('logName').placeholder = `blank = ${pcName}`;
  $('logStatus').textContent = !cur?.logUrl ? 'Not set up: nothing is being logged to a sheet.'
    : logError ? `❌ ${logError}. ${outbox.length} rows are waiting and will be sent when it works.`
      : `✅ Logging · ${outbox.length} rows waiting to be sent.`;
}

chrome.storage.onChanged.addListener(ch => {
  if (ch.outbox || ch.logError || ch.settings) renderLogSheet();
  if (ch.settings) $('autoBuy').checked = !!ch.settings.newValue?.autoBuy; // auto-buy may switch itself off
  if (ch.buys || ch.buyState || ch.settings) renderBuys();
  if (ch.log) renderLog();
  if (ch.lastPage || ch.stats) renderPage();
});
async function renderUpdate() {
  const mine = chrome.runtime.getManifest().version;
  const { updateAvailable } = await chrome.storage.local.get('updateAvailable');
  $('ver').textContent = 'v' + mine;
  $('updVer').textContent = updateAvailable;
  $('update').hidden = !isNewer(updateAvailable, mine);
}
$('reload').onclick = () => chrome.runtime.reload(); // picks up the files the updater just replaced

// Is the lock that stops several profiles alerting and buying the same lead installed? (host/blw-lock.ps1)
async function renderLock() {
  $('lock').textContent = 'Checking the profile lock helper…';
  let ok = false;
  try { ok = !!(await chrome.runtime.sendNativeMessage('com.blw.lock', { id: 0, op: 'count', key: 'check' }))?.ok; } catch { /* not installed */ }
  $('lock').textContent = ok
    ? '✅ Profile lock helper is working: your Chrome profiles on this PC never send or buy the same lead twice.'
    : `❌ Profile lock helper not found. Using several Chrome profiles? Until this shows ✅, keep auto-buy ON in one profile only. To fix: open PowerShell, paste this line, press Enter, then reload this page: `
      + `powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\\BuyLeadWatcher\\host\\install.ps1" -Id ${chrome.runtime.id}`
      + ' (that is the folder BuyLeadWatcher-Setup.bat installs to; if you loaded the extension from another folder, use that one)';
}

load();
renderLock();
renderUpdate();
renderLog();
renderPage();
renderBuys();
renderLogSheet();
