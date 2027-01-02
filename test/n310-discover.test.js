'use strict';
// 3.0.10: finding something to watch — search, the guide, sports, Home's rows.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const js = (f) => fs.readFileSync(path.join(__dirname, '..', 'web', 'js', f), 'utf8');
const NORM = /V\.norm = function[\s\S]*?\n\};/.exec(js('core.js'))[0];

function search(items) {
  const V = { on() { return () => {}; }, emit() {}, idle() {}, now: () => Date.now(), smart: null };
  const S = { items, data: { progress: {}, hidden: [] } };
  const ctx = vm.createContext({ V, S, Map, Set, Float64Array, Date, Math, String, Array });
  vm.runInContext(NORM + '\n' + js('search.js'), ctx);
  V.search.buildNow();
  return { find: (q, o) => Array.from(V.search.find(q, o || {}), (it) => it.n), near: (q) => Array.from(V.search.near(q), (it) => it.n) };
}
let nk = 0;
const m = (n, y, pp, t = 'movie') => ({ k: 'k' + ++nk, t, n, y, pp });
const CAT = [
  m('Rocky', 1976, 60), m('Rocky II', 1979, 30), m('Rocky IV', 1985, 30), m('The Godfather Part II', 1974, 70), m('Kill Bill: Vol. 2', 2004, 50),
  m("Ocean's Eleven", 2001, 60), m('Fast Five', 2011, 70), m('12 Angry Men', 1957, 50), m('Dune: Part Two', 2024, 200), m('Doctor Who', 2005, 200, 'show'),
  m('Doctor Strange', 2016, 80), m('Dr. Strangelove', 1964, 30), m('S.W.A.T.', 2017, 150, 'show'), m('M*A*S*H', 1972, 60, 'show'), m('9-1-1', 2018, 200, 'show'),
  m('E.T. the Extra-Terrestrial', 1982, 60), m('Eternals', 2021, 60), m('X-Men', 2000, 50), m("Grey's Anatomy", 2005, 300, 'show'), m('La Haine', 1995, 20),
  m('Haine Street Blues', 1990, 2), m('John Wick', 2014, 90), m('Wicked', 2024, 200), m('Wicked Little Letters', 2024, 10), m('Top Gun', 1986, 60), m('Top Gun: Maverick', 2022, 130),
  m('Deadpool', 2016, 110), m('Deadpool & Wolverine', 2024, 250), m("Schitt's Creek", 2015, 60, 'show'), m('Law & Order: Special Victims Unit', 1999, 250, 'show'), m('Law & Order', 1990, 150, 'show'),
  m('The Lord of the Rings: The Two Towers', 2002, 90), m('The Big Bang Theory', 2007, 200, 'show'), m('A Quiet Place', 2018, 60), m('A Quiet Place: Day One', 2024, 100),
  { k: 'ae', t: 'live', n: 'A&E', no: 3 }, { k: 'tsn3', t: 'live', n: 'TSN 3', no: 4 }, { k: 'tsn1', t: 'live', n: 'TSN 1', no: 5 }, { k: 'bbc1', t: 'live', n: 'BBC One', no: 6 }, { k: 'cplus', t: 'live', n: 'Canal+', no: 7 },
  { k: 'eq', t: 'live', n: "L'Équipe", no: 8 },
];

test('search: numbers as digits, words or roman numerals, short forms, dots and apostrophes left out', () => {
  const s = search(CAT);
  for (const [q, want] of [['rocky four', 'Rocky IV'], ['rocky 4', 'Rocky IV'], ['godfather part 2', 'The Godfather Part II'], ['kill bill volume 2', 'Kill Bill: Vol. 2'], ['oceans 11', "Ocean's Eleven"], ["ocean's 11", "Ocean's Eleven"],
    ['fast 5', 'Fast Five'], ['twelve angry men', '12 Angry Men'], ['dune part 2', 'Dune: Part Two'], ['dune 2', 'Dune: Part Two'], ['dr who', 'Doctor Who'], ['dr strange', 'Doctor Strange'], ['dr strangelove', 'Dr. Strangelove'],
    ['swat', 'S.W.A.T.'], ['mash', 'M*A*S*H'], ['911', '9-1-1'], ['et', 'E.T. the Extra-Terrestrial'], ['xmen', 'X-Men'], ['grays anatomy', "Grey's Anatomy"], ['haine', 'La Haine'], ['a and e', 'A&E'], ['tsn3', 'TSN 3'],
    ['bbc 1', 'BBC One'], ['canal plus', 'Canal+'], ['equipe', "L'Équipe"], ['lequipe', "L'Équipe"], ['jon wick', 'John Wick'], ['quite place', 'A Quiet Place']]) assert.strictEqual(s.find(q)[0], want, q);
  const w = s.find('wick');
  assert.ok(w.indexOf('John Wick') < w.indexOf('Wicked Little Letters'), 'a whole word before the start of a longer one');
});

