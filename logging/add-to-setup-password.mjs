// Adds the log sheet link to the encrypted setup values in extension/lib.js, so "Fill settings" fills it too.
// Run: node logging/add-to-setup-password.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { SEALED, seal, unseal } from '../extension/lib.js';

const io = createInterface({ input: process.stdin, output: process.stdout });
const password = await io.question('Setup password: ');
const logUrl = (await io.question('Log sheet link (…/exec?key=…): ')).trim();
io.close();
if (!logUrl.startsWith('https://script.google.com/')) throw new Error('that is not a script.google.com link');

const file = new URL('../extension/lib.js', import.meta.url);
const next = await seal({ ...(await unseal(SEALED, password)), logUrl }, password); // throws on a wrong password
writeFileSync(file, readFileSync(file, 'utf8').replace(SEALED, next));
console.log('Done. Commit and push extension/lib.js.');
