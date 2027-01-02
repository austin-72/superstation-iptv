// What the household does together, and with two devices (3.2.0): invitations that wait for an answer, a party that waits
// for who's been asked and ends clearly, titles a child may not have, and the phone that types and answers for the TV.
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
const until = async (f, ms = 3000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('waited too long for ' + f); await tick(5); } };
const node = () => ({ q: {}, on: {}, attrs: {}, style: { setProperty() {} }, dataset: {}, children: [], innerHTML: '', hidden: true, value: '', classList: { s: new Set(), add(x) { this.s.add(x); }, remove(x) { this.s.delete(x); }, toggle(x, on) { if (on) this.s.add(x); else this.s.delete(x); }, contains(x) { return this.s.has(x); } }, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; }, removeAttribute(k) { delete this.attrs[k]; }, addEventListener(n, f) { this.on[n] = f; }, removeEventListener() {}, appendChild(x) { this.children.push(x); x.parentNode = this; }, removeChild(x) { this.children = this.children.filter((y) => y !== x); x.parentNode = null; }, focus() {}, closest: () => null });

function house(names, canSee) {
  const hub = new Hub(), profiles = names.map((id) => ({ id, name: id.toUpperCase() })), heard = [];
  const soc = new Social(fs.mkdtempSync(path.join(os.tmpdir(), 'd29s-')), { hub, accounts: { profiles, profile: (id) => profiles.find((p) => p.id === id) } });
  soc.canSee = canSee || null;
  const pages = [];
  hub.toProfiles = (pids, ev, data) => { const s = JSON.stringify(data); heard.push({ to: [...pids], ev, d: JSON.parse(s) }); for (const p of pages) if (pids.includes(p.pid)) setTimeout(() => p.emit(ev, JSON.parse(s)), 1); };
  return { soc, hub, pages, profiles, heard };
}
const invite = (h, to = ['b']) => h.soc.createParty('a', { k: 'film', n: 'Film', t: 'movie', invite: to });

test('an invitation: who has been asked is known; "not now" is told to everyone in it and goes from their other screens', () => {
  const h = house(['a', 'b', 'c']), p = invite(h, ['b', 'c']);
  assert.deepStrictEqual(p.invited, [{ id: 'b', s: 'asked' }, { id: 'c', s: 'asked' }]);
  h.soc.declineParty('b', p.id);
  const no = h.heard.pop(); assert.strictEqual(h.soc.unread('b'), 0, 'answered: no new message any more'); assert.strictEqual(h.soc.unread('c'), 1);
  assert.deepStrictEqual([no.d.kind, no.d.who, no.to.sort().join()], ['no', 'b', 'a,b']);
  h.soc.joinParty('b', p.id); // (changed their mind, from Messages)
  assert.deepStrictEqual(h.soc.partyView(h.soc.party(p.id)).invited, [{ id: 'c', s: 'asked' }]);
  h.soc.declineParty('b', p.id); assert.ok(h.soc.party(p.id).members.has('b'), 'in it: nothing to decline');
  // Over before the last one has answered: the card on that screen goes.
  h.heard.length = 0; h.soc.leaveParty('a', p.id); h.soc.leaveParty('b', p.id);
  assert.ok(h.heard.some((x) => x.d.kind === 'over' && x.to.includes('c')));
});

test('someone whose devices are gone is said to be away after 20 seconds, and back when they are', () => {
  const h = house(['a', 'b']), p = invite(h), now = Date.now(); let online = ['a', 'b'];
  h.hub.online = () => online; h.soc.joinParty('b', p.id); h.heard.length = 0;
  const said = () => h.heard.splice(0).map((x) => x.d.kind + ' ' + x.d.who);
  online = ['a']; h.soc._lookAround(now); h.soc._lookAround(now + 10e3); assert.deepStrictEqual(said(), []);
  h.soc._lookAround(now + 21e3); h.soc._lookAround(now + 30e3); assert.deepStrictEqual(said(), ['away b']);
  assert.deepStrictEqual(h.soc.partyView(h.soc.party(p.id)).away, ['b']);
  online = ['a', 'b']; h.soc._lookAround(now + 40e3); assert.deepStrictEqual(said(), ['back b']);
  // (A blip isn't worth a word.)
  online = ['a']; h.soc._lookAround(now + 50e3); online = ['a', 'b']; h.soc._lookAround(now + 60e3); assert.deepStrictEqual(said(), []);
});