test('search: nothing by that name: what comes nearest, and nothing for nonsense', () => {
  const s = search(CAT);
  assert.deepStrictEqual(s.find('top gun 2'), []);
  assert.deepStrictEqual(s.near('top gun 2').slice(0, 2).sort(), ['Top Gun', 'Top Gun: Maverick']);
  assert.ok(s.near('deadpool 3').includes('Deadpool & Wolverine'));
  assert.strictEqual(s.near('shits creek')[0], "Schitt's Creek");
  assert.strictEqual(s.near('law and order svu')[0], 'Law & Order: Special Victims Unit');
  assert.strictEqual(s.near('lotr')[0], 'The Lord of the Rings: The Two Towers');
  assert.strictEqual(s.near('tbbt')[0], 'The Big Bang Theory');
  assert.deepStrictEqual(s.near('qwxz vbnj'), []);
});

test('sports: a followed team is that team, not one a letter away, from elsewhere, or of another sport', () => {
  const F = require('../lib/follow');
  const same = (a, b) => F.sameTeam(F.nk(a), F.nk(b));
  for (const [a, b] of [['New York Jets', 'New York Mets'], ['Iceland', 'Ireland'], ['Chicago Bulls', 'Bills'], ['Bulls', 'Bills'], ['Pacers', 'Packers'], ['Ducks', 'Bucks'], ['Ireland', 'Northern Ireland'], ['Virginia', 'West Virginia'], ['Kansas State', 'Arkansas State']]) assert.ok(!same(a, b), a + ' / ' + b);
  for (const [a, b] of [['Arsnal', 'Arsenal'], ['Kansas City Chiefs', 'Chiefs'], ['Bayern Munchen', 'Bayern'], ['Borusia Monchengladbach', 'Borussia Mönchengladbach'], ['Milwakee Bucks', 'Milwaukee Bucks'], ['New York Rangers', 'Rangers']]) assert.ok(same(a, b), a + ' = ' + b);
  const now = Date.UTC(2026, 9, 3, 15), H = 3600e3;
  const ch = (k, t, c, h) => ({ it: { k, n: 'Sports 1', g: 'Sport' }, list: () => [{ s: now + h * H, e: now + (h + 3) * H, t, c }] });
  const x = new F.SportsIndex();
  for (const _ of x.build([ch('a', 'Rangers at Astros', ['Baseball'], 1), ch('b', 'Rangers at Bruins', ['Hockey', 'NHL'], 2), ch('c', 'Spurs at Lakers', ['Basketball'], 3), ch('d', 'Spurs v Man City', ['Premier League'], 4)], now)); // eslint-disable-line
  const games = (t) => x.matching({ teams: [t] }, { now }).map((m2) => m2.g.t);
  assert.deepStrictEqual(games('New York Rangers'), ['Rangers at Bruins']);
  assert.deepStrictEqual(games('Texas Rangers'), ['Rangers at Astros']);
  assert.deepStrictEqual(games('San Antonio Spurs'), ['Spurs at Lakers']);
  assert.deepStrictEqual(games('Tottenham'), ['Spurs v Man City']);
  assert.deepStrictEqual(games('Rangers'), ['Rangers at Astros', 'Rangers at Bruins']);
});

