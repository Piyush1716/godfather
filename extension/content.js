// Runs on the BuyLeads page: forwards every lead capture from page-hook.js to the background,
// and reloads the page when the background says so.
// Our own crashes go to the log sheet (not the page's).
addEventListener('error', e => {
  if (e.filename?.startsWith('chrome-extension://')) chrome.runtime.sendMessage({ type: 'error', where: 'BuyLeads page', message: e.message });
});

let lastInput = 0;
for (const ev of ['mousedown', 'keydown', 'touchstart']) { // scrolling deliberately does not pause
  addEventListener(ev, () => { lastInput = Date.now(); }, { capture: true, passive: true });
}

let gotData = false;
document.addEventListener('blw:data', e => {
  try {
    const { json, source } = JSON.parse(e.detail);
    gotData = true;
    chrome.runtime.sendMessage({ type: 'scan', json, source, visible: document.visibilityState });
  } catch { /* malformed capture */ }
});
document.dispatchEvent(new CustomEvent('blw:ready')); // hands over anything captured before we attached

// No lead data 20 s after load: report what the page looks like so the cause can be pinned down.
setTimeout(() => {
  if (gotData) return;
  let hook = null;
  document.addEventListener('blw:diagdata', e => { hook = JSON.parse(e.detail); }, { once: true });
  document.dispatchEvent(new CustomEvent('blw:diag'));
  const diag = {
    visible: document.visibilityState, // was the tab on screen while it loaded?
    cards: (document.body?.innerText.match(/Contact Buyer Now/gi) || []).length, // leads shown on the page
    hook: hook || 'did not reply',
    title: document.title.slice(0, 60),
    chrome: navigator.userAgent.match(/Chrome\/(\d+)/)?.[1],
  };
  chrome.runtime.sendMessage({ type: 'scan', json: '', diag, visible: diag.visible });
}, 20000);

// Auto-buy: page-hook.js does the click (it can see the page's own data); we pass messages both ways.
let buyingAt = 0;
document.addEventListener('blw:buyreply', e => {
  buyingAt = 0;
  try { chrome.runtime.sendMessage({ type: 'buyreply', ...JSON.parse(e.detail) }); } catch { /* extension reloaded */ }
});

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.type === 'buy') {
    document.addEventListener('blw:buyclick', e => {
      const r = JSON.parse(e.detail);
      if (r.ok) buyingAt = Date.now();
      reply(r);
    }, { once: true });
    document.dispatchEvent(new CustomEvent('blw:buy', { detail: JSON.stringify({ id: msg.id, title: msg.title }) }));
    return true; // the answer comes after the click
  }
  if (msg.type !== 'reload') return;
  if (Date.now() - lastInput < 8000) return reply('busy'); // don't reload under a click or typing
  if (Date.now() - buyingAt < 20000) return reply('busy'); // or while a purchase waits for IndiaMART's answer
  reply('ok');
  location.reload();
});
