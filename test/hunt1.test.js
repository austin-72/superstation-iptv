'use strict';
// 3.0.9: live TV in the web client — how a channel starts, is changed, stops and comes back.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = (f) => fs.readFileSync(path.join(__dirname, '../web/js/' + f), 'utf8');
const player = src('player.js'), watch = src('watch.js');
const slice = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return s.slice(i, j); };
const tick = () => new Promise((r) => setImmediate(r));

test('a raw channel plays straight from the provider though mpegts.js isn’t loaded yet; not where it can’t play at all', async () => {
  const plan = async (win, can) => {
    const loaded = [];
    const V = { nativePlays: () => false, loadScript: async (u) => { loaded.push(u); ctx.mpegts = win.mpegts = { getFeatureList: () => ({ mseLivePlayback: can }) }; } };
    const ctx = vm.createContext({ PP: {}, V, window: win, Promise });
    vm.runInContext(slice(player, 'PP._plan = function', 'PP._planNow = function'), ctx);
    const p = { reachInfo: { kind: 'ts' }, _planNow: () => [{ via: 'direct', kind: 'ts' }, { via: 'relay', kind: '?' }, { via: 'session', mode: 'remux' }], _plan: ctx.PP._plan };
    return { ways: (await p._plan({ t: 'live' })).map((x) => x.via).join(), loaded: loaded.length };
  };
  assert.deepStrictEqual(await plan({ MediaSource: function () {} }, true), { ways: 'direct,relay,session', loaded: 1 });
  assert.deepStrictEqual(await plan({ MediaSource: function () {} }, false), { ways: 'session', loaded: 1 });
  assert.deepStrictEqual(await plan({}, true), { ways: 'session', loaded: 0 }, 'a PlayStation');
});

function zapper(n, over) {
  let now = 1e6; const timers = [];
  const list = Array.from({ length: n }, (x, i) => ({ k: 'c' + i, t: 'live', n: 'Ch ' + i, no: i + 1 }));
  const played = [];
  const V = { watch: { it: list[0], list }, _playSeq: 1, entry: (k) => list.find((c) => c.k === k), player: { osd() {} },
    play(it, o) { V._playSeq++; played.push(it.k + (o && o.mini ? ' small' : '')); if (!V.slow) V.watch.it = it; }, ...over };
  const ctx = vm.createContext({ V, S: { live: list }, Date: { now: () => now }, setTimeout: (f, ms) => { const t = { f, at: now + ms }; timers.push(t); return t; }, clearTimeout: (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); } });
  vm.runInContext(slice(watch, 'V.zapList = function', 'V.zapTo = function'), ctx);
  const go = (ms) => { now += ms; for (const t of timers.slice()) if (t.at <= now) { timers.splice(timers.indexOf(t), 1); t.f(); } };
  return { V, list, played, go };
}
test('holding channel down plays the first channel and the one it stops on, not every one it passes', () => {
  const z = zapper(100);
  z.V.zap(1);
  assert.deepStrictEqual(z.played, ['c1'], 'a single press: at once');
  for (let i = 0; i < 30; i++) { z.go(33); z.V.zap(1); }
  assert.deepStrictEqual(z.played, ['c1']);
  z.go(300);
  assert.deepStrictEqual(z.played, ['c1', 'c31']);
  z.go(1000); z.V.zap(-1);
  assert.deepStrictEqual(z.played, ['c1', 'c31', 'c30']);
  z.go(100); z.V.zap(-1); z.V.play({ k: 'film' }); z.go(1000);
  assert.deepStrictEqual(z.played.slice(3), ['film'], 'something else played meanwhile: that stays');
  z.V.watch.it = z.list[3]; z.V.zap(1); z.go(100); z.V.zap(1); z.V.watch.mini = true; z.go(300);
  assert.deepStrictEqual(z.played.slice(4), ['c4', 'c5 small'], 'Back pressed meanwhile: the player stays small');
});
test('two presses of channel down move two channels while a TV is still fetching the first one’s address', () => {
  const z = zapper(10, { slow: true });
  z.V.zap(1); z.go(1000); z.V.zap(1);
  assert.deepStrictEqual(z.played, ['c1', 'c2']);
});
test('channel down from the archive goes on from that channel, also when the catalogue has a newer copy of it', () => {
  const z = zapper(10);
  z.V.watch.it = { t: 'catchup', catchupOf: 'c5' };
  z.V.entry = (k) => ({ k, t: 'live', n: 'updated' });
  z.V.zap(1);
  assert.deepStrictEqual(z.played, ['c6']);
});