const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('listings: every word typed, in any order, whatever stands between them; one line a guide channel, what can be watched first', async () => {
  const { titleFinder } = require('../lib/epg');
  const fold = (t) => String(t).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const hit = (q, t, st) => titleFinder(q, fold)(t, st);
  for (const [q, t, st] of [['spider man', 'Spider-Man'], ['spiderman', 'Spider-Man'], ['spider man', 'Spiderman'], ['law and order', 'Law & Order'], ['greys anatomy', 'Grey’s Anatomy'], ["grey's", 'Greys Anatomy'], ['leafs canucks', 'Canucks at Maple Leafs'], ['nfl chiefs', 'NFL Football', 'Chiefs at Bills'],
    ['cafe', 'Le Café'], ['ball', 'Football'], ['us open', 'US Open Tennis'], ['the simpsons', 'Simpsons'], ['l equipe', "L'Équipe du soir"], ['новости', 'Новости дня']]) assert.ok(hit(q, t, st), q + ' in ' + t);
  for (const [q, t] of [['us open', 'Famous Openers'], ['law and order', 'Order in court'], ['a.c', 'abc'], ['chiefs', 'Chief']]) assert.ok(!hit(q, t), q + ' not in ' + t);
  assert.strictEqual(titleFinder('.', fold), null);

  const src = /route\('GET', '\/api\/epg\/search', ((?:async )?\(req, res, p, q, ctx\) => \{[\s\S]*?\n\})\);\n/.exec(SERVER)[1];
  const now = Date.now(), H = 36e5;
  const chans = [{ k: 'sd', epg: 'g', n: 'Arena' }, { k: 'hd', epg: 'g', n: 'Arena HD' }, { k: 'raw', epg: 'g', n: 'Arena' }, { k: 'cu', epg: 'h', n: 'Other', cu: { days: 2 } }];
  const progs = { g: [{ s: now - 3 * H, e: now - 2 * H, t: 'Quiz' }, { s: now - H, e: now + H, t: 'Quiz' }, { s: now + 5 * H, e: now + 6 * H, t: 'Quiz' }], h: [{ s: now - 20 * H, e: now - 19 * H, t: 'Quiz' }, { s: now - 90 * H, e: now - 89 * H, t: 'Quiz' }] };
  const deps = { requireProfile: () => ({ id: 'p' }), chanKnown: () => 0, epgVisible: () => chans, chanShift: () => 0, translit: (s) => s, progOut: (x) => ({ ...x }), titleFinder, userdata: { of: () => ({ data: { favs: [] } }) }, epg: { range: (id) => progs[id] } };
  const h = new Function(...Object.keys(deps), `return ${src}`)(...Object.values(deps));
  const r = await h({}, {}, {}, new URLSearchParams('q=quiz'), {});
  assert.deepStrictEqual(r.map((x) => [x.k, Math.round((x.s - now) / H)]), [['hd', -1], ['hd', 5], ['cu', -20], ['hd', -3], ['cu', -90]]);
});

test('people: a letter or two wrong, and apostrophes left out', async () => {
  const src = SERVER.slice(SERVER.indexOf('const TRANSLIT = {'), SERVER.indexOf("route('GET', '/api/search/people'"));
  const cast = { a: 'Leonardo DiCaprio, Tom Hanks', b: "Lupita Nyong'o", c: 'Arnold Schwarzenegger', d: 'Lupita Nyong’o, Groucho Marx, a man who has never been to sea and hears one night that his ship has come in at last' };
  const items = Object.keys(cast).map((k) => ({ k, t: 'movie', n: 'Film ' + k, cast: cast[k] }));
  const catalog = { items, version: 1, get: (k) => items.find((x) => x.k === k), filterFor: () => ({ test: () => true }) };
  const Catalog = { runSliced: async (g) => { let r; while (!(r = g.next()).done); return r.value; }, fameOf: () => 0 };
  const { hits, q } = new Function('Catalog', 'catalog', 'tmdb', 'typos', `let peopleIdx = null, peopleBuilding = null; const detailsIn = Promise.resolve();${src};return { q: qnorm, hits: async (s) => peopleHits(await peopleIndex(), {}, qnorm(s), '') };`)(Catalog, catalog, { meta: { data: { m: {} } } }, require('../lib/follow').dist);
  assert.ok(q('Nyong’o'));
  for (const [s, want] of [['leonardo dicapro', 'Leonardo DiCaprio'], ['arnold schwarzeneger', 'Arnold Schwarzenegger'], ['schwarzeneger', 'Arnold Schwarzenegger'], ['tom hankes', 'Tom Hanks']]) { const r = await hits(s); assert.strictEqual(r[0] && r[0].name, want, s); assert.ok(r[0].near); }
  const l = await hits('lupita nyongo');
  assert.deepStrictEqual(l.map((x) => [x.cast.slice().sort().join(), x.near]), [['b,d', undefined]], 'one person, however the apostrophe is written');
  assert.deepStrictEqual(await hits('ship'), [], 'a provider’s story in the cast’s place isn’t somebody');
  assert.deepStrictEqual(await hits('matrx'), [], 'a short word on its own isn’t a surname misspelled');
});

