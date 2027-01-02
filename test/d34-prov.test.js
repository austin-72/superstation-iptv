// 3.4.0, between the server and the providers: real bytes through the relay, the shared connection of a party and the
// picture store, with providers that don't behave.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const { relayUrl } = require('../lib/streamrelay');
const { ConnTest } = require('../lib/conntest');
const { ImgProxy } = require('../lib/imgproxy');
const { Fanout, CHUNK } = require('../lib/fanout');

const SECRET = 'test-secret-0123456789abcdef';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await wait(25); } return fn(); };
const freePort = () => require('./free-port')();
const serve = (fn) => new Promise((ok) => { const srv = http.createServer(fn); srv.listen(0, '127.0.0.1', () => ok({ srv, port: srv.address().port, base: `http://127.0.0.1:${srv.address().port}`, close: () => { srv.closeAllConnections(); srv.close(); } })); });
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), n));

async function startRelay(env) {
  const port = await freePort();
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'relay', 'relay.js')], { env: { ...process.env, RELAY_SECRET: SECRET, PORT: String(port), RELAY_CACHE_DIR: tmp('relay-cache-'), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { out += d; });
  await until(() => /Stream relay/.test(out));
  assert.match(out, /Stream relay/, out);
  return { p, base: `http://127.0.0.1:${port}`, out: () => out };
}

/**
 * A name server of our own inside the relay: the file `ctl` says what each name answers ({ host: [addresses] | 'fail' |
 * 'hang' }), and public addresses lead to this machine (one that starts "203.0.113.9" answers late, "198.51.100." never).
 */
function pretendNames() {
  const dir = tmp('names-'), ctl = path.join(dir, 'names.json'), log = path.join(dir, 'asked.log'), pre = path.join(dir, 'pre.js');
  fs.writeFileSync(pre, `
const dns = require('dns'), fs = require('fs'), { TCP } = process.binding('tcp_wrap');
const real = dns.lookup;
const answer = (host, options, cb) => {
  if (typeof options === 'function') { cb = options; options = {}; }
  const o = JSON.parse(fs.readFileSync(${JSON.stringify(ctl)}, 'utf8'))[host];
  if (o === undefined) return real(host, options, cb);
  fs.appendFileSync(${JSON.stringify(log)}, host + '\\n');
  if (o === 'hang') return;
  if (o === 'fail') return setTimeout(() => cb(Object.assign(new Error('getaddrinfo EAI_AGAIN ' + host), { code: 'EAI_AGAIN' })), 5);
  const all = o.map((a) => ({ address: a, family: a.includes(':') ? 6 : 4 }));
  setTimeout(() => (options && options.all ? cb(null, all) : cb(null, all[0].address, all[0].family)), 5);
};
dns.lookup = answer;
dns.promises.lookup = (h, o) => new Promise((ok, no) => answer(h, o || {}, (e, a, f) => (e ? no(e) : ok(o && o.all ? a : { address: a, family: f }))));
const connect = TCP.prototype.connect;
TCP.prototype.connect = function (req, address, port) {
  if (/^198\\.51\\.100\\./.test(address)) return -101; // ENETUNREACH
  if (/^203\\.0\\.113\\./.test(address)) {
    if (/\\.9$/.test(address)) { const done = req.oncomplete; req.oncomplete = function (...a) { setTimeout(() => done.apply(this, a), 400); }; }
    return connect.call(this, req, '127.0.0.1', port);
  }
  return connect.call(this, req, address, port);
};`);
  const say = (o) => fs.writeFileSync(ctl, JSON.stringify(o));
  say({});
  return { env: { NODE_OPTIONS: `--require ${pre} --no-deprecation` }, say, asked: () => { try { return fs.readFileSync(log, 'utf8').trim().split('\n').length; } catch { return 0; } } };
}

