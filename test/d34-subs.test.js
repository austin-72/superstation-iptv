// 3.4.0: subtitles and sound — teletext's letters, what somebody chose for a series, a film's own subtitles in a conversion.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'd34s-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(20); } return false; };
const web = (f) => fs.readFileSync(path.join(__dirname, '..', 'web', 'js', f), 'utf8');
const slice = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, a); const j = s.indexOf(b, i); assert.ok(j > i, b); return s.slice(i, j); };
const plain = (x) => JSON.parse(JSON.stringify(x));

// ---------------------------------------------------------------- teletext, built here from the standard (EN 300 706)
// Hamming 8/4: the four data bits are bits 1, 3, 5, 7 of the byte, the first one sent lowest.
const ham = (v) => { for (let b = 0; b < 256; b++) { if ((((b >> 1) & 1) | ((b >> 3) & 1) << 1 | ((b >> 5) & 1) << 2 | ((b >> 7) & 1) << 3) === v) return b; } };
const rev = (b) => parseInt(b.toString(2).padStart(8, '0').split('').reverse().join(''), 2);
const ham24 = (v) => [((v & 1) << 2) | ((v & 0x0e) << 3), (v >> 4) & 0x7f, (v >> 11) & 0x7f];
const pes = (rows) => new Uint8Array([0x10, ...rows.flatMap((r) => [3, 0x2c, 0, 0, ...r.map(rev)])]);
const addr = (mag, row) => [ham((mag & 7) | ((row & 1) << 3)), ham(row >> 1)];
// c: [C12, C13, C14], as the standard's table of national sets has them.
const head = (mag, page, c = [0, 0, 0], erase = 1) => [...addr(mag, 0), ham(page & 15), ham(page >> 4), ham(0), ham(erase << 3), ham(0), ham(0), ham(0), ham(c[0] << 1 | c[1] << 2 | c[2] << 3), ...Array(32).fill(0x20)];
const line = (mag, row, text) => [...addr(mag, row), ...[...('\x0b\x0b' + text + '\x0a\x0a').padEnd(40)].map((x) => x.charCodeAt(0))];
const beside = (mag, list) => { const t = list.flatMap(([at, mode, d]) => ham24(at | mode << 6 | d << 11)); while (t.length < 39) t.push(...ham24(0x3f | 0x1f << 6)); return [...addr(mag, 26), ham(0), ...t]; };
const decoder = () => { const c = { V: {}, window: {}, Uint8Array, Uint8ClampedArray }; vm.runInNewContext(web('picsubdec.js'), c); return c.V.picdec; };

test('teletext subtitles: each country’s own letters, as the standard numbers them', () => {
  const D = decoder();
  const show = (c, lang, text, extra = []) => { const t = new D.Ttx(0x888, lang); t.feed(pes([head(8, 0x88, c), ...extra, line(8, 20, text)])); return plain(t.feed(pes([head(8, 0x99)])))[0].text; };
  assert.strictEqual(show([1, 0, 0], 'fra', 'D#j@ la f\x5cte, ~a va'), 'Déjà la fête, ça va');
  assert.strictEqual(show([1, 0, 0], 'fra', '#$@[\x5c]^_`{|}~'), 'éïàëêùî#èâôûç', 'French');
  assert.strictEqual(show([0, 0, 1], 'deu', '$[\x5c]{|}~'), '$ÄÖÜäöüß', 'German');
  assert.strictEqual(show([0, 1, 1], 'ita', '[]`{|}~'), '°→ùàòèì', 'Italian');
  assert.strictEqual(show([1, 1, 0], 'ces', '[\x5c]`{|}~'), 'ťžýéáěúš', 'Czech');
  assert.strictEqual(show([1, 0, 1], 'spa', '@[\x5c]^_`|'), '¡áéíóú¿ñ', 'Spanish');
  assert.strictEqual(show([0, 1, 0], 'swe', '[\x5c]{|}'), 'ÄÖÅäöå', 'Swedish');
  assert.strictEqual(show([0, 0, 0], 'eng', '#5 @ 9'), '£5 @ 9', 'English');
  // A channel that leaves the set to the receiver's country: by the language it lists the page under.
  assert.strictEqual(show([0, 0, 0], 'pol', 'Dzi`kuj@ {|}~ # 5'), 'Dziękują żśłź # 5', 'Polish');
  // Letters the rows can't hold are sent beside them: É over an E, œ, «.
  assert.strictEqual(show([1, 0, 0], 'fra', 'Ecoute ton coeur', [beside(8, [[40 + 20, 4, 0], [2, 0x12, 0x45], [14, 0x0f, 0x7a], [15, 0x0f, 0x7a], [63, 0x1f, 0]])]), 'Écoute ton cœœur');
});

// ---------------------------------------------------------------- what was chosen
/** The player's choosing of tracks, as in the page: player.js's own parts, then the files that add to it. */
const chooser = (prefs, over = {}) => {
  const pl = web('player.js'), on = {};
  const V = { pref: (k) => prefs[k], setPref: (k, v) => { prefs[k] = v; (on.prefs || []).forEach((f) => f(k)); }, on: (e, f) => { (on[e] = on[e] || []).push(f); }, t: (s, o) => s.replace(/\{(\w+)\}/g, (m, k) => o[k]), langName: (c) => ({ fra: 'French', fre: 'French', fr: 'French', eng: 'English', en: 'English', ara: 'Arabic', jpn: 'Japanese', ja: 'Japanese' }[c] || String(c || '').toUpperCase()), $: () => null, picdec: {}, emit() {} };
  V.Player = function () {};
  const S = { data: { prefs }, settings: {}, profile: { langs: ['en'] } };
  const ctx = vm.createContext({ V, S, PP: V.Player.prototype, window: {}, document: {}, Object, JSON, setTimeout: (f) => f(), clearTimeout() {}, setInterval: () => 0, clearInterval() {}, Intl, console, location: { origin: '' } });
  const part = (a, b) => vm.runInContext(slice(pl, a, b), ctx);
  part('PP._wantAudio = function', '/**\n * A point in what');
  part('PP._keepPicks = function', '/**\n * Played straight from the provider, in a browser');
  part('var sameLang = function', '  /** For videos: subtitle/audio tracks inside the file');
  part('PP._resumeSubs = function', '  /** Turns on a subtitle track read from the file');
  vm.runInContext('PP.fileSub = function (i) { this._fileSub = i; this._noteSub(i); }; PP.fileAudio = function (i) { this.audioTrack = i; }; PP.load = function () {}; PP._loadExtras = function () {}; PP._menuRefresh = function () {}; PP.osd = function (x) { this.said = x; };', ctx);
  part('PP._tracks = function', '  // ------------------------------------------------------------ menus');
  for (const f of ['picsubs.js', 'trackmem.js']) vm.runInContext(web(f), ctx);
  const mk = (it, tracks) => Object.assign(new V.Player(), { it, alt: -1, _fileSub: -1, levels: [], video: { textTracks: [], audioTracks: null }, vod: true, _fileTracks: tracks }, over);
  S.settings.ffmpeg = true;
  return { V, S, prefs, mk, play: (was, it, tracks) => { const p = mk(was, null); p._pick = null; p._keepPicks(it, { a: null, s: null, off: false }); p.it = it; p._fileTracks = tracks; p._resumeSubs(); return p; } };
};
const FILE = { audio: [{ i: 0, lang: 'eng', def: true }, { i: 1, lang: 'jpn' }], subs: [{ i: 0, lang: 'ara', text: true }, { i: 1, lang: 'eng', title: 'Signs & Songs', text: true }, { i: 2, lang: 'eng', title: 'English SDH', text: true }, { i: 3, lang: 'eng', text: true }, { i: 4, lang: 'fre', text: true }] };

