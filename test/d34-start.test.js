'use strict';
// 3.4.0: a copy whose provider sends nothing is left for one that answers also when the server converts it (a console's only
// way), the copy gone on to has the same limit, and a provider that has been slow to begin all week goes after the others.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net'), http = require('http'), vm = require('vm');
const { spawn, spawnSync } = require('child_process');
const { Stats } = require('../lib/stats');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `d34-${n}-`));
/** The text of one function of the player, or of the server. */
const part = (src, head, end) => { const i = src.indexOf(head); assert.ok(i >= 0, head); return src.slice(i, src.indexOf(end, i) + end.length); };

/** The player's part that watches a start; go(s): time goes by. state: what the server says of the conversion. */
function starting(o) {
  const src = read('web/js/player.js'), said = [], failed = [], timers = new Map();
  let now = 1e9, id = 0;
  const ctx = vm.createContext({ PP: {}, Math, Object, Error, Date: { now: () => now }, setTimeout: (f, ms) => { timers.set(++id, { f, at: now + ms }); return id; }, clearTimeout: (n) => timers.delete(n),
    V: { crumb: (k, m) => said.push(m), en: (x) => x, api: (u, b) => { assert.deepStrictEqual([u, b.body.state], ['/api/play/session', 'ask1']); return Promise.resolve(o.state ? o.state((now - 1e9) / 1000) : {}); } } });
  for (const f of ['PP._stallWatch = ', 'PP._leaveFor = ', 'PP._nextGood = ', 'PP._fasterCopy = ', 'PP._trickles = ', 'PP._leaving = ']) vm.runInContext(part(src, f, '\n};\n'), ctx);
  const p = Object.assign(Object.create(ctx.PP), { token: 5, started: false, alt: -1, attemptVia: 'session', _asking: 'ask1', _altsLeft: [0, 1, 2], video: { readyState: 0, networkState: 2, buffered: { length: 0 } }, _failed: (e) => failed.push([(now - 1e9) / 1000, e.message]) }, o.p);
  const r = { at: now, cur: p.alt, order: o.order || [{ alt: 1, ok: true, ms: 900 }, { alt: 0, ok: true, ms: 1100 }, { alt: -1, busy: true }, { alt: 2, untested: true }] };
  p._stallWatch(5, r, now, o.any !== false);
  return { p, said, failed, go: async (s) => { for (let i = 0; i < s * 4; i++) { now += 250; for (const [n, t] of [...timers]) if (timers.has(n) && t.at <= now) { timers.delete(n); t.f(); } await new Promise((ok) => setImmediate(ok)); } } };
}