test('the relay: a name server that doesn’t answer for a moment doesn’t stop a channel, and isn’t a refusal', { timeout: 60000 }, async () => {
  const pv = await serve((req, res) => {
    if (req.url.endsWith('.m3u8')) { res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' }); return res.end('#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\na.ts\n#EXTINF:4,\nb.ts\n'); }
    res.writeHead(200, { 'Content-Type': 'video/mp2t', Connection: 'close' }); res.end('TS' + req.url);
  });
  const dns = pretendNames();
  const r = await startRelay(dns.env);
  try {
    const at = (p) => relayUrl(r.base, SECRET, `http://tv.provider.example:${pv.port}${p}`);
    // Not known yet, and it can't be looked up: no answer from the provider (tried again by the player), not its "no".
    dns.say({ 'tv.provider.example': 'fail' });
    let x = await fetch(at('/live/ch.m3u8'));
    assert.strictEqual(x.status, 502, await x.text());
    dns.say({ 'tv.provider.example': ['203.0.113.7'] });
    const list = await (await fetch(at('/live/ch.m3u8'))).text();
    const segs = list.split('\n').filter((l) => l.startsWith('/e/'));
    assert.strictEqual(segs.length, 2);
    for (let i = 0; i < 5; i++) assert.strictEqual(await (await fetch(r.base + segs[0])).text(), 'TS/live/a.ts');
    assert.ok(dns.asked() <= 2, `asked ${dns.asked()} times for one name`);
    // The name server goes away: the channel carries on.
    dns.say({ 'tv.provider.example': 'fail' });
    x = await fetch(r.base + segs[1]);
    assert.strictEqual(x.status, 200);
    assert.strictEqual(await x.text(), 'TS/live/b.ts');
    // A private address is still refused, by name too.
    dns.say({ 'inside.provider.example': ['127.0.0.1'], 'both.provider.example': ['203.0.113.7', '10.0.0.1'] });
    for (const h of ['inside', 'both']) assert.strictEqual((await fetch(relayUrl(r.base, SECRET, `http://${h}.provider.example:${pv.port}/x.ts`))).status, 403, h);
  } finally { r.p.kill(); pv.close(); }
});

test('the relay: a provider far away, with a second address that can’t be reached, still plays', { timeout: 60000 }, async () => {
  const pv = await serve((req, res) => { res.writeHead(200, { 'Content-Type': 'video/mp2t', Connection: 'close' }); res.end('TS' + req.url); });
  const dns = pretendNames();
  dns.say({ 'far.provider.example': ['203.0.113.9', '198.51.100.1'] });
  const r = await startRelay(dns.env);
  try {
    const x = await fetch(relayUrl(r.base, SECRET, `http://far.provider.example:${pv.port}/ch.ts`));
    assert.strictEqual(x.status, 200, await x.clone().text());
    assert.strictEqual(await x.text(), 'TS/ch.ts');
  } finally { r.p.kill(); pv.close(); }
});

test('this server reaches such a provider too', { timeout: 60000 }, async () => {
  const pv = await serve((req, res) => { res.writeHead(200, { 'Content-Type': 'text/plain', Connection: 'close' }); res.end('a list'); });
  const dns = pretendNames();
  dns.say({ 'far.provider.example': ['203.0.113.9', '198.51.100.1'] });
  try {
    const code = `require(${JSON.stringify(path.join(__dirname, '..', 'lib', 'net.js'))}).fetchAny('http://far.provider.example:${pv.port}/').then((r) => r.text()).then((t) => console.log(t), (e) => console.log(String(e.cause || e)))`;
    const p = spawn(process.execPath, ['-e', code], { env: { ...process.env, ...dns.env } });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    await new Promise((ok) => p.on('exit', ok));
    assert.strictEqual(out.trim(), 'a list');
  } finally { pv.close(); }
});

test('the relay: a notice sent in place of a film isn’t kept as the film', { timeout: 60000 }, async () => {
  const NOTICE = Buffer.alloc(900e3, 3), FILM = Buffer.alloc(30e6, 9);
  let paid = false, asked = 0;
  const pv = await serve((req, res) => {
    asked++;
    const all = paid ? FILM : NOTICE, m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''), a = m ? +m[1] : 0;
    res.writeHead(m ? 206 : 200, { 'Content-Type': 'video/mp4', 'Content-Length': all.length - a, ...(m ? { 'Content-Range': `bytes ${a}-${all.length - 1}/${all.length}` } : {}) });
    res.end(all.subarray(a));
  });
  const dir = tmp('relay-cache-');
  let r = await startRelay({ RELAY_ALLOW_PRIVATE: '1', RELAY_CACHE_DIR: dir });
  const at = (x, n, d) => relayUrl(r.base, SECRET, `${pv.base}/movie/u${n}/p/${n}.mp4`, {}, 600, { w: 1, i: 'f' + n, ...(d ? { d } : {}) });
  const size = async (u) => Number(((await fetch(u, { headers: { Range: 'bytes=0-99' } }).then(async (y) => { await y.arrayBuffer(); return y; })).headers.get('content-range') || '').split('/')[1]);
  try {
    assert.strictEqual(await size(at(r, 1, 1500)), NOTICE.length);
    assert.strictEqual(await size(at(r, 2)), NOTICE.length); // (its length not known)
    // The same play goes on: no new request for its next piece.
    const n = asked;
    assert.strictEqual(await size(at(r, 1, 1500)), NOTICE.length);
    assert.strictEqual(asked, n);
    await wait(500);
    assert.deepStrictEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.json')), [], 'not written down for after a restart');
    // Renewed: the next time it's the film, and that is kept.
    paid = true;
    await wait(3100);
    assert.strictEqual(await size(at(r, 1, 1500)), FILM.length);
    assert.strictEqual(await size(at(r, 2)), FILM.length);
    assert.ok(await until(() => fs.readdirSync(dir).filter((f) => f.endsWith('.json')).length === 2), 'kept');
    const k = asked;
    await wait(3100);
    assert.strictEqual(await size(at(r, 1, 1500)), FILM.length);
    assert.strictEqual(asked, k, 'from its disk');
  } finally { r.p.kill(); pv.close(); }
});

