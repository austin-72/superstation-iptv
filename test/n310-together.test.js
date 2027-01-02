// What several screens, people or streams do together: watch parties, multiview, remotes, messages. (3.0.10)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { Hub, Social } = require('../lib/social');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 1500) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('waited too long for ' + f); await tick(5); } };
const el = () => ({ setAttribute() {}, removeAttribute() {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, style: {}, dataset: {}, appendChild() {}, addEventListener() {}, removeEventListener() {}, innerHTML: '', hidden: true });

/** The server's side of parties, with the people in it as pages that hear what it says, after `lag` ms each way. */
function house(names) {
  const hub = new Hub(), profiles = names.map((id) => ({ id, name: id }));
  const soc = new Social(fs.mkdtempSync(path.join(os.tmpdir(), 'tog-')), { hub, accounts: { profiles, profile: (id) => profiles.find((p) => p.id === id) } });
  const pages = [];
  hub.toProfiles = (pids, ev, data) => { const s = JSON.stringify(data); for (const p of pages) if (pids.includes(p.pid) && !p.cut) setTimeout(() => p.V.emit(ev, JSON.parse(s)), p.lag); };
  return { soc, pages, profiles };
}
/** One person's page: social.js, and a player whose film goes on by the clock. conv: a film being converted, which can only jump inside [from, ready). */
function person(h, pid, o = {}) {
  const on = {}, toasts = [];
  const v = { paused: true, playbackRate: 1, buffered: [], play() { p.move(); this.paused = false; return Promise.resolve(); }, pause() { p.move(); this.paused = true; } };
  const p = {
    started: false, vod: true, host: el(), video: v, pos: 0, at: Date.now(), starts: 0, sessionId: o.conv ? 's' : '', base: 0, osds: [],
    move() { const n = Date.now(); if (!v.paused && this.started) this.pos += (n - this.at) / 1000 * v.playbackRate; this.at = n; return this.pos; },
    get position() { return this.move(); }, _seekFrom() { return this.started ? this.move() : this.to; }, osd(t) { this.osds.push(t); },
    begin(at) { this.started = false; v.paused = true; this.starts++; this.to = at; const n = this.starts; setTimeout(() => { if (n !== this.starts) return; this.started = true; this.pos = at; this.at = Date.now(); v.paused = false; V.emit('player-started', this); }, o.slow || 5); },
    seek(t, remote) { if (!this.started) this.to = t; else if (o.conv && !(v.buffered.length && t >= this.pos - 1 && t <= this.pos + 1)) this.begin(t); else { this.move(); this.pos = t; } if (!remote) this.onUserAction(); },
    togglePlay() { if (v.paused) v.play(); else v.pause(); this.onUserAction(); },
    onUserAction() { V.party.onUserAction(); },
  };
  const V = {
    avatar: () => '', icon: () => '', art: () => '', $: () => el(), $$: () => [], t: (s, x) => s.replace(/\{(\w+)\}/g, (m, k) => (x && k in x ? x[k] : m)), en: (s) => s, tm: (s) => s, esc: String, clamp: (x, a, b) => Math.max(a, Math.min(b, x)), throttle: (f) => f, debounce: (f) => f,
    route() {}, on: (n, f) => { (on[n] = on[n] || []).push(f); }, emit: (n, d) => (on[n] || []).forEach((f) => f(d)), toast: (t) => toasts.push(t), fail: (e) => toasts.push(e.message), closeSide() {}, openSide() {}, REACTIONS: [], areaOff: () => false, updateUnread() {}, systemNote() {},
    profileById: (id) => h.profiles.find((x) => x.id === id), entry: (k) => (o.lacks && o.lacks.has(k) ? null : { k, t: 'movie', n: k }), watch: { it: null }, player: p,
    async entryOf(k, sk) { if (sk === 'show' && o.lacks) o.lacks.delete(k); return V.entry(k); }, // (an episode comes with its series)
    play(it, op) { V.watch.it = it; p.begin((op && op.startAt) || 0); },
    api: (u, op) => new Promise((ok, no) => {
      const m = /^\/api\/party(?:\/(\w+)(?:\/(\w+))?)?$/.exec(u), b = op && op.body ? JSON.parse(JSON.stringify(op.body)) : {};
      if (!m) return ok({});
      setTimeout(() => {
        try {
          const r = !m[1] ? h.soc.createParty(pid, b) : !m[2] ? h.soc.partyView(h.soc.party(m[1])) : m[2] === 'join' ? h.soc.joinParty(pid, m[1]) : m[2] === 'leave' ? h.soc.leaveParty(pid, m[1]) : m[2] === 'state' ? h.soc.partyState(pid, m[1], b) : h.soc.partySettings(pid, m[1], b);
          const s = JSON.stringify(r || {}); setTimeout(() => ok(JSON.parse(s)), page.back || page.lag);
        } catch (e) { setTimeout(() => no(e), page.lag); }
      }, page.lag);
    }),
  };
  const S = { profile: { id: pid }, settings: {} };
  const w = { V, S, Math, Date, JSON, Promise, setTimeout: (f, ms) => { const t = setTimeout(f, ms); if (ms > 1000) t.unref(); return t; }, clearTimeout, setInterval: (f, ms) => (ms === 12000 ? (page.beat = f, 1) : 0), clearInterval() {}, document: { body: el(), querySelector: () => null, createElement: el, addEventListener() {} }, location: { hash: '' }, navigator: {} };
  w.window = w; vm.createContext(w);
  vm.runInContext(read('web/js/social.js'), w, { filename: 'social.js' });
  const page = { pid, V, S, p, v, toasts, lag: o.lag || 2, beat() {} };
  h.pages.push(page);
  return page;
}
/** Everyone watching the same film in a party, the first one the host. */
async function party(h, ...ps) {
  const a = ps[0], made = h.soc.createParty(a.pid, { k: 'film', n: 'Film', t: 'movie', pos: 100 });
  for (const x of ps) { x.V.party.join(made.id); await until(() => x.V.party.current && x.p.started); }
  a.V.party.onUserAction(); await tick(20);
  return made.id;
}
/** They all get there (a busy machine takes its time), and are still there a moment later. */
const at = async (ps, pos, paused, what) => {
  const there = () => ps.every((x) => Math.abs(x.p.position - pos) < 4 && x.v.paused === paused);
  await until(there).catch(() => {}); await tick(40);
  assert.ok(there(), (what || '') + ' ' + JSON.stringify(ps.map((x) => [x.p.position, x.v.paused])));
};

test('a watch party: two people pressing at the same moment end up at the same place', async () => {
  const h = house(['a', 'b', 'c']), a = person(h, 'a', { lag: 10 }), b = person(h, 'b', { lag: 10 }), c = person(h, 'c', { lag: 10 });
  await party(h, a, b, c);
  a.p.togglePlay(); c.p.seek(500); await at([a, b, c], 500, false, 'the last one stands, for everyone');
  // (Just after someone else's: within 0.3 s of anything arriving, what was pressed here wasn't passed on.)
  a.p.togglePlay(); await until(() => c.v.paused); c.p.seek(300); await at([a, b, c], 300, true);
});

test('a watch party: the host’s word on where it is doesn’t undo a Skip it hasn’t heard of', async () => {
  const h = house(['a', 'b']), a = person(h, 'a', { lag: 10 }), b = person(h, 'b', { lag: 10 });
  await party(h, a, b);
  b.p.seek(900); await tick(5); a.beat(); await at([a, b], 900, false);
  a.beat(); await at([a, b], 900, false);
});

test('a watch party: a converted film a few seconds behind catches up instead of starting again every 12 seconds', async () => {
  const h = house(['a', 'b']), a = person(h, 'a'), b = person(h, 'b', { conv: true });
  await party(h, a, b);
  const was = b.p.starts;
  b.p.pos -= 4; a.beat(); await until(() => b.v.playbackRate !== 1);
  assert.strictEqual(b.p.starts, was, 'not started again');
  assert.strictEqual(b.v.playbackRate, 1.2);
  b.p.togglePlay(); await tick(20); assert.strictEqual(a.v.playbackRate, 1, 'its catching up isn’t the party’s speed'); b.p.togglePlay(); await tick(20);
  b.p.pos -= 30; a.beat(); await until(() => b.p.starts > was && b.p.started); await tick(10);
  assert.ok(b.p.position - a.p.position > 0.5, 'far behind: started again, a little ahead for the time that takes');
  // (3.2.0: that little is made up for too, by no more than anybody hears.)
  assert.ok(Math.abs(b.v.playbackRate - 1) < 0.06, String(b.v.playbackRate));
});

test('a watch party: a pause that comes while one of them is still loading holds for it too', async () => {
  const h = house(['a', 'b']), a = person(h, 'a'), b = person(h, 'b', { slow: 60 });
  const id = await party(h, a);
  b.V.party.join(id); await until(() => b.V.party.current); await tick(10);
  a.p.togglePlay(); await until(() => b.p.started); await tick(20);
  assert.strictEqual(b.v.paused, true);
  assert.ok(!b.p.osds.some((t) => /pressed play/.test(t)));
});

test('a watch party: "Only the host can…" undoes what was pressed; an answer that was slow to come doesn’t leave it behind', async () => {
  const h = house(['a', 'b']), a = person(h, 'a'), b = person(h, 'b');
  b.back = 700; // (the answer to joining takes that long: the clocks look 0.7 s apart)
  const id = await party(h, a, b); b.back = 0;
  h.soc.partySettings('a', id, { hostOnly: true });
  a.beat(); await tick(20);
  b.p.togglePlay(); await until(() => !b.v.paused);
  assert.strictEqual(b.v.paused, false); assert.strictEqual(a.v.paused, false);
  b.p.togglePlay(); b.p.pos -= 5; await tick(30);
  assert.ok(Math.abs(a.p.position - b.p.position) < 0.3, String(a.p.position - b.p.position));
});

test('a watch party: the same person on two screens — both follow, and one leaving leaves the other in it', async () => {
  const h = house(['a', 'b']), a = person(h, 'a'), a2 = person(h, 'a'), b = person(h, 'b');
  const id = await party(h, a, a2, b);
  a.p.seek(700); await at([a, a2, b], 700, false);
  a2.V.party.leave(); await tick(150);
  assert.ok(h.soc.party(id).members.has('a'));
  a.p.togglePlay(); await until(() => b.v.paused);
});

// ---- multiview
/** multiview.js with its page opened on these channels. lists: what each provider has: { limit, keys }, by its place. */
function wall(keys, copies, limits) {
  const node = () => { const n = el(); n.q = {}; n.querySelector = (s) => (n.q[s] = n.q[s] || node()); n.remove = () => {}; n.v = null; n.setAttribute = () => {}; n.removeAttribute = () => {}; n.load = () => {}; n.paused = true; n.on = {}; n.addEventListener = (e, f) => { n.on[e] = f; }; n.removeEventListener = () => {}; n.play = () => { n.paused = false; setTimeout(() => n.on.playing && n.on.playing(), 1); return Promise.resolve(); }; return n; };
  let page, saved = { keys, focus: 0 }, using = [];
  const dialogs = [], timers = [];
  const items = Object.fromEntries(Object.keys(copies).map((k) => [k, { k, n: k.toUpperCase(), t: 'live', u: 'http://p/' + k, a: copies[k].slice(1) }]));
  const V = {
    $: (s, n) => (n ? n.querySelector(s) : null), $$: () => [], t: (s, x) => s.replace(/\{(\w+)\}/g, (m, k) => (x && k in x ? x[k] : m)), esc: String, icon: () => '', on() {}, emit() {}, toast() {}, areaOff: () => false, pref: () => undefined, noDirect: () => false, epg: { nowNext: () => ({}) }, router: { back() {} },
    ls: { get: () => saved, set: (k, v) => { saved = JSON.parse(JSON.stringify(v)); } }, entry: (k) => items[k], route: (n, f) => { page = f; }, signMedia: () => false,
    dialog: (d) => { dialogs.push(d.title); return Promise.resolve(null); }, techErr: (m, x) => Object.assign(new Error(m), { detail: x }), tm: (s) => s,
    api: async (u, o) => {
      const b = (o && o.body) || {};
      if (u === '/api/presence') { using = b.multi; return {}; }
      if (u === '/api/play/reach') return { kind: 'x' };
      if (u !== '/api/play/sources') return {};
      const at = (l) => using.filter((t) => copies[t.k][t.alt + 1] === l), src = copies[b.k].map((l, i) => { const by = at(l).map((t) => ({ conn: 'me', k: t.k, n: t.k, tile: true, mine: true })); return { alt: i - 1, list: l, name: l, limit: limits[l], busy: by.length >= limits[l], by: by.length >= limits[l] ? by : [], bump: [] }; });
      src.sort((x, y) => x.busy - y.busy);
      return { sources: src, allBusy: src.every((x) => x.busy) };
    },
  };
  V.Player = function () {}; V.Player.prototype._directRoutes = () => [{ kind: 'native', via: 'direct', url: 'http://p/x' }];
  const S = { conn: 'me', settings: {}, live: Object.values(items) };
  const w = { V, S, Math, Date, JSON, Promise, URL, setTimeout: (f, ms) => { const t = setTimeout(f, Math.min(ms, 20)); return ms > 5000 ? (clearTimeout(t), 0) : t; }, clearTimeout, setInterval: () => 0, clearInterval() {}, location: { origin: 'http://x', protocol: 'http:' }, navigator: { userAgent: '' }, history: { replaceState() {} }, document: { body: el(), createElement: node, addEventListener() {} }, innerWidth: 1280, addEventListener() {} };
  w.window = w; vm.createContext(w);
  vm.runInContext(read('web/js/multiview.js'), w, { filename: 'multiview.js' });
  const view = node(), add = {};
  page(view, { q: { get: (n) => add[n] || null } });
  return { V, view, dialogs, saved: () => saved, using: () => using.map((t) => t.k + '@' + copies[t.k][t.alt + 1]).sort(), close: () => V.pageCleanup() };
}

test('multiview: a channel that also comes from another provider makes room for one that doesn’t', async () => {
  const m = wall(['news', 'sport', 'kids'], { news: ['A', 'B'], sport: ['A'], kids: ['A'] }, { A: 2, B: 1 });
  await until(() => m.using().length === 3);
  assert.deepStrictEqual(m.using(), ['kids@A', 'news@B', 'sport@A']); assert.deepStrictEqual(m.dialogs, []);
  m.close();
});

test('multiview: coming back to a layout with too few connections says so in the tile, and keeps the layout', async () => {
  const m = wall(['a', 'b', 'c', 'd'], { a: ['A'], b: ['A'], c: ['A'], d: ['B'] }, { A: 2, B: 1 });
  await until(() => m.using().length === 3); await tick(40);
  assert.deepStrictEqual(m.using(), ['a@A', 'b@A', 'd@B'], 'the ones after it start too');
  assert.deepStrictEqual(m.dialogs, []); assert.deepStrictEqual(m.saved().keys, ['a', 'b', 'c', 'd']);
  m.close();
});

// ---- remotes, other screens, the lock screen
test('the phone’s remote: a channel number of five digits reaches the TV whole', async () => {
  const on = {}, sent = [], nodes = {}, evs = {};
  const node = () => Object.assign(el(), { textContent: '', value: '', on: {}, setAttribute() {}, getAttribute: () => '', querySelector: () => null });
  const $ = (s) => { if (!nodes[s]) { const n = nodes[s] = node(); n.style.setProperty = () => {}; n.addEventListener = (e, f) => { n.on[e] = f; }; } return nodes[s]; };
  let dlg = null;
  const V = { dialog: (o) => { const d = node(); d.addEventListener = (n, f) => { d.on[n] = f; }; dlg = d; o.onOpen(d, () => {}); }, continueWatching: () => [], fmtDur: String, fmtClock: String, art: () => '', epLabel: () => '', $, $$: () => [], t: (s) => s, tc: (c, s) => s, esc: String, icon: () => '', skipIcon: () => '', skipLen: () => 10, ls: { get: (k, d) => d, set() {}, session: () => null }, on: (n, f) => { evs[n] = f; return () => {}; }, emit() {}, fmtDur: String, art: () => '', fail(e) { throw e; }, throttle: (f) => f, debounce: (f) => f, route: (n, f) => { on[n] = f; }, router: { go() {} }, entry: () => null, recentChannels: () => [], channelsFor: () => [],
    api: async (u, o) => { if (u === '/api/devices') return [{ conn: 'tv', name: 'TV', ok: true, deviceId: 'd' }]; sent.push(o.body); return {}; } };
  const w = { V, S: { conn: 'me', data: { favs: [] }, profile: { name: 'A' } }, Math, Date, JSON, Promise, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, document: { body: el(), addEventListener() {}, removeEventListener() {} }, navigator: {} };
  w.window = w; vm.createContext(w); vm.runInContext(read('web/js/remote.js'), w, { filename: 'remote.js' });
  const view = Object.assign(el(), { isConnected: true, on: {} }); view.addEventListener = (n, f) => { view.on[n] = f; };
  on.remote(view, { args: ['tv'] }); await tick(10);
  view.on.click({ target: { closest: (s) => (s === '[data-num]' ? {} : null) } }); // (its keys are in a dialog of their own: 3.2.0)
  const press = (n) => dlg.on.click({ target: { closest: () => ({ getAttribute: () => n }) } });
  '12345'.split('').forEach(press); press('go'); await tick(5);
  assert.deepStrictEqual({ ...sent.filter((b) => b.cmd === 'channel')[0] }, { cmd: 'channel', n: 12345 });
  // Stopped: nothing of what was on is left.
  evs.devstate({ from: 'tv', state: { k: 'c', n: 'News', vod: false, vol: 1, msg: 'Connecting to a provider' } }); assert.strictEqual(nodes['.rm-msg'].hidden, false);
  evs.devstate({ from: 'tv', state: { idle: true } }); assert.strictEqual(nodes['.rm-msg'].hidden, true);
});

test('two screens of the same name are told apart, the same way each time', () => {
  const src = /const byName = new Map\(\);[\s\S]*?return i > 0 [^\n]*\n/.exec(read('server.js'))[0];
  const names = (seen, me) => new Function('seen', 'ctx', src + 'return seen.map((c) => c.deviceName + nth(c));')(seen, { conn: me });
  const c = (id, deviceId, deviceName, pid = 'p') => ({ id, deviceId, deviceName, pid });
  assert.deepStrictEqual(names([c('1', 'b', 'TV'), c('2', 'a', 'TV'), c('3', 'c', 'Phone'), c('4', 'd', 'TV', 'q')], '3'), ['TV (2)', 'TV', 'Phone', 'TV']);
  assert.deepStrictEqual(names([c('9', 'a', 'TV'), c('8', 'b', 'TV')], '3'), ['TV', 'TV (2)'], 'reconnected, in another order');
  assert.deepStrictEqual(names([c('1', 'a', 'PC'), c('2', 'b', 'PC')], '1'), ['PC', 'PC'], 'the one asking isn’t in its own list');
  assert.deepStrictEqual(names([c('1', 'a', 'PC'), c('2', 'a', 'PC')], '3'), ['PC', 'PC'], 'one browser');
});

test('the lock screen: films can be scrubbed, and it knows where they are; live channels not', async () => {
  const src = read('web/js/player.js'), acts = {}, said = [], sought = [];
  const ms = { setActionHandler: (n, f) => { acts[n] = f; }, setPositionState: (x) => said.push(x && { ...x }) };
  const PP = {}, V = { skipLen: () => 10, epLabel: () => '', showOf: () => null, clamp: (x, a, b) => Math.max(a, Math.min(b, x)) };
  vm.runInContext(/PP\._mediaMeta = [\s\S]*?\n  \/\*\* Keeps the screen on/.exec(src)[0].replace(/\n[^\n]*$/, ''), vm.createContext({ PP, V, S: { settings: {} }, navigator: { mediaSession: ms }, MediaMetadata: function () {}, window: {}, setTimeout, clearTimeout }));
  const p = Object.assign(Object.create(PP), { it: { t: 'movie', n: 'Film' }, vod: true, started: true, token: 1, duration: 5400, position: 1200, video: { playbackRate: 1.5 }, seek: (t) => sought.push(t), skip() {} });
  p._mediaSession();
  assert.deepStrictEqual(said.pop(), { duration: 5400, position: 1200, playbackRate: 1.5 });
  acts.seekto({ seekTime: 600 }); acts.seekto({ seekTime: 700, fastSeek: true }); acts.seekto({ seekTime: 800, fastSeek: true }); acts.seekto({ seekTime: 900 });
  assert.deepStrictEqual(sought, [600, 900]);
  acts.seekto({ seekTime: 100, fastSeek: true }); await tick(450); assert.deepStrictEqual(sought, [600, 900, 100], 'the last step of a drag, if nothing comes after it');
  p.vod = false; p._mediaSession();
  assert.strictEqual(acts.seekto, null); assert.strictEqual(said.pop(), undefined);
});

test('a provider that doesn’t answer: how to reach it isn’t asked a second time, for another 12 seconds', async () => {
  const src = read('web/js/player.js'), asked = [];
  let reach = null;
  const PP = {}, V = { relayOn: () => true, playCaps: () => ({}), guessKind: () => '', en: (s) => s, api: async (u) => { asked.push(u); return /sources/.test(u) ? { sources: [{ alt: -1 }], reach } : null; } };
  const cut = (n) => new RegExp('PP\\.' + n + ' = [\\s\\S]*?\\n\\};').exec(src)[0];
  vm.runInContext(cut('_sources') + cut('_planNow'), vm.createContext({ PP, V, S: { settings: { ffmpeg: true } }, location: { protocol: 'https:', origin: 'https://x' }, navigator: { userAgent: '' }, Promise, Object }));
  const it = { k: 'c', t: 'live', n: 'C', u: 'http://p/1' };
  const go = async () => { asked.length = 0; const p = Object.assign(Object.create(PP), { token: 1, alt: -1, url: it.u, headers: {}, _quality: () => 0, _useSources: () => true, _planGuess: () => ['guess'], _cutOff: () => false }); await p._sources(it, 1, {}); const plan = await p._planNow(it); return [asked.length, plan[0]]; };
  assert.deepStrictEqual(await go(), [2, 'guess'], 'no word on it: asked');
  reach = { alt: -1, info: null };
  assert.deepStrictEqual(await go(), [1, 'guess'], 'it didn’t answer the server: on to playing it');
  assert.match(read('server.js'), /if \(info \|\| Date\.now\(\) - asked > 5000\) first = \{ alt, info \}/);
});

test('messages: one that comes while a film covers its page, or in a tab nobody looks at, is said, and stays unread until it’s seen', async () => {
  const h = house(['me', 'you']), p = person(h, 'me'), { V, S } = p, posts = [], nodes = {}, doc = {};
  let page;
  const src = read('web/js/social.js');
  const w = { V, S, Math, Date, JSON, Promise, navigator: {}, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, innerWidth: 400, document: { hidden: false, createElement: el, body: Object.assign(el(), { dataset: { page: 'messages' } }), contains: () => true, documentElement: { contains: () => true }, addEventListener: (n, f) => { doc[n] = f; }, removeEventListener: (n) => { delete doc[n]; } }, location: { hash: '' } };
  w.window = w;
  Object.assign(V, { $: (s) => (nodes[s] = nodes[s] || Object.assign(el(), { value: '' })), route: (n, f) => { page = f; }, areaOff: () => false, loadSharedLists: async () => ({ conversations: [], profiles: [{ id: 'you', name: 'You' }], presence: [] }), avatar: () => '', icon: () => '', fmtDay: () => '', fmtClock: () => '', fmtAgo: () => '', art: () => '', updateUnread() {}, systemNote() {}, device: { touch: true }, empty: () => '', entry: () => null, entryOf: async () => null,
    api: async (u, o) => { if (o && o.method === 'POST') posts.push(u); return /messages\/you$/.test(u) ? [] : {}; } });
  const evs = {}; V.on = (n, f) => { (evs[n] = evs[n] || []).push(f); return () => { evs[n] = evs[n].filter((x) => x !== f); }; }; V.emit = (n, d) => (evs[n] || []).slice().forEach((f) => f(d));
  V.watch = { it: null }; V.midway = () => false;
  vm.createContext(w); vm.runInContext(src, w, { filename: 'social.js' });
  S.socialCache = { profiles: [{ id: 'you', name: 'You' }] };
  page(el(), { args: ['you'] }); await tick(20);
  let n = 0; const comes = (x) => { posts.length = p.toasts.length = 0; V.emit('message', { id: 'm' + ++n, from: 'you', to: 'me', text: 'hi', at: n, reacts: {}, ...x }); return [posts.length, p.toasts.length]; };
  assert.deepStrictEqual(comes(), [1, 0], 'looked at: read, nothing to say');
  // (3.2.0: over the film only a word on the picture, not a note to be sent away.)
  V.watch = { it: { k: 'f' } }; assert.deepStrictEqual([...comes(), p.p.osds.length], [0, 0, 1]);
  V.watch = { it: { k: 'f' }, mini: true }; assert.deepStrictEqual(comes(), [1, 0]);
  w.document.hidden = true; assert.deepStrictEqual(comes(), [0, 1]);
  w.document.hidden = false; doc.visibilitychange(); assert.strictEqual(posts.length, 1, 'back to it');
  comes({ text: 'Join my watch party: Film', party: 'P', item: { k: 'f', n: 'Film', t: 'movie' } });
  // (Its card says it, with Join: not the server's English under it as well.)
  assert.match(nodes['.msgs'].innerHTML, /data-join="P"/); assert.doesNotMatch(nodes['.msgs'].innerHTML, /Join my watch party/);
  V.pageCleanup(); assert.strictEqual(doc.visibilitychange, undefined);
});

test('an episode of a series not opened on that screen: a party for it, and going on to it in one, still work', async () => {
  const h = house(['a', 'b']), a = person(h, 'a'), b = person(h, 'b', { lacks: new Set(['ep1', 'ep2']) });
  const made = h.soc.createParty('a', { k: 'ep1', sk: 'show', n: 'Episode 1', t: 'episode', invite: ['b'] });
  assert.strictEqual(h.soc.thread('b', 'a')[0].item.sk, 'show');
  a.V.party.join(made.id); await until(() => a.p.started);
  b.V.party.join(made.id); await until(() => b.p.started);
  assert.deepStrictEqual([b.V.watch.it.k, b.toasts.filter((t) => /available/.test(t)).length], ['ep1', 0]);
  a.V.play({ k: 'ep2', sk: 'show', t: 'episode', n: 'Episode 2' }); await until(() => a.p.started); a.V.party.onUserAction();
  await until(() => b.V.watch.it.k === 'ep2' && b.p.started);
  assert.ok(b.V.party.current);
});

test('what another screen names is found: an episode by its series, asked for once', async () => {
  const src = read('web/js/store.js'), cut = (n) => { const i = src.indexOf('\nV.' + n + ' = '); return src.slice(i, src.indexOf('\n};', i) + 3); };
  const S = { byKey: new Map([['show', { k: 'show', t: 'show', x: 1 }], ['film', { k: 'film', t: 'movie' }]]), extra: new Map(), epsByShow: new Map() }, asked = [];
  const V = { api: async (u) => { asked.push(u); return [{ k: 'ep', t: 'episode', sk: 'show' }]; } };
  vm.runInContext(/\nV\.entry = [^\n]*/.exec(src)[0] + cut('loadEpisodes') + cut('entryOf'), vm.createContext({ V, S, viaServer: false, Promise, encodeURIComponent, keepEps() {} }));
  assert.strictEqual((await V.entryOf('ep', 'show')).k, 'ep'); assert.strictEqual((await V.entryOf('ep', 'show')).k, 'ep');
  assert.strictEqual(asked.length, 1);
  assert.strictEqual((await V.entryOf('film')).k, 'film'); assert.strictEqual(await V.entryOf('gone', 'gone'), null);
  // (Each side of it says which series: to a TV, in a message, for a party.)
  assert.match(read('web/js/remote.js'), /cmd: 'play', k: k, sk: it\.sk/); assert.match(read('web/js/watch.js'), /V\.entryOf\(d\.k, d\.sk\)/); assert.match(read('server.js'), /out\.sk = String\(b\.sk\)/);
});

test('Messages, "Watching now": the picture of who is watching keeps its shape', () => {
  assert.match(read('web/css/p28.css'), /\.msg-w \.avatar \{ flex: none; \}/);
});
