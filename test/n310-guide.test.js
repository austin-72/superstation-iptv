'use strict';
// 3.0.10: the TV guide's grid, title and people pages, My channels, event channels' listings.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const js = (f) => fs.readFileSync(path.join(__dirname, '..', 'web', 'js', f), 'utf8');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'n310g-'));

test('My channels: shuffled, with more titles than fit: drawn from all of them, series too, and the same draw the next night', async () => {
  const { MyChannels } = require('../lib/mychannels');
  const items = [];
  for (let i = 0; i < 6000; i++) items.push({ k: 'm' + i, t: 'movie', n: 'Film ' + i, gn: ['Drama'], d: 6000 });
  for (let i = 0; i < 3000; i++) items.push({ k: 's' + i, t: 'show', n: 'Show ' + i, gn: ['Drama'] });
  const catalog = { items, get: (k) => items.find((x) => x.k === k), episodes: async (k) => [1, 2, 3].map((e) => ({ k: k + 'e' + e, d: 2500 })), visible: () => true };
  const m = new MyChannels({ dir: tmp(), catalog, lists: { all: () => [] }, getSettings: () => ({}) });
  m.store.save = () => {};
  const c = { id: 'x', name: 'x', seed: 's', order: 'shuffle', source: { type: 'genre', kind: 'any', value: 'Drama' }, entries: [], start: Date.now() };
  m.store.data.channels = [c];
  await m.build('x');
  const films = c.entries.filter((e) => !e[2]).map((e) => +e[0].slice(1));
  assert.ok(films.some((i) => i > 5000), 'films from the end of the catalogue');
  assert.ok(films.filter((i) => i < 3000).length < films.length * 0.6 && films.filter((i) => i < 3000).length > films.length * 0.4, 'no part of it more than another');
  assert.ok(c.entries.some((e) => e[2]), 'series');
  assert.ok(c.entries.length <= 4000);
  // What's on now stays on, whatever the draw says; a few titles gone or come change only their part.
  const before = new Set(c.entries.map((e) => e[0])), on = c.entries[0][0];
  c.start = Date.now() - 60e3;
  items.splice(100, 20);
  await m.build('x', true);
  assert.ok(c.entries.filter((e) => before.has(e[0])).length > c.entries.length * 0.97);
  assert.strictEqual(m.view(c).now, (items.find((x) => x.k === on) || { n: '' }).n);
  c.entries = [['m5999', 6000]]; c.seed = 'other'; c.start = Date.now() - 60e3;
  await m.build('x', true);
  assert.ok(c.entries.some((e) => e[0] === 'm5999'), 'on now: kept');
});

/** A made-up element: enough for pages drawn as text. */
const el = () => ({ innerHTML: '', children: [], style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, addEventListener() {}, appendChild() {}, insertAdjacentHTML(w, h) { this.innerHTML += h; }, setAttribute() {}, getAttribute: () => null });