/** The app's side of a party's shared stream. */
async function party(opts) {
  const fan = new Fanout({ fetch, ...opts });
  const a = await serve((req, res) => { const u = new URL(req.url, 'http://x'); fan.handle(req, res, u.searchParams).catch((e) => { res.writeHead(e.status || 500); res.end(String(e.message)); }); });
  return { fan, at: (t) => a.base + fan.sign({ p: 'party1', k: 'x', ...t }), close: () => { for (const b of [...fan.ts.values()]) fan._close(b); a.close(); } };
}
const part = async (url, range) => { const r = await fetch(url, { headers: { Range: range } }); return { status: r.status, range: r.headers.get('content-range'), body: Buffer.from(await r.arrayBuffer()) }; };

test('a party’s film: a provider that doesn’t do ranges doesn’t fill the memory; one that lies about them isn’t believed', { timeout: 60000 }, async () => {
  const SIZE = 300e6 | 0, byte = (i) => (i >> 10) & 255, bytes = (a, n) => { const b = Buffer.alloc(n); for (let i = 0; i < n; i++) b[i] = byte(a + i); return b; };
  let sent = 0;
  const pour = (res, a, n) => { const go = () => { while (n > 0 && !res.destroyed) { const k = Math.min(n, 1 << 20); n -= k; sent += k; const ok = res.write(bytes(a, k)); a += k; if (!ok) return res.once('drain', go); } res.end(); }; go(); };
  const pv = await serve((req, res) => {
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''), a = +m[1], b = Math.min(+m[2], SIZE - 1);
    const head = (s, from, to) => res.writeHead(s, { 'Content-Type': 'video/mp4', 'Content-Length': to - from + 1, ...(s === 206 ? { 'Content-Range': `bytes ${from}-${to}/${SIZE}` } : {}) });
    if (req.url === '/whole.mp4') { head(200, 0, SIZE - 1); return pour(res, 0, SIZE); } // no ranges at all
    if (req.url === '/on.mp4') { head(206, a, SIZE - 1); return pour(res, a, SIZE - a); } // … to the end, whatever was asked
    if (req.url === '/down.mp4') { const from = a - (a % 3000000); head(206, from, b); return pour(res, from, b - from + 1); } // from a round number
    if (req.url === '/less.mp4') { const to = Math.min(b, a + 999999); head(206, a, to); return pour(res, a, to - a + 1); } // a megabyte at most
  });
  const p = await party();
  try {
    let x = await fetch(p.at({ u: pv.base + '/whole.mp4', m: 'file' }), { headers: { Range: 'bytes=0-' } });
    assert.strictEqual(x.status, 502, 'everybody plays it themselves');
    assert.ok(sent < 60e6, `${Math.round(sent / 1e6)} MB read of it`);
    for (const f of ['on', 'down', 'less']) {
      sent = 0;
      const url = p.at({ u: `${pv.base}/${f}.mp4`, m: 'file' });
      const at = 5 * CHUNK + 777, y = await part(url, `bytes=${at}-`);
      assert.strictEqual(y.status, 206, f);
      assert.strictEqual(y.range, `bytes ${at}-${6 * CHUNK - 1}/${SIZE}`, f);
      assert.ok(y.body.equals(bytes(at, CHUNK - 777)), `${f}: the right bytes`);
      await wait(300);
      assert.ok(sent < 60e6, `${f}: ${Math.round(sent / 1e6)} MB read for two pieces of 2`);
    }
  } finally { p.close(); pv.close(); }
});

const pkt = (pid, fill, start) => { const b = Buffer.alloc(188, fill); b[0] = 0x47; b[1] = (start ? 0x40 : 0) | (pid >> 8); b[2] = pid & 255; b[3] = 0x10; return b; };

/** A piece of a channel `ms` long from `at` (ms), in `n` packets, its clock in the first. */
const spell = (at, n) => {
  const c = pkt(0x100, 0), t = Math.round(at * 90);
  c[3] = 0x30; c[4] = 7; c[5] = 0x10; c[6] = (t / 0x2000000) & 255; c[7] = (t >> 17) & 255; c[8] = (t >> 9) & 255; c[9] = (t >> 1) & 255; c[10] = (t & 1) << 7;
  return Buffer.concat([c, ...Array.from({ length: n - 1 }, (_, i) => pkt(0x100, i & 255))]);
};

