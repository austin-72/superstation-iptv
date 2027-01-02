'use strict';
// What happens after hours and days of use (3.4.0): a channel on all evening, a page left open, a server running for weeks.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('a library that was changed is asked for by another address than the one browsers keep for a month', () => {
  assert.match(read('web/js/core.js'), /NEWER = \{ '\/vendor\/mpegts\.js': '\?v=2' \}/);
});

/** mpegts.js's own clockShift, out of the bundled file. */
function demuxer() {
  const m = /t\.prototype\.clockShift=(function\(e,t\)\{.*?return i\.last\[e\]=t\+n,n\})/.exec(read('public/vendor/mpegts.js'));
  assert.ok(m, 'mpegts.js has clockShift');
  return { pmt_: { common_pids: { h264: 256, adts_aac: 257, opus: undefined } }, clockShift: new Function('return ' + m[1])() };
}

test('a raw channel whose clock starts again goes on where it was, picture and sound alike', () => {
  const d = demuxer(), out = { 256: [], 257: [] };
  const put = (pid, ts) => out[pid].push(ts + d.clockShift(pid, ts));
  // 20 s of it, then the clock starts again at 1.4 s. (As it comes: a piece of sound from before the break is finished after the first picture since.)
  for (let t = 0; t < 20 * 90000; t += 3600) { put(256, 900000 + t); if (t % 7200 === 0) put(257, 900000 + t); }
  put(256, 126000); put(257, 900000 + 20 * 90000); put(257, 126000);
  for (let t = 3600; t < 20 * 90000; t += 3600) { put(256, 126000 + t); if (t % 7200 === 0) put(257, 126000 + t); }
  for (const pid of [256, 257]) for (let i = 1; i < out[pid].length; i++) { const step = out[pid][i] - out[pid][i - 1]; assert.ok(step > -45000 && step < 30000, `${pid}: a step of ${step / 90} ms`); }
  // (Picture and sound of one moment stay together.)
  assert.ok(Math.abs(out[256].at(-1) - out[257].at(-1)) <= 7200);
  // Ahead by hours, and back again: the same.
  for (const at of [3.3e9, 5000]) { const was = out[256].at(-1); put(256, at); put(257, at); assert.ok(out[256].at(-1) - was <= 3600 && out[256].at(-1) > was); assert.ok(Math.abs(out[257].at(-1) - out[256].at(-1)) < 7200); }
});

test('a clock that only runs is left as it is, and what isn’t picture or sound isn’t looked at', () => {
  const d = demuxer();
  for (let t = 0; t < 1e7; t += 3600) assert.strictEqual(d.clockShift(256, t), 0);
  assert.strictEqual(d.clockShift(256, 1e7 + 5 * 90000), 0); // (five seconds missing)
  assert.strictEqual(d.clockShift(300, 5), 0);
  assert.strictEqual(d.clockShift(300, 9e9), 0);
});

/** A method of mpegts.js's own, out of the bundled file, from its name to the one after it. */
function method(cls, name, next) {
  const s = read('public/vendor/mpegts.js'), a = `${cls}.prototype.${name}=`, i = s.indexOf(a), j = s.indexOf(`,${cls}.prototype.${next}=`, i);
  assert.ok(i >= 0 && j > i, `mpegts.js has ${name}`);
  return new Function('return ' + s.slice(i + a.length, j))();
}

