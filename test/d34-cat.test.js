// 3.4.0: how the lists' names become a library. Names mended before they're read, by the key they had; headings that
// aren't channels; numbered channels called by the game on them; languages a country's tag says wrongly; categories.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { Catalog } = require('../lib/catalog');
const T = require('../lib/titles');
const EV = require('../lib/events');
const { Tmdb } = require('../lib/tmdb');
const L = require('../lib/langs');

let id = 0;
const entry = (type, name, group, more = {}) => { id++; return { type, name, group, url: type === 'show' ? '' : `http://p/${type}/u/p/${id}.${type === 'live' ? 'ts' : 'mp4'}`, xt: { kind: type === 'show' ? 'series' : 'vod', id }, ...more }; };
function build(items, { langs = null, before = null, settings = {} } = {}) {
  const lists = (Array.isArray(items[0]) ? items : [items]).map((x, i) => ({ id: 'L' + i, type: 'xtream', enabled: true, x }));
  const c = new Catalog({ lists: { all: () => lists, parsed: new Map(lists.map((l) => [l.id, { items: l.x }])), extras: [] }, epg: null, getSettings: () => settings });
  c.keepLangs = () => (langs ? { langs: new Set(langs), unknown: true } : null);
  if (before) c.restore(before, { version: '1' });
  c.build();
  return c;
}
const one = (...a) => build([entry(...a)]).items[0];

test('HTML codes are taken out of names, plots and casts', () => {
  const it = build([entry('movie', 'EN - Fern &amp; Gold (2019)', 'DRAMA', { plot: 'Ben&#39;s &quot;big&quot; day', cast: 'A &amp; B', director: 'C &amp; D' })]).items[0];
  assert.deepStrictEqual([it.n, it.y, it.plot, it.cast, it.dir], ['Fern & Gold', 2019, 'Ben\'s "big" day', 'A & B', 'C & D']);
  assert.strictEqual(one('live', 'UK| Hill &amp; Dale TV', 'GENERAL').n, 'Hill & Dale TV');
});

test('tags that are cut short or mistyped, years with a slip, a file’s name, dots for spaces', () => {
  for (const [raw, n, y, group] of [
    ['EN - Quiet.Harbor.2025 .CRAV.WEB-DL.AAC2.0 -NOGRP', 'Quiet Harbor', 2025],
    ['Night.Ferry.2017.2017 .WEB-DL.AAC2.0 -NOGRP', 'Night Ferry', 2017],
    ['The.Long.Pier.2024.FRENCH .WEB-DL -Gr3p', 'The Long Pier', 2024],
    ['The Long Pier - 2025 [MULTII', 'The Long Pier', 2025],
    ['The Long Pier [MUTLI', 'The Long Pier', undefined],
    ['The Long Pier [MULTI-SU]', 'The Long Pier', undefined],
    ['EN - Blue Kite - Sub English (2023)', 'Blue Kite', 2023],
    ['EN - Blue Kite (SubsEnglish)', 'Blue Kite', undefined],
    ['EN - Glass Town (20210', 'Glass Town', 2021],
    ['EN - Glass Town (2021(', 'Glass Town', 2021],
    ['EN - Glass Town (2021.)', 'Glass Town', 2021],
    ['EN - Glass Town - 2026 CAM V3', 'Glass Town', 2026],
    ['EN - Hot.weel.cars', 'Hot weel cars', undefined],
    ['Night.Harbor.2024', 'Night Harbor', 2024],
    ['Harbor.2024 (2024)', 'Harbor', 2024],
    ['Son.Liman TB', 'Son Liman', undefined, 'ORIGINAL TABII'],
    ['Son Liman TABII', 'Son Liman', undefined, 'ORIGINAL TABII'],
    ['EN - Two Rivers: Part OneTwo Rivers Part One (2002)', 'Two Rivers: Part One', 2002],
    ['En| The Hollow Oak', 'The Hollow Oak', undefined],
  ]) {
    const it = one('movie', raw, group || 'DRAMA');
    assert.deepStrictEqual([it.n, it.y], [n, y], raw);
  }
  assert.strictEqual(one('movie', 'EN - Glass Town CAM)', 'NEW').cam, 1);
  assert.strictEqual(one('movie', 'EN - CAM -Glass Town (2024)', 'NEW').cam, 1);
  assert.deepStrictEqual(one('movie', 'The Long Pier [MULT', 'DRAMA').lg, ['mul']);
});