test('a party’s channel sent faster than somebody takes it: nobody is dropped, nothing is missing', { timeout: 60000 }, async () => {
  const N = 50; // ten minutes of a channel, all at once
  const all = Buffer.concat(Array.from({ length: N }, (_, i) => spell(i * 9000, 4000)));
  const pv = await serve((req, res) => { res.writeHead(200, { 'Content-Type': 'video/mp2t' }); let at = 0; const go = () => { while (at < all.length) { const ok = res.write(all.subarray(at, at += 65536)); if (!ok) return res.once('drain', go); } res.end(); }; go(); });
  const p = await party({ slowBytes: 2e6 });
  try {
    const url = p.at({ u: pv.base + '/ts', m: 'ts' });
    const read = (slow) => new Promise((ok) => http.get(url, (res) => {
      const parts = [];
      res.on('data', (d) => { parts.push(d); if (slow) { res.pause(); setTimeout(() => res.resume(), 2); } });
      res.on('close', () => ok({ body: Buffer.concat(parts), whole: res.complete }));
    }));
    const got = await Promise.all([read(false), read(true)]);
    for (const g of got) { assert.ok(g.whole, `cut off after ${g.body.length} of ${all.length}`); assert.ok(g.body.equals(all)); }
  } finally { p.close(); pv.close(); }
});

test('pictures: one slow one doesn’t take its server’s others away; a logo in use isn’t lost when its server has gone', { timeout: 60000 }, async () => {
  const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), NEW = Buffer.concat([PNG, PNG]);
  let gone = false, png = PNG;
  const asked = [];
  const pv = await serve((req, res) => {
    asked.push(req.url);
    if (gone) return res.destroy();
    if (req.url === '/silent.png') return; // (never answered)
    res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': png.length });
    if (req.url !== '/slow.png') return res.end(png);
    res.write(png.subarray(0, 4)); setTimeout(() => res.end(png.subarray(4)), 7000); // (over six seconds, but it comes)
  });
  const px = new ImgProxy(tmp('img-'), { fetch, allowed: () => true });
  const u = (n) => `${pv.base}/${n}.png`, got = (n) => px.get(u(n)).then((x) => fs.readFileSync(x.file), () => null);
  const age = (n, days) => { const f = path.join(px.dir, px.name(u(n)) + '.png'), t = Date.now() / 1000 - days * 86400; fs.utimesSync(f, t, t); return f; };
  try {
    assert.ok(PNG.equals(await got('a')));
    const [silent, slow, b] = await Promise.all([got('silent'), got('slow'), got('b')]);
    assert.strictEqual(silent, null);
    assert.ok(slow && slow.equals(PNG), 'the slow one came');
    assert.ok(b && b.equals(PNG));
    assert.ok(PNG.equals(await got('c')), 'the others still come');
    // Three weeks on: shown at once, and fetched anew for the next time.
    png = NEW;
    age('a', 22);
    assert.ok(PNG.equals(await got('a')));
    assert.ok(await until(async () => NEW.equals(await got('a'))));
    // Its server has gone: the logo stays (and isn't asked for at every look).
    gone = true;
    const f = age('b', 29), f2 = age('c', 29);
    const n = asked.length;
    for (let i = 0; i < 4; i++) { assert.ok(PNG.equals(await got('b'))); await wait(150); }
    assert.strictEqual(asked.slice(n).length, 1);
    assert.ok(PNG.equals(await got('c'))); await wait(50);
    await px.sweep();
    for (const x of [f, f2]) assert.ok(fs.existsSync(x) && Date.now() - fs.statSync(x).mtimeMs < 20 * 86400e3);
  } finally { clearTimeout(px._sweepTimer); pv.close(); }
});

/** A provider of one film: every connection to it noted ({ from, sent, open }); `how(n, req)` may say how the nth goes. */
async function films(SIZE, how = () => ({})) {
  const conns = [], FILM = Buffer.alloc(SIZE);
  for (let i = 0; i < SIZE; i += 4) FILM.writeUInt32LE(i * 7 >>> 0, i);
  const pv = await serve((req, res) => {
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''), from = m ? +m[1] : 0, c = { from, sent: 0, open: true }, o = how(conns.length, req) || {};
    conns.push(c);
    res.on('close', () => { c.open = false; });
    if (o.no) { res.writeHead(o.no); return res.end(); }
    res.writeHead(m ? 206 : 200, { 'Content-Type': 'video/mp4', 'Content-Length': SIZE - from, ...(m ? { 'Content-Range': `bytes ${from}-${SIZE - 1}/${SIZE}` } : {}) });
    const go = () => { while (from + c.sent < SIZE && !res.destroyed) { if (o.hangAt && c.sent >= o.hangAt) return; if (o.dropAt && c.sent >= o.dropAt) return res.destroy(); const at = from + c.sent, n = Math.min(65536, SIZE - at); c.sent += n; if (!res.write(FILM.subarray(at, at + n))) return res.once('drain', go); } res.end(); };
    go();
  });
  return { ...pv, FILM, conns };
}
/** Plays an address: reads it (`rate`: bytes a second), pausing once for `pause` ms after `after` bytes. */
const watch = (url, { pause = 0, after = 0, rate = 0 } = {}) => new Promise((ok) => http.get(url, { agent: false }, (res) => {
  const parts = []; let n = 0, rested = !pause;
  const end = () => ok({ body: Buffer.concat(parts), whole: res.complete });
  const t0 = Date.now();
  res.on('data', (d) => { parts.push(d); n += d.length; if (rate) { const early = t0 + n / rate * 1000 - Date.now(); if (early > 20) { res.pause(); setTimeout(() => res.resume(), early); } } if (!rested && n >= after) { rested = true; res.pause(); setTimeout(() => res.resume(), pause); } });
  res.on('error', () => {}); res.on('close', end);
}));

