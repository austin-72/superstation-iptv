'use strict';
// 3.2.0: Admin — what needs somebody, the search over all of it, long pages a line a section, the lists' state, error reports
// by cause and what's new in them, who sees a channel.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const js = (f) => read('web/js/' + f);
const DAY = 86400e3;

/** The admin's own files with as little of the app round them as they need. */
function client(extra = {}) {
  const V = {
    t: (s, v) => String(s).replace(/\{(\w+)\}/g, (m, k) => (v && k in v ? v[k] : m)), tc: (c, s, v) => V.t(s, v), tm: (s) => s, en: (s) => s,
    tn: (n, a, b, v) => V.t(n === 1 ? a : b, { n, ...v }), plural: (n, a, b) => n + ' ' + (n === 1 ? a : b || a + 's'), num: (n) => String(n),
    esc: (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]),
    icon: () => '', fmtAgo: () => 'a while ago', fmtClock: () => '8:00', fmtSize: (n) => n + ' B', fmtLen: () => '1 h', on() {}, adminTabs: {}, routes: {},
    saveWhy: (c) => c, listTrouble: (s) => s.error, $$: () => [], $: () => null, ls: { get: (k, d) => d, set() {} }, ...extra,
  };
  const S = { admin: {}, profile: { admin: true } };
  const box = vm.createContext({ V, S, Date, Math, Object, Array, String, Promise, RegExp, isNaN, window: {}, document: { addEventListener() {} }, setTimeout, clearTimeout, location: { hash: '' }, console });
  vm.runInContext(/V\.norm = function[\s\S]*?\n\};/.exec(js('core.js'))[0], box);
  for (const f of ['adminhome.js', 'adminfind.js']) vm.runInContext(js(f), box, { filename: f });
  return { V, S, box };
}
const now = Date.now();
const list = (name, o = {}) => ({ id: name, name, type: 'xtream', enabled: true, status: { ok: true, at: now - 3600e3, count: 10 }, account: { status: 'Active', expires: now + 90.5 * DAY, maxConnections: '2' }, ...o });
const admin = (o = {}) => ({ settings: { setupDone: true, off: {} }, lists: [list('Alpha')], guides: [], profiles: [], devices: [], ...o, status: { ffmpeg: true, disk: { free: 50e9 }, epg: { programmes: 5, until: now + DAY }, errors: { on: true, open: 0, fresh: 0 }, ...(o.status || {}) } });

test('how a list is doing: works, runs out soon, ran out, can’t be fetched — and one refresh that failed isn’t anybody’s business', () => {
  const { V } = client(), st = (l) => V.adminListState(l);
  assert.strictEqual(st(list('a')).cls, 'ok');
  assert.strictEqual(st(list('a', { enabled: false })).cls, 'off');
  assert.deepStrictEqual([st(list('a', { account: { status: 'Active', expires: now + 6.5 * DAY } })).soon, st(list('a', { account: { status: 'Active', expires: now + 6.5 * DAY } })).label], [true, 'Runs out in 6 days']);
  assert.ok(st(list('a', { account: { status: 'Active', expires: now - DAY } })).over);
  assert.ok(st(list('a', { account: { status: 'Expired', expires: null } })).over, 'the provider says so, with no date');
  assert.ok(st(list('a', { account: { status: 'Banned' } })).odd);
  const failed = (fails, at) => st(list('a', { status: { ok: false, error: 'HTTP 503', fails, at, count: 9 } }));
  assert.strictEqual(failed(1, now - 3600e3).cls, 'warn', 'tried again within the hour, by itself');
  assert.ok(failed(3, now - 3600e3).stuck); assert.ok(failed(1, now - 3 * DAY).stuck); assert.ok(failed(1, null).stuck, 'never came');
});