test('event channels: the date after "start:", the end when the name gives one, rankings in brackets', () => {
  const { parseEventName, EventGuide } = require('../lib/events');
  const now = Date.UTC(2026, 11, 22, 20), iso = (t) => t && new Date(t).toISOString().slice(0, 16);
  const P = (n) => { const r = parseEventName(n, { tz: 'America/New_York', now }); return [r.title, iso(r.start), iso(r.end)]; };
  assert.deepStrictEqual(P('NFL 05 : Bills vs Chiefs start:2026-12-27 13:00:00 stop:2026-12-27 16:30:00'), ['Bills vs Chiefs', '2026-12-27T18:00', '2026-12-27T21:30'], 'the 27th, not today');
  assert.deepStrictEqual(P('NBA 2 | Lakers vs Celtics 7:00 PM - 10:00 PM ET'), ['Lakers vs Celtics', '2026-12-23T00:00', '2026-12-23T03:00']);
  assert.deepStrictEqual(P('NBA 2 | Lakers vs Celtics 7:00 - 10:00 PM ET'), ['Lakers vs Celtics', '2026-12-23T00:00', '2026-12-23T03:00'], 'seven in the evening');
  assert.deepStrictEqual(P('NBA 2 | Lakers vs Celtics 11:00 - 2:00 PM ET'), ['Lakers vs Celtics', '2026-12-23T16:00', '2026-12-23T19:00']);
  assert.deepStrictEqual(P('EVENT 3 | Darts World Championship 22:00 to 01:00 GMT'), ['Darts World Championship', '2026-12-22T22:00', '2026-12-23T01:00'], 'over midnight');
  assert.deepStrictEqual(P('PPV 7 | Paul vs Tank | SAT 8PM ET / 5PM PT'), ['Paul vs Tank', '2026-12-27T01:00', undefined]);
  assert.deepStrictEqual(P('NHL 05 | Sharks (3) vs Kings (2) 10pm ET'), ['Sharks vs Kings', '2026-12-23T03:00', undefined]);
  // Not ends: a game's number, a score, a date.
  assert.deepStrictEqual(P('NBA 1 | Finals Game 7 - 10 PM ET').slice(1), ['2026-12-23T03:00', undefined]);
  assert.deepStrictEqual(P('PPV 1 | Benfica 2-1 Porto 20:00'), ['Benfica 2-1 Porto', '2026-12-23T01:00', undefined]);
  assert.deepStrictEqual(P('NBA 1 | Heat vs Magic Dec 27-8:00 PM ET').slice(1), ['2026-12-28T01:00', undefined]);
  // In the guide: till its own end, not three hours from the start.
  const g = new EventGuide();
  g.update([{ k: 'a', n: 'EVENT 1 | Le Mans 14:00 - 15:30', tz: 'UTC' }], now - 5 * 36e5);
  assert.deepStrictEqual(g.map.get('ev:a').map((x) => [iso(x.s), iso(x.e)]), [['2026-12-22T14:00', '2026-12-22T15:30']]);
});

function home(guide, S, more) {
  const epg = { any: () => Object.keys(guide).length > 0, has: (c) => !!(c.E || guide[c.k]), nowNext: (c) => ({ now: guide[c.k] || (c.E ? null : { ph: 1, s: 0, e: 9e15, t: c.n }), next: null }) };
  const V = { S, epg, t: (s) => s, on() {}, route(id, f) { V.page = f; }, areaOff: () => false, entry: () => null, recentChannels: () => [], ls: { get: (k, d) => d }, debounce: (f) => f, ...more };
  const ctx = vm.createContext({ V, S, console, Date, Set, setInterval() {}, setTimeout() {}, window: {}, document: { addEventListener() {} } });
  vm.runInContext(NORM + '\n' + js('home.js'), ctx);
  return V;
}

test('an event channel that said it was live isn’t any more once its game is over', () => {
  const now = Date.now(), c = { k: 'e', t: 'live', n: 'NFL 05', g: 'NFL', es: 'live', E: 1 };
  const S = { live: [c], movies: [], shows: [], data: { favs: [], hidden: [], history: [] }, profile: { id: 'me' }, catalogStamp: 1 };
  assert.ok(home({}, S).liveEvent(c), 'the guide not here yet');
  assert.ok(home({ e: { s: now - 1e6, e: now + 1e6, t: 'Bills vs Chiefs' } }, S).liveEvent(c));
  const V = home({ other: { s: now - 1e6, e: now + 1e6, t: 'X' } }, S);
  assert.ok(!V.liveEvent(c));
  assert.deepStrictEqual(Array.from(V.onTvNow('sports')), []);
  assert.ok(V.liveEvent({ k: 'f', es: 'live' }), 'no listing to go by: as its name says');
});