test('people: what they play is said on every card, not the first sixty; a lone writer in the page’s language', async () => {
  const parts = {}, got = {};
  const V = { t: (s) => (s === 'Writer' ? 'Scénariste' : s === 'Director' ? 'Réalisateur' : s), tm: (s) => s, esc: (s) => String(s), tint: () => '', plural: (n, w) => n + ' ' + w, initials: () => 'X', langName: () => '', ls: { get: (k, d) => d }, areaOff: () => false,
    device: {}, $: (s) => (/tp-crew$/.test(s) || /pp-grid/.test(s) ? parts[s] || (parts[s] = el()) : null), $$: () => [], route(id, f) { got[id] = f; }, entry: (k) => ({ k, t: 'movie', n: k, y: 2000 }), grid(host, items, o) { got.grid = [items, o]; }, api: async (u) => (/more$/.test(u) ? { crew: [{ job: 'Writer', name: 'A B' }, { job: 'Director', name: 'C D' }] } : /wishlist/.test(u) ? { list: [] } : { name: 'A B', id: 5, here: Array.from({ length: 80 }, (_, i) => ({ k: 'k' + i, as: 'Role ' + i })) }) };
  const S = { settings: { tmdb: true }, profile: {} };
  const ctx = vm.createContext({ V, S, console, Set, Date, Promise, setTimeout, clearTimeout, encodeURIComponent, navigator: {}, history: { replaceState() {} }, document: { title: 'x', addEventListener() {}, documentElement: { contains: () => true } } });
  vm.runInContext(js('titlemore.js'), ctx);
  const view = el();
  got.person(view, { args: ['5'], q: new URLSearchParams() });
  await new Promise((r) => setTimeout(r, 20));
  // The grid itself: a card's options may be worked out for each title.
  const src = /V\.grid = function[\s\S]*?\n\};/.exec(js('ui.js'))[0], cards = [];
  const V2 = { card: (it, o) => { cards.push(o); return ''; }, farList() {} };
  vm.runInContext(src + ';this.grid = V.grid;', Object.assign(vm.createContext({ V: V2, document: { createElement: el }, IntersectionObserver: class { observe() {} unobserve() {} } })));
  const g = V2.grid(el(), got.grid[0], got.grid[1]);
  g._upTo(79);
  assert.strictEqual(cards.length, 80);
  assert.strictEqual(cards[0].sub, 'Role 0');
  assert.strictEqual(cards[79].sub, 'Role 79', 'past the first sixty too');
  const page = el(); page.x = 1;
  V.$ = (s) => (s === '.title-page' ? page : /tp-crew$/.test(s) ? parts[s] || (parts[s] = el()) : null);
  V.titleMore(el(), { k: 'k', t: 'movie', n: 'k' }, {});
  await new Promise((r) => setTimeout(r, 20));
  const h = Object.values(parts).map((x) => x.innerHTML).join('');
  assert.match(h, /<dt>Scénariste<\/dt>/);
  assert.match(h, /<dt>Réalisateur<\/dt>/);
});

test('event channels: a refreshed list’s new events have their listings in the very catalogue it makes', async () => {
  const { Catalog } = require('../lib/catalog');
  const { Epg } = require('../lib/epg');
  const D = tmp();
  const ch = (n, id) => ({ name: n, type: 'live', url: 'http://h/live/u/p/' + id + '.ts', group: 'EVENTS' });
  const lists = { all: () => [{ id: 'A', name: 'A', enabled: true, type: 'xtream' }], parsed: new Map() };
  const names = (...a) => lists.parsed.set('A', { items: a.map((n, i) => ch(n, i + 1)), epgUrls: [] });
  names('PPV 1: Lions vs Bears 20:00', 'News');
  const epg = new Epg(D);
  const catalog = new Catalog({ lists, epg, getSettings: () => ({}) });
  let sent = 0;
  epg.onChange = () => { if (catalog.epgChanged()) sent++; };
  const p8 = require('../lib/routes-p8')({ route() {}, requireProfile() {}, requireAdmin() {}, readJSON: async (b) => b, HttpError: Error, D, catalog: () => catalog, epg, lists, userdata: {}, accounts: { profiles: [] }, hub: { toProfile() {}, toAll() {} }, overrides: {}, chanShift: () => 0 });
  const listed = () => { const it = catalog.items.find((x) => /^PPV/.test(x.rn || x.n)); return it.epg && epg.range(it.epg, 0, 9e15).map((x) => x.t); };
  await catalog.buildAsync();
  assert.deepStrictEqual(listed(), ['Lions vs Bears']);
  const v = catalog.version;
  p8.refreshEvents();
  assert.strictEqual(sent, 0, 'one version for the devices, not two');
  assert.strictEqual(catalog.version, v);
  names('PPV 1: Cats vs Dogs 21:00', 'News', 'News 2');
  await catalog.buildAsync();
  assert.ok(listed().includes('Cats vs Dogs'), String(listed()));
  p8.refreshEvents();
  assert.strictEqual(sent, 0);
});

