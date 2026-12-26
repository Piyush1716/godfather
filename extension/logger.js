// Sends what the bot does to one Google Sheet (logging/Code.gs). Rows wait in storage until the sheet
// confirms them, so a network drop loses nothing. Logging never makes the bot wait for the network.
const MAX_WAITING = 1000; // Chrome gives the extension 10 MB in all; when that is full, saving a lead before buying it fails

// Returns '' when the sheet saved the rows, otherwise the error text.
export async function postRows(url, rows) {
  try {
    const r = await fetch(url, { method: 'POST', body: JSON.stringify({ rows }), signal: AbortSignal.timeout(30_000) });
    const text = await r.text();
    return text === 'ok' ? '' : `HTTP ${r.status} ${text.slice(0, 200)}`;
  } catch {
    return 'could not reach the log sheet';
  }
}

// One change to the waiting list at a time, or two quick events would overwrite each other.
let chain = Promise.resolve();
const edit = change => (chain = chain.then(async () => {
  const { outbox = [] } = await chrome.storage.local.get('outbox');
  await chrome.storage.local.set({ outbox: await change(outbox) });
}).catch(e => console.error('log failed', e)));

export async function makeRow(s, level, event, leadId, message, details) {
  let { profileId, pcName } = await chrome.storage.local.get(['profileId', 'pcName']);
  if (!profileId) await chrome.storage.local.set({ profileId: profileId = Math.random().toString(36).slice(2, 6) });
  return [Date.now(), s.logName || pcName || '(no name)', `${profileId} / slot ${s.slotSec || 0}`, chrome.runtime.getManifest().version,
    level, event, String(leadId || ''), String(message || ''), details ? JSON.stringify(details).slice(0, 45_000) : ''];
}

let timer = 0;
export function log(level, event, leadId, message, details) {
  return edit(async outbox => {
    const { settings = {} } = await chrome.storage.local.get('settings');
    if (!settings.logUrl) return outbox;
    outbox.push({ n: `${Date.now()}-${Math.random()}`, row: await makeRow(settings, level, event, leadId, message, details) });
    while (outbox.length > MAX_WAITING) { // offline for very long: drop the oldest info rows first
      const i = outbox.findIndex(x => x.row[4] === 'info');
      outbox.splice(Math.max(i, 0), 1);
    }
    timer ||= setTimeout(() => { timer = 0; flush(); }, 5000); // a few seconds' rows go in one request
    return outbox;
  });
}

let flushing = false;
export async function flush() {
  if (flushing) return;
  flushing = true;
  try {
    for (;;) {
      await chain;
      const { settings = {}, outbox = [], logError = '' } = await chrome.storage.local.get(['settings', 'outbox', 'logError']);
      if (!settings.logUrl || !outbox.length) return;
      const batch = outbox.slice(0, 200);
      const error = await postRows(settings.logUrl, batch.map(x => x.row));
      if (error !== logError) await chrome.storage.local.set({ logError: error });
      if (error) return; // the heartbeat tries again in a minute
      const sent = new Set(batch.map(x => x.n));
      await edit(q => q.filter(x => !sent.has(x.n)));
    }
  } finally {
    flushing = false;
  }
}