test('continue watching: the next episode not seen yet, though the one after was already', () => {
  const src = js('store.js'), eps = [1, 2, 3, 4].map((e) => ({ k: 'e' + e, t: 'episode', sk: 's', s: 1, e }));
  const all = new Map(eps.map((e) => [e.k, e]));
  const S = { epsByShow: new Map([['s', eps]]), data: { progress: { e1: { w: 1, at: 9, sk: 's' }, e2: { w: 1, at: 5, sk: 's' }, e3: { w: 1, at: 6, sk: 's' } } } };
  const V = { midway: () => false, entry: (k) => all.get(k), inList: () => false, showOf: () => null, episodesOf: (k) => S.epsByShow.get(k) || [] };
  const cut = (name) => new RegExp('V\\.' + name + ' = function[\\s\\S]*?\\n\\};').exec(src)[0];
  vm.runInContext(cut('continueWatching') + '\n' + cut('nextEpisode'), vm.createContext({ V, S, Set, Object }));
  assert.deepStrictEqual(Array.from(V.continueWatching(), (x) => [x.it.k, x.next]), [['e4', true]], 'the first one watched again');
  S.data.progress.e4 = { w: 1, at: 1, sk: 's' };
  assert.deepStrictEqual(Array.from(V.continueWatching()), []);
});

test('"Sports on now": one game on many stations is there once, on a favourite', () => {
  const now = Date.now(), s = now - 1e6, e = now + 1e6, guide = {};
  const live = Array.from({ length: 40 }, (_, i) => ({ k: 'c' + i, t: 'live', n: 'Station ' + i, g: 'Local', E: 1 }));
  live.forEach((c, i) => { guide[c.k] = i < 36 ? { s, e, t: 'Bills at Chiefs', c: ['Sports'] } : { s, e, t: 'NFL Football', st: 'Game ' + (i % 2), c: ['Sports'] }; });
  const V = home(guide, { live, movies: [], shows: [], data: { favs: ['c20'], hidden: [], history: [] }, profile: { id: 'me' }, catalogStamp: 1 });
  assert.deepStrictEqual(Array.from(V.onTvOnce('sports'), (c) => c.k), ['c20', 'c36', 'c37']);
  assert.strictEqual(V.onTvNow('sports').length, 40);
  live.length = 5; V.S.catalogStamp++;
  assert.deepStrictEqual(Array.from(V.onTvOnce('sports'), (c) => c.k), ['c0', 'c1', 'c2', 'c3', 'c4'], 'one game only: its stations, so the row is still there');
});

test('guide: a channel finds its listings with "RAW", "60FPS" or "East" in either name, and never the western feed', () => {
  const { Epg } = require('../lib/epg');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'n310-'));
  const e = new Epg(dir), now = Date.now(), p = [{ s: now, e: now + 1e6, t: 'X' }];
  const g = { 'Discovery.us': 'Discovery Channel', 'TNT.us': 'TNT', 'HBOEast.us': 'HBO East', 'HBOWest.us': 'HBO West', 'TBS.us': 'TBS', 'Empty.us': 'Bravo', 'MTV.uk': 'MTV' };
  e.setSource('g', { channels: Object.fromEntries(Object.entries(g).map(([k, n]) => [k, { names: [n] }])), programmes: Object.fromEntries(Object.keys(g).filter((k) => k !== 'Empty.us').map((k) => [k, p])) });
  const of = (name, tvgId) => e.resolve({ name, tvgId });
  assert.deepStrictEqual(['DISCOVERY CHANNEL RAW', 'TNT 60FPS', 'TBS EAST HD', 'HBO', 'HBO FHD', 'HBO West', 'HBO East'].map((n) => of(n)), ['Discovery.us', 'TNT.us', 'TBS.us', 'HBOEast.us', 'HBOEast.us', 'HBOWest.us', 'HBOEast.us']);
  assert.strictEqual(of('TBS West'), null);
  assert.strictEqual(of('Bravo East'), null, 'a guide channel with nothing on it isn’t worth it');
  assert.strictEqual(of('MTV East', 'mtv.us'), null, 'its id says another country');
  assert.strictEqual(of('MTV RAW'), 'MTV.uk');
  fs.rmSync(dir, { recursive: true });
});

