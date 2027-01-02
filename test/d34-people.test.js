// 3.4.0: the people in the app and what they may do — more time with a grown-up's PIN on the child's own screen, PINs,
// what an age limit does with titles nobody has rated, a watch party that goes on to something a child may not have.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'd34p-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const web = (f) => fs.readFileSync(path.join(ROOT, 'web', 'js', f), 'utf8');
const slice = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, a); const j = s.indexOf(b, i); assert.ok(j > i, b); return s.slice(i, j); };
const plain = (x) => JSON.parse(JSON.stringify(x));
const { Accounts, deviceName } = require('../lib/accounts');

/** A household: Alex the admin (4821), Kim a manager (1357), Jo a grown-up with no PIN, Robin a child. */
function household() {
  const acc = new Accounts(tmp(), { defaultPassword: 'pw-test' });
  const mk = (f) => acc.create(f, null, {});
  const p = { alex: mk({ name: 'Alex', pin: '4821' }), kim: mk({ name: 'Kim', pin: '1357' }), jo: mk({ name: 'Jo' }), robin: mk({ name: 'Robin', kids: true }) };
  acc.update(p.kim.id, { manager: true }, { byAdmin: true });
  const device = () => acc.sessionOf(acc.newSession('10.0.0.5', 'TV'));
  return { acc, p, device };
}

// ------------------------------------------------------------ more time, on the child's own screen
/** lib/routes-p11.js without a server: ask(profile, session, body), and what the live connections were told. */
function screenTime(acc, over = {}) {
  const routes = new Map(), told = [];
  const { HttpError, readJSON } = { HttpError: require('../lib/util').HttpError, readJSON: async (req) => req.body };
  const need = (ctx) => ctx.profile;
  const hub = { conns: new Set(), toProfile: (pid, ev, d) => told.push([pid, d]), send() {} };
  const p11 = require('../lib/routes-p11')({ route: (m, p, h) => routes.set(m + ' ' + p, h), routes: over.routes || [], requireProfile: need, requireAdmin: need, readJSON, HttpError, D: tmp(), accounts: acc, hub: Object.assign(hub, over.hub), media: { sessions: new Map() }, asked: over.asked });
  const at = (k) => (prof, sess, body, p = {}) => routes.get(k)({ body }, {}, p, new URLSearchParams(), { profile: prof, sess });
  return { p11, st: p11.screenTime, told, ask: at('POST /api/screentime/ask'), grant: at('POST /api/admin/screentime/:pid/grant') };
}

test('a grown-up beside the child says yes with their PIN: the time is there at once, and what was asked is answered', async () => {
  const { acc, p, device } = household(), T = screenTime(acc), tv = device();
  T.st.setRule(p.robin.id, { mode: 'same', same: { limit: 0 } });
  await T.ask(p.robin, tv, { minutes: 15 });
  assert.strictEqual(T.st.pending().length, 1);
  await assert.rejects(T.ask(p.robin, tv, { minutes: 30, pin: '0000' }), (e) => e.status === 403);
  assert.ok(T.st.state(p.robin.id).blocked, 'not with a wrong one');
  T.told.length = 0;
  const s = await T.ask(p.robin, tv, { minutes: 30, pin: '4821' });
  assert.deepStrictEqual([s.blocked, s.left], [false, 30]);
  assert.strictEqual(T.st.pending().length, 0);
  assert.ok(T.told.some(([pid, d]) => pid === p.robin.id && d.granted === 30), 'the child’s other screens hear it');
  assert.ok(T.told.some(([pid, d]) => pid === p.alex.id && d.answered), 'the pop-up on the admin’s phone goes');
  // A manager's PIN is a grown-up's too; not one of a profile that may not decide, nor none at all.
  T.st.stop(p.robin.id);
  assert.strictEqual((await T.ask(p.robin, tv, { minutes: 15, pin: '1357' })).left, 15);
  acc.update(p.jo.id, { pin: '9753' }, { byAdmin: true });
  await assert.rejects(T.ask(p.robin, tv, { minutes: 60, pin: '9753' }), (e) => e.status === 403);
  // A manager with limits of their own can't say yes to themselves.
  T.st.setRule(p.kim.id, { mode: 'same', same: { limit: 0 } });
  await assert.rejects(T.ask(p.kim, tv, { minutes: 60, pin: '1357' }), (e) => e.status === 403);
});