test('a title a child may not have isn’t sent to it, nor its name in the household chat; nor is the child asked to watch it', () => {
  const h = house(['a', 'b', 'kid'], (pid, it) => pid !== 'kid' || it.k === 'cartoon'), film = { k: 'film', n: 'Film', t: 'movie' };
  assert.throws(() => h.soc.send('a', { to: 'kid', item: film }), /KID can’t watch this/);
  h.soc.send('a', { to: 'all', text: 'tonight?', item: film });
  assert.deepStrictEqual([h.soc.thread('b', 'all').length, h.soc.thread('kid', 'all').length, h.soc.unread('kid'), h.heard.pop().to.join()], [1, 0, 0, 'a,b']);
  h.soc.send('a', { to: 'all', item: { k: 'cartoon', n: 'Cartoon', t: 'show' } }); assert.strictEqual(h.soc.thread('kid', 'all').length, 1);
  const p = invite(h, ['b', 'kid']); assert.deepStrictEqual(p.invited.map((x) => x.id), ['b']);
  assert.throws(() => h.soc.joinParty('kid', p.id), /isn’t available on your profile/);
});

/** A person's page: social.js with a player that starts at once. */
function person(h, pid, o = {}) {
  const on = {}, toasts = [], boxes = [], body = node(), playerHost = node(), vp = node();
  playerHost.q['.vp'] = vp;
  const video = { paused: true, playbackRate: 1, buffered: [], play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; }, addEventListener() {} };
  const pl = { started: false, vod: true, host: playerHost, video, base: 0, position: 0, _seekFrom() { return this.position; }, osd() {}, seek(t) { this.position = t; } };
  const find = (s, n) => { const box = n || body; if (box.q[s]) return box.q[s]; const all = [box].concat(box.children, (box.q['.vp'] || {}).children || []); return all.find((x) => s === '.' + x.className) || null; };
  const V = {
    $: find, $$: () => [], t: (s, x) => s.replace(/\{(\w+)\}/g, (m, k) => (x && k in x ? x[k] : m)), tc: (c, s) => s, tm: (s) => s, esc: String, icon: () => '', avatar: () => '', art: () => '', clamp: (x, a, b) => Math.max(a, Math.min(b, x)), throttle: (f) => f, debounce: (f) => f,
    route() {}, on: (n, f) => { (on[n] = on[n] || []).push(f); return () => {}; }, toast: (t) => toasts.push(t), fail: (e) => toasts.push(e.message), closeSide() {}, openSide() {}, areaOff: () => false, updateUnread() {}, systemNote() {}, announce() {}, showOf: () => null, epLabel: () => '', progressOf: () => null,
    profileById: (id) => h.profiles.find((x) => x.id === id), entry: (k) => ({ k, t: 'movie', n: k }), entryOf: async (k) => ({ k, t: 'movie', n: k }), watch: { it: null }, player: pl, tvMode: !!o.tv, router: { go() {} },
    dialog: (d) => { const x = node(); x.o = d; x._finish = (v) => { boxes.splice(boxes.indexOf(x), 1); d.onClose(v); }; boxes.push(x); d.onOpen(x); return Promise.resolve(); },
    play(it) { V.watch.it = it; pl.started = false; setTimeout(() => { pl.started = true; video.paused = false; page.emit('player-started', pl); }, 5); },
    api: async (u, op) => {
      const m = /^\/api\/party(?:\/(\w+)(?:\/(\w+))?)?$/.exec(u), b = op && op.body ? JSON.parse(JSON.stringify(op.body)) : {};
      if (u === '/api/parties') return h.soc.partiesFor(pid);
      if (!m) return {};
      await tick(1);
      const f = { join: () => h.soc.joinParty(pid, m[1]), leave: () => h.soc.leaveParty(pid, m[1]), state: () => h.soc.partyState(pid, m[1], b), decline: () => h.soc.declineParty(pid, m[1]) }[m[2]];
      return JSON.parse(JSON.stringify((!m[1] ? h.soc.createParty(pid, b) : m[2] ? f() : h.soc.partyView(h.soc.party(m[1]))) || {}));
    },
  };
  const S = { profile: { id: pid }, settings: {}, boot: { profiles: h.profiles } };
  const w = { V, S, Math, Date, JSON, Promise, Object, setTimeout: (f, ms) => { const t = setTimeout(f, ms); if (ms > 30000) t.unref(); return t; }, clearTimeout, setInterval: () => 0, clearInterval() {}, navigator: {}, location: { hash: '' }, innerWidth: 390, document: { body, createElement: node, querySelector: () => null, addEventListener() {}, documentElement: node() } };
  w.window = w; vm.createContext(w); vm.runInContext(read('web/js/social.js'), w, { filename: 'social.js' });
  const page = { pid, V, S, pl, video, toasts, boxes, body, vp, emit: (n, d) => (on[n] || []).forEach((f) => f(d)), ask: () => body.children.concat(vp.children).find((x) => /^ask/.test(x.className || '')), press: (box, what) => box.onclick({ stopPropagation() {}, target: { closest: (s) => (s === what ? {} : null) } }) };
  h.pages.push(page);
  return page;
}

