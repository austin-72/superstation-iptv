'use strict';
// 3.4.0, from two viewers' reports: a film or episode its provider lists and doesn't have is remembered (lib/missing.js): found out when
// its page opens, before Play is pressed, and its copy goes after the title's others until it's there again.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net'), http = require('http'), vm = require('vm');
const { spawn, spawnSync } = require('child_process');
const ff = process.env.FFMPEG_PATH || 'ffmpeg', skip = spawnSync(ff, ['-version']).status !== 0 && 'no ffmpeg';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `d34-${n}-`));
const until = async (fn, ms = 10000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await fn()) return true; await wait(25); } return false; };
const freePort = () => require('./free-port')();

test('a copy is missing for three days, or until it’s there', () => {
  const { Missing } = require('../lib/missing'), dir = tmp('miss'), m = new Missing(dir), t = Date.now();
  m.note('l1', 'movie', 'http://p/movie/u/p/77.mkv', t); assert.ok(m.has('l1', 'movie', 'http://p/movie/other/login/77.mp4'), 'by its number');
  assert.ok(!m.has('l2', 'movie', 'http://p/movie/u/p/77.mkv')); assert.ok(!m.has('l1', 'episode', 'http://p/series/u/p/77.mkv')); assert.ok(!m.has('l1', 'movie', 'http://p/movie/u/p/77.mkv', t + 3.1 * 86400e3));
  assert.ok(m.found('l1', 'movie', 'http://p/movie/u/p/77.mkv')); assert.ok(!m.has('l1', 'movie', 'http://p/movie/u/p/77.mkv')); assert.ok(!m.found('l1', 'movie', 'http://p/movie/u/p/77.mkv'));
  for (let i = 0; i < 3005; i++) m.note('l1', 'movie', `http://p/movie/u/p/${100 + i}.mkv`, t + i); assert.strictEqual(Object.keys(m.d).length, 3000); assert.ok(!m.has('l1', 'movie', 'http://p/movie/u/p/100.mkv', t));
  assert.ok(!JSON.stringify(m.store.data).includes('http'), 'no address is kept');
});

