'use strict';
// 3.2.1: starting sooner: what's inside a file is remembered, and a player that has the file and can't show it isn't waited for.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const src = read('web/js/player.js');
const turn = () => new Promise((r) => setImmediate(r));
const plain = (x) => JSON.parse(JSON.stringify(x));
const { Formats } = require('../lib/formats');
const { JsonFile } = require('../lib/store');

/** The whole player with its page, clock and network pretended. `net`: what each request gets. */
function rig(o = {}) {
  let now = 1e9; const timers = [], win = {}, evs = {}, asked = [], said = [], reports = [];
  const node = () => ({ hidden: false, innerHTML: '', textContent: '', style: {}, dataset: {}, className: '', classList: { toggle() {}, add() {}, remove() {}, contains: () => false }, setAttribute() {}, removeAttribute() {}, hasAttribute: () => false, addEventListener() {}, removeEventListener() {}, appendChild() {}, querySelector: () => null });
  const net = { on: true, onLine: true };
  const navigator = { userAgent: 'x', get onLine() { return net.onLine; } };
  const setT = (f, ms, every) => { const t = { f, at: now + (ms || 0), every }; timers.push(t); return t; };
  const clr = (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); };
  const say = (x, v) => x.replace(/\{(\w+)\}/g, (m, k) => (v && v[k] !== undefined ? v[k] : m));
  const L = {};
  const video = Object.assign(node(), { paused: false, readyState: 0, videoWidth: 640, buffered: { length: 0 }, seekable: { length: 0 }, currentTime: 0, play: () => Promise.resolve(), pause() {}, load() {}, addEventListener: (n, f) => { (L[n] = L[n] || []).push(f); }, removeEventListener: (n, f) => { L[n] = (L[n] || []).filter((x) => x !== f); }, fire: (n) => (L[n] || []).slice().forEach((f) => f()) });
  const V = {
    en: say, t: say, tm: (x) => x, tn: (n, a, b) => b, esc: (x) => x, icon: () => '', $: node, $$: () => [], art: () => '',
    ls: { get: (k, d) => d, set() {} }, pref: () => undefined, device: {}, crumb() {}, clamp: (x, a, b) => Math.max(a, Math.min(b, x)), announce() {}, toast() {}, rt: { open: () => net.on, presence() {} }, _rtEver: true,
    on: (n, f) => { (evs[n] = evs[n] || []).push(f); }, off: (n, f) => { evs[n] = (evs[n] || []).filter((x) => x !== f); }, emit() {}, mbSupported: () => false, reportError: (k, e) => reports.push(k + ': ' + e.message),
    api: (u, q) => { asked.push([now, u, q && q.body && q.body.alt]); if (!net.on) { const e = new Error(net.onLine ? 'Can’t reach the server.' : 'You’re offline.'); e.offline = true; return Promise.reject(e); } return Promise.resolve(o.api(u, (q && q.body) || {})); },
  };
  const S = { settings: { ffmpeg: true, relayLists: ['r'] }, conn: 'c' };
  const ctx = vm.createContext({ V, S, navigator, location: { protocol: 'https:', origin: 'https://x', href: 'https://x/', host: 'x' }, window: { addEventListener: (n, f) => { (win[n] = win[n] || []).push(f); }, removeEventListener: (n, f) => { win[n] = (win[n] || []).filter((x) => x !== f); }, fetch: 1 },
    document: { hidden: false, createElement: () => Object.assign(node(), { canPlayType: () => '' }), addEventListener() {}, body: Object.assign(node(), { contains: () => false }), documentElement: { hasAttribute: () => false } }, console: { warn() {}, log() {}, error() {} }, Promise, URL, Error, JSON, Object, Math, Date: Object.assign(function () {}, { now: () => now }),
    setTimeout: (f, ms) => setT(f, ms), clearTimeout: clr, setInterval: (f, ms) => setT(f, ms, ms), clearInterval: clr,
    fetch: (u) => { asked.push([now, u.split('?')[0]]); return net.on ? Promise.resolve({ status: 200, headers: { get: () => 'application/json' } }) : Promise.reject(new TypeError('Failed to fetch')); } });
  vm.runInContext(src, ctx);
  const p = Object.create(V.Player.prototype);
  Object.assign(p, { host: node(), el: node(), video, token: 0, _wake() {}, _titles() {}, _menuRefresh() {}, _saveProgress() {}, _accountWatched() {}, _loadExtras() {}, _watchPicture() {}, _checkSound() {}, _pickLangs() {}, _mediaSession() {}, _wakeLock() {}, _closeMenu() {}, _routeReason: () => '', _lengthCheck() {}, _lengthReport() {}, _statStart() {}, _attachMedia(a) { if (o.play) setT(() => o.play(p, video, a), 200); } });
  p._msg = (m) => { said.push([now, m ? [m.title, m.sub].filter(Boolean).join(' | ') : '']); p.saying = m; };
  const run = async (ms) => { const to = now + ms; for (;;) { for (let i = 0; i < 12; i++) await turn(); timers.sort((a, b) => a.at - b.at); if (!timers.length || timers[0].at > to) break; const t = timers[0]; now = Math.max(now, t.at); if (t.every) t.at = now + t.every; else timers.shift(); t.f(); } now = to; };
  const fire = (n) => (win[n] || []).slice().forEach((f) => f());
  return { V, S, p, net, asked, said, reports, run, fire, video, evs, win, ctx, clock: () => now };
}
const plays = (v) => { v.readyState = 4; v.fire('playing'); };
const store = () => { const m = {}; return { get: (k, d) => (k in m ? m[k] : d), set: (k, v) => { if (v === null) delete m[k]; else m[k] = plain(v); }, m }; };

