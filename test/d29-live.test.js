'use strict';
// 3.2.0: Live TV, the guide and On later — which channels come first, what a programme is when its guide doesn't say,
// the games and films worth knowing about, your city's stations, and the guide with a remote.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const { fame } = require('../lib/chanfame');
const { Kinds, gameOf, gameWeight, tidyGame } = require('../lib/tvkinds');
const H = 36e5, MIN = 60e3;

test('channels people know: the big ones first, every copy of a station the same one, others countries’ less', () => {
  const f = (n, sc = ['c:US'], region) => fame({ n, sc }, region);
  const fm = (...a) => (f(...a) || { fm: 0 }).fm;
  assert.ok(fm('CNN') > fm('TV LAND') && fm('TV LAND') > fm('OVATION') && fm('OVATION') > 0);
  assert.strictEqual(f('Quilting Channel 7'), null);
  for (const n of ['CNN HD', 'US: CNN', 'CNN (BK)', 'CNN ᴴᴰ', 'Cnn Us']) assert.strictEqual((f(n) || {}).fk, f('CNN').fk, n);
  assert.strictEqual(f('ESPN2').fk, f('ESPN 2 FHD').fk);
  assert.notStrictEqual(f('ESPN 2').fk, f('ESPN').fk);
  assert.strictEqual(f('The Weather Channel').fk, f('WEATHER').fk);
  assert.ok(fm('HBO WEST') < fm('HBO') / 2 + 1 && f('HBO WEST').fk !== f('HBO').fk, 'three hours behind: another one, further down');
  assert.ok(fm('CNN', ['c:PH']) < fm('CNN'), 'the same station in another country’s list');
  assert.notStrictEqual(f('TLC', ['c:UK']).fk, f('TLC').fk, 'a station of its own there');
  assert.ok(fm('BBC ONE', ['c:UK'], 'UK') > 45 && fm('BBC ONE', ['c:UK']) < 25);
  // A network's own stations: big cities first, each once.
  assert.ok(fm('NBC 4 NEW YORK NY (WNBC)') > fm('NBC 23 SMALLVILLE KS (KXYZ)') && fm('NBC 23 SMALLVILLE KS (KXYZ)') > 0);
  assert.strictEqual(f('NBC 04 (WNBC) NEW YORK').fk, f('NBC 4 NEW YORK NY (WNBC)').fk);
});

const film = (n, y, mins, vo, o = {}) => ({ k: 'm:' + n + y, t: 'movie', n, y, d: mins * 60, vo, ...o });
const fameOf = (it) => Math.min(50, Math.round(10 * Math.log10(1 + (it.vo || 0))));
const at = (t, mins, o = {}) => ({ s: 0, e: mins * MIN, t, ...o });
const CHAN = (sc, n = 'X') => ({ n, sc });

test('a film is known by its name and how long it is on for; a series of that name isn’t one', async () => {
  const k = new Kinds();
  await k.films([film('The Lost Harbour', 1999, 118, 9000), film('The Lost Harbour', 1951, 80, 200, { cast: 'Ada Quill, Bo Winter' }), film('Charm', 1990, 100, 30), film('Tiny Unknown Film', 2001, 90, 2)], '1', fameOf);
  const drama = CHAN(['g:entertainment']);
  assert.strictEqual(k.of(at('The Lost Harbour', 150), drama).m.y, 1999, 'with its adverts');
  assert.strictEqual(k.of(at('Live: The Lost Harbour (1951)', 90), drama).m.y, 1951);
  assert.strictEqual(k.of(at('The Lost Harbour', 95, { d: 'A sailor (Ada Quill) comes home.' }), drama).m.y, 1951, 'somebody in it is named');
  assert.strictEqual(k.of(at('The Lost Harbour', 30), drama).m, null);
  assert.strictEqual(k.of(at('The Lost Harbour', 60 * 9), drama).m, null);
  assert.strictEqual(k.of(at('Charm', 120), drama).m, null, 'one common word, little known');
  assert.deepStrictEqual([k.of(at('Something Nobody Has', 110), CHAN(['g:movies'])).kn, k.of(at('Something Nobody Has', 110), drama).kn], ['film', '']);
  assert.strictEqual(k.of(at('The Lost Harbour', 150), CHAN(['g:sports'])).m, null);
  assert.strictEqual(k.of(at('Paid Programming', 90), CHAN(['g:movies'])).kn, '');
  assert.deepStrictEqual(['g:news', 'g:kids', 'g:documentary', 'g:music', 'g:sports'].map((g) => k.of(at('A thing', 30), CHAN([g])).kn), ['news', 'kids', 'doc', 'music', 'sport']);
  assert.strictEqual(k.of(at('Live: NFL Football', 200), CHAN(['g:entertainment'])).kn, 'sport');
  assert.strictEqual(k.of(at('Whatever', 30, { c: ['Comedy'] }), CHAN(['g:news'])).kn, '', 'its guide says what it is');
});