test('a real server: found missing by the look at it as its page opens; its other copy goes first; there again, the mark goes', { skip, timeout: 120000 }, async () => {
  const film = path.join(tmp('film'), 'f.mp4');
  spawnSync(ff, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=320x180:r=25', '-f', 'lavfi', '-i', 'sine', '-t', '12', '-c:v', 'libx264', '-g', '25', '-c:a', 'aac', '-movflags', '+faststart', film]);
  let gone = { 71: 403, 72: 404, 73: 403 }, busy = '0';
  const prov = (names) => http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x'), a = u.searchParams.get('action') || '', id = (/\/(\d+)\.\w+$/.exec(u.pathname) || [])[1];
    if (u.pathname === '/player_api.php') { r.writeHead(200, { 'Content-Type': 'application/json' }); return r.end(JSON.stringify(!a ? { user_info: { auth: 1, status: 'Active', exp_date: String(Math.round(Date.now() / 1000) + 9e6), max_connections: '2', active_cons: busy }, server_info: { timezone: 'UTC' } } : a === 'get_vod_categories' ? [{ category_id: '1', category_name: 'Films' }] : a === 'get_vod_streams' ? names.map(([stream_id, name]) => ({ stream_id, name, category_id: '1', container_extension: 'mp4' })) : [])); }
    if (!id || gone[id]) { r.writeHead(id ? gone[id] : 404); return r.end(); }
    const n = fs.statSync(film).size, g = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), from = g ? +g[1] : 0, to = g && g[2] ? +g[2] : n - 1;
    r.writeHead(g ? 206 : 200, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': to - from + 1, ...(g ? { 'Content-Range': `bytes ${from}-${to}/${n}` } : {}) }); fs.createReadStream(film, { start: from, end: to }).pipe(r);
  });
  const ps = [prov([[71, 'Lost Glider (1940)'], [72, 'Gone Kite (1941)'], [73, 'Two Places (1942)']]), prov([[80, 'Two Places (1942)']])];
  for (const p of ps) await new Promise((ok) => p.listen(0, '127.0.0.1', ok));
  const port = await freePort(), app = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: tmp('data'), NO_RESPAWN: '1', NO_FRONT: '1', SITE_PASSWORD: 'pw-test' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', cookie = ''; app.stdout.on('data', (d) => { out += d; }); app.stderr.on('data', (d) => { out += d; });
  const api = async (method, u, body) => { const r = await fetch(`http://127.0.0.1:${port}${u}`, { method, headers: { 'X-App': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body && JSON.stringify(body) }); const c = r.headers.getSetCookie(); if (c.length) cookie = c.map((x) => x.split(';')[0]).join('; '); return r.json().catch(() => null); };
  try {
    assert.ok(await until(() => /Ready/.test(out), 30000), out);
    await api('POST', '/api/login', { password: 'pw-test' }); await api('POST', '/api/profiles', { name: 'Ann', pin: '1234' });
    for (const [i, p] of ps.entries()) await api('POST', '/api/admin/lists', { type: 'xtream', name: 'List ' + (i + 1), server: `http://127.0.0.1:${p.address().port}`, username: 'u', password: 'p' });
    let l = []; assert.ok(await until(async () => { l = ((await api('GET', '/api/catalog')) || {}).items || []; return l.length === 3 && l.some((i) => (i.a || []).length || i.na); }, 20000), out);
    const of = (n) => l.find((i) => i.n.startsWith(n)), src = (it) => api('POST', '/api/play/sources', { k: it.k }), look = async (it, alt = -1) => { await wait(3100); return api('POST', '/api/play/warm', { k: it.k, alt, tell: true }); };
    assert.strictEqual((await src(of('Lost'))).missing, undefined, 'nobody knows yet');
    busy = '2'; await wait(2200); assert.strictEqual((await look(of('Lost'))).missing, undefined, 'its account is in use: that’s why it’s refused');
    busy = '0'; await wait(2200); assert.strictEqual((await look(of('Lost'))).missing, true); assert.strictEqual((await src(of('Lost'))).missing, true);
    assert.strictEqual((await look(of('Gone'))).missing, true, 'not found');
    const two = of('Two'), first = (await src(two)).sources[0].alt, lost = first === -1 ? -1 : first, mine = (await src(two)).sources.find((x) => x.name === 'List 1').alt;
    assert.strictEqual((await look(two, mine)).missing, undefined, 'another copy is there'); assert.notStrictEqual((await src(two)).sources[0].alt, mine, 'and goes first'); assert.ok(lost !== undefined);
    gone = {}; const r = await look(of('Lost')); assert.ok(r.ok && !r.missing, 'there again'); assert.strictEqual((await src(of('Lost'))).missing, undefined);
  } finally { app.kill('SIGKILL'); for (const p of ps) { p.closeAllConnections(); p.close(); } }
});

test('its page says so, in a child’s words to a child, and asks again each time it’s opened', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'web/js/watch.js'), 'utf8'), asked = []; let w = { ok: true, missing: true }, drawn = 0;
  const ctx = vm.createContext({ setTimeout: (f) => f(), clearTimeout() {}, S: { settings: { ffmpeg: true } }, V: { entry: () => 1, missingNote: () => { drawn++; }, api: (u, o) => { asked.push(u.slice(10) + (o.body.tell ? ' tell' : '')); return Promise.resolve(/sources/.test(u) ? { sources: [{ alt: -1 }] } : w); } } });
  const i = src.indexOf('var warmed = {}'), j = src.indexOf('\n};\n', src.indexOf('V.warmPlay = ')); vm.runInContext(src.slice(i, j + 4), ctx);
  const it = { k: 'a', t: 'movie' }; ctx.V.warmPlay(it); await wait(5); assert.deepStrictEqual(asked, ['sources', 'warm tell']); assert.ok(ctx.V.missing.a); assert.ok(drawn);
  w = { ok: true }; ctx.V.warmPlay(it); await wait(5); assert.strictEqual(asked.length, 4, 'missing: asked again'); assert.ok(!ctx.V.missing.a); ctx.V.warmPlay(it); await wait(5); assert.strictEqual(asked.length, 4, 'there: not again');
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'web/js/title.js'), 'utf8'), /S\.profile\.kids \? V\.t\('Pick something else\. It may come back\.'\)/);
});