test('channel numbers: five digits reach their channel, and OK goes there at once instead of pausing', () => {
  const s = slice(watch, "  var numBuf = '', numT = null;", "    } else if (inMenu && (k === 'Enter'");
  let key; const zapped = [], paused = [];
  const el = { hidden: false, classList: { contains: () => true }, contains: () => true };
  const p = { host: {}, el, togglePlay: () => paused.push(1) };
  const V = { $: (x) => (x === '.vp-zap' ? { hidden: true } : el), watch: { it: { t: 'live' }, mini: false }, zapTo: (n) => zapped.push(n), chanNo: () => null };
  const ctx = vm.createContext({ V, p, setTimeout: () => 1, clearTimeout() {}, document: { addEventListener: (t, f) => { key = f; } } });
  vm.runInContext(s + '\n} });', ctx);
  const press = (k) => key({ key: k, target: { closest: () => null }, preventDefault() {} });
  for (const k of '12345') press(k);
  press('Enter');
  assert.deepStrictEqual(zapped, [12345]);
  assert.strictEqual(paused.length, 0);
});

test('copies that failed long ago are tried again before a channel that played for a while ends in an error', () => {
  const ctx = vm.createContext({ V: { t: (x) => x, en: (x) => x }, S: { settings: {} }, shortWhy: () => '', setTimeout: (f) => f(), Promise });
  vm.runInContext('var PP = {};' + slice(player, 'PP._failed = function', 'PP._afterStart = function') + ';this.PP = PP', ctx);
  const run = (long) => {
    const out = [];
    const p = { alt: 0, _altsLeft: [], _triedAlts: [-1], _playedLong: long, _everStarted: true, vod: false, token: 1, it: { a: [{}] }, _nobody: () => false, _healthFail() {}, _step() {}, _teardownMedia() {}, _failed: ctx.PP._failed, load: (it, o) => out.push('load ' + o.alt), _error: () => out.push('error') };
    p._failed(new Error('x'));
    p.alt = -1; p._failed(new Error('y'));
    return out;
  };
  assert.deepStrictEqual(run(true), ['load -1', 'error']);
  assert.deepStrictEqual(run(false), ['error', 'error']);
});

test('a raw channel that has sent nothing for 7 seconds is asked for again then; a slow one gets its 15', () => {
  const body = slice(player, '    // Stall watchdog: stuck buffering', '    // A live channel that froze without saying so');
  const stuck = (growing, mts) => {
    let now = 1e6, end = 10; const got = [];
    const self = { mts, vod: false, _stallAt: now, video: { paused: false, buffered: { length: 1, end: () => end } }, _fatal: () => got.push(now) };
    const f = vm.runInNewContext('(function () {' + body + '})', { self, V: { en: (x) => x }, Date: { now: () => now } });
    for (let s = 0; s < 30 && !got.length; s++) { f(); now += 1000; if (growing) end += 0.1; }
    return (got[0] - 1e6) / 1000;
  };
  assert.ok(stuck(false, {}) <= 9);
  assert.strictEqual(stuck(true, {}), 16);
  assert.strictEqual(stuck(false, null), 16, 'HLS comes in pieces');
});