test('names that are right stay as they are', () => {
  for (const s of ['S.W.A.T.', 'Mr. Fox', 'Alibi.com', 'D.Gray-man', 'SSSS.DYNAZENON', '(500) Days of Winter (2009)', 'Maggie Moore(s)', 'Some Girl(s) (2013)', 'Learn English', 'Narco Sub', 'Mutt (2023)', 'Concert (MUTT)', 'AT&T; The Story', 'Blue Kite [MULTI-SUB]', 'Son Liman TB', 'The French Letter (2021)', 'CSI: Harbor', 'Girls Girls Girls', 'WALL·E']) assert.strictEqual(T.mend(s, 'DRAMA'), s);
});

test('a title whose name is mended keeps the key it had, and is put with the other lists’ copies', () => {
  // (The key 3.3.0 gave "Fern &amp; Gold": by its name as the list writes it.)
  const old = build([entry('movie', 'EN - Fern amp Gold (2019)', 'DRAMA')]).items[0];
  const now = one('movie', 'EN - Fern &amp; Gold (2019)', 'DRAMA');
  assert.strictEqual(now.k, old.k);
  // Two titles of the last build are one now: the other's key leads to it.
  const a = entry('movie', 'EN - Fern & Gold (2019)', 'DRAMA'), b = entry('movie', 'EN - Fern &amp; Gold (2019)', 'DRAMA');
  const both = build([[a], [b]]);
  assert.strictEqual(both.items.length, 1);
  assert.strictEqual(both.items[0].alts.length, 1);
  assert.strictEqual(both.renamed.get(old.k), both.items[0].k);
});

test('a title called better now is looked up again by that name', () => {
  const raw = entry('movie', 'Quiet.Harbor.2025 .WEB-DL.AAC2.0 -NOGRP', 'NEW');
  const k = build([raw]).items[0].k;
  const c = build([raw], { before: [{ k, t: 'movie', n: 'Quiet.Harbor.2025 .WEB-DL.AAC2.0 -NOGRP', lg: [], g: 'New', u: raw.url, src: 'L0' }] });
  assert.ok(c.betterNamed.has(k));
  const again = build([raw], { before: JSON.parse(JSON.stringify(c.items)) });
  assert.strictEqual(again.betterNamed.size, 0);
});

test('headings with signs aren’t channels', () => {
  const c = build([entry('live', '✦●✦ USA SPORT ✦●✦', 'SPORT'), entry('live', '✦●✦|AF| KENYA ✦●✦', 'KENYA'), entry('live', 'US| ★★ NEWS ★★', 'NEWS'), entry('live', '## MOVIES ##', 'MOVIES'), entry('live', 'US| HARBOR NEWS ★', 'NEWS'), entry('live', 'UK| E4 +1', 'GENERAL')]);
  assert.deepStrictEqual(c.items.map((i) => i.n), ['HARBOR NEWS', 'E4 +1']);
});

