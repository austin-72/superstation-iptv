'use strict';
// 3.4.0: what plays next is got ready before this one ends (web/js/ahead.js): its copy, its way and the conversion's first pieces,
// where there's room for it; a copy that gives nothing is found out meanwhile; and it's let go of when it isn't wanted.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net'), http = require('http'), vm = require('vm');
const { spawn, spawnSync } = require('child_process');
const { Held } = require('../lib/held');
const { listUsage, mineOnly } = require('../lib/usage');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const ffmpeg = spawnSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-version']).status === 0;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const part = (src, head, end) => { const i = src.indexOf(head); assert.ok(i >= 0, head); return src.slice(i, src.indexOf(end, i) + end.length); };

/** ahead.js with a player at `pos` of an episode of 1,800 s; go(s): time goes by. server(body): what a start is answered, or a promise. */
function living(o = {}) {
  let now = 1e9, id = 0;
  const timers = new Map(), asked = [], it = { k: 'e1', t: 'episode', n: 'One' }, nx = { k: 'e2', t: 'episode', n: 'Two', u: 'http://x/2', a: [{ u: 'http://x/2b' }] };
  const add = (f, ms, every) => { timers.set(++id, { f, at: now + ms, every: every ? ms : 0 }); return id; }, drop = (n) => timers.delete(n);
  const p = { it, vod: true, started: true, video: { paused: false }, duration: 1800, position: 0, markers: null, token: 7, alt: 3, reachInfo: { mine: 1 }, _audioPick: null, _keepPicks() {}, _askId: () => 'ask' + (++id), _untilThere() {},
    _plan(x) { this.reachInfo = { of: x.k, alt: this.alt }; return Promise.resolve(o.plan || [{ via: 'session', mode: 'remux' }]); }, _directCopy: (x, f, plan) => Promise.resolve(plan), _usualOrder: (plan) => plan, _notFromStart: (plan) => plan,
    _sessionBody(a, at) { return { k: this.it.k, alt: this.alt, mode: a.mode, seek: at }; }, ...o.p };
  const left = [];
  const kept = { converted: o.conv };
  const V = { ls: { get: (k, d) => (kept[k] === undefined ? d : kept[k]), set: (k, v) => { kept[k] = v; } }, signMedia: () => o.tv !== false, missing: {}, seemsMissing: (x, is) => { V.missing[x.k] = is; }, player: p, watch: { it }, upNext: () => (o.up ? o.up(nx) : nx), entry: (k) => (k === 'e2' ? nx : null), pref: (k) => (o.prefs || {})[k], progressOf: () => o.was || null, relayOn: () => false, mixedOk: () => Promise.resolve(false), playCaps: () => ({}), crumb() {}, fetchAddresses: () => Promise.resolve(),
    api: (u, b = {}) => { const body = b.body || {}; asked.push([u, b.method || '', body]);
      if (u === '/api/play/sources') return Promise.resolve(o.sources || { sources: [{ alt: -1, limit: 2 }, { alt: 0, limit: 1 }], reach: { alt: -1, info: {} } });
      if (u === '/api/play/session' && body.k) return Promise.resolve((o.server || (() => ({ sessionId: 's' + body.alt })))(body));
      if (body.state) return Promise.resolve(o.state ? o.state() : { got: false });
      return Promise.resolve({ alive: true }); } };
  const ctx = vm.createContext({ V, S: { settings: { ffmpeg: true } }, document: { hidden: false, addEventListener() {} }, window: { addEventListener: (n, f) => left.push(f) }, location: { protocol: 'http:', origin: 'http://h' }, navigator: { userAgent: 'x' }, Date: { now: () => now }, Math, Object, Error, Promise, JSON, isFinite, setTimeout: (f, ms) => add(f, ms), clearTimeout: drop, setInterval: (f, ms) => add(f, ms, true), clearInterval: drop });
  vm.runInContext(read('web/js/ahead.js'), ctx);
  return { V, p, nx, asked, left: () => left.forEach((f) => f()), starts: () => asked.filter((x) => x[2].k && x[0] === '/api/play/session').map((x) => x[2]), ended: () => asked.filter((x) => x[1] === 'DELETE').map((x) => x[0]), said: (f) => asked.filter((x) => x[2][f]).map((x) => x[2]),
    go: async (s) => { for (let i = 0; i < s * 2; i++) { now += 500; if (!p.video.paused && V.watch.it) p.position = Math.min(p.duration, p.position + 0.5); for (const [n, t] of [...timers]) if (timers.has(n) && t.at <= now) { if (t.every) t.at += t.every; else timers.delete(n); t.f(); } for (let j = 0; j < 12; j++) await Promise.resolve(); } } };
}
const plain = (x) => JSON.parse(JSON.stringify(x));

