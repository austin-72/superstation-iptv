'use strict';
// 3.4.0: what connects Superstation with something else, and what comes in from outside: new episodes and wishes,
// rows from lists, other apps (Xtream login, tuner), guides cut off, webhooks, imports, public lists.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), zlib = require('zlib');
const { Readable } = require('stream');

process.env.PATH = `/tmp/ff8/ffmpeg-n8.1-latest-linux64-gpl-8.1/bin:${process.env.PATH}`;
const tmp = (n = '') => fs.mkdtempSync(path.join(os.tmpdir(), `d34i-${n}`));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** A small server on this machine: fn(req, res, url) → its address; closed when the test ends. */
async function serve(t, fn) {
  const s = http.createServer((q, r) => fn(q, r, new URL(q.url, 'http://x')));
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  t.after(() => { s.closeAllConnections(); s.close(); });
  return `http://127.0.0.1:${s.address().port}`;
}

// ------------------------------------------------------------ new episodes
/** A house with one series on one or two providers: what each provider says is answers[list] (an Error: it didn't answer). */
function house({ lists = ['a'], answers, ad = 1, played = [] }) {
  const { NewEpisodes } = require('../lib/newepisodes');
  const { Catalog } = require('../lib/catalog');
  const show = { k: 'harbor', t: 'show', n: 'Harbor Lights', lg: ['en'], g: 'Drama', ad, xt: { l: lists[0], kind: 'series', id: '1' } };
  if (lists.length > 1) show.xts = lists.map((l) => ({ l, kind: 'series', id: '1' }));
  const c = Object.create(Catalog.prototype);
  const asked = [];
  const kept = {}; // list → { at, n } as on the disk
  Object.assign(c, { byKey: new Map([[show.k, show]]), extra: new Map(), shows: new Map(), items: [show], get: (k) => c.byKey.get(k),
    lists: { xtSeries: async (l, id, maxAge, said = {}) => {
      const eps = (n) => ({ info: {}, episodes: Array.from({ length: n }, (_, i) => ({ id: i + 1, season: 1, episode: i + 1, title: '', url: `http://${l}/${i + 1}.mp4` })) });
      const k = kept[l];
      if (k && Date.now() - k.at < maxAge) { said.at = k.at; return eps(k.n); }
      asked.push(l);
      const a = answers[l];
      if (a instanceof Error) { said.at = 0; if (k) return eps(k.n); throw a; }
      if (a.slow) { await wait(a.slow); said.at = Date.now(); kept[l] = { at: Date.now(), n: a.n }; return eps(a.n); }
      said.at = Date.now();
      kept[l] = { at: Date.now(), n: a };
      return eps(a);
    } } });
  const told = [];
  const look = new NewEpisodes({ store: { data: { m: {} }, save() {} }, catalog: () => c, followers: () => new Map([['harbor', ['p']]]), log() {},
    has: (pid, k) => played.includes(c.get(k).e), tell: (pid, s, l) => told.push(l.map((e) => e.e)) });
  look.pause = 0;
  return { show, c, kept, asked, told, look };
}

test('a new episode is told of though its provider didn’t answer when it was first asked', async () => {
  const answers = { a: 3 };
  const h = house({ answers });
  await h.look.check();
  h.show.ad = 2; answers.a = new Error('HTTP 503'); // (the fourth is out; the provider is busy just then, and the older answer is used)
  h.look.again = 20;
  await h.look.check();
  assert.deepStrictEqual(h.told, []);
  answers.a = 4;
  await wait(60);
  await h.look.busy;
  assert.deepStrictEqual(h.told, [[4]], 'asked again by itself a little later');
  const n = h.asked.length;
  await h.look.check();
  assert.strictEqual(h.asked.length, n, 'and not asked any more once it has said');
  assert.deepStrictEqual(h.told, [[4]], 'nor told twice');
});

test('of two providers, the one that is slow or away is asked again; what the other has is told at once', async () => {
  const answers = { a: 3, b: 3 };
  const h = house({ lists: ['a', 'b'], answers });
  await h.look.check();
  h.show.ad = 2; answers.a = 3; answers.b = new Error('timeout');
  h.look.again = 20;
  await h.look.check();
  answers.b = 4;
  await wait(60); await h.look.busy;
  assert.deepStrictEqual(h.told, [[4]]);
  // (One that takes longer than a page would wait is waited for here.)
  h.show.ad = 3; answers.a = 4; answers.b = { slow: 2700, n: 5 };
  await h.look.check();
  assert.deepStrictEqual(h.told, [[4], [5]]);
});

test('an episode that came the night after somebody began a series is told of', async () => {
  const answers = { a: 3 };
  const h = house({ answers });
  h.kept.a = { at: Date.now() - 6 * 3600e3, n: 3 }; // (its page was open last evening)
  h.show.ad = Date.now() - 3600e3; answers.a = 4;    // (and the fourth came in the night)
  await h.look.check();
  assert.deepStrictEqual(h.told, [[4]]);
  // Nothing new since: nothing told, and nothing asked that's known already.
  const g = house({ answers: { a: 3 } });
  g.kept.a = { at: Date.now() - 3600e3, n: 3 };
  g.show.ad = Date.now() - 6 * 3600e3;
  await g.look.check();
  assert.deepStrictEqual([g.told, g.asked], [[], []]);
});

test('a second list that comes in while episodes are being looked for is looked at too; what was played isn’t told as new', async () => {
  const answers = { a: { slow: 40, n: 3 } };
  const h = house({ answers });
  await h.look.check();
  h.show.ad = 2;
  const first = h.look.check();
  await wait(10);
  h.show.ad = 3; answers.a = 4;
  h.look.check();
  await first;
  assert.deepStrictEqual(h.told, [[4]]);
  const p = house({ answers, played: [5] });
  answers.a = 4; await p.look.check();
  p.show.ad = 2; answers.a = 5; await p.look.check();
  assert.deepStrictEqual(p.told, []);
});

test('a series renamed in the lists keeps which of its episodes are known', async () => {
  const { NewEpisodes } = require('../lib/newepisodes');
  const store = { data: { m: { old: { ad: 5, eps: ['x1', 'x2'], at: 1 }, one: { ad: 3, eps: ['y1'], at: 1 }, two: { ad: 4, eps: ['y2'], at: 1 }, stays: { ad: 1, eps: ['z'], at: 1 } } }, save() {} };
  const l = new NewEpisodes({ store });
  l.moved(new Map([['old', 'new'], ['x1', 'n1'], ['one', 'two'], ['stays', 'other']]), (k) => k === 'stays' || k === 'new' || k === 'two');
  assert.deepStrictEqual(store.data.m, { new: { ad: 5, eps: ['n1', 'x2'], at: 1 }, two: { ad: 0, eps: ['y2', 'y1'], at: 1 }, stays: { ad: 1, eps: ['z'], at: 1 } });
});