test('a channel called by the game on it: its own name and number, the game and its time', () => {
  const at = (n) => EV.parseEventName(n, { tz: 'UTC', now: Date.UTC(2026, 10, 18) });
  const brief = (r) => r && [r.chan, r.title, r.comp, r.none, r.start ? new Date(r.start).toISOString().slice(0, 16) : null];
  assert.deepStrictEqual(brief(at('Harbor vs Ridge @ Nov 19 4:00 PM :Sport+ USA 82')), ['Sport+ USA 82', 'Harbor vs Ridge', '', false, '2026-11-19T21:00']);
  assert.deepStrictEqual(brief(at('US| Hill, A vs Dale, B @ Dec 13 13:30 PM - Winter Cup :Tennis 01')), ['Tennis 01', 'Hill, A vs Dale, B', 'Winter Cup', false, '2026-12-13T18:30']);
  assert.deepStrictEqual(brief(at('CA| CBC 05 [World Cup: Men\'s Downhill _ Oslo (2026-12-29 05:30:00)]')).slice(0, 2), ['CBC 05', 'World Cup: Men\'s Downhill · Oslo']);
  assert.deepStrictEqual(brief(at('CA| SN+ 028 [(2098-12-31 08:00:03)]')), ['SN+ 028', '', '', true, null]);
  assert.deepStrictEqual(brief(at('US| NBA LIVE [KM] 01 [Harbor vs Ridge @ Dec 28 7:30 PM]')), ['NBA LIVE [KM] 01', 'Harbor vs Ridge', '', false, '2026-12-29T00:30']);
  assert.deepStrictEqual(brief(at('(Apple) (MLS) 001 | Harbor vs. Ridge (2026-12-18 19:25:00)')).slice(0, 2), ['Apple MLS 001', 'Harbor vs. Ridge']);
  assert.deepStrictEqual(brief(at('UK| UEFA | 16 - Harbor vs Ridge 8:00 PM')).slice(0, 2), ['UEFA 16', 'Harbor vs Ridge']);
  assert.deepStrictEqual(brief(at('NFL  | 05 - 12/26 4:30pm Harbor at Ridge')).slice(0, 2), ['NFL 05', 'Harbor at Ridge']);
  assert.deepStrictEqual(brief(at('US-DAZN 10 (D): WRC| Harbor Rally: Stage 1| Thu 01 Aug 13:00')).slice(0, 2), ['US-DAZN 10', 'WRC · Harbor Rally: Stage 1']);
  for (const n of ['US| ABC 7 (WLS) CHICAGO', 'US| NBC 15 [PHOENIX]', 'BBC 1 [HD]', 'TIME 24/7', 'CBS 4 (Miami) [WFOR]', 'FR| M6 [2026]']) assert.strictEqual(at(n), null, n);
  const ev = T.liveEvent('UK: SPORT PPV 21 - HARBOR @ RIDGE | Sat 17 Jan 18:00 | 8K EXCLUSIVE');
  assert.deepStrictEqual([ev.n, ev.ev], ['SPORT PPV 21', 'HARBOR @ RIDGE']);
});

test('tomorrow’s game doesn’t make it another channel', () => {
  const key = (n) => one('live', n, 'SPORT+ PPV').k;
  assert.strictEqual(key('US| Harbor vs Ridge @ Nov 19 4:00 PM :Sport+ USA 82'), key('US| Hill vs Dale @ Nov 20 9:00 PM :Sport+ USA 82'));
  // With nothing on, and with something again: what's kept by the one goes to the other.
  const idle = entry('live', 'US| Sport+ USA 82', 'SPORT+ PPV'), busy = { ...idle, name: 'US| Harbor vs Ridge @ Nov 19 4:00 PM :Sport+ USA 82' };
  const c0 = build([idle]), c1 = build([busy], { before: JSON.parse(JSON.stringify(c0.items)) }), c2 = build([idle], { before: JSON.parse(JSON.stringify(c1.items)) });
  assert.strictEqual(c1.renamed.get(c0.items[0].k), c1.items[0].k);
  assert.strictEqual(c2.renamed.get(c1.items[0].k), c2.items[0].k);
});

test('languages a country’s tag says wrongly', () => {
  const lg = (...a) => one(...a).lg.join();
  assert.strictEqual(lg('live', 'HILL TV', '|AF| NIGERIA'), 'en');
  assert.strictEqual(lg('live', 'KABUL TV', '|AF| AFGHANISTAN'), 'fa,ps');
  assert.strictEqual(lg('live', 'UK| Alnoor', 'ARABIC TV'), 'ar');
  assert.strictEqual(lg('live', 'UK| Alnoor English', 'ARABIC TV'), 'en');
  assert.strictEqual(lg('live', 'US| LATIN CASA', 'AMERICA'), 'es');
  assert.strictEqual(lg('live', 'AU| ORF 1', '|EU| AUSTRIA HD'), 'de');
  assert.strictEqual(lg('show', 'CA - Les Mésanges (2019)', 'QUEBECOISE'), 'fr');
  assert.strictEqual(lg('show', 'EN - The French Hills (2019)', 'FRENCH OPEN SPECIALS'), 'en');
  // The key stays the one it had.
  assert.strictEqual(one('live', 'UK| Alnoor', 'ARABIC TV').k, one('live', 'UK| Alnoor', 'GENERAL').k);
});

test('a film of a country that speaks several languages is in the one it was made in', () => {
  const it = one('movie', 'MY - Hujan Pagi (2019)', '[MY] MALAYSIA');
  assert.deepStrictEqual([it.lg.join(), it._lgw], ['ms,en,zh', 2]);
  assert.deepStrictEqual(Tmdb.langFor(it, { ol: 'ms', sl: ['ms', 'en'] }, L.names), ['ms']);
  assert.deepStrictEqual(Tmdb.langFor(it, { ol: 'en', sl: ['en'] }, L.names), ['en']);
  assert.deepStrictEqual(Tmdb.langFor({ ...it, kids: true }, { ol: 'ms', gn: ['Animation'] }, L.names), ['ms']);
  const en = one('movie', 'EN - Morning Rain (2019)', 'DRAMA');
  assert.strictEqual(Tmdb.langFor(en, { ol: 'ms', sl: ['ms'] }, L.names), null);
});

