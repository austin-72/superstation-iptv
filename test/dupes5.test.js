// 2.9.7: a name that's only part of a better-known film's title isn't that film ("Men" isn't "12 Angry Men"); other
// ways a provider writes a name are searched when it finds nothing; notes about the copy come off names; a film in a
// country's other language is in that language; one series despite one provider's wrong TMDB number; a fight night's
// main card is the event.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs'), os = require('os'), path = require('path');
const { Tmdb } = require('../lib/tmdb');
const { Catalog } = require('../lib/catalog');
const T = require('../lib/titles');
const L = require('../lib/langs');

async function withTmdb(search, fn) {
  const asked = [];
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const q = u.searchParams.get('query');
    if (q) asked.push(q);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(u.pathname.startsWith('/search/') ? { results: search[q] || [] } : {}));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try { await fn(new Tmdb({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'dupes5-')), getKey: () => 'k', base: `http://127.0.0.1:${srv.address().port}` }), asked); } finally { srv.close(); }
}

test('the same few words in another order are another title', () => {
  assert.ok(!T.sameTitle('Zero Day', 2007, 'Day Zero', 2007));
  assert.ok(!T.sameTitle('Night Shift', 0, 'Shift Night', 0));
  assert.ok(T.sameTitle('Zero Day', 2007, 'Zero Day', 2007));
});

test('a name that is only part of TMDB’s longer title', () => {
  assert.ok(T.insideTitle('Men', '12 Angry Men'));
  assert.ok(T.insideTitle('The Squad', 'The Suicide Squad'));
  assert.ok(T.insideTitle('Maverick', 'Top Gun: Maverick'));
  assert.ok(!T.insideTitle('Interstellar', 'Interstellar'));
  assert.ok(!T.insideTitle('Men in Black', 'Men'));
});

test('such a match found by searching a name with no year is doubted, once; not a provider’s number, nor with a year', () => withTmdb({}, async (t) => {
  const it = { k: 'M', t: 'movie', n: 'Men', ad: new Date(2022, 6, 1).getTime() };
  t.meta.data.m.M = { tmdb: 389, y: 1957, title: '12 Angry Men' };
  t.map.data.m.M = { id: 389, type: 'movie' };
  assert.strictEqual(t.doubtful(it), true);
  t.map.data.m.M = { id: 389, type: 'movie', rc: 1 };
  assert.strictEqual(t.doubtful(it), true, 'looked up again for its year before: still doubted for this');
  t.map.data.m.M = { id: 389, type: 'movie', cd: 1 };
  assert.strictEqual(t.doubtful(it), false, 'once');
  t.map.data.m.M = { id: 389, type: 'movie', list: 1 };
  assert.strictEqual(t.doubtful(it), false, 'the provider’s own number');
  t.map.data.m.M = { id: 389, type: 'movie' };
  assert.strictEqual(t.doubtful({ ...it, y: 1957 }), false, 'a year of its own that agrees');
}));

test('searching: the one called exactly that before a better-known film with the name in its title', () => withTmdb({
  Men: [{ id: 389, title: '12 Angry Men', release_date: '1957-04-10' }, { id: 780609, title: 'Men', release_date: '2022-05-20' }],
  'The Fellowship of the Ring': [{ id: 120, title: 'The Lord of the Rings: The Fellowship of the Ring', release_date: '2001-12-18' }],
}, async (t) => {
  // (The list says it had it in 2020: the 2022 film is still the one called "Men".)
  const m = await t.match({ k: 'A', t: 'movie', n: 'Men', ad: new Date(2020, 0, 1).getTime() });
  assert.strictEqual(m.id, 780609);
  assert.ok(m.late, 'marked, so it isn’t doubted for its year');
  assert.strictEqual((await t.match({ k: 'B', t: 'movie', n: 'The Fellowship of the Ring' })).id, 120, 'none called exactly that: the longer title');
}));

