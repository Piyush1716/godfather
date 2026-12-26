// Pure logic shared by the extension and the tests. No chrome.* calls in here.

export const DEFAULTS = {
  enabled: true,
  refreshSec: 10, // 10 s per profile is proven safe; 3 s got a 15-min logout
  slotSec: 0, // stagger offset when the same account runs in several Chrome profiles
  maxAgeMin: 10,
  minQtyPieces: 50,
  hotQtyPieces: 50,
  keywords: [
    'agate', 'khambhat', 'gemstone', 'semi precious', 'stone bead', 'crystal bead',
    'crystal tree', 'chakra tree', 'gemstone tree', 'crystal bracelet', 'stone bracelet',
    'healing stone', 'healing crystal', 'crystal healing', 'tumble stone', 'tumbled stone',
    'selenite', 'pyrite', 'rudraksha', 'mala', 'chakra', 'reiki', 'crystal stone',
    'crystal idol', 'crystal gift', 'stone handicraft', 'spiritual', 'astrology',
    'amethyst', 'citrine', 'rose quartz', 'quartz', 'tiger eye', 'carnelian', 'onyx',
    'jade', 'lapis', 'palm stone',
  ],
  skipWords: [
    'used', 'second hand', 'scrap', 'repair', 'rent', 'rental', 'job', 'employment',
    'training', 'course', 'free sample', 'personal use', 'single piece', 'damaged',
    'waste material', 'alum',
  ],
  tgToken: '',
  tgChatId: '', // warnings, health pings, updates (and leads when tgLeadChatId is empty)
  tgLeadChatId: '', // lead alerts only, e.g. a team group
  // GREEN-API, for WhatsApp messages about bought leads; clear all four to turn it off
  waUrl: '',
  waId: '',
  waToken: '',
  waChatId: '', // a phone number with country code, or a group ID ending in @g.us
  logName: '', // shown in the log sheet, to tell laptops and profiles apart
  logUrl: '', // Apps Script link of the log sheet, with its key; empty = no sheet
  healthMin: 0, // "still running" message every N minutes; 0 = off
  autoBuy: false, // click "Contact Buyer Now" on matching leads; spends credits, so off until the user turns it on
  buyHot: true,
  buyMedium: false,
  buyDailyCap: 5,
};

// Cut the JSON object out of `window.__BL_DATA__={...};` (other code follows it in the same <script>).
export function extractBlData(text) {
  const i = text.indexOf('window.__BL_DATA__=');
  if (i < 0) return null;
  const start = text.indexOf('{', i);
  let depth = 0, inStr = false, esc = false;
  for (let j = start; j < text.length; j++) {
    const c = text[j];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === '{' || c === '[') depth++;
    else if ((c === '}' || c === ']') && --depth === 0) return JSON.parse(text.slice(start, j + 1));
  }
  return null;
}

// Lowercase words separated by single spaces, padded so `includes(' agate ')` is a whole-word match.
// Trailing "s" is dropped on both sides so "stones" matches "stone".
export function norm(s) {
  const words = String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').split(' ').filter(Boolean);
  return ' ' + words.map(w => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ') + ' ';
}

export function parseAge(t) {
  t = String(t ?? '').toLowerCase();
  let m;
  if (/just now|few sec/.test(t)) return 0;
  if ((m = t.match(/(\d+)\s*sec/))) return +m[1] / 60;
  if ((m = t.match(/(\d+)\s*min/))) return +m[1];
  if ((m = t.match(/(\d+)\s*(hr|hour)/))) return +m[1] * 60;
  if ((m = t.match(/(\d+)\s*day/))) return +m[1] * 1440;
  if (/yesterday/.test(t)) return 1440;
  return null;
}

const PIECE_UNITS = /^(piece|pieces|pc|pcs|no|nos|number|numbers|unit|units|set|sets|pair|pairs|item|items|strand|strands)$/;

export function parseQty(s) {
  const text = String(s ?? '').trim();
  const m = text.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*([a-z]*)/i);
  if (!m) return null;
  const n = +m[1], unit = m[2].toLowerCase();
  const pieces = PIECE_UNITS.test(unit) ? n : unit.startsWith('dozen') ? n * 12 : null;
  return { n, unit, pieces, text };
}