test('the weekday says which year, and what’s long over is said to be', () => {
  const now = Date.UTC(2026, 11, 30, 12);
  const at = (n) => { const r = EV.parseEventName(n, { tz: 'UTC', now }); return [r.chan, new Date(r.start).toISOString().slice(0, 10), r.ended]; };
  assert.deepStrictEqual(at('CA-DAZN 1 (D): WRC| Harbor Rally : Stage 4| Fri 02 Aug 03:35'), ['CA-DAZN 1', '2024-08-02', true]);
  assert.deepStrictEqual(at('D+ Events 47: Harbor Reload | Wed 31 Jul 20:45'), ['D+ Events 47', '2024-07-31', true]);
  assert.deepStrictEqual(at('BTN+ 1 (D): B1G+ | Hockey | Harbor at Ridge | Tue 14 Oct 13:00'), ['BTN+ 1', '2025-10-14', true]);
  assert.deepStrictEqual(at('PPV 3: Harbor vs Ridge | Sat 9 Jan 20:00'), ['PPV 3', '2027-01-09', false]); // (this coming one)
  assert.deepStrictEqual(at('PPV 3: Harbor vs Ridge | Thu 31 Dec 20:00'), ['PPV 3', '2026-12-31', false]);
  assert.deepStrictEqual(at('PPV 3: Harbor vs Ridge | Fri 31 Dec 20:00'), ['PPV 3', '2026-12-31', false]); // (its weekday a day out)
  assert.deepStrictEqual(at('PPV 3: Harbor vs Ridge | 30 Dec 10:00'), ['PPV 3', '2026-12-30', false]); // (on now)
  const it = one('live', 'D+ Events 47: Harbor Reload | Wed 31 Jul 20:45', 'EVENTS');
  assert.deepStrictEqual([it.n, it.ev, it.evs], ['D+ Events 47', 'Harbor Reload', 'ended']);
});

test('an event with no channel’s name is called by the game, and stays the same channel', () => {
  const a = entry('live', 'Next | 2099-01-02 | 12:30 (GMT) | Harbor vs. Ridge | Hill Cup', 'EVENTS');
  const it = build([a]).items[0], other = build([{ ...a, name: 'Next | 2099-01-03 | 18:00 (GMT) | Dale vs. Moor | Hill Cup' }]).items[0];
  assert.deepStrictEqual([it.n, it.ev], ['Harbor vs. Ridge', 'Hill Cup']);
  assert.strictEqual(other.n, 'Dale vs. Moor');
  assert.strictEqual(other.k, it.k);
  const ev = T.liveEvent('DARTS [BG] 01 [World Cup | Day 18 _ Evening: World Cup | English (2026-12-31 06:30:00)]');
  assert.deepStrictEqual([ev.n, ev.ev], ['DARTS [BG] 01', 'World Cup · Day 18 · Evening']);
});

test('more slips in tags, and what only looks like one', () => {
  for (const [raw, n, y] of [
    ['The Rivals - 2026 [MULTII-SUB]', 'The Rivals', 2026], ['The Manor - 2025 [MUULTI-SUB]', 'The Manor', 2025], ['The Manor [MULIT-SUB]', 'The Manor'], ['The Manor [MUTLI-SUB', 'The Manor'], ['The Manor [MULTU-SUB]', 'The Manor'],
    ['EN - The Ark [DualAudio_ITA_ENG]', 'The Ark'], ['EN - The Ark [DUAL-LAT]', 'The Ark'], ['EN - The Ark [DUAL-EN-ES]', 'The Ark'],
    ['EN - Glass Town - 2024 {4K]', 'Glass Town', 2024], ['EN - Glass Town - 2026 HC SUB', 'Glass Town', 2026], ['DE -BLURAY-DV - Glass Town', 'Glass Town'], ['EN - DE -BLURAY-DV - Glass Town', 'Glass Town'],
    ['Hill &amp;amp; Dale (2022)', 'Hill & Dale', 2022], ['L&#39;Auberge &quot;Bleue&quot; d&#039;or', 'L\'Auberge "Bleue" d\'or'], ['Hill&nbsp;and Dale', 'Hill and Dale'],
  ]) { const it = one('movie', raw, 'NEW'); assert.deepStrictEqual([it.n, it.y], [n, y], raw); }
  assert.deepStrictEqual(one('movie', 'DE -BLURAY-DV - Glass Town', 'NEW').lg, ['de']);
  for (const s of ['Glass Town [Black/White]', '[REC]³ Harbor', 'Multiplicity', 'Dual (Survival)', 'HC Andersen', 'JO -JO Harbor', 'The Dual Life (Mutilated)', 'Q&A; The Movie', 'R&B Nights', 'AT&T Presents']) assert.strictEqual(T.mend(s, ''), s);
});

