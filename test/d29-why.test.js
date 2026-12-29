'use strict';
// 3.2.0: "Why didn't this play?" — a person's own list of what didn't lately (Settings → Help), and an admin's way from a
// title's menu to the reports about it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const { UserData } = require('../lib/userdata');
const { ErrorReports } = require('../lib/errors');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'd29why-'));
const REFUSED = 'The provider refused this stream (403).';

test('what didn’t play is kept by title, the latest first, for that profile alone, and never sent with the rest at the start', () => {
  const u = new UserData(tmp());
  for (let i = 0; i < 12; i++) u.didntPlay('ann', { k: 'k' + i, t: 'movie', n: 'Film ' + i, why: 'slow', alt: 0 });
  u.didntPlay('ann', { k: 'k9', t: 'movie', n: 'Film 9', why: 'gone' });
  const l = u.failed('ann');
  assert.strictEqual(l.length, 8);
  assert.deepStrictEqual([l[0].k, l[0].why, l[0].c, l[1].k], ['k9', 'gone', 2, 'k11'], 'the same again: once, at the top, with why it is now');
  assert.strictEqual(u.failed('ben').length, 0);
  assert.ok(!JSON.stringify(u.snapshot('ann')).includes('Film 9'));
  l[1].at -= 20 * 86400e3;
  assert.ok(!u.failed('ann').some((x) => x.k === 'k11'), 'not for ever');
});
test('it plays after all, is reported, goes with the history, moves with a new key; nothing while the history is paused', () => {
  const u = new UserData(tmp()), add = (k, sk) => u.didntPlay('ann', { k, sk, t: sk ? 'episode' : 'movie', n: k, why: 'play' });
  add('a'); add('b'); add('e1', 'show');
  u.failedNow('ann', 'a', 'ok'); u.failedNow('ann', 'b', 'told'); u.failedNow('ann', 'nope', 'ok');
  const of = (k) => u.failed('ann').find((x) => x.k === k);
  assert.ok(of('a').ok && !of('a').told && of('b').told && !of('b').ok);
  u.failedNow('ann', 'b', 'ok', 'catchup'); assert.ok(!of('b').ok, 'a channel’s archive playing isn’t the channel playing');
  add('a'); assert.ok(!of('a').ok && of('a').c === 1, 'it doesn’t again: news');
  add('b'); assert.ok(of('b').told, 'still told');
  u.migrateKeys('ann', new Map([['a', 'a2'], ['show', 'show2']]));
  assert.ok(of('a2') && of('e1').sk === 'show2');
  u.clearHistory('ann', 'show2'); assert.ok(!of('e1') && of('b'));
  u.clearHistory('ann', 'b', true); assert.ok(of('b'), 'only its place was forgotten');
  u.clearHistory('ann', ''); assert.strictEqual(u.failed('ann').length, 0);
  u.setPrefs('ann', { historyPaused: true }); add('c'); assert.strictEqual(u.failed('ann').length, 0);
});