test('what needs somebody: nothing when all is well; the most pressing first; each with a way to put it right', () => {
  const { V } = client(), needs = (o) => V.adminNeeds(admin(o));
  assert.strictEqual(needs().length, 0);
  const all = needs({
    lists: [list('Alpha'), list('Beta', { account: { status: 'Active', expires: now + 3.5 * DAY } }), list('Gamma', { account: { status: 'Expired', expires: now - 2 * DAY }, status: { ok: false, error: 'x', fails: 9, at: now - 9 * DAY } }), list('Delta', { status: { ok: false, error: 'HTTP 503', fails: 6, at: now - 3 * DAY, count: 4 } }), list('Off', { enabled: false, account: { expires: now - DAY } })],
    guides: [{ id: 'g', name: 'guide', enabled: true, status: { ok: false, error: 'HTTP 404', fails: 4 } }],
    status: { errors: { on: true, open: 9, fresh: 2, last: now }, channels: { failing: 3, down: 1, backup: 2 }, defaultPassword: true },
  });
  assert.ok(/Gamma/.test(all[0].t) && all[0].sev === 0, 'what doesn’t play now is first');
  assert.strictEqual(all.filter((x) => /Gamma/.test(x.t)).length, 1, 'one that ran out and so can’t be fetched is one thing, not two');
  assert.ok(!all.some((x) => /<b>Off/.test(x.t)), 'one that’s switched off is nobody’s business');
  assert.deepStrictEqual(all.map((x) => x.sev), all.map((x) => x.sev).slice().sort(), 'in the order of how pressing');
  for (const x of all) assert.ok(x.acts.length, 'a way to put it right: ' + x.t);
  assert.ok(all.some((x) => /Beta/.test(x.t) && x.sev === 1) && all.some((x) => /Delta/.test(x.t)) && all.some((x) => /guide/.test(x.t)) && all.some((x) => /2 new problems/.test(x.t)) && all.some((x) => /1 channel doesn’t play/.test(x.t)));
  assert.strictEqual(needs({ status: { errors: { on: true, open: 40, fresh: 0 } } }).length, 0, 'reports seen before aren’t news');
});
test('a list’s or guide’s name goes into the page as text', () => {
  const { V } = client(), bad = '<img src=x onerror=1>';
  const out = V.adminNeeds(admin({ lists: [list(bad, { account: { status: 'Expired' } })], guides: [{ id: 'g', name: bad, status: { ok: false, error: bad, fails: 5 } }] }));
  assert.strictEqual(out.length, 2);
  for (const x of out) assert.ok(!/<img/.test(x.t + x.d));
});

test('the search over Admin: everyday words, a letter wrong, a whole question; every setting it knows is on its page', () => {
  const tabs = { overview: 'Overview', stats: 'Statistics', lists: 'Lists', guides: 'TV guides', profiles: 'Profiles', content: 'Languages & content', categories: 'Categories', playback: 'Playback', network: 'Network & proxies', recs: 'Recommendations', brand: 'Brand', security: 'Security', mychannels: 'My channels', outputs: 'Other apps', integrations: 'Integrations', api: 'API & automations', apps: 'Backups & updates', channels: 'Channels', health: 'Channel health', errors: 'Error reports', dvr: 'DVR', player: 'Player layout', 'server-downloads': 'Server downloads' };
  const { V, S } = client({ $$: (sel) => (sel === '#view .adm-nav .adm-l' ? Object.keys(tabs).map((id) => ({ getAttribute: () => '#/admin/' + id, textContent: tabs[id] })) : []) });
  S.admin = admin({ lists: [list('Zebra TV')], profiles: [{ id: 'p', name: 'Robin' }] });
  const first = (q) => (V.adminSearch(q)[0] || {}).n, among = (q, n, k = 3) => V.adminSearch(q).slice(0, k).some((x) => x.n === n);
  for (const [q, want] of [['expired', 'Providers'], ['who is watching', 'Watching now'], ['too many streams', 'Watching at once'], ['missing channel', 'Channels'], ['wrong guide', 'TV guides'], ['password', 'Site password'], ['backup', 'Backups'], ['update', 'Updates'], ['vpn', 'Proxies'], ['rename channel', 'Channels'], ['turn off trailers', 'Trailers'], ['subtitles', 'Subtitles found online'], ['scan', 'Background checks and settings'], ['hide category', 'Hidden categories'], ['gpu', 'Hardware encoder'], ['add list', 'Add a list'], ['rotten tomatoes', 'MDBList key'], ['time zone', 'Time zone'], ['zebra', 'Zebra TV'], ['robin', 'Robin']]) assert.ok(among(q, want), q + ' → ' + want + ', not ' + V.adminSearch(q).map((x) => x.n));
  assert.strictEqual(first('pasword'), 'Site password', 'a letter missing');
  assert.ok(/^Backups/.test(first('bakcups')), 'two swapped');
  assert.ok(among('why did the film not play last night', 'Error reports'), 'a whole question');
  assert.deepStrictEqual(Array.from(V.adminSearch('qqqzz')), [], 'nothing, not junk');
  S.profile = { admin: false };
  assert.strictEqual(V.adminSearch('zebra').length, 0, 'the lists’ and profiles’ names are the admin’s');
  // Each entry's words are written on a page: one whose setting was renamed or taken out would lead nowhere.
  const code = fs.readdirSync(path.join(__dirname, '..', 'web', 'js')).filter((f) => f !== 'adminfind.js').map(js).join('\n');
  for (const [tab, at] of V.adminIndex) {
    assert.ok(tabs[tab] || tab === 'findguides', 'a section there is: ' + tab);
    assert.ok(code.includes("V.t('" + at + "'"), 'on the page: ' + at);
  }
});