/** A PlayStation with a film: own(video, setTimeout) is what its player does with the file, conv: when the conversion answers. */
async function start({ own, conv = 2400, codec = 'eac3', plan, reach, ls = store(), ms = 30e3, ua = 'Mozilla/5.0 (PlayStation; PlayStation 4/14.05)' }) {
  const said = [];
  const r = rig({ api: (u, b) => { said.push([u, b]); return /play.session$/.test(u) ? new Promise((ok) => r.ctx.setTimeout(() => ok({ sessionId: 's', url: '/x', mode: 'remux', vcodec: 'h264', audio: [{ i: 0, codec }] }), conv)) : /sources/.test(u) ? { sources: [{ alt: -1, limit: 3 }], reach: reach && { alt: -1, info: reach } } : {}; } });
  r.V.ls = ls; r.V.signMedia = () => /PlayStation/.test(ua); r.V.codecs = () => ['h264'];
  const ways = [];
  r.p._attachMedia = (a) => { ways.push([a.via, a.mode || a.kind, r.clock() - t0]); r.video.readyState = 0; r.video.buffered = { length: 0 }; if (a.via === 'session') r.ctx.setTimeout(() => plays(r.video), 300); else own(r.video, (f, t) => r.ctx.setTimeout(f, t)); };
  r.p._warmOk = true;
  let at = 0; const t0 = r.clock(); r.p._afterStart = function () { at = r.clock() - t0; this.started = true; };
  r.p.load({ k: 'f1', t: 'movie', n: 'F', u: 'http://p/1.mp4' }, plan ? { plan } : {});
  await r.run(ms);
  return { at, ways, said, V: r.V, p: r.p, ls };
}
const has = (n) => ({ length: 1, start: () => 0, end: () => n });
const both = [{ via: 'direct', kind: 'native', url: 'http://p/1.mp4' }, { via: 'session', mode: 'remux' }, { via: 'session', mode: 'transcode' }];