test('the relay: a viewer who takes nothing for a while isn’t cut off from a film that’s only passed on; a silent provider is', { timeout: 60000 }, async () => {
  const pv = await films(60e6, (n) => (n === 2 ? { hangAt: 1e6 } : {}));
  const r = await startRelay({ RELAY_ALLOW_PRIVATE: '1', RELAY_SILENT_MS: '400' });
  try {
    const u = relayUrl(r.base, SECRET, pv.base + '/f.mp4');
    const a = await watch(u, { pause: 1500, after: 3e6 });
    assert.ok(a.whole && a.body.equals(pv.FILM), `${a.body.length} bytes came`);
    assert.strictEqual(pv.conns.length, 1, 'over one connection');
    // Gone without a word (it takes nothing, for good): the provider is let go of all the same.
    const b = watch(u, { pause: 8000, after: 3e6 });
    assert.ok(await until(() => pv.conns.length === 2 && !pv.conns[1].open, 6000), 'let go of');
    assert.ok(!(await b).whole);
    // The provider silent, with the viewer waiting.
    const t = Date.now(), c = await watch(u);
    assert.ok(!c.whole && Date.now() - t < 3000);
  } finally { r.p.kill(); pv.close(); }
});

test('the relay: a provider that goes quiet in the middle of a film, with somebody waiting, is asked again from there', { timeout: 60000 }, async () => {
  const pv = await films(9e6, (n) => (n === 0 ? { hangAt: 3e6 } : {}));
  const r = await startRelay({ RELAY_ALLOW_PRIVATE: '1', RELAY_STUCK_MS: '700' });
  try {
    const t = Date.now(), a = await watch(relayUrl(r.base, SECRET, pv.base + '/movie/u/p/1.mp4', {}, 600, { w: 1, i: 'a', d: 60 }));
    assert.ok(a.whole && a.body.equals(pv.FILM), `${a.body.length} bytes came`);
    assert.ok(Date.now() - t < 6000, `in ${Date.now() - t} ms`);
    assert.strictEqual(pv.conns.length, 2);
    assert.ok(pv.conns[1].from > 2e6, 'from there, not from the start');
  } finally { r.p.kill(); pv.close(); }
});

test('through an outgoing proxy: the same, for a film this server passes on', { timeout: 60000 }, async () => {
  const pv = await films(40e6, (n) => (n === 1 ? { hangAt: 1e6 } : {}));
  const proxy = await serve((req, res) => { const up = http.get(req.url, { headers: req.headers, agent: false }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); res.on('close', () => up.destroy()); up.on('error', () => res.destroy()); });
  const { fetchAny } = require('../lib/net');
  const play = async (pause) => {
    const r = await fetchAny(pv.base + '/f.mp4', { proxy: proxy.base, idleMs: 400 });
    const reader = r.body.getReader();
    let n = 0;
    try { for (;;) { const { value, done } = await reader.read(); if (done) return n; n += value.length; if (pause && n > 3e6) { await wait(pause); pause = 0; } } } catch (e) { return `cut off after ${n}`; }
  };
  try {
    assert.strictEqual(await play(1300), 40e6);
    const t = Date.now();
    assert.match(String(await play(0)), /^cut off/);
    assert.ok(Date.now() - t < 3000);
  } finally { proxy.close(); pv.close(); }
});