// ------------------------------------------------------------ other apps: the tuner and the Xtream login
/** The outputs with one channel on three lists (a, b, c): what each provider does is given; busy: whose connection is in use. */
async function apps(t, { providers, busy = [], limit = 1, favs = [], items }) {
  const { Outputs } = require('../lib/outputs');
  const asked = [];
  const P = await serve(t, (q, r, u) => { const l = u.pathname.split('/')[2]; asked.push(l); providers[l](r, q); });
  const url = (l) => `${P}/live/${l}/pw/1.ts`;
  const chan = { k: 'c1', t: 'live', n: 'News One', g: 'News', num: 5, epg: 'x', src: 'a', u: url('a'), h: {}, alts: [{ u: url('b'), l: 'b' }, { u: url('c'), l: 'c' }] };
  const all = items || [chan];
  const dir = tmp('apps');
  const prof = { id: 'A', name: 'Dad', admin: true };
  const use = new Set(busy);
  const out = new Outputs({
    dir, catalog: { version: 1, items: all, get: (k) => all.find((x) => x.k === k), visible: (p, k) => all.find((x) => x.k === k), filterFor: () => ({ sig: 's', test: () => true }) },
    lists: { all: () => [] }, accounts: { profiles: [prof], profile: (id) => (id === 'A' ? prof : null) },
    epg: {}, settings: () => ({}), media: { available: false }, clientIp: () => '192.168.1.5', ready: async () => {}, hiddenFor: () => new Set(), favsOf: () => favs,
    inputOf: (x) => ({ input: x.u, headers: {} }), relayPath: (u) => u, videoViaProxy: () => false, connLimit: () => limit,
    usage: (l) => (use.has(l) ? 1 : 0) + [...out.active.values()].filter((a) => a.live && a.list === l).length, working: (x) => x,
    copies: (p, x, softly) => [x, ...(x.alts || []).map((a) => ({ ...x, u: a.u, src: a.l }))].map((i, n) => ({ it: i, alt: n - 1, busy: use.has(i.src), soft: softly(i.src) })).sort((a, b) => a.busy - b.busy || a.soft - b.soft),
  });
  out.update({ xtream: { enabled: true }, hdhr: { enabled: true, tuners: 2 } });
  if (out.tune) Object.assign(out.tune, { first: 300, good: 150, pause: 20, stall: 400 });
  const login = out.setLogin('A', 'secret1');
  const B = await serve(t, async (q, r, u) => {
    try { if (!(await out.handle(q, r, u.pathname, u.searchParams))) { r.writeHead(404); r.end(); } } catch (e) { if (!r.headersSent) r.writeHead(e.status || 500); r.end(e.message); }
  });
  return { out, B, asked, use, login, url };
}
const ts = (text, ms) => (r) => { r.writeHead(200, { 'Content-Type': 'video/mp2t' }); r.write(text); if (ms !== undefined) setTimeout(() => r.end(), ms); };
const refuses = (code) => (r) => { r.writeHead(code); r.end(); };

test('the tuner plays a channel from another list when the first one’s connection is in use, refused, silent, or sends a page', async (t) => {
  const page = (r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end('<h1>Too many connections</h1>'); };
  for (const [a, b, busy, want] of [[ts('AAAA', 30), ts('BBBB', 30), ['a'], ['b']], [refuses(403), ts('BBBB', 30), [], ['a', 'b']], [page, ts('BBBB', 30), [], ['a', 'b']], [() => {}, ts('BBBB', 30), [], ['a', 'b']]]) {
    const h = await apps(t, { providers: { a, b, c: refuses(404) }, busy });
    const r = await fetch(h.B + '/auto/v5');
    assert.deepStrictEqual([r.status, await r.text(), h.asked], [200, 'BBBB', want]);
    assert.strictEqual(h.out.active.size, 0, 'and nothing is left counted as in use');
  }
  // None of them: said as a tuner says it, and the connections aren't held.
  const n = await apps(t, { providers: { a: refuses(403), b: refuses(502), c: refuses(404) } });
  const r = await fetch(n.B + '/auto/v5');
  assert.deepStrictEqual([r.status, r.headers.get('x-hdhomerun-error'), n.asked], [503, '807 No Video Data', ['a', 'b', 'c']]);
  const full = await apps(t, { providers: { a: ts('A'), b: ts('B'), c: ts('C') }, busy: ['a', 'b', 'c'] });
  assert.strictEqual((await fetch(full.B + '/auto/v5')).status, 503);
  assert.deepStrictEqual(full.asked, [], 'nobody is cut off for it');
});

test('a channel its provider ends while a media server records it goes on', async (t) => {
  let n = 0;
  const h = await apps(t, { providers: { a: (r) => (++n === 1 ? ts('one ', 250)(r) : n === 2 ? refuses(503)(r) : ts('three', 20)(r)), b: refuses(404), c: refuses(404) } });
  const r = await fetch(h.B + '/auto/v5');
  const text = await r.text();
  assert.match(text, /^one three/);
  // Nor does it hang when nothing comes any more, with the connection still there.
  let m = 0;
  const q = await apps(t, { providers: { a: (r) => (++m === 1 ? ts('begun ')(r) : ts('on', 20)(r)), b: refuses(404), c: refuses(404) } });
  assert.match(await (await fetch(q.B + '/auto/v5')).text(), /^begun on/);
  // One that plays for a moment and ends isn't opened again and again.
  const s = await apps(t, { providers: { a: ts('x', 5), b: refuses(404), c: refuses(404) } });
  assert.strictEqual(await (await fetch(s.B + '/auto/v5')).text(), 'x');
  assert.strictEqual(s.asked.length, 1);
});

test('an app with the Xtream login is sent to a list nobody here is using; none free: refused only when the admin chose so', async (t) => {
  const h = await apps(t, { providers: {}, busy: ['a'] });
  const id = h.out.idOf('c1');
  const go = () => fetch(`${h.B}/live/${h.login.user}/secret1/${id}.ts`, { redirect: 'manual' });
  assert.strictEqual((await go()).headers.get('location'), h.url('b'));
  h.use.clear();
  assert.strictEqual((await go()).headers.get('location'), h.url('a'));
  for (const l of 'abc') h.use.add(l);
  assert.strictEqual((await go()).status, 302, 'as before: the provider decides');
  h.out.update({ xtream: { wait: true } });
  assert.strictEqual((await go()).status, 503);
  assert.strictEqual(h.out.view('').xtream.wait, true);
  assert.strictEqual(h.out.view('').xtream.enabled, true, 'and nothing else of it changed');
});