/** The multiview page with one raw channel on it, its video and mpegts.js pretended. */
async function tile(over = {}) {
  const asked = [];
  let now = 1e6, route; const timers = [], every = [], made = [];
  const node = () => ({ hidden: true, innerHTML: '', dataset: {}, classList: { toggle() {}, add() {}, remove() {} }, setAttribute() {}, appendChild() {}, addEventListener() {}, remove() {} });
  const video = Object.assign(node(), { paused: false, currentTime: 0, muted: true, h: {}, addEventListener(t, f) { (this.h[t] = this.h[t] || []).push(f); }, removeEventListener(t, f) { this.h[t] = (this.h[t] || []).filter((x) => x !== f); }, fire(t) { (this.h[t] || []).slice().forEach((f) => f()); }, removeAttribute() {}, load() {}, play: () => Promise.resolve() });
  const mpegts = { Events: { ERROR: 'error', MEDIA_INFO: 'info', LOADING_COMPLETE: 'done' }, getFeatureList: () => ({ mseLivePlayback: true }), createPlayer() { const p = { ev: {}, on(t, f) { p.ev[t] = f; }, attachMediaElement() {}, load() {}, destroy() {} }; made.push(p); return p; } };
  const it = { k: 'a', t: 'live', n: 'A', u: 'http://p/1.ts' };
  const Player = function () {}; Player.prototype._askId = () => 'ask'; Player.prototype._stopAsk = () => {}; Player.prototype._directRoutes = () => [{ via: 'direct', kind: 'ts', url: it.u }];
  const V = { ls: { get: (k, d) => (k === 'multiview' ? { keys: over.noPlay ? ['a'] : ['a', 'b'] } : d), set() {} }, entry: (k) => (k === 'a' ? it : { ...it, k, n: k }), pref() {}, t: (x) => x, tm: (x) => x, codecs: () => [], convCaps: () => ({}), signMedia: () => false, noDirect: () => false, techErr: (m, d) => Object.assign(new Error(m), { detail: d }), esc: (x) => x, icon: () => '', Player, epg: { nowNext: () => ({}) }, on() {}, route: (n, f) => { route = f; }, $: (sel) => (sel === 'video' ? video : node()),
    api: async (u, o) => { asked.push(((o && o.method) || 'POST') + ' ' + u.replace('/api/play/', '')); if (/play.session/.test(u)) return { sessionId: 's1', url: '/x' }; return /sources/.test(u) ? { sources: [{ alt: -1 }] } : { kind: 'ts' }; } };
  const ctx = vm.createContext({ V, S: { conn: 'c', settings: { ffmpeg: !!over.noPlay }, live: [] }, window: { innerWidth: 500, mpegts, MediaSource: { isTypeSupported: () => true } }, mpegts, document: { body: node(), hidden: false, createElement: node }, location: { protocol: 'http:', origin: 'http://x', href: 'http://x/' }, navigator: { userAgent: '' }, URL, Promise, history: {},
    Date: { now: () => now }, setTimeout: (f, ms) => { const t = { f, ms }; timers.push(t); return t; }, clearTimeout: (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); }, setInterval: (f, ms) => every.push({ f, ms }), clearInterval() {} });
  vm.runInContext(src('multiview.js'), ctx);
  route(node(), { q: { get: () => null } });
  for (let i = 0; i < 30; i++) await tick();
  if (!over.noPlay) video.fire('playing');
  for (let i = 0; i < 30; i++) await tick();
  const n0 = made.length;
  const go = (s) => { for (let i = 0; i < s; i++) { now += 1000; for (const e of every) if (e.ms <= 2000 && (now / 1000) % (e.ms / 1000) === 0) e.f(); } };
  return { asked, clean: () => V.pageCleanup(), video, made, last: made[made.length - 1], timers, go, n0, retries: () => timers.filter((t) => t.ms % 2500 === 0 && t.ms < 12000) };
}
test('multiview: a channel whose provider ends the stream is started again', async () => {
  const t = await tile();
  assert.ok(t.n0 >= 1);
  assert.strictEqual(t.retries().length, 0);
  t.last.ev.done();
  assert.strictEqual(t.retries().length, 1);
  t.last.ev.error();
  assert.strictEqual(t.retries()[0].ms, 2500, 'said twice, counted once');
});
test('multiview: a channel that stops sending without hanging up is started again after 15 seconds', async () => {
  const t = await tile();
  for (let i = 0; i < 30; i++) { t.video.currentTime++; t.go(1); }
  assert.strictEqual(t.retries().length, 0, 'playing');
  t.go(20);
  assert.ok(t.retries().length >= 1);
});