test('guessing there is guessing the PIN: the same count and the same wait as on "Who’s watching?"', async () => {
  const { acc, p, device } = household(), T = screenTime(acc), tv = device();
  T.st.setRule(p.robin.id, { mode: 'same', same: { limit: 0 } });
  for (const pin of ['1111', '2222', '3333']) await assert.rejects(T.ask(p.robin, tv, { pin }), (e) => e.status === 403);
  for (const pin of ['4444', '5555']) assert.throws(() => acc.select(tv, p.alex.id, pin), (e) => e.status === 403);
  // (Five on this device: closed for the admin's, also with the right one.)
  assert.throws(() => acc.select(tv, p.alex.id, '4821'), (e) => e.status === 429);
  await assert.rejects(T.ask(p.robin, tv, { pin: '4821' }), (e) => e.status === 429 && /Too many wrong PINs/.test(e.message), 'it says to wait, not that it is wrong');
  assert.ok(T.st.state(p.robin.id).blocked);
  // (That one counted for the manager's as well: theirs closes at five too.)
  await assert.rejects(T.ask(p.robin, tv, { pin: '6666' }), (e) => e.status === 429);
  await assert.rejects(T.ask(p.robin, tv, { pin: '1357' }), (e) => e.status === 429);
  assert.ok(T.st.state(p.robin.id).blocked);
  // Another device of the house isn't locked for it.
  assert.ok(acc.select(device(), p.alex.id, '4821'));
});

test('time is up just before the end: seen to its end, when the parent allows it — once a day, and not more than so much', async () => {
  const { ScreenTime, cleanRule } = require('../lib/screentime');
  let now = Date.parse('2026-11-02T10:00:00Z');
  const st = new ScreenTime(tmp(), { now: () => now, tzDefault: () => 'UTC' }), day = { limit: 2, from: '07:00', to: '20:00' };
  assert.ok(!('finish' in cleanRule({ mode: 'same', same: day })), 'off unless it’s chosen');
  st.setRule('kid', { mode: 'same', same: day });
  assert.strictEqual(st.finish('kid', 5), 0);
  st.setRule('kid', { mode: 'same', same: day, finish: 10 });
  const ask = st.ask('kid', 30, '');
  assert.strictEqual(st.state('kid').finish, 10);
  assert.strictEqual(st.finish('kid', 2), 0, 'it ends in time');
  assert.strictEqual(st.finish('kid', 40), 0, 'a whole film more isn’t its end');
  assert.strictEqual(st.finish('kid', 8.2), 7);
  assert.deepStrictEqual([st.state('kid').left, st.state('kid').finish, ask.status], [9, undefined, 'pending'], 'and the parent is still asked what was asked');
  assert.strictEqual(st.finish('kid', 15), 0, 'not twice');
  // The next day again; at bedtime too; never after "no more today".
  now = Date.parse('2026-11-03T19:59:00Z');
  st.setRule('kid', { mode: 'same', same: { limit: null, to: '20:00' }, finish: 10 });
  assert.strictEqual(st.finish('kid', 6), 5);
  assert.strictEqual(st.state('kid').left, 6);
  now = Date.parse('2026-11-04T10:00:00Z');
  st.stop('kid'); st.grant('kid', 1);
  assert.strictEqual(st.finish('kid', 6), 0);
  // The player asks by itself, when there's so little left: what remains of the film, in minutes.
  const sent = (left, over) => {
    const P = page({ pins: [], api: (u, b) => Promise.resolve(b ? { ...left30, given: 3 } : left30) });
    P.V.watch.it = { k: 'pond', t: 'episode' }; P.V.player = { vod: true, duration: 1500, position: 1500 - 250, video: { playbackRate: 1 }, ...over };
    P.hear({ ...left30, left, finish: 5 });
    return plain(P.L.sent.filter((x) => /finish/.test(x[0])).map((x) => x[1].minutes));
  };
  assert.deepStrictEqual([sent(2), sent(20), sent(2, { position: 100 }), sent(2, { vod: false })], [[5], [], [], []]);
  // It ends with a minute left: that's all for today, not the next one begun and cut off.
  const P = page({ pins: [], api: () => Promise.resolve(left30) });
  P.V.watch.it = { k: 'pond', t: 'episode' };
  P.hear({ ...left30, left: 5 });
  assert.strictEqual(P.V.screenTime.thatsIt(), false);
  P.hear({ ...left30, left: 1 });
  assert.ok(P.V.screenTime.thatsIt());
  assert.strictEqual(P.V.watch.it, null);
  assert.match(P.L.dialog.body, /That’s all for today/);
});