test('the tuner can be given only its profile’s favourite channels, each with the number it has', async (t) => {
  const items = Array.from({ length: 2000 }, (_, i) => ({ k: 'c' + i, t: 'live', n: 'Ch ' + i, g: 'X', num: i + 1, src: 'a', u: 'http://p.example/live/u/p/' + i + '.ts' }));
  const h = await apps(t, { providers: {}, items, favs: ['c7', 'c1500'] });
  const nums = async () => (await (await fetch(h.B + '/lineup.json')).json()).map((x) => x.GuideNumber);
  assert.strictEqual((await nums()).length, 2000);
  h.out.update({ hdhr: { favs: true } });
  assert.deepStrictEqual(await nums(), ['8', '1501']);
  h.out.update({ hdhr: { favs: false } });
  assert.strictEqual((await nums()).length, 2000);
});

test('which copy an app gets: a free connection first, then what works, as in this app’s own player', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const m = /function appCopies\([\s\S]*?\n\}\n/.exec(src), f = /const fullOn = [^\n]*\n/.exec(src);
  assert.ok(m && f);
  const it = { k: 'c', t: 'live', src: 'a', u: 'ua', alts: [{ u: 'ub', l: 'b' }, { u: 'local:f:9', l: 'f' }, { u: 'uc', l: 'c' }] };
  const use = { a: 1 }, fails = new Set(), dead = new Set();
  const run = new Function('copiesFor', 'usableCopies', 'working', 'firstCopy', 'matchMeta', 'p9Hooks', 'copyFacts', 'srcList', 'connLimit', 'CopyFit', 'copyFailed', 'usedOn', 'slowList', `${f[0]} ${m[0]} return appCopies;`)(
    () => [-1, 0, 1, 2], () => [-1, 0, 1, 2], (x) => x, () => -1, () => null, { rank: () => (alt) => (dead.has(alt) ? 1 : 0) }, () => null, (x, alt) => (alt < 0 ? x.src : x.alts[alt].l),
    (x, alt) => (alt === 1 ? 0 : 1), { WRONG: 9 }, (x, alt) => fails.has(alt), (l) => use[l] || 0, () => false);
  const order = (soft) => run({}, it, soft).map((c) => c.alt);
  assert.deepStrictEqual(order(), [0, 1, 2, -1], 'the one in use last');
  dead.add(0);
  assert.deepStrictEqual(order(), [1, 2, 0, -1]);
  dead.clear();
  assert.deepStrictEqual(order((l) => (l === 'b' ? 1 : 0)), [1, 2, 0, -1], 'and one where another app is');
  const r = run({}, it);
  assert.deepStrictEqual([r[1].it.loc, r[0].it.src, r[3].busy, r[0].busy], [{ list: 'f', id: '9' }, 'b', true, false]);
});

// ------------------------------------------------------------ guides cut off
const H = 3600e3;
const stamp = (ms) => new Date(ms).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
/** A guide: channels ch0, ch1…, each with `hours` programmes of an hour from `t0`. */
const guideText = (chans, hours, t0, name = 'P') => '<?xml version="1.0"?><tv>' + Array.from({ length: chans }, (_, c) => `<channel id="ch${c}"><display-name>Ch ${c}</display-name></channel>`).join('\n') +
  Array.from({ length: chans }, (_, c) => Array.from({ length: hours }, (_x, h) => `<programme start="${stamp(t0 + h * H)}" stop="${stamp(t0 + (h + 1) * H)}" channel="ch${c}"><title>${name}${c}-${h}</title></programme>`).join('\n')).join('\n') + '</tv>';

test('a guide file cut off part way: the channels after that keep their listings, and it’s fetched again soon', async (t) => {
  const { Lists } = require('../lib/lists');
  const { Epg } = require('../lib/epg');
  const now = Math.floor(Date.now() / H) * H;
  let body = guideText(4, 30, now - 2 * H), broke = false;
  const B = await serve(t, (q, r) => { r.writeHead(200, broke ? { 'Content-Length': body.length } : {}); if (broke) { r.write(body.slice(0, broke)); setTimeout(() => r.destroy(), 50); } else r.end(body); });
  const dir = tmp('guide');
  const epg = new Epg(path.join(dir, 'epg'));
  const lists = new Lists({ dir: path.join(dir, 'lists'), media: {}, getSettings: () => ({ epgDays: 7, epgPastDays: 1, epgRefreshHours: 12 }), onChange() {}, onGuides: (what, id, data) => { if (what === 'data') epg.setSource(id, data); } });
  lists.fillGuide = (id, data, since) => epg.filled(id, data, since);
  const g = await lists.addGuide({ url: B + '/guide.xml', name: 'G' });
  assert.deepStrictEqual([g.status.ok, g.status.cut, g.status.programmes], [true, undefined, 120]);
  // A later one, six hours on, that breaks off in the third channel's listings: the connection just ends.
  const next = guideText(4, 30, now + 4 * H, 'New'), at = next.indexOf('<title>New2-10<');
  const titles = (c) => epg.range('ch' + c, now - 3 * H, now + 60 * H).map((p) => p.t);
  for (const how of ['ends', 'breaks', 'gz']) {
    body = how === 'ends' ? next.slice(0, at) : how === 'breaks' ? next : zlib.gzipSync(next).subarray(0, -200);
    broke = how === 'breaks' ? at : false;
    await lists.refreshGuide(g.id);
    if (how === 'gz') { assert.strictEqual(g.status.ok, true, g.status.error); assert.ok(g.status.cut === 3); assert.match(titles(0)[0], /^New0-/); assert.ok(titles(3).length >= 24, titles(3).join()); continue; }
    assert.ok(g.status.ok && g.status.cut, `${how}: ${JSON.stringify(g.status)}`);
    assert.strictEqual(titles(0).length, 30, 'the ones that came are the new ones');
    assert.match(titles(0)[0], /^New0-/);
    assert.match(titles(2)[0], /^New2-/);
    assert.strictEqual(titles(2).length, 24, 'ten as they came, then as before');
    assert.strictEqual(titles(3)[0], 'P3-0', 'a channel that didn’t come keeps what it had');
    assert.strictEqual(titles(3).length, 30);
  }
  // Due again within the hour, not in half a day; whole again, it's as ever.
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'lists.js'), 'utf8');
  assert.match(src, /st\.ok && !st\.cut \? gh : retry/);
  body = next; broke = false;
  await lists.refreshGuide(g.id);
  assert.deepStrictEqual([g.status.ok, g.status.cut, g.status.programmes, titles(3)[0]], [true, undefined, 120, 'New3-0']);
});

test('a guide that gives no ends: a programme lasts until the next one', async () => {
  const { parseXMLTV } = require('../lib/xmltv');
  const at = (h) => stamp(Date.UTC(2027, 0, 2, h));
  const r = await parseXMLTV(Readable.from([`<tv><programme start="${at(20)}" channel="a"><title>Film</title></programme><programme start="${at(22)}" channel="a"><title>News</title></programme><programme start="${at(23)}" stop="${at(24)}" channel="a"><title>Late</title></programme><programme start="${at(10)}" channel="a"><title>Alone</title></programme></tv>`]));
  assert.deepStrictEqual(r.programmes.a.map((p) => [p.t, (p.e - p.s) / 60e3]), [['Alone', 240], ['Film', 120], ['News', 60], ['Late', 60]]);
});