function specsOf(raw) {
  try {
    const o = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw || {};
    return Object.values(o).flat().filter(x => x && x.DESC).map(x => [String(x.DESC), String(x.RESPONSE ?? '')]);
  } catch {
    return [];
  }
}

export function normalizeLead(l) {
  const specs = specsOf(l.ENRICHMENTINFO);
  const spec = k => specs.find(([d]) => d.toLowerCase() === k)?.[1] || '';
  const ad = (l.ETO_OFR_ADDITIONAL_DETAILS || [])[0] || {};
  return {
    id: String(l.ETO_OFR_ID ?? ''),
    title: l.ETO_OFR_TITLE || '',
    category: l.ETO_OFR_GLCAT_MCAT_NAME || l.PRIME_MCAT_NAME || '',
    parentCategory: l.PARENT_MCAT_NAME || '',
    desc: l.ETO_OFR_DESC || '',
    specs: specs.filter(([d]) => !/^(quantity|probable order value)$/i.test(d)),
    // ETO_OFR_QTY is blank on the live page; the real quantity sits in ENRICHMENTINFO.
    qty: parseQty(String(l.ETO_OFR_QTY ?? '').trim() || spec('quantity')),
    orderValue: spec('probable order value') || l.ETO_OFR_APPROX_ORDER_VALUE || '',
    city: l.GLUSR_CITY || '',
    state: l.GLUSR_STATE || '',
    country: l.GLUSR_COUNTRY || '',
    countryIso: l.FK_GL_COUNTRY_ISO || '',
    ageText: String(l.BLDATETIME ?? '').replace(/[()]/g, '').trim(),
    ageMin: parseAge(l.BLDATETIME),
    gst: l.ETO_OFR_BUYER_IS_GST_VERF == 1,
    mobile: l.ETO_OFR_BUYER_IS_MOB_VERF == 1,
    email: l.ETO_OFR_EMAIL_VERIFIED == 1,
    whatsapp: ad.is_whatsapp_active == 1,
    memberSince: l.GLUSR_USR_MEMBERSINCE || '',
    bizType: l.GL_BIZ_TYPE || '',
    hasAttachment: l.IS_ATTACHMENT == 1,
    buyer: {
      requirements: ad.eto_ofr_buyer_tot_requirement,
      calls: ad.eto_ofr_buyer_tot_unq_calls_cnt,
      replies: ad.eto_ofr_buyer_reply_cnt,
      buysAlso: ad.eto_ofr_buyer_prime_mcats || '',
    },
  };
}

const findWord = (text, list) => list.find(w => String(w).trim() && text.includes(norm(w)));

export function decide(lead, s) {
  // Tiers: low = filters say skip (still sent, for review), medium = match, hot = match worth grabbing first.
  const skip = reason => ({ action: 'skip', tier: 'low', reason });
  // IndiaMART's own rule for "This might just be a catalog view": the lead ID ends in 99. Not a real requirement.
  if (String(lead.id).endsWith('99')) return { action: 'ignore', tier: 'catalog', reason: 'catalog view' };
  const skipText = norm([lead.title, lead.category, lead.desc, lead.qty?.text, ...lead.specs.map(([, v]) => v)].join(' '));
  const bad = findWord(skipText, s.skipWords);
  if (bad) return skip(`skip word "${bad}"`);
  // Keywords only on title + category: the description often holds "buyer also searched for…" noise.
  const kw = findWord(norm(`${lead.title} ${lead.category}`), s.keywords);
  if (!kw) return skip('no keyword');
  if (lead.countryIso && lead.countryIso !== 'IN') return skip('international lead'); // India only
  if (lead.ageMin != null && lead.ageMin > s.maxAgeMin) return skip(`old (${lead.ageText})`);
  const pcs = lead.qty?.pieces;
  if (pcs != null && pcs < s.minQtyPieces) return skip(`qty ${pcs} < ${s.minQtyPieces}`);
  const hotWhy = [pcs != null && pcs >= s.hotQtyPieces && `qty ${pcs}`].filter(Boolean);
  return { action: 'alert', tier: hotWhy.length ? 'hot' : 'medium', keyword: kw, reason: hotWhy.join(', ') || `matched "${kw}"` };
}