test('a title that was there twice, once with a code in its name, is one; what was saved by the other goes with it', () => {
  const good = entry('show', 'EN - Hill & Dale (2021)', 'SERIES', { year: 2021, tmdb: '77' }), odd = entry('show', 'Hill &amp; Dale [MULTI-SUB]', 'NETFLIX');
  // (As 3.3.0 had them: two series, the second by the key of its name as the list writes it.)
  const was = [build([good]).items[0], build([entry('show', 'Hill amp Dale [MULTI-SUB]', 'NETFLIX')]).items[0]];
  const before = [{ ...was[0] }, { ...was[1], n: 'Hill &amp; Dale', xt: { l: 'L1', kind: 'series', id: odd.xt.id } }];
  const c = build([[good], [odd]], { langs: ['en'], before: JSON.parse(JSON.stringify(before)) });
  assert.strictEqual(c.items.length, 1);
  assert.strictEqual(c.items[0].n, 'Hill & Dale');
  assert.strictEqual(c.items[0].k, was[0].k);
  assert.strictEqual(c.renamed.get(was[1].k), was[0].k);
  assert.deepStrictEqual(c.items[0].xts.map((x) => x.id), [good.xt.id, odd.xt.id]);
});

test('two titles of one TMDB entry, one called what it’s called elsewhere, are one, by its own title', async () => {
  // Its original name and the ones already known say it at once; else TMDB is asked for all of its names, once.
  assert.ok(T.alsoCalled('Braunes Land', 2019, { y: 2019, ot: 'Braunes Land' }));
  assert.ok(T.alsoCalled('6 Palloni', 2018, { y: 2018, aka: ['6 palloni'] }));
  assert.ok(!T.alsoCalled('6 Palloni', 2012, { y: 2018, aka: ['6 palloni'] })); // (years apart)
  assert.ok(!T.alsoCalled('Terra', 0, { y: 2018, aka: ['Terra'] })); // (a short name and no year)
  assert.ok(!T.alsoCalled('Another Film', 2018, { y: 2018, aka: ['6 palloni'] }));
  const os = require('os'), http = require('http');
  const asked = [];
  const srv = http.createServer((req, res) => { const u = new URL(req.url, 'http://x'); asked.push(u.pathname + '?' + (u.searchParams.get('append_to_response') || '')); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ id: 9, title: 'Six Balloons', alternative_titles: { titles: [{ title: 'Ballons' }] }, translations: { translations: [{ data: { title: 'Sei Palloncini' } }] } })); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const tmdb = new Tmdb({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'd34cat-')), getKey: () => 'k', base: `http://127.0.0.1:${srv.address().port}` });
    const raws = [entry('movie', 'EN - Sei Palloncini (2018)', 'FOREIGN'), entry('movie', 'EN - Six Balloons (2018)', 'DRAMA'), entry('movie', 'EN - Seven Kites (2018)', 'DRAMA')];
    const c0 = build(raws), M = tmdb.map.data.m, D = tmdb.meta.data.m;
    for (const it of c0.items) { M[it.k] = { id: 9, type: 'movie' }; D[it.k] = { tmdb: 9, type: 'movie', title: 'Six Balloons', y: 2018 }; }
    const hooks = (c) => {
      c.tmdbAny = (k) => M[k] || null;
      c.tmdbOf = (k, it) => { const m = M[k], d = D[k]; return !m || !it ? null : T.sameTitle(it.n, it.y, d.title, d.y) ? m : T.alsoCalled(it.n, it.y, d) ? { ...m, byYear: 1, also: 1 } : null; };
      return c;
    };
    const todo = await hooks(c0).otherNamed();
    assert.deepStrictEqual(todo.map((x) => x.n).sort(), ['Sei Palloncini', 'Seven Kites']);
    assert.strictEqual(await tmdb.otherNames(todo), 1);
    assert.strictEqual(await tmdb.otherNames(todo), 0);
    assert.deepStrictEqual(asked, ['/movie/9?alternative_titles,translations', '/movie/9?alternative_titles,translations']); // (not again for a name that's been asked about)
    const lists = [{ id: 'L0', type: 'xtream', enabled: true }];
    const c = hooks(new Catalog({ lists: { all: () => lists, parsed: new Map([['L0', { items: raws }]]), extras: [] }, epg: null, getSettings: () => ({}) }));
    c.restore(JSON.parse(JSON.stringify(c0.items)), { version: '1' });
    c.build();
    assert.deepStrictEqual(c.items.map((i) => [i.n, (i.alts || []).length]).sort(), [['Seven Kites', 0], ['Six Balloons', 1]]);
  } finally { srv.close(); }
});