// ------------------------------------------------------------ rows from lists, ratings, the wishlist
test('a title listed under another’s entry is in a list’s row, as that entry', async () => {
  const { Catalog } = require('../lib/catalog');
  const { HomeLists } = require('../lib/homelists');
  const c = Object.create(Catalog.prototype);
  const items = [{ k: 'fr', t: 'movie', n: 'L’Étrange Noël', y: 1993, lg: ['fr'], tmdb: '9' }, { k: 'en', t: 'movie', n: 'The Strange Christmas', y: 1993, lg: ['en'], tmdb: '9' }, { k: 'x', t: 'movie', n: 'Other', y: 2000, lg: ['en'], tmdb: '8' }];
  Object.assign(c, { items, version: 'v1', filterFor: () => ({ sig: 's', langs: ['en'], test: () => true }), get: (k) => items.find((i) => i.k === k), foldId: (it) => it.tmdb, findTitle: () => [] });
  const as = await c.standIns({});
  assert.deepStrictEqual([...as], [['fr', 'en']]);
  const hl = new HomeLists({ dataDir: tmp('hl'), catalog: () => c, tmdb: null });
  hl.store.data.sources.s = { id: 's', kind: 'tmdb-list', ref: '1', name: 'L', at: Date.now(), n: 2 };
  hl.store.data.profiles.p = { rows: [{ id: 'r', src: 's', name: 'L' }] };
  hl.entries.set('s', [{ t: 'movie', n: 'A', tmdb: '9' }, { t: 'movie', n: 'B', tmdb: '8' }]);
  assert.deepStrictEqual(hl.rowsView({ id: 'p' }, () => true, as)[0].keys, ['en', 'x']);
  assert.deepStrictEqual(hl.fullView({ id: 'p' }, 'r', () => true, () => false, as).items.map((x) => x.k), ['en', 'x']);
});

test('"Check again" asks TMDB for the list as it is now; an old answer or an empty one doesn’t replace what there is', async (t) => {
  const { HomeLists } = require('../lib/homelists');
  const { Tmdb } = require('../lib/tmdb');
  const wasBase = process.env.TMDB_BASE;
  let titles = [1, 2], down = false, asked = 0;
  const B = await serve(t, (q, r) => { asked++; if (down) { r.writeHead(502); return r.end(); } r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify({ id: 5, name: 'Mine', items: titles.map((i) => ({ id: i, media_type: 'movie', title: 'Film ' + i, release_date: '2001-01-01' })) })); });
  const dir = tmp('fresh');
  const tm = new Tmdb({ dataDir: dir, getKey: () => 'key', getLang: () => '', base: B });
  if (tm.base !== B) tm.base = B;
  const hl = new HomeLists({ dataDir: dir, catalog: () => ({ version: 1, items: [] }), tmdb: tm });
  await hl.addRow('p', { kind: 'tmdb-list', ref: '5' });
  const src = hl.store.data.sources['tmdb-list:5'];
  assert.strictEqual(src.n, 2);
  titles = [1, 2, 3];
  await hl.refresh(src.id);
  assert.strictEqual(src.n, 3, 'not the answer kept from a moment ago');
  const at = src.at = Date.now() - 86400e3 * 2;
  down = true;
  await hl.refresh(src.id);
  assert.deepStrictEqual([src.n, src.at, !!src.err], [3, at, true], 'not “checked just now” when TMDB didn’t answer');
  down = false; titles = [];
  await hl.refresh(src.id);
  assert.deepStrictEqual([src.n, hl.entriesOf(src.id).length, !!src.err], [3, 3, true]);
  src.none = Date.now() - 4 * 86400e3; // (empty for days: its owner emptied it)
  await hl.refresh(src.id);
  assert.deepStrictEqual([src.n, hl.entriesOf(src.id).length, src.err], [0, 0, '']);
  if (wasBase === undefined) delete process.env.TMDB_BASE;
  assert.ok(asked >= 5);
});

test('MDBList: an error said with status 200 doesn’t take away the ratings there are', async () => {
  const { MdbList } = require('../lib/mdblist');
  let answer = { ids: { imdb: 'tt1' }, ratings: [{ source: 'imdb', value: 7.5 }] };
  const m = new MdbList({ dataDir: tmp('mdb'), getKey: () => 'k', fetch: async () => new Response(JSON.stringify(answer), { status: 200 }) });
  await m.media('movie', 5);
  m.data.m['movie:5'].at = 1;
  answer = { error: 'API limit reached!' };
  assert.strictEqual((await m.media('movie', 5)).ratings[0].value, 7.5);
  assert.strictEqual(m.data.m['movie:5'].at, 1, 'asked again next time');
  m.data.c['movie:7'] = [81, 90, 1]; m.data.c['movie:8'] = [60, -1, 1];
  await m.fill([{ type: 'movie', id: 7 }, { type: 'movie', id: 8 }]);
  assert.deepStrictEqual([m.compactOf('movie', 7), m.status.error], [{ i: 81, t: 90 }, 'MDBList: API limit reached!']);
  // One left out of a good answer keeps what's known of it.
  answer = [{ ids: { tmdb: 7 }, ratings: [{ source: 'imdb', value: 8.2 }] }];
  await m.fill([{ type: 'movie', id: 7 }, { type: 'movie', id: 8 }]);
  assert.deepStrictEqual([m.compactOf('movie', 7), m.compactOf('movie', 8)], [{ i: 82, t: -1 }, { i: 60, t: -1 }]);
});

test('a wish that arrived, went away and is back under another name is here again, and told of only after days', () => {
  const { Wishlist } = require('../lib/wishlist');
  const w = new Wishlist(tmp('wish'));
  const x = w.add('p', { t: 'movie', n: 'Harbor', y: 2020 });
  let here = ['k1'];
  const look = () => [...w.arrivals(() => here[0] || null, (k) => here.includes(k)).values()].flat().map((a) => a.k);
  assert.deepStrictEqual(look(), ['k1']);
  here = [];
  assert.deepStrictEqual([look(), x.got], [[], 'k1']);
  here = ['k2'];
  assert.deepStrictEqual([look(), x.got, x.away], [[], 'k2', undefined], 'back within a day under another name: not news');
  here = []; look(); x.away = Date.now() - 5 * 86400e3; here = ['k3'];
  assert.deepStrictEqual([look(), x.got], [['k3'], 'k3']);
  assert.deepStrictEqual(look(), []);
});

