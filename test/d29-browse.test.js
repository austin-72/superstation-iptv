'use strict';
// 3.2.0: Movies, Series and My List — what comes first, filters that count at once, the letters, and taking titles off.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const NORM = /V\.norm = function[\s\S]*?\n\};/.exec(read('web/js/core.js'))[0], TOPN = /V\.topN = function[\s\S]*?\n\};/.exec(read('web/js/core.js'))[0];
const YEAR = new Date().getFullYear(), DAY = 86400, NOW = Math.floor(Date.now() / 1000);

/** An element that takes whatever is asked of it, and keeps its listeners. */
function el(over = {}) {
  const L = {};
  return Object.assign({ style: {}, dataset: {}, children: [], hidden: false, innerHTML: '', textContent: '', className: '', scrollLeft: 0, offsetLeft: 0, offsetWidth: 0, clientWidth: 0, tagName: 'DIV',
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, setAttribute(k, v) { this['@' + k] = v; }, getAttribute(k) { return this['@' + k]; }, appendChild(c) { this.children.push(c); return c; }, insertBefore(c) { this.children.push(c); return c; }, focus() {}, contains: () => true, insertAdjacentHTML() {},
    addEventListener(t, f) { L[t] = f; }, fire(t, e) { return L[t] && L[t](e); }, getBoundingClientRect: () => ({ top: 0, left: 0 }) }, over);
}
/** What's pressed: closest() finds it by its attributes. */
const press = (attrs) => { const b = el(); for (const k in attrs) b['@' + k] = attrs[k]; b.closest = (q) => (q.split(',').some((s) => { const m = /\[([\w-]+)(?:="?([^"\]]*)"?)?\]/.exec(s); return m && m[1] in attrs && (m[2] === undefined || attrs[m[1]] === m[2]); }) ? b : null); return { target: b, preventDefault() {}, stopPropagation() {} }; };

let nk = 0;
const T = (n, y, fm, o = {}) => ({ k: 'k' + ++nk, t: 'movie', n, y, fm, r: 7, i: 'x.jpg', gn: [], sc: [], ad: 1, ...o });
const GID = { Comedy: 'g:comedy', Drama: 'g:drama', Horror: 'g:horror', Family: 'g:kids', War: 'g:war' };
const withG = (o) => ({ ...o, sc: (o.gn || []).map((g) => GID[g]).concat(o.sc || []) });
function app(movies, data = {}) {
  const found = {}, view = el(), grids = [], rows = [], calls = [], world = { back: [] }, ls = {};
  const S = { movies, shows: [], genres: new Map(), settings: { smart: { on: true } }, catalogStamp: 1, profile: { id: 'p' }, recs: { top: [], rows: [] }, byKey: new Map(movies.map((m) => [m.k, m])),
    data: { hidden: [], list: [], progress: {}, history: [], ratings: {}, newEps: {}, prefs: {}, home: { pinned: [] }, ...data } };
  const groups = (type) => Object.keys(GID).map((g) => ({ name: GID[g], label: g, kind: 'genre', items: (type === 'movie' ? S.movies : S.shows).filter((x) => x.sc.includes(GID[g])) })).filter((x) => x.items.length);
  const V = {
    panelBack() {},
    t: (s, v) => (v ? s.replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m)) : s), esc: String, icon: (n) => '<' + n + '>', plural: (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's'), route() {}, on() {}, locale: 'en', TYPE_NAMES: { movie: 'Movie' },
    ls: { get: (k, d) => (k in ls ? ls[k] : d), set: (k, v) => { ls[k] = v; } }, inList: (f, k) => (S.data[f] || []).includes(k), entry: (k) => S.byKey.get(k) || null, showOf: (e) => S.byKey.get(e.sk) || null, continueWatching: () => [], epLabel: (e) => e.n,
    smart: { on: () => true, isId: (x) => /^g:/.test(x), label: (x) => Object.keys(GID).find((g) => GID[g] === x) || x, kindName: () => 'Genres', genreIdOf: (n) => GID[n] || '', def: () => ({}), season: () => [], loadTrend() {}, trendAt: () => 0 },
    groupList: groups, groupItems: (type, g) => (groups(type).find((x) => x.name === g) || { items: [] }).items, inGroup: (x, g) => x.sc.includes(g), search: { once: (l) => l },
    fmtLeft: (s) => Math.round(s / 60) + ' min left', fmtLen: (s) => Math.round(s / 60) + ' min', fmtAgo: () => 'today', fmtClock: () => '20:15', hrefOf: (it) => '#/title/' + it.k, art: () => '', card: (it) => it.k + ';', empty: (t) => t, areaOff: () => false, throttle: (f) => f, debounce: (f) => f,
    row: (o) => { rows.push(o); return el(); }, grid: (h, items, o) => { const g = el({ _items: items, _o: o, _at: (i) => (items[i] ? el({ scrollIntoView() { world.at = i; } }) : null), _around() {} }); grids.push(g); return g; },
    router: { stack: ['#/home', '#/x'], scroll: {}, parse: () => ({ name: 'movies', q: new URLSearchParams((ctx.location.hash.split('?')[1] || '')) }), go() {}, refresh() {} }, dialog: (o) => { world.dialog = o; }, toast: (m, o) => { world.toast = [m, o]; }, menu: (a, l) => { world.menu = l; }, confirm: async () => true, setPref: (k, v) => { calls.push(['pref', k, v]); }, fail(e) { throw e; },
    toggle: async (f, k, on) => { calls.push(['toggle', f, k, on]); S.data[f] = S.data[f].filter((x) => x !== k).concat(on ? [k] : []); return on; }, rate: async (k, v) => { calls.push(['rate', k, v]); S.data.ratings[k] = v; }, ratingOf: (k) => S.data.ratings[k] || 0, del: async (u) => { calls.push(['del', u]); }, api: async () => ({ days: [] }), sharedLists: () => [],
    $: (s) => found[s] || (found[s] = el()), $$: () => [],
  };
  const ctx = vm.createContext({ V, S, console, Intl, URLSearchParams, Float64Array, Map, Set, Date, Math, location: { hash: '#/movies' }, window: { scrollY: 0, innerWidth: 390, scrollTo() {}, addEventListener() {} }, history: { replaceState: (a, b, h) => { ctx.location.hash = h; } }, document: { contains: () => true, createElement: () => el(), body: { dataset: { page: 'mine' } }, activeElement: null, elementFromPoint: () => null }, setTimeout: (f) => { world.back.push(f); return 0; }, Promise });
  vm.runInContext(NORM + '\n' + TOPN + '\n' + read('web/js/browse.js') + '\n' + read('web/js/mine.js'), ctx);
  const open = (q, keep) => { ctx.location.hash = '#/movies' + (q ? '?' + q : ''); grids.length = rows.length = 0; ctx.vodPage(view, V.router.parse(), 'movie', 'Movies', null, keep); return grids[0] ? names(grids[0]._items) : null; };
  return { V, S, ctx, view, found, grids, rows, calls, world, ls, open };
}
const names = (l) => Array.from(l, (x) => x.n);

test('Suggested: what people know first, in a genre what is mainly that; without a picture or filmed in a cinema last', () => {
  const a = app([
    withG(T('Nobody Knows This', YEAR, 5, { gn: ['Comedy'] })), withG(T('The Famous One', 1999, 44, { gn: ['Comedy'] })), withG(T('A War With a Joke In It', 1999, 45, { gn: ['War', 'Drama', 'Comedy'] })),
    withG(T('This Week', YEAR, 38, { pp: 60, gn: ['Comedy'] })), withG(T('This Week 2 CAM', YEAR, 38, { pp: 60, gn: ['Comedy'] })), withG(T('No Picture', 2012, 36, { gn: ['Comedy'], i: '' })),
  ]);
  assert.deepStrictEqual(a.open('g=g:comedy'), ['This Week', 'The Famous One', 'A War With a Joke In It', 'This Week 2 CAM', 'No Picture', 'Nobody Knows This']);
  assert.strictEqual(a.open('all=1')[0], 'This Week', 'and All movies, which was by what the lists added last');
});

test('best rated: a 10 from three people isn’t first; the newest: the best known of a day first', () => {
  const a = app([T('Three Friends Loved It', 2020, 5, { r: 10 }), T('Good', 2010, 40, { r: 8.4 }), T('Fine', 2011, 41, { r: 7.1 })]);
  assert.deepStrictEqual(a.open('all=1&sort=rating'), ['Good', 'Fine', 'Three Friends Loved It']);
  assert.strictEqual(a.grids[0]._o.cardOpts(a.S.movies[1]).sub, '★ 8.4 · 2010', 'and a card says so');
  const day = Math.floor(NOW / DAY) * DAY;
  const b = app([T('Unknown', 2020, 3, { ad: day + 500 }), T('Known', 2020, 40, { ad: day + 20 }), T('Yesterday', 2020, 46, { ad: day - 30 })]);
  assert.deepStrictEqual(b.open('all=1&sort=new'), ['Known', 'Unknown', 'Yesterday']);
});

test('filters: several genres at once, years, a rating with enough people behind it, a length, and not watched yet', () => {
  const list = [
    withG(T('Funny Family', YEAR - 2, 30, { gn: ['Comedy', 'Family'], d: 5400 })), withG(T('Funny', YEAR - 3, 30, { gn: ['Comedy'], d: 7000 })), withG(T('Seen', YEAR - 1, 30, { gn: ['Comedy', 'Family'], d: 5400 })),
    withG(T('Old Family', 1994, 40, { gn: ['Comedy', 'Family'], d: 5400 })), withG(T('A Ten From Four', YEAR, 6, { r: 10, gn: ['Comedy', 'Family'], d: 5400 })), withG(T('Bad', YEAR, 30, { r: 4, gn: ['Comedy', 'Family'], d: 5400 })),
  ];
  const a = app(list, { progress: { [list[2].k]: { p: 50, d: 100 } } });
  assert.deepStrictEqual(a.open('g=g:comedy&genre=g:kids&dec=l5&rmin=7&nw=1&len=100'), ['Funny Family']);
  assert.match(a.view.innerHTML, /1 of 6 movies/);
  // (What's on is there to see, each with its own way off.)
  for (const x of ['data-unf="genre" data-v="g:kids"', 'data-unf="nw"', 'data-unf="dec" data-v="l5"', 'data-unf="rmin"', 'data-unf="len"']) assert.ok(a.view.innerHTML.includes(x), x);
  assert.deepStrictEqual(a.open('all=1&genre=g:comedy&dec=1990,' + 'l5&rmin=7').sort(), ['Funny', 'Funny Family', 'Old Family', 'Seen'], 'years add up');
  assert.match(a.view.innerHTML, /4 of 6 movies/);
  assert.strictEqual(a.open('genre=Comedy').length, 6, 'a genre’s own name, from an older link');
  assert.match(a.view.innerHTML, /<h1>Comedy<\/h1><span class="lib-count dim">6 movies</, 'its category, not everything with a filter on');
});

test('nothing left: it says which filter to take off, and what there is then', () => {
  const a = app([withG(T('Old', 1980, 30, { gn: ['War'] })), withG(T('New', YEAR, 30, { r: 5, gn: ['War'] }))]);
  a.open('g=g:war&dec=new&rmin=7');
  assert.match(a.grids[0]._o.empty, /data-without="dec">Without “Last 2 years”: 1</);
  assert.match(a.grids[0]._o.empty, /data-without="rmin">Without “★ 7\+”: 1</);
  a.found['.lib-main'].onclick(press({ 'data-without': 'rmin' }));
  assert.strictEqual(a.ctx.location.hash, '#/movies?g=g%3Awar&dec=new');
});

test('a choice in the panel counts at once, the panel stays open, and Back isn’t filled with every one tried', () => {
  const a = app([withG(T('One', 2001, 30, { gn: ['Comedy'] })), withG(T('Two', 2002, 30, { gn: ['Drama', 'Comedy'] }))]);
  a.open('', { open: true });
  assert.strictEqual(a.grids.length, 0, 'the page of rows');
  const main = a.found['.lib-main'];
  main.onclick(press({ 'data-f': 'genre', 'data-v': 'g:drama' }));
  assert.strictEqual(a.ctx.location.hash, '#/movies?genre=g%3Adrama&all=1');
  assert.deepStrictEqual(names(a.grids[0]._items), ['Two']);
  assert.deepStrictEqual(Array.from(a.V.router.stack), ['#/home', '#/movies?genre=g%3Adrama&all=1']);
  a.found['.lib-main'].onclick(press({ 'data-f': 'genre', 'data-v': 'g:drama' }));
  assert.strictEqual(a.ctx.location.hash, '#/movies?all=1', 'pressed again: off, and still every film');
  a.found['.lib-main'].onclick(press({ 'data-f': 'sort', 'data-v': 'az' }));
  assert.strictEqual(a.ls['sort.movie'], 'az');
  a.open('g=g:comedy', { open: true });
  assert.match(a.view.innerHTML, /class="sr-filters lib-f"/);
  assert.match(a.view.innerHTML, /aria-pressed="true" data-f="sort" data-v="az"/, 'the order chosen is kept');
  assert.match(a.view.innerHTML, /data-v="g:drama">Drama <span class="dim">1</, 'with how many');
});

test('the front page: the genres somebody watches, nothing seen already, and no title twice', () => {
  const list = [];
  for (let i = 0; i < 40; i++) list.push(withG(T('Drama ' + i, 2010, 30 + i / 10, { gn: ['Drama'], ad: NOW - i * DAY })));
  for (let i = 0; i < 20; i++) list.push(withG(T('War ' + i, 2010, 30 + i / 10, { gn: ['War', 'Drama'], ad: 5 })));
  const war = list.filter((x) => /^War/.test(x.n));
  const a = app(list, { history: [{ k: war[0].k }, { k: war[1].k }], progress: { [war[19].k]: { w: 1, p: 1, d: 1 } } });
  a.ctx.window.innerWidth = 1400;
  a.open('');
  assert.ok(a.rows.length <= 3, 'a few at once');
  while (a.world.back.length) a.world.back.shift()();
  const title = Array.from(a.rows, (r) => r.title);
  assert.ok(title.indexOf('War') >= 0 && title.indexOf('War') < title.indexOf('Drama'), title.join());
  assert.ok(!names(a.rows.find((r) => r.title === 'War').items).includes('War 19'), 'one seen to the end');
  const shown = [].concat(...a.rows.map((r) => names(r.items).slice(0, 9)));
  assert.strictEqual(new Set(shown).size, shown.length);
});

test('letters: far under a letter with a great many, its second letters; under T, "The" by the word after it', () => {
  const list = [];
  for (const w of ['Ra', 'Re', 'Ro']) for (let i = 0; i < 80; i++) list.push(T(w + 'x ' + i, 2000, 1));
  for (const w of ['Ta', 'The A', 'The M', 'The Z', 'Tr']) for (let i = 0; i < 80; i++) list.push(T(w + 'x ' + i, 2000, 1));
  list.push(T('Zed', 2000, 1));
  const a = app(list), items = a.V.sortItems(list, 'az'), nav = el(), grid = a.V.grid(null, items, {});
  a.ctx.letters(nav, grid, items, false);
  const has = () => [...nav.innerHTML.matchAll(/data-az="([^"]+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(has(), ['R', 'T', 'Z']);
  nav.onclick(press({ 'data-az': 'Z' }));
  assert.strictEqual(items[a.world.at].n, 'Zed'); assert.deepStrictEqual(has(), ['R', 'T', 'Z']);
  nav.onclick(press({ 'data-az': 'R' }));
  assert.deepStrictEqual(has(), ['ra', 're', 'ro']);
  nav.onclick(press({ 'data-az': 'ro' }));
  assert.match(items[a.world.at].n, /^Rox/); assert.deepStrictEqual(has(), ['R', 'T', 'Z'], 'back to all of them');
  nav.onclick(press({ 'data-az': 'T' })); assert.deepStrictEqual(has(), ['ta', 'the ', 'tr']);
  nav.onclick(press({ 'data-az': 'the ' })); assert.deepStrictEqual(has(), ['the a', 'the m', 'the z']);
  nav.onclick(press({ 'data-az': 'the m' })); assert.match(items[a.world.at].n, /^The Mx/);
  // From Z to A too, and a name with a sign or a number first, or in another alphabet.
  const mixed = ['Émile', '"Odd" One', '12 Hats', 'Ωmega', 'Bravo', 'Ellis', 'Zed', 'alpha'].map((n) => T(n, 2000, 1));
  for (const [sort, want] of [['az', { '#': '"Odd" One', A: 'alpha', B: 'Bravo', E: 'Ellis', Z: 'Zed' }], ['za', { A: 'alpha', B: 'Bravo', E: 'Émile', Z: 'Zed' }]]) {
    const l = a.V.sortItems(mixed, sort), n2 = el(), g2 = a.V.grid(null, l, {});
    a.ctx.letters(n2, g2, l, sort === 'za');
    for (const c in want) { n2.onclick(press({ 'data-az': c })); assert.strictEqual(l[a.world.at].n, want[c], sort + ' ' + c); }
  }
});

test('My List: Edit takes a title off with a press, its thumbs up too, and Undo puts both back', async () => {
  const list = [T('Kept', 2001, 1), T('Liked', 2002, 1), T('Seen', 2003, 1)], a = app(list, { list: [list[0].k, list[1].k, list[2].k], progress: {} });
  a.S.data.ratings[list[1].k] = 1; a.S.data.progress[list[2].k] = { w: 1 };
  const body = el(), go = (e) => body.fire('click', e);
  a.ctx.savedPage(body, { q: new URLSearchParams('') });
  assert.match(body.innerHTML, /data-v="">All <span class="dim">3<.*data-v="nw">Not watched yet <span class="dim">2<.*data-v="done">Watched <span class="dim">1</);
  const card = press({ 'data-k': list[1].k }); card.target.closest = (q) => (/\.card/.test(q) ? card.target : null);
  go(card); assert.deepStrictEqual(a.calls, [], 'not before Edit is on');
  go(press({ 'data-edit': '' })); go(card);
  await new Promise((r) => setImmediate(r));
  assert.deepStrictEqual(a.calls, [['toggle', 'list', list[1].k, false], ['rate', list[1].k, 0]]);
  a.world.toast[1].action.fn();
  assert.deepStrictEqual(a.calls.slice(2), [['toggle', 'list', list[1].k, true], ['rate', list[1].k, 1]]);
  go(press({ 'data-edit': '' })); go(press({ 'data-f': 'k', 'data-v': 'done' }));
  assert.deepStrictEqual(names(a.grids[a.grids.length - 1]._items), ['Seen']); assert.strictEqual(a.ctx.location.hash, '#/mine/list?k=done');
  // (Several watched: all of them at once.)
  a.S.data.progress[list[0].k] = { w: 1 }; go(press({ 'data-edit': '' }));
  assert.match(body.innerHTML, /data-rm-all>Remove all 2</);
  a.calls.length = 0; a.found['[data-rm-all]'].onclick(); await new Promise((r) => setTimeout(r, 5));
  assert.deepStrictEqual(a.calls.map((c) => c[2] + c[3]).sort(), [list[0].k + 'false', list[2].k + 'false'].sort());
  assert.strictEqual(a.world.toast[0], '2 removed');
});

test('History: a day at a time, a series’ episodes of that day on one line, all of them removed together', async () => {
  const show = { k: 's1', t: 'show', n: 'The Show' }, eps = [1, 2, 3].map((e) => ({ k: 'e' + e, t: 'episode', sk: 's1', n: 'S1:E' + e })), film = T('A Film', 2001, 1), at = new Date(); at.setHours(12, 0, 0, 0);
  const t = Math.min(at.getTime(), Date.now()), a = app([film], { history: [{ k: 'e3', sk: 's1', at: t }, { k: 'e2', sk: 's1', at: t - 1000 }, { k: film.k, at: t - 86400e3 }, { k: 'e1', sk: 's1', at: t - 86400e3 - 1000 }] });
  [show, ...eps].forEach((x) => a.S.byKey.set(x.k, x));
  const body = el();
  a.ctx.historyPage(body, { q: new URLSearchParams('') });
  assert.deepStrictEqual([...body.innerHTML.matchAll(/hist-day">([^<]+)</g)].map((m) => m[1]), ['Today', 'Yesterday']);
  assert.strictEqual((body.innerHTML.match(/<li /g) || []).length, 3); assert.match(body.innerHTML, /2 episodes/);
  const li = el({ className: '' }); li['@data-g'] = /data-g="([^"]+\|s1)"/.exec(body.innerHTML)[1]; li['@data-h1'] = 'e3';
  const del = press({ 'data-h': 'del' }), was = del.target.closest; del.target.closest = (q) => (q === '[data-g]' ? li : was(q));
  body.fire('click', del); await new Promise((r) => setImmediate(r));
  assert.deepStrictEqual(a.calls.map((c) => c[1]), ['/api/history?k=e3', '/api/history?k=e2']);
  assert.deepStrictEqual(Array.from(a.S.data.history, (h) => h.k), [film.k, 'e1']);
});

test('a title from two lists under two names is there once, in the app’s language; from A to Z, both', () => {
  const same = { pp: 13, ri: 87, rtm: 93, gn: ['Drama'], d: 5400 };
  const a = app([['Docteur Moore', { lg: ['fr'] }], ['Moore', { lg: ['en'], d: 5460 }], ['Rated Otherwise', { rtm: 60 }], ['Much Longer', { d: 9000 }]].map(([n, o]) => withG(T(n, 2004, 44, { ...same, ...o }))));
  assert.deepStrictEqual(a.open('g=g:drama'), ['Moore', 'Rated Otherwise', 'Much Longer']);
  assert.deepStrictEqual(a.open('g=g:drama&sort=az').length, 4);
});

test('the rows of Movies are worked out ahead, a row at a time, and the page then goes through no titles for them', () => {
  const a = app([...Array(3200)].map((_, i) => withG(T('Film ' + i, 2000 + (i % 20), i % 40, { gn: [Object.keys(GID)[i % 5]], ad: NOW - i * 3600 }))));
  a.ctx.window.innerWidth = 1400;
  const on = {}, idle = [], timers = []; let evs = 0;
  a.V.on = (n, f) => { on[n] = f; }; a.V.idle = (f) => idle.push(f); a.ctx.setTimeout = (f) => timers.push(f); a.ctx.clearTimeout = () => {};
  vm.runInContext(read('web/js/browse.js'), a.ctx);
  const score = a.V.suggestScore; a.V.suggestScore = (x, of) => { evs++; return score(x, of); };
  on.catalog(); timers.pop()(); assert.strictEqual(evs, 0, 'nothing before a quiet moment');
  let n = 0; while (idle.length) { idle.shift()(); n++; }
  assert.ok(evs > 100 && n > 6, 'each row in a moment of its own');
  evs = 0; a.open(''); while (timers.length) timers.shift()();
  assert.strictEqual(evs, 0, 'opened: they are there'); assert.ok(a.rows.length >= 3);
  // Somebody using the remote: it waits, and nothing is done again.
  a.S.catalogStamp++; a.V.pressedAt = Date.now(); on.catalog(); const t = timers.pop(); t(); assert.strictEqual(idle.length, 0); assert.strictEqual(timers.length, 1);
});