test('the next episode is got ready 40 seconds before the Up next card, once, and load() is handed it', async () => {
  const g = living(); g.p.position = 1700; await g.go(20);
  assert.strictEqual(g.asked.length, 0, 'not yet');
  await g.go(40);
  assert.deepStrictEqual(plain(g.starts()).map((b) => [b.k, b.alt, b.seek, b.early]), [['e2', -1, 0, true]]);
  assert.deepStrictEqual([g.p.alt, g.p.reachInfo.mine, g.p.it.k], [3, 1, 'e1'], 'nothing changes for the one that’s playing');
  const x = g.V.aheadTake(g.nx, 0);
  assert.deepStrictEqual([x.alt, x.s.sessionId, x.info.of, plain(x.plan)[0].mode, JSON.parse(x.key)], [-1, 's-1', 'e2', 'remux', { k: 'e2', alt: -1, mode: 'remux', seek: 0 }]);
  assert.strictEqual(g.V.aheadTake(g.nx, 0), null, 'once'); assert.deepStrictEqual(g.ended(), []);
});
test('…40 seconds before the credits, when they’re marked', async () => {
  const g = living({ p: { markers: { credits: { start: 1650, end: 1795 } } } }); g.p.position = 1600; await g.go(8); assert.strictEqual(g.starts().length, 0); await g.go(10); assert.strictEqual(g.starts().length, 1);
});
test('a copy that gives nothing is given up on after 10 seconds, its provider noted, and the next one is got ready', async () => {
  const g = living({ server: (b) => (b.alt === -1 ? new Promise(() => {}) : { sessionId: 's' + b.alt }) }); g.p.position = 1750; await g.go(20);
  assert.deepStrictEqual(g.starts().map((b) => b.alt), [-1, 0]); assert.deepStrictEqual(g.said('cancel').map((b) => b.silent), [true]);
  const x = g.V.aheadTake(g.nx, 0); assert.strictEqual(x.alt, 0); assert.deepStrictEqual(x.r.sources.map((s) => s.alt), [0, -1], 'the one that’s ready goes first');
  assert.deepStrictEqual(g.V.aheadOrder('e2', [{ alt: -1 }, { alt: 0 }, { alt: 1, busy: true }]).map((s) => s.alt), [0, -1, 1], 'and when it’s asked for some other way, the silent one isn’t first');
  assert.deepStrictEqual(g.V.aheadOrder('e9', [{ alt: -1 }, { alt: 0 }]).map((s) => s.alt), [-1, 0]);
});
test('…not one that is only slow', async () => {
  const g = living({ server: () => new Promise(() => {}), state: () => ({ got: true }) }); g.p.position = 1750; await g.go(30); assert.strictEqual(g.starts().length, 1); assert.strictEqual(g.V.aheadTake(g.nx, 0).s, undefined, 'load() goes on waiting for it');
});
test('no room beside what’s playing: asked again in a while, and the copy isn’t held against its provider', async () => {
  let n = 0; const g = living({ server: () => (++n < 3 ? { ok: false, why: 'busy' } : { sessionId: 'x' }) }); g.p.position = 1740; await g.go(40);
  assert.strictEqual(n, 3); assert.deepStrictEqual(g.V.aheadOrder('e2', [{ alt: -1 }, { alt: 0 }]).map((s) => s.alt), [-1, 0]); assert.strictEqual(g.V.aheadTake(g.nx, 0).s.sessionId, 'x');
});
test('nothing is got ready when it plays as it is, autoplay is off, it’s paused, a copy would have to be taken from somebody, or it’s on the device', async () => {
  for (const o of [{ plan: [{ via: 'direct', kind: 'native' }, { via: 'session', mode: 'remux' }] }, { prefs: { autoplayNext: false } }, { p: { video: { paused: true }, position: 1760 } }, { sources: { allBusy: true, sources: [{ alt: -1, busy: true }] } }, { sources: { sources: [{ alt: -1, bump: [{ conn: 'c' }] }] } }, { up: () => ({ k: 'e2', here: true }) }, { up: () => null }]) {
    const g = living(o); if (!o.p) g.p.position = 1750; await g.go(30); assert.strictEqual(g.starts().length, 0, JSON.stringify(o));
  }
});
test('let go of: another title, another place in it, the player closed, or 4 minutes', async () => {
  const at = async () => { const g = living(); g.p.position = 1750; await g.go(10); assert.strictEqual(g.starts().length, 1); return g; };
  let g = await at(); assert.strictEqual(g.V.aheadTake({ k: 'zz' }, 0), null); assert.deepStrictEqual(g.ended(), ['/api/session/s-1']);
  g = await at(); assert.strictEqual(g.V.aheadTake(g.nx, 300), null); assert.strictEqual(g.ended().length, 1);
  g = await at(); g.V.aheadDrop(); assert.strictEqual(g.ended().length, 1);
  g = await at(); g.V.watch.it = null; await g.go(5); assert.strictEqual(g.ended().length, 1);
  g = await at(); g.p.video.paused = true; await g.go(200); assert.strictEqual(g.ended().length, 0); assert.ok(g.asked.filter((x) => /ping$/.test(x[0])).length > 5, 'kept meanwhile'); await g.go(60); assert.strictEqual(g.ended().length, 1);
});
test('from the queue: from where it was left', async () => {
  const g = living({ up: () => ({ k: 'e2', queued: true }), was: { p: 605 } }); g.p.position = 1750; await g.go(10); assert.strictEqual(g.starts()[0].seek, 600); assert.ok(g.V.aheadTake(g.nx, 600));
});