test('asked while no app is open: a webhook hears it, and an automation can answer', async () => {
  const { acc, p, device } = household(), heard = [];
  const T = screenTime(acc, { asked: (prof, r) => heard.push([prof.name, r.minutes, r.note]) });
  T.st.setRule(p.robin.id, { mode: 'same', same: { limit: 0 } });
  await T.ask(p.robin, device(), { minutes: 15, note: 'the end of this one' });
  await T.ask(p.robin, device(), { minutes: 15 });
  assert.deepStrictEqual(heard, [['Robin', 15, 'the end of this one']], 'once, however often it’s pressed');
  const { Webhooks } = require('../lib/webhooks');
  const posts = [], h = new Webhooks(tmp(), { fetch: async (u, o) => { posts.push(JSON.parse(o.body)); return { status: 204, headers: { get: () => null } }; } });
  h.store.data.hooks.push({ id: 'd', name: 'D', url: 'https://discord.com/api/webhooks/1/x', secret: 's', events: ['screentime.asked'], enabled: true });
  assert.strictEqual(h.emit('screentime.asked', { profile: 'Robin', minutes: 15 }), 1);
  await wait(20);
  assert.match(posts[0].content, /Robin.*15 min/);
  const api = T.p11.api, robin = () => api.list().find((x) => x.profile === 'Robin');
  assert.deepStrictEqual([robin().over, robin().asked, api.list().some((x) => x.profile === 'Alex')], [true, 15, false], 'not the admin, who has none');
  T.told.length = 0;
  assert.deepStrictEqual((({ over, left, asked }) => [over, left, asked])(api.change({ profile: 'robin', minutes: 20 })), [false, 20, null]);
  assert.ok(T.told.some(([pid, d]) => pid === p.alex.id && d.answered), 'the admin’s pop-up of it goes');
  assert.ok(api.change({ profile: p.robin.id, stop: true }).over);
  assert.throws(() => api.change({ profile: 'Nobody', minutes: 5 }), (e) => e.status === 404);
  assert.throws(() => api.change({ profile: 'Alex', minutes: 5 }), (e) => e.status === 400);
  // (A key made for one profile: only that one.)
  assert.deepStrictEqual(api.list(p.jo).map((x) => x.profile), ['Jo']);
  assert.strictEqual(api.change({ profile: 'Jo', minutes: 5 }, p.robin).profile, 'Robin');
});

test('a device whose live connection doesn’t get through: what it watches is counted all the same', async () => {
  const { acc, p } = household(), conns = new Set();
  const watch = { method: 'POST', re: /^\/api\/stats\/watch$/, handler: async () => ({ ok: true }) };
  const T = screenTime(acc, { routes: [watch], hub: { conns, conn: (id) => [...conns].find((c) => c.id === id) } });
  await watch.handler({}, {}, {}, null, { profile: p.robin, conn: '' });
  assert.deepStrictEqual([...T.p11.watchingNow(Date.now())], [p.robin.id]);
  assert.deepStrictEqual([...T.p11.watchingNow(Date.now() + 120e3)], [], 'and not for long after it stopped');
  // One that is connected says itself what it plays: its last report, as it stops, isn't another minute and a half.
  conns.add({ id: 'c1', pid: p.jo.id, playing: null });
  await watch.handler({}, {}, {}, null, { profile: p.jo, conn: 'c1' });
  assert.deepStrictEqual([...T.p11.watchingNow(Date.now())], []);
});

test('a child’s Chromecast, and a film of theirs in another app: counted, and ended when time is up', () => {
  const { EventEmitter } = require('events');
  const { acc, p } = household(), T = screenTime(acc), now = Date.now();
  T.st.setRule(p.robin.id, { mode: 'same', same: { limit: 30 } });
  const answer = () => Object.assign(new EventEmitter(), { socket: { bytesWritten: 10 }, destroy() { this.cut = true; this.emit('close'); } });
  const film = answer(), watching = (t) => [...T.p11.watchingNow(t)];
  assert.strictEqual(T.p11.signed(p.robin.id, film, true), '');
  assert.deepStrictEqual(watching(now), [p.robin.id]);
  assert.deepStrictEqual(watching(now + 200e3), [], 'paused: nothing more is read');
  film.socket.bytesWritten = 5000;
  assert.deepStrictEqual(watching(now + 300e3), [p.robin.id]);
  // A TV's own player says itself what it plays: not counted twice over, but ended too.
  assert.strictEqual(T.p11.signed(p.jo.id, answer(), false), '');
  assert.deepStrictEqual(watching(now + 300e3).includes(p.jo.id), false);
  T.st.stop(p.robin.id);
  film.socket.bytesWritten = 9000;
  T.p11.tick();
  assert.ok(film.cut);
  assert.match(T.p11.signed(p.robin.id, answer(), true), /That’s all for today/);
  assert.strictEqual(T.p11.signed(p.alex.id, answer(), true), '', 'the admin has no limits');
});