test('your viewing: a week from over six weeks ago says that only its totals are left', () => {
  const { Viewing, dayKey } = require('../lib/viewing');
  const v = new Viewing({ dataDir: tmp(), catalog: () => ({ get: (k) => ({ k, t: 'movie', n: 'A film' }) }), userdata: { of: () => ({ data: {} }) } });
  const old = Date.now() - 70 * 86400e3;
  v.record('p', { k: 'f', s: 7200, t: 'movie' }, old);
  v.record('p', { k: 'f', s: 7200, t: 'movie' }, Date.now());
  const D = v.of('p').data; D._pruned = ''; v._prune(D);
  assert.ok(!D.days[dayKey(old)].i);
  assert.strictEqual(v.summary('p', 'week', 10).bare, true);
  assert.strictEqual(v.summary('p', 'week', 0).bare, undefined);
  assert.strictEqual(v.summary('p', 'week', 20).bare, undefined, 'nothing watched: nothing to explain');
  for (const f of [v.of('p')]) clearTimeout(f._timer);
});

/** The guide's page on a small made-up document: rows and programmes as elements that can be found, focused and taken away. */
function guide({ n = 2000, progs, q = '', V: more = {}, w = 960 } = {}) {
  const T0 = new Date(); T0.setHours(0, 0, 0, 0);
  const H = 3600e3, found = {}, timers = [], went = [];
  const doc = { activeElement: null, documentElement: { contains: () => true }, body: {} };
  const box = () => {
    const b = { kids: [], h: {}, scrollTop: 0, scrollLeft: 0, clientWidth: w, scrollWidth: 8640, clientHeight: 640, style: {}, innerHTML: '', addEventListener: (k, f) => { b.h[k] = f; }, contains: (x) => b.kids.includes(x), querySelectorAll: () => [],
      get lastElementChild() { return b.kids[b.kids.length - 1] || null; }, get firstElementChild() { return b.kids[0] || null; }, removeChild(x) { b.kids.splice(b.kids.indexOf(x), 1); },
      insertAdjacentHTML(where, html) {
        for (const m of html.matchAll(/<(?:button|div) class="(gp|g-ch)([^"]*)"[^>]*>/g)) {
          const at = (k) => { const x = new RegExp(` ${k}="([^"]*)"`).exec(m[0]); return x ? x[1] : null; };
          const cls = (m[1] + m[2]).split(' ');
          const el2 = { cls, parentNode: b, style: Object.fromEntries((at('style') || '').split(';').map((x) => x.split(':'))), classList: { contains: (c) => cls.includes(c), add() {}, remove() {} }, dataset: { r: at('data-r'), k: at('data-k'), s: at('data-s') }, hasAttribute: (k) => at(k) !== null, getAttribute: at,
            get nextElementSibling() { return b.kids[b.kids.indexOf(el2) + 1] || null; }, closest: (s) => (s === '.gp' ? el2 : null), focus(o) { doc.activeElement = el2; if (!o) el2.scrollIntoView(); }, scrollIntoView() { const y = parseFloat(el2.style.top); body.scrollTop = Math.max(y - 576, Math.min(y, body.scrollTop)); } };
          b.kids.push(el2);
        }
      } };
    return b;
  };
  const canvas = box(), side = box(), body = box();
  body.contains = (x) => canvas.kids.includes(x);
  Object.assign(found, { '.g-canvas': canvas, '.g-chans': side, '.g-body': body });
  const S = { live: Array.from({ length: n }, (_, i) => ({ k: 'c' + i, t: 'live', n: 'C' + i, E: 1 })), settings: {}, profile: {}, data: { favs: [] } };
  let page = null;
  const all = (s, b) => { const m = [...s.matchAll(/\[data-(\w)(?:="([^"]*)")?\]/g)], cls = [...s.replace(/\[[^\]]*\]/g, '').matchAll(/\.([\w-]+)/g)].map((x) => x[1]); return b.kids.filter((x) => cls.every((c) => x.cls.includes(c)) && m.every((y) => x.dataset[y[1]] != null && (y[2] === undefined || x.dataset[y[1]] === y[2]))); };
  const V = { S, t: (s) => s, esc: String, icon: () => '', art: () => '', pageHead: (a, b) => b, groupOptions: () => '', channelGroups: () => [], startGroup: () => '', guideLegend: () => '', fmtDay: String, fmtClock: String, hasReminder: () => false, progKind: () => '', pref: () => false, inList: () => false, catchup: { canPlay: () => false }, device: {}, tvMode: false, entry: () => null, menu() {},
    ls: { get: (k, d) => d, set() {} }, throttle: (f) => f, route: (k, f) => { page = f; }, router: { go: (h) => went.push(h) }, epg: { range: async (ks) => Object.fromEntries(ks.map((k) => [k, progs(+k.slice(1), T0.getTime())])) },
    $: (s, b) => (b === canvas || b === side ? all(s, b)[0] || null : found[s] || (found[s] = { addEventListener() {}, focus() {}, style: {} })), $$: (s, b) => (b && b.kids ? all(s, b) : []), ...more };
  vm.runInContext(js('guide.js'), vm.createContext({ V, S, console, Date, Map, URLSearchParams, parseFloat, parseInt, getComputedStyle: () => ({ paddingLeft: '8px' }), window: { innerWidth: 1280, requestAnimationFrame: (f) => f() }, document: doc, setTimeout: (f, ms) => { if (ms < 8000) timers.push(f); return 0; }, setInterval: () => 0, clearInterval() {} }));
  const wait = () => new Promise((r) => setTimeout(r, 1));
  const run = async () => { timers.splice(0).forEach((f) => f()); await wait(); };
  const open = async (qs) => { for (const b of [canvas, side]) b.kids = []; body.scrollTop = body.scrollLeft = 0; page({ innerHTML: '' }, { name: 'guide', hash: '#/guide' + qs, q: new URLSearchParams(qs) }); await run(); };
  const key = async (k) => { canvas.h.keydown({ key: k, target: doc.activeElement, preventDefault() {}, stopPropagation() {} }); await run(); };
  const scroll = async (x, y) => { body.scrollLeft = x; body.scrollTop = y; body.h.scroll(); await run(); };
  return { V, S, canvas, side, body, found, went, doc, open, key, scroll, T0: T0.getTime(), H, start: open(q) };
}

test('the guide: only the rows and programmes about the screen are kept, and what’s on screen is always all there', async () => {
  const g = guide({ progs: (i, t0) => Array.from({ length: 48 }, (_, j) => ({ s: t0 + j * 1800e3, e: t0 + (j + 1) * 1800e3, t: 'P' + j })) });
  await g.start;
  const whole = () => { // every row on screen: its programmes from the left edge to the right one, each once
    for (let i = Math.floor(g.body.scrollTop / 64); i < Math.min(2000, (g.body.scrollTop + 640) / 64); i++) {
      const l = g.canvas.kids.filter((x) => x.dataset.r === String(i)).map((x) => parseFloat(x.style.left)).sort((a, b) => a - b);
      assert.strictEqual(new Set(l).size, l.length, 'none twice');
      for (let x = Math.floor(g.body.scrollLeft / 180) * 180; x < Math.min(8640, g.body.scrollLeft + 960); x += 180) assert.ok(l.includes(x), `row ${i} at ${x}`);
    }
  };
  let most = 0;
  for (let y = 0; y < 60000; y += 600) { await g.scroll(3000, y); whole(); most = Math.max(most, g.canvas.kids.length); }
  assert.ok(most < 2000, `${most} programmes kept`); // (3.0.9: 15,000 and more)
  for (const x of [3300, 4500, 7680, 7000, 2000, 0]) { await g.scroll(x, 59400); whole(); }
  for (let y = 59400; y > 50000; y -= 600) { await g.scroll(0, y); whole(); }
});

test('the guide: Right goes on to the next programme however far off it is', async () => {
  const g = guide({ progs: (i, t0) => [0, 1, 20, 23].map((h, j, a) => ({ s: t0 + h * 3600e3, e: t0 + (a[j + 1] || 24) * 3600e3, t: 'P' + j })) });
  await g.start;
  await g.scroll(0, 0);
  g.canvas.kids.find((x) => x.dataset.r === '0' && x.style.left === '0px').focus();
  for (const want of ['360px', '7200px', '8280px']) { await g.key('ArrowRight'); assert.strictEqual(g.doc.activeElement.style.left, want); await g.scroll(Math.max(0, parseFloat(want) - 300), 0); }
});

test('the guide: Down goes on through channels without listings, and rows drawn again are the ones the arrows find', async () => {
  const g = guide({ progs: (i, t0) => (i < 3 || i > 60 ? [{ s: t0, e: t0 + 24 * 3600e3, t: 'P' }] : []) });
  await g.start;
  g.canvas.kids.find((x) => x.dataset.r === '2').focus();
  const seen = [];
  for (let i = 0; i < 70; i++) { await g.key('ArrowDown'); g.body.h.scroll(); await new Promise((r) => setTimeout(r, 0)); seen.push(+g.doc.activeElement.dataset.r); }
  assert.ok(seen[seen.length - 1] > 61, 'past them: row ' + seen[seen.length - 1]);
  assert.ok(g.canvas.kids.includes(g.doc.activeElement));
});

test('the guide: another day at the channel it was at; Later goes on into tomorrow', async () => {
  const g = guide({ progs: (i, t0) => [{ s: t0, e: t0 + 24 * 3600e3, t: 'P' }] });
  await g.start;
  await g.scroll(8640 - 960, 32000);
  const later = { getAttribute: () => '1' };
  g.found['.g-steps'].onclick({ target: { closest: () => later } });
  assert.deepStrictEqual(g.went, ['#/guide?d=1']);
  await g.open('d=1');
  assert.strictEqual(g.body.scrollTop, 32000);
  assert.strictEqual(g.body.scrollLeft, 0, 'from midnight');
  g.found['[data-eve]'].onclick();
  assert.strictEqual(g.body.scrollLeft, 19 * 60 * 6);
  g.found['.g-steps'].onclick({ target: { closest: () => later } });
  assert.ok(g.body.scrollLeft > 19 * 60 * 6 && g.went.length === 1);
  g.found['[data-day]'].onchange({ target: { value: '3' } });
  assert.strictEqual(g.went[1], '#/guide?d=3');
  await g.open('d=3');
  assert.strictEqual(g.body.scrollTop, 32000);
});

test('a film series is in the order the films came out, two of one year too', async () => {
  const { Tmdb } = require('../lib/tmdb');
  const get = async () => ({ id: 1, name: 'C', parts: [{ id: 3, title: 'Third', release_date: '2003-11-05' }, { id: 9, title: 'Next', release_date: '' }, { id: 2, title: 'Second', release_date: '2003-05-15' }, { id: 1, title: 'First', release_date: '1999-03-31' }] });
  const c = await Tmdb.prototype.collection.call({ get }, 1);
  assert.deepStrictEqual(c.parts.map((p) => [p.id, p.year, p.released]), [[1, 1999, true], [2, 2003, true], [3, 2003, true], [9, 0, false]]);
});

test('the player’s channel list: opens at the channel that’s on, and all the others can be reached', () => {
  const src = js('watch.js'), a = src.indexOf('V.openSide = function'), z = src.indexOf('\n};', a) + 3;
  const boxes = {}, S = { live: Array.from({ length: 30000 }, (_, i) => ({ k: 'c' + i, t: 'live', n: 'C' + i, no: i + 1, g: 'G' })) };
  const list = { h: {}, rows: [], style: {}, clientHeight: 600, scrollTop: 0, get scrollHeight() { return this.rows.length * 50; }, addEventListener(k, f) { this.h[k] = f; },
    set innerHTML(t) { this.html = t; this.rows = this.read(t); }, read: (t) => [...t.matchAll(/data-k="c(\d+)"/g)].map((m) => +m[1]), insertAdjacentHTML(w, t) { this.rows = w === 'afterbegin' ? this.read(t).concat(this.rows) : this.rows.concat(this.read(t)); } };
  const V = { S, watch: { it: { ...S.live[20000] }, list: S.live }, player: { host: 'host' }, t: (s) => s, esc: String, icon: () => '', art: () => '', norm: (q) => q.toLowerCase(), normNames: (l) => l.map((c) => c.n.toLowerCase()), epg: { nowNext: () => ({}) },
    $: (s, b) => (s === '.side-list' ? list : s === '.on' ? { scrollIntoView() { list.scrollTop = Math.max(0, list.rows.indexOf(20000) * 50 - 275); } } : s === '.side-grp' ? null : boxes[s] || (boxes[s] = { focus() {}, scrollIntoView() {}, addEventListener(k, f) { this[k] = f; } })), $$: () => [] };
  vm.runInContext(src.slice(a, z), vm.createContext({ V, S, document: {} }));
  V.openSide('channels');
  const top = () => list.rows[Math.floor(list.scrollTop / 50)];
  assert.ok(list.rows.includes(20000) && Math.abs(top() - 20000) < 12, 'at the one that’s on (another copy of it, after an update)');
  assert.ok(list.rows.length <= 400);
  for (let i = 0; i < 200; i++) { list.scrollTop = Math.max(0, list.scrollTop - 700); const at = top(); list.onscroll(); assert.strictEqual(top(), at, 'nothing jumps'); }
  assert.ok(top() < 20000 - 2000);
  for (let i = 0; i < 1000; i++) { list.scrollTop = Math.min(list.scrollHeight - 600, list.scrollTop + 700); list.onscroll(); }
  assert.strictEqual(list.rows[list.rows.length - 1], 29999, 'down to the last');
  assert.strictEqual(new Set(list.rows).size, list.rows.length);
  boxes['.side-filter'].input({ target: { value: 'c777' } });
  assert.strictEqual(list.rows[0], 777);
  boxes['.side-filter'].input({ target: { value: 'zzz' } });
  assert.match(list.html, /No channels match/);
});

test('titles this profile hid aren’t offered for the wishlist: a list’s page and a person’s page leave them out', async () => {
  const { HomeLists } = require('../lib/homelists');
  const keys = [['a'], ['b'], []];
  const me = { rowsOf: () => [{ id: 'r', src: 's' }], store: { data: { sources: {} } }, entriesOf: () => ['A', 'B', 'C'].map((n) => ({ t: 'movie', n })), allOf: () => keys };
  const out = HomeLists.prototype.fullView.call(me, { id: 'p' }, 'r', (k) => k === 'a', (k) => k === 'b');
  assert.deepStrictEqual(out.items.map((x) => [x.k, x.hid]), [['a', undefined], [undefined, 1], [undefined, undefined]]);

  const routes = {};
  const things = { a: { k: 'a', t: 'movie', y: 2000 }, b: { k: 'b', t: 'movie', y: 2001 } };
  const by = new Map([['movie1', ['a']], ['movie2', ['b']]]);
  const deps = { route: (m, p, f) => { routes[m + ' ' + p] = f; }, requireProfile: () => ({ id: 'p' }), requireAdmin() {}, HttpError: Error, readJSON: async () => ({}), catalog: () => ({ filterFor: () => ({ test: () => true }), get: (k) => things[k], items: [] }), userdata: { of: () => ({ data: { hidden: ['b'] } }) }, byTmdbIndex: () => by, settings: () => ({}), areaOff: () => false, log() {},
    tmdb: { enabled: () => true }, more: null, people: { get: async () => ({ id: 5, name: 'X', credits: [{ type: 'movie', id: 1, title: 'A' }, { type: 'movie', id: 2, title: 'B' }, { type: 'movie', id: 3, title: 'C' }] }) } };
  require('../lib/routes-p14')(deps);
  const r = await routes['GET /api/person/:id']({}, {}, { id: '5' }, new URLSearchParams(), {});
  assert.deepStrictEqual([r.here.map((x) => x.k), r.more.map((x) => x.title)], [['a'], ['C']]);
  // Someone in 170 of the films here: all of them, not "120 of 171".
  for (let i = 10; i < 180; i++) { things['f' + i] = { k: 'f' + i, t: 'movie', y: 2000 }; by.set('movie' + i, ['f' + i]); }
  deps.people.get = async () => ({ id: 6, name: 'Y', credits: Array.from({ length: 171 }, (_, i) => ({ type: 'movie', id: 10 + i, title: 'F' + i })) });
  const r2 = await routes['GET /api/person/:id']({}, {}, { id: '6' }, new URLSearchParams(), {});
  assert.deepStrictEqual([r2.here.length, r2.total], [170, 171]);
});

test('title page: a long season has “Go to” for the episode that’s next, and an episode’s menu keeps the focus', () => {
  const src = js('title.js'), a = src.indexOf('  function drawEpisodes('), z = src.indexOf('  // Bookmarks for this title');
  const eps = Array.from({ length: 550 }, (_, i) => ({ k: 'e' + (i + 1), t: 'episode', s: 1, e: i + 1, n: 'E' })), S = { data: { progress: { e300: { p: 5, d: 9 } } }, settings: {}, profile: {} };
  let menu = null, next = eps[299], focused = '', rows = [];
  const row = (k, cur) => ({ k, cur, getAttribute: () => k, scrollIntoView() { row.at = k; } });
  const read = (t) => [...t.matchAll(/class="ep( cur)?" data-k="(\w+)"/g)].map((m) => row(m[2], !!m[1])), seen = [];
  const box = { set innerHTML(t) { rows = read(t); } }, end = { insertAdjacentHTML(w, t) { rows = rows.concat(read(t)); } }, go = {}, sel = {};
  const IO = class { constructor(f) { this.f = f; seen.push(this); } observe() {} disconnect() { seen.splice(seen.indexOf(this), 1); } };
  const V = { t: (s2, o) => s2.replace(/\{(\w+)\}/g, (m, k) => (o && k in o ? o[k] : m)), esc: String, icon: () => '', tint: () => '', pctOf: () => 0, isNewEpisode: () => false, epLabel: (e) => 'S' + e.s + ':E' + e.e, resumePoint: () => ({ ep: next }), entry: (k) => eps.find((e) => e.k === k), progressOf: () => null, areaOff: () => true, menu: (b, items) => { menu = items; }, saveProgress() {}, play() {},
    $: (s2, b) => (s2 === '.eps' ? box : s2 === '[data-season]' ? sel : s2 === '[data-epgo]' ? go : s2 === '.eps-end' ? end : s2 === '.ep.cur' ? rows.find((r) => r.cur) : { focus() { focused = b.k + (/menu/.test(s2) ? ' menu' : ''); } }), $$: () => rows };
  const ctx = vm.createContext({ V, S, view: {}, it: { n: 'Show', k: 's' }, drawActs() {}, document: { documentElement: { contains: () => true } }, IntersectionObserver: IO, window: { IntersectionObserver: IO } });
  vm.runInContext(src.slice(a, z) + ';this.f = drawEpisodes;', ctx);
  ctx.f(eps, []);
  assert.strictEqual(rows.length, 60, 'not all 550 at once');
  assert.strictEqual(go.hidden, false);
  assert.match(go.innerHTML, /Go to S1:E300/);
  go.onclick();
  assert.deepStrictEqual([row.at, focused], ['e300', 'e300']);
  const target = { dataset: { ep: 'menu', k: 'e20' } };
  box.onclick({ target: { closest: () => target } });
  menu.find((m) => m && /Mark as watched/.test(m.label)).fn();
  assert.strictEqual(focused, 'e20 menu');
  assert.ok(rows.length >= 300 && rows.length < 400, 'as many as there were');
  while (seen.length) seen[0].f([{ isIntersecting: true }]);
  assert.deepStrictEqual(rows.map((x) => x.k), eps.map((e) => e.k), 'scrolled down: all of them, once');
  next = eps[3]; sel.value = '1'; sel.onchange();
  assert.strictEqual(go.hidden, true, 'near the top: no need');
});

test('“What do you like?” isn’t opened over a title’s page or a film: it waits for Home', async () => {
  const src = js('home.js'), a = src.indexOf('V.onboard = function'), z = src.indexOf('\n};', a) + 3, timers = [];
  let page = 'title', asked = 0, on = null;
  const V = { watch: {}, api: async () => { asked++; return { keys: [] }; }, $: () => null, entry: () => null, setPref() {}, on: (n, f) => { on = f; return () => { on = null; }; } };
  const S = { profile: { id: 'p' }, data: { prefs: {}, history: [], ratings: {} }, items: [1] };
  vm.runInContext(src.slice(a, z), vm.createContext({ V, S, document: { body: { dataset: { get page() { return page; } } } }, setTimeout: (f) => timers.push(f) }));
  V.onboard();
  assert.strictEqual(asked, 0);
  on({ name: 'movies' }); assert.strictEqual(timers.length, 0);
  page = 'home'; on({ name: 'home' }); timers.shift()();
  assert.strictEqual(asked, 1);
  assert.strictEqual(on, null, 'once');
});

test('trailers: the server away for a moment while looking ahead isn’t the end of them', async () => {
  let up = true, route = null, click = null;
  const parts = {}, said = [], items = Array.from({ length: 60 }, (_, i) => ({ k: 'k' + i, t: 'movie', n: 'F' + i, i: 'x', pp: 60 - i }));
  const V = { t: (s, o) => s.replace(/\{(\w+)\}/g, (m, k) => (o ? o[k] : m)), tm: (s) => s, esc: String, icon: () => '', empty: (a) => a, ls: { get: () => '0', set() {} }, inList: () => false, entry: (k) => items.find((x) => x.k === k), toast: (m) => said.push(m), route: (n, f) => { route = f; }, $: (s) => (s === 'dialog[open]' ? null : parts[s] || (parts[s] = el())), router: {},
    api: async (u) => { if (!up) throw new Error('away'); return Object.fromEntries(decodeURIComponent(u.split('k=')[1]).split(',').map((k) => [k, { v: 'abcdefghij' + k.slice(-1) }])); } };
  vm.runInContext(js('trailers.js'), vm.createContext({ V, S: { movies: items, shows: [], data: {}, settings: { tmdb: 1 } }, document: { addEventListener() {}, removeEventListener() {}, activeElement: null }, setTimeout }));
  const view = Object.assign(el(), { addEventListener: (n, f) => { click = f; } }), tick = () => new Promise((r) => setTimeout(r, 2));
  route(view, { q: new URLSearchParams('') });
  await tick();
  const next = async () => { click({ target: { closest: () => ({ hasAttribute: (a) => a === 'data-next', dataset: {} }) } }); await tick(); };
  const at = () => +/trl-count dim">(\d+)/.exec(parts['.trl-info'].innerHTML)[1];
  up = false;
  for (let i = 0; i < 12; i++) await next();
  assert.strictEqual(at(), 10);
  assert.ok(said.length > 0, 'said why it stays there');
  up = true;
  for (let i = 0; i < 12; i++) await next();
  assert.ok(at() > 15, 'on again: ' + at());
});

test('the guide: dragged a long way down, it asks about where it stops, not every stretch it went past', async () => {
  const asked = [], waits = [];
  const g = guide({ progs: () => [], V: { epg: { range: (ks) => { asked.push(+ks[0].slice(1)); return new Promise((ok) => waits.push(() => ok(Object.fromEntries(ks.map((k) => [k, [{ s: g.T0, e: g.T0 + 864e5, t: 'P' }]]))))); } } } });
  await g.start;
  for (let y = 0; y <= 60000; y += 3000) { g.body.scrollTop = y; g.body.h.scroll(); }
  assert.ok(asked.length <= 2, String(asked));
  assert.ok(g.side.kids.some((x) => x.dataset.r === '937'), 'the names are there at once');
  waits.shift()(); await new Promise((r) => setTimeout(r, 2));
  assert.strictEqual(asked[asked.length - 1], Math.floor(60000 / 64) - 4, 'then the rows on screen');
  while (waits.length) { waits.shift()(); await new Promise((r) => setTimeout(r, 1)); }
  assert.ok(g.canvas.kids.some((x) => x.dataset.r === '937'));
});