test('long pages: a section is hidden below its heading, not taken out; it says what it’s set to; what’s open stays open', () => {
  const src = js('adminnav.js'), css = read('web/css/admin.css');
  assert.ok(/\.adm-shut > \* \{ display: none !important; \}/.test(css) && /\.adm-shut > \.fold-h \{ display: block !important; \}/.test(css));
  assert.ok(/V\.ls\.set\('adm\.open', o\)/.test(src));
  assert.ok(/if \(V\.adminFold\) V\.adminFold\(tab, body\)/.test(js('admin.js')));
  // (NOW is by the sections' names in English: each has to be one.)
  const names = [.../\n {2}var NOW = \{([\s\S]*?)\n {2}\};/.exec(src)[1].matchAll(/\n {4}'([^']+)': function/g)].map((m) => m[1]);
  const code = ['admin.js', 'integrations.js', 'smartcats.js', 'adminsources.js', 'dvr.js'].map(js).join('\n');
  assert.ok(names.length > 15);
  for (const n of names) assert.ok(new RegExp("<h2>' \\+ V\\.t\\('" + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + "'").test(code), 'a section’s heading: ' + n);
});

const { ErrorReports, causeOf } = require('../lib/errors');
const reports = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'd29adm-')); const e = new ErrorReports({ dataDir: d }); e.setBundle('v1', [{ file: 'a.js', text: 'x' }]); return e; };
test('what a report comes down to', () => {
  const c = (kind, title) => causeOf({ kind, title });
  for (const [m, want] of [
    ['The provider refused this stream (403). The account may be in use on another device, or expired.', 'refused'], ['The provider is limiting connections right now (429). Wait a moment and try again.', 'refused'],
    ['The provider says this stream doesn’t exist (404). It may have been removed — try again later or pick another source.', 'gone'], ['The provider’s server had a problem (503). Try again in a moment.', 'down'], ['Couldn’t reach the provider’s server. Try again in a moment.', 'down'],
    ['Timed out waiting for the stream to start', 'slow'], ['The provider sent something that isn’t a playable video.', 'format'], ['Something else', 'play'],
  ]) assert.strictEqual(c('playback', m), want, m);
  assert.deepStrictEqual([c('user', ''), c('copy', ''), c('slow', ''), c('freeze', ''), c('startup', ''), c('error', 'x is not a function'), c('resource', ''), c('server', 'EACCES'), c('server', 'The server was busy and didn’t answer for 4 s')], ['said', 'copy', 'slow', 'start', 'start', 'app', 'app', 'server', 'held']);
});
test('what’s new since a profile last looked; several marked at once; how many ways were tried', () => {
  const e = reports();
  const a = e.add({ kind: 'playback', message: 'Timed out waiting', v: 'v1', extra: { attempts: [{ via: 'direct', alt: -1 }, { via: 'relay', alt: -1 }, { via: 'session', alt: 0 }] } }, { device: 'TV', profile: 'Ann' });
  const b = e.add({ kind: 'error', message: 'x is not a function', v: 'v1' }, { device: 'PC' });
  a.last = Date.now() - 3 * DAY;
  assert.strictEqual(e.summary('p1').fresh, 1, 'never looked: what came in the last day is new, not everything there ever was');
  const l = e.list().find((x) => x.id === a.id);
  assert.deepStrictEqual([l.cause, l.tried, l.who, l.samples], ['slow', { ways: 3, copies: 2, conv: true }, ['Ann'], undefined]);
  e.look('p1');
  assert.deepStrictEqual([e.summary('p1').fresh, e.summary('p2').fresh, e.summary('p1').open], [0, 1, 2], 'one person’s looking isn’t another’s');
  b.last = Date.now() + 5;
  assert.strictEqual(e.summary('p1').fresh, 1, 'it came again');
  e.look('__proto__'); assert.ok(e.seenAt('constructor') < Date.now() - 1000 && !Array.isArray(e.store.data.seen));
});
test('the routes: "seen" and "some" keep to who may ask, and only marks', async () => {
  const e = reports(), R = {};
  const a = e.add({ kind: 'error', message: 'one', v: 'v1' }, {}), b = e.add({ kind: 'error', message: 'two', v: 'v1' }, {});
  let asked = 0;
  e.install({ route: (m, p, fn) => { R[m + ' ' + p] = fn; }, requireAdmin: (ctx) => { asked++; if (!ctx.ok) throw new Error('no'); }, readBody: async (req) => Buffer.from(JSON.stringify(req.b)), HttpError: class extends Error { constructor(s, m) { super(m); this.status = s; } }, clientIp: () => '' });
  const put = (id, body, ctx = { ok: true, profile: { id: 'p1' } }) => R['PUT /api/admin/errors/:id']({ b: body }, null, { id }, null, ctx);
  await assert.rejects(put('seen', {}, {})); await assert.rejects(put('some', { ids: [a.id] }, {}));
  assert.strictEqual((await put('some', { ids: [a.id, b.id, 'nope', { x: 1 }], status: 'fixed' })).n, 2);
  assert.deepStrictEqual([a.status, b.status], ['fixed', 'fixed']);
  assert.deepStrictEqual(await put('some', { ids: 'x' }), { ok: true, n: 0 });
  await put('seen', {}); assert.ok(R['GET /api/admin/errors']({}, null, null, null, { ok: true, profile: { id: 'p1' } }).seen > Date.now() - 5000);
  await assert.rejects(put('nope', { status: 'fixed' }), (x) => x.status === 404);
  assert.ok(asked >= 6);
});
test('the reports put together by cause, one provider’s apart, the latest first', () => {
  const V = { t: (s) => s, tc: (c, s) => s, icon: () => '', esc: (s) => s, on() {}, adminTabs: {} };
  vm.runInContext(js('adminerrors.js'), vm.createContext({ V, S: { profile: {} }, Object, Math, document: {} }));
  const I = (o) => ({ status: 'open', count: 1, last: 5, devices: {}, items: {}, ...o });
  const g = Array.from(V.errorGroups([I({ cause: 'refused', where: 'Alpha', last: 9, count: 3, items: { X: 2 }, devices: { TV: 3 }, who: ['Ann'] }), I({ cause: 'refused', where: 'Beta', last: 4 }), I({ cause: 'refused', where: 'Alpha', last: 7, items: { X: 1, Y: 1 } }), I({ cause: 'app', where: 'web/js/a.js:3', last: 10 }), I({ cause: 'app', where: 'web/js/b.js:3', last: 1, status: 'fixed' }), I({ cause: 'nonsense', last: 2 })], 6));
  assert.deepStrictEqual(g.map((x) => [x.cause, x.who, x.list.length, x.count, x.fresh]), [['app', '', 3, 3, 1], ['refused', 'Alpha', 2, 4, 2], ['refused', 'Beta', 1, 1, 0]]);
  assert.strictEqual(g[1].titles.X, 3);
});