test('the archive joined part-way: the player knows it starts on the minute, and a conversion isn’t moved on twice', () => {
  const V = { on() {}, entry: () => null };
  vm.runInNewContext(src('catchup.js'), { V, URL, Intl, Date });
  const s = Date.UTC(2026, 0, 5, 20, 0, 0), e = { k: 'c', t: 'live', n: 'C', u: 'http://p/live/u/p/7.ts', cu: { type: 'xc', days: 3 } };
  const ce = V.catchup.entryFor(e, { s, e: s + 3600e3, t: 'P' }, 110);
  assert.match(ce.u, /\/59\/2026-01-05:20-01\/7\.ts$/);
  assert.strictEqual(ce.startOffset, 60);
  assert.strictEqual(ce.from, 110);
  const fl = V.catchup.entryFor({ ...e, cu: { type: 'shift' } }, { s, e: s + 3600e3, t: 'P' }, 110);
  assert.strictEqual(fl.startOffset, 110, 'addresses to the second: as asked');
  const PP = {};
  vm.runInNewContext(slice(player, 'PP._inFile = function', '/**\n * A head start:'), { PP, V: { codecs: () => [], convCaps: () => ({}), dataSaver: () => false, signMedia: () => false } });
  const p = { ...PP, it: ce, vod: true, _quality: () => 0, _wantAudio: () => ({}) };
  assert.strictEqual(p._sessionBody({ mode: 'remux' }, 110).seek, 50);
  assert.strictEqual({ ...p, it: { k: 'm', t: 'movie' } }._sessionBody({ mode: 'remux' }, 110).seek, 110);
});

test('a channel that keeps dropping: the other ways of playing it first, then the one that dropped', () => {
  const line = player.split('\n').find((x) => x.startsWith('      if (opts.last) {'));
  const f = vm.runInNewContext('(function (p, opts) {' + line + '; return p; })');
  const p = [{ via: 'direct', kind: 'ts', url: 'a' }, { via: 'direct', kind: 'hls', url: 'b' }, { via: 'session', mode: 'remux' }];
  assert.strictEqual(f(p, { last: ['direct,ts,false'] }).map((x) => x.kind || x.mode).join(), 'hls,remux,ts');
  assert.strictEqual(f(p, {}), p);
  // Each that starts and drops as well makes way for the next, and then it's over.
  const ctx = vm.createContext({ PP: {}, V: { t: (x) => x, _rtEver: false }, S: { settings: {} }, setTimeout: (g) => g(), Date, Object });
  vm.runInContext(slice(player, 'PP._fatal = function', '  /**\n   * Smart failover: which of the copies'), ctx);
  const got = [], w = { it: { t: 'live' }, token: 1, reconnects: 4, _reconnSince: Date.now(), started: true, _msg() {}, _failed: () => got.push('error'), load: (it, o) => got.push([...o.last].join(' ')), _fatal: ctx.PP._fatal };
  for (const x of [p[0], p[1], p[2], p[0]]) { w.token++; w.attempt = x; w._fatal(new Error('x')); }
  assert.deepStrictEqual(got, ['direct,ts,false', 'direct,ts,false direct,hls,false', 'direct,ts,false direct,hls,false session,remux,false', 'error']);
});

