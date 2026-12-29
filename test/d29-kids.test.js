'use strict';
// 3.2.0: which titles and channels are for children (lib/forkids.js), what a parent chooses by hand, and a child's own pages.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const { verdict, wrongRating, plain, isKnown, isGrown } = require('../lib/forkids');
const { Catalog, certLevel } = require('../lib/catalog');
const { Overrides } = require('../lib/overrides');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const v = (o, x = {}) => verdict({ t: 'movie', n: 'Zorblax', g: 'New', kids: false, adult: false, ...o }, { lvl: certLevel(o.c), ...x });

test('no rating: TMDB’s "Kids" and "Family" before the provider’s category; a cartoon alone says nothing', () => {
  assert.strictEqual(v({ t: 'show', gn: ['Animation', 'Kids'] }), 1, 'though the provider has it in "New"');
  assert.strictEqual(v({ gn: ['Adventure', 'Family'] }), 1);
  assert.strictEqual(v({ gn: ['Drama', 'Family'] }), 0, 'a drama about a family');
  assert.strictEqual(v({ t: 'show', kids: true, g: 'New Added', gn: ['Animation', 'Comedy'], vo: 5000 }), 0, 'the genre "Animation" made it a children’s one');
  assert.strictEqual(v({ t: 'show', kids: true, g: 'Kids', gn: ['Animation', 'Comedy'], vo: 5000 }), -1, 'well known, and nobody says it’s for children');
  assert.strictEqual(v({ t: 'show', kids: true, g: 'Kids', gn: ['Animation', 'Comedy'], vo: 3 }), 1, 'little known: the provider’s word');
  assert.strictEqual(v({ t: 'show', kids: true, g: 'Anime', gn: ['Animation', 'Action'], vo: 3 }), -1);
  assert.strictEqual(v({ kids: true, g: 'Kids Movies' }), 1, 'an ordinary one nothing is known of stays');
  assert.strictEqual(v({ kids: true, g: 'Children/Family', gn: ['Horror'] }), -1);
  assert.strictEqual(v({ adult: true, kids: true }), -1);
});

test('TMDB’s keywords and networks', () => {
  const s = { t: 'show', kids: true, g: 'Kids', gn: ['Animation', 'Comedy'], vo: 3 };
  assert.strictEqual(v(s, { m: { kw: ['adult animation', 'space'] } }), -1);
  assert.strictEqual(v(s, { m: { nw: ['Adult Swim'] } }), -1);
  assert.strictEqual(v({ ...s, kids: false, g: 'New', vo: 5000 }, { m: { nw: ['Cartoon Network'] } }), 1);
  assert.strictEqual(v({ ...s, kids: false, g: 'New', vo: 5000 }, { m: { kw: ['preschool'] } }), 1);
});

test('a rating: high ones never; "all ages" doesn’t make a murder or a love story one for children', () => {
  assert.strictEqual(v({ c: 'TV-MA', kids: true, gn: ['Animation', 'Kids'] }), -1);
  assert.strictEqual(v({ c: 'PG', gn: ['Horror', 'Thriller'] }), -1);
  assert.strictEqual(v({ c: 'TV-PG', t: 'show', gn: ['Crime', 'Drama'] }), -1);
  assert.strictEqual(v({ c: 'PG', gn: ['Crime', 'Comedy'] }), 0, 'a caper: allowed by its rating, as before');
  assert.strictEqual(v({ c: 'PG', gn: ['Crime', 'Comedy', 'Animation', 'Family'] }), 1);
  assert.strictEqual(v({ c: 'TP', gn: ['Drama', 'Romance'] }), -1, 'mainland Europe’s "all ages"');
  assert.strictEqual(v({ c: 'G', gn: ['Drama', 'Romance'] }), 0);
  assert.strictEqual(v({ c: 'PG', gn: ['Adventure', 'Science Fiction'] }), 0);
});