test('recommendations: a film here in two languages once in a row, by the copy the device lists; "Because you watched" only what was', async () => {
  const { Recs } = require('../lib/recs');
  const items = [];
  const add = (k, n, x) => items.push({ k, t: 'movie', n, y: 2000, g: 'Movies', gn: ['Crime'], lg: ['en'], ...x });
  add('seen', 'Seen'); add('listed', 'Listed');
  // (3.2.0: "Title 1", "Title 2"… would be one film series, of which Top picks has one.)
  const word = (i) => 'abcdefghijklm'[i].repeat(5);
  for (let i = 1; i <= 12; i++) { add('fr' + i, word(i) + ' titre', { tmdb: i, lg: ['fr'], r: 9 }); add('en' + i, word(i) + ' title', { tmdb: i, r: 5 }); }
  const by = new Map(items.map((x) => [x.k, x]));
  const catalog = { version: '1', items, get: (k) => by.get(k) || null, filterFor: () => ({ test: () => true, langs: ['en', 'fr'], sig: '' }), findTitle: (t, y, id) => items.filter((x) => x.tmdb === id).map((x) => x.k) };
  const tmdb = { enabled: () => true, related: async (it) => Array.from({ length: 12 }, (_, i) => ({ title: word(i + 1) + ' title', id: i + 1, type: 'movie', w: 1 })) };
  const data = { history: [{ k: 'seen', at: Date.now(), s: 5000 }], progress: {}, ratings: {}, list: ['listed'], hidden: [], impressions: {} };
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'n310-'));
  const r = await new Recs({ dir, catalog, userdata: { of: () => ({ data }) }, accounts: { profile: () => ({ id: 'p1' }), profiles: [{ id: 'p1' }] }, tmdb }).compute('p1');
  fs.rmSync(dir, { recursive: true });
  assert.deepStrictEqual(r.top.slice().sort(), Array.from({ length: 12 }, (_, i) => 'fr' + (i + 1)).sort(), 'the first of the two in the catalogue, as the devices have it');
  assert.deepStrictEqual(r.rows.filter((x) => x.id.startsWith('because:')).map((x) => [x.id, x.keys.length]), [['because:seen', 12]]);
});