// ------------------------------------------------------------ the parental lock
test('locked since this page loaded its list: the PIN is asked for, and it plays; put off, the player goes', async () => {
  const pad = [], played = [], on = {};
  const it = { k: 'cellar', n: 'Night of the Cellar', t: 'movie' };
  const V = { t: (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (v ? v[k] : m)), on: (n, f) => { on[n] = f; }, emit() {}, toast: (m) => pad.push('said: ' + m), unit: (x) => x, entry: () => null, closePlayer: () => played.push('closed'), fail: (e) => { throw e; }, epg: { inject() {} },
    play: (x, o) => played.push([x.k, o && o.startAt]), playCatchup() {}, pinPad: (p, error, o) => { pad.push([error || '', o.title]); return Promise.resolve(V.pins.shift()); }, pins: ['0000', '2468'],
    api: (u, o) => (/unlock/.test(u) ? (o.body.pin === '2468' ? Promise.resolve({ until: Date.now() + 1000, now: Date.now() }) : Promise.reject(Object.assign(new Error('That PIN isn’t right.'), { status: 403 }))) : Promise.resolve({ items: [] })) };
  const S = { profile: { id: 'dad' }, settings: { parentalPin: true }, items: [] };
  vm.runInNewContext(web('parental.js'), { V, S, Date, Promise, Math, encodeURIComponent, setTimeout: () => 0, clearTimeout() {}, location: { hash: '' } });
  // (A TV: its list said nothing of a lock; the address it asks for does — web/js/store.js.)
  const say = slice(web('store.js'), 'V.fetchAddresses = function', '\n};') + '\n};';
  const c = { V: { api: () => Promise.resolve({ items: [{ k: 'cellar', lk: 1 }] }), entry: () => it }, encodeURIComponent };
  vm.runInNewContext(say, c);
  await c.V.fetchAddresses(['cellar']);
  assert.strictEqual(it.lk, 1);
  V.play(it, { _addr: true, startAt: 40 });
  await wait(20);
  assert.deepStrictEqual(pad, [['', 'Parental PIN'], ['That PIN isn’t right.', 'Parental PIN']]);
  assert.deepStrictEqual(played, [['cellar', 40]]);
  // The server was restarted, and knows of no PIN any more: again. And not now: back to the page.
  V.pins = [null]; played.length = 0;
  V.parental.again(it, { startAt: 60, _addr: true });
  await wait(20);
  assert.deepStrictEqual(played, ['closed']);
  // A child isn't asked for a PIN it can't have.
  S.profile.kids = true; pad.length = 0;
  V.play(it);
  await wait(5);
  assert.deepStrictEqual(pad, ['said: That’s locked.']);
});

/** web/js/screentime.js in a page of its own. */
function page(answers) {
  const on = {}, L = { toasts: [], played: [], sent: [], pads: [] };
  const el = () => ({ classList: { toggle() {}, contains: () => false, add() {} }, style: {}, dataset: { page: 'movies' }, setAttribute() {}, appendChild() {}, remove() {} });
  const V = {
    t: (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (v ? v[k] : m)), esc: (s) => String(s), icon: () => '', avatar: () => '', pref: () => true, ls: { session: () => [] },
    tn: (n, a, b) => (n === 1 ? a : b).replace('{n}', n),
    $: (q) => (q === '#view' ? null : null), $$: () => [], on: (n, f) => { (on[n] = on[n] || []).push(f); }, emit() {}, toast: (m, o) => L.toasts.push([m, o || {}]), fail: (e) => { throw e; },
    canManage: () => false, onAdmin() {}, adminTabs: {}, routes: { home() {}, trailers() { L.trailers = 1; } }, router: { go: (h) => { L.went = h; } }, playTrailer() { L.trailer = 1; },
    watch: { it: null }, closePlayer() { V.watch.it = null; }, play(it) { V.watch.it = it; L.played.push(it.k); },
    dialog: (o) => { L.dialog = o; return Promise.resolve(answers.dialog ? answers.dialog(o) : null); },
    pinPad: (p, error, o) => { L.pads.push([error || '', o.title]); return Promise.resolve(answers.pins.shift()); },
    api: (u, o) => { L.sent.push([u, o && o.body]); return answers.api(u, o && o.body); },
  };
  const S = { profile: { id: 'kid', avatar: 1 }, boot: { profiles: [{ id: 'a', admin: true, avatar: 2 }] } };
  const document = { body: el(), createElement: el, visibilityState: 'visible', addEventListener: (n, f) => { on['doc:' + n] = f; } }, clock = { off: 0 };
  const Now = class extends Date { static now() { return Date.now() + clock.off; } };
  vm.runInNewContext(web('screentime.js'), { V, S, document, location: { hash: '#/movies' }, Date: Now, Object, Math, Promise, JSON, String, setTimeout: (f) => f, clearTimeout() {}, setInterval() {}, Intl });
  return { V, S, L, clock, back: () => on['doc:visibilitychange'](), hear: (d) => on.screentime.forEach((f) => f(d)) };
}
const up = { limited: true, blocked: true, reason: 'limit', left: 0, allowance: 60, used: 60 }, left30 = { limited: true, blocked: false, reason: 'limit', left: 30, allowance: 90, used: 60 };