test('a folder’s films and series: words of a name aren’t tags, seasons in other languages', () => {
  const { parseName } = require('../lib/library');
  const of = (f) => { const p = parseName('/m/' + f, '/m'); return p.type === 'episode' ? [p.show, p.season, p.episode, p.title] : [p.title, p.year]; };
  for (const [f, want] of [
    ['Hill\'s Web (2006).mkv', ['Hill\'s Web', 2006]], ['Lady.Web.2024.1080p.WEB-DL.x264.mkv', ['Lady Web', 2024]], ['Dark Web.mkv', ['Dark Web', null]], ['DARK WEB.mkv', ['DARK WEB', null]],
    ['The Extended Family (2013).mkv', ['The Extended Family', 2013]], ['Harbor.EXTENDED.1080p.mkv', ['Harbor', null]], ['Harbor.1995.PROPER.1080p.mkv', ['Harbor', 1995]], ['Harbor (Extended Cut).mkv', ['Harbor', null]], ['UHD Life (2020).mkv', ['UHD Life', 2020]],
    ['Web Hill/Season 1/Web Hill S01E01.mkv', ['Web Hill', 1, 1, '']], ['Show/Season 1/Show S01E05 The Web.mkv', ['Show', 1, 5, 'The Web']], ['Show/Season 1/Show.S01E07.1080p.WEB.mkv', ['Show', 1, 7, '']], ['Show/Season 1/Show.S01E08.WEB.1080p.mkv', ['Show', 1, 8, '']],
    ['Show/Saison 1/01 - Pilote.mkv', ['Show', 1, 1, 'Pilote']], ['Show/Staffel 2/Folge 3.mkv', ['Show', 2, 3, '']], ['Show/Season 1 (2019)/E02.mkv', ['Show', 1, 2, '']], ['Show/Season 1/01 - Pilot.mkv', ['Show', 1, 1, 'Pilot']],
    ['Season of Hills/Season of Hills.mkv', ['Season of Hills', null]],
  ]) assert.deepStrictEqual(of(f), want, f);
});

test('what was watched of a folder’s file goes with its better name', () => {
  const { Library } = require('../lib/library'), { Lists } = require('../lib/lists');
  assert.ok(Library && Lists);
  const raw = { type: 'movie', name: 'Hill\'s Web', year: 2006, group: 'Movies', url: 'local:F:1', local: { list: 'F', id: '1' } };
  const old = build([{ ...raw, name: 'Hill\'s' }]).items[0];
  const c = build([{ ...raw, was: { name: 'Hill\'s', type: 'movie', year: 2006, ep: null, show: '' } }], { before: [JSON.parse(JSON.stringify(old))] });
  assert.strictEqual(c.items[0].n, 'Hill\'s Web');
  assert.strictEqual(c.renamed.get(old.k), c.items[0].k);
  // An episode that was a film of its own ("Saison 1/01 - Pilote").
  const e = { type: 'episode', name: 'Show S01E01 Pilote', show: 'Show', ep: { season: 1, episode: 1, title: 'Pilote' }, group: 'TV Shows', url: 'local:F:2', local: { list: 'F', id: '2' } };
  const film = build([{ type: 'movie', name: '01 - Pilote', year: 0, group: 'TV Shows', url: 'local:F:2' }]).items[0];
  const d = build([{ ...e, was: { name: '01 - Pilote', type: 'movie', year: 0, ep: null, show: '' } }], { before: [JSON.parse(JSON.stringify(film))] });
  assert.strictEqual(d.renamed.get(film.k), d.items.find((i) => i.t === 'episode').k);
});

