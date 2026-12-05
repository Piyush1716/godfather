// Pure logic shared by the extension and the tests. No chrome.* calls in here.

export const DEFAULTS = {
  enabled: true,
  refreshSec: 10, // 10 s per profile is proven safe; 3 s got a 15-min logout
  slotSec: 0, // stagger offset when the same account runs in several Chrome profiles
  maxAgeMin: 10,
  minQtyPieces: 50,
  hotQtyPieces: 100,
  allowExport: true,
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
  priorityStates: [
    'Gujarat', 'Maharashtra', 'Rajasthan', 'Delhi', 'Uttar Pradesh', 'Karnataka',
    'Tamil Nadu', 'Telangana', 'West Bengal', 'Madhya Pradesh', 'Kerala', 'Punjab', 'Haryana',
  ],
  tgToken: '',
  tgChatId: '',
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
  const skip = reason => ({ action: 'skip', reason });
  const skipText = norm([lead.title, lead.category, lead.desc, lead.qty?.text, ...lead.specs.map(([, v]) => v)].join(' '));
  const bad = findWord(skipText, s.skipWords);
  if (bad) return skip(`skip word "${bad}"`);
  // Keywords only on title + category: the description often holds "buyer also searched for…" noise.
  const kw = findWord(norm(`${lead.title} ${lead.category}`), s.keywords);
  if (!kw) return skip('no keyword');
  if (lead.countryIso && lead.countryIso !== 'IN' && !s.allowExport) return skip('export lead');
  if (lead.ageMin != null && lead.ageMin > s.maxAgeMin) return skip(`old (${lead.ageText})`);
  const pcs = lead.qty?.pieces;
  if (pcs != null && pcs < s.minQtyPieces) return skip(`qty ${pcs} < ${s.minQtyPieces}`);
  const hotWhy = [pcs != null && pcs >= s.hotQtyPieces && `qty ${pcs}`, lead.gst && 'GST verified'].filter(Boolean);
  return { action: 'alert', tier: hotWhy.length ? 'hot' : 'match', keyword: kw, reason: hotWhy.join(', ') || `matched "${kw}"` };
}

export function isPriorityState(state, s) {
  if (!String(state).trim()) return false;
  const b = norm(state);
  return s.priorityStates.some(p => String(p).trim() && (norm(p).includes(b) || b.includes(norm(p))));
}

export const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function formatAlert(lead, d, s, url) {
  const tick = b => (b ? '✅' : '❌');
  const where = lead.countryIso && lead.countryIso !== 'IN'
    ? `🌍 ${[lead.city, lead.country].filter(Boolean).join(', ')} (export)`
    : `📍 ${[lead.city, lead.state].filter(Boolean).join(', ')}${isPriorityState(lead.state, s) ? ' ⭐ priority state' : ''}`;
  const b = lead.buyer;
  const lines = [
    d.tier === 'hot' ? `🔥 <b>HOT LEAD</b> (${esc(d.reason)})` : '✅ <b>New matching lead</b>',
    `<b>${esc(lead.title)}</b>`,
    `🏷 ${esc(lead.category)}${lead.parentCategory && lead.parentCategory !== lead.category ? ' › ' + esc(lead.parentCategory) : ''}`,
    `📦 Qty: ${esc(lead.qty?.text || 'not given')}${lead.orderValue ? `  ·  💰 ${esc(lead.orderValue)}` : ''}`,
    esc(where),
    `🕒 ${esc(lead.ageText || 'age unknown')}`,
    `👤 GST ${tick(lead.gst)} · Mobile ${tick(lead.mobile)} · Email ${tick(lead.email)} · WhatsApp ${tick(lead.whatsapp)}`,
  ];
  const extra = [lead.memberSince && `Member ${lead.memberSince}`, lead.bizType].filter(Boolean).join(' · ');
  if (extra) lines.push(`🏢 ${esc(extra)}`);
  if (b.requirements != null) lines.push(`📊 Buyer history: ${+b.requirements || 0} requirements · ${+b.calls || 0} seller calls · ${+b.replies || 0} replies`);
  if (b.buysAlso) lines.push(`🛒 Also buys: ${esc(b.buysAlso.slice(0, 100))}`);
  if (lead.specs.length) lines.push(`🔎 ${esc(lead.specs.map(([k, v]) => `${k}: ${v}`).join(' · ').slice(0, 350))}`);
  if (lead.desc) lines.push(`📝 ${esc(lead.desc.slice(0, 300))}`);
  if (lead.hasAttachment) lines.push('📎 Buyer attached a photo');
  lines.push(`🎯 Keyword "${esc(d.keyword)}" · ID ${esc(lead.id)}`);
  if (url) lines.push(`🔗 <a href="${esc(url)}">Open BuyLeads</a>`);
  return lines.join('\n');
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

export async function telegram(token, chatId, html) {
  if (!token || !chatId) return false;
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: html, parse_mode: 'HTML', disable_web_page_preview: true }),
    });
    return r.ok;
  } catch {
    return false;
  }
}