test('the server converts it and nothing has come from its provider: on to a copy that answers after 7 seconds, not 30', async () => {
  const g = starting({ state: (s) => ({ got: false, ms: s * 1000 - 300 }) }); await g.go(12);
  assert.deepStrictEqual(g.failed, [[7, 'This copy was slow to start.']]);
  assert.deepStrictEqual([...g.p._altsLeft], [0, 1, 2, -1], 'the next that answered first; the one left comes last, once more');
  assert.match(g.said[0], /^copy 1: nothing has come from its provider: copy 2 answered/);
});
test('…not when something has come, when the server has answered, or when no other copy is known to work', async () => {
  for (const o of [{ state: () => ({ got: true, ms: 9000 }) }, { state: () => ({}) }, { p: { _asking: null } }, { state: () => ({ got: false, ms: 9000 }), order: [{ alt: 0, untested: true }, { alt: -1, busy: true }] }, { state: () => ({ got: false, ms: 9000 }), any: false, order: [{ alt: -1, busy: true }, { alt: 0, ok: true, ms: 900 }] }]) { const g = starting(o); await g.go(25); assert.strictEqual(g.failed.length, 0, JSON.stringify(o)); }
});
test('asked a moment ago only (another way was tried first): it gets its time', async () => {
  const g = starting({ state: (s) => ({ got: false, ms: (s - 4) * 1000 }) }); await g.go(15);
  assert.strictEqual(g.failed.length, 1); assert.ok(g.failed[0][0] >= 10 && g.failed[0][0] <= 11, String(g.failed[0][0]));
});
test('straight from the provider: after 9 seconds, as before', async () => {
  const g = starting({ p: { attemptVia: 'direct' }, order: [{ alt: 1, ok: true, ms: 700 }, { alt: -1, ok: true, ms: 800 }] }); await g.go(12);
  assert.strictEqual(g.failed.length, 1); assert.ok(g.failed[0][0] >= 9 && g.failed[0][0] < 9.6);
});
test('a copy left once isn’t left again, and the list of copies gets no longer', async () => {
  const g = starting({ state: (s) => ({ got: false, ms: s * 1000 }), p: { _again: { '-1': 1 } } }); await g.go(8);
  assert.deepStrictEqual([...g.p._altsLeft], [0, 1, 2]);
});
test('the copy gone on to after another was given up on is watched too', () => {
  const src = read('web/js/player.js');
  assert.match(src, /else if \(!this\._everStarted && !opts\.only && opts\.alt !== undefined && !\(this\._again \|\| \{\}\)\[opts\.alt\] && this\._altsLeft && this\._altsLeft\.length && this\._raced/);
  assert.match(src, /if \(!opts\.quiet\) this\._again = null;/);
});

test('each provider’s own time to begin: what an earlier copy took isn’t its doing, what was given up on counts', () => {
  const s = new Stats(tmp('stats')), play = (provider, startMs, ownMs) => s.play({ route: 'convert', provider, host: 'x', profile: 'p', type: 'episode', startMs, ownMs });
  play('a.test', 33000, 3000); play('a.test', 4000, 4000); play('a.test', 5000);
  s.left('b.test', 30000); s.left('b.test', 7000); s.left('b.test', 100); play('b.test', 14000, 14000);
  assert.deepStrictEqual(s.starts('a.test'), { n: 3, ms: 4000 }); assert.deepStrictEqual(s.starts('b.test'), { n: 3, ms: 17000 }); assert.strictEqual(s.starts('c.test'), null);
  const h = s.summary(7).hosts.find((x) => x.key === 'a.test'); assert.deepStrictEqual([h.starts, h.startMs, h.slow], [3, 12000, 0]);
  assert.strictEqual(s.summary(7).start.ms, 33000 + 4000 + 5000 + 14000, 'the viewer’s whole wait is still counted as that');
});

test('a provider slow to begin all week goes after one nearly twice as quick; not on little, nor when all are alike', () => {
  const src = part(read('server.js'), 'function startsSlowly(', '\n}\n');
  const slow = (rec, t = 'episode') => { const ctx = vm.createContext({ Math, Map, URL, copyUrl: (it, alt) => `http://p${alt}.test/x`, stats: { starts: (h) => rec[h] || null } }); vm.runInContext(src + ';this.f = startsSlowly;', ctx); const rows = [-1, 0, 1].map((alt) => ({ alt })), f = ctx.f(rows, { t }); return rows.map(f); };
  assert.deepStrictEqual(slow({ 'p-1.test': { n: 20, ms: 15000 }, 'p0.test': { n: 9, ms: 4000 } }), [true, false, false]);
  assert.deepStrictEqual(slow({ 'p-1.test': { n: 5, ms: 30000 }, 'p0.test': { n: 9, ms: 4000 } }), [false, false, false], 'five starts');
  assert.deepStrictEqual(slow({ 'p-1.test': { n: 20, ms: 12000 }, 'p0.test': { n: 9, ms: 11000 } }), [false, false, false]);
  assert.deepStrictEqual(slow({ 'p-1.test': { n: 20, ms: 15000 } }), [false, false, false], 'the others unknown');
  assert.deepStrictEqual(slow({ 'p-1.test': { n: 20, ms: 15000 }, 'p0.test': { n: 9, ms: 4000 } }, 'live'), [false, false, false]);
});

test('a real server says whether anything has come from the provider of what it’s converting', { timeout: 60000, skip: spawnSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-version']).status !== 0 && 'no ffmpeg' }, async () => {
  const held = [], film = path.join(tmp('film'), 'f.mp4');
  spawnSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=320x180:r=25', '-f', 'lavfi', '-i', 'sine', '-t', '12', '-c:v', 'libx264', '-g', '25', '-c:a', 'aac', '-movflags', '+faststart', film]);
  const prov = http.createServer((q, r) => { // (71: takes the request and never says a word. 70: a film.)
    if (q.url === '/list.m3u') { r.writeHead(200, { 'Content-Type': 'audio/x-mpegurl' }); return r.end(['Sleepy Hollow Road (2011)', 'Brisk Walk (2012)'].map((n, i) => `#EXTINF:-1 group-title="Films",${n}\nhttp://127.0.0.1:${prov.address().port}/movie/u/p/${71 - i}.mp4`).reduce((a, b) => a + '\n' + b, '#EXTM3U')); }
    if (/71/.test(q.url)) { held.push(r); return; }
    const n = fs.statSync(film).size, g = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), from = g ? +g[1] : 0, to = g && g[2] ? +g[2] : n - 1;
    r.writeHead(g ? 206 : 200, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': to - from + 1, ...(g ? { 'Content-Range': `bytes ${from}-${to}/${n}` } : {}) }); fs.createReadStream(film, { start: from, end: to }).pipe(r);
  });
  await new Promise((ok) => prov.listen(0, '127.0.0.1', ok));
  const port = await require('./free-port')();
  const app = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: tmp('data'), NO_RESPAWN: '1', NO_FRONT: '1', SITE_PASSWORD: 'pw-test' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', cookie = ''; app.stdout.on('data', (d) => { out += d; }); app.stderr.on('data', (d) => { out += d; });
  const api = async (method, u, body) => { const r = await fetch(`http://127.0.0.1:${port}${u}`, { method, headers: { 'X-App': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body && JSON.stringify(body) }); const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0]; return r.json().catch(() => null); };
  try {
    for (let i = 0; i < 400 && !/Ready/.test(out) && app.exitCode === null; i++) await wait(100);
    await api('POST', '/api/login', { password: 'pw-test' }); await api('POST', '/api/profiles', { name: 'Ann', pin: '1234' });
    await api('POST', '/api/admin/lists', { type: 'url', name: 'Test', url: `http://127.0.0.1:${prov.address().port}/list.m3u` });
    let l = []; for (let i = 0; i < 60 && l.length < 2; i++) { l = ((await api('GET', '/api/catalog')) || {}).items || []; if (l.length < 2) await wait(200); }
    const silent = l.find((i) => /Sleepy/.test(i.n)), fine = l.find((i) => /Brisk/.test(i.n)); assert.ok(silent && fine, out);
    api('POST', '/api/play/session', { k: silent.k, start: 'one', sign: true, codecs: ['h264'] }).catch(() => {});
    await wait(2500);
    let st = await api('POST', '/api/play/session', { state: 'one' });
    assert.strictEqual(st.got, false, JSON.stringify(st)); assert.ok(st.ms > 1000 && st.ms < 5000);
    assert.deepStrictEqual(await api('POST', '/api/play/session', { state: 'nothing like it' }), {});
    await api('POST', '/api/play/session', { cancel: 'one' }); await wait(300);
    assert.deepStrictEqual(await api('POST', '/api/play/session', { state: 'one' }), {}, 'over');
    const got = []; const s = api('POST', '/api/play/session', { k: fine.k, start: 'two', mode: 'transcode', codecs: ['h264'] });
    for (let i = 0; i < 200; i++) { const x = await api('POST', '/api/play/session', { state: 'two' }); if (x.got !== undefined) got.push(x.got); else if (got.length) break; await wait(15); }
    assert.ok((await s).sessionId); assert.strictEqual(got[got.length - 1], true, 'it came');
  } finally { app.kill('SIGKILL'); for (const r of held) r.destroy(); prov.closeAllConnections(); prov.close(); }
});