test('time is up in the middle of a film: a grown-up’s PIN there, and the film goes on by itself', async () => {
  const P = page({
    pins: ['9999', '4821'],
    dialog: (o) => (o.actions ? { pin: 30 } : null), // ("A grown-up is here", 30 minutes)
    api: (u, b) => (!b ? Promise.resolve(left30) : b.pin === '4821' ? Promise.resolve(left30) : Promise.reject(Object.assign(new Error('Wrong PIN.'), { status: 403 }))),
  });
  P.hear(left30); // (how it stood)
  P.V.play({ k: 'pond', n: 'The Pond' });
  P.hear({ ...up, stop: true });
  assert.strictEqual(P.V.watch.it, null, 'it stops');
  assert.ok(await P.V.screenTime.ask());
  assert.deepStrictEqual(P.L.pads.map((x) => x[0]), ['', 'Wrong PIN.'], 'a wrong one is said on the pad, and asked again');
  assert.deepStrictEqual(P.L.sent.filter((x) => x[1]).map((x) => plain(x[1])), [{ minutes: 30, pin: '9999' }, { minutes: 30, pin: '4821' }]);
  assert.deepStrictEqual(P.L.played, ['pond', 'pond'], 'and on with the film');
});

test('answered from the parent’s phone: "Resume" is a press away; and no trailers while time is up', () => {
  const P = page({ pins: [], api: () => Promise.resolve(left30) });
  P.hear(left30);
  P.V.play({ k: 'pond' });
  P.hear({ ...up, stop: true });
  P.V.playTrailer('x'); P.V.routes.trailers({}, {});
  assert.ok(!P.L.trailer && !P.L.trailers, 'nothing plays');
  P.hear({ ...left30, granted: 30 });
  const [msg, o] = P.L.toasts[P.L.toasts.length - 1];
  assert.match(msg, /30 min more today/);
  assert.strictEqual(o.action.label, 'Resume');
  o.action.fn();
  assert.deepStrictEqual(P.L.played, ['pond', 'pond']);
  P.V.playTrailer('x');
  assert.ok(P.L.trailer);
});

test('the tablet slept, and it is tomorrow: Play asks how things stand before it says that’s all', async () => {
  const P = page({ pins: [], api: () => Promise.resolve(P.now) });
  P.hear(left30); P.hear(up);
  P.now = up;
  P.V.play({ k: 'pond' });
  assert.deepStrictEqual([P.L.played, P.L.sent.length], [[], 0], 'just heard: said at once');
  P.clock.off = 10 * 3600e3; P.now = left30;
  P.V.play({ k: 'pond' });
  await wait(5);
  assert.deepStrictEqual(P.L.played, ['pond']);
  // Still over, or the server can't be asked: not for ever "asking".
  P.V.closePlayer(); P.hear(up); P.now = up; P.clock.off += 3600e3;
  P.V.play({ k: 'pond' });
  await wait(5);
  assert.deepStrictEqual(P.L.played, ['pond']);
  P.clock.off += 3600e3; P.L.sent.length = 0;
  P.back();
  assert.strictEqual(P.L.sent.length, 1, 'the page looked at again: asked');
});