test('a console that has half a minute of the film and says nothing about it: the conversion after 3 seconds of that, not after 12', async () => {
  const stuck = (v, t) => { t(() => { v.buffered = has(12); }, 1500); t(() => { v.buffered = has(30); }, 3000); };
  const a = await start({ own: stuck, plan: both });
  assert.deepStrictEqual(a.ways.map((x) => x[0]), ['direct', 'session']);
  assert.ok(a.at >= 4500 && a.at < 6000, 'started after ' + a.at);
  // What it was is known from the conversion, and kept: this copy isn't handed to it again, nor another with that sound.
  assert.deepStrictEqual(plain(a.V.cantOwn.list()), ['eac3']);
  assert.deepStrictEqual(plain(a.V.playCaps().own), ['eac3']);
  // (Plain sound and an ordinary picture: something else was wrong with it. Nothing is learned about formats.)
  assert.deepStrictEqual(plain((await start({ own: stuck, plan: both, codec: 'aac' })).V.cantOwn.list()), []);
});

test('its own player isn’t given up on while it’s getting on with it', async () => {
  // Slow, but it says what it has: its 12 seconds, as before, when no conversion is ready.
  const slow = (v, t) => { t(() => { v.buffered = has(9); v.readyState = 1; }, 4000); t(() => plays(v), 11000); };
  let a = await start({ own: slow, conv: 60e3, plan: both });
  assert.deepStrictEqual([a.at, a.ways.map((x) => x[0]).join()], [11000, 'direct']);
  // Data that has only just come: 3 seconds with it before it's called stuck.
  a = await start({ own: (v, t) => { t(() => { v.buffered = has(20); }, 5000); t(() => plays(v), 7400); }, plan: both });
  assert.deepStrictEqual([a.at, a.ways.length], [7400, 1]);
  // Nothing at all, and the conversion's there: 8 seconds, not 12.
  a = await start({ own: () => {}, plan: both });
  assert.ok(a.at >= 8000 && a.at < 9500, 'started after ' + a.at);
  // The same without one: 12.
  a = await start({ own: () => {}, conv: 11e3, plan: both });
  assert.ok(a.ways[1][2] >= 12000, 'the next way after ' + a.ways[1][2]);
});

test('a file the server knows this player can’t play is converted at once; the others go to it as they always have', async () => {
  const info = { kind: 'native', mse: false, url: 'http://p/1.mp4', finite: true };
  const a = await start({ own: () => {}, reach: { ...info, noPlay: true } });
  assert.strictEqual(a.ways[0][0], 'session');
  assert.ok(a.at < 4000, 'started after ' + a.at);
  const b = await start({ own: (v, t) => t(() => plays(v), 2000), reach: info });
  assert.deepStrictEqual([b.ways.length, b.ways[0][0]], [1, 'direct']);
});

test('what’s inside a file is remembered, and an episode is taken to be like the others of its series on that list', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'formats-'));
  t.after(() => { JsonFile.all.forEach((f) => clearTimeout(f._timer)); fs.rmSync(dir, { recursive: true, force: true }); });
  let now = Date.parse('2026-12-29');
  const f = new Formats(dir, { now: () => now }), pr = (o) => ({ vcodec: 'h264', acodec: 'eac3', pixfmt: 'yuv420p', height: 1080, width: 1920, ...o });
  const kin = Formats.kin('l1', 's1', 'http://p/series/u/p/11.mp4?x=1');
  assert.strictEqual(kin, 'l1|s1|mp4', 'nothing of the address but its kind of file');
  assert.ok(f.note('l1:e:11', pr(), kin));
  assert.ok(!f.note('l1:e:12', { vcodec: 'h264', height: 0 }, kin) && !f.note('l1:e:12', null, kin), 'a look that didn’t see the picture says nothing');
  assert.strictEqual(f.get('l1:e:11').a, 'eac3'); assert.strictEqual(f.get('l1:e:12'), null);
  assert.strictEqual(f.like(kin).n, 1);
  f.note('l1:e:11', pr(), kin); assert.strictEqual(f.like(kin).n, 1, 'the same one again');
  f.note('l1:e:12', pr(), kin); assert.strictEqual(f.like(kin).n, 2);
  f.note('l1:e:13', pr({ acodec: 'aac' }), kin); assert.deepStrictEqual([f.like(kin).n, f.like(kin).a], [1, 'aac'], 'another kind among them: counted again from there');
  assert.strictEqual(f.like(Formats.kin('l2', 's1', '1.mp4')), null, 'another list’s are its own'); assert.strictEqual(f.like(''), null);
  f.f.flush(true);
  assert.strictEqual(new Formats(dir, { now: () => now }).get('l1:e:12').h, 1080, 'after a restart too');
  now += 91 * 86400e3; assert.strictEqual(f.get('l1:e:11'), null, 'not for ever');
  for (let i = 0; i < 5100; i++) { now++; f.note('x' + i, pr()); }
  assert.ok(Object.keys(f.f.data.m).length <= 5050);
});

