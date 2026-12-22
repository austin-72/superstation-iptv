// 3.0.10: found by running every test on everything put together.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const http = require('http');
const { spawn } = require('child_process');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 60000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await fn()) return true; await wait(25); } return false; };
const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });

test('the front: a page asked for just as the server crashes is answered (it hung for minutes)', { skip: process.platform === 'win32' && 'signals', timeout: 180000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whole310-'));
  const lib = JSON.stringify(path.join(__dirname, '..', 'lib', 'front.js'));
  // A server that starts at once, and says which process it is.
  fs.writeFileSync(path.join(dir, 'child.js'), `const F = require(${lib});\nF.attachToFront(require('http').createServer((q, r) => r.end('real ' + process.pid)));\nF.tellFrontReady();\nprocess.on('SIGTERM', () => process.exit(0));\n`);
  const port = await freePort();
  fs.writeFileSync(path.join(dir, 'front.js'), `require(${lib}).startFront({ script: ${JSON.stringify(path.join(dir, 'child.js'))}, port: ${port}, host: '127.0.0.1', dataDir: ${JSON.stringify(dir)} });\n`);
  const front = spawn(process.execPath, [path.join(dir, 'front.js')], { stdio: 'ignore' });
  const get = (ms = 60000) => new Promise((ok) => {
    const r = http.get({ port, host: '127.0.0.1', agent: false, path: '/', headers: { Accept: 'text/html' } }, (x) => { let b = ''; x.on('data', (d) => { b += d; }); x.on('end', () => ok({ status: x.statusCode, text: b })); });
    r.on('error', () => ok({ status: 0, text: '' }));
    r.setTimeout(ms, () => { ok({ status: 'nothing', text: '' }); r.destroy(); });
  });
  try {
    let a;
    assert.ok(await until(async () => (a = await get()).status === 200), 'it starts');
    const pid = Number(a.text.split(' ')[1]);
    // It stops reading (as in its last moment), three people come, and then it's gone.
    process.kill(pid, 'SIGSTOP');
    const three = [get(20000), get(20000), get(20000)];
    await wait(300);
    process.kill(pid, 'SIGKILL');
    for (const r of await Promise.all(three)) { assert.strictEqual(r.status, 503); assert.match(r.text, /Back in a moment/); }
    // And the next one is there as usual; what it took is its own (the front lets go of it: the connection ends when it ends it).
    let b;
    assert.ok(await until(async () => (b = await get()).status === 200), 'it starts again');
    assert.notStrictEqual(Number(b.text.split(' ')[1]), pid);
    const ended = await new Promise((ok) => { let t = ''; const s = net.connect(port, '127.0.0.1', () => s.write('GET / HTTP/1.1\r\nHost: a\r\nConnection: close\r\n\r\n')); s.on('data', (d) => { t += d; }); s.on('error', () => ok('error')); s.on('end', () => { ok(t); s.destroy(); }); s.setTimeout(20000, () => { ok('left open'); s.destroy(); }); });
    assert.match(ended, /real \d+/);
  } finally {
    const gone = new Promise((ok) => front.on('exit', ok));
    front.kill('SIGTERM'); await Promise.race([gone, wait(5000)]); try { front.kill('SIGKILL'); } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