test('the connection test: a provider that refuses with a video ("too many connections") has its real limit found', { timeout: 60000 }, async () => {
  const playing = { live: 0, movie: 0 };
  let limit = 1;
  const pv = await serve((req, res) => {
    const [, kind, id] = req.url.split('/'), no = playing[kind] >= limit;
    const fill = (i) => { const b = Buffer.alloc(188 * 400); for (let j = 0; j < b.length; j++) b[j] = (j * 3 + i * 31) & 255; for (let j = 0; j < b.length; j += 188) b[j] = 0x47; return b; };
    const piece = fill(no ? 200 : +id);
    if (!no) { playing[kind]++; res.on('close', () => { playing[kind]--; }); }
    res.writeHead(200, kind === 'live' ? { 'Content-Type': 'video/mp2t' } : { 'Content-Type': 'video/mp4', 'Content-Length': no ? piece.length * 20 : 2e9 });
    if (kind === 'movie' && no) { for (let i = 0; i < 20; i++) res.write(piece); return res.end(); }
    const t = setInterval(() => res.write(piece), 20); res.on('close', () => clearInterval(t));
  });
  const items = [];
  for (const t of ['live', 'movie']) for (let i = 1; i < 8; i++) items.push({ t, n: `${t} ${i}`, g: 'g' + i, src: 'L', u: `${pv.base}/${t}/${i}` });
  const l = { id: 'L', type: 'url', name: 'Test' };
  const run = async () => {
    const ct = new ConnTest({ lists: { get: () => l, store: { save() {} }, accountStatus: async () => null }, catalog: { items, episodes: async () => [] }, headers: (h) => ({ ...h }), usage: () => [], timing: { live: 300, vod: 300, pause: 300 } });
    ct.start('L', { kinds: ['live', 'movie'] });
    await until(() => !ct.status('L').running, 40000);
    return ct.status('L').kinds;
  };
  try {
    for (const k of await run()) { assert.strictEqual(k.state, 'done', k.why); assert.strictEqual(k.max, 1, k.k); assert.strictEqual(k.limited, true); assert.match(k.why, /one and the same video/); }
    limit = 0; // (somebody is watching on it: even the first is the notice)
    for (const k of await run()) { assert.strictEqual(k.state, 'error'); assert.match(k.why, /one and the same video/); }
    limit = 9;
    for (const k of await run()) assert.strictEqual(k.max, 6, k.k);
  } finally { pv.close(); }
});

const noFfmpeg = spawnSync('ffmpeg', ['-version']).status !== 0;
test('a party’s channel: who joins in the middle has a picture at once', { timeout: 60000, skip: noFfmpeg && 'needs ffmpeg' }, async () => {
  const dir = tmp('join-'), file = path.join(dir, 'ch.ts'), LEN = 12;
  // A whole picture every five seconds only, as many channels have it.
  const made = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25', '-f', 'lavfi', '-i', 'sine', '-t', String(LEN), '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '125', '-keyint_min', '125', '-sc_threshold', '0', '-c:a', 'aac', '-f', 'mpegts', file]);
  assert.strictEqual(made.status, 0, String(made.stderr));
  const all = fs.readFileSync(file), rate = all.length / LEN / 1000;
  const pv = await serve((req, res) => {
    res.writeHead(200, { 'Content-Type': 'video/mp2t' });
    const t0 = Date.now(); let at = 0;
    const t = setInterval(() => { const to = Math.min(all.length, Math.floor((Date.now() - t0) * rate)); if (to > at) res.write(all.subarray(at, at = to)); if (at >= all.length) { clearInterval(t); res.end(); } }, 40);
    res.on('close', () => clearInterval(t));
  });
  const p = await party();
  try {
    const url = p.at({ u: pv.base + '/ts', m: 'ts' });
    const look = (ms) => new Promise((ok) => { const parts = []; const q = http.get(url, { agent: false }, (res) => { res.on('data', (d) => parts.push(d)); res.on('error', () => {}); }); q.on('error', () => {}); setTimeout(() => { q.destroy(); ok(Buffer.concat(parts)); }, ms); });
    const first = look(9000);
    await wait(6500); // (between the whole pictures at 5 and at 10 seconds)
    const mine = await look(700), f = path.join(dir, 'mine.ts');
    let end = 0; for (let i = 0; i + 188 <= mine.length; i += 188) if ((((mine[i + 1] & 0x1f) << 8) | mine[i + 2]) === 256 && (mine[i + 1] & 0x40)) end = i; // (its last picture was cut off as it was being sent)
    fs.writeFileSync(f, mine.subarray(0, end));
    const seen = spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-map', '0:v', '-f', 'framemd5', '-']);
    const frames = String(seen.stdout).split('\n').filter((l) => l && !l.startsWith('#')).length;
    assert.ok(frames >= 25, `${frames} pictures in its first 0.7 s`);
    assert.doesNotMatch(String(seen.stderr), /error while decoding|concealing/, 'and none of them broken');
    assert.ok((await first).length > all.length / 2);
  } finally { p.close(); pv.close(); }
});

