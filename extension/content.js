// Runs on the BuyLeads page: forwards every lead capture from page-hook.js to the background,
// and reloads the page when the background says so.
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

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.type !== 'reload') return;
  if (Date.now() - lastInput < 8000) return reply('busy'); // don't reload under a click or typing
  reply('ok');
  location.reload();
});