test('names: whole ones and beginnings; none in both lists', () => {
  assert.strictEqual(plain('The Zorb & Blax: L’Été!'), 'zorb and blax lete');
  const src = read('lib/forkids.js'), list = (n) => new RegExp(`const ${n} = names\\(\`([\\s\\S]*?)\`\\)`).exec(src)[1].split(/[,\n]/).map((x) => plain(x)).filter(Boolean);
  for (const x of list('NOT')) assert.ok(!isKnown(x) || list('FOR').some((y) => x.startsWith(y + ' ')), `${x} is in both`); // (a spin-off for older ones may be named after a children's series)
  for (const x of list('FOR')) assert.ok(!isGrown(x), `${x} is in both`);
  const k = list('FOR')[0];
  assert.ok(isKnown(k) && !isKnown('zorblax ' + k));
  assert.ok(wrongRating({ t: 'show', n: k, c: '12', gn: ['Animation', 'Kids'] }));
  assert.ok(!wrongRating({ t: 'show', n: k, c: 'TV-14', gn: ['Animation', 'Kids'] }));
  assert.ok(!wrongRating({ t: 'show', n: 'Zorblax', c: '12', gn: ['Animation', 'Kids'] }));
});

const parsed = (items) => new Map([['A', { items, epgUrls: [] }]]);
function cat(items, overrides) {
  const c = new Catalog({ lists: { all: () => [{ id: 'A', name: 'A', enabled: true, type: 'url' }], parsed: parsed(items) }, epg: { has: () => false, resolve: () => null }, getSettings: () => ({ tidyGroups: true, groupRules: [], hiddenGroups: [], hiddenKeys: [] }) });
  if (overrides) c.overrides = overrides;
  c.build();
  return c;
}
const kid = (r) => ({ id: 'k', name: 'K', kids: true, restrictions: { types: [], maxCert: 1, adult: false, blockedGroups: [], ...r } });
const grown = { id: 'g', name: 'G', restrictions: { types: [], maxCert: '', adult: false, blockedGroups: [] } };
let n = 0;
const film = (name, group, o) => ({ name, type: 'movie', url: `http://p/movie/u/p/${++n}.mp4`, group, ...o }), chan = (name, group) => ({ name, type: 'live', url: `http://p/live/u/p/${++n}.ts`, group });
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'd29kids-'));

test('what a kids profile gets, by every way in: the list, one title, its episodes', () => {
  const ep = (name) => ({ name, type: 'series', url: `http://p/series/u/p/${++n}.mp4`, group: 'Kids' });
  const c = cat([film('Happy Pond (2010)', 'New Added'), film('Night Pond (2011)', 'Kids'), film('Pond Laws (2012)', 'Kids'), ep('Pond Wars S01E01'), ep('Pond Tots S01E01')]);
  const at = (name) => c.items.find((i) => i.n === name && i.t !== 'episode');
  at('Happy Pond').gn = ['Animation', 'Family']; at('Night Pond').gn = ['Horror']; at('Pond Laws').c = 'R';
  at('Pond Wars').gn = ['Animation', 'Action']; at('Pond Wars').vo = 900; at('Pond Tots').gn = ['Animation', 'Kids'];
  const listed = JSON.parse(c.payload(kid()).raw()).items.map((i) => i.n);
  for (const [name, ok] of [['Happy Pond', true], ['Night Pond', false], ['Pond Laws', false], ['Pond Wars', false], ['Pond Tots', true]]) {
    assert.strictEqual(!!c.visible(kid(), at(name).k), ok, name);
    assert.strictEqual(listed.includes(name), ok, name + ' in the list');
    assert.ok(c.visible(grown, at(name).k), name + ' is there for a grown-up');
  }
  const eps = c.items.filter((i) => i.t === 'episode');
  assert.deepStrictEqual(eps.map((e) => !!c.visible(kid(), e.k)), eps.map((e) => e.sk === at('Pond Tots').k));
  // (The mark on each: only what's for children, not all of "Kids".)
  const all = JSON.parse(c.payload(grown).raw()).items;
  assert.deepStrictEqual(all.filter((i) => i.kd && i.t !== 'episode').map((i) => i.n).sort(), ['Happy Pond', 'Pond Tots']);
});