test('a portal whose sign-in ran out without a word: what’s played next is asked for with a new one', { timeout: 30000 }, async () => {
  const { Stalker } = require('../lib/stalker');
  let token = '', hands = 0, over = '', nothing = false;
  const pv = await serve((req, res) => {
    const q = new URL(req.url, 'http://x').searchParams, a = q.get('action'), mine = req.headers.authorization === 'Bearer ' + token;
    const say = (js) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ js })); };
    if (a === 'handshake') { token = 'T' + ++hands; over = ''; return say({ token }); }
    if (a === 'get_profile') return say({ id: 1 });
    if (a === 'create_link') {
      if (!mine || over === 'empty') { res.writeHead(200); return res.end(); }
      if (over === 'blank' || nothing) return say({ id: 1, cmd: '' });
      return say({ cmd: 'ffmpeg http://stream.example/ch7?play=' + token });
    }
    say([]);
  });
  const s = new Stalker(), l = { id: 'P', name: 'Portal', portal: pv.base + '/c/', mac: '00:1A:79:00:00:01' };
  s.cmds.set('P', new Map([['live:7', 'ffmpeg http://localhost/ch/7_']]));
  const older = () => { s.sessions.get('P').at -= 3600e3; };
  try {
    assert.strictEqual(await s.createLink(l, 'live', '7'), 'http://stream.example/ch7?play=T1');
    for (const how of ['empty', 'blank']) { older(); over = how; assert.match(await s.createLink(l, 'live', '7'), /play=T[23]$/, how); }
    // A channel it really has no address for: said, after one new sign-in at most.
    nothing = true;
    await assert.rejects(s.createLink(l, 'live', '7'), /didn’t give a stream address/);
    assert.strictEqual(hands, 3);
  } finally { pv.close(); }
});

test('the relay: a provider away for some seconds, with plenty of the film ready, isn’t noticed', { timeout: 60000 }, async () => {
  let away = 0;
  const pv = await films(24e6, (n) => { if (n === 0) { away = Date.now() + 7000; return { dropAt: 12e6 }; } return Date.now() < away ? { no: 503 } : {}; });
  const r = await startRelay({ RELAY_ALLOW_PRIVATE: '1' });
  try {
    const a = await watch(relayUrl(r.base, SECRET, pv.base + '/movie/u/p/1.mp4', {}, 600, { w: 1, i: 'a', d: 240 }), { rate: 1.5e6 });
    assert.ok(a.whole && a.body.equals(pv.FILM), `it ended after ${(a.body.length / 1e6).toFixed(1)} of 24 MB`);
    assert.ok(pv.conns.length < 12, `asked ${pv.conns.length} times`);
    assert.ok(pv.conns.filter((c) => c.sent).length <= 3 && pv.conns.reduce((x, c) => x + c.sent, 0) < 26e6, 'nothing fetched twice');
  } finally { r.p.kill(); pv.close(); }
});

/** Quick changes of channel on an account of one. via(base) → { at(path), stop() }: how the viewer gets there. */
async function zapping(via) {
  let open = 0, most = 0, no = 0, lag = 300, banned = false;
  const block = Buffer.concat(Array.from({ length: 100 }, (_, i) => pkt(0x100, i)));
  const pv = await serve((req, res) => {
    if (open >= 1 || banned) { no++; res.writeHead(403); return res.end('busy'); }
    most = Math.max(most, ++open);
    res.writeHead(200, { 'Content-Type': 'video/mp2t' });
    const t = setInterval(() => res.write(block), 10);
    res.on('close', () => { clearInterval(t); setTimeout(() => { open--; }, lag); });
  });
  const r = await via();
  const at = (n, who = 'u') => r.at(`${pv.base}/live/${who}/p/${n}.ts`);
  /** Opens a channel and has 60 KB of it: { status, close }. */
  const tune = (u) => new Promise((ok) => { const q = http.get(u, { agent: false }, (res) => { let n = 0; res.on('error', () => {}); if (res.statusCode !== 200) { res.resume(); return ok({ status: res.statusCode }); } res.on('data', (d) => { n += d.length; if (n > 6e4) ok({ status: 200, close: () => q.destroy() }); }); }); q.on('error', () => {}); });
  try {
    for (let i = 0; i < 6; i++) { const x = await tune(at(i)); assert.strictEqual(x.status, 200, `channel ${i + 1}`); x.close(); }
    assert.strictEqual(most, 1);
    assert.ok(no <= 8, `refused ${no} times on the way`);
    // Taken over from somebody who stops a moment after: that too.
    await wait(700);
    const a = await tune(at(20)); setTimeout(a.close, 200);
    const b = await tune(at(21)); assert.strictEqual(b.status, 200, 'taken over');
    // Somebody else watches on it, and goes on: refused, without a long wait.
    const t = Date.now(), c = await tune(at(22)); assert.strictEqual(c.status, 403); assert.ok(Date.now() - t < 1500, `${Date.now() - t} ms`);
    b.close();
    // An account that's refused for good: said at once.
    await wait(700); banned = true;
    const t2 = Date.now(); assert.strictEqual((await tune(at(1, 'other'))).status, 403); assert.ok(Date.now() - t2 < 300);
  } finally { r.stop(); pv.close(); }
}
test('the relay: the next channel on an account of one plays, also when the provider is slow to notice the last one gone', { timeout: 60000 }, () => zapping(async () => {
  const r = await startRelay({ RELAY_ALLOW_PRIVATE: '1' });
  return { at: (u) => relayUrl(r.base, SECRET, u), stop: () => r.p.kill() };
}));
test('through this server: the next channel on an account of one plays too', { timeout: 60000 }, () => zapping(async () => {
  const { Proxy } = require('../lib/proxy');
  const px = new Proxy(() => ({ userAgent: 'Test' }));
  const a = await serve((req, res) => px.handle(req, res, new URL(req.url, 'http://x').searchParams).catch((e) => { if (!res.headersSent) res.writeHead(e.status || 500); res.end(); }));
  return { at: (u) => a.base + px.sign(u), stop: a.close };
}));