// ------------------------------------------------------------ webhooks, public lists, media servers, imports
test('a webhook tried again has the same delivery number; ntfy and Discord get words', async () => {
  const { Webhooks } = require('../lib/webhooks');
  const got = [];
  let fail = true;
  const w = new Webhooks(tmp('hook'), { retries: [5], fetch: async (url, o) => { got.push({ url, id: o.headers['X-Delivery'], ct: o.headers['Content-Type'], body: o.body }); return new Response('', { status: fail ? 500 : 200 }); } });
  w.save({ url: 'http://ha.local/hook', events: ['episode.new'] });
  w.emit('episode.new', { title: 'Harbor Lights', episodes: 1, season: 2, episode: 4, episodeTitle: 'Fog', profiles: ['Ann', 'Ben'] });
  await wait(5); fail = false; await wait(40);
  assert.strictEqual(got.length, 2);
  assert.strictEqual(got[0].id, got[1].id);
  w.emit('episode.new', { title: 'Harbor Lights', episodes: 2, profiles: ['Ann'] });
  await wait(5);
  assert.notStrictEqual(got[2].id, got[0].id);
  got.length = 0;
  w.save({ url: 'https://ntfy.sh/our-tv', events: ['episode.new', 'wishlist.arrived', 'recording.failed'] });
  w.save({ url: 'https://discord.com/api/webhooks/1/x', events: ['recording.failed'] });
  w.emit('episode.new', { title: 'Harbor Lights', episodes: 1, season: 2, episode: 4, episodeTitle: 'Fog', profiles: ['Ann', 'Ben'] });
  w.emit('wishlist.arrived', { titles: ['Dust', 'Rain'], count: 2, profile: 'Ann' });
  w.emit('recording.failed', { title: 'The Match', channel: 'Sports One', profile: 'Ben', error: 'The server’s disk was full.' });
  await wait(10);
  const at = (h) => got.filter((g) => g.url.includes(h));
  assert.deepStrictEqual(at('ntfy').map((g) => [g.ct, g.body]), [
    ['text/plain; charset=utf-8', 'A new episode of a series someone follows: Harbor Lights (season 2, episode 4: Fog) — Ann, Ben'],
    ['text/plain; charset=utf-8', 'Something on a wishlist has arrived: Dust, Rain — Ann'],
    ['text/plain; charset=utf-8', 'A recording failed: The Match Sports One — Ben — The server’s disk was full.'],
  ]);
  assert.match(JSON.parse(at('discord')[0].body).content, /^A recording failed: The Match/);
  w.stop();
});

test('public lists: a page sent in place of one isn’t kept as an empty list, and last week’s is used', async () => {
  const { PublicDb, eachJsonItem } = require('../lib/publicdb');
  const dir = tmp('pub');
  let bad = false;
  const fetch = async (url) => new Response(bad ? '<html><body>Busy [try later] {"id":"x"}</body></html>' : /channels\.json/.test(url) ? '[{"id":"One.uk","name":"One","country":"UK"}]' : /epg_GB/.test(url) ? '<tv><channel id="1"><display-name>One</display-name></channel><programme ' : '[]', { status: 200 });
  const db = new PublicDb({ dataDir: dir, fetch });
  bad = true;
  await assert.rejects(db.iptvorg(), /sent something else than its list/);
  await assert.rejects(db.epgpwCountry('GB'), /sent something else than its list/);
  bad = false;
  assert.strictEqual((await db.iptvorg()).ch.length, 1, 'asked again at once, not in a week');
  assert.strictEqual((await db.epgpwCountry('GB')).channels.length, 1);
  for (const f of ['iptvorg.json', 'epgpw-GB.json']) { const p = path.join(dir, 'cache', 'publicdb', f), d = JSON.parse(fs.readFileSync(p, 'utf8')); d.at -= 9 * 86400e3; fs.writeFileSync(p, JSON.stringify(d)); }
  bad = true;
  const again = new PublicDb({ dataDir: dir, fetch });
  assert.strictEqual((await again.iptvorg()).ch.length, 1);
  assert.strictEqual((await again.epgpwCountry('GB')).channels.length, 1);
  await assert.rejects(eachJsonItem(Readable.from(['[{"a":1},{"b"']), () => {}), /part way/);
});

test('a media server whose channels can’t be asked for just then keeps those it had', async (t) => {
  const { MediaServer } = require('../lib/mediaserver');
  let live = 200;
  const B = await serve(t, (q, r, u) => {
    const s = (o, c = 200) => { r.writeHead(c, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)); };
    if (u.pathname === '/Users') return s([{ Id: 'u', Name: 'tv', Policy: {} }]);
    if (u.pathname.startsWith('/LiveTv')) return s({ Items: live === 200 ? [{ Id: 'c1', Name: 'One' }] : [] }, live);
    return s({ Items: [{ Id: 'm1', Type: 'Movie', Name: 'Film' }], TotalRecordCount: 1 });
  });
  const ms = new MediaServer(), l = { id: 'L', kind: 'jellyfin', server: B, token: 'k', includeLive: true };
  const first = await ms.load(l);
  assert.strictEqual(first.live.length, 1);
  live = 503;
  assert.deepStrictEqual((await ms.load(l, first)).live, first.live);
  live = 403; // (not allowed any more: then they're gone)
  assert.deepStrictEqual((await ms.load(l, first)).live, []);
});

test('a watchlist with semicolons or tabs, French column names, TMDB numbers, or thousands of titles', () => {
  const { parseWatchlist } = require('../lib/watchlist-import');
  assert.deepStrictEqual(parseWatchlist('Titre;Année;Type\r\n"Harbor; Lights";2021;Series\r\nDust;1999;Film\r\n').entries, [{ t: 'show', n: 'Harbor; Lights', y: 2021 }, { t: 'movie', n: 'Dust', y: 1999 }]);
  assert.deepStrictEqual(parseWatchlist('type\ttitle\tyear\timdb_id\ttmdb_id\nmovie\tRain, Again\t2003\ttt0123456\t77\n').entries, [{ t: 'movie', n: 'Rain, Again', y: 2003, imdb: 'tt0123456', tmdb: '77' }]);
  assert.deepStrictEqual(parseWatchlist('Date,Name,Year,Letterboxd URI\n2024-01-01,"Me; You; Us",2010,https://boxd.it/a\n').entries, [{ t: 'movie', n: 'Me; You; Us', y: 2010 }]);
  const many = 'Title,Year\n' + Array.from({ length: 3500 }, (_, i) => `Film ${i},2000`).join('\n');
  assert.strictEqual(parseWatchlist(many).entries.length, 3500);
});