const reports = () => { const e = new ErrorReports({ dataDir: tmp() }); e.setBundle('v1', [{ file: 'a.js', text: 'x' }]); e.sourceOf = () => ({ id: 'l1', name: 'One' }); e.titleOf = (k) => (k === 'ep' ? { n: 'A Show S1:E2', sk: 'show' } : { n: k }); return e; };
const rep = (k, o = {}) => ({ kind: 'playback', message: REFUSED, v: 'v1', extra: { item: { k, t: 'movie', n: 'Film ' + k } }, ...o });
test('the reports about a title: also in a provider’s one report of many, and of a series by its episodes', () => {
  const e = reports();
  for (let i = 0; i < 9; i++) e.add(rep('f' + i), {});
  e.add(rep('ep'), {});
  assert.strictEqual(e.list().length, 1, 'one provider’s refusals are one report');
  assert.deepStrictEqual([e.whyNot('f0').n, e.whyNot('ep').n, e.whyNot('show').n, e.whyNot('other').n, e.whyNot('').n, e.whyNot('constructor').n], [1, 1, 1, 0, 0, 0]);
  e.add({ kind: 'slow', message: 'Slow to start (x)', v: 'v1', extra: { item: { k: 's' } } }, {});
  e.add({ kind: 'user', message: 'Wrong subtitles — S', v: 'v1', extra: { choice: 'subs', item: { k: 's' } } }, {});
  assert.deepStrictEqual([e.whyNot('s').n, e.about('s').length], [0, 2], 'it did play: nothing in its menu');
  e.add({ kind: 'user', message: 'Won’t play — S', v: 'v1', extra: { choice: 'play', item: { k: 's' } } }, {});
  assert.strictEqual(e.whyNot('s').n, 1);
  e.setStatus(e.about('f0')[0].id, 'fixed'); assert.strictEqual(e.whyNot('f0').n, 0, 'only open ones');
  for (let i = 0; i < 90; i++) e.add(rep('g' + i, { v: 'v2' }), {});
  assert.ok(Object.keys(e.about('g89')[0].keys).length <= 60 && e.whyNot('g89').n === 1, 'the latest ones, not without end');
});
test('the routes: about a title only for who looks after the server; a person’s own report is noted as told', async () => {
  const e = reports(), R = {}, told = [];
  e.onUser = (p, k) => told.push([p.id, k]);
  e.install({ route: (m, p, fn) => { R[m + ' ' + p] = fn; }, requireAdmin: (c) => { if (!c.ok) throw new Error('no'); }, readBody: async (req) => Buffer.from(JSON.stringify(req.b)), HttpError: Error, clientIp: () => '' });
  e.add(rep('f1'), {}); e.add({ kind: 'error', message: 'x is not a function', v: 'v1' }, {});
  const ok = { ok: true, profile: { id: 'p' } }, q = new URLSearchParams({ k: 'f1' });
  e.add(rep('f3', { message: 'The provider’s server had a problem (503).' }), {});
  assert.throws(() => R['GET /api/admin/errors/:id']({}, null, { id: 'about' }, q, {}));
  assert.strictEqual(R['GET /api/admin/errors/:id']({}, null, { id: 'about' }, q, ok).n, 1);
  const some = R['GET /api/admin/errors']({}, null, {}, q, ok), all = R['GET /api/admin/errors']({}, null, {}, new URLSearchParams(), ok);
  assert.deepStrictEqual([some.issues[0].cause, all.issues.find((x) => x.kind === 'playback').cause], ['refused', 'down'], 'why this one didn’t, not the last one its provider was asked for');
  assert.deepStrictEqual([some.issues.length, some.about.n, all.issues.length, all.about, all.issues.some((x) => x.keys)], [1, 'f1', 2, undefined, false]);
  await R['POST /api/client-errors']({ b: { reports: [{ kind: 'user', message: 'Won’t play', extra: { choice: 'play', item: { k: 'f1' } } }, rep('f2')] } }, null, {}, null, { profile: { id: 'ann', name: 'Ann' } });
  assert.deepStrictEqual(told, [['ann', 'f1']]);
});