test('a child isn’t given a title nobody knows that has a Japanese name, because of its category alone', () => {
  const { verdict, japanese, plain } = require('../lib/forkids');
  const of = (n, more = {}, o = {}) => verdict({ t: 'show', n, rg: 'KIDS', kids: true, ...more }, { lvl: -1, ...o });
  for (const n of ['Kaze no Otome', 'Yoru wa Kimi Dake', 'Hikari Hunter Picture Drama', 'Mahou Gakuen Specials']) assert.strictEqual(of(n), 0, n);
  // What's not Japanese stays, and so does what something else says is for children.
  for (const n of ['The Little Blue Boat', 'Banana Boat', 'Puppy Island Specials', 'Pat & Mat', 'Kika', 'Ojamajo Doremi']) assert.strictEqual(of(n), 1, n);
  assert.strictEqual(of('Kaze no Otome', { gn: ['Animation', 'Kids'] }), 1);
  assert.strictEqual(of('Kaze no Otome', { gn: ['Animation', 'Family'], c: 'TV-Y' }, { lvl: 0 }), 1);
  assert.strictEqual(japanese(plain('Dora Banana Time')), false);
});

test('categories are written properly, and what somebody chose by the old name still holds', () => {
  for (const [raw, now] of [['|UK| EFL SOCCER', 'EFL Soccer'], ['BTN+ PPV', 'BTN+ PPV'], ['CA| PPV-LIVE EVENTS', 'PPV-Live Events'], ['LA LIGA TEAM PPV', 'La Liga Team PPV'], ['SKY SPORTS', 'Sky Sports'], ['24/7 SEREIS', '24/7 Series'],
    ['AS', 'Asia'], ['AM', 'America'], ['VOD - CHRISTMAS\u00a0MOVIES', 'Christmas Movies'], ['VOD - AS GOOD AS NEW', 'As Good as New'], ['Vip Lounge', 'Vip Lounge'], ['DRAMA', 'Drama']]) assert.strictEqual(T.tidyGroup(raw), now, raw);
  const two = [entry('live', 'UK| Harbor Sport 1', '|UK| EFL SOCCER'), entry('live', 'UK| Harbor Sport 2', 'SPORTS')];
  // Hidden for everyone, blocked for a profile, behind the parental PIN, and a rule: all made with "Efl Soccer".
  assert.deepStrictEqual(build(two).items.map((i) => i.g), ['EFL Soccer', 'Sports']);
  assert.deepStrictEqual(build(two, { settings: { hiddenGroups: ['Efl Soccer'] } }).items.map((i) => i.g), ['Sports']);
  assert.deepStrictEqual(build(two, { settings: { groupRules: [{ match: 'Efl Soccer', to: 'Football' }] } }).items.map((i) => i.g), ['Football', 'Sports']);
  assert.deepStrictEqual(build([entry('movie', 'Night Ferry', 'AM| 24/7 SEREIS')], { settings: { groupRules: [{ match: '24/7 Sereis', to: 'Btn+' }] } }).items.map((i) => i.g), ['BTN+']);
  const c = build(two), f = c.filterFor({ id: 'p', restrictions: { types: [], maxCert: '', blockedGroups: ['Efl Soccer'] } });
  assert.deepStrictEqual(c.items.map((i) => f.test(i)), [false, true]);
  const { Overrides } = require('../lib/overrides');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'd34g-')), o = new Overrides(dir);
  o.setLocks({ groups: ['Efl Soccer'] });
  assert.deepStrictEqual(c.items.map((i) => o.isLocked(i)), [true, false]);
  o.lock('group', 'EFL Soccer', false); // (and it can be taken off by its name now)
  assert.deepStrictEqual(c.items.map((i) => o.isLocked(i)), [false, false]);
  const moved = { ...c.items[1] };
  Overrides.applyTo(moved, { g: 'Efl Soccer' });
  assert.strictEqual(moved.g, 'EFL Soccer'); // (a channel moved there is still with the others)
  o.file.flush(true); // (before its folder goes)
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a title that’s short and in capitals, with its year behind a dash: its name, not the year', () => {
  const of = (n) => { const i = build([entry('movie', n, 'MOVIES')]).items[0]; return i && `${i.n} ${i.y || '-'}`; };
  for (const [n, want] of [['EN - HEAT - 1995', 'HEAT 1995'], ['EN| ATM - 2012', 'ATM 2012'], ['EN - 42 - 2013', '42 2013'], ['EN - 1995 - 2024', '1995 2024'], ['4N1K - 2017', '4N1K 2017'], ['EN - Prime - 2005', 'Prime 2005'],
    ['SC - 300 - 2007', '300 2007'], ['AR - AR - 88 - 2015', '88 2015'], ['EN - 1923', '1923 -'], ['NF - 1923', '1923 -'], ['NF - 1917 (2019)', '1917 2019'], ['EN - SAS - Quiet Harbor (2021)', 'SAS - Quiet Harbor 2021'],
    ['EN - CAM - Quiet Harbor (2026)', 'Quiet Harbor 2026'], ['EN - 18+ - Quiet Harbor (2026)', 'Quiet Harbor 2026'], ['SC-4K-HDR - Quiet Harbor (2026)', 'Quiet Harbor 2026'], ['EN - EN - Quiet Harbor (2020)', 'Quiet Harbor 2020'], ['QX2 - Quiet Harbor (2020)', 'Quiet Harbor 2020'],
    ['CA - Quiet.Harbor.2005.2005.1080p.CRAV.WEB-DL.AAC2.0.H.264-NOGRP', 'Quiet Harbor 2005']]) assert.strictEqual(of(n), want, n);
  // What was watched as "1995" goes along.
  const raw = entry('movie', 'EN - HEAT - 1995', 'MOVIES'), c = build([raw]), old = [...c.renamed].filter(([, to]) => to === c.items[0].k);
  assert.ok(old.length, 'its key as it was is known');
});