test('30 seconds ahead in an archive that goes by the minute never goes back', () => {
  const line = slice(watch, '  p.onCatchupSeek = function', '  p.onBackToLive');
  const to = []; const p = { position: 15 };
  vm.runInNewContext(line, { p, Math, V: { entry: () => ({}), playCatchup: (c, prog, t) => to.push(t) } });
  const ce = { cu: { type: 'xc' }, prog: { s: Date.UTC(2026, 0, 5, 20) } };
  p.onCatchupSeek(ce, 45); p.onCatchupSeek(ce, 110); p.position = 200; p.onCatchupSeek(ce, 45);
  p.position = 15; p.onCatchupSeek({ ...ce, cu: { type: 'shift' } }, 45);
  assert.deepStrictEqual(to, [60, 110, 45, 45]);
});

test('start over: at the end of the archive so far it carries on, and one that breaks off is picked up where it was', () => {
  const body = slice(player, "  v.addEventListener('ended', function () {", "  v.addEventListener('error'");
  const s = Date.UTC(2026, 0, 5, 20);
  const end = (position, cutAt) => {
    const got = []; let f;
    const self = { started: true, vod: true, duration: 3600, position, it: { t: 'catchup', prog: { s, e: s + 3600e3 }, cutAt }, _heard() {}, _saveProgress() {}, _wakeLock() {}, _notWatching() {}, _over: () => got.push('carry on'), _fatal: () => got.push('broken off') };
    vm.runInNewContext(body, { v: { addEventListener: (t, g) => { f = g; } }, self, V: { en: (x) => x }, isFinite, Math });
    f(); return got[0];
  };
  assert.strictEqual(end(1790, s + 1800e3), 'carry on');
  assert.strictEqual(end(600, s + 1800e3), 'broken off');
  assert.strictEqual(end(1800, undefined), 'broken off');
  const ctx = vm.createContext({ PP: {}, V: { t: (x) => x, _rtEver: false }, S: { settings: {} }, setTimeout: (g) => g(), Date, Object });
  vm.runInContext(slice(player, 'PP._fatal = function', '  /**\n   * Smart failover: which of the copies'), ctx);
  const got = [];
  const w = { it: { t: 'catchup', startOffset: 60 }, vod: true, token: 1, reconnects: 0, started: true, position: 2400, attempt: { via: 'direct', kind: 'ts' }, _msg() {}, load: () => got.push('the same address'), onCatchupSeek: (it, t) => got.push(t), _fatal: ctx.PP._fatal };
  w._fatal(new Error('x'));
  assert.deepStrictEqual(got, [2400]);
});

test('live channels have the converted sizes in the player’s menu too, showing what’s playing, and Original goes back', () => {
  const body = slice(player, '  else if (S.settings.ffmpeg && this.it && (', '  if (this.vod) {\n    main.push({ label: V.t(\'Speed\')');
  const set = [], size = vm.createContext({ PP: {}, V: { setPref: (k, v) => set.push(v), t: (x) => x } });
  vm.runInContext(slice(player, 'PP._pickSize = function', '// (Both tables'), size);
  const menu = (vod, attempt, q, t = 'live') => {
    const pages = {}, main = [], loads = []; set.length = 0;
    const p = { it: { t }, vod, attempt, alt: 0, _pickSize: size.PP._pickSize, _quality: () => q, _seekFrom: () => 77, load: (it, o) => loads.push(o) };
    vm.runInNewContext('(function (self, main, pages) { if (false); ' + body + '})', { S: { settings: { ffmpeg: true } }, V: { t: (x, o) => x.replace(/\{h\}/, o && o.h), setPref: (k, v) => set.push(v) } }).call(p, p, main, pages);
    return { main, pages, set, loads };
  };
  const m = menu(false, { via: 'session', mode: 'transcode' }, 360);
  assert.strictEqual(m.main[0].value, '360p');
  m.pages.squality[0].fn();
  assert.deepStrictEqual(m.set, ['auto']);
  assert.strictEqual(m.loads[0].force, undefined); assert.strictEqual(m.loads[0].startAt, undefined);
  assert.strictEqual(menu(false, { via: 'direct', kind: 'hls' }, 360).main[0].value, 'Original', 'not converted for a size picked earlier');
  assert.strictEqual(menu(true, { via: 'direct' }, 360, 'movie').main[0].value, '360p');
  assert.strictEqual(menu(false, {}, 0, 'radio').main.length, 0);
});