test('a raw channel whose sound goes from stereo to 5.1: noted once, and the last piece of the old kind goes out before the new kind is announced', () => {
  const d = { soundIs: method('t', 'soundIs', 'dispatchAudioInitSegment'), audio_metadata_: { codec: 'aac', channel_config: 2 } };
  d.soundIs({ codec: 'aac', data: { audio_object_type: 2, sampling_freq_index: 3, channel_config: 6, data: new Uint8Array(9) } });
  assert.deepStrictEqual(d.audio_metadata_, { codec: 'aac', audio_object_type: 2, sampling_freq_index: 3, channel_config: 6 });
  assert.match(read('public/vendor/mpegts.js'), /dispatchAudioInitSegment=function\(e\)\{this\.soundIs\(e\);/);
  const out = [], piece = { dts: 20000, length: 290 };
  const m = { _audioMeta: {}, _videoMeta: {}, _audioStashedLastSample: piece, _videoStashedLastSample: null, letOut: method('e', 'letOut', '_onTrackMetadataReceived'), _remuxAudio: (x, last) => out.push([x.type, x.samples[0], x.length, last]), _remuxVideo: () => out.push('video') };
  m.letOut('video'); m.letOut('audio'); m.letOut('audio');
  assert.deepStrictEqual(out, [['audio', piece, 290, true]]);
  assert.strictEqual(m._audioStashedLastSample, null);
  assert.match(read('public/vendor/mpegts.js'), /_onTrackMetadataReceived=function\(e,t\)\{this\.letOut\(e\);/);
});

test('the channels made here are made again once a day also where the computer is asleep at four in the morning', () => {
  const { MyChannels } = require('../lib/mychannels');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'soak-'));
  const m = new MyChannels({ dir, catalog: { items: [], get: () => null }, lists: { extras: [] }, tmdb: null, getSettings: () => ({}), profiles: () => [] });
  let n = 0;
  m.rebuildAll = async () => { n++; };
  const at = (d, h) => m.daily(new Date(2031, 4, d, h, 20));
  assert.strictEqual(at(1, 9), false); // (none there: nothing to do)
  m.store.data.channels.push({ id: 'a', entries: [] });
  for (const [d, h] of [[1, 9], [1, 10], [1, 23], [2, 0], [2, 3]]) at(d, h);
  assert.strictEqual(n, 1);
  for (const [d, h] of [[2, 11], [2, 12], [3, 4], [3, 5]]) at(d, h);
  assert.strictEqual(n, 3);
  m.store.flush(); m.store.readFailed = true; // (nothing more written there)
  clearTimeout(m.store._timer);
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------- the whole player, with its page, clock and network pretended
const src = read('web/js/player.js');
const slice = (t, a, b) => { const i = t.indexOf(a), j = t.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return t.slice(i, j); };
const turn = () => new Promise((r) => setImmediate(r));
const rig = new Function('vm', 'src', 'assert', 'turn', slice(read('test/n310-player.test.js'), 'function rig(', '\nconst plays') + '\nreturn rig;')(vm, src, assert, turn);
const answers = (u, b) => (/sources/.test(u) ? { sources: [{ alt: -1 }] } : /reach/.test(u) ? { kind: 'hls', cors: true, mse: true, url: 'https://p/e/1', alt: b.alt } : {});
const channel = { k: 'c1', t: 'live', n: 'News', u: 'http://p/1.ts' };
/** A channel that plays; there.is: whether its provider has it. */
async function playing(there = { is: true }) {
  const r = rig({ api: answers, play: (p, v) => { if (there.is) { v.paused = false; v.readyState = 4; v.error = null; v.fire('playing'); } else { v.error = { code: 2, message: '' }; v.fire('error'); } } }), v = r.video;
  v.pause = function () { this.paused = true; };
  r.loads = []; const load = r.p.load; r.p.load = function (x, q) { r.loads.push(r.clock()); r.last = q; return load.call(this, x, q); };
  r.V.zap = null;
  r.p.load(channel, {}); await r.run(40000);
  assert.ok(r.p.started); r.loads.length = 0;
  return r;
}

test('a channel that was on and has gone is tried again by itself, and plays once it’s back', async () => {
  const there = { is: true }, r = await playing(there);
  there.is = false; r.p._fatal(new Error('The stream ended.'));
  await r.run(100000);
  assert.ok(!r.p.started && /Can’t play/.test(r.p.saying.title), JSON.stringify(r.p.saying));
  assert.match(r.p.saying.hint, /tries again by itself/);
  await r.run(20 * 60e3);
  assert.ok(!r.p.started);
  assert.strictEqual(r.reports.filter((x) => /^playback/.test(x)).length, 1, 'told of once: ' + r.reports);
  there.is = true;
  await r.run(6 * 60e3);
  assert.ok(r.p.started, 'the channel is back, and so is the picture');
  // (And never for good: two hours of it, then it's left.)
  await r.run(60000); there.is = false; r.p._fatal(new Error('The stream ended.'));
  await r.run(4 * 3600e3); const n = r.loads.length;
  await r.run(8 * 3600e3);
  assert.strictEqual(r.loads.length, n);
  assert.strictEqual(r.p.saying.hint, undefined);
});
test('the browser can’t decode a piece of a channel, and says paused too: it’s picked up again playing; one the viewer had paused stays paused', async () => {
  for (const viewer of [false, true]) {
    const r = await playing(), v = r.video, n = r.loads.length;
    r.p._stopped = viewer; // (what its 'play' and 'pause' listeners note, below)
    v.paused = true; v.error = { code: 3, message: 'decode' };
    r.p._fatal(new Error('decode'));
    await r.run(20000);
    assert.strictEqual(r.loads.length > n, !viewer, viewer ? 'left until it’s played' : 'picked up again');
    assert.strictEqual(v.paused, viewer);
  }
  assert.match(src, /addEventListener\('play', function \(\) \{ if \(v !== self\.video\) return; self\._stopped = false;/);
  assert.match(src, /addEventListener\('pause', function \(\) \{ if \(v === self\.video && !v\.error\) self\._stopped = true; \}/);
});

test('a channel that never played isn’t tried again and again, nor one that was closed', async () => {
  const there = { is: false }, r = rig({ api: answers, play: (p, v) => { v.error = { code: 2 }; v.fire('error'); } });
  r.p.load(channel, {}); await r.run(120000);
  assert.strictEqual(r.p.saying.hint, undefined);
  const b = await playing(Object.assign(there, { is: true }));
  there.is = false; b.p._fatal(new Error('The stream ended.')); await b.run(60000);
  assert.ok(b.p.saying.hint);
  b.p.stop(); b.loads.length = 0;
  await b.run(3600e3);
  assert.strictEqual(b.loads.length, 0);
});
test('an HLS channel whose clock starts again without a word: picked up as soon as what’s here has been shown', async () => {
  const r = await playing(), v = r.video, piece = (sn, start, cc = 0) => r.p._hlsClock({ type: 'main', level: 0, sn, cc, start });
  r.p._bindVideo(v);
  for (let i = 0; i < 20; i++) piece(i, i * 6);
  v.fire('waiting'); assert.strictEqual(r.loads.length, 0); // (only slow)
  piece(20, 1, 1); piece(21, 7, 1); // (said, by its list: the player deals with that)
  v.fire('waiting'); assert.strictEqual(r.loads.length, 0);
  piece(22, -80, 1); piece(23, -74, 1);
  assert.strictEqual(r.loads.length, 0, 'what’s here is shown first');
  v.fire('waiting');
  assert.strictEqual(r.loads.length, 1); assert.strictEqual(r.last.only, r.p.attempt || r.last.only);
  await r.run(3000);
  assert.ok(r.p.started);
  v.fire('waiting'); assert.strictEqual(r.loads.length, 1);
});
test('hls.js recovers by itself each time there’s trouble, not only the first time of an evening', async () => {
  const r = await playing(); let n = 0, m = 0;
  r.ctx.Hls = { ErrorTypes: { NETWORK_ERROR: 'net', MEDIA_ERROR: 'media' } };
  r.p.hls = { startLoad() { n++; }, recoverMediaError() { m++; }, destroy() {} };
  const bad = (type) => r.p._hlsError({ fatal: true, type, details: 'x' });
  bad('net'); bad('media'); await r.run(2 * 3600e3); bad('net'); bad('media');
  assert.deepStrictEqual([n, m, r.loads.length], [2, 2, 0]);
  bad('net'); // (again at once: that didn't help)
  await r.run(3000); assert.strictEqual(r.loads.length, 1);
});

test('what a page keeps of titles’ details has an end', () => {
  const V = { api: () => Promise.resolve({}) };
  new Function('V', slice(read('web/js/home.js'), 'V.details = function', '\n};\n') + '\n};')(V);
  for (let i = 0; i < 500; i++) V.details('k' + i);
  assert.ok(Object.keys(V._details).length <= 30);
  assert.ok(V._details.k499);
});

test('where somebody is in a film is written once a minute, not every ten seconds; the beginning, the end and a stop at once', async () => {
  const { UserData } = require('../lib/userdata'), { JsonFile } = require('../lib/store');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'soak-')), u = new UserData(dir), file = path.join(dir, 'p.json');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), onDisk = () => JSON.parse(fs.readFileSync(file, 'utf8')).progress;
  const at = (p, k = 'f') => u.progress('p', { k, p, d: 6000, t: 'movie', n: 'Film' });
  at(20); await wait(600);
  assert.strictEqual(onDisk().f.p, 20, 'begun');
  let n = 0; const w = fs.promises.writeFile; fs.promises.writeFile = (...x) => { n++; return w.apply(fs.promises, x); };
  for (let i = 3; i < 8; i++) { at(i * 10); await wait(350); }
  assert.strictEqual(n, 0);
  assert.strictEqual(u.of('p').data.progress.f.p, 70, 'known all along');
  JsonFile.flushAll(); // (told to stop, or a backup)
  assert.strictEqual(onDisk().f.p, 70);
  at(80); u.toggle('p', 'list', 'x'); await wait(600); // (with the next thing that's saved)
  assert.strictEqual(onDisk().f.p, 80);
  at(5990); await wait(600);
  assert.strictEqual(onDisk().f.w, true, 'seen to the end');
  fs.promises.writeFile = w;
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a raw channel of which nothing more came while it was paused is picked up as soon as what’s here has been shown', async () => {
  const r = await playing(), v = r.video;
  r.p._bindVideo(v);
  r.p.mts = {}; v.buffered = { length: 1, start: () => 0, end: () => 60 };
  r.p._bufEnd = 60; r.p._bufAt = r.clock() - 2000;
  v.fire('waiting'); await r.run(1000);
  assert.strictEqual(r.loads.length, 0); // (only slow: it was still coming a moment ago)
  r.p._stallAt = 0; r.p._bufAt = r.clock() - 50000;
  v.fire('waiting'); await r.run(3000);
  assert.strictEqual(r.loads.length, 1);
  assert.ok(r.p.started);
});

test('a device that was playing and is gone without a word: no longer counted as watching after two minutes', () => {
  const { Hub } = require('../lib/social'), hub = new Hub(), t = 1e12, min = 60e3;
  const c = (id, o) => { const x = { id, playing: { k: 'f' }, ...o }; hub.conns.add(x); return x; };
  c('plays', { answers: t - 50e3 }); c('gone', { answers: t - 3 * min }); c('asks', { answers: t - 3 * min });
  c('looks around', { answers: t - 9 * min, playing: null }); c('an older page', {}); c('tiles', { answers: t - 3 * min, playing: null, multi: [{ k: 'x' }] });
  assert.deepStrictEqual(hub.lost(t, (id) => (id === 'asks' ? t - 20e3 : undefined)).map((x) => x.id), ['gone', 'tiles']);
  const js = read('web/js/realtime.js');
  assert.match(js, /'ka'[^\n]*S\.nowPlaying[^\n]*\/api\/presence\/here/);
});

test('a channel with several copies that breaks off is moved to another and plays there: not paused, as if somebody had', async () => {
  const many = { k: 'c9', t: 'live', n: 'Sports', u: 'http://p/9.ts', a: [{ u: 'http://q/9.ts' }, { u: 'http://r/9.ts' }] };
  let bad = null;
  const r = rig({ api: (u, b) => (/sources/.test(u) ? { sources: [{ alt: -1 }, { alt: 0 }, { alt: 1 }] } : /race/.test(u) ? { order: [{ alt: 0, ok: true, ms: 50 }, { alt: 1, ok: true, ms: 90 }] } : answers(u, b)),
    play: (p, v) => { if (p.alt === bad) { v.error = { code: 2 }; v.fire('error'); } else { v.paused = false; v.readyState = 4; v.error = null; v.fire('playing'); } } }), v = r.video;
  v.pause = function () { this.paused = true; };
  r.p.load(many, {}); await r.run(40000);
  assert.ok(r.p.started);
  r.p._fatal(new Error('The stream ended.')); await r.run(8000); // (picked up once…)
  assert.ok(r.p.started); bad = r.p.alt;
  r.p._fatal(new Error('The stream ended.')); await r.run(60000); // (…and gone again)
  assert.ok(r.p.started && r.p.alt !== bad, 'on another copy');
  assert.strictEqual(v.paused, false);
});

test('pages left open: today’s guide after midnight, channels side by side that come back, places that aren’t kept for ever', () => {
  const guide = read('web/js/guide.js'), mv = read('web/js/multiview.js'), ui = read('web/js/ui.js');
  assert.match(guide, /setInterval\(function \(\) \{ if \(!dayOver\(\)\) placeNow\(\); \}, 30000\)/);
  assert.match(mv, /revive\(true\)/); // (one that had gone: tried again by itself)
  assert.strictEqual((mv.match(/V\.freeTs\(t\.mts\)/g) || []).length, 2, 'both ways a tile lets go of mpegts.js');
  const trim = new Function('V', slice(ui, 'function trimPlaces()', '\n}') + '\n} trimPlaces();'), R = { place: {}, scroll: {}, stack: ['#/a1', '#/a2'], current: '#/a3' };
  for (let i = 0; i < 400; i++) { R.place['#/a' + i] = {}; R.scroll['#/a' + i] = i; }
  trim({ router: R });
  assert.deepStrictEqual([Object.keys(R.place), R.scroll], [['#/a1', '#/a2', '#/a3'], { '#/a1': 1, '#/a2': 2, '#/a3': 3 }]);
});

test('somebody watching on one device: its other devices hear that one line, not all of the profile again every minute', async () => {
  const { UserData } = require('../lib/userdata');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'soak-')), u = new UserData(dir);
  // Two tablets on one profile, at the same time: two lines, not two more a minute.
  for (let i = 0; i < 30; i++) { u.played('p', { k: 'a', s: 60, t: 'movie' }); u.played('p', { k: 'b', s: 60, t: 'movie' }); }
  assert.deepStrictEqual(u.of('p').data.history.map((h) => [h.k, h.s]), [['b', 1800], ['a', 1800]]);
  u.of('p').readFailed = true; clearTimeout(u.of('p')._timer); fs.rmSync(dir, { recursive: true, force: true });
  // The page.
  let es = null; const asked = [], said = [], now = Date.now();
  const V = { debounce: (f) => f, device: { id: 'd', name: 'TV' }, emit: (n, d) => said.push(n + ' ' + d), api: (x) => { asked.push(x); return Promise.resolve({ data: { prefs: {} } }); }, net: { up() {}, down() {} }, pref: () => undefined, $: () => null, on() {}, ls: {} };
  const S = { profile: { id: 'p' }, data: { history: [{ k: 'x', at: now - 9e6, s: 5 }, { k: 'f', at: now - 60e3, s: 120 }], prefs: {} } };
  function EventSource() { es = this; this.l = {}; this.addEventListener = (n, f) => { this.l[n] = f; }; this.close = () => {}; }
  const src2 = read('web/js/realtime.js');
  vm.runInNewContext(src2.slice(0, src2.indexOf('\nV.refreshMe = ')) + '\nV.refreshMe = function () { return V.api("/api/me"); };', { V, S, EventSource, window: { EventSource, addEventListener() {} }, document: { body: { dataset: {} } }, setInterval() {}, setTimeout() {}, clearTimeout() {}, Date, JSON, Math, Promise, encodeURIComponent });
  V.rt.connect(); asked.length = 0;
  es.l.data({ data: JSON.stringify({ field: 'history', h: { k: 'f', at: now, s: 180 } }) });
  assert.deepStrictEqual([S.data.history.map((h) => [h.k, h.s]), asked], [[['f', 180], ['x', 5]], []]);
  assert.ok(said.includes('data history'));
  es.l.data({ data: JSON.stringify({ field: 'list' }) });
  assert.deepStrictEqual(asked, ['/api/me']);
});