test('nothing by that name: the other ways it may be written are searched, and only a title clearly that name is taken', () => withTmdb({
  'Vampire Carnival': [{ id: 1634905, title: 'Vampire Carnival', release_date: '2026-03-01' }],
  'You Only Live Twice': [{ id: 667, title: 'You Only Live Twice', release_date: '1967-06-12' }],
  Crave: [{ id: 5, title: 'Craving', release_date: '2026-01-01' }],
}, async (t, asked) => {
  assert.strictEqual((await t.match({ k: 'V', t: 'movie', n: 'Vampire Carnival, Crave', y: 2026 })).id, 1634905);
  assert.strictEqual((await t.match({ k: 'J', t: 'movie', n: 'JAMES BOND 05 You Only Live Twice', y: 1967 })).id, 667);
  assert.ok(asked.includes('Vampire Carnival, Crave') && asked.includes('Vampire Carnival'));
  // Not found before (when only its own name was searched for): looked up again, once.
  t.map.data.m.N = { none: Date.now() };
  assert.strictEqual((await t.match({ k: 'N', t: 'movie', n: 'Vampire Carnival, Crave', y: 2026 })).id, 1634905);
  t.map.data.m.O = { none: Date.now(), sn: 1 };
  assert.strictEqual(await t.match({ k: 'O', t: 'movie', n: 'Vampire Carnival, Crave', y: 2026 }), null);
  assert.strictEqual(await t.match({ k: 'C', t: 'movie', n: 'Nothing Here, Crave', y: 2026 }), null, '"Craving" isn’t "Crave"');
  assert.ok(t.map.data.m.C.sn);
}));

test('notes about the copy come off names (and a cinema recording is marked)', () => {
  const same = [
    ['You Only Live Twice (James_Bond)', 'You Only Live Twice'], ['City of Dreams - With English Subtitles', 'City of Dreams'],
    ['Scary Movie Subs)', 'Scary Movie'], ['Predator: Badlands -PREHD', 'Predator: Badlands'], ['Arena Wars LQ', 'Arena Wars'],
    ['Moscow Mission Chinese-English Subs', 'Moscow Mission'], ['Holy Emy (PHILIPPINES ENG-SUB)', 'Holy Emy'],
    ['The Roundup: Punishment - Korean Movie with English Subtitles', 'The Roundup: Punishment'], ['Room in Rome (+18)', 'Room in Rome'],
    ['Jojo’s Bizarre Adventure: Steel Ball Run -AUDIO]', 'Jojo’s Bizarre Adventure: Steel Ball Run'],
    ['The Substance', 'The Substance'], ['Das Boot', 'Das Boot'], ['English Vinglish', 'English Vinglish'], ['The Sub', 'The Sub'], ['Dubai', 'Dubai'],
  ];
  for (const [a, b] of same) assert.strictEqual(T.tidyVod(a).n, b, a);
  assert.ok(T.tidyVod('Shadow Force -CAM-RGB').cam);
  assert.deepStrictEqual([T.tidyVod('Scary Movie - 2026 HDRIP').n, T.tidyVod('Scary Movie - 2026 HDRIP').y], ['Scary Movie', 2026]);
  assert.strictEqual(T.tidyVod('Blade Runner 2049').n, 'Blade Runner 2049');
});

test('a film or series named only by its country, in a category in that country’s other language, is in that language', () => {
  assert.deepStrictEqual(L.detect({ name: 'CA - Aline (2020)', group: '|FR| ✪ QUEBEC FILMS', type: 'movie' }).langs, ['fr']);
  assert.deepStrictEqual(L.detect({ name: 'CA - Aline (2020)', group: '|EN| MOVIES', type: 'movie' }).langs, ['en']);
  assert.deepStrictEqual(L.detect({ name: 'FR - Le Film', group: '|EN| MOVIES', type: 'movie' }).langs, ['fr'], 'not another country’s language');
  assert.deepStrictEqual(L.detect({ name: 'US: Univision', group: 'LATINO', type: 'live' }).langs, ['en'], 'channels as before');
});