// ------------------------------------------------------------ a PIN remembered where a child is
test('a grown-up’s PIN remembered on the child’s TV: the parent is told, and it can be asked for there again', async () => {
  const { acc, p, device } = household(), tv = device(), phone = device();
  acc.select(tv, p.alex.id, '4821', true); acc.select(phone, p.alex.id, '4821', true);
  assert.deepStrictEqual(acc.pinsKeptByKids(), [], 'nobody’s child is there');
  acc.select(tv, p.robin.id);
  assert.deepStrictEqual(acc.pinsKeptByKids().map((x) => [x.id, x.on, x.who]), [[tv.id, 'Robin', ['Alex']]]);
  acc.select(tv, p.alex.id);
  assert.deepStrictEqual(acc.pinsKeptByKids().map((x) => [x.on, x.who]), [['Robin', ['Alex']]], 'also while the parent’s is open there: the TV starts in it by itself');
  acc.select(tv, p.robin.id);
  const routes = new Map(), hub = { conns: [] };
  require('../lib/routes-p16')({ hub, route: (m, u, h) => routes.set(m + ' ' + u, h), requireAdmin() {}, readJSON: async (req) => req.body, HttpError: Error, catalog: () => ({ get: () => null }), overrides: { d: {} }, accounts: acc, userdata: { of: () => ({ data: {} }) }, settings: () => ({ guestProfile: true }) });
  hub.conns = [{ pid: p.robin.id, deviceName: 'TV', playing: { k: 'pond', n: 'The Pond' } }, { pid: p.robin.id, deviceName: 'Tablet', playing: null }, { pid: p.jo.id, deviceName: 'PC', playing: { k: 'x' } }];
  const seen = routes.get('GET /api/admin/children')({}, {}, {}, null, {});
  assert.deepStrictEqual(seen.children[0].now, [{ k: 'pond', n: 'The Pond', on: 'TV' }], 'and what is on there now');
  assert.deepStrictEqual([seen.kept.length, seen.open, seen.guest], [1, ['Jo'], true], 'and the other ways around it: no PIN, a Guest without limits');
  await routes.get('POST /api/admin/children/askpin')({ body: { id: tv.id } }, {}, {}, null, {});
  assert.deepStrictEqual(acc.pinsKeptByKids(), []);
  assert.throws(() => acc.select(tv, p.alex.id), (e) => e.status === 401, 'asked for there');
  assert.ok(acc.select(phone, p.alex.id), 'not on the phone');
  // (Entered there without "remember": half an hour, and nothing to say of it.)
  acc.select(tv, p.alex.id, '4821', false); acc.select(tv, p.robin.id);
  assert.deepStrictEqual(acc.pinsKeptByKids(), []);
  // The box under the number pad: ticked as before, but not by itself where a child has been.
  const kept = (ls) => { const c = { V: { ls: { get: (k, d) => (k in ls ? ls[k] : d) } } }; vm.runInNewContext(slice(web('profiles.js'), 'V.pinKept = ', '\n'), c); return c.V.pinKept(); };
  assert.deepStrictEqual([kept({}), kept({ kidUsed: true }), kept({ kidUsed: true, pinRemember: true }), kept({ pinRemember: false })], [true, false, true, false]);
});

// ------------------------------------------------------------ a forgotten PIN
test('the admin’s PIN, forgotten: a new one where the server runs', () => {
  const dir = tmp(), acc = new Accounts(dir, { defaultPassword: 'pw-test' });
  const a = acc.create({ name: 'Alex', pin: '4821' }, null, {});
  acc.store.flush(true);
  const run = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'server.js'), ...args], { env: { ...process.env, PORT: '1', HOST: '127.0.0.1', DATA_DIR: dir, SITE_PASSWORD: 'pw-test' }, encoding: 'utf8', timeout: 60000 });
  assert.match(run('--set-pin', '12').stderr, /4 to 8 digits/);
  const r = run('--set-pin', '9753');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /Alex/);
  const now = new Accounts(dir, { defaultPassword: 'pw-test' }), s = now.sessionOf(now.newSession('10.0.0.5', ''));
  assert.throws(() => now.select(s, a.id, '4821'), (e) => e.status === 403);
  assert.ok(now.select(s, a.id, '9753').admin);
});

// ------------------------------------------------------------ an age limit, and titles nobody has rated
test('an age limit on an ordinary profile: horror nobody has rated isn’t let through; the rest only if the parent wants it', () => {
  const { Catalog } = require('../lib/catalog');
  const c = Object.create(Catalog.prototype);
  c.getSettings = () => ({ defaultLangs: [] }); c.overrides = null;
  const sees = (r, it) => c.filterFor({ id: 'x', langs: [], restrictions: { types: [], blockedGroups: [], ...r } }).test({ t: 'movie', g: 'Films', lg: [], ...it });
  const horror = { gn: ['Horror'] }, crime = { gn: ['Crime', 'Drama'] }, story = { gn: ['Drama'] }, none = {};
  for (const maxCert of ['0', '1']) assert.deepStrictEqual([horror, crime, story, none].map((x) => sees({ maxCert }, x)), [false, false, true, true], 'children’s limit ' + maxCert);
  assert.deepStrictEqual([horror, crime, story].map((x) => sees({ maxCert: '2' }, x)), [false, true, true], 'teenagers');
  for (const maxCert of ['', '3']) assert.ok(sees({ maxCert }, horror), 'no limit, or a grown-up’s: as before');
  assert.ok(sees({ maxCert: '1' }, { ...horror, c: 'PG' }), 'a rating is what counts');
  assert.ok(sees({ maxCert: '1' }, { gn: ['Crime', 'Animation', 'Family'] }));
  assert.ok(sees({ maxCert: '1' }, { t: 'live', gn: undefined }), 'channels have none');
  // Said so by the parent: none without a rating at all.
  assert.deepStrictEqual([story, none, { c: 'NR' }, { c: 'PG' }, { t: 'live' }].map((x) => sees({ maxCert: '1', onlyRated: true }, x)), [false, false, false, true, true]);
  assert.notStrictEqual(c.filterFor({ restrictions: { maxCert: '1', onlyRated: true } }).sig, c.filterFor({ restrictions: { maxCert: '1' } }).sig, 'its devices fetch the list again');
  // Kept with the profile.
  const { acc, p } = household();
  acc.update(p.jo.id, { restrictions: { maxCert: '1', onlyRated: true } }, { byAdmin: true });
  assert.strictEqual(p.jo.restrictions.onlyRated, true);
});

