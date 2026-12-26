// 3.0.12, from the household's "Slow to start" reports: what a start waited for that it needn't.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const http = require('http');
const vm = require('vm');
const { spawn, spawnSync } = require('child_process');
const cfg = require('../lib/config');

const skip = spawnSync(cfg.ffmpeg, ['-version']).status !== 0 && 'no ffmpeg';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `d26-${n}-`));
const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const until = async (fn, ms = 10000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await fn()) return true; await wait(25); } return false; };
const within = (p, ms) => { let t; return Promise.race([p, new Promise((r) => { t = setTimeout(r, ms, 'too late'); })]).finally(() => clearTimeout(t)); };

/** 10 seconds of picture and sound, a key frame every 4 seconds. */
const clips = new Map();
function clip(name, ...o) {
  if (!clips.has(name)) {
    const f = path.join(tmp('clip'), name);
    const r = spawnSync(cfg.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '10', ...o, f]);
    assert.strictEqual(r.status, 0, String(r.stderr));
    clips.set(name, fs.readFileSync(f));
  }
  return clips.get(name);
}
const X264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '100', '-keyint_min', '100', '-sc_threshold', '0', '-c:a', 'aac'];
const h264 = () => clip('h264.mkv', ...X264), mpeg2 = () => clip('mpeg2.mkv', '-c:v', 'mpeg2video', '-c:a', 'aac'), channel = () => clip('ch.ts', ...X264);