test('asked to watch: a card that stays until it’s answered; over a film it’s small, on a TV it’s a question once that’s paused', async () => {
  const h = house(['a', 'b']), b = person(h, 'b'), p = invite(h);
  await until(() => b.ask()); assert.strictEqual(b.ask().className, 'ask'); assert.match(b.ask().innerHTML, /A wants to watch with you/);
  b.press(b.ask(), '[data-no]'); await tick(20);
  assert.ok(!b.ask()); assert.strictEqual(h.soc.party(p.id).invited.get('b'), 'no');
  // In the middle of a film: in the player, and quiet.
  b.V.watch.it = { k: 'other' }; b.pl.started = true; b.video.paused = false; const p2 = invite(h);
  await until(() => b.ask()); assert.strictEqual(b.ask().className, 'ask quiet'); assert.ok(b.vp.children.includes(b.ask()));
  h.soc.leaveParty('a', p2.id); await until(() => !b.ask()); // (over: it goes)
  const h2 = house(['a', 'b']), tv = person(h2, 'b', { tv: true }); invite(h2);
  await until(() => tv.boxes.length); assert.strictEqual(tv.boxes[0].o.title, 'A wants to watch with you');
  assert.strictEqual(tv.boxes[0].o.actions[1].fn(), false, 'an OK pressed for what was there a moment ago isn’t a yes');
});

test('a party stands still until who was asked is here, then starts for both; the last one left is told, and watches on', async () => {
  const h = house(['a', 'b']), a = person(h, 'a'), b = person(h, 'b');
  // (As the dialog does it: faces chosen, Start.)
  const src = read('web/js/social.js'); assert.match(src, /enter\(p, true, live \? \[\] : invite\.filter\(function \(x\) \{ return online\[x\]; \}\)\)/);
  a.V.watch.it = { k: 'film', n: 'Film', t: 'movie' }; a.pl.started = true; a.video.paused = false; b.V.watch.it = null;
  // b would like to watch along: a says yes, and it waits for b.
  a.emit('party', { kind: 'ask', who: 'b', party: '' }); await until(() => a.ask()); a.press(a.ask(), '[data-yes]');
  await until(() => a.V.party.waiting() && a.video.paused);
  await until(() => b.ask()); b.press(b.ask(), '[data-yes]');
  await until(() => b.pl.started && b.V.party.current); assert.ok(a.V.party.waiting(), 'a moment for their screen');
  await until(() => !a.V.party.waiting() && !a.video.paused && !b.video.paused, 6000);
  b.V.party.leave(); await until(() => !a.V.party.current, 4000);
  assert.ok(a.toasts.some((t) => /^B left\. You’re watching on your own now\.$/.test(t))); assert.strictEqual(a.video.paused, false);
  await until(() => h.soc.parties.size === 0);
});