test('a game itself, not a programme about it; and how much it matters where one lives', () => {
  for (const t of ['Live: College Football', 'Harbour City @ Millbrook', 'NFL: Reds vs Blues']) assert.ok(gameOf(t), t);
  for (const t of ['SportsCenter', 'College Football', 'Live: Football Tonight', 'Good Morning Football', 'Reds v Blues Highlights', 'Live: NFL Live', 'Goals of the Season']) assert.strictEqual(gameOf(t), 0, t);
  assert.strictEqual(tidyGame('Harbour City x Millbrook - NFL : Harbour City x Millbrook'), 'Harbour City vs Millbrook');
  assert.strictEqual(tidyGame('NHL Monday: Reds @ Blues'), 'Reds @ Blues');
  assert.ok(gameWeight('NFL Football', 'US') > gameWeight('Premier League Soccer', 'US'));
  assert.ok(gameWeight('Premier League Soccer', 'UK') > gameWeight('NFL Football', 'UK'));
  assert.ok(gameWeight('Women’s U19 Football', 'US') < 20);
});

/** /api/onlater over channels { name: { sc, progs: [[hours from now, minutes, title]] } }. */
async function later(chans, { q = '', prof = { id: 'p' }, titles = [], ok = () => true } = {}) {
  const now = Date.now(), routes = {}, items = Object.keys(chans).map((n) => ({ k: n, t: 'live', n, g: 'TV', epg: n, sc: chans[n].sc, rn: chans[n].rn }));
  require('../lib/routes-p3')({ route: (m, p, f) => { routes[m + ' ' + p] = f; }, requireProfile: () => prof, requireAdmin() {}, readJSON() {}, HttpError: Error, serveFile() {}, catalog: () => ({ version: '1', items: items.concat(titles), filterFor: () => ({ sig: '', test: ok }) }), lists: {}, hub: { toAll() {} }, settings: () => ({}),
    progOut: (x) => x, scheduleRebuild() {}, nowCache: new Map(), chanShift: () => 0, overrides: { hasLocks: false }, epg: { range: (id, a, b) => chans[id].progs.map(([h, m, t]) => ({ s: now + h * H, e: now + h * H + m * MIN, t })).filter((x) => x.e > a && x.s < b) } });
  const r = await routes['GET /api/onlater']({}, {}, {}, new URLSearchParams(q), {});
  return r.items;
}
const US = (g) => ['c:US', 'g:' + g];

test('On later: a film on the channel people know best, games before old ones shown again, what matters most when there’s too much', async () => {
  const titles = [film('The Lost Harbour', 1999, 118, 9000)];
  const r = await later({
    'Tiny Movies': { sc: US('movies'), progs: [[2, 130, 'The Lost Harbour'], [5, 100, 'Never Heard Of It']] },
    TNT: { sc: US('entertainment'), progs: [[2, 130, 'The Lost Harbour'], [6, 60, 'A Series']] },
    ESPN: { sc: US('sports'), progs: [[1, 60, 'SportsCenter'], [3, 180, 'Live: College Football'], [8, 180, 'College Football'], [10, 60, 'Live: Football Tonight'], [12, 60, 'Live: The Morning Desk']] },
    'Far Sports 7': { sc: ['g:sports'], progs: [[1, 120, 'NBA: Reds vs Blues'], [4, 120, 'NBA: Reds vs Blues'], [9, 120, 'NBA: Reds vs Blues']] },
  }, { titles });
  const film1 = r.find((x) => x.t === 'The Lost Harbour');
  assert.deepStrictEqual([film1.k, film1.also, film1.m, film1.kind], ['TNT', 1, titles[0].k, 'film']);
  assert.deepStrictEqual(r.filter((x) => x.k === 'ESPN').map((x) => [x.tt, !!x.lv]), [['College Football', true]]);
  const reds = r.filter((x) => x.k === 'Far Sports 7');
  assert.deepStrictEqual(reds.map((x) => [x.tt, !!x.rr]), [['Reds vs Blues', false], ['Reds vs Blues', true], ['Reds vs Blues', true]]);
  assert.ok(film1.w > 50 && r.find((x) => x.t === 'Never Heard Of It').w < 25);
  assert.ok(reds[1].w < reds[0].w);
  // The best 1,500 of too many, in the order they start.
  const many = { 'Tiny Movies': { sc: US('movies'), progs: Array.from({ length: 1700 }, (_, i) => [0.1 + i / 40, 100, 'Film ' + i]) }, TNT: { sc: US('entertainment'), progs: [[46, 130, 'The Lost Harbour']] } };
  const m = await later(many, { titles });
  assert.strictEqual(m.length, 1500);
  assert.ok(m.some((x) => x.m), 'the last to start, and the best known');
  for (let i = 1; i < m.length; i++) assert.ok(m[i].s >= m[i - 1].s);
  // What's on now, when asked for.
  const on = { TNT: { sc: US('entertainment'), progs: [[-1, 130, 'The Lost Harbour']] } };
  assert.strictEqual((await later(on, { titles })).length, 0);
  assert.strictEqual((await later(on, { titles, q: 'now=1' })).length, 1);
});

