'use strict';
// 3.1.3: search — what's meant first, spelled wrong or by sound, phrases, games, and which titles people know.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const NORM = /V\.norm = function[\s\S]*?\n\};/.exec(read('web/js/core.js'))[0];

let nk = 0;
const T = (n, y, fm, t = 'movie', o = {}) => ({ k: 'k' + ++nk, t, n, y, fm, ...o });
const CH = (n, o = {}) => ({ k: 'c' + ++nk, t: 'live', n, ...o });
function engine(items, data = {}) {
  const V = { on() { return () => {}; }, emit() {}, idle() {}, now: () => Date.now(), smart: null };
  const S = { items, settings: { smart: { region: 'US' } }, data: { progress: {}, hidden: [], list: [], favs: [], ...data } };
  vm.runInContext(NORM + '\n' + read('web/js/search.js'), vm.createContext({ V, S, Map, Set, Float64Array, Date, Math, String, Array }));
  V.search.buildNow();
  const names = (l) => Array.from(l, (it) => it.n);
  return { V, find: (q, o) => names(V.search.find(q, o || {})), near: (q) => names(V.search.near(q)), once: (q) => names(V.search.once(V.search.find(q, {}))) };
}
const LIB = [
  T('Harbour', 2009, 5), T('Harbour', 2018, 8), T('Harbouring Doubts', 2010, 44, 'show'), T('Harbour Nights: The Hunt', 2024, 6), T('The Tugboats of Harbour Bay', 1990, 30, 'show'),
  T('Meet the Pockners', 2004, 36), T('Little Pockners', 2010, 34), T("Father Pocock", 2013, 20, 'show'), T('A Quiet Garden', 2018, 40), T('A Quiet Garden: Part II', 2021, 38),
  T('Left Alone', 1990, 40), T('Left Alone 2: Lost at Sea', 1992, 39), T('Left Alone 3', 1997, 34), T('The Lords of the Reef: The First Wave', 2001, 45), T('The Lords of the Reef: The Last Wave', 2003, 45),
  T('Winter', 2017, 43), T('Winter Sports Day', 2020, 3), T('A Merry Otto Brown Winter', 1965, 29), T('The Winter Ottoman', 2024, 2), T('The Big Clock', 2007, 45, 'show'), T('The Hand Bag', 1987, 12),
  T('The Office Block', 2005, 40, 'show'), T('The Office Block UK', 2001, 34, 'show'), T('The Otter', 2022, 40, 'show'), T('Zorblax', 2000, 20), T('Mr. Pim’s Toy Shop', 1999, 25),
  CH('GNN', { E: 1, a: [1, 2, 3], sc: ['c:US'] }), CH('GNN HD', { a: [1] }), CH('GNN | 08'), CH('US: GNN 2'), CH('Harbour TV', { no: 7 }), CH('TNX US'), CH('TNX UK'),
];