test('a teenager’s limit set by a parent: the provider’s "Kids" counts there, as before', () => {
  const c = cat([film('Pond Fighters (2012)', 'Kids'), film('Pond Lovers (2012)', 'Drama')]);
  for (const i of c.items) { i.c = 'PG-13'; i.gn = ['Animation', 'Action']; }
  const [a, b] = ['Pond Fighters', 'Pond Lovers'].map((x) => c.items.find((i) => i.n === x).k);
  assert.ok(!c.visible(kid(), a));
  assert.ok(c.visible(kid({ maxCert: 2 }), a));
  assert.ok(!c.visible(kid({ maxCert: 2 }), b));
});

test('a channel all of one series is what that series is; a children’s channel in any category', () => {
  const ep = (name, group = 'New') => ({ name, type: 'series', url: `http://p/series/u/p/${++n}.mp4`, group });
  const c = cat([chan('24/7 The Pond Wars', '24/7 Kids'), chan('24/7 Pond Tots', '24/7 Kids'), chan('24/7 Quiet Pond', '24/7 Kids'), chan('Nick Jr. Too', 'General'), chan('Comedy Central HD', 'Kids'), chan('Kids in the Hall', 'Prime'), ep('Pond Wars S01E01'), ep('Pond Tots S01E01', 'Kids')]);
  const s = (name) => c.items.find((i) => i.t === 'show' && i.n === name);
  s('Pond Wars').gn = ['Animation', 'Crime']; s('Pond Tots').gn = ['Animation', 'Kids'];
  const on = (re) => { const i = c.items.find((x) => x.t === 'live' && re.test(x.n)); assert.ok(i, String(re)); return !!c.visible(kid(), i.k); };
  assert.ok(!on(/Pond Wars/)); assert.ok(on(/Pond Tots/)); assert.ok(on(/Quiet Pond/), 'one of a series that isn’t here: the category’s word');
  s('Pond Tots').c = 'TV-14';
  c.metaChanged();
  assert.ok(!on(/Pond Tots/), 'its series is for older ones');
  assert.ok(c.visible(kid({ maxCert: 2 }), c.items.find((x) => /Pond Tots/.test(x.n) && x.t === 'live').k));
  assert.ok(on(/Nick/)); assert.ok(!on(/Comedy Central/)); assert.ok(!on(/Hall/));
});

test('what a parent chose by hand: always, never, for each copy of it, and kept when its key changes', () => {
  const ov = new Overrides(dir());
  const c = cat([film('Pond Laws (2012)', 'Drama'), film('Happy Pond (2010)', 'Kids'), film('Der fröhliche Teich (2010)', 'Kinder'), film('Hot Pond (2010)', 'XXX')], ov);
  const at = (name) => c.items.find((i) => i.n === name), laws = at('Pond Laws'), happy = at('Happy Pond'), copy = at('Der fröhliche Teich'), hot = at('Hot Pond');
  laws.c = 'R'; happy.tmdb = '862'; copy.tmdb = '862';
  const sig = c.filterFor(kid()).sig;
  ov.setKidPick(laws, 'yes'); ov.setKidPick(happy, 'no'); ov.setKidPick(hot, 'yes');
  assert.notStrictEqual(c.filterFor(kid()).sig, sig, 'devices hear of it');
  assert.ok(c.visible(kid(), laws.k), 'whatever its rating says');
  assert.ok(!c.visible(kid(), happy.k)); assert.ok(!c.visible(kid(), copy.k), 'nor its copy under another name');
  assert.ok(!c.visible(kid(), hot.k), 'adult: never');
  assert.ok(!c.visible(kid({ blockedGroups: [laws.g] }), laws.k), 'a category that’s blocked stays blocked');
  assert.ok(c.visible(grown, happy.k));
  ov.file.flush && ov.file.flush();
  ov.apply([], new Map([[laws.k, 'newkey']]));
  assert.ok(ov.kids.yes.has('newkey') && !ov.kids.yes.has(laws.k));
  ov.setKidPick(happy, '');
  assert.ok(c.visible(kid(), happy.k));
  assert.throws(() => ov.setKidPick({ k: '__proto__', n: 'x', t: 'movie' }, 'yes'));
});

