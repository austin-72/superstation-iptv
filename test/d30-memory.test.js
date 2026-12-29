// 3.2.1: the server is started without Node's idle clean-ups of all of its memory, where there's memory to spare; an option this Node doesn't
// know is left out instead of keeping it from starting. And My channels in Admin.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');

const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** The front with a small server of ours behind it: → what it printed, once `done` is in there. */
async function front(extras, child, done, ms = 30000) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-')), port = await freePort();
  fs.writeFileSync(path.join(dir, 'child.js'), child);
  fs.writeFileSync(path.join(dir, 'front.js'), `require(${JSON.stringify(path.join(__dirname, '..', 'lib', 'front.js'))}).startFront({ script: ${JSON.stringify(path.join(dir, 'child.js'))}, extras: ${JSON.stringify(extras)}, port: ${port}, host: '127.0.0.1', dataDir: ${JSON.stringify(dir)} });`);
  const p = spawn(process.execPath, [path.join(dir, 'front.js')], { env: { ...process.env, DATA_DIR: dir, NODE_OPTIONS: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  const t = Date.now();
  while (Date.now() - t < ms && !done.test(out)) await wait(50);
  const gone = new Promise((ok) => p.once('exit', ok));
  p.kill('SIGTERM'); await Promise.race([gone, wait(5000)]); try { p.kill('SIGKILL'); } catch {}
  fs.rmSync(dir, { recursive: true, force: true });
  return out;
}
const CHILD = 'console.log("options " + process.execArgv.join(" ") + " end"); process.send({ ready: true, takes: true }); process.on("SIGTERM", () => process.exit(0)); setInterval(() => {}, 1000);';

test('the options for its memory go to the server; one this Node doesn’t know is left out, and the server starts all the same', { timeout: 120000 }, async () => {
  assert.match(await front(['--no-memory-reducer', '--max-semi-space-size=32'], CHILD, /end/), /options --no-memory-reducer --max-semi-space-size=32 end/);
  const out = await front(['--no-such-thing-in-any-node'], CHILD, /end/);
  assert.match(out, /doesn’t know --no-such-thing-in-any-node: going on without/);
  assert.match(out, /options  end/);
  assert.strictEqual((out.match(/Starting it again/g) || []).length, 0, 'not taken for a crash');
});

test('a server that stops by itself with that same code later on is started again as usual', { timeout: 60000 }, async () => {
  const out = await front([], 'process.exit(9)', /Starting it again/);
  assert.match(out, /exit code 9/);
});

test('which computers: 7 GB and more, and not where somebody chose for themselves', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const m = /const room = [\s\S]*?const extras = [^\n]*\n/.exec(src);
  assert.ok(m, 'where it is decided');
  const at = (gb, limit, argv, opts) => new Function('os', 'most', 'process', m[0] + 'return extras;')({ totalmem: () => gb * 1073741824 }, limit ? limit * 1073741824 : Infinity, { execArgv: argv || [], env: { NODE_OPTIONS: opts } });
  assert.deepStrictEqual(at(24), ['--no-memory-reducer', '--max-semi-space-size=32']);
  assert.deepStrictEqual(at(4), [], 'a small computer: what isn’t needed is given back');
  assert.deepStrictEqual(at(64, 4), [], 'a container that may use 4 GB');
  assert.deepStrictEqual(at(24, 0, ['--max-semi-space-size=64']), []);
  assert.deepStrictEqual(at(24, 0, [], '--max-old-space-size=900 --memory-reducer'), []);
});

test('My channels: what can be chosen from is worked out once for a catalogue, not at every opening', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'mychannels.js'), 'utf8');
  const M = new Function(`return class { constructor(c) { this.catalog = c; this.made = 0; } _makeOptions() { return { n: ++this.made }; } ${/ {2}options\(\) \{[\s\S]*?\n {2}\}/.exec(src)[0]} }`)();
  const c = { items: [], version: 1 }, m = new M(c);
  assert.strictEqual(m.options(), m.options()); assert.strictEqual(m.made, 1);
  c.version = 2; assert.strictEqual(m.options().n, 2); c.items = [1]; assert.strictEqual(m.options().n, 3);
});