test('the server says so of a sound or picture the device’s own player has failed with, and only of that', () => {
  const s = read('server.js'), cut = (a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return s.slice(i, j + b.length); };
  const ctx = vm.createContext({ Array, String });
  vm.runInContext(cut('function cantOwn(', '\n') + cut('function playScore(', '\n}\n') + cut('function notShown(', '\n}\n') + cut('function playScore1(', '\n}\n') + 'this.score = playScore; this.shown = notShown; this.own = cantOwn;', ctx);
  const ps = { mkv: false, mb: false, ac3: false, eac3: false }, tv = { ...ps, ac3: true, eac3: true };
  assert.strictEqual(ctx.score('http://p/1.mp4', { v: 'h264', a: 'eac3' }, tv), 0);
  assert.strictEqual(ctx.score('http://p/1.mp4', { v: 'h264', a: 'eac3' }, { ...tv, own: ['eac3'] }), 3, 'it says it does, and it didn’t');
  assert.strictEqual(ctx.score('http://p/1.mp4', { v: 'h264', a: 'aac' }, { ...tv, own: ['eac3'] }), 0);
  assert.strictEqual(ctx.score('http://p/1.mp4', null, { ...tv, own: ['eac3'] }), 0, 'nothing known: tried');
  assert.deepStrictEqual(plain(ctx.own(['eac3', 'x', null, 'hevc'])), ['eac3', 'hevc']);
  assert.strictEqual(ctx.shown({ v: 'hevc', h: 800, pix: 'yuv420p10le' }, { no: [{ c: 'hevc', s: 800, ten: true }] }, ''), true, 'an episode, by the height that was seen');
});