test('a page left open: a channel’s card says what’s on now, and "On later" lets go of what has started', () => {
  const now = Date.now(), H = 36e5;
  let clock = now;
  const list = [{ s: now - H, e: now + H / 2, t: 'Quiz' }, { s: now + H / 2, e: now + 2 * H, t: 'News' }];
  const c = { k: 'a', t: 'live', n: 'One', E: 1 };
  // (An element as far as this needs it: its attributes, and the pieces a card is made of.)
  const piece = (html) => ({ innerHTML: html });
  const parse = (html) => {
    const at = Object.fromEntries([...html.matchAll(/ (data-nn|data-k|aria-label)="([^"]*)"/g)].reverse().map((x) => [x[1], x[2]]));
    const bar = /<div class="bar live"><i style="width:([\d.]+)%/.exec(html);
    const el = { at, kids: { '.card-meta': piece(/<div class="card-meta">([\s\S]*)<\/div><\/a>/.exec(html)[1]), '.badges': piece('') }, getAttribute: (k) => at[k], setAttribute: (k, v) => { at[k] = v; } };
    if (bar) { const b = { style: { width: bar[1] + '%' }, parentNode: { removeChild() { delete el.kids['.bar.live']; delete el.kids['.bar.live i']; } } }; el.kids['.bar.live'] = el.kids['.bar.live i'] = b; }
    el.kids['.card-art'] = { appendChild(b) { b.parentNode.removeChild(b); el.kids['.bar.live'] = el.kids['.bar.live i'] = b; b.parentNode = { removeChild() { delete el.kids['.bar.live']; delete el.kids['.bar.live i']; } }; } };
    return el;
  };
  let page = [], ticked = 0;
  const V = { entry: () => c, t: (s) => s, esc: String, tint: () => '', initials: () => '', icon: () => '', pctOf: () => 0, isNew: () => false, clamp: (x, a, b) => Math.min(b, Math.max(a, x)), on() { return () => {}; }, device: {}, ls: { get: (k, d) => d },
    $: (q, el) => el.kids[q] || null, $$: (q) => (/section/.test(q) ? [{ _tick() { ticked++; } }, {}] : page),
    epg: { nowNext: () => ({ now: list.find((p) => p.s <= clock && p.e > clock) || null }) } };
  const doc = { hidden: false, addEventListener() {}, createElement: () => { const d = {}; Object.defineProperty(d, 'innerHTML', { set(h) { d.firstElementChild = parse(h); } }); return d; } };
  const src = js('ui.js'), cut = src.slice(src.indexOf('/** Card for any item.'), src.indexOf('V.hrefOf = function')) + src.slice(src.indexOf('V.hrefOf = function'), src.indexOf('/** Clicking a card'));
  class Clock extends Date { static now() { return clock; } }
  vm.runInContext(cut, vm.createContext({ V, S: { data: {} }, document: doc, setInterval() {}, Date: Clock, Math, String, encodeURIComponent }));
  page = [parse(V.card(c))];
  assert.match(page[0].kids['.card-meta'].innerHTML, /Quiz/);
  const w0 = parseFloat(page[0].kids['.bar.live i'].style.width);
  clock = now + H / 4; V.cardsMoveOn();
  assert.ok(parseFloat(page[0].kids['.bar.live i'].style.width) > w0, 'further along');
  clock = now + H; V.cardsMoveOn();
  assert.match(page[0].kids['.card-meta'].innerHTML, /News/);
  assert.match(page[0].at['aria-label'], /News/);
  assert.ok(parseFloat(page[0].kids['.bar.live i'].style.width) < 50);
  clock = now + 3 * H; V.cardsMoveOn();
  assert.doesNotMatch(page[0].kids['.card-meta'].innerHTML, /News/);
  assert.ok(!page[0].kids['.bar.live']);
  assert.strictEqual(ticked, 3);
});

test('a reminder someone set goes along when the guide moves the programme; not to another showing', async () => {
  const { UserData } = require('../lib/userdata');
  const D = fs.mkdtempSync(path.join(require('os').tmpdir(), 'n310-')), ud = new UserData(path.join(D, 'users'));
  const M = 60e3, s0 = Math.ceil(Date.now() / 36e5) * 36e5 + 5 * 36e5;
  let list = [];
  const at = (m2, t) => ({ s: s0 + m2 * M, e: s0 + (m2 + 30) * M, t });
  const epg = { idx: {}, virtual: new Map(), setVirtual() {}, onChange() {}, range: (id, a, b) => list.filter((p) => p.e > a && p.s < b) };
  const items = [{ k: 'a', t: 'live', n: 'One', epg: 'g' }], cat = { version: '1', items, get: (k) => items.find((x) => x.k === k), filterFor: () => ({ test: () => true }) };
  const p8 = require('../lib/routes-p8')({ route() {}, requireProfile() {}, requireAdmin() {}, readJSON: async (b) => b, HttpError: Error, D, catalog: () => cat, epg, lists: { all: () => [] }, userdata: ud, accounts: { profiles: [{ id: 'p' }] }, hub: { toProfile() {}, toAll() {} }, overrides: {}, chanShift: () => 0 });
  const rems = () => ud.of('p').data.reminders.map((r) => [r.t, Math.round((r.s - s0) / M), r.sw || 0]);
  ud.reminder('p', { add: { k: 'a', ...at(0, 'The Film'), sw: true } });
  list = [at(0, 'The Film'), at(60, 'The Film')]; await p8.rebuildIndex(true);
  assert.deepStrictEqual(rems(), [['The Film', 0, 1]], 'still at its time');
  list = [at(-30, 'News'), at(20, 'The film')]; await p8.rebuildIndex(true);
  assert.deepStrictEqual(rems(), [['The Film', 20, 1]], 'twenty minutes later');
  list = [at(20, 'News'), at(300, 'The Film')]; await p8.rebuildIndex(true);
  assert.deepStrictEqual(rems(), [['The Film', 20, 1]], 'hours later is another showing');
  list = []; await p8.rebuildIndex(true);
  assert.deepStrictEqual(rems(), [['The Film', 20, 1]], 'a guide without the channel for now');
  process.on('exit', () => fs.rmSync(D, { recursive: true, force: true })); // (its files are still being saved)
});

test('"On later": one match once, however its channels write it, and two games of the same teams twice', async () => {
  const base = Math.ceil(Date.now() / 36e5) * 36e5 + 36e5, M = 60e3, routes = {};
  const P = { a: [[0, 'Arsenal v Chelsea']], b: [[-5, 'Live: Arsenal v Chelsea']], c: [[0, 'Premier League: Chelsea v Arsenal']], d: [[20, 'Arsenal vs. Chelsea'], [240, 'Arsenal v Chelsea']], e: [[0, 'Snooker: World Open']], f: [[0, 'Snooker: World Open']] };
  const items = Object.keys(P).map((k) => ({ k, t: 'live', n: 'Ch ' + k, g: 'Sport', epg: k }));
  const cat = { version: '1', items, filterFor: () => ({ sig: '', test: () => true }) };
  require('../lib/routes-p3')({ route: (m2, p, f) => { routes[m2 + ' ' + p] = f; }, requireProfile: () => ({ id: 'p' }), requireAdmin() {}, readJSON() {}, HttpError: Error, serveFile() {}, catalog: () => cat, lists: {}, hub: { toAll() {} }, settings: () => ({}), progOut: (x) => x, scheduleRebuild() {}, nowCache: new Map(),
    chanShift: () => 0, overrides: { hasLocks: false }, epg: { range: (id) => P[id].map(([m2, t]) => ({ s: base + m2 * M, e: base + (m2 + 100) * M, t, c: ['Sports'] })) } });
  const r = await routes['GET /api/onlater']({}, {}, {}, new URLSearchParams(), {});
  assert.deepStrictEqual(r.items.map((x) => [x.t, (x.s - base) / M, x.also || 0]), [['Arsenal v Chelsea', 0, 3], ['Snooker: World Open', 0, 1], ['Arsenal v Chelsea', 240, 0]]);
});

test('several guides: one that has run out gives way, and "No information" to another guide’s programmes', () => {
  const { Epg } = require('../lib/epg');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'n310-'));
  const H = 36e5, now = Math.floor(Date.now() / H) * H, e = new Epg(dir);
  const g = (id, name, progs) => ({ channels: { [id]: { names: [name] } }, programmes: { [id]: progs } });
  e.setSource('dead', g('news.old', 'News 24', [{ s: now - 50 * H, e: now - 49 * H, t: 'Last week' }]));
  e.setSource('good', g('News24.us', 'News 24', [{ s: now, e: now + H, t: 'On now' }]));
  e.setOrder(['dead', 'good']);
  assert.strictEqual(e.resolve({ name: 'News 24' }), 'News24.us');
  assert.strictEqual(e.resolve({ name: 'News 24', tvgId: 'news.old' }), 'News24.us', 'though the list’s own id is the old guide’s');
  e.removeSource('good');
  assert.strictEqual(e.resolve({ name: 'News 24' }), 'news.old', 'nothing better: as before');
  e.setSource('thin', g('x', 'X', [{ s: now, e: now + 24 * H, t: 'No information available' }, { s: now + 24 * H, e: now + 25 * H, t: 'Its own' }]));
  e.setSource('full', g('x', 'X', [{ s: now + H, e: now + 2 * H, t: 'Quiz' }, { s: now + 24 * H, e: now + 25 * H, t: 'Other' }]));
  assert.deepStrictEqual(e.idx.programmes.get('x').map((p) => p.t), ['Quiz', 'Its own']);
  assert.strictEqual(new Epg(dir).resolve({ name: 'X' }), 'x', 'read again after a restart');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the API’s search looks through the whole catalogue, the best first, accents and punctuation aside', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'routes-p5.js'), 'utf8');
  const body = /pathname === '\/api\/v1\/search'\) \{([\s\S]*?)\n    \}\n/.exec(src)[1];
  const how = /  const fold = [\s\S]*?(?=  \/\*\* The one meant by a name)/.exec(src)[0]; // (shared with "play …": 3.4.0)
  const items = Array.from({ length: 600 }, (_, i) => ({ k: 'x' + i, t: 'movie', n: 'My Friendship ' + i })).concat([{ k: 'f', t: 'show', n: 'Friends', pop: 9 }, { k: 'g', t: 'movie', n: 'The Godfather' }, { k: 'gg', t: 'movie', n: 'Godfather of Harlem', pop: 50 }, { k: 'a', t: 'movie', n: 'Amélie' }, { k: 's', t: 'movie', n: 'Spider-Man' }]);
  const ask = (q) => new Function('need', 'q', 'prof', 'cat', 'send', 'turns', `${how} return (async () => {${body}})();`)(() => {}, new URLSearchParams({ q }), null, { items }, (x) => x.map((y) => y.k), require('../lib/turns'));
  assert.strictEqual((await ask('friends'))[0], 'f');
  assert.strictEqual((await ask('friends')).length, 25);
  assert.deepStrictEqual(await ask('the godfather'), ['g', 'gg']);
  assert.deepStrictEqual(await ask('godfather'), ['g', 'gg']);
  assert.deepStrictEqual([await ask('amelie'), await ask('spider man')], [['a'], ['s']]);
});

test('the quick launcher offers the closest titles too when nothing has that name', () => {
  const src = js('palette.js');
  const near = [{ k: 'a', t: 'movie', n: 'Top Gun' }];
  const V = { norm: (s) => s.toLowerCase(), search: { find: (q) => (q === 'top gun' ? near : []), near: () => near }, t: (s) => s };
  const cut = src.slice(src.indexOf('  function mediaEntries('), src.indexOf('  /** An entry from its id'));
  const f = vm.runInContext(cut + ';mediaEntries', vm.createContext({ V, S: { live: [], radio: [] } }));
  assert.strictEqual(f('top gun 2', 'top gun 2')[0].label, 'Top Gun');
  assert.ok(f('top gun 2', 'top gun 2')[0].s < f('top gun', 'top gun')[0].s);
  assert.strictEqual(f('zz', 'zz').length, 0);
});