export const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Telegram HTML: <b> for the facts that decide a call, <code> to highlight values, <i> for secondary text.
export function formatAlert(lead, d, s, url) {
  const b = lead.buyer;
  const cat = esc(lead.category) + (lead.parentCategory && lead.parentCategory !== lead.category ? ' › ' + esc(lead.parentCategory) : '');
  const lines = [
    d.tier === 'hot' ? `<b>HOT LEAD</b> · <i>${esc(d.reason)}</i>` : d.tier === 'low' ? `<b>LOW LEAD</b> · <i>${esc(d.reason)}</i>` : '<b>MEDIUM LEAD</b>',
    `<b><u>${esc(lead.title)}</u></b>`,
    `<i>${cat}</i>`,
    '',
    `<b>Qty:</b> <code>${esc(lead.qty?.text || 'not given')}</code>${lead.orderValue ? `   <b>Value:</b> <code>${esc(lead.orderValue)}</code>` : ''}`,
    `<b>Posted:</b> ${esc(lead.ageText || 'unknown')}`,
  ];
  if (b.buysAlso) lines.push(`<b>Also buys:</b> ${esc(b.buysAlso.slice(0, 100))}`);
  if (lead.specs.length) lines.push(`<b>Details:</b> ${esc(lead.specs.map(([k, v]) => `${k}: ${v}`).join(' · ').slice(0, 350))}`);
  if (lead.desc) lines.push(`<blockquote>${esc(lead.desc.slice(0, 300))}</blockquote>`);
  if (lead.hasAttachment) lines.push('<i>Buyer attached a photo</i>');
  lines.push('', `<i>${d.keyword ? `Keyword "${esc(d.keyword)}"` : 'No keyword match'} · ID ${esc(lead.id)}</i>`);
  if (url) lines.push(`<a href="${esc(url)}"><b>Open BuyLeads</b></a>`);
  return lines.join('\n');
}

// '' when auto-buy may click this lead, otherwise why not. st = today's purchase state from background.js.
export function buyBlock(lead, d, s, st, now) {
  if (!s.autoBuy) return 'auto-buy off';
  if (d.action !== 'alert' || !(d.tier === 'hot' ? s.buyHot : s.buyMedium)) return `${d.tier} leads are not bought`;
  if (lead.ageMin == null) return 'age unknown'; // fail closed: decide() lets unknown ages through
  if ((st.pausedUntil || 0) > now) return 'paused';
  if ((st.count || 0) >= s.buyDailyCap) return 'daily limit reached';
  return '';
}

// The answer's raw text, parsed as IndiaMART's page does it: a bare "401" is a status, and anything after "#99#" is dropped.
export function parseBuyText(text) {
  const t = String(text ?? '').trim();
  if (/^40[0-3]/.test(t)) return { status: parseInt(t, 10) };
  try { return JSON.parse(t.split('#99#')[0]); } catch { return null; }
}

// IndiaMART's answer to /blreact/contactBuyNow, read the way its own page reads it (see BuyLead bundle).
export function readBuyReply(httpStatus, r) {
  const st = r && (r.status ?? r.STATUS ?? r.Status), code = r && (r.code ?? r.CODE ?? r.Code);
  if (+code === 429 || httpStatus === 429) return { result: 'limit', msg: 'IndiaMART is limiting purchases' };
  if (httpStatus !== 200 || !r || typeof r !== 'object') return { result: 'error', msg: `IndiaMART answered HTTP ${httpStatus}` };
  if (+st === 401 || +st === 403) return { result: 'loggedout', msg: `IndiaMART error ${st}` };
  if ([402, 408, 500, 501, 502, 503, 504].includes(+st) || +code === 402 || +r.APP_AUTH_FAILURE_CODE === 402 || /^failure$/i.test(st)) {
    return { result: 'error', msg: `IndiaMART error ${st}` };
  }
  if (r.Flag == 1 && r.Status === 'Success') return { result: 'bought', msg: '' };
  if (r.Flag == 3) return { result: 'nocredit', msg: 'not enough credits (IndiaMART offered a package)' };
  if ([2, 4, 5, 7].includes(+r.Flag)) return { result: 'missed', msg: String(st || 'refused') };
  return { result: 'unknown', msg: 'reply not understood: ' + JSON.stringify(r).slice(0, 300) };
}