test('the alert of a new episode is done once it’s played or marked watched, and so is the badge', () => {
  const { Wishlist } = require('../lib/wishlist');
  const { UserData } = require('../lib/userdata');
  const w = new Wishlist(tmp('al'));
  w.alert('p', { kind: 'episode', k: 's', show: 'Harbor Lights', title: '3 new episodes of Harbor Lights', n: 3, eps: ['e1', 'e2', 'e3'] });
  w.alert('p', { kind: 'wish', k: 'film', title: 'Dust is here' });
  assert.strictEqual(w.unread('p'), 2);
  assert.strictEqual(w.played('p', ['e1'], 's'), true);
  assert.deepStrictEqual([w.unread('p'), w.alerts('p').find((a) => a.k === 's').title], [2, '2 new episodes of Harbor Lights']);
  w.played('p', ['e2'], 's');
  assert.strictEqual(w.alerts('p').find((a) => a.k === 's').title, 'New episode of Harbor Lights');
  assert.strictEqual(w.played('p', ['old'], 's'), false, 'an older episode says nothing about the new one');
  w.played('p', ['e3'], 's'); w.played('p', ['film'], '');
  assert.strictEqual(w.unread('p'), 0);
  const u = new UserData(tmp('ud'));
  u.addNewEpisodes('p', 's', ['e1', 'e2']);
  u.watchedMany('p', { sk: 's', on: true, eps: [{ k: 'e1', d: 1500 }] });
  assert.deepStrictEqual(u.of('p').data.newEps.s.eps, ['e2']);
  u.watchedMany('p', { sk: 's', on: true, eps: [{ k: 'e2', d: 1500 }] });
  assert.strictEqual(u.of('p').data.newEps.s, undefined);
});

test('Schedules Direct: listings still being made there are asked for again soon, not in half a day', async () => {
  const { SchedulesDirect } = require('../lib/schedulesdirect');
  const t0 = Math.floor(Date.now() / 3600e3) * 3600e3;
  let ready = false;
  const answer = (p, body) => {
    if (p === '/token') return { token: 't', tokenExpires: Date.now() / 1000 + 86400 };
    if (p.startsWith('/lineups/')) return { map: [], stations: [{ stationID: '1', name: 'One' }, { stationID: '2', name: 'Two' }] };
    if (p === '/schedules') return body.map(({ stationID }) => (stationID === '2' && !ready ? { stationID, code: 7100, message: 'queued' } : { stationID, programs: [{ programID: 'P' + stationID, airDateTime: new Date(t0).toISOString(), duration: 3600, md5: 'm' }] }));
    return body.map((id) => ({ programID: id, md5: 'm', titles: [{ title120: 'T' + id }] }));
  };
  const sd = new SchedulesDirect({ dataDir: tmp('sd'), base: 'http://sd.example', fetch: async (u, o) => new Response(JSON.stringify(answer(u.slice('http://sd.example'.length), o.body && JSON.parse(o.body)))) });
  const cred = { user: 'a', hash: SchedulesDirect.hash('b') };
  assert.strictEqual((await sd.guide(cred, 'USA-X', { days: 1 })).truncated, true);
  ready = true;
  const g = await sd.guide(cred, 'USA-X', { days: 1 });
  assert.deepStrictEqual([g.truncated, g.programmeCount], [false, 2]);
});