test('how the last title could be reached isn’t kept for the next one', () => {
  const s = slice(player, '  if (!this.it || this.it.k !== it.k || this.it.t', '\n');
  const f = vm.runInNewContext('(function (it, opts) {' + s + '})');
  const kept = (it, opts) => { const p = { it: { k: 'a', t: 'live' }, alt: -1, reachInfo: { kind: 'ts' } }; f.call(p, it, opts); return !!p.reachInfo; };
  assert.strictEqual(kept({ k: 'b', t: 'movie' }, {}), false);
  assert.strictEqual(kept({ k: 'a', t: 'live' }, { alt: 0 }), false, 'another copy');
  assert.strictEqual(kept({ k: 'a', t: 'live' }, { quiet: true, alt: -1 }), true, 'the same again');
});

test('multiview: a channel this browser can’t decode is converted by the server, and ended with its tile; one that’s down isn’t', async () => {
  const run = async (what, over) => {
    const t = await tile(over);
    t.asked.length = 0;
    what(t.last);
    for (let i = 0; i < 40; i++) await tick();
    return t;
  };
  let t = await run((p) => p.ev.error('MediaError', 'MediaMSEError'), { noPlay: true });
  assert.strictEqual(t.asked.filter((x) => /POST session/.test(x)).length, 1);
  t.clean();
  assert.ok(t.asked.some((x) => /DELETE .*s1/.test(x)), t.asked.join());
  t = await run((p) => p.ev.error('NetworkError', 'HttpStatusCodeInvalid'), { noPlay: true });
  assert.strictEqual(t.asked.filter((x) => /POST session/.test(x)).length, 0);
});

test('the stream relay away for a while: the channel waits for it instead of ending in an error; there and refusing, it doesn’t', async () => {
  const run = async (there) => {
    const q = []; let now = 1e6;
    const ctx = vm.createContext({ PP: {}, S: { settings: {} }, V: { t: (x) => x, _rtEver: true, rt: { open: () => true } }, Date: { now: () => now }, window: { fetch: 1 }, fetch: async () => { if (!there) throw new TypeError('Failed to fetch'); return { ok: true }; }, setTimeout: (f, ms) => { q.push({ f, ms }); return q.length; }, clearTimeout() {} });
    vm.runInContext(slice(player, 'PP._askRelay = function', '  /**\n   * Smart failover: which of the copies'), ctx);
    const p = Object.assign({ it: { k: 'x', t: 'live' }, token: 1, reconnects: 0, _altsLeft: [], started: true, vod: false, attempt: { via: 'direct', kind: 'ts', url: 'http://r/e/abc' }, reachInfo: { relay: true }, loads: 0, failed: 0, _msg() {}, _failed() { this.failed++; },
      load(it, o) { this.token++; this.started = false; this.attempt = null; this.loads++; if (o.onFail) o.onFail(new Error('no')); else this._failed(); } }, ctx.PP);
    p._fatal(new Error('ended'));
    for (let i = 0; i < 40 && !p.failed; i++) { await tick(); const n = q.filter((x) => !/is\(true/.test(String(x.f))); q.length = 0; for (const x of n) { now += x.ms; x.f(); } }
    return p;
  };
  const away = await run(false);
  assert.strictEqual(away.failed, 0); assert.ok(away.loads > 20);
  assert.strictEqual((await run(true)).failed, 1);
});