// shortcut: IndiaMART's field names for the buyer's details are unknown until the first real purchase,
// so this picks anything that looks like a name, phone or email. Switch to the exact fields once seen.
export function pickContact(reply) {
  const contact = [], vals = new Set();
  let phone = '';
  const walk = (x, depth) => {
    if (!x || typeof x !== 'object' || depth > 6) return;
    for (const [k, v] of Object.entries(x)) {
      if (v && typeof v === 'object') { walk(v, depth + 1); continue; }
      const val = String(v ?? '').trim(), digits = val.replace(/\D/g, '');
      if (!val || vals.has(val) || contact.length >= 8) continue;
      const isPhone = /mob|phone/i.test(k) && digits.length >= 10;
      const isMail = /mail/i.test(k) && val.includes('@');
      const isName = /name|company/i.test(k) && !/mcat|cat_|title|prod|city|state|country|file|img|image|url/i.test(k) && val.length < 80;
      if (!isPhone && !isMail && !isName) continue;
      vals.add(val);
      contact.push([k, val]);
      if (isPhone && !phone) phone = digits.length === 10 ? '91' + digits : digits;
    }
  };
  walk(reply, 0);
  return { contact, phone };
}

export const buyLabel = result => ({ bought: 'BOUGHT', missed: 'MISSED', wronglead: 'WRONG LEAD?', unconfirmed: 'CLICKED, NOT CONFIRMED' })[result] || 'NOT BOUGHT';

// Telegram message for one purchase attempt. r: { result, msg, bought?, contact?, phone? }
export function formatBuy(lead, r, s, count) {
  const lines = [`<b>${buyLabel(r.result)}</b> · <b><u>${esc(lead.title)}</u></b>`];
  if (r.result === 'bought' || r.result === 'unconfirmed' || r.bought) {
    lines.push(`<b>Qty:</b> <code>${esc(lead.qty?.text || 'not given')}</code>`);
    for (const [k, v] of r.contact || []) lines.push(`<b>${esc(k)}:</b> ${esc(v)}`);
    if (r.phone) lines.push(`<a href="https://wa.me/${r.phone}"><b>WhatsApp the buyer</b></a>`);
    lines.push(`<i>Used today: ${count}/${s.buyDailyCap}</i>`);
  }
  if (r.msg) lines.push(`<i>${esc(r.msg)}</i>`);
  lines.push(`<i>ID ${esc(lead.id)}</i>`);
  return lines.join('\n');
}

// Short "still running" message for the periodic health check.
export function formatHealth(log, since, lastScanAt, now) {
  const recent = log.filter(e => e.t >= since && e.action !== 'ignore' && !e.backlog);
  const hot = recent.filter(e => e.tier === 'hot').length;
  const low = recent.filter(e => e.action === 'skip').length;
  const mins = Math.round((now - since) / 60_000);
  const ago = Math.floor((now - lastScanAt) / 60_000);
  return `<b>Watcher OK</b> · last ${mins} min: <code>${recent.length}</code> new leads (hot <code>${hot}</code>, medium <code>${recent.length - hot - low}</code>, low <code>${low}</code>) · page read ${ago ? ago + ' min ago' : 'just now'}`;
}

// ms until this profile's next reload slot: slots repeat every refreshSec, offset by slotSec,
// so several profiles on the same clock stay evenly staggered without talking to each other.
export function nextDelay(refreshSec, slotSec, now) {
  const P = Math.max(10, refreshSec) * 1000; // shortcut: hard floor of 10 s per profile; lower it only with new evidence
  const off = ((slotSec * 1000) % P + P) % P;
  let wait = (off - (now % P) + P) % P;
  if (wait < 3000) wait += P; // never reload within 3 s of the last load
  return wait;
}