test('what’s typed on the phone goes into the box on the TV that has the focus, or else to its search; a password isn’t said back', () => {
  const src = read('web/js/watch.js'), cut = src.slice(src.indexOf('/** The box typed in on this screen'), src.indexOf('V.playCatchup = function')), went = [], fired = [];
  const doc = { activeElement: null, body: { dataset: { page: 'home' } } };
  const box = (type, extra) => Object.assign({ tagName: 'INPUT', type, value: '', getAttribute: (k) => (k === 'type' ? type : k === 'aria-label' ? 'Name' : null), dispatchEvent: (e) => { fired.push(e.type + (e.key || '')); return true; } }, extra);
  const V = { $: (s) => (s === '#view input[type=search]' ? find : null), router: { go: (h) => went.push(h) }, debounce: (f) => f, watch: {} }, find = box('search');
  vm.runInNewContext(cut, { V, document: doc, encodeURIComponent, String, Event: class { constructor(t) { this.type = t; } }, KeyboardEvent: class { constructor(t, o) { this.type = t; this.key = o.key; } } });
  V.remoteText('dune'); assert.deepStrictEqual(went, ['#/search?q=dune']); assert.strictEqual(V.typeField(), null);
  doc.body.dataset.page = 'search'; V.remoteText('dune p'); assert.deepStrictEqual([find.value, went.length, fired.join()], ['dune p', 1, 'input']);
  doc.body.dataset.page = 'settings'; const t = doc.activeElement = box('text'); V.remoteText('Kim', true);
  assert.strictEqual(t.value, 'Kim'); assert.ok(fired.includes('keydownEnter')); assert.deepStrictEqual({ ...V.typeField() }, { l: 'Name', v: 'Kim', pw: false, q: false });
  doc.activeElement = box('password', { value: 'secret' }); assert.strictEqual(V.typeField().v, ''); assert.strictEqual(V.typeField().pw, true);
  doc.activeElement = box('checkbox'); assert.strictEqual(V.typeBox(), null);
});

test('the server passes on what the remote can do now, and nothing else', () => {
  const src = read('server.js');
  assert.match(src, /const COMMANDS = \[[^\]]*'text', 'act', 'skipnow', 'say'\]/);
  assert.match(src, /out\.text = String\(b\.text \|\| ''\)\.slice\(0, 200\)/);
});

/** The remote's page for a TV, on a phone: what it sends, and what it shows of what the TV says. */
function remotePage(over = {}) {
  const evs = {}, sent = [], nodes = {}, went = [], toasts = [], ls = {};
  const mk = () => { const n = node(); n.textContent = ''; n.placeholder = ''; n.querySelector = () => null; n.blur = () => {}; return n; };
  const $ = (s) => nodes[s] || (nodes[s] = mk());
  const V = Object.assign({
    $, $$: () => [], t: (s, x) => s.replace(/\{(\w+)\}/g, (m, k) => (x && k in x ? x[k] : m)), tc: (c, s) => s, esc: String, icon: (i) => i, art: () => '', skipIcon: () => '', skipLen: () => 10, clamp: (x, a, b) => Math.max(a, Math.min(b, x)), fmtDur: (s) => String(Math.round(s)), fmtClock: () => '', fmtLeft: () => '', epLabel: () => '', showOf: () => null, progressOf: () => null, entry: (k) => ({ k, n: k, t: 'movie' }),
    ls: { get: (k, d) => (k in ls ? ls[k] : d), set: (k, v) => { ls[k] = v; }, session: () => null }, on: (n, f) => { (evs[n] = evs[n] || []).push(f); return () => { evs[n] = evs[n].filter((x) => x !== f); }; }, route: (n, f) => { evs.page = f; }, throttle: (f) => f, debounce: (f) => f, continueWatching: () => [], recentChannels: () => [], search: { find: () => [] }, menu() {}, toast: (t, o) => toasts.push({ t, o }), fail: (e) => { throw e; }, router: { go: (h) => went.push(h), back() {} },
    api: async (u, o) => { if (u === '/api/devices') return over.devs ? over.devs() : [{ conn: 'tv', name: 'TV', ok: true, tv: true, deviceId: 'd' }]; if (over.gone && over.gone()) throw Object.assign(new Error('gone'), { status: 404 }); sent.push({ ...o.body }); return {}; },
  }, {});
  const timers = [], doc = { body: Object.assign(node(), { dataset: { page: 'remote' } }), hidden: false, activeElement: null, addEventListener() {}, removeEventListener() {} };
  const w = { V, S: { conn: 'me', data: { favs: [], list: [] }, live: [], radio: [], profile: { id: 'p', name: 'A' } }, Math, Date, JSON, Promise, Object, setTimeout: (f, ms) => { const t = setTimeout(f, Math.min(ms, 20)); return t; }, clearTimeout, setInterval: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearInterval() {}, document: doc, navigator: {} };
  w.window = w; vm.createContext(w); vm.runInContext(read('web/js/remote.js'), w, { filename: 'remote.js' });
  const view = Object.assign(mk(), { isConnected: true });
  const click = (sel, data) => view.on.click({ target: { closest: (s) => (s === sel ? { dataset: data || {}, getAttribute: (k) => (data || {})[k.replace('data-', '')], classList: node().classList } : null) } });
  return { V, nodes, sent, went, toasts, timers, ls, doc, click, open: async () => { evs.page(view, { args: ['tv'] }); await tick(10); }, says: (st) => (evs.devstate || []).forEach((f) => f({ from: 'tv', state: st })) };
}
const FILM = { k: 'film', n: 'Film', t: 'movie', vod: true, started: true, dur: 6000, pos: 100, paused: false, vol: 1, rate: 1 };

