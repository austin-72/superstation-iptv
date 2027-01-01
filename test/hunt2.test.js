'use strict';
// Films and episodes in the player: what a resumed conversion holds, how long a start gets, jumps while one is loading,
// a watch party during a jump, subtitles fetched by themselves, and the sound track picked in the browser. (3.0.9)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');
const { Media } = require('../lib/media');
const cfg = require('../lib/config');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const hasFfmpeg = spawnSync(cfg.ffmpeg, ['-version']).status === 0;
const fn = (src, name) => { const m = new RegExp(`${name.replace(/\./g, '\\.')} = function[\\s\\S]*?\\n\\};`).exec(src); return m ? m[0] : ''; };
const tick = (ms) => new Promise((ok) => setTimeout(ok, ms || 0));

test('a film resumed part-way has its sound from the first picture on, and says where that picture is', { skip: !hasFfmpeg && 'no ffmpeg', timeout: 240000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hunt2-'));
  const src = path.join(dir, 'f.mkv');
  // (A key frame every 6 s: asked for 11 s, the picture starts at 6.)
  assert.strictEqual(spawnSync(cfg.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=128x72:rate=25', '-f', 'lavfi', '-i', 'sine', '-t', '20', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '150', '-keyint_min', '150', '-sc_threshold', '0', '-c:a', 'aac', src]).status, 0);
  const m = new Media({ ffmpeg: cfg.ffmpeg, ffprobe: cfg.ffprobe }, dir, () => ({}));
  await m.detect();
  const first = (s, w) => parseFloat(String(spawnSync(cfg.ffprobe, ['-v', 'error', '-select_streams', w + ':0', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', path.join(s.dir, 'seg00000.ts')]).stdout));
  for (const keyed of [false, true]) { // (a TV's or console's own player; hls.js and Apple's)
    const s = await m.startSession({ input: src, seek: 11, keyed });
    const v = first(s, 'v'), a = first(s, 'a');
    assert.ok(Math.abs(v - a) < 0.3, `${keyed ? 'keyed' : 'own player'}: the sound starts ${(a - v).toFixed(1)} s after the picture`);
    assert.ok(Math.abs(s.offset - 6) < 0.2, `${keyed ? 'keyed' : 'own player'}: starts at ${s.offset}, not 6`);
    m.stopSession(s.id);
  }
  // (Sound only, and nobody knew: plays all the same.)
  const snd = path.join(dir, 'a.mka');
  assert.strictEqual(spawnSync(cfg.ffmpeg, ['-v', 'error', '-i', src, '-vn', '-c:a', 'copy', snd]).status, 0);
  const only = await m.startSession({ input: snd, seek: 11 });
  assert.ok(first(only, 'a') >= 0); m.stopSession(only.id);
  // Re-encoded: cut at the point itself, as before.
  const t = await m.startSession({ input: src, seek: 11, video: 'h264' });
  assert.strictEqual(t.offset, 11);
  // …in short pieces at first (the first picture waits for a whole one), 4 s ones after that.
  for (let i = 0; i < 200 && !t.exited; i++) await tick(50);
  const len = (fs.readFileSync(path.join(t.dir, 'index.m3u8'), 'utf8').match(/#EXTINF:[\d.]+/g) || []).map((x) => Math.round(+x.slice(8)));
  assert.deepStrictEqual(len, [2, 2, 2, 2, 1]);
  m.stopSession(t.id);
  m.stopAll(); clearInterval(m._reaper);
});

// ---- the player's time to start, on a clock of its own
test('a conversion that answers late still leaves this device’s player time to start', async () => {
  const src = read('web/js/player.js');
  let now = 0; const timers = [];
  const setT = (f, ms) => { const t = { f, at: now + (ms || 0) }; timers.push(t); return t; };
  const clr = (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); };
  const run = async (to) => { for (;;) { await tick(); timers.sort((a, b) => a.at - b.at); if (!timers.length || timers[0].at > to) break; const t = timers.shift(); now = t.at; t.f(); } now = to; await tick(); };
  const V = { en: (x) => x, t: (x) => x, hiddenMs: () => 0, techErr: (m) => new Error(m), signMedia: () => true, ls: { set() {}, get: () => '' }, nativePlays: () => true, hlsjsSure: () => false, api: async () => ({}), mediaUrl: async (u) => u };
  const ctx = vm.createContext({ PP: {}, V, S: { settings: {} }, document: { hidden: false }, location: { origin: '' }, window: {}, Error, Date: { now: () => now }, setTimeout: setT, clearTimeout: clr, setInterval: () => 0, clearInterval() {}, Promise, console, AbortController });
  vm.runInContext(fn(src, 'PP._attempt') + fn(src, 'PP._attach'), ctx);
  const go = async (answer, plays, mode, alts) => {
    now = 0; timers.length = 0;
    const L = {};
    V.api = (u) => u === '/api/play/session' ? new Promise((ok) => setT(() => ok({ sessionId: 's', url: '/x', signed: '/c/x', offset: 0, duration: 9, mode: mode || 'remux' }), answer)) : Promise.resolve({});
    const p = Object.assign({ token: 1, it: { k: 'a', t: 'movie' }, vod: true, video: { addEventListener: (n, f) => { (L[n] = L[n] || []).push(f); }, removeEventListener: (n, f) => { L[n] = (L[n] || []).filter((x) => x !== f); }, buffered: [], readyState: 0 },
      _altsLeft: alts || [], _askId: () => 'a1', _stopAsk() {}, _sessionBody: () => ({}), _dropSeekOnMeta() {}, _attachMedia() { if (plays) setT(() => (L.playing || []).slice().forEach((f) => f()), plays); } }, ctx.PP);
    let out = 'pending', at = 0;
    p._attempt({ via: 'session', mode: 'remux' }, 1, 0).then(() => { out = 'started'; at = now; }, (e) => { out = e.message; at = now; });
    await run(120000);
    return [out, at];
  };
  assert.deepStrictEqual(await go(26000, 8000), ['started', 34000], 'answered after 26 s, playing 8 s later');
  assert.deepStrictEqual(await go(3000, 8000), ['started', 11000]);
  assert.deepStrictEqual(await go(3000, 0), ['It didn’t start in time.', 30000], 'a quick answer that never plays: as before');
  assert.deepStrictEqual(await go(26000, 0), ['It didn’t start in time.', 46000]);
  // (Re-encoded anyway: the next way would be the same conversion again from its beginning.)
  assert.deepStrictEqual(await go(8000, 35000, 'transcode'), ['started', 43000]);
  assert.deepStrictEqual(await go(8000, 35000, 'transcode', [0]), ['It didn’t start in time.', 30000], 'another copy to go to: that, as before');
  assert.deepStrictEqual(await go(200000, 0), ['It didn’t start in time.', 30000], 'no answer: as before');
});

// ---- jumps
function jumper(over) {
  const src = read('web/js/player.js');
  const ctx = vm.createContext({ PP: {}, V: { fmtDur: String, clamp: (x, a, b) => Math.max(a, Math.min(b, x)) }, Date, Math, setTimeout, clearTimeout });
  vm.runInContext(['PP.seek', 'PP.skip', 'PP._jumpTo', 'PP._seekOn'].map((n) => fn(src, n)).join('\n') + '\n' + fn(src, 'PP._seekFrom'), ctx);
  const p = Object.assign({ it: { k: 'x', t: 'movie' }, token: 1, vod: true, started: true, sessionId: 's', attempt: { via: 'session' }, alt: -1, loads: [], acts: 0, _loadAt: 0, ct: 100, base: 0, osd() {},
    onUserAction() { this.acts++; this.said = this._seekFrom ? this._seekFrom() : this.position; },
    load(it, o) { this.token++; this.started = false; this._loadAt = o.startAt || 0; this.attempt = null; this.ct = 0; this.loads.push(o.startAt); } }, ctx.PP, over);
  Object.defineProperty(p, 'position', { get() { return this.base + this.ct; } });
  Object.defineProperty(p, 'duration', { get() { return this.started ? 6000 : 0; } });
  p.video = { seekable: { length: 1, end: () => 110 }, get currentTime() { return p.ct; }, set currentTime(x) { p.ct = x; } };
  return p;
}
test('skip pressed again while a jump is loading adds up, and the conversion starts again once for the lot', async () => {
  const p = jumper();
  for (let i = 0; i < 5; i++) p.skip(30);
  await tick(500);
  assert.deepStrictEqual(p.loads, [130, 250], 'five presses of +30 s from 1:40');
  assert.strictEqual(p.acts, 5);
  // Started again before the presses stopped: from there, by the usual way.
  p.skip(30); p.started = true; p.sessionId = 's'; p.attempt = {}; p.base = 250; p.ct = 0;
  await tick(500);
  assert.strictEqual(p.position, 280); assert.strictEqual(p.loads.length, 2);
  // Another title in between: nothing of the old one's jump is left.
  const q = jumper(); q.skip(30); q.skip(30); q.token++;
  await tick(500);
  assert.deepStrictEqual(q.loads, [130]);
});

test('another copy, quality or sound track picked while it’s loading, or after it failed, starts at the same place', () => {
  const src = read('web/js/player.js');
  const pages = /pages\.squality = .*/.exec(src)[0], alts = /return \{ label: lab\(alt\).*/.exec(src)[0];
  const run = (state) => {
    const p = jumper({ started: false, ct: 0, ...state });
    const ctx = vm.createContext({ self: p, V: { t: (x) => x, setPref() {}, mbSupported: () => false }, S: { settings: {} }, live: false, cur: 0, pages: {}, lab: () => '', r: null, alt: 1, PP: {} });
    vm.runInContext(fn(src, 'PP._pickSize'), ctx); p._pickSize = ctx.PP._pickSize; vm.runInContext(pages, ctx); ctx.pages.squality[2].fn(); p.token = 1;
    vm.runInContext(`(function () { ${alts} })().fn()`, ctx); p.token = 1;
    vm.runInContext(fn(src, 'PP.fileAudio'), ctx); ctx.PP.fileAudio.call(p, 1);
    return p.loads;
  };
  assert.deepStrictEqual(run({ _loadAt: 2400 }), [2400, 2400, 2400], 'still loading');
  assert.deepStrictEqual(run({ _loadAt: 0, _lastPos: 1800, _failedWith: new Error('x') }), [1800, 1800, 1800], 'it failed at 30:00');
});

test('a converted film sent to a Chromecast goes on there when the player here is closed', async () => {
  const calls = [];
  const V = { emit() {}, $$: () => [], t: (x) => x, toast() {}, watch: { it: { k: 'f', t: 'movie', n: 'F' } }, api: (u, o) => { calls.push((o.method || 'POST') + ' ' + u); return Promise.resolve({ url: '/c/x' }); } };
  const loadMedia = () => Promise.resolve();
  const cast = { framework: { CastContext: { getInstance: () => ({ requestSession: () => Promise.resolve(), getCurrentSession: () => ({ loadMedia }) }) } } };
  const media = { MediaInfo: function () {}, GenericMediaMetadata: function () {}, StreamType: {}, LoadRequest: function () {} };
  const ctx = vm.createContext({ PP: {}, V, cast, chrome: { cast: { media } }, location: { origin: '' }, clearInterval() {}, console, setTimeout, Object });
  vm.runInContext(fn(read('web/js/player.js'), 'PP._teardownMedia') + fn(read('web/js/watch.js'), 'V.chromecast'), ctx);
  const p = V.player = Object.assign({ vod: true, position: 9, base: 0, sessionId: 's1', sessionInfo: { mode: 'transcode' }, attempt: { via: 'session' }, _dropSeekOnMeta() {}, video: { pause() {}, load() {}, removeAttribute() {} } }, ctx.PP);
  V.chromecast(); await tick(20);
  p._teardownMedia();
  assert.ok(!calls.some((c) => /^DELETE/.test(c)), calls.join());
  p.sessionId = 's2'; p._teardownMedia(); // (the next one, played here only)
  assert.ok(calls.includes('DELETE /api/session/s2'));
});

test('moving the sound of a film the relay can’t pass along: converted, or back to how it was — never an error', () => {
  const src = read('web/js/avsync.js'), loads = [];
  const ctx = vm.createContext({ stopPicture() {}, S: { settings: { ffmpeg: true } }, V: { t: (x) => x } });
  vm.runInContext(/function toRelay\(p\) \{[\s\S]*?\n  \}/.exec(src)[0], ctx);
  const before = { via: 'direct', kind: 'native', mkv: true };
  const p = { it: { k: 'f' }, alt: 1, url: 'http://p/f.mkv', vod: true, position: 77, attempt: before, osd() {}, load(it, o) { loads.push(o); } };
  ctx.toRelay(p);
  assert.strictEqual((loads[0].plan || [loads[0].only]).map((a) => a.via).join(), 'relay,session');
  loads[0].onFail(new Error('no'));
  assert.strictEqual(loads[1].only, before); assert.strictEqual(loads[1].startAt, 77); assert.strictEqual(loads[1].alt, 1);
  ctx.toRelay(p); // (it starts again as it was, its offset with it: not round and round)
  assert.strictEqual(loads.length, 2);
});

test('a device without HEVC gets the 1080p copy passed on as it is before the 4K one that has to be re-encoded', () => {
  const src = read('server.js');
  const ctx = vm.createContext({});
  vm.runInContext((/function playScore\([\s\S]*?\n\}/.exec(src) || [''])[0] + ((/function playScore1\([\s\S]*?\n\}/.exec(src) || [''])[0]) + '\nthis.f = playScore;', ctx);
  const ps = { hevc: false, mkv: false, mb: false }, u = 'http://p/movie/1.mkv';
  const hd = ctx.f(u, { v: 'h264', a: 'ac3' }, ps, '1080p');
  assert.ok(ctx.f(u, { v: 'hevc', a: 'eac3' }, ps, '4K') > hd, '4K HEVC');
  assert.ok(ctx.f(u, { v: 'hevc', a: 'aac' }, ps, '1080p') > hd, 'HEVC of any size');
  assert.ok(ctx.f(u, null, ps, '4K') > ctx.f(u, null, ps, '1080p'), 'not looked into');
  // Everything else as it was.
  assert.strictEqual(hd, 3);
  assert.strictEqual(ctx.f('http://p/1.mp4', { v: 'h264', a: 'aac' }, ps, '4K'), 0);
  const tv = { hevc: true, mkv: false, mb: false };
  assert.strictEqual(ctx.f(u, { v: 'hevc', a: 'eac3' }, tv, '4K'), 3);
  assert.strictEqual(ctx.f(u, null, tv, '4K'), 3);
});

test('a title the browser started muted doesn’t leave the ones after it silent', async () => {
  const src = read('web/js/player.js');
  const ctx = vm.createContext({ PP: {}, V: { t: (x) => x, toast() {} }, Promise });
  vm.runInContext(fn(src, 'PP._play') + fn(src, 'PP._autoUnmute'), ctx);
  let allowed = false;
  const video = { muted: false, play() { return this.muted || allowed ? Promise.resolve() : Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })); } };
  const p = Object.assign({ video, _volUi() {} }, ctx.PP);
  p._play(); await tick();
  assert.strictEqual(video.muted, true);
  allowed = true; // (someone has pressed something by now)
  assert.match(fn(src, 'PP.load'), /if \(!opts\.quiet\) this\._autoUnmute\(\);/);
  p._autoUnmute(); p._play(); await tick();
  assert.strictEqual(video.muted, false);
  video.muted = true; p._autoUnmute(); // (muted by the viewer: stays)
  assert.strictEqual(video.muted, true);
});

test('a copy picked on a title’s page is the one that plays, its others kept for if it doesn’t', () => {
  const player = read('web/js/player.js'), el = { classList: { add() {}, toggle() {}, remove() {} }, dataset: {} };
  const V = { ls: { session() {} }, $: () => el, entry: (k) => k, progressOf: () => null, setMini() {}, stillHere() {}, relayout() {}, closeSide() {}, upNext: () => null, showOf: () => null, emit() {}, rt: { presence() {} }, watch: {}, hiddenMs: () => 0, sourcesKnown: () => null };
  const ctx = vm.createContext({ PP: {}, V, S: { settings: { smartFailover: false } }, document: { body: el }, setTimeout() {}, clearTimeout() {}, Date, Number, Math, Object });
  vm.runInContext(fn(player, 'PP.load') + fn(read('web/js/watch.js'), 'V.play'), ctx);
  const film = (k) => ({ k, t: 'movie', n: k, a: [{}, {}, {}] });
  const load = (p, alt) => { V.player = p; try { V.play(film('new'), alt === undefined ? {} : { alt }); } catch (e) { if (e.message !== 'far enough') throw e; } return [p.alt, p._altsLeft.join()]; };
  const p = () => Object.assign({ token: 1, host: el, it: { k: 'old' }, started: true, alt: 1, _altsLeft: [7, 8], _saveProgress() {}, _accountWatched() {}, _statFlush() {}, _dropWarm() {}, _autoUnmute() {}, _keepPicks() {}, _teardown() { throw new Error('far enough'); } }, ctx.PP);
  assert.deepStrictEqual(load(p(), 2), [2, '-1,0,1']);
  assert.deepStrictEqual(load(p(), -1), [-1, '0,1,2']);
  assert.deepStrictEqual(load(p()), [-1, '0,1,2'], 'none picked: as before');
  // (The same film playing: the copy it was on comes first of the rest, as before.)
  assert.deepStrictEqual(load(Object.assign(p(), { it: { k: 'new' }, alt: 0, _altsLeft: [1, 2] }), 2), [2, '0,1']);
});

test('“From the start” sent to another device starts there at the beginning; with no place said, where it was left', () => {
  const src = read('web/js/watch.js'), got = [];
  const line = /V\.play\(it, \{ startAt: [^}]*d\.pos[^}]*\}\);/.exec(src)[0];
  const run = (d) => vm.runInNewContext(line, { V: { play: (it, o) => got.push(o.startAt) }, it: {}, d });
  run({ pos: 0 }); run({ pos: 90 }); run({});
  assert.deepStrictEqual(got, [0, 90, undefined]);
  assert.match(read('lib/routes-p5.js'), /pos: b\.position === undefined/);
});

test('a film cut off now and then, playing well in between, is never taken for finished', () => {
  const src = read('web/js/player.js');
  const T = [], ctx = vm.createContext({ setTimeout: (f, ms) => T.push([f, ms]), Date, me: null });
  const body = fn(src, 'PP._afterStart');
  const timer = body.slice(body.indexOf('var tkR'), body.indexOf('this._everStarted = true'));
  const p = { token: 3, started: true, reconnects: 2, _earlyEnds: 3 };
  vm.runInContext('f = function () { ' + timer + ' }', ctx); ctx.f.call(p);
  assert.strictEqual(T[0][1], 30000);
  p.token = 4; T[0][0](); assert.strictEqual(p._earlyEnds, 3, 'not when it stopped again straight away: that may be its end');
  p.token = 3; T[0][0](); assert.strictEqual(p._earlyEnds, 0);
});

test('a watch party is told where a jump is going, not "paused at the beginning"', async () => {
  const p = jumper();
  p.seek(900);
  assert.strictEqual(p.said, 900);
  const src = read('web/js/social.js'), sent = [];
  const ctx = vm.createContext({ cur: { id: 1 }, sent: 0, asked: 0, waiting: 0, page: 'x', pace: null, V: { player: p, watch: { it: p.it }, api: (u, o) => { sent.push(o.body); return Promise.resolve(); }, fail() {} } });
  vm.runInContext(/function send\(quiet\) \{[\s\S]*?\n  \}/.exec(src)[0], ctx);
  p.video.paused = true; // (emptied for the jump)
  ctx.send();
  assert.strictEqual(sent[0].pos, 900); assert.strictEqual(sent[0].playing, true);
  p.started = true; p.base = 890; p.ct = 12;
  ctx.send();
  assert.strictEqual(sent[1].pos, 902); assert.strictEqual(sent[1].playing, false, 'really paused');
});

// ---- subtitles
function subs(api) {
  const on = {}, T = [];
  const V = { en: (x) => x, t: (x) => x, tm: (x) => x, pref: (k) => k === 'autoFetchSubs' || (k === 'subLang' ? 'en' : null), on: (n, f) => { (on[n] = on[n] || []).push(f); }, langName: (x) => x, icon: () => '', watch: {}, views: {}, adminTabs: {}, admin: {}, sections: {}, api, $: () => null, $$: () => [], emit() {} };
  const document = { createElement: () => ({ setAttribute() {}, remove() { const l = this.parentNode && this.parentNode.kids; if (l) l.splice(l.indexOf(this), 1); this.parentNode = null; } }) };
  const ctx = vm.createContext({ V, S: { settings: { subtitles: true, subGen: 'all' }, profile: {} }, document, window: {}, location: {}, setTimeout: (f, ms) => { T.push({ f, ms }); return T.length; }, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, Date, Math, Promise, encodeURIComponent, console });
  vm.runInContext(read('web/js/integrations.js'), ctx);
  const video = { kids: [], textTracks: [], addEventListener() {}, appendChild(x) { x.parentNode = video; video.kids.push(x); } };
  V.player = { token: 1, video, started: false, _subsWanted: () => true };
  return { V, T, fire: (n, x) => on[n].forEach((f) => f(x)), run: () => { const l = T.splice(0); l.forEach((t) => t.f()); return tick(); } };
}
test('subtitles are still fetched by themselves when the first copy didn’t start, or after a jump', async () => {
  const asked = [];
  const s = subs((u) => { asked.push(u); return Promise.resolve(/auto$/.test(u) ? { url: '/api/opensubs/file/ab', lang: 'en' } : {}); });
  const it = { k: 'f', t: 'movie' };
  s.V.watch.it = s.V.player.it = it;
  s.fire('playing', it);
  s.V.player.token += 2; // (another copy, still loading)
  await s.run();
  assert.ok(!asked.some((u) => /auto$/.test(u)), 'not before it’s known what the file has');
  s.V.player.started = true;
  await s.run(); await tick();
  assert.strictEqual(asked.filter((u) => /auto$/.test(u)).length, 1);
  // Another title since: not for the old one.
  asked.length = 0;
  s.fire('playing', it); s.V.watch.it = { k: 'g' };
  await s.run();
  assert.ok(!asked.some((u) => /auto$/.test(u)));
});
test('fetched subtitles are on time in a film converted in the browser from part-way', () => {
  const s = subs(() => Promise.resolve({})), p = s.V.player;
  p.it = { k: 'f', t: 'movie' }; p.offset = 2400;
  p.mb = {}; s.V.addExtSub(p, '/api/x?a=1', 'English', 'en');
  p.mb = null; p.sessionId = 's'; s.V.addExtSub(p, '/api/y', 'English', 'en');
  p.sessionId = null; p.offset = 0; s.V.addExtSub(p, '/api/z', 'English', 'en');
  assert.deepStrictEqual(p.video.kids.map((x) => x.src), ['/api/x?a=1&offset=2400', '/api/y?offset=2400', '/api/z']);
});
test('subtitles in the menu but not on are still in it after a jump', () => {
  const s = subs(() => Promise.resolve({}));
  const p = s.V.player, it = p.it = { k: 'f', t: 'movie' };
  s.V.addExtSub(p, '/a', 'English', 'en'); s.V.addExtSub(p, '/b', 'Made here', 'en', false, true);
  p.video.kids.slice().forEach((x) => x.remove()); // (the reload)
  const ctx = vm.createContext({ PP: {}, V: s.V, S: { settings: {} } });
  vm.runInContext(fn(read('web/js/player.js'), 'PP._loadExtras'), ctx);
  Object.assign(p, { it, vod: true, _loadExtras: ctx.PP._loadExtras }); s.V.api = () => new Promise(() => {});
  p._loadExtras();
  assert.deepStrictEqual(p.video.kids.map((x) => x.label).sort(), ['English', 'Made here']);
});

test('subtitles that were on come back in the same language on another copy, whatever its number there', () => {
  const src = read('web/js/player.js'), on = [];
  const ctx = vm.createContext({ PP: {}, V: { langName: (x) => ({ ger: 'German', de: 'German' })[x] || x, $$: () => [] } });
  vm.runInContext(/var sameLang = function[\s\S]*?\n\};/.exec(src)[0] + fn(src, 'PP._resumeSubs') + fn(src, 'PP._noteSub'), ctx);
  const p = Object.assign({ alt: -1, _fileSub: 1, _fileTracks: { subs: [{ i: 0, lang: 'spa' }, { i: 1, lang: 'eng' }] }, fileSub(i) { on.push(i); }, _autoSubs() { on.push('auto'); } }, ctx.PP);
  if (p._noteSub) p._noteSub(1);
  p._resumeSubs(); // (the same copy again)
  p.alt = 0; p._fileTracks = { subs: [{ i: 0, lang: 'eng', forced: true }, { i: 1, lang: 'spa' }, { i: 2, lang: 'eng' }] };
  p._resumeSubs();
  assert.deepStrictEqual(on, [1, 2]);
  p._fileSub = 1; p.alt = 1; p._fileTracks = { subs: [{ i: 0, lang: 'fre' }, { i: 1, lang: 'fre' }] };
  p._resumeSubs();
  assert.strictEqual(on[2], 'auto', 'not there: the usual choice');
});

test('a copy the server is converting over its only connection isn’t given up for another that answered quickly', () => {
  const ctx = vm.createContext({ PP: {} });
  vm.runInContext(fn(read('web/js/player.js'), 'PP._fasterCopy'), ctx);
  const r = { cur: -1, order: [{ alt: 0, ok: true, ms: 300 }, { alt: -1, busy: true }] };
  const p = Object.assign({ alt: -1, _altsLeft: [0], attempt: null, attemptVia: 'session' }, ctx.PP);
  assert.strictEqual(p._fasterCopy(r), null);
  p.attemptVia = 'direct';
  assert.strictEqual(p._fasterCopy(r).alt, 0);
  p.attemptVia = 'session'; r.order[1] = { alt: -1, ok: false };
  assert.strictEqual(p._fasterCopy(r).alt, 0, 'its provider doesn’t answer at all');
});

test('converting in the browser: the viewer’s language is found by its three-letter code too', async () => {
  const names = { de: 'German', ger: 'German', en: 'English', eng: 'English' };
  const pick = async (lang, codes) => {
    const tracks = codes.map((c) => ({ languageCode: c.slice(0, 3), name: c.slice(4), codec: 'ac3', numberOfChannels: 2, getCodecParameterString: async () => { throw new Error('enough'); }, canDecode: async () => true }));
    const M = { UrlSource: function () {}, ALL_FORMATS: [], Input: function () { return { computeDuration: async () => 9, getPrimaryVideoTrack: async () => null, getPrimaryAudioTrack: async () => tracks[0], getAudioTracks: async () => tracks }; }, getFirstEncodableAudioCodec: async () => 'aac' };
    const w = { addEventListener() {}, MediaSource: function () {} };
    const V = { en: (x) => x, langName: (c) => names[c] || String(c).toUpperCase() };
    const ctx = vm.createContext({ V, window: w, document: { createElement: () => ({}), head: { appendChild() {} } }, setTimeout: () => 0, Promise });
    vm.runInContext(/V\.sideSound = [\s\S]*?\n\};/.exec(read('web/js/player.js'))[0], ctx); // (sideSound and soundIn)
    vm.runInContext(read('web/js/inbrowser.js'), ctx);
    let ready; w.addEventListener = (n, f) => { ready = f; };
    let ctl; const go = V.mbStart({}, 'http://x/a.mkv', 0, { lang, onCtl: (c) => { ctl = c; } }).catch(() => {});
    w.Mediabunny = M; ready(); await go;
    return ctl.audioTrack;
  };
  assert.strictEqual(await pick('de', ['eng', 'ger']), 1);
  assert.strictEqual(await pick('en', ['ger', 'eng']), 1);
  assert.strictEqual(await pick('fr', ['eng', 'ger']), 0);
  assert.strictEqual(await pick('en', ['ger', 'eng Commentary', 'eng']), 2);
  assert.strictEqual(await pick('en', ['ger Audio description', 'ger', 'eng Commentary']), 1);
});

test('a console’s own player: the first list has the three pieces such a player needs, and a start that failed says what was fetched', { skip: !hasFfmpeg && 'no ffmpeg', timeout: 240000 }, async () => {
  const http = require('http'), net = require('net'), { spawn } = require('child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hunt2-srv-')), film = path.join(dir, 'f.ts');
  assert.strictEqual(spawnSync(cfg.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=25', '-f', 'lavfi', '-i', 'sine', '-t', '60', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '100', '-c:a', 'aac', '-f', 'mpegts', film]).status, 0);
  const all = fs.readFileSync(film);
  // (A provider sending it a hundred times faster than it plays: 0.6 s for the minute.)
  const pv = http.createServer((q, r) => {
    if (q.url === '/l.m3u') return r.end(`#EXTM3U\n#EXTINF:-1 group-title="Movies",Quick Film (2020)\nhttp://127.0.0.1:${pv.address().port}/movie/u/p/1.ts\n`);
    r.writeHead(200, { 'Content-Type': 'video/mp2t', 'Content-Length': all.length });
    if (q.method === 'HEAD') return r.end();
    let o = 0; const t = setInterval(() => { if (o >= all.length) { clearInterval(t); return r.end(); } r.write(all.subarray(o, o += Math.ceil(all.length / 30))); }, 50); r.on('close', () => clearInterval(t));
  });
  await new Promise((ok) => pv.listen(0, '127.0.0.1', ok));
  const port = await new Promise((ok) => { const x = net.createServer(); x.listen(0, '127.0.0.1', () => { const n = x.address().port; x.close(() => ok(n)); }); });
  const app = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: path.join(dir, 'data'), NO_RESPAWN: '1', SITE_PASSWORD: 'pw-test' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', cookie = ''; app.stdout.on('data', (d) => { out += d; });
  const B = `http://127.0.0.1:${port}`;
  const req = async (method, p, body) => {
    const r = await fetch(B + p, { method, headers: { 'X-App': '1', Cookie: cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    const t = await r.text(); try { return JSON.parse(t); } catch { return t; }
  };
  try {
    for (let i = 0; i < 1200 && !/Ready/.test(out) && app.exitCode === null; i++) await tick(100);
    await req('POST', '/api/login', { password: 'pw-test' });
    await req('POST', '/api/profiles', { name: 'Alex', pin: '1234', avatar: 1 });
    await req('POST', '/api/admin/lists', { type: 'url', name: 'P', url: `http://127.0.0.1:${pv.address().port}/l.m3u` });
    let it = null;
    for (let i = 0; i < 50 && !it; i++) { const c = await req('GET', '/api/catalog'); it = c.items && c.items.find((x) => /Quick Film/.test(x.n)); if (!it) await tick(100); }
    const n = (x) => (String(x).match(/#EXTINF/g) || []).length;
    const s = await req('POST', '/api/play/session', { k: it.k, mode: 'remux', seek: 0, codecs: ['h264'], sign: true });
    const list = await req('GET', s.signed);
    assert.ok(n(list) >= 3, 'pieces in the first list: ' + n(list));
    await fetch(B + s.signed.replace('index.m3u8', 'seg00000.ts')).then((r) => r.arrayBuffer());
    const p = await req('POST', `/api/session/${s.sessionId}/ping?start=1`);
    assert.strictEqual(p.alive, true);
    assert.strictEqual(p.asked.list, 1); assert.strictEqual(p.asked.pieces, 1); assert.ok(p.asked.made >= 3);
    await req('DELETE', `/api/session/${s.sessionId}`);
    // (A player in the page — hls.js — starts with the first piece: it isn't kept waiting.)
    const h = await req('POST', '/api/play/session', { k: it.k, mode: 'remux', seek: 0, codecs: ['h264'], sign: true, caps: { keyed: true } });
    const t0 = Date.now(); await req('GET', h.signed);
    assert.ok(Date.now() - t0 < 100, 'at once');
  } finally { app.kill('SIGKILL'); pv.close(); }
});

// ---- the video's own events
function wired(over) {
  const src = read('web/js/player.js'), L = {}, el = { classList: { add() {}, remove() {}, toggle() {}, contains: () => true }, setAttribute() {}, hasAttribute: () => false, hidden: false };
  const ctx = vm.createContext({ PP: {}, V: { $: () => el, icon: () => '', t: (x) => x, en: (x) => x, techErr: (m, d) => Object.assign(new Error(m), { detail: d }), api: () => Promise.resolve({ alive: false }) }, Math, isFinite, Date, setTimeout() {}, clearTimeout() {} });
  vm.runInContext(fn(src, 'PP._bindVideo') + fn(src, 'PP._pingSession'), ctx);
  const video = { addEventListener: (n, f) => { (L[n] = L[n] || []).push(f); }, paused: false };
  const p = Object.assign({ video, host: el, el, token: 5, it: { k: 'f' }, alt: -1, vod: true, started: true, duration: 6000, position: 0, sessionId: 's', fatal: [], ended: 0,
    _fatal(e) { this.fatal.push(e.message); }, _heard() {}, _saveProgress() {}, _wakeLock() {}, _idlePause() {}, _notWatching() {}, _wake() {}, _msg() {}, _mediaPos() {}, onEnded() { this.ended++; } }, ctx.PP, over);
  p._bindVideo(video);
  p.fire = (n) => (L[n] || []).forEach((f) => f());
  return p;
}
test('a paused film whose conversion has ended waits to be played again, rather than starting by itself', async () => {
  const p = wired(); p.video.paused = true;
  p._pingSession('s', 5); await tick();
  assert.strictEqual(p.fatal.length, 0, 'paused: nothing starts');
  p.video.paused = false; p.fire('play');
  assert.strictEqual(p.fatal.length, 1, 'played again: picked up');
  p.fire('play'); assert.strictEqual(p.fatal.length, 1);
  const q = wired(); q._pingSession('s', 5); await tick();
  assert.strictEqual(q.fatal.length, 1, 'playing: at once, as before');
});
test('a film that ends twice at the same place, short of its listed length, is over', () => {
  const p = wired();
  p.position = 5000; p.fire('ended'); assert.deepStrictEqual([p.fatal.length, p.ended], [1, 0], 'picked up once');
  p.position = 5001; p.fire('ended'); assert.deepStrictEqual([p.fatal.length, p.ended], [1, 1]);
  const q = wired(); q.position = 2000; q.fire('ended'); q.position = 3000; q.fire('ended');
  assert.deepStrictEqual([q.fatal.length, q.ended], [2, 0], 'further on: cut off again');
});

test('sound made as Opus in the browser is made at 48 kHz, the only rate the browser takes back', () => {
  const src = /if \(at\) \{\n[\s\S]*?info\.audioWay = 'convert'; \}/.exec(read('web/js/inbrowser.js'))[0] + ' }';
  const run = (aEnc) => { const c = { at: { codec: 'ac3' }, ap: 'ac-3', mse: () => false, aDec: true, aEnc, info: {}, audioOpt: null }; vm.runInNewContext(src, c); return c.audioOpt; };
  assert.strictEqual(run('opus').sampleRate, 48000);
  assert.strictEqual(run('aac').sampleRate, undefined, 'AAC as before');
});

test('the sound and subtitles chosen in one episode are kept, by language, in the next of the series', () => {
  const src = read('web/js/player.js'), loads = [];
  const ctx = vm.createContext({ PP: {}, V: { pref: () => 'en', langName: (x) => x }, S: { profile: {} } });
  vm.runInContext(/var sameLang = function[\s\S]*?\n\};/.exec(src)[0] + /V\.sideSound = [\s\S]*?\n\};/.exec(src)[0] + ['PP._keepPicks', 'PP._keptAudio', 'PP._wantAudio', 'PP._resumeSubs'].map((n) => fn(src, n)).join('\n'), ctx);
  const mk = () => Object.assign({ it: { k: 'e1', t: 'episode', sk: 's' }, alt: -1, _audioPick: null, _fileSub: -1, fileAudio(i) { loads.push(i); }, fileSub(i) { this.sub = i; }, _autoSubs() { this.sub = 'auto'; } }, ctx.PP);
  const picks = { a: { i: 1, alt: -1, lang: 'jpn' }, s: { alt: -1, lang: 'eng', forced: false }, off: false };
  const p = mk(); p._keepPicks({ k: 'e2', t: 'episode', sk: 's' }, picks);
  assert.deepStrictEqual({ ...p._wantAudio() }, { i: undefined, lang: 'jpn' }, 'asked for by language');
  p._fileTracks = { audio: [{ i: 0, lang: 'eng' }, { i: 1, lang: 'fre' }, { i: 2, lang: 'jpn' }], subs: [{ i: 0, lang: 'fre' }, { i: 1, lang: 'eng' }] };
  p._resumeSubs(); p._keptAudio();
  assert.strictEqual(p.sub, 1); assert.deepStrictEqual(loads, [2]);
  const o = mk(); o._keepPicks({ k: 'm', t: 'episode', sk: 'other' }, picks);
  assert.strictEqual(o._audioPick, null); assert.strictEqual(o._fileSub, -1);
  const n = mk(); n._keepPicks({ k: 'e2', t: 'episode', sk: 's' }, { a: null, s: null, off: true });
  assert.strictEqual(n._subsOff, true, 'turned off: stays off');
  assert.match(fn(src, 'PP.load'), /_keepPicks\(it, picks\)/);
});

test('a PlayStation 4 has 4K H.264 brought down; an iPhone without Media Source says its own player plays it', () => {
  const src = read('web/js/player.js');
  const caps = (ua, ios, MS) => { const w = MS ? { MediaSource: { isTypeSupported: () => true }, Hls: { isSupported: () => true } } : {}; return vm.runInNewContext(fn(src, 'V.convCaps') + ';V.convCaps({})', { V: { ls: { get: () => '' }, device: { ios }, codecs: () => ['h264'], decodeLimits: () => null, nativePlays: () => true, hlsjsSure: () => false, cantShow: { rules: () => [] } }, window: w, Hls: w.Hls, navigator: { userAgent: ua }, document: { createElement: () => ({ canPlayType: () => '' }) }, Date }); };
  const ps = caps('Mozilla/5.0 (PlayStation; PlayStation 4/12.02) AppleWebKit/605.1.15', false);
  const m = Object.create(Media.prototype);
  assert.strictEqual(m.needsVideoTranscode({ vcodec: 'h264', pixfmt: 'yuv420p', width: 3840, height: 2160 }, ['h264'], ps), true);
  assert.strictEqual(m.needsVideoTranscode({ vcodec: 'h264', pixfmt: 'yuv420p', width: 1920, height: 1080 }, ['h264'], ps), false);
  assert.strictEqual(caps('iPhone', true).own, true);
  assert.strictEqual(caps('Chrome/150', false, true).own, undefined);
});