test('followed teams: a channel that says what’s live has an old game again where it doesn’t', () => {
  const { SportsIndex } = require('../lib/follow'), now = Date.now(), x = new SportsIndex();
  const progs = [[1, 'Live: Reds v Blues'], [5, 'Greens v Blues'], [8, 'Live: The Desk'], [9, 'Live: The Morning Desk']].map(([h, t]) => ({ s: now + h * H, e: now + (h + 1) * H, t }));
  const g = x.build([{ it: { k: 'a', n: 'Sport One', g: 'Sport' }, list: () => progs }, { it: { k: 'b', n: 'Sport Two', g: 'Sport' }, list: () => [progs[1]] }], now);
  while (!g.next().done);
  assert.deepStrictEqual(x.games.map((y) => [y.t, y.ks.join()]), [['Live: Reds v Blues', 'a'], ['Greens v Blues', 'b']]);
});

test('On later for a child: nothing they couldn’t open here', async () => {
  const grown = { k: 's1', t: 'show', n: 'Rude Cartoon', vo: 9000 };
  const c = { 'Kids TV': { sc: US('kids'), progs: [[1, 30, 'Rude Cartoon'], [2, 30, 'The Friendly Bus']] } };
  const o = { q: 'kinds=kids', titles: [grown], ok: (x) => x !== grown };
  assert.deepStrictEqual((await later(c, { ...o, prof: { id: 'c', kids: true } })).map((x) => x.t), ['The Friendly Bus']);
  assert.strictEqual((await later(c, o)).length, 2);
});

/** chanlists.js, onlater.js and livehome.js with these channels. */
function client(live, { data = {}, prefs = {}, groups = [], now = {}, films = {}, profile = {} } = {}) {
  const NORM = /V\.norm = function[\s\S]*?\n\};/.exec(read('web/js/core.js'))[0];
  const S = { live, radio: [], catalogStamp: 1, profile, settings: { smart: { region: 'US' } }, data: { favs: [], history: [], hidden: [], ...data } };
  const by = {}; live.forEach((c) => { by[c.k] = c; });
  const T = Date.now();
  const list = (c) => (c && now[c.k] ? now[c.k].map(([m0, m1, t, o]) => ({ s: T + m0 * MIN, e: T + m1 * MIN, t, ...o })) : null);
  const V = { t: (s, o) => s.replace(/\{(\w+)\}/g, (m, k) => (o && k in o ? o[k] : m)), esc: String, icon: () => '', route() {}, on: () => () => {}, pref: (k) => prefs[k], setPref: (k, v) => { prefs[k] = v; }, entry: (k) => by[k] || films[k] || null, inList: (f, k) => S.data[f].includes(k), nameCmp: (a, b) => (a < b ? -1 : a > b ? 1 : 0),
    sortItems: (l) => l.slice().sort((a, b) => (a.n < b.n ? -1 : 1)), recentChannels: () => S.data.history.map((h) => by[h.k]).filter(Boolean), smart: { on: () => groups.length > 0, kindName: (k) => k, cfg: () => ({}), isId: () => true }, groupList: () => groups, groupItems: () => [], inGroup: (c, g) => (c.sc || []).includes(g),
    epg: { any: () => true, version: () => 1, listed: list, nowNext: (c) => { const p = (list(c) || []).find((x) => x.s <= Date.now() && x.e > Date.now()); return { now: p || null, next: null }; } } };
  vm.runInContext(NORM + '\n' + ['chanlists.js', 'onlater.js', 'livehome.js'].map((f) => read('web/js/' + f)).join('\n'), vm.createContext({ V, S, Map, Set, Float64Array, Date, Math, String, Array, Object, document: {}, window: {}, setTimeout }));
  const names = (l) => Array.from(l, (c) => c.n);
  return { V, S, prefs, order: (l, o) => names(V.chanOrder(l || S.live, o)), names };
}
let nk = 0;
const CH = (n, o = {}) => ({ k: 'c' + ++nk, t: 'live', n, no: nk, ...o });