test('who sees a channel, and which of their limits keeps it from the others', () => {
  const { Catalog } = require('../lib/catalog');
  const R = {}, S = { defaultLangs: ['en'], showUnknownLang: true };
  const items = [{ k: 'a', t: 'live', n: 'Alpha', g: 'News', lg: ['fr'], src: 'l1', alts: [{ l: 'l2' }] }, { k: 'b', t: 'live', n: 'Beta', g: 'Late', lg: ['en'], adult: true, src: 'l1' }, { k: 'm', t: 'movie', n: 'Film', g: 'x', lg: ['en'] }];
  const cat = Object.assign(Object.create(Catalog.prototype), { getSettings: () => S, items, byKey: new Map(items.map((x) => [x.k, x])), extra: new Map(), version: 1, _kidSeen: new WeakMap() });
  const profiles = [{ name: 'Admin', admin: true, restrictions: {}, langs: ['en', 'fr'] }, { name: 'Ann', restrictions: {} }, { name: 'Bob', langs: [], restrictions: { types: ['movie'], blockedGroups: ['NEWS'] } }];
  const none = () => {}, dep = { route: (m, p, fn) => { R[m + ' ' + p] = fn; }, requireAdmin: (c) => { if (!c.ok) throw new Error('no'); }, requireProfile: none, readJSON: none, HttpError: class extends Error { constructor(s, m) { super(m); this.status = s; } }, serveFile: none, catalog: () => cat, epg: {}, lists: { all: () => [{ id: 'l1', name: 'One' }, { id: 'l2', name: 'Two' }] }, overrides: {}, hub: {}, settings: () => S, progOut: none, chanShift: none, scheduleRebuild: none, nowCache: new Map(), profiles: () => profiles };
  require('../lib/routes-p3')(dep);
  const who = (k, ok = true) => R['GET /api/admin/channels/:k/who']({}, null, { k }, null, { ok, profile: { admin: true } });
  assert.throws(() => who('a', false), 'only who manages channels');
  assert.deepStrictEqual(R['GET /api/admin/channels/:k/who']({}, null, { k: 'a' }, null, { ok: true, profile: { manager: true } }).who, [], 'a manager isn’t told what each person may watch');
  const a = who('a');
  assert.deepStrictEqual(a.who.map((x) => [x.name, x.sees, x.why.join()]), [['Admin', true, ''], ['Ann', false, 'lang'], ['Bob', false, 'type,blocked']]);
  assert.deepStrictEqual([a.copies, a.lists, a.lg], [2, ['One', 'Two'], ['fr']]);
  assert.deepStrictEqual(who('b').who.map((x) => x.why.join()), ['', 'adult', 'type,adult']);
  assert.throws(() => who('m'), (e) => e.status === 404, 'a film isn’t a channel');
});

