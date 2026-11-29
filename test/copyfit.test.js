'use strict';
// Each copy's length against TMDB's (lib/copyfit.js). The examples are from a household's lists.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const F = require('../lib/copyfit');
const { sameTitle } = require('../lib/titles');

test('a copy’s length, from its provider’s film info', () => {
  // "A Goofy Movie": the provider's scan of the file says 01:17:40; duration_secs says "78" (minutes).
  assert.strictEqual(F.copyLength({ duration: '01:17:40', duration_secs: '78', runtime: '78' }), 4660);
  assert.strictEqual(F.copyLength({ video: { duration: '4660.704000' } }), 4661);
  assert.strictEqual(F.copyLength({ duration_secs: '6840' }), 6840);
  assert.strictEqual(F.copyLength({ duration_secs: '78', runtime: '78' }), 0, 'minutes, not the file’s length: nothing known');
  assert.strictEqual(F.copyLength({}), 0);
  const f = F.factsOf({ duration: '02:00:00', tmdb_id: '996569', releasedate: '2003-06-01', cast: 'A, B' });
  assert.deepStrictEqual({ len: f.len, tmdb: f.tmdb, y: f.y, cast: f.cast }, { len: 7200, tmdb: 996569, y: 2003, cast: 'A, B' });
});

test('against TMDB’s running time: match within the admin’s minutes, short, near, off', () => {
  const T = 78 * 60;
  assert.strictEqual(F.classify(4660, T), 'match', '20 s off');
  assert.strictEqual(F.classify(T + 110, T), 'match');
  assert.strictEqual(F.classify(T + 110, T, 60), 'near', 'the admin’s one minute');
  assert.strictEqual(F.classify(Math.round(T * 24 / 25), T), 'match', 'a PAL copy: 4% shorter');
  assert.strictEqual(F.classify(120, 111 * 60), 'short', '“Kill Bill: Vol. 1”, a 2-minute file');
  assert.strictEqual(F.classify(62 * 60, T), 'off', '“A Goofy Movie”, 62 minutes');
  assert.strictEqual(F.classify(113 * 60, 77 * 60), 'off', '“Peter Pan” (1953): the 2003 film');
  assert.strictEqual(F.classify(T + 6 * 60, T), 'near');
  assert.strictEqual(F.classify(25 * 60, 81 * 60), 'off', 'a 25-minute file against an 81-minute film: something else, not a clip');
  assert.strictEqual(F.classify(0, T), '');
  assert.strictEqual(F.classify(T, 0), '');
});

test('copies in order: the same length first, nothing known next, the others last', () => {
  const match = { id: 1368337, y: 2026 };
  const s = (f) => F.copyScore(f, match);
  const same = s({ cls: 'match', tmdb: 1368337 }), unknown = s({ cls: '' }), near = s({ cls: 'near' });
  const namesake = s({ cls: 'off', tmdb: 1698863 }), clip = s({ cls: 'short' });
  assert.ok(same < unknown && unknown < near && near < F.WRONG);
  assert.ok(namesake >= F.WRONG && clip >= F.WRONG);
  // The provider's number and cast count where the length isn't known.
  assert.ok(s({ cls: '', tmdb: 1368337, castV: 'yes' }) < unknown);
  assert.ok(s({ cls: '', castV: 'no', tmdb: 5 }) >= F.WRONG);
  // A copy that runs as long as TMDB's entry isn't put back for a provider's wrong number.
  assert.strictEqual(s({ cls: 'match', tmdb: 5 }), 0);
});

test('what the copies agree a film runs', () => {
  // "The Odyssey": 20 run 173 minutes, 2 run 86 — one runs as long as TMDB's entry, so that's it.
  const od = Array(20).fill(10380).concat([5163, 5170]);
  assert.strictEqual(F.consensus(od, 10380), 10380);
  // "Brother" (2003), matched to "Brother Bear" (85 min): its copies run 120.
  assert.strictEqual(F.consensus([7200, 7210, 7190], 85 * 60), 7200);
  // Split down the middle, none TMDB's: nothing to go by.
  assert.strictEqual(F.consensus([5000, 5010, 7200, 7210], 6000), 0);
  assert.strictEqual(F.consensus([], 6000), 0);
  assert.strictEqual(F.idConsensus([996569, 996569, 0, 5]), 996569);
  assert.strictEqual(F.idConsensus([1, 2]), 0);
});