test('among names that match alike, the one people know: before an unknown title called exactly the one word typed', () => {
  const s = engine(LIB);
  assert.deepStrictEqual(s.find('harbour').slice(0, 3), ['Harbouring Doubts', 'Harbour', 'Harbour']);
  assert.strictEqual(s.find('winter')[0], 'Winter', 'a word that’s a title many know is that title');
  assert.strictEqual(s.find('harbour', { types: ['show'] })[0], 'Harbouring Doubts');
  assert.ok(s.find('harbour').indexOf('The Tugboats of Harbour Bay') < s.find('harbour').indexOf('Harbour Nights: The Hunt'), 'a well-known one with the word in it before an obscure one that starts with it');
  assert.strictEqual(s.find('left alon')[0], 'Left Alone', 'the last word half typed: not its sequels');
  assert.strictEqual(s.find('otto winter')[0], 'A Merry Otto Brown Winter', 'both words, in any order');
});
test('yours a little higher: what you’ve watched, a favourite channel; what you’ve hidden last', () => {
  const a = CH('Kite Sports 1'), b = CH('Kite Sports 2'), c = T('Kite Sports', 2001, 30, 'movie');
  assert.strictEqual(engine([a, b, c]).find('kite sp')[0], 'Kite Sports');
  assert.strictEqual(engine([a, b], { favs: [b.k] }).find('kite sp')[0], 'Kite Sports 2');
  assert.strictEqual(engine([a, b, c], { hidden: [c.k] }).find('kite sp').pop(), 'Kite Sports');
  const e1 = T('Moth', 2001, 20, 'show'), e2 = T('Moths', 2001, 24, 'show');
  assert.strictEqual(engine([e1, e2], { progress: { ep: { sk: e1.k, p: 1 } } }).find('mot')[0], 'Moth', 'an episode of it watched');
});
test('words that say what’s wanted aren’t part of the name', () => {
  const s = engine(LIB);
  for (const [q, want] of [['the office block us', 'The Office Block'], ['left alone movie', 'Left Alone'], ['the otter season 2', 'The Otter'], ['the otter season 2 episode 3', 'The Otter'], ['the otter s2', 'The Otter'], ['a quiet garden full movie', 'A Quiet Garden']]) assert.strictEqual(s.find(q)[0], want, q);
  assert.strictEqual(s.find('the office block uk')[0], 'The Office Block UK');
});
test('spelled wrong, by letters or by sound; what’s there as typed doesn’t bring words like it', () => {
  const s = engine(LIB);
  for (const [q, want] of [['paukner', 'Meet the Pockners'], ['kwite garden', 'A Quiet Garden'], ['zorblacks', 'Zorblax'], ['a quite garden', 'A Quiet Garden'], ['litle pokners', 'Little Pockners']]) assert.strictEqual((s.find(q)[0] || s.near(q)[0]), want, q);
  assert.deepStrictEqual(s.find('big clock').filter((n) => n === 'The Hand Bag'), []);
  assert.deepStrictEqual(s.near('copper lantern'), [], 'nothing like it: nothing, not junk');
  assert.ok(/^The Lords of the Reef/.test(s.find('lotr')[0]), 'the first letters of a well-known title');
});
test('a channel: with a guide and in several lists before a numbered event channel; its number as it’s typed', () => {
  const s = engine(LIB);
  assert.strictEqual(s.find('gnn')[0], 'GNN');
  assert.strictEqual(s.find('gnn').filter((n) => /GNN/.test(n)).pop(), 'GNN | 08');
  assert.deepStrictEqual(s.once('gnn').filter((n) => /GNN/.test(n)), ['GNN', 'US: GNN 2', 'GNN | 08'], 'in HD too: once');
  assert.deepStrictEqual(s.once('tnx').sort(), ['TNX UK', 'TNX US'], 'another country’s is another channel');
  assert.strictEqual(s.find('7')[0], 'Harbour TV');
  assert.ok(!s.find('007').includes('Harbour TV'), '007 isn’t channel 7');
});
test('the same film in two versions: once, unless it’s another year’s', () => {
  const a = T('Pond Life', 2026, 20, 'movie', { i: 'p1' }), b = T('Pond Life - 2026 KR', 2026, 20, 'movie', { i: 'p1' }), c = T('Pond Life 4K', 2026, 0, 'movie', { i: 'x' }), d = T('Pond Life', 1999, 9, 'movie', { i: 'p9' }), e = T('Pond Life', 2026, 5, 'show', { i: 's' });
  const s = engine([a, b, c, d, e]);
  assert.deepStrictEqual(Array.from(s.V.search.once(s.V.search.find('pond life', {})), (x) => x.k).sort(), [a.k, d.k, e.k].sort());
  const r = s.V.search.find('pond life', {});
  assert.strictEqual(r.scores.length, r.length); assert.ok(r.scores[0] >= r.scores[1], 'and how well each matches, for the page');
});

// ---------------------------------------------------------------- phrases
test('what’s asked for, not a name: "winter movies", "best horror", "90s comedies", "new series", "shows like …"', () => {
  const src = read('web/js/searchpage.js'), from = src.indexOf('/**\n * What a search asks for');
  const defs = { 'h:winter': { id: 'h:winter', k: 'hol', n: ['winter'] }, 'g:kids': { id: 'g:kids', k: 'genre', n: ['kids family'] } };
  const V = { t: (s, o) => s.replace(/\{(\w+)\}/g, (m, k) => o[k]), smart: { on: () => true, searchNames: (id) => defs[id].n, called: (id, q) => defs[id].n.some((n) => n === q || n.startsWith(q + ' ')), matching: (q) => Object.values(defs).filter((d) => d.n.some((n) => n.startsWith(q))) } };
  const S = { genres: new Map([['Horror', []], ['Comedy', []], ['Drama', []]]) };
  vm.runInContext(NORM + '\n' + src.slice(from), vm.createContext({ V, S, Date }));
  const P = (q) => { const p = V.searchPhrase(q); return p && [p.kind, p.sort, p.rest, p.f ? p.f.genres.join() + (p.f.from || '') : '', p.like]; };
  assert.deepStrictEqual(P('winter movies'), ['movie', '', 'winter', '', '']);
  assert.deepStrictEqual(P('best kids movies'), ['movie', 'best', 'kids', '', '']);
  assert.deepStrictEqual(P('best horror'), ['', 'best', 'horror', 'Horror', '']);
  assert.deepStrictEqual(P('scary films'), ['movie', '', 'scary', 'Horror', '']);
  assert.deepStrictEqual(P('90s comedies'), ['', '', '90s comedies', 'Comedy1990', '']);
  assert.deepStrictEqual(P('new series'), ['show', 'new', '', '', '']); assert.strictEqual(V.searchPhrase('new series').label, 'New series');
  assert.deepStrictEqual(P('movies'), ['movie', '', '', '', '']); assert.strictEqual(V.searchPhrase('movies').label, 'Popular movies');
  assert.deepStrictEqual(P('tv shows'), ['show', '', '', '', '']);
  assert.deepStrictEqual(P('shows like the otter'), ['show', '', '', '', 'the otter']);
  assert.deepStrictEqual(P('meilleures séries'), ['show', 'best', '', '', '']);
  for (const q of ['the otter', 'new girl', 'best man', 'left alone', 'winter', 'a new hope', 'good place', 'the movies that made us', 'channels', '']) assert.strictEqual(V.searchPhrase(q), null, q);
});

