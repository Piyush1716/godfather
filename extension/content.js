// Runs on the BuyLeads page: hands the page's lead data to the background, reloads when told.
let lastInput = 0;
for (const ev of ['mousedown', 'keydown', 'touchstart']) { // scrolling deliberately does not pause
  addEventListener(ev, () => { lastInput = Date.now(); }, { capture: true, passive: true });
}

// Ask page-hook.js (page world) for its copy of window.__BL_DATA__; the event round-trip is synchronous.
let json = '';
document.addEventListener('blw:data', e => { json = e.detail; }, { once: true });
document.dispatchEvent(new CustomEvent('blw:get'));
// Fallback: the inline script, in case it is still in the page.
const script = json ? null : [...document.scripts].find(s => s.textContent.includes('window.__BL_DATA__='));
chrome.runtime.sendMessage({ type: 'scan', json, text: script ? script.textContent : null });

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.type !== 'reload') return;
  if (Date.now() - lastInput < 8000) return reply('busy'); // don't reload under a click or typing
  reply('ok');
  location.reload();
});