test('channels in the suggested order: the known ones, a station once and its copies last, empty event channels after; the admin’s numbers and “By number” kept', () => {
  const live = [CH('Un'), CH('Big News HD', { fm: 45, fk: 'big', E: 1 }), CH('PPV 03', { evc: 1, es: 'none' }), CH('Big News', { fm: 45, fk: 'big', E: 1, a: [1, 2] }), CH('Small', { fm: 20, fk: 'small' }), CH('Mine', { mno: 1, no: 900 }), CH('Here', { sc: ['c:US'] })];
  const now = {}; for (const i of [1, 3]) now[live[i].k] = [[-5, 25, 'News']];
  const c = client(live, { now });
  assert.deepStrictEqual(c.order(), ['Mine', 'Big News', 'Small', 'Here', 'Un', 'PPV 03', 'Big News HD']);
  assert.deepStrictEqual(c.order(c.S.live, { sort: 'num' }), c.names(live), 'as it was');
  c.prefs.chanSort = 'az';
  assert.strictEqual(c.order()[0], 'Big News');
  c.prefs.chanSort = '';
  c.S.data.favs = [live[1].k, live[0].k];
  assert.deepStrictEqual(c.order(null, { mine: true }).slice(0, 4), ['Big News HD', 'Un', 'Mine', 'Small'], 'the guide: favourites first, in their order, and not that station again');
  // A category the admin put in order by hand (Admin → Channels).
  const g = [CH('B', { so: 2, fm: 40, fk: 'b' }), CH('A', { so: 1 }), CH('C', { fm: 50, fk: 'c' })];
  assert.deepStrictEqual(client(g).order(g, { g: 'News' }), ['A', 'B', 'C']);
});

test('groups: what kind of channel first, networks by how well they’re known, the household’s country first', () => {
  const G = (name, kind, items) => ({ name, label: name, kind, items });
  const groups = [G('n:aa', 'net', [CH('x')]), G('n:zz', 'net', [CH('y', { fm: 40 })]), G('g:247', 'genre', [CH('z')]), G('g:news', 'genre', [CH('w')]), G('c:FR', 'country', [CH('a'), CH('b')]), G('c:US', 'country', [CH('c')])];
  const c = client([CH('one')], { groups });
  assert.deepStrictEqual(Array.from(c.V.channelGroups('live', { home: true }).filter((x) => !x.head), (x) => x.v), ['__home', '', '__fav', '__recent', 'g:news', 'g:247', 'n:zz', 'n:aa', 'c:US', 'c:FR']);
  c.prefs.liveStart = '__home';
  assert.strictEqual(c.V.startGroup('live', 'g:news'), '__home');
  c.prefs.liveStart = '__last';
  assert.strictEqual(c.V.startGroup('live', 'g:news'), 'g:news', 'who chose where they were last time still gets it');
});