// ------------------------------------------------------------ a watch party that goes on to something else
test('a party goes on to a film a child may not have: the child’s devices aren’t sent its name or picture', () => {
  const { Social } = require('../lib/social');
  const sent = [];
  const people = [{ id: 'mum', name: 'Mum' }, { id: 'dad', name: 'Dad' }, { id: 'kid', name: 'Robin', kids: true }, { id: 'kid2', name: 'Max', kids: true }];
  const so = new Social(tmp(), { hub: { toProfiles: (ids, ev, d) => ids.forEach((id) => sent.push([id, d])), toProfile() {}, online: () => [] }, accounts: { profiles: people, profile: (id) => people.find((x) => x.id === id) } });
  so.canSee = (pid, x) => !/^kid/.test(pid) || x.k !== 'cellar';
  const p = so.createParty('mum', { k: 'pond', n: 'The Pond', i: '/pond.jpg', invite: ['dad', 'kid', 'kid2'] });
  so.joinParty('dad', p.id); so.joinParty('kid', p.id);
  sent.length = 0;
  so.partyState('mum', p.id, { k: 'cellar', n: 'Night of the Cellar', i: '/cellar.jpg', playing: true });
  const to = (id) => sent.filter((x) => x[0] === id).map((x) => x[1]);
  assert.strictEqual(to('dad')[0].n, 'Night of the Cellar');
  assert.strictEqual(to('kid').length, 1, 'their page hears that it moved on (and leaves: web/js/social.js)');
  assert.doesNotMatch(JSON.stringify([to('kid'), so.partyView(so.party(p.id), 'kid'), so.partiesFor('kid')]), /Cellar|cellar\.jpg/);
  assert.deepStrictEqual(so.partiesFor('kid2'), [], 'asked, and not in it: nothing to join any more');
  so.partyState('mum', p.id, { k: 'pond', n: 'The Pond', i: '/pond.jpg', playing: true });
  assert.strictEqual(so.partiesFor('kid2')[0].n, 'The Pond');
});

// ------------------------------------------------------------ without the server
test('without the server, on a tablet last used by a child: its own downloads, the others’ behind a grown-up’s sum', () => {
  const list = [{ k: 'pond', pid: 'kid' }, { k: 'cellar', pid: 'dad' }, { k: 'old', pid: 'dad', gone: true }];
  const code = slice(web('downloads.js'), '  // (3.4.0: without the server nobody is asked', '  var seen = function (r)');
  const at = (kidHere, offline, everyone) => { const c = { V: { ls: { get: () => kidHere }, downloads: { list: () => list, everyone } }, S: { profile: offline ? { id: '' } : { id: 'dad' } }, offline }; vm.runInNewContext(code + '; out = [mine().map(function (r) { return r.k; }).join(), hidden()]', c); return plain(c.out); };
  assert.deepStrictEqual(at('kid', true), ['pond', 1]);
  assert.deepStrictEqual(at('kid', true, true), ['pond,cellar', 0]);
  assert.deepStrictEqual(at('', true), ['pond,cellar', 0], 'a grown-up’s: all of them, as before');
  assert.deepStrictEqual(at('kid', false), ['cellar', 0], 'with the server: the profile’s own');
});

