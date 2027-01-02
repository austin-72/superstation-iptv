// 3.0.10: subtitles, sound, intro finding and telling languages.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const http = require('http');
const { spawnSync } = require('child_process');

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'n310u-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(20); } return false; };
const web = (f) => fs.readFileSync(path.join(__dirname, '..', 'web', 'js', f), 'utf8');
const slice = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, a); const j = s.indexOf(b, i); assert.ok(j > i, b); return s.slice(i, j); };
const cue = (v, at) => { const b = v.split('\n\n').find((x) => x.includes(at + ' -->')); return b && b.split('\n').slice(1).join('\n').trimEnd(); };

const ASS = ['[Script Info]', '[V4+ Styles]', 'Format: Name, Fontname, Fontsize, Alignment, MarginL', 'Style: Default,Arial,20,2,10', 'Style: Sign,Arial,20,8,10', '[Events]',
  'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  'Dialogue: 0,0:00:06.00,0:00:07.00,Default,,0,0,0,,Late',
  'Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,Hello, <world> & co\\N\\Nagain',
  'Dialogue: 0,0:00:02.00,0:00:04.00,Default,,0,0,0,,{\\an8\\pos(320,20)}SIGN',
  'Dialogue: 0,0:00:02.50,0:00:04.00,Sign,,0,0,0,,SHOP',
  'Dialogue: 0,0:00:03.00,0:00:04.00,Sign,,0,0,0,,{\\an2}low',
  'Dialogue: 1,0:00:04.50,0:00:05.00,Default,,0,0,0,,{\\pos(1,1)\\p1}m 0 0 l 100 0 100 100 0 100{\\p0}',
  'Dialogue: 1,0:00:05.00,0:00:05.50,Default,,0,0,0,,{\\p1}m 0 0 l 9 9{\\bord1}l 3 3{\\p0}Label',
  'Dialogue: 1,0:00:05.60,0:00:05.90,Default,,0,0,0,,{\\bord3}Twice', 'Dialogue: 2,0:00:05.60,0:00:05.90,Default,,0,0,0,,{\\bord0}Twice', ''].join('\n');