test('an app with the Xtream login gets a film listed here as one, once', async (t) => {
  const items = [{ k: 'fr', t: 'movie', n: 'L’Étrange Noël', g: 'F', u: 'http://x/1.mp4' }, { k: 'en', t: 'movie', n: 'The Strange Christmas', g: 'F', u: 'http://x/2.mp4' }];
  const h = await apps(t, { providers: {}, items });
  h.out.d.catalog.standIns = async () => new Map([['fr', 'en']]);
  const q = `username=${h.login.user}&password=secret1`;
  const films = await (await fetch(`${h.B}/player_api.php?${q}&action=get_vod_streams`)).json();
  assert.deepStrictEqual(films.map((x) => x.name), ['The Strange Christmas']);
  assert.strictEqual((await (await fetch(`${h.B}/get.php?${q}&type=m3u_plus`)).text()).match(/#EXTINF/g).length, 1);
});

/** lib/routes-p10.js on its own: its routes, called as a profile. */
function p10({ items = [], tmdbGet, hooks = [] } = {}) {
  const { UserData } = require('../lib/userdata');
  const routes = {}, sent = [], prof = { id: 'p', name: 'Ann' }, dir = tmp('p10');
  const catalog = { version: '1', items, get: (k) => items.find((i) => i.k === k), filterFor: () => ({ sig: '', test: () => true }), standIns: async () => new Map(), findTitle: (n) => items.filter((i) => i.n === n).map((i) => i.k), visible: (p, k) => catalog.get(k) };
  const userdata = new UserData(dir);
  const tmdb = { enabled: () => !!tmdbGet, map: { data: { m: {} } }, mapCount: 0, get: tmdbGet };
  const api = require('../lib/routes-p10')({
    route: (m, p, fn) => { routes[`${m} ${p}`] = fn; }, requireProfile: () => prof, requireAdmin() {}, readJSON: async (req) => req.body, D: dir, userdata, hub: { conns: new Set(), toProfile: (pid, what, d) => sent.push([what, d]) },
    accounts: { profile: () => prof, profiles: [prof] }, tmdb, catalog: () => catalog, tellHooks: (e, pid, d) => hooks.push([e, d]),
  });
  return { api, sent, catalog, userdata, call: (r, body, p = {}) => routes[r]({ body }, {}, p, new URLSearchParams(), {}) };
}

test('an imported watchlist: what’s here, what didn’t fit, and posters and TMDB numbers looked up', async () => {
  const asked = [];
  const h = p10({ items: [{ k: 'dust', t: 'movie', n: 'Dust', y: 1999 }], tmdbGet: async (p, q) => {
    asked.push(p);
    if (p === '/find/tt0000077') return { movie_results: [{ id: 77, title: 'Rain', poster_path: '/r.jpg' }] };
    return { results: [{ id: 5, title: q.query, release_date: '1950-01-01', poster_path: '/old.jpg' }, { id: 6, title: q.query, release_date: '2011-04-01', poster_path: '/new.jpg' }] };
  } });
  const csv = ['Const,Title,Title Type,Year', 'tt0000077,Rain,Movie,2003', ',Harbor,Movie,2011', ',Lights,Movie,', ...Array.from({ length: 520 }, (_, i) => `,Film ${i},Movie,1900`), ',Dust,Movie,1999'].join('\n');
  const r = await h.call('POST /api/wishlist/import', { csv });
  assert.deepStrictEqual([r.added, r.here, r.full], [500, 1, 23], 'the last one is here: it isn’t counted as not fitting');
  await h.api.lookUpWishes();
  const by = Object.fromEntries((await h.call('GET /api/wishlist')).list.map((w) => [w.n, w]));
  assert.deepStrictEqual([by.Rain.tmdb, by.Rain.p], ['77', 'https://image.tmdb.org/t/p/w185/r.jpg']);
  assert.deepStrictEqual([by.Harbor.tmdb, by.Harbor.p], ['6', 'https://image.tmdb.org/t/p/w185/new.jpg'], 'the one of its year');
  assert.strictEqual(by.Lights.tmdb, undefined, 'no year, and several of that name');
  assert.strictEqual(by['Film 3'].tmdb, undefined, 'another film of that name');
  const n = asked.length;
  await h.api.lookUpWishes();
  assert.strictEqual(asked.length, n, 'asked once');
});

test('a wish that arrives is sent to webhooks; a played one’s alert goes, on every device', async () => {
  const hooks = [], items = [];
  const h = p10({ items, hooks });
  await h.call('POST /api/wishlist', { t: 'movie', n: 'Harbor', y: 2011 });
  items.push({ k: 'harbor', t: 'movie', n: 'Harbor', y: 2011 });
  h.catalog.version = '2'; h.catalog.standIns = async () => new Map();
  h.api.checkArrivals();
  assert.deepStrictEqual(hooks, [['wishlist.arrived', { titles: ['Harbor'], count: 1 }]]);
  assert.strictEqual((await h.call('GET /api/alerts')).unread, 1);
  h.userdata.played('p', { k: 'harbor', t: 'movie', s: 300 });
  assert.strictEqual((await h.call('GET /api/alerts')).unread, 0);
  assert.deepStrictEqual(h.sent.filter((x) => x[0] === 'alerts').map((x) => x[1].unread), [0]);
  h.userdata.played('p', { k: 'harbor', t: 'movie', s: 300 });
  assert.strictEqual(h.sent.filter((x) => x[0] === 'alerts').length, 1, 'said once');
});

// ------------------------------------------------------------ recordings: from a list with a connection free
test('a channel on several lists is recorded from one with a connection free, and from the next when nothing comes', async () => {
  const dir = tmp('dvr'), bin = path.join(dir, 'ff.sh');
  // (A recorder: nothing from list b — "not here" —, a little from c that goes on.)
  fs.writeFileSync(bin, '#!/bin/sh\nfor a; do out="$a"; done\ncase "$*" in *http://b/*) exit 1;; esac\n[ "$out" = pipe:1 ] && head -c 4000 /dev/zero || head -c 4000 /dev/zero > "$out"\nexec sleep 30\n', { mode: 0o755 });
  const it = { k: 'c1', t: 'live', n: 'Sports One', src: 'a', u: 'http://a/1.ts', alts: [{ u: 'http://b/1.ts', l: 'b' }, { u: 'http://c/1.ts', l: 'c' }] };
  const routes = {}, hooks = {}, use = new Map([['a', [{ id: 'someone' }]]]), prof = { id: 'p', name: 'Ann', admin: true };
  const as = (alt) => (alt < 0 ? it : { ...it, u: it.alts[alt].u, src: it.alts[alt].l });
  const limit = 1;
  const listUsage = () => { const m = new Map([...use].map(([k, v]) => [k, v.slice()])); for (const c of hooks.dvrConns ? hooks.dvrConns() : []) { const l = c.playing.alt < 0 ? 'a' : it.alts[c.playing.alt].l; m.set(l, (m.get(l) || []).concat(c)); } return m; };
  const p12 = require('../lib/routes-p12')({
    route: (m, p, fn) => { routes[`${m} ${p}`] = fn; }, requireProfile: () => prof, requireAdmin() {}, readJSON: async (r) => r.body, D: dir, catalog: () => ({ items: [it], get: (k) => (k === 'c1' ? it : null), visible: () => it, filterFor: () => ({ test: () => true }) }),
    epg: { range: () => [] }, chanShift: () => 0, inputOf: (x) => ({ input: x.u, headers: {} }), srcList: (x, alt) => (alt >= 0 ? x.alts[alt].l : x.src), connLimit: () => limit, listUsage, firstCopy: () => -1, working: (x) => x,
    // (As server.js has it: those with a connection free first.)
    appCopies: (p, x) => [-1, 0, 1].map((alt) => ({ it: as(alt), alt })).sort((x1, y1) => ((listUsage().get(x1.it.src) || []).length >= limit ? 1 : 0) - ((listUsage().get(y1.it.src) || []).length >= limit ? 1 : 0)),
    accounts: { profile: () => prof, profiles: [prof] }, hub: { conns: new Set(), toProfile() {} }, media: { available: true, ffmpegBin: bin, _netArgs: () => [], probe: async () => ({}) }, lists: { libraryItem: () => null, all: () => [] }, hooks, userdata: { of: () => ({ data: { progress: {} } }) }, held: null,
  });
  const dvr = p12 && p12.dvr;
  assert.ok(dvr, 'lib/routes-p12.js gives its recorder');
  try {
    dvr.setConfig({ pre: 0, post: 0, who: 'all' });
    const now = Date.now();
    const clash = dvr.add('p', { k: 'c1', s: now + 7200e3, e: now + 9000e3, t: 'Later A' }), clash2 = dvr.add('p', { k: 'c1', s: now + 7300e3, e: now + 9000e3, t: 'Later B' });
    assert.strictEqual(dvr.clashes().size, 0, 'two at once: there are three lists for it');
    dvr.remove('p', clash.id); dvr.remove('p', clash2.id);
    const r = dvr.add('p', { k: 'c1', ch: 'Sports One', s: now - 1000, e: now + 60e3, t: 'The Match' });
    await dvr.tick();
    for (let i = 0; i < 80 && !(r.state === 'recording' && r.from === 'c'); i++) await wait(100);
    assert.deepStrictEqual([r.state, r.from], ['recording', 'c'], 'not a (somebody watches there), not b (nothing came)');
    assert.deepStrictEqual(hooks.dvrConns().map((c) => c.playing.alt), [1], 'and it counts where it is');
    // Dropped with some of it there: on from the same one, though a is free by now.
    for (let i = 0; i < 40 && !dvr._some(r); i++) await wait(50);
    use.clear();
    dvr.procs.get(r.id).proc.kill('SIGKILL');
    await wait(100);
    for (let i = 0; i < 80 && r.state !== 'recording'; i++) await wait(100);
    assert.deepStrictEqual([r.state, r.from], ['recording', 'c']);
  } finally { dvr.stop(); for (const p of dvr.procs.values()) p.proc.kill('SIGKILL'); }
});

test('an alert counts as shown when a device says somebody saw it, not because one is connected', async () => {
  const h = p10({});
  h.api.wl.alert('p', { kind: 'episode', k: 's', title: 'New episode of Harbor Lights', eps: ['e1'] });
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'web', 'js', 'homelists.js'), 'utf8'), /if \(someone\(\)\) V\.api\('\/api\/alerts\/seen'/);
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'routes-p10.js'), 'utf8');
  assert.doesNotMatch(src, /seen: online/);
  await h.call('POST /api/alerts/seen');
  assert.deepStrictEqual((await h.call('GET /api/alerts/unseen')).list, []);
  assert.strictEqual((await h.call('GET /api/alerts')).unread, 1, 'and it stays in the messages until it’s read');
});

