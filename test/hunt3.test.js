// 3.0.9, streaming through the server: channels converted start sooner, a start nobody waits for any more stops at once.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const { Media } = require('../lib/media');
const cfg = require('../lib/config');

const hasFfmpeg = spawnSync(cfg.ffmpeg, ['-version']).status === 0;
const skip = !hasFfmpeg && 'no ffmpeg';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `hunt3-${n}-`));
const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const until = async (fn, ms = 8000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await fn()) return true; await wait(25); } return false; };
const within = (p, ms) => Promise.race([p, wait(ms).then(() => 'too late')]);
/** In time at least once in three goes: a busy computer is late now and then, code that waits for too much always is. */
const soon = async (fn, ms) => { for (let i = 1; ; i++) { const p = fn(), r = await within(p, ms); if (r !== 'too late' || i === 3) return r; await p.catch(() => {}); } };

/** A channel: 10 seconds of picture, a key frame every `gop` frames (25 a second). */
let made = {};
function channel(gop) {
  if (made[gop]) return made[gop];
  const f = path.join(tmp('ts'), 'in.ts');
  const r = spawnSync(cfg.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '10', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', String(gop), '-keyint_min', String(gop), '-sc_threshold', '0', '-c:a', 'aac', '-f', 'mpegts', f]);
  assert.strictEqual(r.status, 0, String(r.stderr));
  return (made[gop] = fs.readFileSync(f));
}
/** A provider: `routes[path](req, res)`; open: the connections it has now. */
async function provider(routes) {
  const p = { open: 0, seen: [] };
  p.srv = http.createServer((req, res) => {
    p.open++; p.seen.push(req.url);
    res.on('close', () => { p.open--; });
    const fn = routes[req.url.split('?')[0]];
    if (fn) fn(req, res); else { res.writeHead(404); res.end(); }
  });
  await new Promise((ok) => p.srv.listen(0, '127.0.0.1', ok));
  p.base = `http://127.0.0.1:${p.srv.address().port}`;
  p.close = () => { p.srv.closeAllConnections(); p.srv.close(); };
  return p;
}
/** The first `secs` seconds of a channel, from `from` seconds on, and then nothing more, the connection left open. */
const part = (gop, secs, from = 0) => (req, res) => {
  const buf = channel(gop), at = (s) => Math.floor(buf.length / 10 * s / 188) * 188;
  res.writeHead(200, { 'Content-Type': 'video/mp2t' });
  res.write(buf.subarray(at(from), at(from + secs)));
};

test('a channel is converted from what arrives in its first 3 seconds, not after 5 of them', { skip, timeout: 240000 }, async () => {
  const p = await provider({ '/c.ts': part(25, 4), '/late.ts': part(200, 4, 1) });
  const media = new Media(cfg, tmp('m'), () => ({}));
  await media.detect();
  try {
    const url = p.base + '/c.ts';
    for (const video of ['copy', 'h264']) {
      const s = await soon(() => media.startSession({ input: url, headers: {}, live: true, video }), 9000);
      assert.notStrictEqual(s, 'too late', `${video}: ready from 4 seconds of the channel`);
      media.stopSession(s.id);
    }
    const look = await soon(() => media.probe(url, { live: true }), 5000);
    assert.strictEqual(look && look.height, 240, 'and looked at just as soon');
    assert.deepStrictEqual([look.vcodec, look.acodec, look.pixfmt], ['h264', 'aac', 'yuv420p']);
    assert.ok(media.probeCached(url));
    // A channel whose picture hadn't come when the look ended: that answer isn't the one kept.
    const late = await soon(() => media.probe(p.base + '/late.ts', { live: true, once: true }), 5000);
    assert.strictEqual(late && late.vcodec, 'h264');
    assert.ok(!late.height && !media.probeCached(p.base + '/late.ts'));
    // One that's converted whatever it is: not looked at again for a picture that isn't HDR.
    assert.strictEqual((await within(media.probe(p.base + '/late.ts', { live: true, once: 'sdr' }), 5000)).vcodec, 'h264');
    // The copy's own first piece says what the picture is.
    const dir = tmp('piece');
    fs.writeFileSync(path.join(dir, 'seg00000.ts'), channel(25));
    const full = await media.lookAtPiece(late, { dir }, p.base + '/late.ts');
    assert.deepStrictEqual([full.height, full.width, full.pixfmt, full.audio.length], [240, 320, 'yuv420p', 1]);
    assert.ok(media.probeCached(p.base + '/late.ts'));
  } finally { media.stopAll(); p.close(); }
});

test('a look inside nobody waits for any more is stopped; one somebody else waits for is not', { skip, timeout: 30000 }, async () => {
  const p = await provider({ '/h.ts': (req, res) => { res.writeHead(200, { 'Content-Type': 'video/mp2t' }); res.write(channel(25).subarray(0, 188 * 20)); } });
  const media = new Media(cfg, tmp('m'), () => ({}));
  await media.detect();
  try {
    const a = new AbortController(), b = new AbortController(), url = p.base + '/h.ts';
    const l1 = media.probe(url, { signal: a.signal }), l2 = media.probe(url, { signal: b.signal });
    assert.ok(await until(() => p.open === 1), 'one look for both');
    a.abort();
    await wait(300);
    assert.strictEqual(p.open, 1, 'the other still waits for it');
    b.abort();
    assert.ok(await until(() => p.open === 0, 2000), 'nobody does: the provider connection is let go');
    assert.deepStrictEqual(await Promise.all([l1, l2]), [null, null]);
  } finally { p.close(); }
});

/** The real server, signed in, with one playlist. */
async function app(m3u, env = {}) {
  const port = await freePort(), dir = tmp('data');
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir, NO_RESPAWN: '1', NO_FRONT: '1', SITE_PASSWORD: 'pw-test', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', cookie = '';
  srv.stdout.on('data', (d) => { out += d; });
  srv.stderr.on('data', (d) => { out += d; });
  const base = `http://127.0.0.1:${port}`;
  const raw = (method, u, body, o = {}) => fetch(base + u, { method, headers: { 'X-App': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body), ...o });
  const api = async (...a) => { const r = await raw(...a); const sc = r.headers.getSetCookie(); if (sc.length) cookie = sc.map((c) => c.split(';')[0]).join('; '); return { status: r.status, body: await r.json().catch(() => null) }; };
  assert.ok(await until(() => /Ready/.test(out), 20000), out);
  await api('POST', '/api/login', { password: 'pw-test' });
  await api('POST', '/api/profiles', { name: 'Alex', avatar: 1, pin: '1234' });
  await api('POST', '/api/admin/lists/upload?name=A&fileName=a.m3u', m3u);
  let items = [];
  assert.ok(await until(async () => { const c = (await api('GET', '/api/catalog')).body; items = (c && c.items) || []; return items.length > 0; }), 'the catalogue');
  return { base, dir, raw, api, key: (n) => items.find((i) => i.n === n).k, stop: () => srv.kill('SIGKILL'), signal: (x) => srv.kill(x), out: () => out };
}

test('zapping on while the server gets a channel ready lets go of the provider at once', { skip, timeout: 240000 }, async () => {
  const slow = (req, res) => { res.writeHead(200, { 'Content-Type': 'video/mp2t' }); res.write(channel(25).subarray(0, 188 * 20)); };
  const p = await provider({ '/slow.ts': slow });
  const s = await app(`#EXTM3U\n#EXTINF:-1 group-title="News",Slow One\n${p.base}/slow.ts\n`);
  try {
    const ac = new AbortController();
    const asked = s.raw('POST', '/api/play/session', { k: s.key('Slow One'), live: true }, { signal: ac.signal }).catch((e) => e.name);
    assert.ok(await until(() => p.open >= 1), 'being started');
    await wait(300);
    ac.abort();
    assert.strictEqual(await asked, 'AbortError');
    assert.ok(await until(() => p.open === 0, 2000), `the provider still had ${p.open} connection(s) open`);
    await wait(300);
    assert.strictEqual(p.open, 0, 'and nothing is started again');
    // The player takes its question back (another request, so an answer already on its way isn't lost).
    const again = s.api('POST', '/api/play/session', { k: s.key('Slow One'), live: true, start: 'q1' });
    assert.ok(await until(() => p.open >= 1));
    assert.deepStrictEqual((await s.api('POST', '/api/play/session', { cancel: 'other' })).body, { ok: false });
    assert.deepStrictEqual((await s.api('POST', '/api/play/session', { cancel: 'q1' })).body, { ok: true });
    assert.strictEqual((await again).status, 410);
    assert.ok(await until(() => p.open === 0, 2000), 'let go of');
  } finally { s.stop(); p.close(); }
});

test('a copy started part-way: where its picture starts is read off its first piece, without waiting for the next', { skip, timeout: 30000 }, async () => {
  const media = new Media(cfg, tmp('m'), () => ({}));
  for (const fmp4 of [false, true]) {
    // The picture from 0, the sound only from 5 seconds on, and one piece so far: 4 seconds, all picture.
    const dir = tmp('key'), src = path.join(dir, 'in.ts');
    fs.writeFileSync(src, channel(25));
    const r = spawnSync(cfg.ffmpeg, ['-v', 'error', '-i', src, '-itsoffset', '5', '-i', src, '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', '-bsf:a', 'aac_adtstoasc', '-f', 'hls', '-hls_time', '4', '-hls_list_size', '0', '-hls_playlist_type', 'event',
      ...(fmp4 ? ['-hls_segment_type', 'fmp4', '-hls_fmp4_init_filename', 'init.mp4', '-hls_segment_filename', path.join(dir, 'seg%05d.m4s')] : ['-hls_segment_filename', path.join(dir, 'seg%05d.ts')]), path.join(dir, 'index.m3u8')]);
    assert.strictEqual(r.status, 0, String(r.stderr));
    const pl = path.join(dir, 'index.m3u8'), text = fs.readFileSync(pl, 'utf8');
    fs.writeFileSync(pl, text.slice(0, text.indexOf('\n', text.indexOf('seg00000')) + 1));
    const at = await within(media._keyTime({ dir }, fmp4), 3500);
    assert.ok(typeof at === 'number' && Math.abs(at) < 0.2, `${fmp4 ? 'MP4' : 'MPEG-TS'} pieces: ${at}`);
  }
});

// ---------------------------------------------------------------- the stream relay (relay/relay.js)
const { relayUrl } = require('../lib/streamrelay');
const SECRET = 'test-secret-0123456789abcdef';
async function relay(env) {
  const port = await freePort();
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'relay', 'relay.js')], { env: { ...process.env, RELAY_SECRET: SECRET, PORT: String(port), RELAY_ALLOW_PRIVATE: '1', RELAY_CACHE_DIR: tmp('relay'), ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  assert.ok(await until(() => /Stream relay/.test(out)), out);
  return { base: `http://127.0.0.1:${port}`, url: (u, h, ttl, extra) => relayUrl(`http://127.0.0.1:${port}`, SECRET, u, h, ttl, extra), stop: () => p.kill('SIGKILL') };
}

test('the relay: a viewer who zaps on while the provider is still silent lets go of it at once', { timeout: 20000 }, async () => {
  const p = await provider({ '/silent.ts': () => {} });
  const r = await relay();
  try {
    const ac = new AbortController();
    const asked = fetch(r.url(p.base + '/silent.ts'), { signal: ac.signal }).catch((e) => e.name);
    assert.ok(await until(() => p.open === 1));
    ac.abort();
    assert.strictEqual(await asked, 'AbortError');
    assert.ok(await until(() => p.open === 0, 2000), 'the provider connection is closed');
    // A film kept whole: the same, a second later.
    const bc = new AbortController();
    const film = fetch(r.url(p.base + '/silent.ts', {}, 3600, { w: 1, i: 'x', a: 'a' }), { signal: bc.signal }).catch((e) => e.name);
    assert.ok(await until(() => p.open === 1));
    bc.abort(); await film;
    assert.ok(await until(() => p.open === 0, 3000), 'and for a film');
  } finally { r.stop(); p.close(); }
});

test('the relay: a live playlist fetched again keeps the names of the pieces and the key it still has', { timeout: 20000 }, async () => {
  let n = 0;
  const p = await provider({ '/live.m3u8': (req, res) => { n++; res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' }); res.end(`#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXT-X-MEDIA-SEQUENCE:${n}\n#EXT-X-KEY:METHOD=AES-128,URI="key.bin"\n` + [0, 1, 2].map((i) => `#EXTINF:4,\nseg${n + i}.ts\n`).join('')); }, '/seg2.ts': (req, res) => { res.writeHead(200, { 'Content-Type': 'video/mp2t' }); res.end('TS2'); } });
  const r = await relay();
  try {
    const u = r.url(p.base + '/live.m3u8');
    const get = async () => { const t = await (await fetch(u)).text(); return { key: /URI="([^"]+)"/.exec(t)[1], segs: t.split('\n').filter((l) => l && l[0] !== '#') }; };
    const a = await get(), b = await get();
    assert.strictEqual(b.key, a.key, 'the key: not fetched again for every piece');
    assert.deepStrictEqual(b.segs.slice(0, 2), a.segs.slice(1), 'the pieces still in it');
    assert.strictEqual(new Set([...a.segs, ...b.segs, a.key]).size, 5, 'and each its own');
    assert.strictEqual(await (await fetch(new URL(a.segs[1], u))).text(), 'TS2', 'and they open');
  } finally { r.stop(); p.close(); }
});

test('the relay: a kept connection the provider has just closed is no failure', { timeout: 20000 }, async () => {
  const used = new WeakMap();
  const p = await provider({ '/seg.ts': (req, res) => {
    // (The second request on a connection: closed under it, as a server does that has just let the connection go.)
    const k = (used.get(req.socket) || 0) + 1; used.set(req.socket, k);
    if (k > 1) return req.socket.resetAndDestroy();
    res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Content-Length': 2 }); res.end('TS');
  }, '/dead.ts': (req) => req.socket.resetAndDestroy() });
  const r = await relay();
  try {
    for (let i = 0; i < 4; i++) { const x = await fetch(r.url(p.base + '/seg.ts')); assert.strictEqual(x.status, 200, `piece ${i + 1}: ${x.status}`); assert.strictEqual(await x.text(), 'TS'); }
    // One that hangs up on a new connection too is still a failure, and isn't asked for ever.
    p.seen.length = 0;
    assert.strictEqual((await fetch(r.url(p.base + '/dead.ts'))).status, 502);
    assert.ok(p.seen.length <= 2, p.seen.length + ' tries');
  } finally { r.stop(); p.close(); }
});

/** A film on an account that allows one connection: a second one is refused; `rate` bytes a second. */
function film(size, rate, type = 'video/x-matroska', data = null) {
  const st = { open: 0, max: 0, refused: 0, asked: [] };
  st.serve = (req, res) => {
    const m = /bytes=(\d+)-/.exec(req.headers.range || ''), from = m ? Number(m[1]) : 0;
    st.asked.push(from);
    if (st.open >= 1) { st.refused++; res.writeHead(403); return res.end(); }
    st.open++; st.max = Math.max(st.max, st.open);
    let at = from, t = null;
    res.on('close', () => { clearInterval(t); setTimeout(() => { st.open--; }, 20); });
    res.writeHead(206, { 'Content-Type': type, 'Content-Length': size - from, 'Content-Range': `bytes ${from}-${size - 1}/${size}`, 'Accept-Ranges': 'bytes' });
    t = setInterval(() => { const n = Math.min(size - at, Math.floor(rate / 20)); if (n <= 0) { clearInterval(t); return res.end(); } res.write(data ? data.subarray(at, at + n) : Buffer.alloc(n, 1)); at += n; }, 50);
  };
  return st;
}

test('the relay: a jump in a film goes there at once, and a refused one is tried again at the same place', { timeout: 30000 }, async () => {
  const MB = 1 << 20, f = film(40 * MB, 2 * MB);
  const p = await provider({ '/f.mkv': f.serve });
  const r = await relay();
  try {
    const u = r.url(p.base + '/f.mkv', {}, 3600, { w: 1, i: 'x', a: 'acct' });
    const one = new AbortController();
    const start = await fetch(u, { headers: { Range: 'bytes=0-' }, signal: one.signal });
    const rd = start.body.getReader(); await rd.read();
    // As ffmpeg does: the new place asked for while the old request is still open, which goes once the new is answered.
    const t0 = Date.now();
    const next = await fetch(u, { headers: { Range: `bytes=${30 * MB}-` } });
    assert.strictEqual(next.headers.get('content-range'), `bytes ${30 * MB}-${40 * MB - 1}/${40 * MB}`);
    rd.cancel().catch(() => {}); one.abort();
    const nr = next.body.getReader();
    assert.ok((await nr.read()).value.length > 0);
    const ms = Date.now() - t0;
    assert.ok(ms < 2500, `the picture there after ${ms} ms (it kept filling the start for 4 seconds more)`);
    assert.strictEqual(f.max, 1);
    assert.deepStrictEqual(f.asked.filter((a) => a !== 0 && a !== 30 * MB), [], 'nowhere else meanwhile: ' + f.asked);
    // The next jump on this account: known to allow one, so the provider is left a moment and nothing is refused.
    const before = f.refused;
    nr.cancel().catch(() => {});
    const third = await fetch(u, { headers: { Range: `bytes=${15 * MB}-` } });
    assert.ok((await third.body.getReader().read()).value.length > 0);
    assert.ok(f.refused <= before + (before ? 0 : 1), `${f.refused} refused`);
  } finally { r.stop(); p.close(); }
});

test('a film converted from the relay’s copy on an account of one connection: no look first, no wait', { skip, timeout: 240000 }, async () => {
  const dir = tmp('film'), src = path.join(dir, 'a.ts'), mkv = path.join(dir, 'a.mkv');
  fs.writeFileSync(src, channel(25));
  assert.strictEqual(spawnSync(cfg.ffmpeg, ['-v', 'error', '-i', src, '-c', 'copy', mkv]).status, 0);
  const data = fs.readFileSync(mkv), f = film(data.length, data.length * 2, 'video/x-matroska', data);
  const say = {
    '': { user_info: { auth: 1, status: 'Active', exp_date: '0', max_connections: '1' }, server_info: { timezone: 'UTC' } },
    get_vod_categories: [{ category_id: '1', category_name: 'Films' }],
    get_vod_streams: [{ stream_id: 7, name: 'Only One (2011)', category_id: '1', container_extension: 'mkv' }],
    get_vod_info: { info: { duration_secs: 10, video: { codec_name: 'h264', pix_fmt: 'yuv420p' }, audio: { codec_name: 'aac' } } },
  };
  const p = await provider({ '/movie/u/p/7.mkv': f.serve, '/player_api.php': (req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(say[new URL(req.url, 'http://x').searchParams.get('action') || ''] || [])); } });
  const s = await app('#EXTM3U\n#EXTINF:-1 group-title="Films",Other (2001)\nhttp://127.0.0.1:9/x.mp4\n');
  let r = null;
  try {
    await s.api('PUT', '/api/admin/settings', { relay: { url: 'http://127.0.0.1:9' } }); // (its secret is made then)
    const secret = (await s.api('GET', '/api/admin/relay/secret')).body.secret;
    r = await relay({ RELAY_SECRET: secret });
    await s.api('PUT', '/api/admin/settings', { relay: { url: r.base } });
    assert.strictEqual((await s.api('POST', '/api/admin/relay/test')).body.ok, true);
    await s.api('POST', '/api/admin/lists', { type: 'xtream', name: 'X', server: p.base, username: 'u', password: 'p' });
    let it = null;
    assert.ok(await until(async () => { it = ((await s.api('GET', '/api/catalog')).body.items || []).find((i) => /Only One/.test(i.n)); return !!it; }), 'the film');
    // (How much of each the account had, noted by the refresh — counted beside the server, where its entries are packed for
    // the catalogue: counted here, where there are none then, every Xtream account's refresh failed.)
    let kept = null;
    await until(() => { try { kept = JSON.parse(fs.readFileSync(path.join(s.dir, 'lists', 'lists.json'), 'utf8')).lists.find((x) => x.type === 'xtream'); } catch {} return kept && kept.status.parts; });
    assert.deepStrictEqual([kept.status.ok, kept.status.parts], [true, { 1: 0, 3: 1, 5: 0 }]);
    const got = (await s.api('POST', '/api/play/session', { k: it.k, mode: 'remux', codecs: ['h264'] })).body;
    assert.strictEqual(got.quick, true, 'the look inside alongside, from the same copy: ' + JSON.stringify(got));
    assert.strictEqual(got.height, 240, 'and it has looked');
    assert.deepStrictEqual([f.max, f.refused], [1, 0], 'on one connection');
  } finally { if (r) r.stop(); s.stop(); p.close(); }
});

test('asking about a download, or a party’s channel, without wanting it: an answer, and nothing fetched', { skip, timeout: 240000 }, async () => {
  const dir = tmp('dl'), src = path.join(dir, 'a.ts'), mkv = path.join(dir, 'a.mkv');
  fs.writeFileSync(src, channel(25));
  assert.strictEqual(spawnSync(cfg.ffmpeg, ['-v', 'error', '-i', src, '-c', 'copy', mkv]).status, 0);
  const data = fs.readFileSync(mkv);
  let asked = 0, stuck = 0;
  const p = await provider({ '/film.mkv': (req, res) => {
    // (The first time it's looked inside; whatever is asked after that is never finished.)
    asked++;
    res.writeHead(200, { 'Content-Type': 'video/x-matroska', 'Content-Length': data.length });
    if (asked > 1) { stuck++; return res.write(data.subarray(0, 1000)); }
    res.end(data);
  } });
  const s = await app(`#EXTM3U\n#EXTINF:-1 group-title="Films",Down Film (2012)\n${p.base}/film.mkv\n`);
  try {
    const h = await within(s.raw('HEAD', '/api/download/' + s.key('Down Film')), 5000);
    assert.strictEqual(h.status, 200);
    assert.match(h.headers.get('content-disposition'), /Down%20Film.*\.mp4/);
    await wait(500);
    assert.deepStrictEqual([stuck, p.open], [0, 0], 'no conversion running for nobody');
  } finally { s.stop(); p.close(); }
  const { Fanout } = require('../lib/fanout');
  let up = 0;
  const f = new Fanout({ fetch: async () => { up++; return new Promise(() => {}); } });
  const out = { head: null, ended: false, writeHead(c) { this.head = c; }, end() { this.ended = true; }, on() {}, write() {}, flushHeaders() {} };
  f._ts({ method: 'HEAD' }, out, { u: 'http://p/1.ts', p: 'party' });
  assert.deepStrictEqual([out.head, out.ended, up], [200, true, 0]);
  assert.match(f.rewrite('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="data:text/plain;base64,AAAA"\nx.ts', 'http://p/a.m3u8', { p: 'party' }), /URI="data:text\/plain;base64,AAAA"/);
});

test('jumping about in a converted film doesn’t look inside it again every 10 minutes', async () => {
  const media = new Media(cfg, tmp('m'), () => ({}));
  const put = (u, p, mins) => media.probeCache.set(u + '|{}', { p, t: Date.now() - mins * 60e3 });
  put('http://p/film.mkv', { duration: 5400, vcodec: 'h264' }, 90);
  put('http://p/old.mkv', { duration: 5400, vcodec: 'h264' }, 7 * 60);
  put('http://p/channel.ts', { duration: 0, vcodec: 'h264' }, 11);
  put('/media/film.mkv', { duration: 5400, vcodec: 'h264' }, 11);
  assert.deepStrictEqual(['http://p/film.mkv', 'http://p/old.mkv', 'http://p/channel.ts', '/media/film.mkv'].map((u) => media.probeCached(u)), [true, false, false, false]);
  media.probeAvailable = true;
  assert.strictEqual((await media.probe('http://p/film.mkv')).duration, 5400);
});

test('the relay: from a film to a channel on an account of one: the channel isn’t refused', { timeout: 20000 }, async () => {
  const f = film(40 << 20, 2 << 20);
  const p = await provider({ '/movie/u/p/1.mkv': f.serve, '/movie/u/p/9.mkv': f.serve, '/live/u/p/2.ts': f.serve, '/live/u/other/3.ts': (req, res) => { res.writeHead(200, { 'Content-Type': 'video/mp2t' }); res.write('G'); } });
  const r = await relay();
  try {
    const u = r.url(p.base + '/movie/u/p/1.mkv', {}, 3600, { w: 1, i: 'x', a: 'acct' });
    const ac = new AbortController();
    const x = await fetch(u, { signal: ac.signal });
    await x.body.getReader().read();
    ac.abort();
    await wait(50);
    // (Someone else's login: the film isn't touched.)
    const oc = new AbortController();
    assert.strictEqual((await fetch(r.url(p.base + '/live/u/other/3.ts'), { signal: oc.signal })).status, 200);
    oc.abort();
    assert.strictEqual(f.open, 1, 'the film is still coming in');
    const live = new AbortController();
    const c = await fetch(r.url(p.base + '/live/u/p/2.ts'), { signal: live.signal });
    assert.strictEqual(c.status, 206, 'the channel');
    assert.strictEqual(f.refused, 0);
    live.abort();
    assert.ok(await until(() => f.open === 0));
    // Another film on it right after one: not refused either, and kept whole (a refused one was only passed on).
    const ac2 = new AbortController();
    await (await fetch(u, { signal: ac2.signal })).body.getReader().read();
    ac2.abort(); await wait(30);
    const z = await fetch(r.url(p.base + '/movie/u/p/9.mkv', {}, 3600, { w: 1, i: 'z', a: 'acct' }), { headers: { Range: 'bytes=0-' } });
    const zr = z.body.getReader(); await zr.read();
    assert.strictEqual(f.refused, 0, 'the second film');
    assert.strictEqual(z.headers.get('content-range'), `bytes 0-${(40 << 20) - 1}/${40 << 20}`);
    await zr.cancel().catch(() => {});
    await wait(50);
    // And back to the first, further on, while the second still comes in for nobody.
    const back = await fetch(u, { headers: { Range: 'bytes=30000000-' } });
    const br = back.body.getReader();
    assert.ok((await within(br.read(), 3000)).value, 'the first film again, elsewhere');
    assert.strictEqual(f.refused, 0, 'back to the first');
    await br.cancel().catch(() => {});
    await wait(50);
    // And the film carries on when it's watched again.
    const y = await fetch(u, { headers: { Range: 'bytes=20000000-' } });
    assert.ok((await y.body.getReader().read()).value.length > 0);
  } finally { r.stop(); p.close(); }
});

test('asking first (HEAD) for a playlist that will be rewritten doesn’t give its old length', { timeout: 20000 }, async () => {
  const text = '#EXTM3U\n#EXTINF:4,\nseg1.ts\n';
  const p = await provider({
    '/a.m3u8': (req, res) => { res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Content-Length': text.length, 'Accept-Ranges': 'bytes' }); res.end(req.method === 'HEAD' ? undefined : text); },
    '/f.mp4': (req, res) => { res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': 4, 'Accept-Ranges': 'bytes' }); res.end('film'); },
  });
  const r = await relay();
  const { Proxy } = require('../lib/proxy');
  const px = new Proxy(() => ({ userAgent: 'x' }));
  const web = http.createServer((req, res) => px.handle(req, res, new URL(req.url, 'http://x').searchParams).catch((e) => { res.writeHead(e.status || 500); res.end(); }));
  await new Promise((ok) => web.listen(0, '127.0.0.1', ok));
  try {
    for (const of of [(u) => r.url(u), (u) => `http://127.0.0.1:${web.address().port}${px.sign(u)}`]) {
      const h = await fetch(of(p.base + '/a.m3u8'), { method: 'HEAD' });
      assert.strictEqual(h.status, 200);
      assert.match(h.headers.get('content-type'), /mpegurl/);
      assert.strictEqual(h.headers.get('content-length'), null);
      assert.ok((await (await fetch(of(p.base + '/a.m3u8'))).text()).length > text.length);
      assert.strictEqual((await fetch(of(p.base + '/f.mp4'), { method: 'HEAD' })).headers.get('content-length'), '4', 'a film’s stays');
    }
  } finally { r.stop(); web.closeAllConnections(); web.close(); p.close(); }
});

test('a Chromecast’s film is kept through a pause; others and channels go after 45 seconds as before', () => {
  const media = new Media(cfg, tmp('m'), () => ({}));
  const ago = (min) => Date.now() - min * 60e3;
  const put = (id, o) => media.sessions.set(id, { id, dir: tmp('s'), proc: { kill() {} }, exited: false, live: false, ...o });
  put('paused', { cast: true, lastAccess: ago(3) }); put('gone', { cast: true, lastAccess: ago(6) });
  put('whole', { cast: true, exited: true, lastAccess: ago(40) }); put('old', { cast: true, exited: true, lastAccess: ago(61) });
  put('channel', { cast: true, live: true, lastAccess: ago(1) }); put('mine', { lastAccess: ago(1) }); put('playing', { lastAccess: ago(0.2) });
  media._reap();
  assert.deepStrictEqual([...media.sessions.keys()], ['paused', 'whole', 'playing']);
});

test('a watch party moves on from a copy that died; while it plays, everyone gets the same one', async () => {
  const routes = {}, dead = new Set(['http://p/1.m3u8']), asked = [];
  const party = { id: 'P', k: 'c', share: true, members: new Set(['a', 'b']) };
  const it = { k: 'c', t: 'live', alts: [{ u: 'http://p/2.m3u8' }], u: 'http://p/1.m3u8' };
  const { fan } = require('../lib/routes-p2')({
    route: (m, u, fn) => { routes[u] = fn; }, requireProfile: (ctx) => ctx, readJSON: async (r) => r.body, social: { party: () => party, parties: new Map([['P', party]]) },
    item: () => it, inputOf: (x, alt) => ({ input: alt >= 0 ? x.alts[alt].u : x.u, headers: {} }), srcList: () => 'L', connLimit: () => 1, isUrl: () => true, hooks: {},
    proxy: { sniff: async () => ({ kind: 'hls' }), headers: () => ({}) }, HttpError: class extends Error {},
  });
  fan.fetch = async (u) => { asked.push(u); const ok = !dead.has(u); return { ok, status: ok ? 200 : 404, url: u, headers: new Headers(), text: async () => '#EXTM3U\n#EXTINF:4,\nseg.ts\n' }; };
  const ask = async (who, alt) => (await routes['/api/party/:id/stream']({ body: { k: 'c', alt } }, {}, { id: 'P' }, null, { id: who })).url;
  const play = async (u) => { const r = { statusCode: 200, writeHead(c) { this.statusCode = c; }, end() {} }; await fan.handle({ headers: {} }, r, new URL(u, 'http://x').searchParams); return r.statusCode; };
  const one = await ask('a', -1);
  assert.strictEqual(await ask('b', 0), one, 'whichever copy a member would start with: the party’s');
  assert.strictEqual(await play(one), 404);
  assert.strictEqual(await ask('b', -1), one, 'the same copy: nothing else to give');
  const two = await ask('a', 0);
  assert.notStrictEqual(two, one);
  assert.strictEqual(await play(two), 200);
  assert.strictEqual(await ask('b', 0), two);
  assert.strictEqual(await ask('b', -1), two, 'it plays: everyone on it');
});

test('a channel seen earlier today, on an account of one connection: no look first; looked at again when it has changed', { skip, timeout: 240000 }, async () => {
  const dir = tmp('seen'), other = path.join(dir, 'b.ts'), clock = path.join(dir, 'clock.js');
  fs.writeFileSync(path.join(dir, 'a.ts'), channel(25));
  assert.strictEqual(spawnSync(cfg.ffmpeg, ['-v', 'error', '-i', path.join(dir, 'a.ts'), '-c:v', 'mpeg2video', '-c:a', 'copy', other]).status, 0);
  // (The server's clock goes 11 minutes on when it's told: past what a look is good for by itself.)
  fs.writeFileSync(clock, "const now = Date.now; let on = 0; Date.now = () => now() + on; process.on('SIGUSR2', () => { on += 11 * 60e3; });");
  let data = channel(25), asked = 0, max = 0, open = 0;
  const say = {
    '': { user_info: { auth: 1, status: 'Active', exp_date: '0', max_connections: '1' }, server_info: { timezone: 'UTC' } },
    get_live_categories: [{ category_id: '1', category_name: 'News' }], get_live_streams: [{ stream_id: 5, name: 'Seen Before', category_id: '1' }],
  };
  const p = await provider({
    '/live/u/p/5.ts': (req, res) => { asked++; open++; max = Math.max(max, open); res.on('close', () => { open--; }); res.writeHead(200, { 'Content-Type': 'video/mp2t' }); res.write(data); },
    '/player_api.php': (req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(say[new URL(req.url, 'http://x').searchParams.get('action') || ''] || [])); },
  });
  const s = await app('#EXTM3U\n#EXTINF:-1 group-title="Films",Other (2001)\nhttp://127.0.0.1:9/x.mp4\n', { NODE_OPTIONS: `--require ${clock}` });
  try {
    await s.api('POST', '/api/admin/lists', { type: 'xtream', name: 'X', server: p.base, username: 'u', password: 'p' });
    let it = null;
    assert.ok(await until(async () => { it = ((await s.api('GET', '/api/catalog')).body.items || []).find((i) => i.n === 'Seen Before'); return !!it; }), 'the channel');
    const play = async () => {
      asked = 0;
      const r = (await s.api('POST', '/api/play/session', { k: it.k, live: true, codecs: ['h264'] })).body;
      assert.ok(r.sessionId, JSON.stringify(r));
      await s.api('DELETE', '/api/session/' + r.sessionId);
      await until(() => open === 0);
      return [asked, r.mode, r.vcodec, r.audio.length, r.height];
    };
    assert.deepStrictEqual(await play(), [2, 'remux', 'h264', 1, 240], 'the first time: a look, then the conversion');
    s.signal('SIGUSR2'); await wait(50);
    assert.deepStrictEqual(await play(), [1, 'remux', 'h264', 1, 240], 'then the conversion at once');
    s.signal('SIGUSR2'); await wait(50);
    data = fs.readFileSync(other);
    assert.deepStrictEqual(await play(), [3, 'transcode', 'mpeg2video', 1, 240], 'it has changed: seen, and looked at');
    assert.strictEqual(max, 1);
  } finally { s.stop(); p.close(); }
});

test('a TV’s own player finds a few pieces of a converted film when it starts; a page’s player starts from the first', { skip, timeout: 240000 }, async () => {
  const media = new Media(cfg, tmp('m'), () => ({}));
  await media.detect();
  // (The film comes a second of it every 150 ms: a page's player is told at its first piece.)
  const buf = channel(25), sec = (n) => Math.floor(buf.length / 10 * n / 188) * 188;
  const p = await provider({ '/f.ts': (req, res) => { res.writeHead(200, { 'Content-Type': 'video/mp2t' }); let n = 0; const t = setInterval(() => { res.write(buf.subarray(sec(n), sec(n + 1))); if (++n === 10) { clearInterval(t); res.end(); } }, 150); res.on('close', () => clearInterval(t)); } });
  try {
    const pieces = async (o) => { const s = await media.startSession({ input: p.base + '/f.ts', headers: {}, live: false, video: 'h264', ...o }); const n = fs.readFileSync(path.join(s.dir, 'index.m3u8'), 'utf8').split('#EXTINF').length - 1; media.stopSession(s.id); return n; };
    // (How fast ffmpeg makes them is the computer's business: that a start asks for three, and that asking for three waits
    // for three, are looked at each by itself.)
    let told = 0; const real = media._waitReady;
    media._waitReady = function (s, n) { told = n; return real.call(this, s, n); };
    assert.ok(await pieces({ ahead: 3 }) >= 1);
    assert.strictEqual(told, 3);
    media._waitReady = real;
    const some = tmp('some'), list = (n) => fs.writeFileSync(path.join(some, 'index.m3u8'), '#EXTM3U\n' + Array.from({ length: n }, (_, i) => `#EXTINF:2,\nseg0000${i}.ts\n`).join(''));
    list(1);
    let ready = false; const w = media._waitReady({ dir: some, exited: false }, 3).then(() => { ready = true; });
    await wait(150); assert.ok(!ready, 'one isn’t enough'); list(2);
    await wait(150); assert.ok(!ready, 'nor two'); list(3);
    const t1 = Date.now(); await w; assert.ok(Date.now() - t1 < 3000);
    // One that comes no further: told all the same, four seconds after the first.
    const dir = tmp('one'); fs.writeFileSync(path.join(dir, 'index.m3u8'), '#EXTM3U\n#EXTINF:2,\nseg00000.ts\n');
    const t0 = Date.now();
    await media._waitReady({ dir, exited: false }, 1);
    assert.ok(Date.now() - t0 < 1000);
    await media._waitReady({ dir, exited: true, code: 0 }, 3);
    assert.ok(Date.now() - t0 < 1000, 'and one that’s whole');
  } finally { media.stopAll(); p.close(); }
});

test('the browser’s own player jumping to the end of a growing film after a pause: put back where it was', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'web', 'js', 'player.js'), 'utf8');
  const a = src.indexOf('PP._keepPlace = '), code = src.slice(a, src.indexOf('PP.seek = ', a));
  const PP = {}; new Function('PP', 'V', code)(PP, {});
  const mk = (o) => {
    const ls = {}, v = { currentTime: 100, paused: true, seekable: { length: 1, end: () => 700 }, addEventListener: (e, f) => (ls[e] = ls[e] || []).push(f), removeEventListener: (e, f) => { ls[e] = (ls[e] || []).filter((x) => x !== f); } };
    const pl = Object.assign(Object.create(PP), { video: v, sessionId: 's', vod: true, started: true, hls: null }, o);
    pl._keepPlace();
    return { v, pl, say: (e) => (ls[e] || []).slice().forEach((f) => f()), n: () => Object.values(ls).reduce((n, l) => n + l.length, 0) };
  };
  const x = mk();
  x.v.paused = false; x.say('play'); x.v.currentTime = 690; x.say('seeking');
  assert.strictEqual(x.v.currentTime, 100, 'back');
  assert.strictEqual(x.n(), 0, 'once, and nothing left listening');
  // (Chrome's says nothing can be jumped to: started again from there.)
  const z = mk({ base: 600, attempt: 'a', _jumpTo(t, a) { this.to = [t, a]; } }); z.v.seekable = { length: 1, end: () => 0 };
  z.v.paused = false; z.say('play'); z.v.currentTime = 690; z.say('timeupdate');
  assert.deepStrictEqual(z.pl.to, [700, 'a']);
  // Carrying on as it should, a jump the viewer makes, and players that don't need it: left alone.
  const y = mk(); y.v.paused = false; y.say('play'); y.v.currentTime = 101; y.say('timeupdate'); assert.strictEqual(y.v.currentTime, 101);
  y.pl._unkeep(); y.v.currentTime = 900; y.say('seeking'); assert.strictEqual(y.v.currentTime, 900);
  for (const o of [{ hls: {} }, { vod: false }, { sessionId: null }]) assert.strictEqual(mk(o).n(), 0);
});