const page = async (o = {}, s = 3) => { const g = living(o), view = { isConnected: true }, looks = []; g.V.watch.it = null; const took = g.V.aheadPage(g.nx, o.from || 0, view, (alt) => looks.push(alt)); await g.go(s); return { ...g, view, looks, took }; };
test('a title page’s Play on a console or a TV: got ready while the page is open, and load() is handed it', async () => {
  const g = await page({ from: 95 }); assert.deepStrictEqual(plain(g.starts()).map((b) => [b.k, b.seek, b.early]), [['e2', 95, 'page']]); assert.strictEqual(g.V.missing.e2, false);
  assert.ok(g.V.aheadPage(g.nx, 95, g.view)); await g.go(2); assert.strictEqual(g.starts().length, 1, 'the page drawn again: once');
  assert.strictEqual(g.V.aheadTake(g.nx, 95).s.sessionId, 's-1'); assert.deepStrictEqual(g.ended(), []);
});
test('…let go of when the page is left, from another place, or after a minute and a quarter', async () => {
  let g = await page(); g.view.isConnected = false; g.left(); await g.go(1); assert.deepStrictEqual(g.ended(), ['/api/session/s-1']);
  g = await page(); assert.strictEqual(g.V.aheadTake(g.nx, 300), null); assert.strictEqual(g.ended().length, 1);
  g = await page({}, 70); assert.strictEqual(g.ended().length, 0); await g.go(12); assert.strictEqual(g.ended().length, 1);
});
test('…Play pressed while its copy is still being looked up: that’s waited for, not begun again; when it comes to nothing, as any start', async () => {
  const late = (v) => { let ok; const p = new Promise((r) => { ok = () => r(v); }); return [p, () => ok()]; };
  const srcs = { sources: [{ alt: -1 }, { alt: 0 }], reach: { alt: -1, info: {} } };
  let [p, go] = late(srcs), g = await page({ sources: p }, 1), x = g.V.aheadTake(g.nx, 0), got; assert.ok(x.soon && !x.p); x.soon.then((y) => { got = y; });
  await g.go(1); assert.strictEqual(got, undefined); go(); await g.go(1); assert.ok(got.p && got.plan && got.alt === -1, 'taken over'); assert.strictEqual(g.starts().length, 1); assert.deepStrictEqual(g.ended(), []); assert.strictEqual(g.V.aheadTake(g.nx, 0), null, 'once');
  await g.go(90); assert.deepStrictEqual(g.ended(), [], 'the player’s now: not let go of by its clock'); g.V.aheadDrop(got); assert.strictEqual(g.ended().length, 1, 'unless the player says so');
  [p, go] = late({ allBusy: true, sources: [{ alt: -1, busy: true }] }); g = await page({ sources: p }, 1); got = 1; g.V.aheadTake(g.nx, 0).soon.then((y) => { got = y; }); go(); await g.go(1); assert.strictEqual(got, null, 'no room: the player asks for itself'); await g.go(20); assert.strictEqual(g.starts().length, 0, 'and it isn’t tried again behind it');
  g = await page({ sources: new Promise(() => {}) }, 1); got = 1; g.V.aheadTake(g.nx, 0).soon.then((y) => { got = y; }); await g.go(5); assert.strictEqual(got, 1); await g.go(2); assert.strictEqual(got, null, 'not for ever');
  g = await page({ sources: new Promise(() => {}) }, 1); assert.strictEqual(g.V.aheadTake(g.nx, 300), null, 'from another place: not that one');
});
test('…only looked inside where it plays as it is; left alone on a phone or a PC; an account in use isn’t a copy gone; missing is said', async () => {
  let g = await page({ plan: [{ via: 'direct', kind: 'native' }] }); assert.deepStrictEqual([g.starts().length, g.looks], [0, [-1]]);
  g = await page({ tv: false }); assert.deepStrictEqual([g.took, g.asked.length], [false, 0]);
  for (const [l, want] of [['dcccd', false], ['dccccdcc', true]]) { g = await page({ tv: false, conv: l }); assert.strictEqual(g.took, want, l); }
  for (const c of [true, true, false, false, false]) g.V.mostlyConverted(c); assert.strictEqual(g.V.ls.get('converted').length, 8); assert.strictEqual(g.V.mostlyConverted(), true); g.V.mostlyConverted(false); g.V.mostlyConverted(false); g.V.mostlyConverted(false); assert.strictEqual(g.V.mostlyConverted(), false, 'it plays them as they are now');
  let n = 0; g = await page({ server: () => (++n < 2 ? Promise.reject(Object.assign(new Error('The provider refused this stream (403): the account on “X” is in use on another device.'), { status: 403 })) : { sessionId: 'z' }) }, 15);
  assert.deepStrictEqual(g.starts().map((b) => b.alt), [-1, -1], 'the same copy, in a while'); assert.deepStrictEqual(g.V.aheadOrder('e2', [{ alt: -1 }, { alt: 0 }]).map((s) => s.alt), [-1, 0]);
  g = await page({ server: () => Promise.reject(Object.assign(new Error('gone'), { status: 403 })), sources: { sources: [{ alt: -1 }], missing: true, reach: null } }); assert.strictEqual(g.V.missing.e2, true);
  g = await page({ server: () => ({ ok: false, why: 'heavy' }) }, 20); assert.strictEqual(g.starts().length, 1, 'it would have to be re-encoded: not for a page');
});
test('on the server: 20 seconds of it, then it stands still until it’s played; nothing that has to be re-encoded', { skip: (!ffmpeg || process.platform === 'win32') && 'no ffmpeg', timeout: 90000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd34-page-')), film = path.join(dir, 'f.ts'), { Media } = require('../lib/media');
  spawnSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=320x180:r=25', '-f', 'lavfi', '-i', 'sine', '-t', '120', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '50', '-c:a', 'aac', film]);
  const size = fs.statSync(film).size, prov = http.createServer(async (q, r) => { // (15 s of film a second)
    const m = /bytes=(\d+)-/.exec(q.headers.range || ''), from = m ? +m[1] : 0; r.writeHead(m ? 206 : 200, { 'Content-Type': 'video/mp2t', 'Accept-Ranges': 'bytes', 'Content-Length': size - from, ...(m ? { 'Content-Range': `bytes ${from}-${size - 1}/${size}` } : {}) });
    const b = fs.readFileSync(film); for (let i = from; i < size && !r.destroyed; i += size / 80 | 0) { r.write(b.subarray(i, i + (size / 80 | 0))); await wait(100); } r.end();
  });
  await new Promise((ok) => prov.listen(0, '127.0.0.1', ok));
  const src = read('server.js'); assert.match(src, /if \(page && guess\.transcode\) guess = null;/); assert.match(src, /if \(page && d\.transcode\) return heavy\(\);/); assert.match(src, /s\.early = false; media\.goOn\(s\);/);
  const cfg = require('../lib/config'), media = new Media({ ffmpeg: cfg.ffmpeg, ffprobe: cfg.ffprobe }, dir, () => ({})); await media.detect();
  const made = (s) => (fs.readFileSync(path.join(s.dir, 'index.m3u8'), 'utf8').match(/#EXTINF:([\d.]+)/g) || []).reduce((n, x) => n + Number(x.slice(8)), 0);
  try {
    const s = await media.startSession({ began: (x) => { x.early = true; media.park(x); }, input: `http://127.0.0.1:${prov.address().port}/f.ts`, headers: {}, live: false, video: 'copy' });
    for (let i = 0; i < 100 && !s.parked; i++) await wait(100); assert.ok(s.parked); await wait(300); const n = made(s); assert.ok(n >= 20 && n < 60, String(n)); await wait(2500); assert.strictEqual(made(s), n, 'nothing more');
    media.goOn(s); for (let i = 0; i < 600 && !s.exited; i++) await wait(100); assert.ok(made(s) > 110, String(made(s))); assert.ok(!s.dead);
    media.stopSession(s.id);
  } finally { media.stopAll(); prov.closeAllConnections(); prov.close(); }
});
test('room for it: beside what’s playing it needs a connection of its own, unless that one has been fetched to its end', () => {
  const src = read('server.js'), ctx = vm.createContext({ Math, Number });
  const room = (o) => { Object.assign(ctx, { settings: () => ({ maxSessions: 8, ...o.set }), onlyBy: mineOnly, srcList: () => (o.local ? '' : 'L'), connLimit: () => o.lim, relayFinished: { joins: () => !!o.joins, extra: () => 0 }, held: { count: () => o.held || 0 },
    viewersOn: (l) => listUsage(o.conns || [{ id: 'me', pid: 'p', playing: { k: 'a' } }], { listOf: () => 'L', pooled: () => !!o.joins }).get(l) || [], media: { sessions: new Map((o.sess || []).map((s, i) => [i, { conn: 'me', dir: 'd' + i, ...s }])), _runs: (l) => l.length } });
  vm.runInContext(part(src, 'function earlyRoom(', '\n}\n'), ctx); return ctx.earlyRoom({ t: o.t || 'episode' }, -1, 'me'); };
  const plainly = (o) => plain(room(o));
  assert.deepStrictEqual(plainly({ lim: 1 }), { why: 'busy' }); assert.deepStrictEqual(plainly({ lim: 2 }), { me: '' });
  assert.deepStrictEqual(plainly({ lim: 1, sess: [{ exited: true }] }), { me: 'me' }, 'converted to its end: its connection is free');
  assert.deepStrictEqual(plainly({ lim: 1, sess: [{ exited: false }] }), { why: 'busy' });
  assert.deepStrictEqual(plainly({ lim: 1, sess: [{ exited: true }], held: 1 }), { why: 'busy' });
  assert.deepStrictEqual(plainly({ lim: 0 }), { why: 'busy' }, 'how many it allows isn’t known'); assert.deepStrictEqual(plainly({ lim: 0, sess: [{ exited: true }] }), { me: 'me' });
  const two = [{ id: 'me', pid: 'p', playing: { k: 'a' } }, { id: 'tv', pid: 'q', playing: { k: 'b' } }];
  assert.deepStrictEqual(plainly({ lim: 2, conns: two }), { why: 'busy' }); assert.deepStrictEqual(plainly({ lim: 2, conns: two, sess: [{ exited: true }] }), { me: 'me' });
  assert.deepStrictEqual(plainly({ lim: 1, joins: true }), { why: 'busy' }, 'the relay is still fetching this one'); assert.deepStrictEqual(plainly({ lim: 1, joins: true, sess: [{ exited: true }] }), { me: 'me' });
  assert.deepStrictEqual(plainly({ lim: 1, local: true }), { me: '' }); assert.deepStrictEqual(plainly({ lim: 5, set: { warmStart: false } }), { why: 'off' }); assert.deepStrictEqual(plainly({ lim: 5, t: 'live' }), { why: 'kind' });
  assert.deepStrictEqual(plainly({ lim: 9, set: { maxSessions: 3 }, sess: [{}, {}] }), { why: 'busy' }, 'never in place of a conversion somebody watches');
});
test('it’s the first to go when somebody needs the connection, and no longer counted once it plays', () => {
  const ended = [], h = new Held({ used: () => 1 }); let early = true;
  h.take({ list: 'L', kind: 'next', stop: () => ended.push('next'), on: () => early }); h.take({ list: 'L', kind: 'subs', stop: () => ended.push('subs') });
  assert.strictEqual(h.count('L'), 2); assert.strictEqual(h.giveWay('L', 2, 1), 1); assert.deepStrictEqual(ended, ['next']);
  h.take({ list: 'L', kind: 'next', stop: () => ended.push('next'), on: () => early }); early = false; assert.strictEqual(h.count('L'), 1);
});

test('on the stream relay’s shared connections it counts for nothing, and stops when something else there is about to be watched', () => {
  const h = new Held({ used: () => 0 }), stopped = []; for (const k of ['a', 'b']) h.take({ list: 'l', kind: 'next', k, n: 0, stop: () => stopped.push(k) }); h.take({ list: 'm', kind: 'next', k: 'c', n: 0, stop: () => stopped.push('c') }); h.take({ list: 'l', kind: 'subs', k: 'd', stop: () => stopped.push('d') });
  assert.strictEqual(h.count('l'), 1); assert.strictEqual(h.clear('l', 'a'), 1); assert.deepStrictEqual(stopped, ['b'], 'not what’s being played now, nor what counts by itself');
  const src = read('server.js'); assert.match(src, /let n = held\.giveWay\(lid, limit, used\);\n  if \(limit > 0 && used \+ 1 > limit\) n \+= held\.clear\(lid, it\.k\);/); assert.match(src, /earlyRoom\(it, alt, ctx\.conn, page\)/);
});
test('on the server: made without a viewer, kept, used, and noted as slow when it gave nothing', { skip: !ffmpeg && 'no ffmpeg', timeout: 90000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd34-ahead-')), film = path.join(dir, 'f.mp4'), held = [];
  spawnSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=320x180:r=25', '-f', 'lavfi', '-i', 'sine', '-t', '12', '-c:v', 'libx264', '-g', '25', '-c:a', 'aac', '-movflags', '+faststart', film]);
  const prov = http.createServer((q, r) => {
    if (q.url === '/list.m3u') { r.writeHead(200, { 'Content-Type': 'audio/x-mpegurl' }); return r.end(['Sleepy Hollow Road (2011)', 'Brisk Walk (2012)'].map((n, i) => `#EXTINF:-1 group-title="Films",${n}\nhttp://127.0.0.1:${prov.address().port}/movie/u/p/${71 - i}.mp4`).reduce((a, b) => a + '\n' + b, '#EXTM3U')); }
    if (/71/.test(q.url)) { held.push(r); return; }
    const n = fs.statSync(film).size, g = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), from = g ? +g[1] : 0, to = g && g[2] ? +g[2] : n - 1;
    r.writeHead(g ? 206 : 200, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': to - from + 1, ...(g ? { 'Content-Range': `bytes ${from}-${to}/${n}` } : {}) }); fs.createReadStream(film, { start: from, end: to }).pipe(r);
  });
  await new Promise((ok) => prov.listen(0, '127.0.0.1', ok));
  const port = await require('./free-port')();
  const data = path.join(dir, 'data'), app = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: data, NO_RESPAWN: '1', NO_FRONT: '1', SITE_PASSWORD: 'pw-test' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', cookie = ''; app.stdout.on('data', (d) => { out += d; }); app.stderr.on('data', (d) => { out += d; });
  const api = async (method, u, body) => { const r = await fetch(`http://127.0.0.1:${port}${u}`, { method, headers: { 'X-App': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body && JSON.stringify(body) }); const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0]; return r.json().catch(() => null); };
  try {
    for (let i = 0; i < 400 && !/Ready/.test(out) && app.exitCode === null; i++) await wait(100);
    await api('POST', '/api/login', { password: 'pw-test' }); await api('POST', '/api/profiles', { name: 'Ann', pin: '1234' });
    await api('POST', '/api/admin/lists', { type: 'url', name: 'Test', url: `http://127.0.0.1:${prov.address().port}/list.m3u` });
    let l = []; for (let i = 0; i < 60 && l.length < 2; i++) { l = ((await api('GET', '/api/catalog')) || {}).items || []; if (l.length < 2) await wait(200); }
    const silent = l.find((i) => /Sleepy/.test(i.n)), fine = l.find((i) => /Brisk/.test(i.n)); assert.ok(silent && fine, out);
    const s = await api('POST', '/api/play/session', { k: fine.k, start: 'a', early: true, mode: 'transcode', codecs: ['h264'], sign: true });
    assert.ok(s.sessionId && s.signed, JSON.stringify(s));
    assert.deepStrictEqual(await api('POST', `/api/session/${s.sessionId}/ping`), { alive: true }); assert.deepStrictEqual(await api('POST', `/api/session/${s.sessionId}/ping?use=1`), { alive: true });
    await api('DELETE', `/api/session/${s.sessionId}`); assert.deepStrictEqual(await api('POST', `/api/session/${s.sessionId}/ping?use=1`), { alive: false });
    const second = api('POST', '/api/play/session', { k: silent.k, start: 'b', early: true, mode: 'transcode', codecs: ['h264'] }).catch(() => {});
    await wait(1500);
    assert.deepStrictEqual(await api('POST', '/api/play/session', { k: fine.k, start: 'c', early: true, mode: 'transcode', codecs: ['h264'] }), { ok: false, why: 'busy' }, 'the other one counts while it’s being made (how many this list allows isn’t known)');
    await wait(5200);
    assert.deepStrictEqual(await api('POST', '/api/play/session', { cancel: 'b', silent: true }), { ok: true }); await second;
    assert.ok((await api('POST', '/api/play/session', { k: fine.k, start: 'd', early: true, mode: 'transcode', codecs: ['h264'] })).sessionId, 'its place is free again');
  } finally { app.kill('SIGKILL'); for (const r of held) r.destroy(); prov.closeAllConnections(); prov.close(); }
});