test('a title page says its details may be wrong when nothing fits', () => {
  const m = { title: 'Godzilla Minus Zero', y: 2026, d: 135 * 60, cast: 'Ryunosuke Kamiki, Minami Hamabe, Yuki Yamada' };
  const film = (copies) => F.verdict({ kind: 'movie', name: 'Zero', year: 2026 }, m, copies, sameTitle);
  // "Zero" (2026): its copy runs 86 minutes.
  const v = film([{ len: 86 * 60, cls: F.classify(86 * 60, m.d) }]);
  assert.strictEqual(v.level, 'warn');
  assert.match(v.reasons[0], /runs 2 h 15 min, but the copy here runs 1 h 26 min/);
  // One copy that runs as long: fine (the others are played after it).
  assert.strictEqual(film([{ len: 86 * 60, cls: 'off' }, { len: m.d, cls: 'match' }]).level, 'ok');
  // Nothing known: nothing said.
  assert.strictEqual(film([{ len: 0, cls: '' }]).level, '');
  // A 2-minute file (a trailer, a broken copy) says nothing about the details; nor a copy a few minutes off.
  assert.strictEqual(film([{ len: 120, cls: 'short' }]).level, '');
  assert.strictEqual(film([{ len: m.d + 300, cls: 'near' }]).level, '');
  assert.strictEqual(film([{ len: m.d + 300, cls: 'near' }, { len: 86 * 60, cls: 'off' }]).level, '', 'one near and one off: likely the film, and one wrong copy');
  // Picked by hand: the household's word.
  assert.strictEqual(F.verdict({ kind: 'movie', name: 'Zero', year: 2026, manual: true }, m, [{ len: 86 * 60, cls: 'off' }], sameTitle).level, '');
  // The cast: none of the copies' casts are TMDB's.
  assert.strictEqual(film([{ len: 0, cls: '', castV: 'no' }]).level, 'warn');
  // Another name from another year ("Hamilton" (2020) matched to "Bethany Hamilton: Unstoppable" (2019)).
  const h = F.verdict({ kind: 'movie', name: 'Hamilton', year: 2020 }, { title: 'Bethany Hamilton: Unstoppable', y: 2018, d: 0 }, [], sameTitle);
  assert.strictEqual(h.level, 'warn');
  // A series: the provider's cast against TMDB's.
  const s = F.verdict({ kind: 'show', name: 'Traffic Light', year: 2011, cast: 'Ivan Stebunov, Sergey Kristovsky, Mikhail Bespalov' }, { title: 'Traffic Light', y: 2011, cast: 'David Denman, Nelson Franklin, Kris Marshall, Liza Lapira' }, [], sameTitle);
  assert.strictEqual(s.level, 'warn');
  assert.match(s.reasons[0], /cast/);
});