let n = 0;
const entry = (name, group, type = 'movie') => ({ name, type, url: `http://p/${type === 'show' ? 'series' : 'movie'}/u/p/${++n}.mp4`, group });
function catalogOf(lists, hooks = {}) {
  const parsed = new Map(lists.map((l) => [l.id, { items: l.items, epgUrls: [] }]));
  const c = new Catalog({ lists: { all: () => lists.map((l) => ({ id: l.id, name: l.id, enabled: true, type: 'xtream' })), parsed }, epg: { has: () => false, resolve: () => null }, getSettings: () => ({ tidyGroups: true, groupRules: [], hiddenGroups: [], hiddenKeys: [] }) });
  c.keepLangs = () => ({ langs: new Set(['en']), unknown: true });
  Object.assign(c, hooks);
  c.build();
  return c;
}

test('a series of exactly the same name and year is one, though one provider’s TMDB number is wrong', () => {
  const show = (name, group, tmdb) => ({ ...entry(name, group, 'show'), tmdb, xt: { kind: 'series', id: String(++n) } });
  // (A series' key has no year, and the same name in one language is one key anyway: the multi-language copy is the case.)
  const lists = [
    { id: 'A', items: [show('EN - Cunk on Earth (2022)', '|EN| SERIES', '83978'), show('EN - Fake Show (2020)', '|EN| SERIES', '11')] },
    { id: 'B', items: [show('MULTI - Cunk on Earth (2022)', '|MULTI| NETFLIX', '342130'), show('MULTI - Fake Show (2021)', '|MULTI| NETFLIX', '12')] },
  ];
  const shows = catalogOf(lists).items.filter((i) => i.t === 'show');
  assert.strictEqual(shows.filter((i) => i.n === 'Cunk on Earth').length, 1);
  assert.strictEqual(shows.filter((i) => i.n === 'Fake Show').length, 2, 'a year apart, numbers apart: two');
});

test('a fight night’s main card is the event; its prelims stay apart', () => {
  const lists = [
    { id: 'A', items: [entry('EN - UFC 334: Gane vs. Hokit (Main Card) (2026)', '|EN| SPORT'), entry('EN - UFC 334: Gane vs. Hokit (Prelims) (2026)', '|EN| SPORT')] },
    { id: 'B', items: [entry('EN - UFC 334: Gane vs. Hokit (2026)', '|EN| UFC')] },
  ];
  const first = catalogOf(lists);
  const ids = {};
  for (const it of first.items) ids[it.k] = { id: 1794497 };
  const films = catalogOf(lists, { tmdbOf: (k) => ids[k] || null }).items.filter((i) => i.t === 'movie');
  assert.strictEqual(films.length, 2);
  assert.ok(films.some((f) => /Prelims/.test(f.n)));
});

test('a fight night’s parts stay apart, even with the main card counting as the event', () => {
  const lists = [
    { id: 'A', items: [entry('EN - UFC 303: Pereira vs. Prochazka 2 (2024)', '|EN| SPORT')] },
    { id: 'B', items: ['1', '2', '3'].map((p) => entry(`EN - UFC 303 MAIN CARD - PART ${p} (Pereira vs Prochazka 2) - Full Fight (2024)`, '|EN| UFC')) },
  ];
  const first = catalogOf(lists);
  const ids = {};
  for (const it of first.items) ids[it.k] = { id: 1275277 };
  assert.strictEqual(catalogOf(lists, { tmdbOf: (k) => ids[k] || null }).items.filter((i) => i.t === 'movie').length, 4);
});

test('two titles of one name and year that TMDB surely matched to different entries stay apart', () => {
  // (Names only written another way — the same name is one key anyway, and a copy that's another film is split off by
  // its length: lib/copysplit.js.)
  const lists = [
    { id: 'A', items: [entry('EN - Kiralık Aşk (2015)', '|EN| DRAMA')] },
    { id: 'B', items: [entry('EN - Kiralik Ask (2015)', '|EN| TURKISH')] },
  ];
  assert.strictEqual(catalogOf(lists).items.filter((i) => i.t === 'movie').length, 1, 'one by name and year');
  const first = catalogOf([lists[0]]), second = catalogOf([lists[1]]);
  const ids = { [first.items[0].k]: { id: 63549 }, [second.items[0].k]: { id: 99999 } };
  assert.strictEqual(catalogOf(lists, { tmdbOf: (k) => ids[k] || null }).items.filter((i) => i.t === 'movie').length, 2);
});
