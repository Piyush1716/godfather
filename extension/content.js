// Runs on the BuyLeads page: hands the page's embedded lead data to the background, reloads when told.
let lastInput = 0;
for (const ev of ['mousedown', 'keydown', 'wheel', 'touchstart']) {
  addEventListener(ev, () => { lastInput = Date.now(); }, { capture: true, passive: true });
}

const script = [...document.scripts].find(s => s.textContent.includes('window.__BL_DATA__='));
chrome.runtime.sendMessage({ type: 'scan', text: script ? script.textContent : null });

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.type !== 'reload') return;
  if (Date.now() - lastInput < 8000) return reply('busy'); // don't yank the page while you're using it
  reply('ok');
  location.reload();
});