test('the parents’ requests are the admin’s alone; what a child watched and can’t see any more says so', async () => {
  const routes = new Map(), ov = new Overrides(dir());
  const c = cat([film('Night Pond (2011)', 'Kids'), film('Happy Pond (2010)', 'Kids')], ov);
  const at = (name) => c.items.find((i) => i.n === name);
  at('Night Pond').gn = ['Horror'];
  const HttpError = class extends Error { constructor(s, m) { super(m); this.status = s; } };
  let pushed = 0;
  const kidP = { ...kid(), pin: null }, mum = { id: 'm', name: 'Mum', admin: true, pin: { hash: 'x' }, restrictions: {} };
  require('../lib/routes-p16')({
    route: (m, p, h) => routes.set(m + ' ' + p, h), requireAdmin: (ctx) => { if (!ctx.profile.admin) throw new HttpError(403, 'no'); return ctx.profile; }, readJSON: async (req) => req.body, HttpError, catalog: () => c, overrides: ov,
    accounts: { profiles: [mum, kidP, { ...grown }] }, userdata: { of: () => ({ data: { history: [{ k: at('Night Pond').k, at: Date.now(), s: 600 }, { k: 'gone', at: Date.now(), s: 5 }] } }) }, settings: () => ({}), pushCatalog: () => pushed++,
  });
  for (const h of routes.values()) await assert.rejects(async () => h({ body: {} }, {}, {}, new URLSearchParams(), { profile: kidP }), (e) => e.status === 403);
  const get = () => routes.get('GET /api/admin/children')({}, {}, {}, new URLSearchParams(), { profile: mum });
  let r = get();
  assert.deepStrictEqual(r.children.map((x) => [x.name, x.today, x.list.length, x.list[0].on]), [['K', 605, 1, false]]);
  assert.deepStrictEqual(r.open, ['G'], 'a grown-up’s profile a child can open');
  const pick = (b) => routes.get('POST /api/admin/children/pick')({ body: b }, {}, {}, null, { profile: mum });
  assert.deepStrictEqual(await pick({ k: at('Night Pond').k, pick: 'yes' }), { pick: 'yes', on: 'all', kids: 1 });
  assert.strictEqual(pushed, 1);
  r = get();
  assert.ok(r.children[0].list[0].on); assert.deepStrictEqual(r.yes.map((x) => x.n), ['Night Pond']);
  await assert.rejects(pick({ k: 'gone', pick: 'yes' }), (e) => e.status === 404);
  await pick({ k: at('Night Pond').k, pick: '' });
  assert.ok(!get().children[0].list[0].on);
});

test('a child’s pages: only on a kids profile, unless switched off; a character’s name finds the title', () => {
  const S = { profile: { id: 'k', kids: true }, data: { prefs: {}, hidden: [] } }, routed = [];
  const V = { on() {}, t: (x) => x, routes: { home: () => routed.push('all') }, norm: (x) => String(x).toLowerCase(), search: { find: (q) => { const l = q === 'Frozen' ? [{ k: 'a' }] : [{ k: 'b' }, { k: 'a' }]; l.scores = l.map((x, i) => 90 - i); return l; } } };
  vm.runInContext(read('web/js/kidshome.js'), vm.createContext({ V, S, document: { body: { dataset: {} } }, window: {}, setInterval() {}, Object, String }));
  assert.ok(V.kidMode());
  assert.deepStrictEqual(Array.from(V.search.find('elsa'), (x) => x.k), ['a', 'b'], 'and what the word itself finds after it');
  assert.strictEqual(V.search.find('elsa').scores.length, 2);
  assert.deepStrictEqual(Array.from(V.search.find('zorblax'), (x) => x.k), ['b', 'a']);
  S.data.prefs.kidSimple = false;
  assert.ok(!V.kidMode());
  assert.deepStrictEqual(Array.from(V.search.find('elsa'), (x) => x.k), ['b', 'a']);
  V.routes.home({}, { hash: '#/home', args: [] });
  S.data.prefs.kidSimple = null; S.profile.teen = true;
  assert.ok(!V.kidMode(), 'an age limit for teenagers: the usual pages, unless they ask for these');
  S.data.prefs.kidSimple = true;
  assert.ok(V.kidMode());
  S.profile = { id: 'g' };
  V.routes.home({}, { hash: '#/home', args: [] });
  assert.deepStrictEqual(routed, ['all', 'all']);
  assert.match(read('web/js/tv.js'), /else if \(V\.kidMode && V\.kidMode\(\)\) V\.kidFocus\(\);\s*else if \(V\.inTvApp\(\)\)/, 'Back never leaves the app');
});

