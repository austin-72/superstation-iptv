'use strict';
// 3.4.0: openings found while an episode plays (no connection of their own), recordings, downloads.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync } = require('child_process');
const { Markers } = require('../lib/markers');
const ROOT = path.join(__dirname, '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'd34i-'));
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const until = async (f, ms = 20000) => { const t = Date.now(); for (;;) { const r = await f(); if (r) return r; if (Date.now() - t > ms) return null; await wait(40); } };
/** Its file isn't written any more (its folder is taken away). */
const shut = (x) => { clearTimeout(x.store._timer); x.store.save = x.store.flush = () => {}; };
/** Waits for work whose own timers don't keep the process going. */
const stay = async (p) => { const t = setInterval(() => {}, 500); try { return await p; } finally { clearInterval(t); } };
const hasFF = spawnSync('ffmpeg', ['-version']).status === 0;
const ff = (a) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...a]); assert.strictEqual(r.status, 0, String(r.stderr)); };

// ---- episodes with sound of their own, the same opening after a cold open of another length, and the same credits
const SR = 8000;
const rng = (seed) => { let a = [...String(seed)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261); return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
/** Notes, several at a time, by chance. */
function music(seed, secs) {
  const r = rng(seed), out = new Float32Array(Math.round(secs * SR));
  for (let t = 0; t < secs; t += 0.12 + r() * 0.2) {
    const f = 200 * Math.pow(2, r() * 3.3), d = 0.2 + r() * 0.5, a = 0.1 + r() * 0.15, s0 = Math.round(t * SR), n = Math.min(Math.round(d * SR), out.length - s0), w = 2 * Math.PI * f / SR;
    for (let i = 0; i < n; i++) out[s0 + i] += a * Math.exp(-3 * i / n) * (Math.sin(w * i) + 0.4 * Math.sin(2 * w * i));
  }
  return out;
}
const OPEN = { a: music('opening', 40), b: music('another opening', 30) }, END = music('the end', 30);
function episode(file, { n, secs = 300, cold = 20, open = 'a', credits = true, tail = 0, seed = 's' }) {
  const own = music(seed + n, secs), pcm = Int16Array.from(own, (x) => Math.max(-1, Math.min(1, x)) * 20000);
  const put = (m, at) => { const s0 = Math.round(at * SR); for (let i = 0; i < m.length && s0 + i < pcm.length; i++) pcm[s0 + i] = Math.max(-1, Math.min(1, m[i])) * 20000; };
  if (open) put(OPEN[open], cold);
  if (credits) put(END, secs - 30 - tail);
  if (/\.wav$/.test(file)) {
    const h = Buffer.alloc(44), b = Buffer.from(pcm.buffer);
    h.write('RIFF', 0); h.writeUInt32LE(36 + b.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(b.length, 40);
    fs.writeFileSync(file, Buffer.concat([h, b]));
    return file;
  }
  fs.writeFileSync(file + '.pcm', Buffer.from(pcm.buffer));
  ff(['-f', 's16le', '-ar', String(SR), '-ac', '1', '-i', file + '.pcm', '-f', 'lavfi', '-i', `color=size=32x32:rate=2:duration=${secs}`, '-map', '1:v', '-map', '0:a', '-c:v', 'mpeg4', '-g', '4', '-c:a', 'aac', '-aac_coder', 'fast', '-ar', '16000', '-b:a', '48k', file]);
  fs.unlinkSync(file + '.pcm');
  return file;
}
/** What lib/media.js pieces() says of a conversion that makes its pieces little by little. */
function converted(dir, file, { from = 0, every = 30 } = {}) {
  const d = path.join(dir, path.basename(file) + '-' + from); fs.mkdirSync(d);
  ff([...(from ? ['-ss', String(from)] : []), '-i', file, '-c', 'copy', '-f', 'hls', '-hls_time', '4', '-hls_list_size', '0', '-hls_segment_filename', path.join(d, 'seg%05d.ts'), path.join(d, 'i.m3u8')]);
  const segs = []; let at = from, l = 0;
  for (const x of fs.readFileSync(path.join(d, 'i.m3u8'), 'utf8').split('\n')) { const m = /^#EXTINF:([\d.]+)/.exec(x); if (m) l = +m[1]; else if (/^seg/.test(x)) { segs.push({ file: path.join(d, x), at, d: l }); at += l; } }
  let n = 2;
  const c = { asked: 0, left: false, upTo: () => (n ? segs[Math.min(n, segs.length) - 1].at + 4 : 0), pieces: async () => { c.asked++; if (c.left) return null; n = Math.min(segs.length, n + every); return { segs: segs.slice(0, n), init: '', ended: n >= segs.length }; } };
  return c;
}
function house(dir, eps, sound, over = {}) {
  const list = eps.map((e) => ({ t: 'episode', sk: 'S', s: 1, src: 'L', n: 'E' + e.e, show: 'The Lighthouse', alts: [], ...e }));
  const told = [], read = [];
  const m = new Markers({ dataDir: dir, catalog: { get: (k) => list.find((e) => e.k === k), shows: new Map([['S', list.map((e) => e.k)]]), extra: new Map() }, media: { available: true, ffmpegBin: 'ffmpeg', ffprobeBin: 'ffprobe' },
    inputOf: (e) => { read.push(e.k); return { input: '/nowhere/' + e.k, headers: {} }; }, allowed: () => false, soundOf: (e, alt) => sound(e, alt), onFound: (k) => told.push(k), ...over });
  m.everyMs = 30;
  return Object.assign(m, { told, read });
}
const near = (x, a, b, by = 1.2) => !!x && Math.abs(x.start - a) < by && Math.abs(x.end - b) < by;
const say = (x) => JSON.stringify(x);

test('an account of one connection: the second episode’s opening is found as it plays, and from then on a dozen seconds are enough', { skip: !hasFF }, async () => {
  const dir = tmp(), colds = [20, 50, 5, 33], conv = {};
  for (let i = 1; i <= 4; i++) conv['e' + i] = converted(dir, episode(path.join(dir, i + '.mkv'), { n: i, cold: colds[i - 1], secs: 300 + i * 4 }), { every: i === 3 ? 2 : 30 });
  const m = house(dir, [1, 2, 3, 4].map((e) => ({ k: 'e' + e, e })), (e) => ({ input: 'x', way: 'pieces', dur: 300 + e.e * 4, pieces: conv[e.k].pieces }));
  const play = async (k) => { m.want(k, -1, { owner: 'p' }); const j = [...m.listening.values()][0]; if (j) await stay(j.done); };
  await play('e1');
  assert.strictEqual(m.get('e1').intro, null, 'nothing to compare the first with');
  await play('e2');
  assert.ok(near(m.get('e2').intro, 50, 90), say(m.get('e2')));
  assert.ok(near(m.get('e2').credits, 278, 308), say(m.get('e2')));
  assert.ok(near(m.get('e1').intro, 20, 60) && near(m.get('e1').credits, 274, 304), 'and in the first, for whoever sees it again: ' + say(m.get('e1')));
  assert.ok(m.told.includes('e2'));
  // The third: known before its opening is over.
  let upTo = 0; m.onFound = () => { if (!upTo) upTo = conv.e3.upTo(); };
  m.want('e3', -1, { owner: 'p' });
  await until(() => m.get('e3').intro);
  assert.ok(near(m.get('e3').intro, 5, 45), say(m.get('e3')));
  assert.ok(upTo > 0 && upTo <= 42, 'heard so far: ' + upTo);
  await stay([...m.listening.values()][0].done);
  assert.ok(near(m.get('e3').credits, 282, 312), say(m.get('e3')));
  // After a restart.
  const m2 = house(dir, [4].map((e) => ({ k: 'e' + e, e })), (e) => ({ input: 'x', way: 'pieces', dur: 316, pieces: conv[e.k].pieces }));
  m2.want('e4', -1, { owner: 'p' }); await stay([...m2.listening.values()][0].done);
  assert.ok(near(m2.get('e4').intro, 33, 73), say(m2.get('e4')));
  assert.deepStrictEqual([m.read, m2.read], [[], []], 'nothing read from the provider');
  shut(m); shut(m2); fs.rmSync(dir, { recursive: true, force: true });
});

/** Files on this server: listened to as they are. */
function files(dir, eps, over) {
  const list = eps.map((e) => ({ k: 'e' + e.s + '-' + e.e, s: 1, secs: 240, ...e }));
  for (const e of list) episode(path.join(dir, e.k + '.wav'), { n: e.same || e.k, ...e });
  const m = house(dir, list.map(({ k, s, e }) => ({ k, s, e, alts: [{ l: 'M' }] })), (e, alt) => {
    const x = list.find((y) => y.k === e.k), other = alt === 0 && x.other;
    return { input: path.join(dir, other ? x.k + '-m.wav' : x.k + '.wav'), headers: {}, way: 'file', dur: other ? x.other.secs : x.secs };
  }, over);
  for (const e of list) if (e.other) episode(path.join(dir, e.k + '-m.wav'), { n: e.k, ...e, ...e.other });
  m.play = async (k, alt = -1) => { m.want(k, alt, { owner: 'p' }); const j = [...m.listening.values()][0]; if (j) await stay(j.done); if (j && j.error) assert.fail(j.error); return m.get(k, { l: alt < 0 ? 'L' : 'M', dur: m.soundOf(m.catalog.get(k), alt).dur }); };
  m.over = () => { shut(m); fs.rmSync(dir, { recursive: true, force: true }); };
  return m;
}
test('a new season’s first episode, a series whose opening changes, and one without any', { skip: !hasFF }, async () => {
  const m = files(tmp(), [{ s: 1, e: 1, cold: 12 }, { s: 1, e: 2, cold: 40 }, { s: 2, e: 1, cold: 61 }, { s: 2, e: 2, open: '', credits: false }, { s: 2, e: 3, open: 'b', cold: 25 }, { s: 2, e: 4, open: 'b', cold: 44 }, { s: 2, e: 5, cold: 10 }]);
  await m.play('e1-1'); assert.ok(near((await m.play('e1-2')).intro, 40, 80));
  const first = await m.play('e2-1');
  assert.ok(near(first.intro, 61, 101), 'known from the season before: ' + say(first)); assert.ok(near(first.credits, 210, 240), say(first));
  const none = await m.play('e2-2');
  assert.strictEqual(none.intro, null, say(none)); assert.strictEqual(none.credits, null);
  assert.strictEqual((await m.play('e2-3')).intro, null);
  const other = await m.play('e2-4');
  assert.ok(near(other.intro, 44, 74), 'the new opening: ' + say(other)); assert.ok(near(m.get('e2-3').intro, 25, 55), say(m.get('e2-3')));
  assert.ok(near((await m.play('e2-5')).intro, 10, 50), 'and the old one, once more');
  m.over();
});
test('another provider’s copy, with a longer logo before it: heard there too, and not skipped by the other’s times before', { skip: !hasFF }, async () => {
  const m = files(tmp(), [{ s: 1, e: 1, cold: 12 }, { s: 1, e: 2, cold: 40, other: { cold: 58, secs: 262 } }]);
  await m.play('e1-1'); await m.play('e1-2');
  const before = m.get('e1-2', { l: 'M', dur: 262 });
  assert.strictEqual(before.intro, null, 'not known yet where it is in that one'); assert.ok(before.credits.dur === 240, 'its credits by the end: ' + say(before));
  assert.ok(near(m.get('e1-2', { l: 'M', dur: 241 }).intro, 40, 80), 'as long: the same file');
  assert.ok(near((await m.play('e1-2', 0)).intro, 58, 98)); assert.ok(near(m.get('e1-2', { l: 'L', dur: 240 }).intro, 40, 80), 'each its own');
  m.over();
});
test('marked by hand in one episode: found by its sound in the others, wherever it is there', { skip: !hasFF }, async () => {
  const m = files(tmp(), [{ s: 1, e: 1, cold: 12 }, { s: 1, e: 2, cold: 40 }, { s: 1, e: 3, open: '' }]);
  await m.play('e1-1');
  m.set('e1-1', 'intro', 12, 52, { season: true, by: 'p', dur: 240 });
  assert.ok(near(m.get('e1-2').intro, 12, 52), 'until it’s heard, as before');
  assert.ok(near((await m.play('e1-2')).intro, 40, 80), say(m.get('e1-2')));
  assert.strictEqual((await m.play('e1-3')).intro, null, 'all of it heard, and it isn’t there: no button in the middle of a scene');
  assert.ok(near((await m.play('e1-1')).intro, 12, 52, 0.01), 'its own stay as they were set');
  // Found wrong before, and put right in one that isn't listened to any more: the same.
  m._heard = []; m.sounds.get('S:1').intro = []; m.set('e1-1', 'intro', 20, 52, { season: true, by: 'p', dur: 240 });
  assert.ok(await until(() => m.sounds.get('S:1').intro.length === 1 && m.sounds.get('S:1').intro[0].hand, 5000)); m._told.clear();
  assert.ok(near((await m.play('e1-2')).intro, 48, 80), say(m.get('e1-2')));
  // Taken off for the whole season: not found again by itself.
  m.set('e1-2', 'intro', null, null, { season: true });
  m._told.clear();
  assert.strictEqual((await m.play('e1-2')).intro, null); assert.strictEqual((await m.play('e1-1')).intro.start, 20);
  m.over();
});
test('the same file under two episodes has no opening found in it', { skip: !hasFF }, async () => {
  const m = files(tmp(), [{ s: 1, e: 1, same: 'x', open: '', credits: false }, { s: 1, e: 2, same: 'x', open: '', credits: false }]);
  await m.play('e1-1'); const r = await m.play('e1-2');
  assert.deepStrictEqual([r.intro, r.credits], [null, null], say(r));
  m.store.data.m.old = { intro: null, credits: { start: 840, end: 1320 }, src: 'audio' }; assert.strictEqual(m.get('old').credits, null, 'nor one that was, before');
  m.over();
});
test('with connections to spare: three episodes are read, and only where the titles nearly always are; then only the one that’s watched', { skip: !hasFF }, async () => {
  const { IntroDetector } = require('../lib/intro');
  const dir = tmp(), secs = 1000, eps = [1, 2, 3, 4, 5].map((e) => ({ e, cold: [30, 62, 8, 300, 45][e - 1] }));
  for (const x of eps) episode(path.join(dir, x.e + '.wav'), { n: 'r' + x.e, secs, cold: x.cold });
  let heard = 0;
  const m = house(dir, eps.map(({ e }) => ({ k: 'e' + e, e })), () => null, { allowed: () => true });
  m.inputOf = (e) => { m.read.push(e.k); return { input: path.join(dir, e.e + '.wav'), headers: {} }; };
  m.soundOf = (e) => ({ input: path.join(dir, e.e + '.wav'), headers: {}, dur: secs }); // (direct from the provider: no way of its own)
  const real = IntroDetector.prototype.fingerprint;
  IntroDetector.prototype.fingerprint = function (i, o) { heard += o.duration; return real.call(this, i, o); };
  try {
    m.want('e1'); await stay(m.queue);
    assert.deepStrictEqual(m.read, ['e1', 'e2', 'e3']);
    assert.ok(near(m.get('e1').intro, 30, 70) && near(m.get('e2').intro, 62, 102) && near(m.get('e3').credits, 970, 1000), say([m.get('e1'), m.get('e2'), m.get('e3')]));
    assert.ok(heard <= 3 * (240 + 200) + 5, 'seconds read: ' + heard);
    if (m.listening) {
      heard = 0; m.read.length = 0;
      m.want('e4', -1, { owner: 'p' }); await stay([...m.listening.values()][0].done);
      assert.ok(near(m.get('e4').intro, 300, 340) && near(m.get('e4').credits, 970, 1000), 'five minutes in, known by its sound: ' + say(m.get('e4')));
      assert.ok(heard < 700, 'seconds read: ' + heard); assert.deepStrictEqual(m.read, []);
    }
  } finally { IntroDetector.prototype.fingerprint = real; shut(m); fs.rmSync(dir, { recursive: true, force: true }); }
});
test('what a file’s own chapters say is used without reading anything, in a film too; an episode that can’t be read isn’t asked for every half hour', async () => {
  const dir = tmp(), m = house(dir, [{ k: 'e1', e: 1 }, { k: 'e2', e: 2 }, { k: 'e3', e: 3 }, { k: 'e4', e: 4 }, { k: 'e5', e: 5 }, { k: 'f', e: 0, t: 'movie', sk: '' }], (e) => ({ input: 'x', dur: 3000, chapters: [{ start: 0, end: 50, title: 'Recap' }, { start: 50, end: 95, title: 'Intro' }, { start: 95, end: 2900, title: 'Part 1' }, { start: 2900, end: 3000, title: 'End credits' }] }));
  m.want('e1'); m.want('f');
  assert.deepStrictEqual(m.get('e1'), { intro: { start: 50, end: 95 }, credits: { start: 2900, end: 3000 }, src: 'chapters' });
  assert.deepStrictEqual(m.get('f').credits, { start: 2900, end: 3000 }); assert.strictEqual(m.get('f').intro, null, 'a film has no titles to skip by that name');
  m.soundOf = () => ({ input: 'x', dur: 3000, chapters: [{ start: 0, end: 600, title: 'Opening' }, { start: 600, end: 2400, title: 'Middle' }, { start: 2400, end: 3000, title: 'Ending' }] }); m.store.data.m = {}; m.want('f'); assert.strictEqual(m.get('f').credits, null, 'its last scene isn’t its credits'); m.soundOf = () => null;
  assert.deepStrictEqual(m.recaps.get('e1'), { start: 0, end: 50 }); assert.ok(!m.recaps.has('f'));
  const { recapOf } = require('../lib/intro'); assert.deepStrictEqual([recapOf([{ start: 0, end: 40, title: 'Previously on The Lighthouse' }], 3000), recapOf([{ start: 2900, end: 2960, title: 'Recap' }], 3000), recapOf([{ start: 0, end: 900, title: 'Recap' }], 3000)], [{ start: 0, end: 40 }, null, null]);
  const asked = [];
  m.allowed = () => true;
  m._detector = { detectSeason: async (x) => { asked.push(x.map((y) => y.id).join()); return x.map((y) => (y.id === 'e3' ? { id: y.id, error: 'ffprobe timed out' } : { id: y.id, intro: null, credits: null, source: 'none' })); } };
  m.store.data.m = {}; m.soundOf = () => null;
  m.want('e2'); await stay(m.queue);
  assert.deepStrictEqual(asked, ['e1,e2,e3']);
  const later = (min) => { m.store.data.seasons['S:1'].failed -= min * 60e3; m.want('e3'); return m.queue; };
  m.want('e3'); await stay(m.queue); assert.strictEqual(asked[1], 'e2,e3,e4');
  m.want('e3'); await stay(m.queue); assert.strictEqual(asked.length, 2, 'not at once');
  await later(31); assert.strictEqual(asked.length, 3, 'the first time: half an hour');
  await later(31); assert.strictEqual(asked.length, 3, 'then longer'); await later(100); assert.strictEqual(asked.length, 4);
  m.store.data.seasons['S:1'].failed = 0; m.want('e5'); await stay(m.queue);
  assert.strictEqual(asked[4], 'e2,e4,e5', 'and another in its place for the next episode');
  shut(m); fs.rmSync(dir, { recursive: true, force: true });
});
test('a scene after the credits: skipped to, not past; and the Up next card waits for its end', () => {
  const vm = require('vm'), watch = fs.readFileSync(path.join(ROOT, 'web/js/watch.js'), 'utf8');
  const src = watch.slice(watch.indexOf('V.watchTick = function'), watch.indexOf('/** What plays after this'));
  const run = (prefs, credits, t = 'episode', msrc = 'audio') => {
    const node = () => ({ hidden: true, dataset: {}, focus() {} }), up = node(), skip = node(), out = { to: [], next: 0, up, skip };
    const V = { t: (x) => x, icon: () => '', device: {}, watch: { it: { t }, skipped: {} }, player: { vod: true, host: {}, video: {}, el: { focus() {} }, markers: { credits, src: msrc }, seek: (x) => out.to.push(x) }, $: (s) => (s === '.vp-skip' ? skip : up), pref: (k) => prefs[k], upNext: () => (t === 'movie' ? null : { k: 'b' }), stillHere() {}, seenToEnd() {}, autoNext() { out.next++; }, showUpNext() { up.hidden = false; } };
    vm.runInNewContext(src, { V, document: {}, Math });
    return Object.assign(out, { tick: (p) => V.watchTick(p, 1500) });
  };
  let r = run({ autoSkipCredits: true }, { start: 1300, end: 1380 });
  r.tick(1301); assert.deepStrictEqual([r.to, r.next], [[1380], 0], 'to the scene');
  r.tick(1381); assert.strictEqual(r.up.hidden, true, 'no card over it'); r.tick(1476); assert.strictEqual(r.up.hidden, false);
  r = run({}, { start: 1300, end: 1380 });
  r.tick(1301); assert.strictEqual(r.up.hidden, false); r.tick(1390); assert.strictEqual(r.up.hidden, true); r.tick(1480); assert.strictEqual(r.up.hidden, false);
  r = run({ autoSkipCredits: true }, { start: 1400, end: 1490 });
  r.tick(1401); assert.deepStrictEqual([r.to, r.next], [[], 1], 'only a logo after them: on to the next one');
  // A film's credits, by its chapters: a button, not by itself (what's hidden in them isn't known).
  r = run({ autoSkipCredits: true }, { start: 1300, end: 1500 }, 'movie', 'chapters'); r.tick(1301); assert.deepStrictEqual([r.to, r.skip.hidden], [[], false]);
  r = run({ autoSkipCredits: true }, { start: 1300, end: 1500 }, 'movie', 'manual'); r.tick(1301); assert.deepStrictEqual(r.to, [1500]);
});

// ---------------------------------------------------------------- downloads
const http = require('http'), vm = require('vm');
test('a download that’s converted: the provider is done with long before the phone is, it goes on from where it broke off, and a second tablet gets the same file', { skip: process.platform === 'win32' }, async (t) => {
  const { Spool } = require('../lib/download-spool'), { Media } = require('../lib/media');
  const dir = tmp(), bin = path.join(dir, 'ffmpeg'), runs = path.join(dir, 'runs'), N = 12e6;
  fs.writeFileSync(path.join(dir, 'film'), Buffer.alloc(N, 'abcdefghij'));
  fs.writeFileSync(bin, `#!/bin/sh\necho x >> ${runs}\necho out_time_us=60000000 >&2\ncat ${dir}/film\n[ -f ${dir}/bad ] && { echo "Connection reset" >&2; exit 1; }\nexit 0\n`, { mode: 0o755 });
  const m = Object.assign(Object.create(Media.prototype), { available: true, cfg: {}, getSettings: () => ({}), encoders: new Set(), filters: new Set(), ffmpegBin: bin, tmpDir: dir, room: async () => 1e12 });
  const sp = new Spool({ media: m }); let over = 0;
  const start = () => sp.start('k', { dur: 1200, make: (out, more) => m.mp4('film.mkv', { transcode: false, ...more }, null, out), over: () => over++ });
  const srv = http.createServer(async (req, res) => { const u = new URL(req.url, 'http://x'); const j = sp.find('k') || await start(); sp.send(j, req, res, { at: +u.searchParams.get('at') || 0, tag: u.searchParams.get('tag') || '', headers: { 'Content-Type': 'video/mp4' } }); });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  t.after(() => { sp.stopAll(); clearInterval(sp.timer); srv.close(); srv.closeAllConnections(); setTimeout(() => fs.rmSync(dir, { recursive: true, force: true }), 700); });
  /** stop: hangs up after so many bytes; slow: takes no more than what's asked for until go() */
  const get = (q, { stop = 0, headers = {} } = {}) => new Promise((ok, no) => http.get({ port: srv.address().port, path: '/?' + q, agent: false, headers }, (r) => { const c = []; let n = 0; r.on('data', (d) => { c.push(d); n += d.length; if (stop && n >= stop) { r.destroy(); ok({ r, b: Buffer.concat(c) }); } }).on('end', () => ok({ r, b: Buffer.concat(c), whole: r.complete })).on('error', () => ok({ r, b: Buffer.concat(c), whole: false })); }).on('error', no));
  const a = await get('', { stop: 1e6 });
  assert.ok(a.r.headers.etag && a.r.headers['accept-ranges'], 'a browser’s own download can go on with it');
  assert.ok(await until(() => over === 1), 'the provider’s connection is free: nobody had it whole yet');
  const tag = a.r.headers['x-tag']; assert.strictEqual(a.r.headers['x-from'], '0');
  const b = await get(`at=${a.b.length}&tag=${tag}`);
  assert.strictEqual(b.r.headers['x-from'], String(a.b.length)); assert.ok(Buffer.concat([a.b, b.b]).equals(fs.readFileSync(path.join(dir, 'film'))), 'nothing twice, nothing missing');
  const c = await get(''); assert.deepStrictEqual([c.b.length, c.r.headers['content-length']], [N, String(N)]);
  const other = await get('at=5000&tag=gone'); assert.strictEqual(other.b.length, N, 'another file than the one it has: from the beginning');
  const br = await get('', { headers: { range: 'bytes=7000000-', 'if-range': c.r.headers.etag } }); assert.deepStrictEqual([br.r.statusCode, br.b.length, br.r.headers['content-range']], [206, N - 7e6, `bytes 7000000-${N - 1}/${N}`], 'a browser’s own downloads too');
  assert.strictEqual(fs.readFileSync(runs, 'utf8').length, 2, 'made once');
  // Nobody came back for it, or it was fetched: it goes. One that failed half-way isn't a whole film.
  const j = sp.find('k'); assert.ok(await until(() => !j.readers)); await sp.reap(Date.now() + 11 * 60e3); assert.strictEqual(sp.find('k'), null); assert.ok(await until(() => !fs.existsSync(j.dir), 3000));
  fs.writeFileSync(path.join(dir, 'bad'), '1');
  assert.strictEqual((await get('')).whole, false);
  // Without the room for it: as it's converted.
  m.room = async () => 1.9e9; assert.strictEqual(await start(), null);
});
test('a download on a phone: what’s here stays when the line goes, and the rest is asked for', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'web/js/downloads.js'), 'utf8'), N = 9e6;
  const disk = {}, asked = [], timers = [], saved = {};
  let cutAt = 5e6, V = null;
  const handle = (n) => ({ getSize: () => (disk[n] || []).length, truncate(x) { disk[n] = (disk[n] || Buffer.alloc(0)).subarray(0, x); }, write(b, o) { const d = disk[n] || Buffer.alloc(0), at = o.at, all = Buffer.alloc(Math.max(d.length, at + b.length)); d.copy(all); Buffer.from(b).copy(all, at); disk[n] = all; return b.length; }, flush() {}, close() {} });
  const storage = { getDirectory: async () => ({ getFileHandle: async (n) => ({ createSyncAccessHandle: async () => handle(n), getFile: async () => ({ size: (disk[n] || []).length }) }), removeEntry: async (n) => { delete disk[n]; } }) };
  class Worker { constructor(u) { const me = this, c = vm.createContext({ navigator: { storage }, Promise, Uint8Array, Error, String, postMessage: (d) => setImmediate(() => me.onmessage && me.onmessage({ data: d })) }); vm.runInContext(u, c); this.c = c; } postMessage(d) { setImmediate(() => this.c.onmessage({ data: d })); } terminate() {} }
  class Blob { constructor(p) { this.p = p; } }
  const film = Buffer.alloc(N, '0123456789abc');
  const fetch = async (u) => {
    asked.push(u); const q = new URL(u, 'http://x').searchParams, at = q.get('tag') === 'T' ? +q.get('at') : 0; let p = at;
    return { ok: true, status: 200, headers: { get: (h) => ({ 'Content-Length': String(N - at), 'X-From': String(at), 'X-Tag': 'T', 'X-Duration': '1200' }[h] || null) }, body: { getReader: () => ({ cancel: async () => {}, read: async () => { if (p >= N) return { done: true }; if (cutAt && p >= cutAt) { cutAt = 0; throw new TypeError('network error'); } const v = new Uint8Array(film.subarray(p, p + 65536 * 4)); p += v.length; return { value: v }; } }) } };
  };
  const load = () => {
    V = { t: (s, o) => s.replace(/\{(\w+)\}/g, (m, k) => (o && o[k]) || m), en: (s) => s, tm: (s) => s, on() {}, emit() {}, ls: { get: (k, d) => d, set() {}, del() {} }, said: [], toast: (m) => V.said.push(m), showOf: () => null, icon: () => '', esc: (s) => s, lang2: (x) => x, subRank: () => 0, pref: (k) => ({ subLang: 'fr' }[k]),
      idb: { set: (k, r) => { saved[k] = JSON.parse(JSON.stringify(r)); }, all: async () => Object.values(saved), get: async () => null, del() {} }, api: async (p) => (/extras/.test(p) ? (asked.push(p), { subs: [{ lang: 'fre', title: '', vtt: 'WEBVTT' }], marks: { intro: { start: 1, end: 30 }, credits: null } }) : { free: true }), fmtSize: String, guessKind: () => 'native', $: () => null, $$: () => [], router: { go() {} }, progressOf: () => null, route() {}, device: {} };
    const ctx = vm.createContext({ V, S: { settings: { allowDownloads: true, routing: 'server' }, profile: { id: 'p' } }, window: { isSecureContext: true, FileSystemFileHandle: class {}, Worker, Blob, URL: {} }, FileSystemFileHandle: class {}, Worker, Blob, URL: { createObjectURL: (b) => b.p[0], revokeObjectURL() {} }, navigator: { storage }, document: { addEventListener() {}, createElement: () => ({}) }, fetch, AbortController, Uint8Array, Promise, Date, Math, JSON, Map, Object, Number, Array, String, encodeURIComponent, console, setInterval: () => 0, clearInterval() {}, clearTimeout() {}, setTimeout: (f) => { timers.push(f); return timers.length; } });
    vm.runInContext(src, ctx);
  };
  load();
  const rec = () => V.downloads.list()[0];
  assert.strictEqual(V.downloads.canStore(), true, 'an iPhone of before iOS 26 writes there through a worker');
  V.downloads.start({ k: 'f', t: 'movie', n: 'Film', u: '' }, { quality: 0, quiet: true });
  assert.ok(await until(() => rec().status === 'queued' && rec().tries === 1), say(rec()));
  assert.ok(rec().kept >= 3e6 && rec().bytes === rec().kept, say(rec()));
  // The app is closed there, and opened again.
  const kept = rec().kept;
  // (A season's others, waiting: in their order, after the one that's half here.)
  for (const e of [3, 1, 2]) saved['a' + (9 - e)] = { k: 'a' + (9 - e), t: 'episode', sk: 's', s: 1, e, n: 'E' + e, pid: 'p', status: 'queued', bytes: 0, at: Date.now() + e, quality: 0, u: '' };
  load(); V.ls.get = (k, d) => (k === 'dlPaused' ? 1 : d); await V.downloads.load(); V.ls.get = (k, d) => d;
  const first = []; const set = V.idb.set; V.idb.set = (k, r) => { if (r.status === 'downloading' && !first.includes(k)) first.push(k); set(k, r); }; V.downloads.pause(false);
  const all = () => V.downloads.list(), one = () => all().find((r) => r.k === 'f');
  for (let i = 0; i < 200 && !(all().length && all().every((r) => r.status === 'done')); i++) { all().forEach((r) => { r.till = 0; }); timers.splice(0).forEach((f) => f()); await wait(30); }
  assert.deepStrictEqual(first, ['f', 'a8', 'a7', 'a6']); assert.strictEqual(one().status, 'done', say(one()));
  assert.match(asked[1], new RegExp(`at=${kept}&tag=T`)); assert.strictEqual(asked.filter((x) => /download\/f/.test(x)).length, 2);
  assert.ok(disk['dl-f'].equals(film), 'the whole film, each byte in its place');
  assert.ok(await until(() => one().subs && one().subs.length), say(one()));
  assert.deepStrictEqual([one().subs[0].lang, one().marks.intro.end, one().tag, one().kept], ['fre', 30, undefined, undefined], 'its subtitles and intro with it');
  assert.ok(asked.some((x) => /extras\/f\?.*langs=fr/.test(x)));
});
test('a film saved on the server keeps its subtitles, as files beside it; some that can’t be copied out don’t cost the film', { skip: !hasFF }, async () => {
  const { ServerDownloads } = require('../lib/server-downloads'), { Held } = require('../lib/held'), { Media } = require('../lib/media'), { JsonFile } = require('../lib/store');
  const root = tmp(), dir = path.join(root, 'videos'), film = path.join(root, 'in.mkv'); fs.mkdirSync(dir);
  const srt = (n, w) => { const f = path.join(root, n + '.srt'); fs.writeFileSync(f, [1, 2, 3].map((i) => `${i}\n00:00:0${i},000 --> 00:00:0${i},900\n<i>${w}</i> & ${i} < 5\n`).join('\n')); return f; };
  ff(['-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=10:duration=6', '-f', 'lavfi', '-i', 'sine=duration=6', '-i', srt('a', 'Hello'), '-i', srt('b', 'Bonjour'), '-i', srt('c', 'Sign'), '-map', '0:v', '-map', '1:a', '-map', '2', '-map', '3', '-map', '4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-c:s', 'srt',
    '-metadata:s:s:0', 'language=eng', '-metadata:s:s:1', 'language=fre', '-metadata:s:s:2', 'language=eng', '-disposition:s:2', 'forced', film]);
  const media = new Media({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', hwaccel: '' }, root, () => ({ userAgent: 'x', transcodePreset: 'ultrafast' })); await media.detect(); await until(() => media.available && media.probeAvailable, 10000);
  const it = { k: 'a', t: 'movie', n: 'Trees', y: 2020 }, admin = { id: 'a', admin: true };
  const q = new ServerDownloads({ D: root, changed() {}, settings: () => ({}), accounts: { realProfile: () => admin }, lists: { all: () => [{ id: 'dest', type: 'folder', name: 'V', folders: [dir] }], refresh: async () => {} }, item: () => it, itemAsync: async () => it, copiesFor: () => [-1], inputOf: () => ({ input: film, headers: {} }), dlSpot: () => null, held: new Held({ used: () => 0 }), media });
  q.wake = () => {};
  await q.configure({ destinations: ['dest'], access: 'admin' });
  const m = path.join(dir, 'movies'), one = { destination: 'dest', keys: ['a'], height: 0 };
  await q.add(admin, one); await q.next();
  assert.strictEqual(q.data.jobs[0].state, 'done', q.data.jobs[0].error);
  assert.deepStrictEqual(fs.readdirSync(m).sort(), ['Trees (2020).en.forced.srt', 'Trees (2020).en.srt', 'Trees (2020).fr.srt', 'Trees (2020).mp4']);
  assert.match(fs.readFileSync(path.join(m, 'Trees (2020).fr.srt'), 'utf8'), /^1\n00:00:01,0\d\d --> 00:00:01,9\d\d\n<i>Bonjour<\/i> & 1 < 5\n/);
  // One that stops the conversion: made again without.
  for (const f of fs.readdirSync(m)) fs.unlinkSync(path.join(m, f));
  const real = media.mp4; let n = 0;
  media.mp4 = function (i, o, r, out) { n++; if (o.aside) return out.destroy(new Error('no')); return real.call(this, i, o, r, out); };
  await q.add(admin, one); await q.next(); await q.next();
  assert.deepStrictEqual([q.data.jobs.slice(-1)[0].state, n, fs.readdirSync(m)], ['done', 2, ['Trees (2020).mp4']]);
  JsonFile.flushAll(); shut(q); fs.rmSync(root, { recursive: true, force: true });
});

// ---------------------------------------------------------------- recordings
const { Dvr } = require('../lib/dvr');
const MIN = 60e3;
/** A recorder with a clock of its own, a channel that sends numbered packets, and a provider that allows one connection. */
function recorder({ limit = 1, programmes = () => [] } = {}) {
  const dir = tmp(), bin = path.join(dir, 'ff'), runs = path.join(dir, 'runs');
  fs.writeFileSync(runs, '');
  fs.writeFileSync(bin, `#!${process.execPath}\nconst fs=require('fs'),a=process.argv,to=a[a.length-1];if(a.includes('mp4'))process.exit(1);fs.appendFileSync(${JSON.stringify(runs)},'x');const out=to==='pipe:1'?process.stdout:fs.createWriteStream(to);let n=0;setInterval(()=>{const b=Buffer.alloc(188*50,1);for(let i=0;i<50;i++){b[i*188]=0x47;b.writeUInt32BE(n++,i*188+4)}out.write(b)},15);process.on('SIGINT',()=>{if(out===process.stdout)process.exit(0);out.end(()=>process.exit(0))});\n`, { mode: 0o755 });
  const c = { t: Date.now(), notes: [] }, x = {};
  const d = x.d = new Dvr(dir, {
    ffmpeg: () => ({ bin, available: true, netArgs: () => [] }), source: (k) => ({ input: 'http://x/' + k, headers: {}, list: 'L', name: k }), programmes: (k, a, b) => programmes(k).filter((p) => p.e > a && p.s < b), allowed: () => true,
    connFree: (k, id) => d.running().filter((r) => r.id !== id && !(d.rides && d.rides(r))).length < limit, limitOf: () => ({ list: 'L', limit }), notify: (pid, r, what) => c.notes.push(r.t + ' ' + what),
  }, { tick: 1e9 });
  d.now = () => c.t;
  return Object.assign(x, { c, runs: () => fs.readFileSync(runs, 'utf8').length, at: async (t) => { c.t = t; await d.tick(); await wait(120); }, over: () => { d.stop(); shut(d); fs.rm(dir, { recursive: true, force: true }, () => {}); },
    /** The packets of a recording, by number. */ packets: (r) => { const b = fs.readFileSync(r.file), out = []; for (let i = 0; i + 188 <= b.length; i += 188) { if (b[i] !== 0x47) return 'not whole at ' + i; out.push(b.readUInt32BE(i + 4)); } return out; } });
}
const inOrder = (l) => Array.isArray(l) && l.length > 100 && l.every((n, i) => !i || n === l[i - 1] + 1);
test('two programmes one after the other on a channel, and one that two people want: over one connection, each whole with its early and late minutes', { skip: process.platform === 'win32' }, async () => {
  const x = recorder(), { d, c } = x, s = c.t + 10 * MIN;
  const a = d.add('p', { k: 'c', s, e: s + 30 * MIN, t: 'First' }), b = d.add('p', { k: 'c', s: s + 30 * MIN, e: s + 60 * MIN, t: 'Second' }), b2 = d.add('q', { k: 'c', s: s + 30 * MIN, e: s + 60 * MIN, t: 'Second' });
  assert.strictEqual(d.clashes().size, 0, 'and nothing said about them not fitting');
  await x.at(s - 0.9 * MIN); assert.strictEqual(a.state, 'recording');
  await x.at(s + 29.2 * MIN); assert.deepStrictEqual([a.state, b.state, b2.state], ['recording', 'recording', 'recording'], 'the second’s early minute, while the first goes on');
  assert.strictEqual(d.running().filter((r) => !d.rides(r)).length, 1, 'one connection');
  await x.at(s + 31 * MIN); assert.strictEqual(a.state, 'recording', 'the first’s late minutes');
  await x.at(s + 32.1 * MIN); assert.ok(await until(() => a.state === 'done'), a.state + a.err);
  assert.deepStrictEqual([b.state, b2.state], ['recording', 'recording']); await wait(150);
  await x.at(s + 62.1 * MIN); assert.ok(await until(() => b.state === 'done' && b2.state === 'done'), say([b, b2]));
  const pa = x.packets(a), pb = x.packets(b);
  assert.ok(inOrder(pa) && inOrder(pb) && inOrder(x.packets(b2)), say([pa.slice ? pa.slice(0, 3) : pa, pb.slice ? pb.slice(0, 3) : pb]));
  assert.ok(pb[0] < pa[pa.length - 1] && pb[0] > pa[0], 'both have the minutes in between');
  assert.deepStrictEqual([x.runs(), a.drops + b.drops + b2.drops], [1, 0], 'asked of the provider once'); assert.ok(!d.procs.size);
  x.over();
});
test('asked for while the channel is being recorded already, for somebody else: it joins that, on an account of one', { skip: process.platform === 'win32' }, async () => {
  const x = recorder(), { d, c } = x, s = c.t;
  const a = d.add('p', { k: 'c', s, e: s + 30 * MIN, t: 'A Film' }); await until(() => a.state === 'recording'); await wait(150);
  const b = d.add('q', { k: 'c', s, e: s + 30 * MIN, t: 'A Film' }); await until(() => b.state === 'recording'); await wait(200);
  assert.deepStrictEqual([a.state, b.state, x.runs(), c.notes.filter((n) => /waiting/.test(n))], ['recording', 'recording', 1, []]);
  await x.at(s + 33 * MIN); assert.ok(await until(() => a.state === 'done' && b.state === 'done')); const pa = x.packets(a), pb = x.packets(b); assert.ok(inOrder(pa) && inOrder(pb) && pb[0] > pa[0]);
  x.over();
});
test('one stopped, deleted or dropped doesn’t take the other with it', { skip: process.platform === 'win32' }, async () => {
  const x = recorder(), { d, c } = x, s = c.t + 10 * MIN, one = (pid) => d.add(pid, { k: 'c', s, e: s + 30 * MIN, t: 'It' });
  const a = one('p'), b = one('q'), e = one('r');
  await x.at(s); assert.deepStrictEqual([a, b, e].map((r) => r.state), ['recording', 'recording', 'recording']);
  const f = path.join(d.dirOf(a), a.id + '.0.ts'); d.remove('p', a.id); assert.ok(await until(() => !fs.existsSync(f)));
  await wait(100); d.stopNow('q', b.id); assert.ok(await until(() => b.state === 'done')); assert.ok(inOrder(x.packets(b)));
  assert.strictEqual(e.state, 'recording'); assert.strictEqual(x.runs(), 1);
  // The stream drops: it goes on in a new piece, as ever.
  [...d.procs.values()][0].proc.kill('SIGKILL');
  assert.ok(await until(() => e.state === 'waiting')); assert.strictEqual(e.drops, 1);
  c.t += 5000; await d.tick(); assert.strictEqual(e.state, 'recording'); await wait(200);
  await x.at(s + 33 * MIN); assert.ok(await until(() => e.state === 'done'), e.state + e.err); assert.ok(x.packets(e).length > 100);
  x.over();
});
test('"Record every episode" where the guide gives no names or numbers: a repeat isn’t recorded again, told by what it’s about', async () => {
  const H = 60 * MIN, base = Math.ceil(Date.now() / H) * H + 2 * H, tale = (n) => `The one where number ${n} happens, and everybody at the lighthouse has to deal with it.`;
  let list = [];
  const { d, c, over } = recorder({ limit: 9, programmes: () => list });
  const air = (h, n, t = 'The Lighthouse') => ({ s: base + h * H, e: base + h * H + 30 * MIN, t, d: n ? tale(n) : 'Life at a lighthouse, with its keeper and his three daughters. Comedy.' });
  const got = (r) => d.store.data.recs.filter((x) => x.rule === r.id && x.state === 'scheduled').map((x) => Math.round((x.s - base) / H)).sort((a, b) => a - b);
  list = [air(0, 1), air(3, 2), air(6, 1), air(9, 3), air(12, 2), air(24, 4), air(30, 3)];
  const r = d.addRule('p', { k: 'c', ch: 'C', t: 'The Lighthouse' });
  assert.deepStrictEqual(got(r), [0, 3, 9, 24], 'four stories, seven airings');
  // The same words each time are about the series, not the episode: all of them.
  list = [air(0), air(3), air(6)]; const r2 = d.addRule('q', { k: 'c', ch: 'C', t: 'The Lighthouse' }); assert.deepStrictEqual(got(r2), [0, 3, 6]);
  // Mostly those, and one that's told of: all of them too. Two in a row with the same words: two episodes.
  list = [air(0), air(3), air(6), air(9, 1)]; const r3 = d.addRule('r', { k: 'c', ch: 'C', t: 'The Lighthouse' }); assert.deepStrictEqual(got(r3), [0, 3, 6, 9]);
  list = [air(0, 1), air(0.5, 1), air(3, 2), air(6, 3)]; const r4 = d.addRule('s', { k: 'c', ch: 'C', t: 'The Lighthouse' }); assert.strictEqual(got(r4).length, 4);
  // "Live:" and "(New)" are it too; "every" of the live ones is only those.
  list = [air(0, 1), air(3, 2, 'Live: The Lighthouse'), air(6, 3, 'The Lighthouse ᴺᴱᵂ'), air(9, 4, 'The Lighthouse Family')];
  const r5 = d.addRule('t', { k: 'c', ch: 'C', t: 'The Lighthouse' }), r6 = d.addRule('u', { k: 'c', ch: 'C', t: 'Live: The Lighthouse' }); assert.deepStrictEqual([got(r5), got(r6)], [[0, 3, 6], [3]]);
  // One that began twenty minutes late isn't had: its repeat is recorded, whole. One deleted after it was watched is.
  const one = d.store.data.recs.find((x) => x.rule === r5.id && Math.abs(x.s - base) < MIN);
  Object.assign(one, { state: 'done', started: base + 20 * MIN, ended: base + 30 * MIN }); c.t = base + H;
  list = [air(0, 1), air(3, 2), air(6, 3), air(20, 1)]; d.scan(r5); assert.deepStrictEqual(got(r5), [3, 6, 20]);
  const two = d.store.data.recs.find((x) => x.rule === r5.id && Math.abs(x.s - base - 3 * H) < MIN);
  Object.assign(two, { state: 'done', started: base + 3 * H, ended: base + 3.5 * H }); d.remove('t', two.id); c.t = base + 4 * H;
  list.push(air(28, 2)); d.scan(r5); assert.deepStrictEqual(got(r5), [6, 20]);
  over();
});
test('an episode that another recording leaves no connection for is recorded when it’s on again', async () => {
  const H = 60 * MIN, base = Math.ceil(Date.now() / H) * H + 2 * H, tale = (n) => `The one where number ${n} happens, and everybody at the lighthouse has to deal with it.`;
  const list = [[0, 1], [5, 2], [9, 1], [30, 3]].map(([h, n]) => ({ s: base + h * H, e: base + h * H + 30 * MIN, t: 'The Lighthouse', d: tale(n) }));
  const { d, over } = recorder({ limit: 1, programmes: (k) => (k === 'c' ? list : []) });
  d.add('p', { k: 'film', s: base - H, e: base + H, t: 'A Film' });
  const r = d.addRule('p', { k: 'c', ch: 'C', t: 'The Lighthouse' });
  const got = () => d.store.data.recs.filter((x) => x.rule === r.id && x.state === 'scheduled').map((x) => (x.s - base) / H).sort((a, b) => a - b);
  assert.deepStrictEqual(got(), [5, 9, 30]); assert.strictEqual(d.clashes().size, 0);
  d.scan(); d.scan(); assert.deepStrictEqual(got(), [5, 9, 30], 'and it stays there');
  over();
});
test('a match that runs late: a recording goes on longer, and back', { skip: process.platform === 'win32' }, async () => {
  const x = recorder(), { d, c } = x, s = c.t;
  const r = d.add('p', { k: 'c', s, e: s + 30 * MIN, t: 'The Match' });
  await until(() => r.state === 'recording');
  d.setMore('p', r.id, 30); assert.strictEqual(d.view(r).more, 30); d.setMore('p', r.id, 60); d.setMore('p', r.id, 30);
  await x.at(s + 45 * MIN); assert.strictEqual(r.state, 'recording');
  d.setMore('p', r.id, 0); assert.strictEqual(r.post, 2); await x.at(s + 45 * MIN); assert.ok(await until(() => r.state === 'done'));
  assert.throws(() => d.setMore('p', r.id, 30), { status: 409 }); assert.throws(() => d.setMore('q', r.id, 30), { status: 404 });
  x.over();
});
test('an episode played straight through the stream relay: heard from what the relay has of it, as that comes, and never asked for more', { skip: !hasFF }, async () => {
  const dir = tmp(), files = [1, 2].map((n) => episode(path.join(dir, n + '.mkv'), { n: 'z' + n, cold: n * 15, secs: 300 }));
  let have = 0.05, asked = 0;
  // (As relay.js onlyHere: it ends at the first byte that isn't there.)
  const srv = http.createServer((q, r) => {
    const b = fs.readFileSync(files[+q.url.slice(1, 2) - 1]), m = /bytes=(\d+)-/.exec(q.headers.range || ''), at = m ? +m[1] : 0, end = Math.floor(b.length * have); asked++;
    if (q.headers['x-only-here'] !== '1' || at >= end) { r.writeHead(404); return r.end(); }
    r.writeHead(206, { 'Content-Type': 'video/x-matroska', 'Accept-Ranges': 'bytes', 'Content-Length': b.length - at, 'Content-Range': `bytes ${at}-${b.length - 1}/${b.length}` });
    if (end >= b.length) return r.end(b.subarray(at)); r.write(b.subarray(at, end), () => r.destroy());
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const m = house(dir, [{ k: 'e1', e: 1 }, { k: 'e2', e: 2 }], (e) => ({ input: `http://127.0.0.1:${srv.address().port}/${e.e}.mkv`, headers: { 'X-Only-Here': '1' }, dur: 300, way: 'relay', part: true, when: (from) => (from < 160 || have >= 1 ? true : null) }));
  const play = async (k) => { have = 0.05; m.want(k, -1, { owner: 'p' }); const j = [...m.listening.values()][0]; const t = setInterval(() => { have = Math.min(1, have + 0.2); }, 500); await stay(j.done); clearInterval(t); return m.get(k); };
  await play('e1'); const r = await play('e2');
  assert.ok(near(r.intro, 30, 70) && near(r.credits, 270, 300), say(r)); assert.ok(near(m.get('e1').intro, 15, 55)); assert.deepStrictEqual(m.read, []);
  srv.closeAllConnections(); srv.close(); shut(m); fs.rmSync(dir, { recursive: true, force: true });
});
test('films being saved on the server: one whose provider is in use doesn’t hold up the others, and how far one is, is told', async () => {
  const { ServerDownloads } = require('../lib/server-downloads'), { Held } = require('../lib/held'), { JsonFile } = require('../lib/store');
  const root = tmp(), dir = path.join(root, 'videos'); fs.mkdirSync(dir);
  const films = { a: { k: 'a', t: 'movie', n: 'Ash', y: 2020, src: 'P' }, b: { k: 'b', t: 'movie', n: 'Birch', y: 2021, src: 'Q' } }, admin = { id: 'a', admin: true };
  let view = null;
  const q = new ServerDownloads({ D: root, changed() {}, settings: () => ({}), accounts: { realProfile: () => admin }, lists: { all: () => [{ id: 'dest', type: 'folder', name: 'V', folders: [dir] }], refresh: async () => {} }, item: (c, k) => films[k], itemAsync: async (c, k) => films[k], copiesFor: () => [-1], inputOf: (it) => ({ input: 'https://example.invalid/' + it.k, headers: {} }), dlSpot: (it) => ({ lid: it.src, limit: 1 }), held: new Held({ used: (l) => (l === 'P' ? 1 : 0) }),
    media: { canDecode: () => true, soundCopies: () => true, hdrKind: () => '', probe: async () => ({ height: 720, duration: 6000, vcodec: 'h264', acodec: 'aac', audio: [{ i: 0, codec: 'aac' }] }), mp4: async (i, o, r, out) => { if (o.progress) o.progress(1500); q.active.at -= 60e3; view = (await q.view(admin)).jobs; out.end('video'); } } });
  q.wake = () => {};
  await q.configure({ destinations: ['dest'], access: 'admin' });
  await q.add(admin, { destination: 'dest', keys: ['a', 'b'], height: 0 });
  await q.next(); assert.strictEqual(q.data.jobs[0].state, 'waiting'); await q.next();
  assert.deepStrictEqual(q.data.jobs.map((j) => j.state), ['waiting', 'done']);
  assert.deepStrictEqual([view[1].part, view[1].left], [0.25, 180]);
  JsonFile.flushAll(); shut(q); fs.rmSync(root, { recursive: true, force: true });
});
test('the app opened without a connection: with the settings of whoever used it last, a child’s own downloads only, and one cut off waits', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'web/js/downloads.js'), 'utf8'), main = fs.readFileSync(path.join(ROOT, 'web/js/main.js'), 'utf8'), ls = {};
  const recs = [{ k: 'a', t: 'movie', n: 'A Film', pid: 'dad', status: 'done', at: 1, size: 9, bytes: 9 }, { k: 'b', t: 'movie', n: 'A Cartoon', pid: 'kid', status: 'done', at: 2, size: 9, bytes: 9 }, { k: 'c', t: 'movie', n: 'Another', pid: 'kid', status: 'downloading', at: 3, size: 9, bytes: 4, kept: 4 }];
  const open = (profile, prefs) => {
    if (profile) ls.kidHere = JSON.stringify(profile.kids ? profile.id : ''); // (main.js, at every start)
    let page = null; const on = {}, view = { innerHTML: '', addEventListener() {} }, root = { innerHTML: '', addEventListener() {}, contains: () => false };
    const V = { t: (s, o) => s.replace(/\{(\w+)\}/g, (m, k) => (o && o[k]) || m), tn: (n, a, b, o) => `${n} ${n === 1 ? a : b}`, en: (s) => s, tm: (s) => s, on(e, f) { on[e] = f; }, emit() {}, ls: { get: (k, d) => (k in ls ? JSON.parse(ls[k]) : d), set: (k, v) => { ls[k] = JSON.stringify(v); }, del: (k) => { delete ls[k]; } }, icon: () => '', esc: String, art: () => '', fmtSize: String, fmtLen: () => '', midway: () => false, throttle: (f) => f, empty: () => '', savedBack: () => '', device: {}, progressOf: () => null, pref: (k) => (S.data.prefs || {})[k], index() {}, router: { go() {}, render() {} },
      $: (s) => (s === '.dl' ? root : s === '#shell' || s === '#profiles' ? {} : null), $$: () => [], route: (n, f) => { page = f; }, idb: { set() {}, all: async () => JSON.parse(JSON.stringify(recs)), del() {}, get: async () => null }, serverDownloads: { queue: () => null }, toast() {}, showOf: () => null, api: async () => ({}) };
    const S = { settings: {}, profile, data: { prefs, progress: {} } }, body = { classList: { add() {} }, dataset: {} };
    const ctx = vm.createContext({ V, S, window: { isSecureContext: true, addEventListener() {} }, document: { addEventListener() {}, body, documentElement: { contains: () => true } }, navigator: { onLine: false, storage: { getDirectory: async () => ({ getFileHandle: async () => { throw new Error('none'); }, removeEntry: async () => {} }) } }, location: {}, AbortController, fetch: async () => { throw new Error('no'); }, Promise, Date, Math, JSON, Map, Object, Number, Array, String, encodeURIComponent, console, URL, setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {} });
    vm.runInContext(src, ctx); vm.runInContext(main.slice(main.indexOf('V.offlineMode = function'), main.indexOf("if (document.readyState === 'loading')")), ctx);
    return { V, S, show: () => { page(view, null); return root.innerHTML; }, root };
  };
  let a = open({ id: 'kid', kids: true, langs: ['fr'] }, { subLang: 'fr', subsMode: 'always', autoSkipIntro: true, picks: { x: 'y'.repeat(600) } });
  await a.V.downloads.load(); delete ls.dlBeat;
  a = open(null, null); a.V.offlineMode(); await a.V.downloads.load();
  assert.deepStrictEqual([a.V.pref('subLang'), a.V.pref('subsMode'), a.V.pref('autoSkipIntro'), a.V.pref('picks'), a.S.profile.langs[0]], ['fr', 'always', true, undefined, 'fr']);
  let html = a.show();
  assert.match(html, /A Cartoon/); assert.doesNotMatch(html, /A Film/, 'not its father’s'); assert.match(html, /Another[\s\S]*Goes on when/); assert.doesNotMatch(html, /Interrupted|Retry|Pause/);
  a = open({ id: 'dad', langs: [] }, {}); await a.V.downloads.load(); a = open(null, null); a.V.offlineMode(); await a.V.downloads.load();
  html = a.show(); assert.match(html, /A Film/); assert.match(html, /A Cartoon/);
});
test('Skip recap, where the file names one: a button, never by itself', () => {
  const watch = fs.readFileSync(path.join(ROOT, 'web/js/watch.js'), 'utf8'), src = watch.slice(watch.indexOf('V.watchTick = function'), watch.indexOf('/** What plays after this')), to = [];
  const skip = { hidden: true, dataset: {}, focus() {} }, V = { t: (x) => x, icon: () => '', device: {}, watch: { it: { t: 'episode' }, skipped: {} }, player: { vod: true, host: {}, video: {}, el: { focus() {} }, markers: { recap: { start: 0, end: 40 }, intro: { start: 40, end: 90 } }, seek: (x) => to.push(x) }, $: (s) => (s === '.vp-skip' ? skip : { hidden: true }), pref: (k) => k === 'autoSkipIntro', upNext: () => null, stillHere() {} };
  vm.runInNewContext(src, { V, document: {}, Math });
  V.watchTick(3, 1500); assert.deepStrictEqual([skip.hidden, skip.dataset.kind, to], [false, 'recap', []]);
  skip.onclick({ stopPropagation() {} }); assert.deepStrictEqual(to, [40]); V.watchTick(41, 1500); assert.deepStrictEqual(to, [40, 90], 'and the titles after it by themselves, as chosen');
});
test('a computer used as a TV: Skip intro is what OK presses there too, and doesn’t take the remote out of a menu', () => {
  const watch = fs.readFileSync(path.join(ROOT, 'web/js/watch.js'), 'utf8'), a = watch.indexOf('// ---------------------------------------------------------------- skip intro'), src = watch.slice(a, watch.indexOf('/** What plays after this'));
  const doc = { activeElement: null }, el = (up = '') => ({ hidden: true, dataset: {}, focus() { doc.activeElement = this; }, closest: (s) => (up && s.includes(up) ? {} : null) });
  const run = (at, tv) => { const skip = el(); doc.activeElement = at; const V = { t: (x) => x, icon: () => '', device: {}, tvMode: tv, watch: { it: { t: 'episode' }, skipped: {} }, player: { vod: true, host: {}, video: {}, el: el(), markers: { intro: { start: 0, end: 60 } } }, $: (s) => (s === '.vp-skip' ? skip : el()), pref: () => undefined, upNext: () => null }; vm.runInNewContext(src, { V, document: doc, Math }); V.watchTick(10, 1500); return !skip.hidden && doc.activeElement === skip; };
  assert.deepStrictEqual([run(el(), true), run(el('.vp-menu'), true), run(el(), false)], [true, false, false]);
});
test('a few bars of the series’ music minutes before the end are a scene’s, not the credits', { skip: !hasFF }, async () => {
  const dir = tmp(), secs = 600, cue = music('cue', 16), list = [1, 2, 3].map((e) => ({ k: 'e' + e, e }));
  for (const { k, e } of list) { episode(path.join(dir, k + '.wav'), { n: 'q' + k, secs, open: '', credits: false }); const b = fs.readFileSync(path.join(dir, k + '.wav')); cue.forEach((v, i) => b.writeInt16LE(Math.max(-1, Math.min(1, v)) * 20000, 44 + 2 * (i + SR * (400 + e * 10)))); fs.writeFileSync(path.join(dir, k + '.wav'), b); }
  const m = house(dir, list, (e) => ({ input: path.join(dir, e.k + '.wav'), headers: {}, way: 'file', dur: secs }));
  for (const { k } of list) { m.want(k, -1, { owner: 'p' }); await stay([...m.listening.values()][0].done); assert.strictEqual(m.get(k).credits, null, say(m.get(k))); }
  const r = await new (require('../lib/intro').IntroDetector)().detectSeason(list.map(({ k }) => ({ id: k, input: path.join(dir, k + '.wav') })));
  assert.deepStrictEqual(r.map((x) => x.credits), [null, null, null], say(r));
  shut(m); fs.rmSync(dir, { recursive: true, force: true });
});
test('a download in the language its viewer watches in, and never a commentary by itself', () => {
  const { downloadAudio } = require('../lib/download-audio'), tracks = [{ i: 0, lang: 'eng', codec: 'aac', side: true }, { i: 1, lang: 'eng', codec: 'aac' }, { i: 2, lang: 'fre', codec: 'ac3' }], pick = (o) => downloadAudio(tracks, o, () => true).audioTrack;
  assert.deepStrictEqual([pick({}), pick({ audioLang: 'fr' }), pick({ audioLang: 'de' }), pick({ audio: 0 })], [1, 2, 1, 0]);
  const src = fs.readFileSync(path.join(ROOT, 'web/js/downloads.js'), 'utf8'), a = src.indexOf('  function sourceArgs('), ctx = { V: { pref: () => 'fr' }, encodeURIComponent, out: null };
  vm.runInNewContext(src.slice(a, src.indexOf('  function start(it, opts)', a)) + '; out = [downloadUrl({ k: "a" }, {}), downloadUrl({ k: "a" }, { audioLang: "en", quality: 480 })];', ctx);
  assert.deepStrictEqual([...ctx.out], ['/api/download/a?prefer=fr', '/api/download/a?height=480&audioLang=en']);
});
test('Play, anywhere, plays what’s downloaded on this device from there; a small copy not on a big screen, and the stream when its file is gone', () => {
  const watch = fs.readFileSync(path.join(ROOT, 'web/js/watch.js'), 'utf8'), dl = fs.readFileSync(path.join(ROOT, 'web/js/downloads.js'), 'utf8');
  const a = dl.indexOf('  function instead(it) {'), c1 = { items: new Map([['e', { quality: 480 }], ['f', { quality: 0 }]]), here: (k) => k !== 'x', window: { screen: { width: 1920, height: 1080 } }, Math, out: null };
  vm.runInNewContext(dl.slice(a, dl.indexOf('  /** gone: what to do', a)) + '; out = instead;', c1);
  const e = { k: 'e', t: 'episode' }, f = { k: 'f', t: 'movie' };
  assert.deepStrictEqual([c1.out(e), c1.out(f), c1.out({ k: 'x', t: 'movie' })], [false, true, false]); c1.window.screen = { width: 390, height: 844 }; assert.strictEqual(c1.out(e), true);
  // V.play up to where it would start the stream.
  const p0 = watch.indexOf('V.play = function (it, opts) {'), src = watch.slice(p0, watch.indexOf('  // A 24/7 channel from My channels', p0)) + '  V.streamed.push(it.k); };';
  const V = { ls: { session() {} }, streamed: [], local: [], downloads: { instead: () => true, play: (k, o, gone) => { V.local.push(k); V.gone = gone; } } };
  vm.runInNewContext(src, { V, Date, Object });
  V.play(f); assert.deepStrictEqual([V.local, V.streamed], [['f'], []]);
  V.gone(); assert.deepStrictEqual([V.local, V.streamed], [['f'], ['f']]);
  V.play(f, { alt: 2 }); V.play(Object.assign({ offlineUrl: 'blob:1' }, f)); V.party = { current: {} }; V.play(f); assert.strictEqual(V.streamed.length, 4, 'a copy that was picked, its own file, a watch party');
});
test('a recording that isn’t whole says how much of it is missing', () => {
  const { d, over } = recorder(), s = Date.now() - 90 * MIN, r = { state: 'done', s, e: s + 60 * MIN, at: s - MIN, started: s - MIN, parts: 1 };
  assert.deepStrictEqual([d.missing(r), d.missing({ ...r, started: s + 12 * MIN }), d.missing({ ...r, at: s + 20 * MIN, started: s + 20 * MIN }), d.missing({ ...r, lost: 5 * MIN })], [0, 12, 0, 5], 'begun late; the rest of it, as asked; the stream gone for a while');
  assert.strictEqual(d.view({ ...r, started: s + 12 * MIN }).miss, 12); assert.ok(!('miss' in d.view(r))); over();
});