let ffmpeg = true;
try { require('child_process').execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { ffmpeg = false; }
test('the whole of it: two episodes looked into, the server started again, and a console’s third is converted at once', { timeout: 240000, skip: !ffmpeg && 'needs ffmpeg' }, async () => {
  const { spawn, execFileSync } = require('child_process'), http = require('http'), net = require('net');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'start-')), media = path.join(dir, 'ep.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25', '-f', 'lavfi', '-i', 'sine', '-t', '8', '-c:v', 'libx264', '-g', '25', '-pix_fmt', 'yuv420p', '-c:a', 'eac3', '-movflags', '+faststart', media]);
  const data = {
    '': { user_info: { auth: 1, status: 'Active', exp_date: '0', max_connections: '0' }, server_info: { timezone: 'UTC' } },
    get_series_categories: [{ category_id: '3', category_name: 'Series' }], get_series: [{ series_id: 20, name: 'Harbor Lights', category_id: '3' }],
    get_series_info: { info: {}, episodes: { 1: [1, 2, 3].map((n) => ({ id: 200 + n, episode_num: n, season: 1, title: 'Part ' + n, container_extension: 'mp4', info: { duration_secs: 8 } })) } }, // (what's in them it doesn't say)
  };
  const panel = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/player_api.php') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(data[u.searchParams.get('action') || ''] || [])); }
    if (!/^\/series\/u\/p\/20\d\.mp4$/.test(u.pathname)) { res.writeHead(404); return res.end(); }
    const size = fs.statSync(media).size, m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''), a = m ? +m[1] : 0, z = m && m[2] ? +m[2] : size - 1;
    res.writeHead(m ? 206 : 200, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': z - a + 1, ...(m ? { 'Content-Range': `bytes ${a}-${z}/${size}` } : {}) });
    fs.createReadStream(media, { start: a, end: z }).pipe(res);
  }).listen(0, '127.0.0.1');
  await new Promise((r) => panel.once('listening', r));
  const port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  let app, cookie = '';
  const boot = async () => {
    let out = '';
    app = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir, NO_RESPAWN: '1', SITE_PASSWORD: 'pw-test' }, stdio: ['ignore', 'pipe', 'pipe'] });
    app.stdout.on('data', (d) => { out += d; }); app.stderr.on('data', (d) => { out += d; });
    for (let i = 0; i < 1200 && !/Ready/.test(out) && app.exitCode === null; i++) await wait(100);
    assert.match(out, /Ready/, out);
  };
  const quit = async () => { const p = app; if (p.exitCode === null) { p.kill('SIGTERM'); await Promise.race([new Promise((r) => p.once('exit', r)), wait(15000).then(() => p.kill('SIGKILL'))]); } };
  const api = async (method, p, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { 'X-App': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = r.headers.getSetCookie(); if (sc.length) cookie = sc.map((c) => c.split(';')[0]).join('; ');
    return r.json().catch(() => null);
  };
  try {
    await boot();
    await api('POST', '/api/login', { password: 'pw-test' });
    await api('POST', '/api/profiles', { name: 'Alex', avatar: 1, pin: '1234' });
    await api('POST', '/api/admin/lists', { type: 'xtream', name: 'X', server: `http://127.0.0.1:${panel.address().port}`, username: 'u', password: 'p' });
    let show; for (let i = 0; i < 150 && !show; i++) { const c = await api('GET', '/api/catalog'); show = c && c.items && c.items.find((x) => x.t === 'show'); if (!show) await wait(100); }
    const r0 = await api('GET', `/api/show/${show.k}/episodes`), eps = Array.isArray(r0) ? r0 : Array.isArray(r0.episodes) ? r0.episodes : r0.episodes.episodes;
    const caps = { mkv: false, hevc: false, vp9: false, av1: false, ac3: false, eac3: false, mb: false };
    const reach = async (n, c) => (await api('POST', '/api/play/sources', { k: eps.find((x) => x.e === n).k, sk: show.k, origin: 'http://x', caps: { ...caps, ...c }, reach: { ua: 'PlayStation' } })).reach.info;
    assert.strictEqual((await reach(3, { own: ['eac3'] })).noPlay, undefined, 'nothing is known of it yet: tried');
    for (const n of [1, 2]) {
      const s = await api('POST', '/api/play/session', { k: eps.find((x) => x.e === n).k, sk: show.k, mode: 'remux', codecs: ['h264'], live: false, seek: 0 });
      assert.strictEqual(s.audio[0].codec, 'eac3', JSON.stringify(s));
      await api('DELETE', '/api/session/' + s.sessionId);
    }
    await quit(); await boot();
    assert.strictEqual((await reach(1, { own: ['eac3'] })).noPlay, true, 'this very one');
    assert.strictEqual((await reach(3, { own: ['eac3'] })).noPlay, true, 'one nobody looked into, like the other two');
    assert.strictEqual((await reach(1, {})).noPlay, undefined, 'a device that hasn’t failed with it: straight from the provider, as before');
    assert.ok(!/series\/u\/p|127\.0\.0\.1/.test(fs.readFileSync(path.join(dir, 'formats.json'), 'utf8')), 'no address in the file');
  } finally { await quit(); panel.close(); await wait(200); fs.rmSync(dir, { recursive: true, force: true }); }
});