test('the C key turns on the viewer’s own language, whole subtitles, whatever comes first in the file', () => {
  const c = chooser({}), p = c.mk({ k: 'f', t: 'movie' }, FILE);
  p.toggleSubs();
  assert.strictEqual(p._fileSub, 3, 'English, not Arabic, nor only the signs: ' + p.said);
  p.toggleSubs(); assert.strictEqual(p._fileSub, -1, 'off again');
  p._tracks().subs.items.filter((x) => x.lang === 'fre')[0].fn(); p.toggleSubs(); p.toggleSubs();
  assert.strictEqual(p._fileSub, 4, 'on again: the ones that were on');
  // None in the file: what can be found online is offered, where that's set up.
  let found = 0; c.V.findSubtitles = () => found++;
  const q = c.mk({ k: 'f', t: 'movie' }, { audio: [], subs: [] }); q.toggleSubs(); assert.strictEqual(found, 0);
  c.S.settings.subtitles = true; q.toggleSubs(); assert.strictEqual(found, 1); assert.strictEqual(q.said, 'No subtitles for this');
  c.mk({ k: 'ch', t: 'live' }, null).toggleSubs(); assert.strictEqual(found, 1, 'not for a channel');
});

test('subtitles and sound chosen for a series, a film or a channel are there the next time', () => {
  const c = chooser({}), ep = (n) => ({ k: 'e' + n, sk: 's', t: 'episode' });
  const p = c.mk(ep(1), FILE);
  p._tracks().subs.items.filter((x) => x.lang === 'fre')[0].fn();
  p._tracks().audio.items[1].fn();
  assert.deepStrictEqual(plain(c.prefs.picks), { s: { s: 'fre', a: 'jpn' } }, 'kept with the profile, for the series');
  // Another day: the player starts from nothing, and this episode's tracks are in another order.
  const q = c.play(null, ep(2), { audio: FILE.audio, subs: [{ i: 0, lang: 'eng', text: true }, { i: 1, lang: 'fra', text: true }] });
  assert.strictEqual(q._fileSub, 1); assert.deepStrictEqual(plain(q._wantAudio()), { lang: 'jpn' });
  assert.strictEqual(c.play(null, { k: 'e9', sk: 'other', t: 'episode' }, FILE)._fileSub, -1, 'another series: as always');
  // The kind is kept too: SDH stays SDH; whole ones don't become "Signs & Songs", first in the file.
  const r = c.play(ep(2), ep(3), FILE); r._tracks().subs.items[3].fn();
  assert.strictEqual(c.play(null, ep(4), { audio: [], subs: [{ i: 0, lang: 'eng', text: true }, { i: 1, lang: 'eng', title: 'SDH', text: true }] })._fileSub, 1);
  r._tracks().subs.items[4].fn();
  assert.strictEqual(c.play(null, ep(4), FILE)._fileSub, 3);
  // Two that read the same: told apart by a number, and the one chosen is the one that's there.
  const twins = { audio: [], subs: [{ i: 0, lang: 'eng', text: true }, { i: 1, lang: 'eng', text: true }, { i: 2, lang: 'fre', text: true }] };
  const w = c.play(null, { k: 'w1', sk: 'w', t: 'episode' }, twins);
  assert.deepStrictEqual(plain(w._tracks().subs.items.map((x) => x.label)), ['Off', 'English', 'English 2', 'French']);
  w._tracks().subs.items[2].fn(); w.toggleSubs(); w.toggleSubs(); assert.strictEqual(w._fileSub, 1, 'off and on again');
  assert.strictEqual(c.play(null, { k: 'w2', sk: 'w', t: 'episode' }, twins)._fileSub, 1);
  assert.strictEqual(c.play(null, { k: 'w3', sk: 'w', t: 'episode' }, { audio: [], subs: twins.subs.slice(1) })._fileSub, 1, 'one only: that one');
  delete c.prefs.picks.w;
  // Sound tracks that don't say their language: by number, where there is one of that number.
  const mute = { audio: [{ i: 0 }, { i: 1 }], subs: [] }, moved = [];
  const t = c.play(null, { k: 't1', sk: 't', t: 'episode' }, mute); t._tracks().audio.items[1].fn();
  const next = (f) => { const x = c.play(null, { k: 't2', sk: 't', t: 'episode' }, f); x.fileAudio = (i) => moved.push(i); return x; };
  const t2 = next(mute); assert.deepStrictEqual(plain(t2._wantAudio()), { i: 1, lang: 'en' }, 'asked of a conversion'); t2._keptAudio(); t2._keptAudio();
  assert.deepStrictEqual(moved, [1], 'and where it plays straight from the provider, once');
  const t3 = next({ audio: [{ i: 0 }], subs: [] }); t3._keptAudio(); assert.deepStrictEqual(moved, [1]); assert.strictEqual(t3._audioPick, null);
  t._tracks().audio.items[0].fn(); assert.strictEqual(c.prefs.picks.t, undefined, 'the first again: as always');
  // Off is a choice where they'd come on by themselves.
  c.prefs.subsMode = 'always';
  const o = c.play(null, { k: 'm', t: 'movie' }, FILE); assert.strictEqual(o._fileSub, 3);
  o._tracks().subs.items[0].fn();
  assert.strictEqual(c.play(null, { k: 'm', t: 'movie' }, FILE)._fileSub, -1, 'off for this film');
  // A channel: its captions in the language chosen there.
  const ch = c.mk({ k: 'ch', t: 'live' }, null); ch.vod = false; ch._notePick('subs', { label: 'French (captions)', lang: 'fr' });
  const ch2 = c.mk({ k: 'x', t: 'live' }, null); ch2._keepPicks({ k: 'ch', t: 'live' }, {});
  assert.strictEqual(ch2._subLang(), 'fr'); assert.ok(ch2._subsWanted('en'));
  // A newer wish in Settings, for everything: the older choices give way, those for the sound stay.
  c.V.setPref('subsMode', 'off');
  assert.deepStrictEqual(plain(c.prefs.picks), { s: { a: 'jpn' } });
  // The very file found online for a film is on again there, until it's turned off.
  const film = { k: 'm', t: 'movie' }, F1 = { u: '/api/opensubs/file/ab?k=m', l: 'English (SubDL)', s: 'en' };
  c.V.foundSub.note(film, F1);
  assert.deepStrictEqual(plain(c.play(null, film, FILE)._extKeep), { k: 'm', url: F1.u, label: F1.l, lang: 'en' });
  assert.strictEqual(c.play(null, { k: 'm2', t: 'movie' }, FILE)._extKeep, undefined);
  c.V.foundSub.note({ k: 'bad', t: 'movie' }, { u: 'https://elsewhere/x.vtt', l: 'x', s: 'en' }); assert.strictEqual(c.V.foundSub.of({ k: 'bad' }), null, 'only the server’s own');
  for (let i = 0; i < 70; i++) c.V.foundSub.note({ k: 'n' + i }, F1); assert.strictEqual(Object.keys(c.prefs.foundSubs).length, 60);
  c.V.foundSub.note(film, F1); c.V.foundSub.note(film, null); assert.strictEqual(c.play(null, film, FILE)._extKeep, undefined);
  c.V.foundSub.note(film, F1); c.V.setPref('subLang', 'fr'); assert.deepStrictEqual(plain(c.prefs.foundSubs), {}, 'another language wanted since');
  // Not with the history paused, and no more than 300.
  c.prefs.historyPaused = true; p._tracks().subs.items[4].fn(); assert.strictEqual(c.prefs.picks.s.s, undefined);
  c.prefs.historyPaused = false;
  for (let i = 0; i < 320; i++) c.mk({ k: 'f' + i, t: 'movie' }, null)._notePick('subs', { label: 'x', lang: 'eng' });
  assert.strictEqual(Object.keys(c.prefs.picks).length, 300); assert.ok(c.prefs.picks.f319 && !c.prefs.picks.f0);
});