test('nothing secret on the lists’ cards, and the admin’s own things aren’t offered to a manager', () => {
  const a = js('admin.js'), card = a.slice(a.indexOf('V.adminTabs.lists = '), a.indexOf('var CT_KINDS'));
  assert.ok(!/l\.(password|token|username|server|mac)\b/.test(card), 'no sign-in details');
  assert.ok(/password=\)\[\^&\]\+/.test(card), 'an address’s password is dots');
  const e = js('adminerrors.js');
  assert.ok(/class="btn sm adm-only" href="\/api\/admin\/errors-report\.txt\?cause=/.test(e) && /'health' \|\| c\[3\] === 'fetch' \? '' : ' adm-only'/.test(e));
  const srv = read('server.js'), rules = /const MANAGER_API = \[([\s\S]*?)\n\];/.exec(srv)[1];
  assert.ok(!/accounts\/check|errors-report|backups/.test(rules), 'what a manager may ask for is as it was');
});

test('Admin → Channels is worked out once per catalogue: the same answers, and an edit or a new catalogue seen at once', () => {
  const R = {}, S = {}, ch = {};
  const mk = (l) => l.map((x) => ({ t: 'live', g: 'News', src: 'l1', ...x }));
  const cat = { items: mk([{ k: 'b', n: 'Béta Two', num: 2 }, { k: 'a', n: 'Alpha', num: 1 }, { k: 'c', n: 'Gamma', num: 3, g: 'Films' }, { k: 'm', t: 'movie', n: 'Alpha Film' }]), version: 'x.1' };
  const none = () => {}, dep = { route: (m, p, fn) => { R[m + ' ' + p] = fn; }, requireAdmin: none, requireProfile: none, readJSON: none, HttpError: Error, serveFile: none, catalog: () => cat, epg: {}, lists: { all: () => [{ id: 'l1', name: 'One' }] }, overrides: { d: { ch }, get: (k) => ch[k], isLocked: () => false, lockGroups: new Set(['films']), hasPin: false }, hub: {}, settings: () => S, progOut: none, chanShift: none, scheduleRebuild: none, nowCache: new Map() };
  require('../lib/routes-p3')(dep);
  const get = (q) => R['GET /api/admin/channels']({}, null, {}, new URLSearchParams(q), {}), names = (q) => get(q).items.map((x) => x.n);
  assert.deepStrictEqual(names(''), ['Alpha', 'Béta Two', 'Gamma'], 'in their order, channels only');
  assert.deepStrictEqual([names('q=beta'), names('q=3'), names('g=Films')], [['Béta Two'], ['Gamma'], ['Gamma']]);
  assert.deepStrictEqual(get('').groups, [{ name: 'Films', n: 1, locked: true }, { name: 'News', n: 2, locked: false }]);
  cat.items[1].n = 'Omega'; cat.version = 'x.2';
  assert.deepStrictEqual([names('q=omega'), names('q=alpha')], [['Omega'], []], 'renamed');
  cat.items = mk([{ k: 'z', n: 'Zeta', num: 9 }]);
  assert.deepStrictEqual(names(''), ['Zeta'], 'another catalogue');
});