// ------------------------------------------------------------ a new profile
test('a child’s profile made by the admin has the age limit chosen with it; anybody else’s the usual one', () => {
  const { acc, p, device } = household(), phone = device();
  const made = (sess, maxCert) => acc.create({ name: 'N' + Math.random(), kids: true, maxCert }, sess, {}).restrictions.maxCert;
  assert.strictEqual(made(phone, '0'), 1, 'nobody has been chosen on that phone');
  acc.select(phone, p.alex.id, '4821');
  assert.deepStrictEqual(['0', 2, undefined, '', '4'].map((x) => made(phone, x)), [0, 2, 1, 1, 1]);
  acc.select(phone, p.robin.id);
  assert.strictEqual(made(phone, 2), 1, 'nor a child for itself');
  assert.strictEqual(acc.create({ name: 'Grown', maxCert: '0' }, phone, {}).restrictions.maxCert, '');
});
test('a profile added in Admin: the page stays, with the new one open; on "Who’s watching?" it is the one picked', () => {
  const shown = [], opened = [];
  let form = null, timer = null;
  const V = { t: (s) => s, dialog: (o) => o.onOpen({}, () => shown.push('closed')), profileForm: (h, o) => { form = o; }, showProfiles: () => shown.push('who'), $: (q) => ({ focus: () => shown.push(q) }) };
  vm.runInNewContext(slice(web('profiles.js'), 'V.addProfileDialog = ', '\n};') + '\n};', { V, document: { createElement: () => ({}) }, setTimeout: (f) => { timer = f; } });
  V.addProfileDialog((p) => opened.push(p.id), true);
  form.onDone({ id: 'new' });
  assert.deepStrictEqual([shown, opened, form.kids], [['closed'], ['new'], true]);
  V.addProfileDialog();
  form.onDone({ id: 'new' }); timer();
  assert.deepStrictEqual(shown.slice(1), ['closed', 'who', '#profiles [data-id="new"]']);
  assert.match(web('admin.js'), /addProfileDialog\(function/);
  assert.doesNotMatch(slice(web('profiles.js'), 'V.profileForm = ', 'V.langChecks = '), /showProfiles/, 'the form itself goes nowhere');
});

test('the setup guide: a step for the household’s profiles, a child’s with the box ticked', async () => {
  const made = [], body = { set innerHTML(h) { this.html = h; } };
  const V = { t: (s) => s, avatar: () => '', icon: () => '', esc: String, route: (n, f) => { V.page = f; }, addProfileDialog: (then, kids) => made.push(kids), $: () => null };
  vm.runInNewContext(web('setupguide.js').replace('var RENDER = {', 'var RENDER = V.RENDER = {'), { V, S: {}, Intl, document: {}, location: {} });
  V.RENDER.people(body, { profiles: [{ id: 'a', name: 'Alex', admin: true }], settings: {} }, () => {});
  const press = (w) => body.onclick({ target: { closest: () => ({ getAttribute: () => w }) } });
  press('kid'); press('all');
  assert.deepStrictEqual(made, [true, false]);
  assert.doesNotMatch(body.html, /data-aop/);
  V.RENDER.people(body, { profiles: [{ id: 'a', name: 'Alex', admin: true }, { id: 'r', name: 'Robin', kids: true }], settings: {} }, () => {});
  assert.match(body.html, /data-aop/, 'with a child in the house: who may add more');
});

test('guessing the site password from one IPv6 address after another: the network they are in is stopped', () => {
  const { acc } = household();
  const tryFrom = (ip, pw = 'nope') => { try { acc.login(pw, ip, ''); return 200; } catch (e) { return e.status; } };
  const got = [];
  for (let i = 1; i <= 40; i++) got.push(tryFrom(`2001:db8:1:2::${i.toString(16)}`));
  assert.strictEqual(got.indexOf(429), 30);
  assert.strictEqual(tryFrom('2001:0db8:1:2:aaaa:bbbb:cccc:dddd', 'pw-test'), 429, 'however it is written');
  assert.strictEqual(tryFrom('2001:db8:1:3::1', 'pw-test'), 200, 'another network');
  // As before: six tries from one address, IPv4 or not, and the others at home go on.
  const one = [...Array(8)].map(() => tryFrom('::ffff:192.168.1.5'));
  assert.deepStrictEqual(one.slice(5), [401, 429, 429]);
  assert.strictEqual(tryFrom('::ffff:192.168.1.6', 'pw-test'), 200);
});

// ------------------------------------------------------------ devices by their names
test('the list of signed-in devices names consoles and TV boxes', () => {
  const ua = {
    'Safari on PlayStation': 'Mozilla/5.0 (PlayStation; PlayStation 4/11.50) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0 Safari/605.1.15',
    'Edge on Xbox': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; Xbox; Xbox One) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0',
    'Chrome on TV': 'Mozilla/5.0 (Linux; Android 9; AFTMM Build/PS7285) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/108.0 Mobile Safari/537.36',
    'Samsung Internet on TV': 'Mozilla/5.0 (SMART-TV; Linux; Tizen 7.0) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/6.0 Chrome/94.0.4606.31 TV Safari/537.36',
    'Chrome on Android phone': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
    'Chrome on Windows': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  };
  for (const [name, u] of Object.entries(ua)) assert.strictEqual(deviceName(u), name);
});