// ---------------------------------------------------------------- a film's own subtitles, in its conversion
test('a film being converted has its own subtitles from that conversion, over its one connection, wherever it starts', { skip: !hasFfmpeg, timeout: 120000 }, async () => {
  const http = require('http'), F = require('./picsubs-fixture'), { Media } = require('../lib/media');
  const dir = tmp(), film = path.join(dir, 'film.mkv'), at = (s) => new Date(s * 1000).toISOString().slice(11, 19) + ',000';
  let srt = '';
  for (let i = 0; i < 60; i++) srt += `${i + 1}\n${at(i * 2 + 1)} --> ${at(i * 2 + 2)}\n${i === 40 ? '{\\an8}I <3 you' : 'Line ' + i}\n\n`;
  fs.writeFileSync(path.join(dir, 's.srt'), srt);
  fs.writeFileSync(path.join(dir, 'one.srt'), '1\n00:01:30,000 --> 00:01:32,000\nOnly this\n');
  fs.writeFileSync(path.join(dir, 'v.mkv'), F.mkv({ tracks: [{ num: 1, codec: 'S_VOBSUB', priv: F.IDX(720, 480, [0, 0xffffff, 0x808080, 0, 0xffff00, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) }], packets: [[1, 2], [85, 2], [99, 3]].map(([t, d], n) => ({ track: 1, t, d, data: F.vobPacket({ x: 200 + n * 20, y: 400, pic: F.box(300, 40, { frame: 2, fill: 1 }), end: d }) })) }));
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-copyts', '-f', 'lavfi', '-i', 'testsrc=s=128x72:r=10:d=120', '-f', 'lavfi', '-i', 'sine=d=120', '-i', path.join(dir, 's.srt'), '-i', path.join(dir, 'one.srt'), '-i', path.join(dir, 'v.mkv'),
    '-map', '0', '-map', '1', '-map', '2', '-map', '3', '-map', '4', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '70', '-c:a', 'ac3', '-c:s:0', 'srt', '-c:s:1', 'ass', '-c:s:2', 'copy', film]);
  assert.strictEqual(r.status, 0, String(r.stderr));
  const size = fs.statSync(film).size;
  let open = 0;
  const srv = http.createServer((req, res) => {
    const from = +((/bytes=(\d+)-/.exec(req.headers.range || '') || [])[1] || 0);
    res.writeHead(206, { 'Accept-Ranges': 'bytes', 'Content-Length': size - from, 'Content-Range': `bytes ${from}-${size - 1}/${size}` });
    open++;
    fs.createReadStream(film, { start: from }).pipe(res);
    res.on('close', () => open--);
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${srv.address().port}/film.mkv`;
  const m = new Media({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', hwaccel: '' }, dir, () => ({ userAgent: 'x', transcodePreset: 'ultrafast' }));
  await m.detect();
  await until(() => m.available && m.probeAvailable);
  const subs = (await m.probe(film)).subs;
  assert.deepStrictEqual(subs.map((x) => x.text), [true, true, false]);
  try {
    for (const [how, o] of [['from the start', {}], ['from the middle, on the file’s clock', { seek: 80, keyed: true }], ['from the middle', { seek: 80 }], ['the picture converted too', { seek: 80, video: 'h264' }]]) {
      const s = await m.startSession({ input: url, headers: {}, live: false, owner: 'p1', subs, ...o });
      assert.strictEqual(m.withSubs(url, 'p2', 0), null, 'its viewer’s only');
      assert.strictEqual(m.withSubs(url, 'p1', 0), s, how);
      const first = await m.textSubs.beside(s, url, 0, { at: o.seek || 0 });
      assert.ok(first.cues.length, how + ': something at once');
      assert.ok(await until(() => open <= 1, 500), how + ': over one connection'); // (ffmpeg opens the place it jumps to before it lets go of the start)
      await until(() => s.exited, 30000);
      const rest = await m.textSubs.beside(s, url, 0, { got: first.n });
      const all = first.cues.concat(rest.cues).filter((c) => c[0] >= (o.seek || 0));
      assert.ok(rest.done, how);
      assert.deepStrictEqual(all.map((c) => [Math.round(c[0] * 50) / 50, Math.round(c[1] * 50) / 50]), Array.from({ length: 60 }, (x, i) => [i * 2 + 1, i * 2 + 2]).filter((c) => c[0] >= (o.seek || 0)), how + ': each at its time');
      assert.deepStrictEqual(all.find((c) => Math.abs(c[0] - 81) < 0.02).slice(2), ['I &lt;3 you', ' line:0']);
      assert.deepStrictEqual((await m.textSubs.beside(s, url, 1, { at: 1 })).cues.map((c) => [Math.round(c[0] * 50) / 50, Math.round(c[1] * 50) / 50, ...c.slice(2)]), [[90, 92, 'Only this', '']], how + ': one that says little');
      const pic = s.aside.tracks.get(2); // (times to 20 ms: ffmpeg 6, which GitHub's computers have, is 6 ms later than 8)
      assert.deepStrictEqual(pic.idx.map((x) => Math.round(x[0] * 50) / 50).filter((t) => t >= (o.seek || 0)), (o.seek ? [] : [1]).concat([85, 99]), how + ': pictures');
      assert.match(pic.priv, /palette/);
      const last = pic.idx[pic.idx.length - 1];
      assert.strictEqual(s.aside.read(2, last[2], last[3]).length, last[3]);
      assert.deepStrictEqual(await m.textSubs.beside(s, url, 0, { got: 'another.3' }), { again: true }, 'after a jump: from the start of it');
      if (!o.seek) assert.ok(await until(() => m.textSubs.known(url, 0)), 'read whole: kept');
      if (!o.seek) fs.unlinkSync(m.textSubs.file(url, 0));
      m.stopSession(s.id);
    }
    // The same person on two screens: each from its own.
    const s1 = await m.startSession({ input: url, headers: {}, live: false, owner: 'p1', subs }), s2 = await m.startSession({ input: url, headers: {}, live: false, owner: 'p1', subs, seek: 80, keyed: true });
    assert.strictEqual(m.withSubs(url, 'p1', 0, { offset: 0 }), s1); assert.strictEqual(m.withSubs(url, 'p1', 0, { offset: s2.offset }), s2);
    assert.strictEqual(m.withSubs(url, 'p1', 0, { id: s1.id, offset: 80 }), s1);
    m.stopSession(s1.id); m.stopSession(s2.id);
    // Only ones that can't be copied as text: nothing is added (an output with nothing named in it is given the film).
    const none = await m.startSession({ input: url, headers: {}, live: false, owner: 'p1', subs: [{ i: 0, codec: 'dvb_teletext', text: true }] });
    assert.ok(none.isReady && !none.aside && !fs.existsSync(path.join(none.dir, 'subs.mkv'))); m.stopSession(none.id);
    // One whose subtitles can't be copied plays without.
    const bad = await m.startSession({ input: url, headers: {}, live: false, owner: 'p1', subs: [{ i: 9, codec: 'srt', text: true }] });
    assert.ok(bad.isReady && !bad.aside); m.stopSession(bad.id);
    assert.ok(m._noSide.has(url), 'and isn’t tried with them again at each jump');
  } finally { m.stopAll(); srv.closeAllConnections(); srv.close(); await wait(600); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('lines stand on their bottom edge in every browser: one above the other, clear of the controls', () => {
  const pl = web('player.js');
  // How each kind of browser draws a box given a percentage: by its bottom edge (lineAlign), its top edge, or the point as far down it.
  const kinds = {
    'Firefox, Safari': { ua: 'Firefox/140.0', proto: { lineAlign: 'start' }, box: (c, h, H) => (c.lineAlign === 'end' ? [c.line / 100 * H - h, c.line / 100 * H] : [c.line / 100 * H, c.line / 100 * H + h]) },
    'Chrome, Edge, Android, newer TVs': { ua: 'Mozilla/5.0 (SMART-TV; Linux; Tizen 7.0) AppleWebKit/537.36 Chrome/94.0.4606.31 TV Safari/537.36', proto: {}, box: (c, h, H) => [c.line / 100 * H, c.line / 100 * H + h] },
    'a 2018 TV': { ua: 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 Chrome/53.0.2785.34 Safari/537.36', proto: {}, box: (c, h, H) => [c.line / 100 * (H - h), c.line / 100 * (H - h) + h] },
    'a PlayStation': { ua: 'Mozilla/5.0 (PlayStation; PlayStation 4/11.50) AppleWebKit/605.1.15 Version/14.0 Safari/605.1.15', proto: {}, box: (c, h, H) => [c.line / 100 * (H - h), c.line / 100 * (H - h) + h] },
  };
  for (const [name, k] of Object.entries(kinds)) {
    const PP = {}, VTTCue = function () {};
    VTTCue.prototype = k.proto;
    const document = { createElement: () => ({ getContext: () => ({ measureText: (s) => ({ width: s.length * 20 }) }) }) };
    vm.runInNewContext(slice(pl, 'PP._cueBox = function', 'PP._watchCueSize = function') + slice(pl, 'PP._cueTall = function', 'PP.screenshot = function'), { PP, window: { VTTCue, innerWidth: 1920, innerHeight: 1080 }, navigator: { userAgent: k.ua }, document, Math, Array, String, V: { $: (q) => ({ getBoundingClientRect: () => ({ height: q === '.vp-ctrl' ? 250 : 100 }) }) } });
    const tt = [], p = Object.assign(Object.create(PP), { fit: 'contain', _cueAt: 49, video: { clientWidth: 1920, clientHeight: 1080, videoWidth: 1920, videoHeight: 1080, textTracks: tt }, el: { classList: { contains: () => idle } } });
    const mk = (text, line) => ({ text, line: line === undefined ? 'auto' : line, snapToLines: true });
    let idle = true;
    const one = mk('One line'), two = mk('Two lines\nat once'), sign = mk('SIGN', 0);
    const box = (c) => k.box(c, PP._cueTall.call(p, c, 1920), 1080);
    tt[0] = { mode: 'showing', kind: 'subtitles', activeCues: [one, two, sign] };
    p._placeCues();
    const near = (a, b, what) => assert.ok(Math.abs(a - b) < 3, `${name}: ${what}: ${a}, not ${b}`);
    near(box(one)[1], 1080 * 0.95, 'just above the bottom of the picture');
    near(box(two)[1], box(one)[0], 'the other one on top of it');
    assert.ok(box(sign)[0] >= 40 && box(sign)[1] < 130, name + ': the sign at the top');
    idle = false; p._placeCues();
    near(box(one)[1], 880, 'above the controls');
  }
});

// ---------------------------------------------------------------- closed captions on raw channels
const u32 = (n) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const mbox = (type, ...parts) => { const d = Buffer.concat(parts.map((x) => Buffer.from(x))); return Buffer.concat([Buffer.from(u32(d.length + 8)), Buffer.from(type), d]); };
/** A piece of video as mpegts.js makes it: frames [{ cc: [[flags, a, b]…], cts }], 40 ms each, in decoding order. */
const piece = (from, frames, hevc) => {
  const nal = (b) => [...u32(b.length), ...b];
  const data = frames.map((f) => {
    const pay = [0xb5, 0, 0x31, 0x47, 0x41, 0x39, 0x34, 3, 0x40 | f.cc.length, 0xff, ...f.cc.flat(), 0xff], esc = [];
    let z = 0;
    for (const x of [4, pay.length, ...pay, 0x80]) { if (z >= 2 && x <= 3) { esc.push(3); z = 0; } esc.push(x); z = x ? 0 : z + 1; }
    return Buffer.from([...nal(hevc ? [70, 1, 80] : [9, 240]), ...nal([...(hevc ? [39 << 1, 1] : [6]), 5, 2, 1, 1, 0x80]), ...nal([...(hevc ? [39 << 1, 1] : [6]), ...esc]), ...nal([hevc ? 2 : 0x65, ...Array(50).fill(6)])]);
  });
  const trun = mbox('trun', [0, 0, 15, 1], u32(frames.length), u32(0), ...frames.map((f, i) => [...u32(40), ...u32(data[i].length), 0, 0, 0, 0, ...u32(f.cts || 0)]));
  return new Uint8Array(Buffer.concat([mbox('moof', mbox('mfhd', u32(0), u32(1)), mbox('traf', mbox('tfhd', u32(0), u32(1)), mbox('tfdt', u32(0), u32(from)), mbox('sdtp', u32(0), frames.map(() => 0)), trun)), mbox('mdat', ...data)])).buffer;
};
const odd = (c) => { let n = 0; for (let k = 0; k < 7; k++) n += (c >> k) & 1; return n % 2 ? c : c | 128; };
const say = (s) => { const o = []; for (let i = 0; i < s.length; i += 2) o.push([s.charCodeAt(i), i + 1 < s.length ? s.charCodeAt(i + 1) : 0]); return o; };

test('closed captions inside a raw channel are read on their way to the browser, and shown as they are typed', () => {
  const tracks = {}, V = { Player: function () {}, picdec: { Ttx: function () {} }, PicTrack: function () {}, on() {}, pref: () => null, t: (s) => s, langName: (l) => ({ en: 'English', es: 'Spanish', fr: 'French' }[l] || l), lang2: (l) => String(l || '').slice(0, 2), $: () => null, picDraw() {} };
  const pl = web('player.js');
  const ctx = vm.createContext({ V, S: {}, document: {}, console, setTimeout, clearTimeout, Uint8Array, URL, performance, navigator: { userAgent: '' }, location: { href: 'http://x/' } });
  ctx.self = ctx.window = ctx;
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'vendor', 'hls.min.js'), 'utf8'), ctx);
  vm.runInContext(slice(pl, 'V.capLangs = function', '// (Commentaries and audio descriptions'), ctx);
  // mpegts.js, as much of it as is used.
  const through = [];
  ctx.mpegts = { Events: {} };
  V.Player.prototype._attachTs = function () { this.mts = { on() {}, mediaInfo: { videoCodec: this.codec }, _player_engine: { _mse_controller: { appendMediaSegment: (s) => through.push(s) } } }; };
  V.Player.prototype._tick = V.Player.prototype.load = V.Player.prototype._attachHls = function () {};
  vm.runInContext(web('captions.js'), ctx);
  const run = (codec, it, pieces) => {
    const p = V.player = Object.assign(new V.Player(), { it, codec, video: { currentTime: 0, textTracks: [] }, _menuRefresh() {} });
    p._attachTs('x');
    for (const x of pieces) p.mts._player_engine._mse_controller.appendMediaSegment({ type: 'video', data: x });
    return plain((p._live ? p._live.tracks : []).map((t) => ({ label: t.label, lang: t.lang, ents: t.ents.map((e) => [Math.round(e.t * 1000) / 1000, e.text, e.top]) })));
  };
  const empty = [[0xfc, 0x80, 0x80], [0xfd, 0x80, 0x80]];
  const first = (x) => [[0xfc, odd(x[0]), odd(x[1])], [0xfd, 0x80, 0x80]];
  const pop = (row, s) => [[0x14, 0x20], [0x14, 0x20], [0x14, 0x2e], [0x14, 0x2e], row, row, ...say(s), [0x14, 0x2f], [0x14, 0x2f]];
  for (const hevc of [false, true]) {
    // Two captions of pictures sent in another order than they're shown in (I P B B), cut in the middle.
    const pairs = [...pop([0x14, 0x70], 'HELLO THERE'), ...pop([0x11, 0x50], 'ABOVE'), [0x14, 0x2c], [0x14, 0x2c]];
    while (pairs.length % 3 !== 1) pairs.push(null);
    const shown = pairs.map((x, i) => ({ i, cc: x ? first(x) : empty }));
    const order = [shown[0]]; for (let i = 1; i < shown.length; i += 3) order.push(shown[i + 2], shown[i], shown[i + 1]);
    const frames = order.map((f, k) => ({ cc: f.cc, cts: (f.i - k) * 40 + 80 }));
    const at = (n) => Math.round(1000 + 80 + n * 40) / 1000;
    const a = pop([0x14, 0x70], 'HELLO THERE').length - 2, b = a + 2 + pop([0x11, 0x50], 'ABOVE').length - 2;
    const extra = Array.from({ length: 3 }, () => ({ cc: empty, cts: 80 }));
    const got = run(hevc ? 'hvc1.1.6.L93' : 'avc1.64001f', { t: 'live', lg: ['fr'] }, [piece(1000, frames.slice(0, 9), hevc), piece(1000 + 360, frames.slice(9), hevc), piece(1000 + frames.length * 40, extra, hevc)]);
    assert.deepStrictEqual(got, [{ label: 'French (captions)', lang: 'fr', ents: [[at(a), 'HELLO THERE', false], [at(b), 'ABOVE', true], [at(b + 2), '', false]] }], hevc ? 'HEVC' : 'H.264');
  }
  assert.strictEqual(through.length, 6, 'the video goes on as it was');
  // Typed line by line, as most live programmes are: each pair at once, not when the line is done. The third is Spanish.
  const typed = [[0x14, 0x25], [0x14, 0x25], [0x14, 0x2d], [0x14, 0x2d], [0x14, 0x70], [0x14, 0x70], ...say('LIVE')].map((x) => ({ cc: [[0xfc, 0x80, 0x80], [0xfd, odd(x[0]), odd(x[1])]] }));
  assert.deepStrictEqual(run('avc1.64001f', { t: 'live' }, [piece(0, typed)]).map((t) => [t.label, t.ents.map((e) => e[1])]), [['Spanish (captions)', ['LI', 'LIVE']]]);
  assert.deepStrictEqual(run('avc1.64001f', { t: 'live' }, [piece(0, [{ cc: empty }, { cc: empty }])]), [], 'a channel that sends empty ones has none');
});

test('on live TV: subtitles for the hard of hearing when they’re the only ones; what’s turned on goes along while zapping', () => {
  const c = chooser({ subsMode: 'always', subLang: 'fr' });
  const V = c.V, src = web('captions.js');
  let on = null;
  const auto = vm.runInNewContext('(() => { ' + slice(src, 'function autoPick(p) {', '  // Captions appear in the middle of playing') + ' return autoPick; })()', { V: Object.assign({ lang2: (l) => ({ fra: 'fr', eng: 'en' }[l] || String(l).slice(0, 2)) }, V), S: c.S, String, ttxTrack: (t) => t });
  const at = (labels, pick) => { on = null; const p = c.mk({ k: 'c', t: 'live' }, null); Object.assign(p, { started: true, _pick: pick || null, _live: { tracks: labels.map((l) => ({ label: l, lang: 'fra', kind: 'ttx' })) }, picSub: (t) => { on = t.label; } }); auto(p); return on; };
  assert.strictEqual(at(['French (hard of hearing)']), 'French (hard of hearing)');
  assert.strictEqual(at(['French (hard of hearing)', 'French']), 'French');
  assert.strictEqual(at(['French', 'French (hard of hearing)'], { s: 'fra', r: 1 }), 'French (hard of hearing)', 'chosen before');
  // Zapping.
  const d = chooser({}), p = d.mk({ k: 'one', t: 'live' }, null), zap = (k, t) => { p._keepPicks({ k, t: t || 'live' }, {}); p.it = { k, t: t || 'live' }; return p._pick && p._pick.s; };
  p._notePick('subs', { label: 'English (captions)', lang: 'en' });
  assert.strictEqual(zap('two'), 'en'); assert.strictEqual(zap('three'), 'en', 'on and on');
  p._notePick('subs', null);
  assert.strictEqual(zap('four'), '-', 'off: off');
  assert.strictEqual(zap('one'), 'en', 'as it was chosen there');
  assert.strictEqual(zap('five'), null, 'from what is kept for one channel, not to the others');
  p._notePick('subs', { label: 'English (captions)', lang: 'en' });
  assert.strictEqual(zap('film', 'movie'), null, 'nor to a film');
  assert.deepStrictEqual(Object.keys(d.prefs.picks), ['one', 'five']);
});

test('a film in one’s own language shows its foreign lines, with subtitles set to "when it’s in another language"', () => {
  const c = chooser({ subsMode: 'foreign', audioLang: 'en' }), subs = [{ i: 0, lang: 'eng', text: true }, { i: 1, lang: 'fre', text: true, forced: true }, { i: 2, lang: 'eng', text: true, forced: true }];
  const film = (audio, s) => c.play(null, { k: 'm', t: 'movie' }, { audio: [{ i: 0, lang: audio }], subs: s || subs })._fileSub;
  assert.strictEqual(film('eng'), 2); assert.strictEqual(film('jpn'), 0, 'in another language: everything');
  assert.strictEqual(film('eng', subs.slice(0, 2)), -1, 'nothing apart: nothing');
  c.prefs.subsMode = 'off'; assert.strictEqual(film('eng'), -1);
});

// ---------------------------------------------------------------- subtitles made from the sound
test('subtitles being made go on after a restart, from the sound already read; nothing half-made is left behind', { skip: !hasFfmpeg, timeout: 60000 }, async () => {
  const { SubGen, idOf } = require('../lib/subgen');
  const dir = tmp(), data = path.join(dir, 'data'), g20 = path.join(data, 'gen-subs'), bin = path.join(dir, 'whisper-cli'), model = path.join(dir, 'ggml-base.bin'), film = path.join(dir, 'film.mkv');
  fs.writeFileSync(model, 'x');
  fs.writeFileSync(bin, `#!${process.execPath}
const fs = require('fs'), a = process.argv.slice(2), get = (k) => a[a.indexOf(k) + 1];
if (a.includes('--help')) { console.error('-ovtt'); process.exit(0); }
fs.appendFileSync(${JSON.stringify(path.join(dir, 'asked'))}, get('-l') + ' ' + fs.statSync(get('-f')).size + '\\n');
setTimeout(() => { fs.writeFileSync(get('-of') + '.vtt', 'WEBVTT\\n\\n00:00:01.000 --> 00:00:02.000\\nHi\\n\\n'); }, fs.existsSync(${JSON.stringify(path.join(dir, 'slow'))}) ? 30000 : 0);
`, { mode: 0o755 });
  // Its first sound track is a commentary of 1 s less, in another language.
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=d=3', '-f', 'lavfi', '-i', 'sine=d=4', '-map', '0', '-map', '1', '-c:a', 'ac3', '-metadata:s:a:0', 'language=eng', '-metadata:s:a:0', 'title=Commentary', '-metadata:s:a:1', 'language=fre', film]);
  assert.strictEqual(r.status, 0, String(r.stderr));
  const asked = () => { try { return fs.readFileSync(path.join(dir, 'asked'), 'utf8').trim().split('\n'); } catch { return []; } };
  const notes = [], deps = { ffmpeg: () => ({ bin: 'ffmpeg', available: true, netArgs: () => [] }), notify: (j, w) => notes.push(w + ' ' + j.k + ' ' + j.pid), sound: async () => 1, spoken: (t) => ({ fre: 'fr', eng: 'en' }[t] || '') };
  const mk = () => new SubGen(data, deps, { bin, model }).detect();
  const a = mk();
  try {
    fs.writeFileSync(path.join(dir, 'slow'), '');
    a.start({ k: 'm1', name: 'One', input: film, local: true, pid: 'p1' });
    a.start({ k: 'e2', sk: 's', name: 'Two', input: film, local: true, pid: 'p2' });
    assert.ok(await until(() => asked().length === 1), 'being written');
    a.stop(); await wait(100); // (the server ends)
    assert.deepStrictEqual(notes, [], 'nobody is told it failed');
    fs.unlinkSync(path.join(dir, 'slow'));
    fs.writeFileSync(path.join(g20, 'f'.repeat(20) + '.wav'), 'left by an older version');
    const wav = fs.statSync(path.join(g20, idOf('m1') + '.wav')).mtimeMs;
    const b = mk(), left = b.left();
    assert.deepStrictEqual(left.map((j) => [j.k, j.sk, j.pid, j.heard, j.lang]), [['m1', undefined, 'p1', true, 'fr'], ['e2', 's', 'p2', undefined, undefined]]);
    assert.ok(!fs.existsSync(path.join(g20, 'f'.repeat(20) + '.wav')), 'what no job needs is cleared away');
    assert.strictEqual(fs.statSync(path.join(g20, idOf('m1') + '.wav')).mtimeMs, wav);
    for (const j of left) b.start({ k: j.k, sk: j.sk, name: j.name, input: j.heard ? path.join(dir, 'gone.mkv') : film, local: true, pid: j.pid, heard: j.heard, lang: j.lang });
    assert.ok(await until(() => notes.length === 2, 15000), JSON.stringify(notes));
    assert.deepStrictEqual(notes, ['done m1 p1', 'done e2 p2']);
    assert.strictEqual(new Set(asked()).size, 1); assert.ok(/^fr 1[23]\d{4}$/.test(asked()[0]), 'the film’s own sound, in its own language: ' + asked()[0]);
    assert.strictEqual(b.made('m1').lang, 'fr');
    await wait(50);
    assert.deepStrictEqual(fs.readdirSync(g20).filter((n) => !/^[0-9a-f]{20}\.(vtt|json)$/.test(n)), []);
    assert.deepStrictEqual(mk().left(), []);
  } finally { a.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the next episode’s timing page offers the amount the last one was moved by', () => {
  const prefs = {}, V = { Player: function () {}, pref: (k) => prefs[k], setPref: (k, v) => { prefs[k] = v; }, on() {}, emit() {}, t: (s) => s, clamp: (x, a, b) => Math.max(a, Math.min(b, x)) };
  V.Player.prototype._tick = function () {};
  vm.runInNewContext(web('subtiming.js'), { V, S: { data: {}, settings: {} }, Object, Math, Date, Array });
  const page = (it) => { const p = Object.assign(new V.Player(), { it, osd() {}, _menuRefresh() {}, subDelay: V.subDelayStore.get(it) }), main = [], pages = {}; V.subTimingMenu(p, main, pages); return { p, l: pages.subdelay, top: pages.subdelay.filter((x) => x.label === 'As in the last episode')[0] }; };
  const ep = (n) => ({ k: 'e' + n, sk: 's', t: 'episode' });
  const a = page(ep(1)); assert.ok(!a.top); a.p.setSubDelay(1.5);
  const b = page(ep(2)); assert.strictEqual(b.p.subDelay, 0, 'not by itself: it may fit'); assert.strictEqual(b.l[1], b.top);
  assert.strictEqual(b.top.value, '+1.5\u00a0s'); b.top.fn();
  assert.strictEqual(V.subDelayStore.get(ep(2)), 1.5); assert.ok(!page(ep(2)).top, 'done: not offered again');
  assert.ok(!page({ k: 'f', t: 'movie' }).top); assert.ok(!page({ k: 'o', sk: 'other', t: 'episode' }).top);
  page(ep(2)).p.setSubDelay(0); assert.ok(!page(ep(3)).top, 'put back: nothing to offer');
});

test('an episode’s subtitles were found online: the next one’s are looked for by themselves, in that language', async () => {
  const on = {}, T = [], asked = [], said = [];
  const V = { en: (x) => x, t: (x) => x, tm: (x) => x, pref: (k) => (k === 'subLang' ? 'en' : null), lang2: (l) => ({ ger: 'de' }[l] || l), on: (n, f) => { (on[n] = on[n] || []).push(f); }, langName: (x) => x, icon: () => '', watch: {}, views: {}, adminTabs: {}, admin: {}, sections: {}, $: () => null, $$: () => [], emit() {}, api: (u, o) => { asked.push([u, o && o.body && o.body.lang, o && o.body]); return Promise.resolve(next); } };
  let next = { url: '/api/opensubs/file/ab', lang: 'de' };
  const ctx = vm.createContext({ V, S: { settings: { subtitles: true }, profile: {} }, document: { createElement: () => ({ setAttribute() {}, remove() {} }) }, window: {}, location: {}, setTimeout: (f) => T.push(f), clearTimeout() {}, setInterval: () => 0, clearInterval() {}, Date, Math, Promise, encodeURIComponent, console });
  vm.runInContext(web('integrations.js'), ctx);
  const play = async (pick) => {
    asked.length = said.length = 0;
    const it = V.watch.it = { k: 'e2', t: 'episode' };
    V.player = { it, started: true, _pick: pick, video: { textTracks: [], appendChild() {}, addEventListener() {} }, _subsWanted: () => true, _subLang: () => (pick && pick.s) || 'en', osd: (x) => said.push(x) };
    on.playing.forEach((f) => f(it)); T.splice(0).forEach((f) => f()); await wait(5);
    return asked.filter((x) => /auto$/.test(x[0])).map((x) => x[1]);
  };
  assert.deepStrictEqual(await play({ s: 'ger', x: 1 }), ['de']);
  await play({ s: 'ger', x: 1, r: 1 }); const body = asked.filter((x) => /auto$/.test(x[0]))[0][2]; assert.ok(body.hi === true && body.kind === undefined, 'the same kind');
  assert.deepStrictEqual(await play({ s: 'ger' }), [], 'the file’s own were on: nothing is fetched');
  assert.deepStrictEqual(await play(null), []);
  next = { none: true };
  await play({ s: 'ger', x: 1 }); assert.deepStrictEqual(said, ['No subtitles found that match this video'], 'none there: said');
  assert.match(web('integrations.js'), /_notePick\('subs', \{ title: [^\n]*ext: true \}\)/, 'picked in "Find subtitles": kept too');
});

test('garbled letters and times: a file with one bad byte, text made UTF-8 twice, UTF-16 without its mark, times with spaces', () => {
  const { decodeText, srtToVtt, tidyVtt } = require('../lib/subtitles');
  const file = (words) => `1\n00:00:01,000 --> 00:00:02,000\n${words}\n\n`, words = (v) => v.split('\n').slice(3).join('\n').trim();
  const fr = 'C’était l’été à la plage, déjà — où ça ?', twice = (s) => Buffer.from(new TextDecoder('windows-1252').decode(Buffer.from(s)), 'utf8');
  const many = Buffer.from(file(fr).repeat(20));
  const bad = Buffer.concat([many, Buffer.from([0x45, 0xe9, 0x21])]);
  assert.ok(decodeText(bad, 'fr').includes(fr), 'one bad byte doesn’t cost the rest: ' + decodeText(bad, 'fr').slice(30, 90));
  assert.ok(decodeText(Buffer.from('C\u00e9tait l\u00e0-bas, d\u00e9j\u00e0', 'latin1'), 'fr').includes('Cétait là-bas, déjà'), 'a file that isn’t UTF-8 at all is read as before');
  for (const [lang, s] of [['fr', fr], ['es', '¿Mañana, señor? ¡Sí!'], ['ru', 'Привет, как дела?'], ['ar', 'كيف حالك؟'], ['pl', 'Dziękuję, źle śpię']]) {
    assert.strictEqual(words(srtToVtt(decodeText(twice(file(s)), lang))), s, lang);
    assert.strictEqual(tidyVtt('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n' + twice(s) + '\n').split('\n').slice(3).join('\n').trim(), s, lang + ': one kept from before');
  }
  assert.strictEqual(words(srtToVtt(file('Ã  la plage'))), 'à la plage', 'its second half made a plain space');
  for (const s of ['NÃO SEI, Ângelo', 'Ça « va » ?', 'Ä ö ü ß €', 'café – crème', 'Õhtul', 'âge, Ã']) assert.strictEqual(words(srtToVtt(file(s))), s, 'left alone: ' + s);
  // Times as translating programs leave them, and other odd ones.
  for (const t of ['00: 00: 01,000 -> 00: 00: 03,500', '0:0:1,0 --> 0:0:3,5', '00:00:01:000 --> 00:00:03:500', ' 00:00:01.000 –> 00:00:03.500', '00:00:01,000 --> 00:00:03,500']) assert.ok(srtToVtt(`1\n${t}\nHi\n\n2\n00:00:09,000 --> 00:00:10,000\nYou\n`).startsWith('WEBVTT\n\n00:00:01.000 --> 00:00:03.500\nHi\n\n00:00:09.000'), t);
  const u16 = Buffer.from(file(fr), 'utf16le');
  assert.strictEqual(words(srtToVtt(decodeText(u16, 'fr'))), fr); assert.strictEqual(words(srtToVtt(decodeText(Buffer.from(u16).swap16(), 'fr'))), fr);
});

test('found subtitles are put in time by listening to the conversion somebody watches, with no other connection', { skip: !hasFfmpeg, timeout: 110000 }, async () => {
  const http = require('http'), F = require('./subfit-fixture'), C = require('../lib/subcheck'), { Media } = require('../lib/media');
  const dir = tmp(), film = path.join(dir, 'film.mp4'), mine = F.film(55, 520);
  fs.writeFileSync(path.join(dir, 'a.wav'), F.wav(mine.pcm));
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=32x32:r=1', '-i', path.join(dir, 'a.wav'), '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '10', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '48k', '-movflags', '+faststart', film]);
  assert.strictEqual(r.status, 0, String(r.stderr));
  // (What the listening asks the provider for. The conversion's own ffmpeg asks again and again for the same film, more or less
  // often by how large the computer's network buffers are: they're told apart by what they call themselves.)
  let hits = 0, its = 0, asked = 0;
  const size = fs.statSync(film).size, srv = http.createServer((req, res) => {
    if (req.headers['user-agent'] === 'x') its++; else hits++;
    const from = +((/bytes=(\d+)-/.exec(req.headers.range || '') || [])[1] || 0);
    res.writeHead(206, { 'Accept-Ranges': 'bytes', 'Content-Length': size - from, 'Content-Range': `bytes ${from}-${size - 1}/${size}` });
    fs.createReadStream(film, { start: from }).pipe(res);
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${srv.address().port}/film.mp4`;
  const m = new Media({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', hwaccel: '' }, dir, () => ({ userAgent: 'x' }));
  await m.detect(); await until(() => m.available && m.probeAvailable);
  const ff = { bin: 'ffmpeg', netArgs: () => { asked++; return []; } }, by = (n) => mine.cues.map((c) => ({ s: c.s + n, e: c.e + n, text: c.text }));
  const hear = (cues) => C.hearPieces({ pieces: () => m.pieces(url, 'p1'), ff, cues, dur: 520, every: 50, most: 60000 });
  try {
    assert.deepStrictEqual(await C.hearPieces({ pieces: () => m.pieces(url, 'p1'), ff, cues: by(0), dur: 520, every: 1 }), { state: 'unknown', gone: true }, 'nobody watches it so: nothing is said');
    for (const o of [{ seek: 25, keyed: true }]) {
      const s = await m.startSession({ input: url, headers: {}, live: false, owner: 'p1', ...o });
      assert.strictEqual(m.watched(url, 'p2'), null);
      const late = await hear(by(6));
      assert.strictEqual(late.state, 'ok', JSON.stringify(late)); assert.ok(Math.abs(late.b + 6) <= 0.5, `${JSON.stringify(o)}: moved ${late.b}, not -6`);
      assert.deepStrictEqual([hits, asked, its > 0], [0, 0, true], 'the provider isn’t asked for anything');
      m.stopSession(s.id);
    }
    await C.listen(ff, { input: url, headers: {}, start: 5, secs: 2 }); assert.ok(hits > 0 && asked > 0, 'listening at the provider is seen here');
    assert.match(fs.readFileSync(path.join(__dirname, '..', 'lib', 'routes-p5.js'), 'utf8'), /const may = conv \? \{ ok: true, free: true \} : mayListen/);
  } finally { m.stopAll(); srv.closeAllConnections(); srv.close(); await wait(600); fs.rmSync(dir, { recursive: true, force: true }); }
});