// ---------------------------------------------------------------- how well known
test('how well known a title is: by how many have rated it, or how popular it is until that’s known', () => {
  const { Catalog } = require('../lib/catalog');
  const f = (o) => Catalog.fameOf({ t: 'movie', ...o });
  assert.deepStrictEqual([f({ vo: 99 }), f({ vo: 9999 }), f({ vo: 99, t: 'show' }), f({})], [20, 40, 25, 0]);
  assert.ok(f({ pop: 25 }) > f({ pop: 2 }) && f({ pop: 5000 }) <= 45);
  assert.ok(f({ vo: 30, pop: 300 }) > f({ vo: 300, pop: 1 }), 'new, and everybody is talking about it');
  assert.ok(f({ alts: [1, 2, 3] }) > 0 && f({ alts: new Array(50) }) <= 8, 'nothing known but that several lists have it');
  assert.strictEqual(Catalog.compact({ k: 'a', t: 'movie', n: 'A', vo: 9999 }).fm, 40);
  assert.ok(!('fm' in Catalog.compact({ k: 'a', t: 'live', n: 'A', alts: [1] })));
});
test('TMDB’s most-rated titles: read once a month, a page at a time; what came is kept when it breaks off', async () => {
  const { Known } = require('../lib/known');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'known-')), asked = [];
  let broken = false, on = true;
  const tmdb = { enabled: () => on, get: async (p, q) => { asked.push(p + q.page); if (broken && +q.page > 1) throw new Error('no answer'); assert.strictEqual(q.sort_by, 'vote_count.desc'); return { total_pages: 2, results: [{ id: (p.includes('tv') ? 1000 : 0) + +q.page, vote_count: broken ? 7 : 500 - +q.page }, { id: 9, vote_count: 0 }] }; } };
  const k = new Known({ dataDir: dir, tmdb });
  on = false; assert.strictEqual(await k.refresh(), false); on = true;
  assert.strictEqual(await k.refresh(), true);
  assert.deepStrictEqual(asked, ['/discover/movie1', '/discover/movie2', '/discover/tv1', '/discover/tv2']);
  assert.deepStrictEqual([k.votes('movie', '1'), k.votes('movie', 2), k.votes('show', 1002), k.votes('show', 1), k.votes('movie', 9), k.votes('live', 1), k.votes('movie', '')], [499, 498, 498, 0, 0, 0, 0]);
  assert.strictEqual(await k.refresh(), false, 'not again this month');
  k.file.data.at = k.file.data.tried = 0; broken = true;
  assert.strictEqual(await k.refresh(), true);
  assert.deepStrictEqual([k.votes('movie', 1), k.votes('movie', 2), k.file.data.at], [7, 498, 0], 'the first page is new, the rest as it was; asked again');
  assert.strictEqual(k.due(), false, 'though not straight away');
});

// ---------------------------------------------------------------- games
test('a team or a competition typed: that one, by its name or a word of it, and not by half a word', () => {
  const { SportsIndex, nk: key } = require('../lib/follow');
  const x = new SportsIndex();
  for (const [n, c] of [['Springfield Otters', 5], ['Shelby Otters', 2], ['Capital City Goofs', 3]]) x.teams.set(key(n), { n, c });
  x.comps.set(key('Kite League'), { n: 'Kite League', c: 9 });
  assert.deepStrictEqual(x.named('springfield otters'), { teams: ['Springfield Otters'], comps: [], sure: true });
  assert.deepStrictEqual(x.named('otters'), { teams: ['Springfield Otters'], comps: [], sure: false }, 'the one with more games');
  assert.deepStrictEqual(x.named('kite league'), { teams: [], comps: ['Kite League'], sure: true });
  for (const q of ['the otter', 'otter', 'go', 'spring', 'left alone']) assert.strictEqual(x.named(q), null, q);
});

test('TVs without CSS grid have search’s posters and keyboard in columns too', () => {
  const { cssFallbacks } = require('../lib/cssfallbacks');
  const css = cssFallbacks(read('web/css/p27.css'));
  assert.match(css, /\.sr-cols\.osk-on \.osk-keys > \* \{ flex: none; width: calc\(16\.6667% - \.4rem - \.1px\)/);
  assert.match(css, /html\.tv \.sr-rows \.grid\.poster > \* \{ flex: none; width: calc\(14\.2857% - 1\.1rem - \.1px\)/);
});