test('a numbered channel with nothing on keeps its name and number; a fight’s day behind the year isn’t a note', () => {
  const c = build([entry('live', 'PPV| UFC [BG] 50 [EVENT ONLY]', 'UFC PPV'), entry('live', 'PPV| UFC [BG] 45 [EVENT ONLY]', 'UFC PPV'), entry('live', 'PPV| UFC INT [BG] 50 [EVENT ONLY]', 'UFC PPV'), entry('live', 'PPV| UFC INT [BG] 20 [Harbor Fights 12 (2026-10-24 10:00:05)]', 'UFC PPV')]);
  assert.deepStrictEqual(c.items.map((i) => i.n), ['PPV: UFC 50', 'PPV: UFC 45', 'PPV: UFC INT 50', 'PPV: UFC INT 20']);
  const f = build([entry('movie', 'Boxing (2019) 11 30 Hill vs Dale', 'SPORT'), entry('movie', 'SPT - Boxing (2019) 12 06 Ridge vs Brook', 'SPORT'), entry('movie', 'Quiet Harbor (2019) TOM HILL', 'FILMS')]);
  assert.deepStrictEqual(f.items.map((i) => i.n), ['Boxing 2019-11-30 Hill vs Dale', 'Boxing 2019-12-06 Ridge vs Brook', 'Quiet Harbor']);
});

test('a league’s numbered channels with the hour alone: one each, not all the day’s games in one', () => {
  const c = build(['NFL  | 03 - SAT 8pm Harbor at Ridge', 'NFL  | 05 - 1pm Brook at Dale', 'NFL  | 12 - 4:05pm Hill at Brook', 'NHL | 01 - 2pm Harbor @ Ridge', 'NHL | 02 - 2pm Brook @ Dale'].map((n) => entry('live', n, 'GAMES')));
  assert.deepStrictEqual(c.items.map((i) => [i.n, i.ev]), [['NFL 03', 'Harbor at Ridge'], ['NFL 05', 'Brook at Dale'], ['NFL 12', 'Hill at Brook'], ['NHL 01', 'Harbor @ Ridge'], ['NHL 02', 'Brook @ Dale']]);
});

test('“Event 5” of several services: one channel each, with the service’s name on it', () => {
  const c = build(['Setanta | Event 5', 'HBO Max UK | Event 5', 'TNT SPORTS | Event 5', 'Harbor Plus | Event 5', 'UK| Event 5', 'Harbor vs Dale | Event 6'].map((n) => entry('live', n, 'X PPV')));
  assert.deepStrictEqual(c.items.map((i) => i.n), ['Setanta Event 5', 'HBO Max UK Event 5', 'TNT SPORTS Event 5', 'Harbor Plus Event 5', 'Event 5', 'Event 6']);
});
