import { DEFAULTS, telegram } from './lib.js';

const $ = id => document.getElementById(id);
const LISTS = ['keywords', 'skipWords', 'priorityStates'];
const NUMS = ['refreshSec', 'slotSec', 'maxAgeMin', 'minQtyPieces', 'hotQtyPieces'];
const BOOLS = ['enabled', 'allowExport'];
const TEXTS = ['tgToken', 'tgChatId'];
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
  await chrome.storage.local.set({ settings: read() });
  chrome.runtime.sendMessage({ type: 'kick' }); // restart the reload loop with the new settings
  status('Saved ✓');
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
  const ok = await telegram(s.tgToken, s.tgChatId, '✅ <b>BuyLead Watcher connected.</b>\nMatching leads will arrive here.');
  status(ok ? 'Test alert sent ✓' : 'Failed: check token and chat ID');
};

async function renderLog() {
  const { log = [] } = await chrome.storage.local.get('log');
  $('log').replaceChildren(...log.slice(0, 150).map(e => {
    const tr = document.createElement('tr');
    tr.className = e.action === 'alert' ? (e.tier === 'hot' ? 'hot' : 'alert') : '';
    const result = e.action === 'alert' ? `${e.tier === 'hot' ? '🔥' : '✅'} alert${e.sent === false ? ' (send failed)' : ''}` : 'skip';
    [new Date(e.t).toLocaleTimeString(), result, e.title, e.qty, e.place, e.age, e.reason].forEach(v => {
      const td = document.createElement('td');
      td.textContent = v ?? '';
      tr.append(td);
    });
    return tr;
  }));
}

async function renderPage() {
  const { lastPage: p } = await chrome.storage.local.get('lastPage');
  if (!p) return;
  $('page').textContent = `${new Date(p.t).toLocaleTimeString()} · ${p.problem ? '⚠️ ' + p.problem : `✅ ${p.count} leads on page (tab: ${p.tab ?? '?'}, IndiaMART says: ${p.code ?? '?'} ${p.message ?? ''})`} · ${p.url}`;
}

chrome.storage.onChanged.addListener(ch => {
  if (ch.log) renderLog();
  if (ch.lastPage) renderPage();
});
load();
renderLog();
renderPage();