test('on now: each game and film once, on the channel people know; one nearly over and adverts left out', () => {
  const live = [CH('Known', { fm: 40, fk: 'k', E: 1 }), CH('Little', { E: 1 }), CH('Ads', { fm: 30, fk: 'a', E: 1 }), CH('Far', { E: 1 }), CH('Film Ends', { fm: 35, fk: 'f', E: 1 })];
  const [a, b, d, e, f] = live.map((c) => c.k), films = { m1: { k: 'm1', t: 'movie', n: 'The Lost Harbour', fm: 40 }, m2: { k: 'm2', t: 'movie', n: 'Winter Pier', fm: 40 } };
  const now = { [a]: [[-20, 100, 'The Lost Harbour', { m: 'm1' }]], [b]: [[-20, 100, 'The Lost Harbour', { m: 'm1' }]], [d]: [[-5, 25, 'Paid Programming']], [e]: [[-10, 90, 'Live: Reds @ Blues', { g: 50 }]], [f]: [[-90, 5, 'Winter Pier', { m: 'm2' }]] };
  const v = client(live, { now, films }).V.liveNow();
  assert.deepStrictEqual(Array.from(v.films, (x) => [x.it.n, x.c.n]), [['The Lost Harbour', 'Known']]);
  assert.deepStrictEqual(Array.from(v.games, (x) => x.c.n), ['Far']);
  assert.ok(!v.known.some((x) => x.c.n === 'Ads'));
});

test('your city’s stations: read from their names however they’re written, one of each network', () => {
  const L = { sc: ['g:local', 'c:US'] };
  const live = ['NBC 5 MILLBROOK IL (WMIL)', 'NBC 05 (WMIL) MILLBROOK', 'ABC (WAAA) Millbrook', 'ABC 7 MILLBROOK IL (WAAA)', 'CBS 2 MILLBROOK (WCCC)', 'FOX 9 WESTPORT CT (WFFF)', 'PBS 4 WESTPORT CT (WPPP)', 'NBC 8 RIVERTON WY (KRRR)', 'CBS 3 RIVERTON KS (KSSS)', 'ABC 1 RIVERTON (KTTT)'].map((n) => CH(n, L));
  const c = client(live.concat(CH('NBC NEWS NOW')));
  assert.deepStrictEqual(Array.from(c.V.localAreas(), (a) => [a.n, a.best.length, a.items.length]), [['Millbrook, IL', 3, 5], ['Westport, CT', 2, 2]], 'a Riverton in two states without its own: neither');
  c.prefs.localArea = c.V.localAreas()[0].id;
  assert.strictEqual(c.V.localArea().n, 'Millbrook, IL');
  assert.ok(c.V.isLocal(c.V.localArea().best[0]) && !c.V.isLocal(live[5]));
  assert.ok(c.order()[0].includes('MILLBROOK') || c.order()[0].includes('Millbrook'));
  // The network's own feed has the game: watched on your station, unless that has something else on.
  const feed = CH('NBC EAST', { fk: 'nbc', fm: 49 });
  live.forEach((x) => { x.fk = 'l:' + x.n.slice(0, 3).toLowerCase() + x.k; });
  assert.match(c.V.localFor(feed, { s: Date.now(), t: 'Live: Reds @ Blues' }).n, /^NBC 0?5/);
  assert.strictEqual(c.V.localFor(CH('TNT', { fk: 'tnt' }), { s: Date.now(), t: 'X' }), null);
});

test('what devices are told of a channel: how well known it is, its station, and that the admin numbered it', () => {
  const { Catalog } = require('../lib/catalog');
  const c = Catalog.compact({ k: 'a', t: 'live', n: 'CNN HD', g: 'News', num: 5, _o: { num: 13311 }, sc: ['c:US'] });
  assert.ok(c.fm > 40 && c.fk === 'cnn' && c.mno === 1);
  const d = Catalog.compact({ k: 'b', t: 'live', n: 'Quilting Channel 7', g: 'Hobby', num: 6, _o: { num: 6 } });
  assert.deepStrictEqual([d.fm, d.fk, d.mno], [undefined, undefined, undefined]);
  assert.strictEqual(Catalog.compact({ k: 'e', t: 'live', n: 'ESPN 05', rn: 'ESPN 05 | Reds @ Blues', g: 'Events' }).fm, undefined, 'an event channel isn’t the station');
  assert.strictEqual(require('../lib/smartcats').publicView({}).region, 'US', 'the household’s country, which the order goes by');
});
test('A–Z of every channel is one list until the catalogue changes: Channel up twice goes two channels on', () => {
  const { V, S } = client([{ k: 'b', t: 'live', n: 'Bravo' }, { k: 'a', t: 'live', n: 'Alpha' }], { prefs: { chanSort: 'az' } });
  const one = V.channelsShown('', 'live');
  assert.deepStrictEqual(Array.from(one, (c) => c.n), ['Alpha', 'Bravo']);
  assert.strictEqual(V.channelsShown('', 'live'), one);
  S.catalogStamp++;
  assert.notStrictEqual(V.channelsShown('', 'live'), one);
});