/** An Xtream provider of one connection. say(action, query) → its answer (undefined: none, ever); video(id, req, res). */
async function xtream(say, video) {
  const p = { open: 0, seen: [], asked: [], conns: '1' };
  p.srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), a = u.searchParams.get('action') || '';
    if (u.pathname === '/player_api.php') {
      if (a) p.asked.push(a);
      const j = a ? say(a, u.searchParams) : { user_info: { auth: 1, status: 'Active', exp_date: '0', max_connections: p.conns }, server_info: { timezone: 'UTC' } };
      if (j === undefined && a === 'get_vod_info') return; // (it never answers)
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(j || []));
    }
    const m = /^\/(?:live|movie)\/u\/p\/(\d+)\.(\w+)$/.exec(u.pathname);
    if (!m) { res.writeHead(404); return res.end(); }
    p.open++; p.seen.push(m[1]);
    res.on('close', () => { p.open--; });
    video(m[1], req, res);
  });
  await new Promise((ok) => p.srv.listen(0, '127.0.0.1', ok));
  p.base = `http://127.0.0.1:${p.srv.address().port}`;
  p.close = () => { p.srv.closeAllConnections(); p.srv.close(); };
  return p;
}
const file = (data) => (req, res) => {
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''), a = m ? +m[1] : 0, z = m && m[2] ? Math.min(+m[2], data.length - 1) : data.length - 1;
  res.writeHead(m ? 206 : 200, { 'Content-Type': 'video/x-matroska', 'Accept-Ranges': 'bytes', 'Content-Length': z - a + 1, ...(m ? { 'Content-Range': `bytes ${a}-${z}/${data.length}` } : {}) });
  res.end(data.subarray(a, z + 1));
};
/** The real server, signed in, with these Xtream lists. */
async function app(...panels) {
  const env = panels[0].env || {};
  const port = await freePort(), dir = tmp('data');
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir, NO_RESPAWN: '1', NO_FRONT: '1', SITE_PASSWORD: 'pw-test', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', cookie = '';
  srv.stdout.on('data', (d) => { out += d; });
  srv.stderr.on('data', (d) => { out += d; });
  const api = async (method, u, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${u}`, { method, headers: { 'X-App': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = r.headers.getSetCookie(); if (sc.length) cookie = sc.map((c) => c.split(';')[0]).join('; ');
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const s = { api, out: () => out, stop: () => srv.kill('SIGKILL'), item: null };
  assert.ok(await until(() => /Ready/.test(out), 20000), out);
  await api('POST', '/api/login', { password: 'pw-test' });
  await api('POST', '/api/profiles', { name: 'Alex', avatar: 1, pin: '1234' });
  s.add = async (p, name) => { await api('POST', '/api/admin/lists', { type: 'xtream', name, server: p.base, username: 'u', password: 'p' }); };
  for (const [i, p] of panels.entries()) await s.add(p, 'P' + i);
  s.item = async (n, ok = () => true) => { let it = null; assert.ok(await until(async () => { it = ((await api('GET', '/api/catalog')).body.items || []).find((i) => i.n.startsWith(n)); return it && ok(it); }), n); return it; };
  return s;
}
/** The stream relay, set up in the app's Admin. */
async function relayFor(s) {
  await s.api('PUT', '/api/admin/settings', { relay: { url: 'http://127.0.0.1:9' } }); // (its secret is made then)
  const secret = (await s.api('GET', '/api/admin/relay/secret')).body.secret, port = await freePort();
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'relay', 'relay.js')], { env: { ...process.env, RELAY_SECRET: secret, PORT: String(port), RELAY_ALLOW_PRIVATE: '1', RELAY_CACHE_DIR: tmp('relay') }, stdio: ['ignore', 'pipe', 'inherit'] });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  assert.ok(await until(() => /Stream relay/.test(out)), out);
  await s.api('PUT', '/api/admin/settings', { relay: { url: `http://127.0.0.1:${port}` } });
  assert.strictEqual((await s.api('POST', '/api/admin/relay/test')).body.ok, true);
  return { stop: () => p.kill('SIGKILL') };
}

test('a channel whose picture is late, on an account of one connection: looked at once, not twice, before it’s converted', { skip, timeout: 120000 }, async () => {
  const buf = channel(), from = Math.floor(buf.length / 20 / 188) * 188; // (joined half a second after a key frame)
  const p = await xtream((a) => (a === 'get_live_categories' ? [{ category_id: '1', category_name: 'News' }] : a === 'get_live_streams' ? [{ stream_id: 5, name: 'Late One', category_id: '1' }, { stream_id: 6, name: 'Late Two', category_id: '1' }] : []),
    (id, req, res) => { res.writeHead(200, { 'Content-Type': 'video/mp2t' }); res.write(buf.subarray(from)); });
  const s = await app(p);
  try {
    const play = async (k, o) => {
      p.seen.length = 0;
      const r = (await s.api('POST', '/api/play/session', { k, live: true, codecs: ['h264'], ...o })).body;
      assert.ok(r.sessionId, JSON.stringify(r) + s.out());
      await s.api('DELETE', '/api/session/' + r.sessionId);
      await until(() => p.open === 0);
      assert.ok(r.t.first > 0 && r.t.first <= r.t.conv && r.t.prep >= 0, 'where the time went: ' + JSON.stringify(r.t));
      return [p.seen.length, r.mode, r.vcodec, r.audio.length, r.height];
    };
    const one = (await s.item('Late One')).k, two = (await s.item('Late Two')).k;
    assert.deepStrictEqual(await play(one, { mode: 'transcode', height: 240 }), [2, 'transcode', 'h264', 1, 0], 'one look, one conversion');
    assert.deepStrictEqual(await play(one, { mode: 'transcode', height: 240 }), [1, 'transcode', 'h264', 1, 0], 'the next time what that look saw will do');
    // (Only for converting it: a copy of it needs the size and kind of the picture, which that look hadn't seen.)
    assert.deepStrictEqual(await play(one, { mode: 'remux' }), [2, 'remux', 'h264', 1, 240]);
    assert.deepStrictEqual(await play(two, { mode: 'remux' }), [2, 'remux', 'h264', 1, 240], 'the copy’s own first piece says how big it is');
    assert.deepStrictEqual(await play(two, { mode: 'remux' }), [1, 'remux', 'h264', 1, 240]);
  } finally { s.stop(); p.close(); }
});

test('a film its provider says nothing about: its start doesn’t wait for that, nor for the look inside', { skip, timeout: 120000 }, async () => {
  const p = await xtream((a) => (a === 'get_vod_categories' ? [{ category_id: '1', category_name: 'Films' }] : a === 'get_vod_streams' ? [{ stream_id: 7, name: 'Usual Kind (2011)', category_id: '1', container_extension: 'mkv' }, { stream_id: 8, name: 'Other Kind (2012)', category_id: '1', container_extension: 'mkv' }] : a === 'get_vod_info' ? undefined : []),
    (id, req, res) => file(id === '7' ? h264() : mpeg2())(req, res));
  h264(); mpeg2();
  const s = await app(p);
  let r = null;
  try {
    r = await relayFor(s);
    const ask = async (n) => { const k = (await s.item(n)).k, g = await within(s.api('POST', '/api/play/session', { k, mode: 'remux', codecs: ['h264'] }), 20000); assert.notStrictEqual(g, 'too late', n); assert.ok(g.body.sessionId, JSON.stringify(g.body) + s.out()); return g.body; };
    const a = await ask('Usual Kind');
    assert.ok(p.asked.includes('get_vod_info'), 'the provider was asked, and is still to answer');
    assert.deepStrictEqual([a.quick, a.mode], [true, 'remux'], 'the look beside the conversion');
    // One that turns out to be something else: made the right way all the same.
    const b = await ask('Other Kind');
    assert.deepStrictEqual([b.mode, b.vcodec, b.height], ['transcode', 'mpeg2video', 240]);
  } finally { if (r) r.stop(); s.stop(); p.close(); }
});

test('a film nobody says anything about, and whose look inside doesn’t come in time: its first piece says what it is', { skip, timeout: 120000 }, async () => {
  const p = await xtream((a) => (a === 'get_vod_categories' ? [{ category_id: '1', category_name: 'Films' }] : a === 'get_vod_streams' ? [{ stream_id: 8, name: 'Other Kind (2012)', category_id: '1', container_extension: 'mkv' }] : []), (id, req, res) => file(mpeg2())(req, res));
  mpeg2();
  // (An ffprobe that never comes back from anything on the network.)
  const slow = path.join(tmp('probe'), 'ffprobe');
  fs.writeFileSync(slow, `#!/bin/sh\ncase "$*" in *http*) exec sleep 30;; esac\nexec "${cfg.ffprobe}" "$@"\n`, { mode: 0o755 });
  p.env = { FFPROBE_PATH: slow };
  const s = await app(p);
  let r = null;
  try {
    r = await relayFor(s);
    const g = (await s.api('POST', '/api/play/session', { k: (await s.item('Other Kind')).k, mode: 'remux', codecs: ['h264'] })).body;
    assert.deepStrictEqual([g.mode, g.vcodec], ['transcode', 'mpeg2video'], JSON.stringify(g) + s.out());
  } finally { if (r) r.stop(); s.stop(); p.close(); }
});

test('one provider that doesn’t say what its copy is like: what’s known of the others counts, and it isn’t waited for again', { timeout: 120000 }, async () => {
  const films = (id) => (a) => (a === 'get_vod_categories' ? [{ category_id: '1', category_name: 'Films' }] : a === 'get_vod_streams' ? [{ stream_id: id, name: 'Two Copies (2011)', year: '2011', category_id: '1', container_extension: 'mkv' }] : null);
  const silent = await xtream((a) => (a === 'get_vod_info' ? undefined : films(1)(a)), (id, q, res) => res.end());
  const says = await xtream((a) => (a === 'get_vod_info' ? { info: { duration_secs: 5400, video: { codec_name: 'hevc', pix_fmt: 'yuv420p' }, audio: { codec_name: 'aac' } }, movie_data: { stream_id: 2 } } : films(2)(a)), (id, q, res) => res.end());
  const s = await app(silent, says);
  try {
    const k = (await s.item('Two Copies', (i) => (i.a || []).length === 1)).k;
    const ask = () => s.api('POST', '/api/play/sources', { k, caps: { mkv: true, hevc: false, mb: false } });
    const fmt = (r) => Object.fromEntries(r.body.sources.map((x) => [x.name, x.fmt]));
    assert.deepStrictEqual(fmt(await ask()), { P0: 1, P1: 4 }, 'P1’s copy is HEVC, which this device doesn’t play');
    const t0 = Date.now(), again = await ask();
    assert.ok(Date.now() - t0 < 2000, `waited ${Date.now() - t0} ms for it again`);
    assert.deepStrictEqual(fmt(again), { P0: 1, P1: 4 });
  } finally { s.stop(); silent.close(); says.close(); }
});

test('a device that plays no MKV files itself: the file isn’t read first to see whether it might', { skip, timeout: 120000 }, async () => {
  const ranges = [];
  const p = await xtream((a) => (a === 'get_vod_categories' ? [{ category_id: '1', category_name: 'Films' }] : a === 'get_vod_streams' ? [{ stream_id: 7, name: 'Some Film (2011)', category_id: '1', container_extension: 'mkv' }] : a === 'get_vod_info' ? undefined : []),
    (id, req, res) => { ranges.push(req.headers.range || ''); file(h264())(req, res); });
  const s = await app(p);
  let r = null;
  try {
    const k = (await s.item('Some Film')).k, codecs = {};
    r = await relayFor(s);
    for (const mkv of [false, true]) {
      ranges.length = 0;
      const t0 = Date.now();
      const got = await within(s.api('POST', '/api/play/sources', { k, origin: 'https://x', caps: { mkv, mb: true }, reach: { ua: 'x' } }), 10000);
      assert.notStrictEqual(got, 'too late', 'waited for what the provider has to say');
      if (!mkv) { assert.ok(Date.now() - t0 < 2000, `waited ${Date.now() - t0} ms`); assert.ok(await until(() => p.asked.includes('get_vod_info')), 'asked all the same'); }
      const a = got.body.reach.info;
      const b = (await s.api('POST', '/api/play/reach', { k, alt: -1, origin: 'https://x', caps: { mkv, mb: true } })).body;
      assert.deepStrictEqual([a.kind, b.kind], ['ffmpeg', 'ffmpeg']);
      codecs[mkv] = [ranges.length, a.codecs, b.codecs];
    }
    const seen = { v: 'h264', a: 'aac', pix: '' };
    assert.deepStrictEqual(codecs, { false: [0, undefined, undefined], true: [1, seen, seen] });
  } finally { if (r) r.stop(); s.stop(); p.close(); }
});

test('a "Slow to start" report says where the time went, which copies were left, and when no provider answered at all', () => {
  const src = fs.readFileSync(path.join(__dirname, '../web/js/player.js'), 'utf8');
  const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return src.slice(i, j); };
  const report = (o) => {
    const reports = [], stats = [], PP = {}, now = 1e9;
    const V = { t: (x, v) => x.replace(/\{(\w+)\}/g, (m, k) => (v && v[k] !== undefined ? v[k] : m)), hiddenMs: () => 0, api: (u, q) => { stats.push(q.body); return Promise.resolve({ id: 'x' }); }, reportError: (k, e, x) => reports.push([k, e.message, x]) };
    vm.runInNewContext(cut('PP._statStart = ', 'PP._statTick = ') + cut('PP._leaving = ', '\n'), { V, PP, S: { settings: {} }, MODE_LABEL: { 'session:remux': 'Server conversion (remux)' }, location: { host: 'x' }, Date: { now: () => now }, Math });
    const p = Object.assign(Object.create(PP), { it: { k: 'a', t: 'movie', n: 'A film', a: [{}, {}] }, alt: 1, attempt: { via: 'session', mode: 'remux' }, _statFlush() {}, _routeName: () => 'convert', _routeReason: () => 'format', _clickAt: now - 21000, _attemptLog: [], attemptVia: 'session',
      _ph: { at: now - 1000, pre: 2000, prep: 500, look: 8000, conv: 9000, first: 5000, net: 500 } }, o.p);
    if (o.left) PP._leaving.call(Object.assign(p, { alt: 0 }), 'silent', now - 3600);
    p.alt = 1;
    p._statStart();
    return { r: JSON.parse(JSON.stringify(reports)), stats };
  };
  const { r, stats } = report({ left: true, p: { _raced: { order: [{ alt: 1, ok: true, ms: 900 }, { alt: 0, ok: false, err: 'HTTP 400' }] } } });
  assert.strictEqual(r[0][1], 'Slow to start (Server conversion (remux))');
  assert.deepStrictEqual(r[0][2].stages, { pre: 2500, prep: 500, look: 8000, conv: 9000, first: 5000, net: 500, play: 1000 });
  assert.strictEqual(['pre', 'look', 'conv', 'net', 'play'].reduce((n, k) => n + stats[0].ph[k], 0), 21000, 'all of it, once');
  assert.deepStrictEqual(r[0][2].left, [{ alt: 0, via: 'session', ms: 3600, why: 'silent' }]);
  const no = (alt) => ({ alt, ok: false, ms: 8000, err: 'Nothing arrived in time' });
  assert.strictEqual(report({ p: { _raced: { order: [{ alt: 2, untested: true }, no(-1), no(0)] } } }).r[0][1], 'Slow to start: none of the providers answered in time');
  // (One silent provider, or some that said no: this title's own trouble, as before.)
  for (const order of [[no(0)], [no(0), { alt: 1, ok: false, err: 'HTTP 403' }], [no(0), { alt: 1, ok: true, ms: 5 }]]) assert.match(report({ p: { _raced: { order } } }).r[0][1], /^Slow to start \(/);
});