test('how busy each provider is: kept, without writing all of it to the disk every minute', { timeout: 30000 }, async () => {
  const { Concurrency } = require('../lib/concurrency');
  const { JsonFile } = require('../lib/store');
  const dir = tmp('conc-'), file = path.join(dir, 'concurrency.json');
  const c = new Concurrency(dir, { usage: () => new Map([['L', [{}]]]), lists: () => [{ id: 'L', name: 'One' }], limitOf: () => 1 }, { every: 20, saveEvery: 1500 });
  let writes = 0;
  const flush = c.store.flush.bind(c.store); c.store.flush = (now) => { writes++; return flush(now); };
  c.store.delay = 10; // (ten seconds to a minute's sample, as it is for real)
  try {
    await wait(1000);
    assert.ok(c.store.data.minutes.length > 20);
    assert.ok(writes <= 1, `written ${writes} times for ${c.store.data.minutes.length} samples`);
    // Stopped: what was waiting is written.
    c.stop();
    JsonFile.flushAll();
    assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).minutes.length, c.store.data.minutes.length);
  } finally { c.stop(); }
});

test('the relay: a playlist sent packed without being asked is read all the same', { timeout: 30000 }, async () => {
  const gz = (t) => require('zlib').gzipSync(t);
  const pv = await serve((req, res) => {
    const list = req.url.endsWith('.m3u8') ? gz('#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\na.ts\n') : null, subs = gz('WEBVTT\n\nhello');
    res.writeHead(200, { 'Content-Type': list ? 'application/vnd.apple.mpegurl' : req.url.endsWith('.vtt') ? 'text/vtt' : 'video/mp2t', ...(req.url.endsWith('.ts') ? {} : { 'Content-Encoding': 'gzip' }) });
    res.end(list || (req.url.endsWith('.vtt') ? subs : 'TS' + req.url));
  });
  const r = await startRelay({ RELAY_ALLOW_PRIVATE: '1' });
  try {
    const list = await (await fetch(relayUrl(r.base, SECRET, pv.base + '/live/ch.m3u8'))).text();
    const seg = list.split('\n').find((l) => l.startsWith('/e/'));
    assert.ok(seg, JSON.stringify(list.slice(0, 60)));
    assert.strictEqual(await (await fetch(r.base + seg)).text(), 'TS/live/a.ts');
    assert.match(await (await fetch(relayUrl(r.base, SECRET, pv.base + '/s.vtt'))).text(), /hello/, 'anything else: passed on as what it is');
  } finally { r.p.kill(); pv.close(); }
});

test('the relay: a channel still on when its address runs out goes on; any other address that ran out is refused', { timeout: 30000 }, async () => {
  let n = 0;
  const pv = await serve((req, res) => {
    if (req.url.endsWith('.m3u8')) { n++; res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' }); return res.end(`#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXT-X-MEDIA-SEQUENCE:${n}\n#EXTINF:1,\n${n}.ts\n`); }
    res.writeHead(200, { 'Content-Type': 'video/mp2t' }); res.end('TS' + req.url);
  });
  const r = await startRelay({ RELAY_ALLOW_PRIVATE: '1' });
  try {
    const on = relayUrl(r.base, SECRET, pv.base + '/live/a.m3u8', {}, 2), off = relayUrl(r.base, SECRET, pv.base + '/live/b.m3u8', {}, 1);
    const t = Date.now();
    while (Date.now() - t < 4500) { // (past its two seconds)
      const x = await fetch(on);
      assert.strictEqual(x.status, 200, `after ${Date.now() - t} ms`);
      const seg = (await x.text()).split('\n').find((l) => l.startsWith('/e/'));
      assert.match(await (await fetch(r.base + seg)).text(), /^TS/);
      await wait(300);
    }
    assert.strictEqual((await fetch(off)).status, 403, 'never asked for while it was good');
  } finally { r.p.kill(); pv.close(); }
});