const cut = (src, a, b) => { const i = src.indexOf(a); assert.ok(i >= 0, a); return src.slice(i, src.indexOf(b, i) + b.length); };
const web = (f) => fs.readFileSync(path.join(__dirname, '..', 'web/js', f), 'utf8');
test('pressed all the same: said in plain words, with something else to do; an episode that began by itself is passed over', () => {
  const run = (o = {}) => {
    let shown = null, timer = null; const played = [], eps = { e1: { k: 'e2', t: 'episode', s: 1, e: 2 } }, V = { t: (x, v) => x.replace(/\{(\w+)\}/g, (m, k) => (v || {})[k]), tm: (x) => x, $: () => null, icon: () => '', announce() {}, play: (n) => played.push(n.k), closePlayer: () => played.push('closed'), pref: () => undefined, epLabel: (x) => `S${x.s}:E${x.e}`, nextInOrder: (x) => eps[x.k] || null, missing: {}, seemsMissing: (x, is) => { V.missing[x.k] = is; }, watch: { auto: o.auto || 0, passed: o.passed || 0, it: null } };
    const it = o.movie ? { k: 'm1', t: 'movie' } : { k: 'e1', t: 'episode', s: 1, e: 1 }, ctx = vm.createContext({ PP: {}, V, S: { settings: {}, profile: o.who || {} }, setTimeout: (f) => { timer = f; return 1; }, clearTimeout() {} }); V.watch.it = it;
    vm.runInContext(cut(web('player.js'), 'PP._error = ', '\n};\n'), ctx);
    const p = Object.assign(Object.create(ctx.PP), { it, _attemptLog: o.log || [], el: { classList: { add() {} } }, attempt: null, _notWatching() {}, _teardownMedia() {}, _healthFail() {}, _msg: (m) => { shown = m; }, load: () => played.push('again') });
    p._error(new Error(o.msg || 'The provider refused this stream (403), but the account on “X” works. This one is probably missing or broken there.'));
    return { ...shown, b: Array.from(shown.actions, (a) => a.label + (a.primary ? '*' : '')), press: (i) => { shown.actions[i].fn(); return played; }, wait: () => { if (timer) timer(); return played; }, V };
  };
  const film = run({ movie: true }); assert.deepStrictEqual([film.title, film.b, film.V.missing.m1], ['This film isn’t there right now', ['Pick something else*', 'Try again'], true]); assert.match(film.sub, /its file is missing there/); assert.deepStrictEqual(film.press(0), ['closed']);
  assert.match(run({ movie: true, who: { kids: true } }).sub, /^Pick something else/); assert.match(run({ movie: true, who: { admin: true } }).sub, /\(403\), but the account/);
  assert.strictEqual(run({ movie: true, msg: 'The provider says this stream doesn’t exist (404). It may have been removed.' }).title, 'This film isn’t there right now');
  assert.strictEqual(run({ movie: true, log: [{ msg: 'Couldn’t reach the provider’s server. Try again in a moment.' }] }).title, 'Can’t play this right now', 'another copy may be there');
  const ep = run(); assert.deepStrictEqual([ep.title, ep.b, ep.wait()], ['S1:E1 isn’t there right now', ['Next episode*', 'Try again'], []], 'somebody pressed Play: it waits for them');
  const auto = run({ auto: 1 }); assert.strictEqual(auto.sub, 'Going on with S1:E2 in a moment.'); assert.deepStrictEqual(auto.wait(), ['e2']); assert.deepStrictEqual(run({ auto: 4, passed: 3 }).wait(), [], 'not on and on');
});
test('what comes up next isn’t one that isn’t there', () => {
  const eps = ['a', 'b', 'c', 'd'].map((k) => ({ k, t: 'episode' })), V = { missing: {}, downloads: { after: () => null }, nextEpisode: (x) => eps[eps.findIndex((y) => y.k === x.k) + 1] || null }, ctx = vm.createContext({ V });
  vm.runInContext(cut(web('watch.js'), 'V.upNext = ', '\n};\n'), ctx);
  assert.strictEqual(V.upNext(eps[0]).k, 'b'); V.missing.b = 1; assert.strictEqual(V.upNext(eps[0]).k, 'c'); V.missing.c = V.missing.d = 1; assert.strictEqual(V.upNext(eps[0]).k, 'b', 'none of them: as it was'); assert.strictEqual(V.upNext(eps[3]), null); assert.strictEqual(V.upNext({ t: 'live' }), null);
});