test('Home’s rows from lists are asked for again when the answer didn’t come', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'web', 'js', 'homelists.js'), 'utf8');
  const fn = /  V\.loadHomeLists = function \(force\) \{[\s\S]*?\n  \};\n/.exec(src)[0];
  let bad = 2, asked = 0;
  const timers = [], S = { profile: { id: 'p' } }, V = { redraw() {}, api: () => { asked++; return bad-- > 0 ? Promise.reject(new Error('offline')) : Promise.resolve({ rows: [{ id: 'xl:1' }], available: {} }); } };
  const HL = { rows: [], at: 0, pid: null, loading: null };
  require('vm').runInNewContext(fn, { V, S, HL, syncDefs() {}, document: { body: { dataset: {} } }, setTimeout: (f) => { timers.push(f); return timers.length; }, Date, JSON, Promise });
  await V.loadHomeLists();
  while (timers.length) { timers.shift()(); await wait(5); }
  assert.deepStrictEqual([asked, HL.rows.length], [3, 1]);
});

test('"play …" from an automation finds a title as it’s said', async () => {
  const items = [{ k: 'b', t: 'movie', n: 'Amélie Returns', pop: 9 }, { k: 'a', t: 'movie', n: 'Amélie', pop: 5 }, { k: 's', t: 'movie', n: 'The Spider-Man Story', pop: 3 }, { k: 'h1', t: 'movie', n: 'Harbor Lights', pop: 1 }, { k: 'h2', t: 'show', n: 'Harbor Lights', pop: 8 }, { k: 'c', t: 'live', n: 'News One', num: 4 }];
  const cat = { items, get: (k) => items.find((i) => i.k === k), visible: (p, k) => cat.get(k), filterFor: () => ({ test: () => true }) };
  const prof = { id: 'p', name: 'Ann' }, conn = { id: 'x', pid: 'p' }, sent = [], routes = {};
  const p5 = require('../lib/routes-p5')({ route: (m, p, fn) => { routes[`${m} ${p}`] = fn; }, requireProfile: () => prof, requireAdmin() {}, readJSON: async (r) => r.body, D: tmp('p5'), lists: { all: () => [] }, accounts: { profile: () => prof, profiles: [] }, userdata: {}, hub: { conns: new Set([conn]), conn: () => conn, send: (c, w, d) => sent.push(d.k) },
    tmdb: null, clientIp: () => '1', listUsage: () => new Map(), accountAlerts: () => [], COMMANDS: [], catalog: () => cat, fetch, defaultLangs: () => [], proxyHeaders: () => ({}), log() {}, overrides: {}, media: {}, dvrHooks: {} });
  const { key } = p5.keys.create({ name: 'ha', scope: 'control' });
  const play = async (body) => { const r = { writeHead() {}, setHeader() {}, end() {}, getHeader() {} }; try { await p5.handleApi({ method: 'POST', headers: { authorization: 'Bearer ' + key }, body }, r, '/api/v1/devices/x/play', new URLSearchParams()); } catch (e) { return e.status; } return sent.pop(); };
  assert.deepStrictEqual([await play({ title: 'amelie' }), await play({ title: 'spider man' }), await play({ title: 'harbor lights' }), await play({ channel: 'news one' }), await play({ channel: 4 }), await play({ title: 'lights' })], ['a', 's', 'h2', 'c', 'c', 404]);
});

test('a guide file that hasn’t changed isn’t downloaded again; one that goes further ahead than asked is', async (t) => {
  const { Lists } = require('../lib/lists');
  const { Epg } = require('../lib/epg');
  const now = Math.floor(Date.now() / H) * H;
  let body = guideText(2, 20, now), sent = 0;
  const B = await serve(t, (q, r) => { const tag = '"' + body.length + '"'; if (q.headers['if-none-match'] === tag) { r.writeHead(304); return r.end(); } sent++; r.writeHead(200, { ETag: tag }); r.end(body); });
  const dir = tmp('same'), epg = new Epg(path.join(dir, 'epg')), set = { epgDays: 7, epgPastDays: 1, epgRefreshHours: 12 };
  const lists = new Lists({ dir: path.join(dir, 'lists'), media: {}, getSettings: () => set, onChange() {}, onGuides: (what, id, data) => { if (what === 'data') epg.setSource(id, data); } });
  lists.guideKept = (id) => epg.sources.has(id);
  const g = await lists.addGuide({ url: B + '/g.xml', name: 'G' });
  g.status.at = 1;
  await lists.refreshGuide(g.id);
  assert.deepStrictEqual([sent, g.status.ok, g.status.programmes], [1, true, 40]);
  assert.ok(g.status.at > 1 && !g.status.running, 'and it counts as fetched');
  body = guideText(2, 21, now); await lists.refreshGuide(g.id);
  assert.deepStrictEqual([sent, g.status.programmes], [2, 42]);
  set.epgDays = 1; await lists.refreshGuide(g.id); // (other days wanted: read again)
  assert.strictEqual(sent, 3);
  body = guideText(2, 60, now); await lists.refreshGuide(g.id); await lists.refreshGuide(g.id);
  assert.strictEqual(sent, 5, 'there’s more in it each day, though the file is the same');
  epg.removeSource(g.id); set.epgDays = 7; await lists.refreshGuide(g.id); epg.removeSource(g.id); await lists.refreshGuide(g.id);
  assert.strictEqual(sent, 7, 'its listings aren’t here any more');
});

test('the tuner switched off stops what it’s playing; a login taken away isn’t in use any more', async (t) => {
  const h = await apps(t, { providers: { a: (r) => { r.writeHead(200, { 'Content-Type': 'video/mp2t' }); const i = setInterval(() => r.write('x'), 20); r.on('close', () => clearInterval(i)); }, b: refuses(404), c: refuses(404) } });
  const r = await fetch(h.B + '/auto/v5'), rd = r.body.getReader();
  await rd.read();
  h.out.update({ hdhr: { enabled: false } });
  const end = await Promise.race([(async () => { try { for (;;) if ((await rd.read()).done) return 'ended'; } catch { return 'ended'; } })(), wait(2000).then(() => 'still going')]);
  assert.strictEqual(end, 'ended');
  await wait(20);
  assert.strictEqual(h.out.active.size, 0);
  await fetch(`${h.B}/live/${h.login.user}/secret1/${h.out.idOf('c1')}.ts`, { redirect: 'manual' });
  assert.strictEqual(h.out.view('').active.length, 1);
  h.out.removeLogin('A');
  assert.strictEqual(h.out.view('').active.length, 0);
});