test('a raw channel that comes in lots of ten seconds: enough kept to go on with, and not taken for one that has stopped', () => {
  const evs = {}, V = { ls: { get: (k, d) => d }, on: (n, f) => { evs[n] = f; }, pref: () => 10, $: () => null };
  vm.runInNewContext(read('web/js/tune.js'), { V, setInterval() {}, Math, Date, Object });
  const mc = { liveBufferLatencyMaxLatency: 14, liveBufferLatencyMinRemain: 8 }, p = { started: true, vod: false, it: { k: 'c' }, alt: -1, token: 1, mts: { _config: mc }, video: {} };
  let t = 1e12, end = 14; p.video.buffered = { get length() { return 1; }, end: () => end };
  const secs = (n, each) => { for (let i = 1; i <= n; i++) { t += 1000; each(i); V.tune.rhythm(p, t); } };
  secs(60, () => { end += 1; }); // (one that comes as it's shown)
  assert.deepStrictEqual([mc.liveBufferLatencyMinRemain, mc.liveBufferLatencyMaxLatency], [8, 14]);
  secs(30, (i) => { if (i % 10 === 0) end += 10; });
  assert.ok(mc.liveBufferLatencyMinRemain >= 11 && mc.liveBufferLatencyMaxLatency >= 22, JSON.stringify(mc));
  assert.ok(p._lot >= 9);
  p.token = 2; secs(5, () => { end += 1; }); // (connected to again: still known)
  assert.ok(mc.liveBufferLatencyMinRemain >= 11);
  secs(1, () => { t += 600e3; }); // (out of sight for ten minutes, the clock with it: no lot of ten minutes)
  secs(20, () => { end += 1; });
  assert.ok(mc.liveBufferLatencyMinRemain <= 12);
  p.it = { k: 'other' }; secs(5, () => { end += 1; });
  assert.strictEqual(mc.liveBufferLatencyMinRemain, 8);
});