test('what players saw a copy run is kept', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'copylens-'));
  try {
    const l = new F.CopyLens(dir);
    assert.strictEqual(l.get('A:m:1'), 0);
    assert.ok(l.set('A:m:1', 6000.4));
    assert.strictEqual(l.get('A:m:1'), 6000);
    assert.strictEqual(l.set('A:m:1', 6001), false, 'the same, give or take a second');
    assert.strictEqual(l.set('A:m:2', 30), false, 'not a film’s length');
    l.s._flushSync();
    clearTimeout(l.s._timer);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('2.9.5: a length that is TMDB’s running time copied in isn’t the file’s; the video stream’s own comes first', () => {
  // Whole minutes, and exactly the running time the provider gives: TMDB's number, not a scan of the file.
  assert.strictEqual(F.copyLength({ duration: '01:24:00', runtime: '84' }), 0);
  assert.strictEqual(F.lengthOf({ duration: '01:24:00', runtime: '84' }).whole, true);
  // With seconds, or another length than the running time: the file's.
  assert.strictEqual(F.copyLength({ duration: '01:24:05', runtime: '84' }), 5045);
  assert.strictEqual(F.copyLength({ duration: '01:31:00', runtime: '84' }), 5460);
  // The video stream's length beats the duration field (one provider's is minutes off for 6% of its films).
  assert.strictEqual(F.copyLength({ duration: '01:24:00', video: { duration: '5631.4' } }), 5631);
  assert.strictEqual(F.copyLength({ duration: '01:24:00', video: { tags: { DURATION: '01:33:51.000000000' } } }), 5631);
});

test('2.9.5: what a copy is like — picture size, a rough copy, its director, sound and language, a year from its name', () => {
  const f = F.factsOf({ name: 'Wicked (2024)', director: 'Jon M. Chu', video: { width: '3840', height: '1600', codec_name: 'hevc', color_transfer: 'smpte2084' }, audio: { channels: 6, tags: { language: 'spa' } } });
  assert.strictEqual(F.sizeOf(f.w, f.h), '4K');
  assert.strictEqual(f.hdr, true);
  assert.strictEqual(f.vc, 'hevc');
  assert.strictEqual(f.ch, 6);
  assert.strictEqual(f.al, 'spa');
  assert.strictEqual(f.dir, 'Jon M. Chu');
  assert.strictEqual(f.y, 2024); // (no release date: the year in its name)
  assert.strictEqual(F.factsOf({ director: 'N/A', audio: { tags: { language: 'und' } } }).dir, '');
  assert.strictEqual(F.factsOf({ audio: { tags: { language: 'und' } } }).al, '');
  assert.deepStrictEqual(['1920x800', '1280x536', '720x480', '0x0'].map((x) => F.sizeOf(+x.split('x')[0], +x.split('x')[1])), ['1080p', '720p', 'SD', '']);
  // Rough copies by name — not films whose names only look like it.
  const r = (n) => F.roughOf(n);
  assert.deepStrictEqual(['Evil Dead Burn - 2026 CAM', 'The Critic hdts', 'Movie (2025) [CAM]', 'Wicked 2024 TS', 'Film [DVDSCR]', 'A Film (2025) HDCAM'].map(r), ['CAM', 'TS', 'CAM', 'TS', 'Screener', 'CAM']);
  assert.deepStrictEqual(['Cam (2018)', 'Cam Girl', 'The Ts and Cs', 'TC Hits', 'Camera Obscura', 'Tsunami (2009)'].map(r), ['', '', '', '', '', '']);
});

test('2.9.5: the director counts in a copy’s score and in whether a title fits its details', () => {
  const m = { id: 5, y: 2010 };
  assert.ok(F.copyScore({ cls: '', dirV: 'no' }, m) > F.copyScore({ cls: '', dirV: '' }, m));
  assert.ok(F.copyScore({ cls: '', dirV: 'yes' }, m) < F.copyScore({ cls: '', dirV: '' }, m));
  const v = F.verdict({ kind: 'movie', name: 'The Gate' }, { title: 'The Gate', y: 2016, d: 0 }, [{ len: 0, dirV: 'no' }, { len: 0, dirV: 'no' }], sameTitle);
  assert.strictEqual(v.level, 'warn');
  assert.match(v.reasons.join(' '), /director/);
});

test('2.9.6: a copy is offered only in the profile’s languages — the provider’s word for its sound first, else its own label', () => {
  const L = require('../lib/langs');
  const en = new Set(['en']);
  // "Night at the Museum 4K [MULTI-SUB]", put in with the English film: French sound.
  assert.strictEqual(F.langOk(['mul'], 'fre', en, true, L), false);
  assert.strictEqual(F.langOk(['en'], 'fre', en, true, L), false, 'labelled English, but its sound is French');
  assert.strictEqual(F.langOk(['mul'], 'eng', en, false, L), true, 'its sound is English');
  assert.strictEqual(F.langOk(['hi', 'en'], 'eng', en, false, L), true, '"Hindi English Dubbed"');
  // Nothing said about its sound: its label, judged as a title's would be.
  assert.strictEqual(F.langOk(['en'], '', en, false, L), true);
  assert.strictEqual(F.langOk(['mul'], '', en, false, L), false, 'multi-language counts as unknown');
  assert.strictEqual(F.langOk([], '', en, false, L), false, 'unlabelled, for a profile that hides what isn’t labelled');
  assert.strictEqual(F.langOk([], '', en, true, L), true);
  assert.strictEqual(F.langOk(['fr'], 'und', en, true, L), false);
  // A profile that watches in every language: everything.
  assert.strictEqual(F.langOk(['fr'], 'fre', null, false, L), true);
});