test('"no more today": with limits or without, until the day ends, more time is given or it’s taken back', () => {
  const { ScreenTime } = require('../lib/screentime');
  let now = Date.parse('2026-11-06T16:00:00Z');
  const st = new ScreenTime(dir(), { now: () => now, tzDefault: () => 'UTC' });
  assert.deepStrictEqual(st.state('kid'), { limited: false });
  let s = st.stop('kid');
  assert.ok(s.limited && s.blocked && s.stopped);
  assert.strictEqual(s.nextAt, Date.parse('2026-11-07T00:00:00Z'));
  assert.deepStrictEqual(st.limitedIds(), ['kid'], 'so its devices are told');
  now += 9 * 3600e3;
  assert.deepStrictEqual(st.state('kid'), { limited: false }, 'the next day');
  assert.deepStrictEqual(st.limitedIds(), []);
  st.stop('kid');
  assert.deepStrictEqual(st.resetToday('kid'), { limited: false });
  st.stop('kid');
  assert.deepStrictEqual(st.grant('kid', 15), { limited: false });
  st.setRule('kid', { mode: 'same', same: { limit: 60, from: '07:00', to: '19:00' } });
  now = Date.parse('2026-11-07T10:00:00Z');
  assert.strictEqual(st.state('kid').left, 60);
  s = st.stop('kid');
  assert.strictEqual(s.reason, 'limit'); assert.strictEqual(s.nextAt, Date.parse('2026-11-08T07:00:00Z'));
  s = st.grant('kid', 15);
  assert.ok(!s.blocked && !s.stopped); assert.strictEqual(s.left, 75);
});

test('a children’s channel at night: the programmes for grown-ups are marked, by the rating of their series', () => {
  const ov = new Overrides(fs.mkdtempSync(path.join(os.tmpdir(), 'kn-')));
  const show = (n, c, gn) => ({ t: 'show', n, c, gn, g: 'New', kids: false, rel: 'https://x.test/' + n });
  const c = cat([], ov);
  c.items = [show('Zorblax Nights', 'TV-MA', ['Comedy']), show('Plim and Plom', 'TV-Y', ['Animation', 'Kids']), show('Twice', 'TV-MA', ['Drama']), show('Twice', 'TV-Y', ['Animation', 'Kids'])]; c.version++;
  const kid = { id: 'k', kids: true, langs: null, restrictions: { maxCert: 1 } }, ch = (n) => ({ t: 'live', k: 'x' + n, n, g: 'Kids', kids: true });
  const l = ['Unheard of', 'Plim and Plom', 'Zorblax Nights', 'Nobody Knows This', 'The Zorblax Nights', 'Nor This', 'Plim & Plom', 'Twice'].map((t, i) => ({ s: i, e: i + 1, t }));
  const names = (g) => (g ? [...g].map((p) => p.t) : null);
  assert.deepStrictEqual(names(c.grownOn(kid, ch('Cartoon Network'), l)), ['Zorblax Nights', 'Nobody Knows This', 'The Zorblax Nights'], 'and what’s between two of them; not what comes before or after, nor a name a children’s series has too');
  assert.strictEqual(c.grownOn(kid, ch('Baby TV'), l), null, 'a channel for the very young has no night');
  assert.strictEqual(c.grownOn({ ...kid, kids: false }, ch('Cartoon Network'), l), null);
  const x = ch('Cartoon Network');
  ov.setKidPick(x, 'yes');
  assert.strictEqual(c.grownOn(kid, x, l), null, 'a channel a parent chose has everything');
  const known = /const NOT = names\(`\s*([^,*]+)/.exec(read('lib/forkids.js'))[1];
  assert.deepStrictEqual(names(c.grownOn(kid, ch('Cartoon Network 2'), [{ s: 0, e: 1, t: known }])), [known], 'by name, where the lists don’t have it');
});