// Returns '' when sent, otherwise Telegram's error text.
export async function telegram(token, chatId, html, retried = false) {
  if (!token || !chatId) return 'bot token or chat ID not set';
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: html, parse_mode: 'HTML', disable_web_page_preview: true }),
      signal: AbortSignal.timeout(10_000), // a stuck message must not hold up the ones behind it
    });
    if (r.ok) return '';
    const j = await r.json().catch(() => ({}));
    // A group upgraded to a supergroup gets a new ID: save it and resend there.
    const newId = j.parameters?.migrate_to_chat_id;
    if (newId) {
      const { settings = {} } = await chrome.storage.local.get('settings');
      for (const k of ['tgChatId', 'tgLeadChatId']) if (String(settings[k]) === String(chatId)) settings[k] = String(newId);
      await chrome.storage.local.set({ settings });
      return telegram(token, String(newId), html);
    }
    // Groups take ~20 messages/min; with every lead sent, bursts can hit that. Wait once and resend.
    const wait = +j.parameters?.retry_after;
    if (r.status === 429 && !retried && wait <= 20) {
      await new Promise(ok => setTimeout(ok, wait * 1000));
      return telegram(token, chatId, html, true);
    }
    return j.description || `HTTP ${r.status}`;
  } catch {
    return 'could not reach Telegram';
  }
}

// The Telegram HTML above, as WhatsApp's *bold* / _italic_ text.
export const toWhatsApp = html => html
  .replace(/<a href="([^"]*)">(.*?)<\/a>/g, '$2: $1')
  .replace(/<\/?b>/g, '*').replace(/<\/?i>/g, '_').replace(/<[^>]+>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

// Returns '' when sent or when WhatsApp isn't set up, otherwise the error text.
export async function whatsapp({ waUrl, waId, waToken, waChatId }, html) {
  const fields = [waUrl, waId, waToken, waChatId];
  if (!fields.some(Boolean)) return '';
  if (!fields.every(Boolean)) return 'fill all four WhatsApp fields';
  try {
    const r = await fetch(`${waUrl.replace(/\/+$/, '')}/waInstance${waId}/sendMessage/${waToken}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chatId: waChatId.includes('@') ? waChatId : waChatId.replace(/\D/g, '') + '@c.us', message: toWhatsApp(html) }),
      signal: AbortSignal.timeout(10_000), // the messages behind this one wait for it
    });
    return r.ok ? '' : `HTTP ${r.status} ${(await r.text()).slice(0, 200)}`.trim();
  } catch {
    return 'could not reach GREEN-API';
  }
}

// The bot tokens and chat IDs, encrypted with a password so they can live in the public repo.
export const SEALED = 'PGzsZ+jocLyRqNJ3/rCo89U9pijIA6XnwlCEKZDv+p01UVmmIif6wdSH6C2wPEEjTKHo7UUy05WLh7M4YsoaSuSqX7/ADAkPteNgxfLkk74xJ2FljdMQRyAZ0bjV3U6DkydBYL7RP643x3hc78GEEhIHkoT8L7uWB4JdYya6oOhe8ELzfV6wyjAvrK0w35GDbgTUIofmtuM6NdSQpJB4BVKRC/syU1FPuzjznWwXoybz0iqWL0XqM66FJ5ydBdgGBtO2OMVYerrPDmxRnAcf0mvJPX9wv51CtSVygz2T1wq/j53iOD5ga+yAAhgXSOuEF/1aIlnp4HHGswvqB/u817mAfsVFzOZSHpRE/YMnW2JBW8w6or31vvtY9d4QXM8YX67gAmv4SG36HUapSpeABXUxGsrIiZ1wbhfz4cJFoF2ER8ZnabznwxhBvwbyRe/K4g+LY/htEx1GXJKD2bcD+y5druWdjtO1MEIzxA7gQtchXpbB//+8le+o6Nu8rMucX3jznVmO3hET5/QnHWhdB/VVeLCjnX3BPxirVEBVaaEzd4DSOhcyFSi+';

const sealKey = async (password, salt) => crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 },
  await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']),
  { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

// base64 of salt (16 bytes) + iv (12) + AES-GCM ciphertext
export async function seal(values, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await sealKey(password, salt), new TextEncoder().encode(JSON.stringify(values)));
  return btoa(String.fromCharCode(...salt, ...iv, ...new Uint8Array(data)));
}

// Throws on a wrong password.
export async function unseal(sealed, password) {
  const b = Uint8Array.from(atob(sealed), c => c.charCodeAt(0));
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(16, 28) }, await sealKey(password, b.slice(0, 16)), b.slice(28));
  return JSON.parse(new TextDecoder().decode(data));
}

// GitHub repo the other laptops update from; BuyLeadWatcher-Setup.bat names the same repo.
export const UPDATE_REPO = 'Piyush1716/godfather';

// "0.3.0" vs "0.2.10": compares dotted numbers, not text.
export function isNewer(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}
