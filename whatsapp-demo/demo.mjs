// GREEN-API demo, separate from the extension.
//   node --env-file=whatsapp-demo/.env whatsapp-demo/demo.mjs          -> check link, list groups
//   node --env-file=whatsapp-demo/.env whatsapp-demo/demo.mjs send     -> send a test lead to TO
import assert from 'node:assert';

// A phone number becomes <digits>@c.us; a group id (...@g.us) passes through.
const chatId = to => to.includes('@') ? to : to.replace(/\D/g, '') + '@c.us';
assert.equal(chatId('+91 98765-43210'), '919876543210@c.us');
assert.equal(chatId('120363000000000000@g.us'), '120363000000000000@g.us');

const { API_URL, ID_INSTANCE, API_TOKEN, TO } = process.env;
if (!API_URL || !ID_INSTANCE || !API_TOKEN) {
  console.error('Fill API_URL, ID_INSTANCE and API_TOKEN in whatsapp-demo/.env');
  process.exit(1);
}

async function call(method, body) {
  const res = await fetch(`${API_URL.replace(/\/$/, '')}/waInstance${ID_INSTANCE}/${method}/${API_TOKEN}`, body && {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} failed: HTTP ${res.status} ${text}`);
  return JSON.parse(text);
}

const { stateInstance } = await call('getStateInstance');
console.log('Instance state:', stateInstance);
if (stateInstance !== 'authorized') {
  console.error('Not linked. Scan the QR code in the GREEN-API console with the spare phone.');
  process.exit(1);
}

if (process.argv[2] === 'send') {
  if (!TO) throw new Error('Set TO in whatsapp-demo/.env (your number with 91, or a group id)');
  const { idMessage } = await call('sendMessage', {
    chatId: chatId(TO),
    message: '🔔 *DEMO lead picked up*\nProduct: Stainless Steel Pipe\nQty: 500 kg\nCity: Pune\n(test message, not a real lead)',
  });
  console.log('Sent. Message id:', idMessage);
} else {
  const groups = (await call('getContacts')).filter(c => c.id.endsWith('@g.us'));
  console.log(groups.length ? 'Groups:' : 'No groups found yet.');
  for (const g of groups) console.log(`  ${g.id}  ${g.name}`);
}