/** problem.js with as little of the app round it as it needs. */
function client(o = {}) {
  const asked = [], went = [], menus = [];
  const el = (row) => ({ _a: {}, innerHTML: '', setAttribute(k, v) { this._a[k] = v; }, getAttribute(k) { return this._a[k] || ''; }, parentNode: row, contains: () => false });
  const row = { hidden: false }, place = el(row);
  const V = {
    t: (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (v && k in v ? v[k] : m)), tn: (n, a, b) => (n === 1 ? a : b).replace('{n}', n), esc: (s) => String(s).replace(/</g, '&lt;'), icon: () => '', fmtAgo: () => 'just now', epLabel: (x) => (x.s != null ? 'S' + x.s + ':E' + x.e : ''),
    entry: (k) => (o.known || {})[k] || null, sourcesDialog() {}, canManage: () => !!o.admin, router: { go: (h) => went.push(h) }, closeMenus() {}, fail() {},
    itemMenu: () => { menus.push({ offsetTop: 100, offsetHeight: 200, style: {}, kids: [], appendChild(b) { this.kids.push(b); this.offsetHeight += 50; } }); },
    $: (s) => (s === '.popmenu' ? menus[menus.length - 1] || null : s === '[data-failed]' ? (o.noPlace ? null : place) : null), $$: () => [],
    api: (u) => { asked.push(u); return Promise.resolve(o.answer); },
  };
  const S = { profile: { id: 'ann' }, data: { history: [] } };
  const doc = { body: { contains: () => true }, createElement: () => ({ setAttribute() {} }), activeElement: null };
  vm.runInNewContext(read('web/js/problem.js'), { V, S, document: doc, window: { innerHeight: 800 }, setTimeout, encodeURIComponent });
  return { V, asked, went, menus, place, row };
}
const tick = () => new Promise((r) => setTimeout(r, 5));
test('Help: each with why in plain words and what can be done; nothing at all when everything played', async () => {
  const list = [{ k: 'a', t: 'movie', n: 'A <Film>', at: 1, why: 'refused', here: true }, { k: 'b', t: 'episode', sk: 's', n: 'x', show: 'A Show', s: 1, e: 2, at: 1, why: 'slow', here: true, told: true }, { k: 'c', t: 'live', n: 'Channel', at: 1, why: 'gone', here: true, ok: 5 }, { k: 'd', t: 'movie', n: 'Gone', at: 1, why: 'gone', here: false }, { k: 'e', t: 'catchup', n: 'News', at: 1, why: 'constructor', here: true }];
  const a = client({ answer: { list }, known: { a: { k: 'a', t: 'movie', a: [{}] } } });
  assert.strictEqual(a.asked.length, 0, 'nothing is asked when the app starts');
  a.V.failedFill({}); assert.strictEqual(a.row.hidden, true, 'no empty box while it’s asked');
  await tick();
  const [one, two, three, four, five] = a.place.innerHTML.split('class="st-ft"').slice(1);
  assert.ok(/A &lt;Film>/.test(one) && /It was refused/.test(one) && /data-fa="play"/.test(one) && /data-fa="copy"/.test(one) && /data-fa="tell"/.test(one));
  assert.ok(/A Show · S1:E2/.test(two) && /too long/.test(two) && /The admin has been told/.test(two) && !/data-fa="tell"/.test(two));
  assert.ok(/It has worked since/.test(three) && !/data-fa="tell"|isn’t there any more/.test(three));
  assert.ok(/It isn’t here any more/.test(four) && !/data-fa="play"/.test(four));
  assert.ok(/It didn’t start/.test(five) && /data-fa="guide"/.test(five));
  assert.ok(!/provider|admin\/errors/i.test(a.place.innerHTML) && a.row.hidden === false);
  const none = client({ answer: { list: [] } }); none.V.failedFill({}); await tick();
  assert.deepStrictEqual([none.place.innerHTML, none.row.hidden], ['', true]);
  none.V.failedFill({}, true); await tick(); assert.ok(/Everything has played/.test(none.place.innerHTML) && !none.row.hidden, 'looked for: an answer');
  const other = client({ noPlace: true }); other.V.failedFill({}); assert.strictEqual(other.asked.length, 0, 'another part of Settings asks nothing');
});
test('the admin sees which list and goes to the reports', async () => {
  const a = client({ admin: true, answer: { list: [{ k: 'a|1', t: 'movie', n: 'A', at: 1, why: 'down', here: true, from: 'One', reports: 2 }] } });
  a.V.failedFill({}); await tick();
  assert.ok(/ · One/.test(a.place.innerHTML) && a.place.innerHTML.includes('#/admin/errors?k=a%7C1') && !/data-fa="tell"/.test(a.place.innerHTML));
});
test('a title’s menu: the line for the admin alone, when there are reports, last, and on the screen', async () => {
  const it = { k: 'a', t: 'movie' }, low = { getBoundingClientRect: () => ({ top: 60 }) };
  const no = client({ answer: { n: 3 } }); no.V.itemMenu(low, it); await tick(); assert.strictEqual(no.asked.length, 0);
  const none = client({ admin: true, answer: { n: 0 } }); none.V.itemMenu(low, it); await tick();
  assert.deepStrictEqual([none.asked, none.menus[0].kids.length], [['/api/admin/errors/about?k=a'], 0]);
  const yes = client({ admin: true, answer: { n: 2, last: 1 } }); yes.V.itemMenu(low, it); await tick();
  const m = yes.menus[0]; assert.ok(/Why didn’t this play\?/.test(m.kids[0].innerHTML) && /2 reports/.test(m.kids[0].innerHTML) && !m.style.top, 'there’s room: it stays where it is');
  m.kids[0].onclick({ stopPropagation() {} }); assert.deepStrictEqual(yes.went, ['#/admin/errors?k=a']);
  yes.V.itemMenu({ getBoundingClientRect: () => ({ top: 400 }) }, { k: 'x', t: 'catchup', catchupOf: 'ch' }); await tick();
  assert.deepStrictEqual([yes.asked[1], yes.menus[1].style.top], ['/api/admin/errors/about?k=ch', '50px'], 'above what it was opened from: up, not over it');
});
test('two titles that don’t play for the same reason are both reported; one of them again and again isn’t, nor a whole list of channels', async () => {
  const sent = [], el = () => ({ addEventListener() {}, getAttribute: () => null, querySelectorAll: () => [], body: null });
  const w = { console: { warn() {}, error() {} }, document: Object.assign(el(), { documentElement: el(), visibilityState: 'visible' }), navigator: { userAgent: 'x', onLine: true }, location: { hash: '', origin: 'https://x', protocol: 'https:' }, screen: {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, setTimeout: (f, ms) => setTimeout(f, Math.min(ms || 0, 2)), clearTimeout, setInterval: () => 0, addEventListener() {}, innerWidth: 1, innerHeight: 1, Promise, Intl, fetch: async (u, o) => { sent.push(...JSON.parse(o.body).reports); return { status: 200 }; } };
  w.window = w; vm.createContext(w); vm.runInContext(read('web/js/errors.js'), w);
  const go = (k) => w.V.reportError('playback', { message: REFUSED }, { item: { k, n: k } });
  for (const k of ['a', 'b', 'a', 'b', 'b']) go(k);
  for (let i = 0; i < 100 && sent.length < 2; i++) await tick();
  await tick(); await tick();
  assert.deepStrictEqual(sent.map((r) => r.extra.item.k), ['a', 'b']);
  for (let i = 0; i < 30; i++) go('c' + i);
  for (let i = 0; i < 40; i++) await tick();
  assert.strictEqual(sent.length, 11);
});
test('on a real server: a channel fails for one person; it’s theirs alone to see, the admin’s with where it came from, and gone from it once it plays', { timeout: 120000 }, async () => {
  const http = require('http'), { spawn } = require('child_process'), dir = tmp(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const data = { '': { user_info: { auth: 1, status: 'Active' }, server_info: { timezone: 'UTC' } }, get_live_categories: [{ category_id: '1', category_name: 'News' }], get_live_streams: [{ stream_id: 7, name: 'Harbor News', category_id: '1' }, { stream_id: 8, name: 'Harbor Sports', category_id: '1' }] };
  const panel = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(data[new URL(q.url, 'http://x').searchParams.get('action') || ''] || [])); }).listen(0, '127.0.0.1');
  await new Promise((r) => panel.once('listening', r));
  const probe = http.createServer().listen(0, '127.0.0.1'); await new Promise((r) => probe.once('listening', r));
  const port = probe.address().port; await new Promise((r) => probe.close(r));
  let out = '';
  const app = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir, NO_RESPAWN: '1', SITE_PASSWORD: 'pw-test' }, stdio: ['ignore', 'pipe', 'pipe'] });
  app.stdout.on('data', (d) => { out += d; }); app.stderr.on('data', (d) => { out += d; });
  const as = () => { let ck = {}; return async (m, u, b) => { const r = await fetch(`http://127.0.0.1:${port}${u}`, { method: m, headers: { 'X-App': '1', 'Content-Type': 'application/json', Cookie: Object.entries(ck).map((x) => x.join('=')).join('; ') }, body: b && JSON.stringify(b) }); for (const c of r.headers.getSetCookie()) { const [n, ...v] = c.split(';')[0].split('='); ck[n] = v.join('='); } const t = await r.text(); try { return { status: r.status, body: JSON.parse(t) }; } catch { return { status: r.status, body: t }; } }; };
  try {
    for (let i = 0; i < 600 && !/Ready/.test(out) && app.exitCode === null; i++) await wait(100);
    const adm = as(), ann = as();
    await adm('POST', '/api/login', { password: 'pw-test' }); await adm('POST', '/api/profiles', { name: 'Alex', pin: '4821' });
    await adm('POST', '/api/admin/lists', { type: 'xtream', name: 'Alpha', server: `http://127.0.0.1:${panel.address().port}`, username: 'u', password: 'p' });
    const p2 = (await adm('POST', '/api/profiles', { name: 'Ann' })).body;
    await ann('POST', '/api/login', { password: 'pw-test' }); assert.strictEqual((await ann('POST', `/api/profiles/${p2.id}/select`, {})).status, 200, out);
    let ch; for (let i = 0; i < 150 && !ch; i++) { const c = (await ann('GET', '/api/catalog')).body; ch = c.items && c.items.find((x) => /News/.test(x.n)); if (!ch) await wait(100); }
    const bad = { k: ch.k, alt: -1, failed: true, msg: REFUSED };
    await ann('POST', '/api/stats/play', { ...bad, backup: true });
    assert.deepStrictEqual((await ann('GET', '/api/me/failed')).body.list, [], 'one copy, with another still to try: nothing failed yet');
    await ann('POST', '/api/stats/play', bad);
    await ann('POST', '/api/client-errors', { reports: [{ kind: 'playback', message: REFUSED, extra: { item: { k: ch.k, t: 'live', n: ch.n } } }] });
    let l = (await ann('GET', '/api/me/failed')).body.list;
    assert.deepStrictEqual([l.length, l[0].n, l[0].why, l[0].here, l[0].from, l[0].reports, l[0].ok], [1, ch.n, 'refused', true, undefined, undefined, undefined]);
    assert.deepStrictEqual((await adm('GET', '/api/me/failed')).body.list, [], 'nobody else’s');
    assert.strictEqual((await ann('GET', '/api/admin/errors/about?k=' + ch.k)).status, 403);
    assert.strictEqual((await adm('GET', '/api/admin/errors/about?k=' + ch.k)).body.n, 1);
    await adm('POST', '/api/stats/play', { ...bad, msg: 'Something', started: true });
    l = (await adm('GET', '/api/me/failed')).body.list;
    assert.deepStrictEqual([l[0].why, l[0].from, l[0].reports], ['stop', 'Alpha', 1]);
    await adm('POST', '/api/stats/play', { k: ch.k, alt: -1, route: 'native', ms: 900 });
    assert.ok((await ann('GET', '/api/me/failed')).body.list[0].ok, 'a channel that has played for somebody works again');
  } finally { app.kill(); panel.close(); }
});
