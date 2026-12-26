import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// Runs the real lock helper the way Chrome does (a .bat through cmd, length-prefixed JSON on stdin/stdout).
const win = process.platform === 'win32';
const appData = mkdtempSync(join(tmpdir(), 'blw-'));
const bat = join(appData, 'blw-lock.bat');
if (win) writeFileSync(bat, `@powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${resolve('extension/host/blw-lock.ps1')}"\r\n`);

function helper() {
  const p = spawn('cmd.exe', ['/d', '/c', bat], { env: { ...process.env, LOCALAPPDATA: appData } });
  let buf = Buffer.alloc(0), seq = 0;
  const waiting = {};
  p.stdout.on('data', d => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 4 && buf.length >= 4 + buf.readInt32LE(0)) {
      const m = JSON.parse(buf.subarray(4, 4 + buf.readInt32LE(0)).toString());
      buf = buf.subarray(4 + buf.readInt32LE(0));
      waiting[m.id](m);
    }
  });
  const ask = (op, key) => new Promise(done => {
    const id = ++seq, body = Buffer.from(JSON.stringify({ id, op, key }));
    waiting[id] = done;
    const len = Buffer.alloc(4);
    len.writeInt32LE(body.length);
    p.stdin.write(Buffer.concat([len, body]));
  });
  return { ask, close: () => p.stdin.end() };
}

test('two profiles claiming the same lead: exactly one wins', { skip: !win, timeout: 30000 }, async () => {
  const a = helper(), b = helper();
  try {
    await Promise.all([a.ask('count', 'warmup'), b.ask('count', 'warmup')]);
    for (let i = 0; i < 20; i++) {
      const [ra, rb] = await Promise.all([a.ask('claim', 'buy_' + i), b.ask('claim', 'buy_' + i)]);
      assert.equal(ra.ok + rb.ok, 1, `lead ${i}: ${JSON.stringify([ra, rb])}`);
    }
    assert.equal((await a.ask('claim', 'buy_0')).ok, false); // still taken later
    await a.ask('claim', 'spent_2026-12-21_1');
    await b.ask('claim', 'spent_2026-12-21_2');
    await a.ask('claim', 'spent_2026-12-20_3');
    assert.equal((await b.ask('count', 'spent_2026-12-21_')).n, 2);
    assert.equal((await a.ask('name', 'pc')).name, process.env.COMPUTERNAME);
    assert.ok((await a.ask('claim', '../evil')).err); // keys can't leave the folder
  } finally {
    a.close();
    b.close();
  }
});