test('subtitle lines with a "<" that is no tag are shown whole; web and SubStation marks are read, not shown', () => {
  const { srtToVtt, tidyVtt } = require('../lib/subtitles');
  const v = srtToVtt('1\n00:00:01,000 --> 00:00:02,000\nTom & Jerry: "I <3 you" & left\n\n2\n00:00:03,000 --> 00:00:04,000\nif a < b then\n\n3\n00:00:05,000 --> 00:00:06,000\n{\\an8}<I>A sign</I><br/>&quot;it&#39;s&quot; &#60;b\n\n' +
    '4\n00:00:07,000 --> 00:00:08,000\none\n\ntwo\n\n5\n00:00:09,000 --> 00:00:10,000\n<v Bob>hi <c.yellow>you</c> <00:09.500>x <SHOUTS> <font face="a">z</font>\n\n6\n00:00:11,000 --> 00:00:12,000\nm 0 0 l 100 0 100.5 100\n\n7\n00:00:13,000 --> 00:00:14,000\nm 5 apples\n\n99\n');
  assert.strictEqual(cue(v, '00:00:01.000'), 'Tom & Jerry: "I &lt;3 you" & left');
  assert.strictEqual(cue(v, '00:00:03.000'), 'if a &lt; b then');
  assert.strictEqual(cue(v, '00:00:05.000'), '<i>A sign</i>\n"it\'s" &lt;b');
  assert.match(v, /00:00:06\.000 line:0\n/, 'a line put at the top stays there');
  assert.strictEqual(cue(v, '00:00:07.000'), 'one\ntwo', 'words after a blank line');
  assert.strictEqual(cue(v, '00:00:09.000'), '<v Bob>hi <c.yellow>you</c> <00:09.500>x &lt;SHOUTS> z');
  assert.ok(!cue(v, '00:00:11.000'), 'a drawing isn’t words');
  assert.strictEqual(cue(v, '00:00:13.000'), 'm 5 apples');
  assert.strictEqual(tidyVtt(v), v, 'done twice: the same');
  // One kept from before 3.0.10.
  assert.strictEqual(tidyVtt('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nI <3 you <i>so</i>\n\n00:00:03.000 --> 00:00:04.000\nB\n'), 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nI &lt;3 you <i>so</i>\n\n00:00:03.000 --> 00:00:04.000\nB\n');
});

test('SubStation files: drawings left out, lines at the top kept there, one of several layers, in order of time', () => {
  const v = require('../lib/routes-p6').assToVtt(ASS);
  assert.strictEqual(v, 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHello, &lt;world> & co\nagain\n\n00:00:02.000 --> 00:00:04.000 line:0\nSIGN\n\n00:00:02.500 --> 00:00:04.000 line:0\nSHOP\n\n00:00:03.000 --> 00:00:04.000\nlow\n\n' +
    '00:00:05.000 --> 00:00:05.500\nLabel\n\n00:00:05.600 --> 00:00:05.900\nTwice\n\n00:00:06.000 --> 00:00:07.000\nLate\n');
});

test('lines showing at the same time are put one above the other, and a jump places them again; long lines break', () => {
  const pl = web('player.js');
  const PP = {}, tt = [];
  const document = { createElement: () => ({ getContext: () => ({ measureText: (s) => ({ width: s.length * 10 }) }) }) };
  vm.runInNewContext(slice(pl, 'PP._cueBox = function', 'PP._watchCueSize = function') + slice(pl, 'PP._cueTall = function', 'PP.screenshot = function'), { PP, window: { innerWidth: 800, innerHeight: 400 }, document, Math, Array, String, V: { $: (q) => ({ getBoundingClientRect: () => ({ height: q === '.vp-ctrl' ? 100 : 60 }) }) } });
  const p = Object.assign(Object.create(PP), { fit: 'contain', _cueAt: 20, video: { clientWidth: 640, clientHeight: 640, videoWidth: 640, videoHeight: 360, textTracks: tt } });
  const cue = (text, o) => Object.assign({ text, line: 'auto', snapToLines: true, lineAlign: 'start' }, o);
  const A = cue('first'), B = cue('<i>second</i>\nline'), C = cue('x'.repeat(100)), T1 = cue('SIGN', { line: 0 }), T2 = cue('SIGN 2', { line: 0 }), own = cue('mine', { line: 30, snapToLines: false });
  const show = (...l) => { tt[0] = { mode: 'showing', kind: 'subtitles', activeCues: l }; p._placeCues(); };
  const box = (c) => { const h = PP._cueTall.call(p, c, 640), at = c.line * 6.4; return c.lineAlign === 'end' ? [at - h, at] : [at, at + h]; };
  const apart = (...l) => { const b = l.map(box).sort((x, y) => x[0] - y[0]); for (let i = 1; i < b.length; i++) assert.ok(b[i][0] >= b[i - 1][1] - 1.5, JSON.stringify(b)); for (const x of b) assert.ok(x[0] >= 139 && x[1] <= 501, 'on the picture: ' + x); };
  show(A); const first = A.line;
  show(A, B, T1); apart(A, B, T1);
  assert.strictEqual(A.line, first, 'one already showing stays where it is');
  assert.ok(B.line < A.line && T1.line < 30 && T1.lineAlign === 'start');
  show(A, B, C, T1, T2, own); apart(A, B, C, T1, T2);
  assert.strictEqual(own.line, 30, 'a line that says where it goes stays there');
  const up = B.line; show(B, C); assert.strictEqual(B.line, up, 'one above doesn’t drop when the one below goes');
  show(C); show(); show(B); assert.strictEqual(B.line, first, 'after a jump: the lowest place again');
  show(A); show(A, B); apart(A, B);
  // Controls over the bottom of the picture (a wide one, filling the video's box): the lines stand on top of them.
  let idle = true;
  p.el = { classList: { contains: () => idle } }; p.video.clientHeight = 360;
  show(A); const low = A.line * 3.6;
  idle = false; p._placeCues();
  assert.ok(low > 330 && A.line * 3.6 <= 280.5, low + ' then ' + A.line * 3.6);
  idle = true; p._placeCues(); assert.strictEqual(A.line * 3.6, low);
  assert.match(pl, /::cue \{ font-size[^\n]*white-space: pre-line/);
});

test('a track inside a film is given as it is read, from where the viewer is; its reading stops when nobody wants it', { skip: !hasFfmpeg }, async () => {
  const { TextSubs } = require('../lib/textsubs');
  const dir = tmp(), film = path.join(dir, 'film.mkv');
  const at = (s) => new Date(s * 1000).toISOString().slice(11, 19) + ',000';
  let srt = '';
  for (let i = 0; i < 200; i++) srt += `${i + 1}\n${at(i * 4 + 1)} --> ${at(i * 4 + 3)}\n${i === 150 ? '{\\an8}I <3 you' : 'Line ' + i}\n\n`;
  fs.writeFileSync(path.join(dir, 's.srt'), srt);
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=64x36:r=1:d=800', '-i', path.join(dir, 's.srt'), '-c:v', 'mpeg4', '-q:v', '2', '-g', '5', '-c:s', 'srt', film]);
  assert.strictEqual(r.status, 0, String(r.stderr));
  const size = fs.statSync(film).size;
  // A provider that sends slowly, and says how many are reading from it.
  let open = 0, slow = true, ranges = [];
  const srv = http.createServer((req, res) => {
    const from = +((/bytes=(\d+)-/.exec(req.headers.range || '') || [])[1] || 0);
    ranges.push(from);
    res.writeHead(206, { 'Accept-Ranges': 'bytes', 'Content-Length': size - from, 'Content-Range': `bytes ${from}-${size - 1}/${size}` });
    const b = fs.readFileSync(film).subarray(from);
    open++;
    let o = 0;
    const t = setInterval(() => { const n = slow ? size / 100 : size; res.write(b.subarray(o, o + n)); o += n; if (o >= b.length) { clearInterval(t); res.end(); } }, 20);
    res.on('close', () => { open--; clearInterval(t); });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${srv.address().port}/film.mkv`;
  const media = { ffmpegBin: 'ffmpeg', _inputArgs: (i, { seek }) => ['-v', 'error', '-nostdin', ...(seek > 0 ? ['-ss', String(seek)] : []), '-i', i] };
  const t = new TextSubs(media, dir, { idleMs: 50 });
  try {
    const a = await t.soon(url, 0, { at: 500 });
    assert.ok(!a.done && a.cues.length > 0 && a.cues.length < 80, 'some of it, before it is all read: ' + a.cues.length);
    assert.ok(a.cues[0][0] > 480 && a.cues[0][0] < 505, 'from where the viewer is: ' + a.cues[0][0]);
    assert.ok(t.known(url, 0));
    // Nobody asks any more: the reading stops, and its connection with it.
    await wait(80); t._reap();
    assert.ok(await until(() => open === 0, 3000), 'its connection is given back');
    assert.deepStrictEqual(await t.soon(url, 0, { got: a.n }), { again: true }, 'a page that slept starts afresh');
    // Read to the end, from the middle or from the start: the same track, and kept.
    slow = false;
    const b = await t.soon(url, 0, { at: 500 });
    let n = b.n, all = b.cues.slice(), done = b.done;
    await until(async () => { if (done) return true; const c = await t.soon(url, 0, { got: n }); n = c.n; all.push(...c.cues); done = c.done; return done; });
    assert.strictEqual(all.length, 200);
    assert.strictEqual(new Set(all.map((c) => c[2])).size, 200, 'none twice');
    const v = await t.all(url, 0);
    assert.match(v, /line:0\nI &lt;3 you\n/);
    assert.ok(await until(() => fs.existsSync(t.file(url, 0))));
    t.stopAll(); fs.unlinkSync(t.file(url, 0));
    assert.strictEqual(await t.all(url, 0), v, 'from the start: the same');
    const before = ranges.length;
    await until(() => fs.existsSync(t.file(url, 0))); t.stopAll();
    assert.strictEqual((await t.soon(url, 0, { at: 3 })).vtt, v);
    assert.strictEqual(ranges.length, before, 'kept: not read again');
    await assert.rejects(t.soon(path.join(dir, 'none.mkv'), 0), /Couldn’t read/);
  } finally { t.stopAll(); clearInterval(t._reaper); srv.closeAllConnections(); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the player adds the rest of a track as it comes, and says why one can’t be read', async () => {
  const pl = web('player.js'), asked = [], said = [], timers = [];
  const answers = [{ cues: [[5, 6, 'two', ' line:0']], n: 'j.2', done: false }, { cues: [[7, 8, 'three', '']], n: 'j.3', done: true }];
  let fail = null;
  const V = { t: (s) => s, api: (u) => { asked.push(u); return fail ? Promise.reject(fail) : Promise.resolve(answers.shift()); } };
  const PP = {};
  class VTTCue { constructor(s, e, x) { this.startTime = s; this.endTime = e; this.text = x; } }
  vm.runInNewContext(slice(pl, 'PP._moreSubs = function', '  /** Switches to another audio track in the file'), { PP, V, VTTCue, window: { VTTCue }, document: {}, setTimeout: (f) => timers.push(f), Date, Promise, encodeURIComponent, Math });
  const v = {}, on = {};
  const cues = [{ id: '', text: 'one' }, { id: 'more', text: 'j.1' }];
  const track = { mode: 'showing', cues, addCue: (c) => cues.push(c), removeCue: (c) => cues.splice(cues.indexOf(c), 1) };
  const tr = { src: '/api/subs/k/0?alt=-1&soon=1', track, parentNode: v, addEventListener: (n, f) => { on[n] = f; }, remove() { this.parentNode = null; } };
  const p = Object.assign(Object.create(PP), { video: v, _fileSub: 0, osd: (m) => said.push(m), _noteSub() {}, _menuRefresh() {} });
  p._moreSubs(tr, 0, false);
  on.load();
  for (let i = 0; i < 3; i++) { const f = timers.shift(); if (f) f(); await wait(1); }
  assert.deepStrictEqual(cues.map((c) => c.text), ['one', 'two', 'three']);
  assert.strictEqual(cues[1].line, 0);
  assert.deepStrictEqual(asked.map((u) => u.split('got=')[1]), ['j.1', 'j.2']);
  assert.strictEqual(timers.length, 0, 'all there: not asked again');
  fail = new Error('one connection');
  on.error(); await wait(5);
  assert.deepStrictEqual(said, ['one connection']);
  assert.strictEqual(p._fileSub, -1);
});

test('an intro put right by hand for the season leaves the same one found elsewhere in other episodes; credits count from the end', () => {
  const { Markers } = require('../lib/markers');
  const dir = tmp();
  const eps = ['e1', 'e2', 'e3', 'e4'].map((k, i) => ({ k, t: 'episode', sk: 'S', s: 1, e: i + 1 }));
  const catalog = { get: (k) => eps.find((e) => e.k === k), shows: new Map([['S', eps.map((e) => e.k)]]), extra: new Map() };
  const m = new Markers({ dataDir: dir, catalog, media: { available: false }, inputOf: () => null });
  Object.assign(m.store.data.m, { e2: { intro: { start: 180, end: 210 }, src: 'audio' }, e3: { intro: { start: 0, end: 12 }, src: 'audio' } });
  m.set('e1', 'intro', 60, 91, { season: true });
  assert.deepStrictEqual(m.get('e2').intro, { start: 180, end: 210 }, 'the same length, after a longer cold open: kept');
  assert.deepStrictEqual(m.get('e3').intro, { start: 60, end: 91 }, 'found wrong: replaced');
  assert.deepStrictEqual(m.get('e4').intro, { start: 60, end: 91 });
  m.set('e1', 'intro', 70, 101, { season: true });
  assert.deepStrictEqual(m.get('e4').intro, { start: 70, end: 101 }, 'marked again: moved again');
  m.set('e4', 'intro', null, undefined, { season: true });
  assert.deepStrictEqual(['e1', 'e2', 'e3', 'e4'].map((k) => m.get(k).intro && m.get(k).intro.start), [70, null, null, null], 'cleared for the season, but for one marked by hand');
  m.set('e1', 'credits', 2500, 2560, { season: true, dur: 2560 });
  assert.deepStrictEqual(m.get('e1').credits, { start: 2500, end: 2560 });
  const PP = {};
  vm.runInNewContext(slice(web('player.js'), 'PP._fitMarks = function', '  /** After a reload (reconnecting'), { PP, Math, Object, isFinite });
  const at = (duration, k) => JSON.parse(JSON.stringify(PP._fitMarks.call({ duration }, m.get(k)).credits));
  assert.deepStrictEqual(at(2800, 'e3'), { start: 2740, end: 2800 }, 'a longer episode');
  assert.deepStrictEqual(at(2300, 'e2'), { start: 2240, end: 2300 }, 'a shorter one');
  assert.deepStrictEqual(at(2561, 'e1'), { start: 2500, end: 2560 });
  clearTimeout(m.store._timer);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('looking for intros lets the server go on answering, with the same result', async () => {
  const I = require('../lib/intro');
  let a = 7; const rnd = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  const make = () => { const p = new Int16Array(140 * 5000); let f = 400; for (let i = 0; i < p.length; i++) { if (i % 700 === 0) f = 300 + rnd() * 1700; p[i] = (Math.sin(i * 2 * Math.PI * f / 5000) * 0.4 + (rnd() - 0.5) * 0.2) * 16000; } return p; };
  const theme = make().slice(0, 40 * 5000), A = make(), B = make();
  A.set(theme, 20 * 5000); B.set(theme, 90 * 5000);
  let turns = 0, on = true, soft = null, n = 0, got = null, clock = 0;
  const o = { minLen: 10, maxLen: 150, threshold: 0.35 };
  // (By a clock of its own, 4 ms further at each look: GitHub's computers were through with some of it before it was due to pause.)
  Object.defineProperty(performance, 'now', { configurable: true, writable: true, value: () => (clock += 4) });
  try {
    (function turn() { turns++; if (on) setImmediate(turn); })();
    soft = { a: await I.computeFingerprintSoft(A), b: await I.computeFingerprintSoft(B) };
    n = turns;
    got = await I.compareFingerprintsSoft(soft.a, soft.b, o);
  } finally { on = false; delete performance.now; }
  assert.ok(n > 2 && turns > n, `others had their turn: ${n}, ${turns}`); // (in one go: 1 and the same)
  assert.deepStrictEqual(soft.a, I.computeFingerprint(A));
  assert.deepStrictEqual(got, I.compareFingerprints(soft.a, soft.b, o));
  assert.ok(Math.abs(got[0].aStart - 20) < 0.5 && Math.abs(got[0].bStart - 90) < 0.5);
});

test('work nobody is watching goes behind on the processor; what is watched does not', { skip: process.platform === 'win32' }, async () => {
  const dir = tmp(), out = path.join(dir, 'nice'), bin = path.join(dir, 'ff');
  fs.writeFileSync(bin, `#!/bin/sh\nsleep 0.1\nnice >> ${out}\n`, { mode: 0o755 });
  const mine = os.getPriority();
  const last = async (go) => { fs.rmSync(out, { force: true }); await Promise.resolve(go()).catch(() => {}); assert.ok(await until(() => fs.existsSync(out) && fs.readFileSync(out, 'utf8').trim())); return +fs.readFileSync(out, 'utf8').trim().split('\n')[0]; };
  const { Media } = require('../lib/media'), { IntroDetector } = require('../lib/intro'), { listen } = require('../lib/subcheck');
  fs.mkdirSync(path.join(dir, 'thumbs')); fs.mkdirSync(path.join(dir, 'subs'));
  const m = Object.create(Media.prototype);
  Object.assign(m, { ffmpegBin: bin, cacheDir: dir, _frames: new Map(), _frameGroups: new Map(), _partN: 0, getSettings: () => ({}) });
  Object.defineProperty(m, 'available', { value: true });
  assert.strictEqual(await last(() => new IntroDetector({ ffmpeg: bin, ffprobe: bin }).decode('/x')), Math.min(19, 10), 'looking for an intro');
  assert.strictEqual(await last(() => listen({ bin }, { input: '/x', local: true, start: 0, secs: 5 })), 10, 'listening');
  assert.strictEqual(await last(() => m.frame('/x', 10)), 10, 'a preview');
  assert.strictEqual(await last(() => m.frame('/x', 10, { png: true })), mine, 'the viewer’s screenshot');
  const { TextSubs } = require('../lib/textsubs');
  const t = new TextSubs({ ffmpegBin: bin, _inputArgs: () => [] }, dir);
  assert.strictEqual(await last(() => t.soon('/x', 0, { wait: 300 })), mine, 'subtitles somebody waits for');
  clearInterval(t._reaper); t.stopAll();
  await wait(200); // (the last of those programs is done writing)
  fs.rm(dir, { recursive: true, force: true }, () => {});
});

test('a commentary, an audio description or "Signs & Songs" is never what starts by itself', () => {
  const pl = web('player.js');
  const V = { langName: (l) => ({ en: 'English', eng: 'English', es: 'Spanish', spa: 'Spanish', fr: 'French', fre: 'French' })[String(l || '').toLowerCase()] || '', pref: (k) => ({ subsMode: 'always', audioLang: 'en', subLang: 'en' })[k] };
  const PP = {}, ctx = vm.createContext({ V, PP, S: { settings: {} }, Math, String, Array });
  vm.runInContext(slice(pl, 'var sameLang = function', 'PP._loadExtras = function').replace(/\/\*\*[^/]*$/, '') + slice(pl, 'PP._autoSubs = function', '  /** Which track is on, for a copy'), ctx);
  const pick = (audioTracks, vod = true) => { const h = { audioTracks, audioTrack: 0, subtitleTracks: [] }; Object.assign(Object.create(PP), { hls: h, vod, video: {} })._pickLangs(); return h.audioTrack; };
  assert.strictEqual(pick([{ lang: 'es', name: 'Español' }, { lang: 'en', name: 'Commentary with the director' }, { lang: 'en', name: 'English' }]), 2);
  assert.strictEqual(pick([{ lang: 'es', name: 'Español' }, { lang: 'en', name: 'Audio Description' }]), 0, 'only described: the film’s own');
  assert.strictEqual(pick([{ lang: 'es', name: 'Estadio' }, { lang: 'en', name: 'English commentary' }], false), 1, 'a match, with English words');
  for (const t of ['Audiodeskription', 'Hörfilmfassung', 'Audiodescripción', 'Director’s Commentary', 'English AD']) assert.ok(V.sideSound({ title: t }), t);
  for (const t of ['Surround 5.1', 'Radio', 'Stereo']) assert.ok(!V.sideSound({ title: t }), t);
  const subs = (list) => { let got = -1; Object.assign(Object.create(PP), { _fileTracks: { audio: [], subs: list.map((t, i) => ({ i, lang: 'eng', title: t[0], forced: !!t[1] })) }, fileSub(i) { got = i; } })._autoSubs(); return got; };
  assert.strictEqual(subs([['Signs & Songs'], ['Full Subtitles']]), 1);
  assert.strictEqual(subs([['Commentary'], ['English SDH'], ['English']]), 2);
  assert.strictEqual(subs([['English (Forced)', true], ['SDH']]), 1);
  assert.strictEqual(subs([['Untertitel für Hörgeschädigte'], ['Deutsch']]), 1);
  assert.strictEqual(subs([['Forced', true]]), 0);
  assert.strictEqual(subs([[''], ['']]), 0);
});

test('the server’s conversion takes the viewer’s language, not its commentary', { skip: !hasFfmpeg }, async () => {
  const dir = tmp(), f = path.join(dir, 'f.mkv');
  const a = (n) => ['-f', 'lavfi', '-i', `sine=f=${n}:d=1`];
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...a(300), ...a(500), ...a(700), '-map', '0', '-map', '1', '-map', '2', '-c:a', 'aac', '-metadata:s:a:0', 'language=spa', '-metadata:s:a:1', 'language=eng', '-metadata:s:a:1', 'title=Director’s Commentary', '-metadata:s:a:2', 'language=eng', '-disposition:a:2', 'visual_impaired', f]);
  assert.strictEqual(r.status, 0, String(r.stderr));
  const { Media } = require('../lib/media');
  const m = Object.create(Media.prototype);
  Object.assign(m, { probeAvailable: true, ffprobeBin: 'ffprobe', probeCache: new Map(), _probing: new Map(), getSettings: () => ({}) });
  Object.defineProperty(m, 'available', { value: true });
  const pr = await m.probe(f);
  assert.deepStrictEqual(pr.audio.map((x) => x.side), [false, true, true]);
  // (The route's own lines, on those tracks.)
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const code = slice(src, 'let audioTrack = clampInt(b.audio, 0, 64, 0);', '// Sound this ffmpeg can');
  const L = require('../lib/langs');
  const choose = (audio, b, finite = true) => vm.runInNewContext(`(() => { ${code} return audioTrack; })()`, { b, pr: { audio }, finite, L, clampInt: (x, lo, hi, d) => (x === undefined ? d : +x), String });
  assert.strictEqual(choose(pr.audio, { audioLang: 'en' }), 0, 'only side tracks in English: the film’s own sound');
  assert.strictEqual(choose(pr.audio, { audioLang: 'en', audio: 1 }), 1, 'unless picked');
  assert.strictEqual(choose(pr.audio, { audioLang: 'en' }, false), 1);
  assert.strictEqual(choose([{ i: 0, lang: 'eng', side: true }, { i: 1, lang: 'fre' }, { i: 2, lang: 'eng' }], { audioLang: 'en' }), 2);
  assert.strictEqual(choose([{ i: 0, lang: '', side: true }, { i: 1, lang: '' }], { audioLang: 'en' }), 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('teletext on a phone held upright is on the picture, as big as other subtitles', () => {
  const src = web('captions.js');
  const el = { classList: { toggle() {} }, style: {}, appendChild() {} };
  const show = vm.runInNewContext('(' + slice(src, 'function showText(p, text, top) {', '  /** Teletext tracks are shown') + ')', { V: { pref: () => null }, Math, ttxBox: () => el, document: { createElement: () => ({}) } });
  const PP = {};
  vm.runInNewContext(slice(web('player.js'), 'PP._cueBox = function', 'PP._watchCueSize = function'), { PP, Math, window: {} });
  const p = Object.assign(Object.create(PP), { fit: 'contain', el: { getBoundingClientRect: () => ({ width: 390, height: 760 }) }, video: { clientWidth: 390, clientHeight: 760, videoWidth: 1280, videoHeight: 720 } });
  show(p, 'Hello');
  assert.strictEqual(el.style.fontSize, '13px'); // (it was 34)
  assert.ok(parseInt(el.style.bottom, 10) > 280, 'above the black below the picture: ' + el.style.bottom);
  Object.assign(p, { el: { getBoundingClientRect: () => ({ width: 1280, height: 720 }) } }); Object.assign(p.video, { clientWidth: 1280, clientHeight: 720 });
  show(p, 'Hello');
  assert.strictEqual(el.style.fontSize, '32px');
  assert.strictEqual(el.style.bottom, '65px');
});

test('subtitles are fetched when the file has only signs or can’t be read, and not when it has them as "ger" or "spa"', () => {
  const names = { de: 'German', ger: 'German', en: 'English', eng: 'English', es: 'Spanish', spa: 'Spanish' };
  const V = { langName: (l) => names[String(l).toLowerCase()] || '' };
  vm.runInNewContext(slice(web('player.js'), 'var subRank = V.subRank', 'PP._subsWanted = function'), { V });
  const has = vm.runInNewContext('(() => {' + slice(web('integrations.js'), 'var hasSubsIn = function', '  /*\n   * Fetching automatically') + ' return hasSubsIn; })()', { V, String });
  const p = (subs, tt = []) => ({ video: { textTracks: tt }, _fileTracks: { subs }, _fileSub: -1 });
  assert.strictEqual(has(p([{ lang: 'ger', title: '' }]), 'de'), true);
  assert.strictEqual(has(p([{ lang: 'spa', title: '' }]), 'es'), true);
  assert.strictEqual(has(p([{ lang: 'ger', title: '' }]), 'es'), false);
  assert.strictEqual(has(p([{ lang: 'eng', forced: true }]), 'en'), false);
  assert.strictEqual(has(p([{ lang: 'eng', title: 'Signs & Songs' }]), 'en'), false);
  assert.strictEqual(has(p([{ lang: 'eng', bad: true }]), 'en'), false, 'it couldn’t be read');
  const on = { language: 'eng', label: 'English' };
  assert.strictEqual(has(Object.assign(p([{ lang: 'eng', forced: true }], [on]), { _fileSub: 0, _fileSubTrack: on }), 'en'), false, 'the forced one is on: still not everything');
  assert.strictEqual(has(p([], [on]), 'en'), true);
});

test('a few seconds of music used in two episodes isn’t their intro; a short intro in all of them is', async () => {
  const I = require('../lib/intro');
  let a = 11; const rnd = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  const make = (secs) => { const p = new Int16Array(secs * 5000); let f = 400; for (let i = 0; i < p.length; i++) { if (i % 700 === 0) f = 300 + rnd() * 1700; p[i] = (Math.sin(i * 2 * Math.PI * f / 5000) * 0.4 + (rnd() - 0.5) * 0.2) * 16000; } return p; };
  const find = async (len, places) => {
    const theme = make(len), eps = places.map((at) => { const p = make(66); if (at >= 0) p.set(theme, at * 5000); return p; });
    const d = new I.IntroDetector({});
    d.probe = async () => ({ duration: 0, hasAudio: true, chapters: [] });
    d.decode = async (x) => eps[+x.slice(1)];
    return (await d.detectSeason(eps.map((_, i) => ({ id: i, input: 'e' + i })))).map((e) => (e.intro ? Math.round(e.intro.start) : -1));
  };
  assert.deepStrictEqual(await find(13, [-1, 40, -1, 10]), [-1, -1, -1, -1]);
  assert.deepStrictEqual(await find(13, [5, 40, 20, 10]), [5, 40, 20, 10]);
  assert.deepStrictEqual(await find(25, [-1, 40, 20, -1]), [-1, 40, 20, -1], 'another opening for two of them');
});

test('a broken or malicious subtitle file doesn’t hold the server up', () => {
  const { srtToVtt } = require('../lib/subtitles'), { assToSrt } = require('../lib/subsources');
  // (100 KB of each: 25 s and more before.)
  const t = performance.now();
  for (const x of ['{\\'.repeat(100000), 'm' + ' '.repeat(200000) + 'x']) {
    srtToVtt('1\n00:00:01,000 --> 00:00:02,000\n' + x + '\n');
    assToSrt('Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,' + x);
  }
  assert.ok(performance.now() - t < 5000);
});

test('picture subtitles of a film resumed in the middle are there at once, then those before; the player reads across the seam', { skip: !hasFfmpeg }, async () => {
  const F = require('./picsubs-fixture'), { PicSubs } = require('../lib/picsubs');
  const dir = tmp(), film = path.join(dir, 'film.mkv');
  const pal = [[1, 235, 128, 128, 255], [2, 16, 128, 128, 255]], sets = [];
  for (let i = 0; i < 60; i++) { sets.push({ t: 2 + i * 10, data: F.pgsSet({ num: i * 2, objects: [{ id: 0, x: 700, y: 900, pic: F.box(100 + i, 20) }], palette: pal }) }); sets.push({ t: 5 + i * 10, data: F.pgsSet({ num: i * 2 + 1, state: 0, objects: [] }) }); }
  fs.writeFileSync(path.join(dir, 'p.sup'), F.sup(sets));
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-copyts', '-f', 'lavfi', '-i', 'testsrc=s=64x36:r=1:d=620', '-i', path.join(dir, 'p.sup'), '-map', '0', '-map', '1', '-c:v', 'mpeg4', '-g', '5', '-c:s', 'copy', film]);
  assert.strictEqual(r.status, 0, String(r.stderr));
  const media = { available: true, ffmpegBin: 'ffmpeg', _inputArgs: (i, { seek }) => ['-v', 'error', '-nostdin', ...(seek > 0 ? ['-ss', String(seek)] : []), '-i', i] };
  const T = [{ i: 0, codec: 'hdmv_pgs_subtitle' }];
  const all = async (ps, at) => { let x = ps.index(film, {}, T, 0, 0, at); await until(() => { x = ps.index(film, {}, null, 0); return x.done; }); assert.strictEqual(x.err, ''); return x.idx; };
  const a = new PicSubs(media, path.join(dir, 'a')), b = new PicSubs(media, path.join(dir, 'b'));
  const whole = await all(a, 0), mid = await all(b, 400);
  const data = (ps, e) => ps.read(film, 0, e[2], e[3]).toString('base64');
  assert.ok(mid[0][0] >= 390 && mid[0][0] < 400, 'from where the viewer is: ' + mid[0][0]);
  const sorted = mid.slice().sort((x, y) => x[0] - y[0]);
  assert.strictEqual(whole.length, 120);
  assert.deepStrictEqual(sorted.map((e) => [e[0], e[1], e[4], data(b, e)]), whole.map((e) => [e[0], e[1], e[4], data(a, e)]), 'the same pictures at the same times');
  await until(() => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'b', b.key(film) + '.pics.json'), 'utf8')); } catch { return false; } });
  const kept = new PicSubs(media, path.join(dir, 'b')).index(film, {}, null, 0).idx.map((e) => e[0]);
  assert.deepStrictEqual(kept, whole.map((e) => e[0]), 'kept in order of time');

  // The player: told of the later ones first, then the earlier; its loader gets every packet, right.
  const answers = [['x', mid.slice(20, 70)], ['y', []], ['y', mid.slice(0, 40)], ['y', mid.slice(40)]], asked = []; // (the first reading was stopped)
  let tr = null;
  const PP = { fileSub() {}, _tracks() {}, _resumeSubs() {}, _loadExtras() {}, load() {} };
  const V = { Player: Object.assign(function () {}, { prototype: PP }), picdec: {}, on() {}, t: (s) => s, trackName: () => '', player: { position: 400 },
    api: (u) => { asked.push(u); const [id, idx] = answers.shift(); return { then: (f) => f({ id, codec: 'pgs', idx, done: !answers.length }) }; } };
  function XHR() {} XHR.prototype.open = function (m, u) { this.u = u; };
  XHR.prototype.send = function () { const o = +/o=(\d+)/.exec(this.u)[1], n = +/&n=(\d+)/.exec(this.u)[1], d = b.read(film, 0, o, n); this.status = 200; this.response = d.buffer.slice(d.byteOffset, d.byteOffset + d.length); this.onload(); };
  vm.runInNewContext(web('picsubs.js'), { V, S: {}, window: {}, document: {}, XMLHttpRequest: XHR, setTimeout: (f) => f(), clearTimeout() {}, setInterval: () => 0, clearInterval() {}, Uint8Array, Math, Date, encodeURIComponent, console });
  const p = Object.assign(Object.create(PP), { it: { k: 'k' }, alt: -1, _fileTracks: { subs: [{ i: 0, pic: 'pgs', lang: 'en' }] }, osd() {}, _menuRefresh() {}, picSub(x) { tr = x; if (x) x.start(); } });
  p.fileSub(0);
  assert.match(asked[0], /at=400/); assert.deepStrictEqual(asked.map((u) => /from=(\d+)/.exec(u)[1]), ['0', '50', '0', '40']);
  assert.deepStrictEqual(Array.from(tr.ents, (e) => e.t), whole.map((e) => e[0]));
  const seam = tr.ents.findIndex((e) => e.t >= 390);
  for (let i = 0; i < 4 && !tr.ents.slice(seam - 2, seam + 3).every((e) => e.data); i++) tr.loader(tr, seam - 2, seam + 2);
  tr.loader(tr, 0, 0);
  tr.ents.forEach((e, i) => { if (e.data) assert.strictEqual(Buffer.from(e.data).toString('base64'), data(a, whole[i])); });
  assert.ok(tr.ents.slice(seam - 2, seam + 3).every((e) => e.data) && tr.ents[0].data);
  for (const x of [a, b]) { clearInterval(x._reaper); x.stopAll(); }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('marking an intro: its start is remembered while the dialog is closed to find its end', async () => {
  const sent = [], shown = [];
  const V = { t: (s, o) => s.replace(/\{(\w+)\}/g, (x, k) => (o || {})[k]), fmtDur: (x) => String(x), toast: (m, o) => { V.said = o; }, fail: (e) => { throw e; }, $: () => ({ checked: false, textContent: '' }),
    dialog: (o) => { V.dlg = o; shown.push(o.body); const on = {}; o.onOpen({ addEventListener: (n, f) => { on[n] = f; } }); V.press = (m) => on.click({ target: { closest: () => ({ dataset: { m } }) } }); },
    api: (u, o) => { sent.push(o.body); return Promise.resolve({ intro: { start: o.body.start, end: o.body.end }, credits: null }); } };
  vm.runInNewContext(slice(web('watch.js'), 'V.markersDialog = function', 'V.subtitleStyleDialog = function'), { V });
  const p = { it: { k: 'e', t: 'episode' }, position: 62, duration: 1500, markers: null, _drawMarks() {} };
  V.markersDialog(p); V.press('intro-s');
  p.position = 93; V.markersDialog(p);
  assert.match(shown[1], /62 – \?/);
  V.press('intro-e'); await wait(1);
  assert.deepStrictEqual(sent.map((b) => [b.kind, b.start, b.end, b.dur]), [['intro', 62, 93, 1500]]);
  V.markersDialog(p); assert.match(shown[2], /62 – 93/);
  // One found wrong (62–93), put right: 300–330.
  p.position = 300; V.press('intro-s'); p.position = 330; V.markersDialog(p); assert.match(shown.pop(), /300 – \?/);
  V.press('intro-e'); await wait(1);
  assert.deepStrictEqual([sent.length, sent[1].start, sent[1].end], [2, 300, 330]);
  // Cleared: this one, and at a press the whole season's.
  sent.length = 0; await V.dlg.actions[0].fn();
  assert.deepStrictEqual(sent.map((b) => [b.kind, b.start, b.season]), [['intro', null, false], ['credits', null, false]]);
  V.said.action.fn(); await wait(1);
  assert.deepStrictEqual(sent.slice(2).map((b) => b.season), [true, true]);
  p.it = { k: 'f', t: 'episode' }; p.markers = null; V.markersDialog(p);
  assert.doesNotMatch(shown[3], /62/);
});

test('a season being read for its intros gives its provider’s connections back when somebody else needs them', { skip: process.platform === 'win32' }, async () => {
  const { Markers } = require('../lib/markers');
  const dir = tmp(), bin = path.join(dir, 'ff'), started = path.join(dir, 'started');
  fs.writeFileSync(bin, `#!/bin/sh\necho $$ >> ${started}\nexec sleep 20\n`, { mode: 0o755 });
  const eps = [1, 2, 3, 4].map((e) => ({ k: 'e' + e, t: 'episode', sk: 'S', s: 1, e, n: 'E', src: 'L', alts: [{ l: 'M' }] }));
  const catalog = { get: (k) => eps.find((e) => e.k === k), shows: new Map([['S', eps.map((e) => e.k)]]), extra: new Map() };
  const m = new Markers({ dataDir: dir, catalog, media: { available: true, ffmpegBin: bin, ffprobeBin: bin }, inputOf: (e) => ({ input: 'http://127.0.0.1:9/' + e.k, headers: {} }) });
  const pids = () => { try { return fs.readFileSync(started, 'utf8').trim().split('\n').map(Number); } catch { return []; } };
  const alive = (p) => { try { process.kill(p, 0); return true; } catch { return false; } };
  m.want('e1');
  assert.ok(await until(() => pids().length === 2));
  assert.strictEqual(m.reading, 'L');
  // (The server's own rule: only when there isn't room for the two and the one who wants to watch.)
  const held = new (require('../lib/held').Held)({ used: () => 0 });
  held.take({ list: m.reading, kind: 'intro', n: 2, on: () => !!m.reading, stop: () => m.giveWay() }); // (as server.js does: markers.onRead)
  assert.strictEqual(held.giveWay('L', 4, 2), 0); assert.strictEqual(m.reading, 'L', 'four allowed: room for all');
  held.giveWay('Z', 3, 2); held.giveWay('L', 3, 1); assert.strictEqual(m.reading, 'L', 'another provider; or their own, which they leave');
  await wait(20); assert.ok(pids().every(alive));
  held.giveWay('L', 3, 2);
  assert.ok(await until(() => !m.reading && !pids().some(alive), 3000), 'stopped');
  assert.strictEqual(pids().length, 2, 'and nothing more read');
  assert.ok(m.store.data.seasons['S:1'].failed && !m.store.data.seasons['S:1'].keys, 'another time');
  clearTimeout(m.store._timer);
  await wait(50); fs.rm(dir, { recursive: true, force: true }, () => {});
});

test('a track’s name says its language: not just "SDH", "Surround 5.1" or "UND"', () => {
  const V = { langName: (l) => ({ eng: 'English', en: 'English', fre: 'French', ger: 'German' })[l] || String(l).toUpperCase() };
  vm.runInNewContext(slice(web('player.js'), 'V.trackName = function', '// (Commentaries and audio descriptions'), { V, Intl });
  const n = (lang, title) => V.trackName({ lang, title });
  assert.strictEqual(n('eng', 'SDH'), 'English · SDH');
  assert.strictEqual(n('fre', 'Forced'), 'French · Forced');
  assert.strictEqual(n('eng', 'Surround 5.1'), 'English · Surround 5.1');
  for (const [l, t] of [['eng', 'English SDH'], ['fre', 'Français (forcé)'], ['ger', 'Deutsch'], ['eng', '[ENG] Full'], ['und', 'Main'], ['', 'Main']]) assert.strictEqual(n(l, t), t);
  assert.strictEqual(n('eng', ''), 'English');
  assert.strictEqual(n('und', ''), '');
  assert.strictEqual(V.trackName(undefined), '');
});

test('"IN CINEMAS" is no Indian category, nor "EN CARTELERA" an English one: its films are there for an English household, with what was saved', () => {
  const L = require('../lib/langs'), { Catalog } = require('../lib/catalog');
  const of = (g) => L.detect({ name: 'X', group: g, type: 'movie' }).langs.join();
  for (const g of ['IN CINEMAS', 'IN THEATERS', 'IN THEATRES NOW', 'EN CARTELERA', 'EN SALLES', 'AL CINEMA', 'AU CINEMA']) assert.strictEqual(of(g), '', g);
  for (const [g, l] of [['IN MOVIES', 'hi'], ['IN CINEMAS HINDI', 'hi'], ['UK IN CINEMAS', 'en'], ['EN MOVIES', 'en'], ['AL MOVIES', 'sq'], ['AU SPORTS', 'en']]) assert.strictEqual(of(g), l, g);
  for (const [g, l] of [['TENNIS FRENCH OPEN', ''], ['F1 - SPANISH GP', ''], ['Italian Grand Prix', ''], ['FRENCH OPEN ENGLISH', 'en'], ['FRENCH MOVIES', 'fr'], ['ITALIAN', 'it'], ['US OPEN', 'en'], ['FR | FRENCH OPEN', 'fr']]) assert.strictEqual(of(g), l, g);
  assert.strictEqual(of('IN CINEMAS'), '', 'the same the second time');
  const make = (group) => {
    const l = { id: 'l', name: 'l', type: 'm3u', enabled: true };
    const items = [{ name: 'Heat (1995)', type: 'movie', url: 'http://127.0.0.1/movie/1.mp4', group }, { name: 'EN - Ronin (1998)', type: 'movie', url: 'http://127.0.0.1/movie/2.mp4', group }];
    const c = new Catalog({ lists: { all: () => [l], parsed: new Map([['l', { items, epgUrls: [] }]]) }, epg: null, getSettings: () => ({}) });
    c.keepLangs = () => ({ langs: new Set(['en']), unknown: true });
    c.build();
    return c;
  };
  const c = make('IN CINEMAS');
  assert.deepStrictEqual(c.items.map((x) => x.n).sort(), ['Heat', 'Ronin']);
  // Saved under its key as a Hindi film (3.0.9), found under the new one.
  L.asBefore.on = true;
  let old;
  try { const b = Object.assign(Object.create(Object.getPrototypeOf(c)), c); old = b._item({ id: 'l', type: 'm3u' }, { name: 'Heat (1995)', type: 'movie', url: 'http://127.0.0.1/movie/1.mp4', group: 'IN CINEMAS' }, new Map()); } finally { L.asBefore.on = false; }
  const now = c.items.find((x) => x.n === 'Heat');
  assert.deepStrictEqual(old.lg, ['hi']);
  assert.notStrictEqual(old.k, now.k);
  assert.strictEqual(c.renamed.get(old.k), now.k);
});