test('the remote opens on the arrows, goes to Playing when something starts there, and back when it’s stopped', async () => {
  const r = remotePage(); await r.open();
  r.says({ idle: true }); assert.strictEqual(r.nodes['.rmt'].attrs['data-pane'], 'keys');
  r.says(FILM); await until(() => r.nodes['.rmt'].attrs['data-pane'] === 'now');
  assert.strictEqual(r.nodes['.rm-t'].textContent, 'Film'); assert.strictEqual(r.nodes['.rm-t2'].textContent, '−5900');
  // Stop is at once, and can be undone: the same film, where it was.
  r.click('[data-c]', { c: 'stop' }); assert.strictEqual(r.sent.filter((x) => x.cmd === 'stop').length, 1);
  r.toasts.pop().o.action.fn(); const again = r.sent.pop(); assert.deepStrictEqual([again.cmd, again.k, Math.round(again.pos)], ['play', 'film', 100]);
  r.says({ idle: true }); assert.strictEqual(r.nodes['.rmt'].attrs['data-pane'], 'keys');
  // Chosen by hand, it opens there the next time nothing plays.
  r.click('[data-tab]', { tab: 'find' }); assert.strictEqual(r.ls['rm.idle'], 'find');
});

test('what the TV asks is answered on the phone; what’s typed goes there as it’s typed', async () => {
  const r = remotePage(); await r.open();
  r.says({ ...FILM, msg: 'Are you still watching?', acts: ['Continue watching', 'Stop'] });
  assert.strictEqual(r.nodes['.rm-msg'].hidden, false); r.click('[data-act]', { act: '0' }); assert.deepStrictEqual(r.sent.pop(), { cmd: 'act', i: 0 });
  const box = r.nodes['[data-tvq]']; box.value = 'dune'; box.on.input(); await until(() => r.sent.some((x) => x.cmd === 'text'));
  assert.deepStrictEqual(r.sent.filter((x) => x.cmd === 'text'), [{ cmd: 'text', text: 'dune', enter: false }]);
  // A password's box on the TV: the phone hides what's typed too.
  r.says({ idle: true, field: { l: 'Password', v: '', pw: true, q: false } }); assert.strictEqual(box.type, 'password');
});

test('a TV that goes away is waited for, and followed to its new connection', async () => {
  let gone = false, devs = [{ conn: 'tv', name: 'TV', ok: true, tv: true, deviceId: 'd' }];
  const r = remotePage({ gone: () => gone, devs: () => devs }); await r.open(); r.says(FILM);
  gone = true; devs = []; r.click('[data-c]', { c: 'toggle' }); await until(() => /Waiting for it/.test(r.nodes['.rmt-st'].textContent));
  assert.deepStrictEqual(r.went, [], 'the page stays');
  devs = [{ conn: 'tv2', name: 'TV', ok: true, tv: true, deviceId: 'd' }]; const each = r.timers.find((t) => t.ms === 1000).f; for (let i = 0; i < 4; i++) each();
  await until(() => r.went.length); assert.deepStrictEqual(r.went, ['#/remote/tv2']);
});
