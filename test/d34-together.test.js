'use strict';
// 3.4.0: what people do together and with several devices at once: parties over a restart and with a screen that gives up in the
// middle, sleeping in one, several channels and the sleep timer, earlier messages, bookmarks of episodes, a queue with something gone from it.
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
const slice = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return s.slice(i, j); };
const bare = (x) => JSON.parse(JSON.stringify(x));

// ---------------------------------------------------------------- the server's side
const people = (names) => { const profiles = names.map((id) => ({ id, name: id.toUpperCase(), ...(id === 'visitor' ? { guest: true } : {}) })); return { profiles: profiles.filter((p) => !p.guest), profile: (id) => profiles.find((p) => p.id === id) }; };
const conn = (hub, pid, id, deviceId) => { const c = { id, pid, sess: pid, deviceId, res: { writableLength: 0, write() {} } }; hub.conns.add(c); return c; };
function server(names, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd34t-'))) {
  const hub = new Hub(), soc = new Social(dir, { hub, accounts: people(names) }), said = [];
  const to = hub.toProfiles; hub.toProfiles = function (pids, ev, d) { if (ev === 'party') said.push(d.kind + ' ' + d.who); return to.apply(this, arguments); };
  return { hub, soc, dir, said };
}

test('a party is still there after the server has been restarted, as it was left; not one that was over long ago', () => {
  const s = server(['a', 'b', 'c']);
  const p = s.soc.createParty('a', { k: 'film', n: 'Film', t: 'movie', pos: 60, invite: ['b', 'c'], share: true });
  s.soc.joinParty('b', p.id); s.soc.partyState('a', p.id, { playing: true, pos: 75, from: 'x', seq: 1 }); s.soc.partyChat('b', p.id, { text: 'hello' });
  s.soc.partySettings('a', p.id, { hostOnly: true });
  for (const f of s.soc.partyStore ? [s.soc.partyStore] : []) f.flush();
  const t = server(['a', 'b', 'c'], s.dir), v = t.soc.partyView(t.soc.party(p.id));
  assert.deepStrictEqual([v.host, v.members.sort().join(), v.state.pos, v.state.playing, v.chat[0].text, v.hostOnly, v.share, v.invited], ['a', 'a,b', 75, true, 'hello', true, true, [{ id: 'c', s: 'asked' }]]);
  t.soc.joinParty('c', p.id); assert.strictEqual(t.soc.party(p.id).members.size, 3);
  // Two hours later: nobody is waiting for it any more.
  t.soc._keepParties(); const d = t.soc.partyStore.data.parties[0]; d.touched -= 2 * 3600e3; t.soc.partyStore.flush();
  fs.writeFileSync(path.join(s.dir, 'parties.json'), JSON.stringify({ parties: [d] }));
  assert.strictEqual(server(['a', 'b', 'c'], s.dir).soc.parties.size, 0);
  // (Everybody left: nothing kept.)
  for (const x of ['a', 'b', 'c']) t.soc.leaveParty(x, p.id);
  assert.deepStrictEqual(t.soc.partyStore.data.parties, []);
});

test('a screen whose browser gave up in the middle and is open again: gone for the others, asked whether to go on; one that stays away is out after five minutes', () => {
  const s = server(['a', 'b']), A = conn(s.hub, 'a', 'a1', 'tv'), B = conn(s.hub, 'b', 'b1', 'console');
  const p = s.soc.createParty('a', { k: 'film', n: 'Film', t: 'movie', invite: ['b'] });
  s.soc.partyPage('a', p.id, 'a1'); s.soc.joinParty('b', p.id); s.soc.partyPage('b', p.id, 'b1');
  const now = Date.now(); s.soc._lookAround(now); s.said.length = 0;
  assert.strictEqual(s.soc.partiesFor('b', 'b1')[0].out, undefined);
  // The console's page is a new one, on its front page; the same person's phone is on too.
  s.hub.conns.delete(B); conn(s.hub, 'b', 'b2', 'console'); conn(s.hub, 'b', 'b3', 'phone');
  s.soc._lookAround(now); s.soc._lookAround(now + 21e3);
  assert.deepStrictEqual(s.said, ['away b'], 'online, and not in it');
  assert.strictEqual(s.soc.partiesFor('b', 'b2')[0].out, true, 'the screen it was on is asked');
  assert.strictEqual(s.soc.partiesFor('b', 'b3')[0].out, undefined, 'not the phone');
  s.soc.joinParty('b', p.id); s.soc.partyPage('b', p.id, 'b2'); s.soc._lookAround(now + 30e3);
  assert.deepStrictEqual([s.soc.partiesFor('b', 'b2')[0].out, s.soc.partyView(s.soc.party(p.id)).away], [undefined, []]);
  // Gone for good, while the host goes on saying where it is.
  for (const c of [...s.hub.conns]) if (c !== A) s.hub.conns.delete(c);
  const q = s.soc.party(p.id);
  s.soc._lookAround(Date.now() - 6 * 60e3); s.soc.partyState('a', p.id, { playing: true, pos: 9 });
  s.soc._reapParties();
  assert.deepStrictEqual([...q.members], ['a']);
});

test('"Only I can pause": while the host’s screen has gone, the others can', () => {
  const s = server(['a', 'b']), A = conn(s.hub, 'a', 'a1', 'tv'); conn(s.hub, 'b', 'b1', 'phone');
  const p = s.soc.createParty('a', { k: 'film', n: 'Film', t: 'movie', invite: ['b'] });
  s.soc.partyPage('a', p.id, 'a1'); s.soc.joinParty('b', p.id); s.soc.partyPage('b', p.id, 'b1'); s.soc.partySettings('a', p.id, { hostOnly: true });
  assert.throws(() => s.soc.partyState('b', p.id, { playing: false, pos: 5 }), /Only the host/);
  s.hub.conns.delete(A); const now = Date.now(); s.soc._lookAround(now); s.soc._lookAround(now + 21e3);
  assert.strictEqual(s.soc.partyState('b', p.id, { playing: false, pos: 5 }).playing, false);
});

test('a guest is given nothing of what the household writes to each other', () => {
  const s = server(['a', 'b', 'visitor']);
  s.soc.send('a', { to: 'all', text: 'the door code is under the pot' });
  assert.deepStrictEqual([s.soc.conversations('visitor'), s.soc.thread('visitor', 'all'), s.soc.unread('visitor'), s.soc.sentTo('visitor')], [[], [], 0, []]);
  assert.strictEqual(s.soc.unread('b'), 1);
  assert.match(read('server.js'), /for \(const c of prof\.guest \? \[\] : hub\.conns\)/); // (nor who's watching what)
});

// ---------------------------------------------------------------- two people's pages (the pretend ones of d29-social.test.js)
const two = new Function('require', 'assert', 'fs', 'os', 'path', 'vm', 'Hub', 'Social', 'root', 'read', 'tick', 'until', slice(read('test/d29-social.test.js'), 'const node = ', '\nfunction house(') + slice(read('test/d29-social.test.js'), '\nfunction house(', "\ntest('an invitation") + slice(read('test/d29-social.test.js'), '/** A person', "\ntest('asked to watch") + '\nreturn { house, person, invite, node };')(require, assert, fs, os, path, vm, Hub, Social, root, read, tick, until);

test('back on the front page in the middle of a party: "Carry on watching with A?", and Not now is leaving it', async () => {
  for (const yes of [true, false]) {
    const h = two.house(['a', 'b']), p = two.invite(h); h.soc.joinParty('b', p.id);
    h.soc.partyState('a', p.id, { playing: true, pos: 50, from: 'x' });
    const b = two.person(h, 'b'), all = h.soc.partiesFor.bind(h.soc);
    h.soc.partiesFor = (me) => all(me).map((x) => ({ ...x, out: me === 'b' }));
    b.emit('rt:connected'); await until(() => b.ask());
    assert.match(b.ask().innerHTML, /Carry on watching with A\?/);
    b.press(b.ask(), yes ? '[data-yes]' : '[data-no]');
    if (yes) { await until(() => b.V.party.current && b.pl.started); assert.ok(h.soc.party(p.id).members.has('b')); } else { await until(() => !h.soc.party(p.id).members.has('b')); assert.ok(!b.V.party.current); }
  }
});

test('a screen that goes to sleep in a party is out of it first: the host’s next word doesn’t play it again', async () => {
  const h = two.house(['a', 'b']), a = two.person(h, 'a'), b = two.person(h, 'b'), p = two.invite(h);
  a.V.party.join(p.id); b.V.party.join(p.id); await until(() => a.pl.started && b.pl.started);
  const back = b.V.party.rest(); b.video.pause();
  await until(() => !h.soc.party(p.id).members.has('b'));
  a.V.party.send(); await tick(30);
  assert.strictEqual(b.video.paused, true);
  back(); await until(() => b.V.party.current && !b.video.paused); // (somebody is there after all)
  assert.strictEqual(a.V.party.rest() && a.V.party.rest(), null, 'in none: nothing to leave');
  // The sleep timer and "Are you still watching?" do it.
  const pl = read('web/js/player.js'), w = read('web/js/watch.js');
  assert.match(slice(pl, 'V._sleepFade = setInterval', "V.toast(V.t('Sleep timer: paused'))"), /V\.party\.rest\(\);[\s\S]*p\.video\.pause\(\)/);
  assert.match(slice(w, 'V.longOn = function', 'setInterval(V.longOn'), /V\.party\.rest\(\)[\s\S]*askStillWatching/);
  assert.match(slice(w, 'if (V._sleepAt === -1) {', 'return;'), /V\.party\.rest\(\)/);
});

test('the host’s own stream has run dry: nobody is told to go back to where it stands', () => {
  const src = read('web/js/social.js'), f = slice(src, 'hb = setInterval(function () {', ' }, 12000);') + ' }';
  const beat = (readyState) => { const sent = [], V = { player: { started: true, video: { paused: false, readyState } } }; new Function('V', 'cur', 'me', 'send', 'var hb; var setInterval = function (g) { g(); };' + f.replace(/$/, ');'))(V, { host: 'a' }, () => 'a', (x) => sent.push(x)); return sent.length; };
  assert.deepStrictEqual([beat(4), beat(2)], [1, 0]);
});

// ---------------------------------------------------------------- the queue, bookmarks, what another screen names
function queuePage(entries, queue, o = {}) {
  const on = {}, sent = [], played = [], toasts = [];
  const V = {
    $: () => null, $$: () => [], t: (s, x) => s.replace(/\{(\w+)\}/g, (m, k) => (x && k in x ? x[k] : m)), icon: () => '', esc: String, areaOff: () => false, on: (n, f) => { on[n] = f; }, emit() {}, toast: (x) => toasts.push(x), fail() {}, clamp: (x, a, b) => Math.max(a, Math.min(b, x)), plural: () => '', watch: {}, showOf: () => null, epLabel: () => '',
    entry: (k) => entries[k] || null, play: (it) => played.push(it.k), api: async (u, op) => { sent.push(op && op.body); return { queue: S.data.queue }; }, loadEpisodes: async () => [], wantItems: async () => { if (o.comes) Object.assign(entries, o.comes); S.catalogLoading = null; return 1; },
  };
  const S = { data: { queue }, catalogLoading: o.loading || null };
  const w = { V, S, Math, Date, JSON, Promise, Object, setTimeout, document: { documentElement: { contains: () => true } }, window: {} };
  vm.createContext(w); vm.runInContext(read('web/js/playqueue.js'), w, { filename: 'playqueue.js' });
  return { V, S, sent, played, toasts };
}
const mv = (k) => ({ k, t: 'movie', n: k });
test('the queue: one that isn’t here any more is passed over, and stays in the list', async () => {
  const q = queuePage({ b: mv('b'), show: { k: 'show', t: 'show', n: 'Show' } }, [mv('a'), mv('b')]);
  assert.strictEqual(q.V.queue.after(mv('x')).k, 'b'); assert.strictEqual(q.V.queue.after(mv('b')), null);
  assert.strictEqual(q.S.data.queue.length, 2);
  // (An episode of a series not opened here yet is one that will be.)
  const e = queuePage({ show: { k: 'show', t: 'show', n: 'Show' } }, [{ k: 'ep', t: 'episode', n: 'Show S1:E1', sk: 'show' }]);
  assert.strictEqual(e.V.queue.after(mv('x')).k, 'ep');
});
test('the queue, played while the catalogue is still on its way here: asked for by name, not taken out', async () => {
  const q = queuePage({}, [mv('late')], { loading: { got: 1, total: 9 }, comes: { late: mv('late') } });
  assert.strictEqual(q.V.queue.after(null).k, 'late', 'not known to be gone');
  q.V.queue.play(q.S.data.queue[0]); await tick(10);
  assert.deepStrictEqual([q.played, q.toasts, q.S.data.queue.length], [['late'], [], 1]);
});
test('what a phone sends to a TV just switched on is found while its catalogue is still coming', async () => {
  const src = slice(read('web/js/store.js'), 'V.entryOf = function', '\n/**'), known = {}, asked = [];
  const S = { catalogLoading: {} }, V = { entry: (k) => known[k] || null, wantItems: async (l) => { asked.push(l); known.film = mv('film'); return 1; }, loadEpisodes: async () => [] };
  new Function('V', 'S', src)(V, S);
  assert.strictEqual((await V.entryOf('film')).k, 'film'); assert.deepStrictEqual(asked, [['film', undefined]]);
  assert.strictEqual(await V.entryOf('nowhere'), null); assert.strictEqual(asked.length, 2, 'asked once each');
  S.catalogLoading = null; assert.strictEqual(await V.entryOf('nowhere'), null); assert.strictEqual(asked.length, 2);
});
test('a bookmark in an episode says its series, and keeps it when the series’ key changes', () => {
  const { UserData } = require('../lib/userdata'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd34u-')), u = new UserData(dir);
  u.addBookmark('a', { k: 'ep', sk: 'show', t: 65, n: 'Show S01E04' }); u.addBookmark('a', { k: 'film', t: 5, n: 'Film' });
  assert.deepStrictEqual(u.of('a').data.bookmarks.map((b) => b.sk), [undefined, 'show']);
  u.migrateKeys('a', new Map([['show', 'show2'], ['ep', 'ep2']]));
  assert.deepStrictEqual([u.of('a').data.bookmarks[1].k, u.of('a').data.bookmarks[1].sk], ['ep2', 'show2']);
  assert.match(read('web/js/mine.js'), /V\.entryOf\(bm\.k, ser\.k\)/);
});

// ---------------------------------------------------------------- playing on another screen
function easyPage(devs, o = {}) {
  const sent = [], played = [], toasts = [], on = {}, S = { profile: {}, conn: 'me' };
  const V = {
    $: () => null, t: (s, x) => s.replace(/\{(\w+)\}/g, (m, k) => (x && k in x ? x[k] : m)), on: (n, f) => { (on[n] = on[n] || []).push(f); return () => { on[n].splice(on[n].indexOf(f), 1); }; }, icon: () => '', toast: (x, y) => toasts.push([x, y && y.action]), fail: (e) => toasts.push([e.message]), debounce: (f) => f, progressOf: () => null, midway: () => false, device: {}, router: { go() {} },
    watch: { it: o.here || null }, player: { vod: true, _seekFrom: () => 77 }, closePlayer() { V.watch.it = null; }, play: (it, op) => played.push([it.k, op.startAt, op.here]),
    api: async (u, op) => {
      if (u === '/api/devices') return devs;
      const c = decodeURIComponent(u.split('/')[3]), d = devs.find((x) => x.conn === c);
      if (!d) throw Object.assign(new Error('gone'), { status: 404 });
      if (op.body.cmd === 'watch') { if (!d.asleep) setTimeout(() => on.devstate.slice().forEach((f) => f({ from: c, state: {} })), 2); return {}; }
      if (o.lost) throw Object.assign(new Error('The server is busy.'), { status: 503 });
      sent.push([c, op.body.k, op.body.pos]); return {};
    },
  };
  const w = { V, S, Math, Date, JSON, Promise, Object, setTimeout: (f, ms) => setTimeout(f, ms >= 1000 ? 20 : ms), clearInterval() {}, setInterval: () => 0, clearTimeout, document: { addEventListener() {}, body: { dataset: {} } }, location: { origin: '' } };
  vm.createContext(w); vm.runInContext(read('web/js/easy.js'), w, { filename: 'easy.js' });
  return { V, sent, played, toasts };
}
test('"Play on…": a screen with another connection since is found by its own name; one that has gone, or sleeps, leaves the film here', async () => {
  const film = mv('film'), old = { conn: 'c1', deviceId: 'tv', name: 'TV' };
  const p = easyPage([{ conn: 'c2', deviceId: 'tv', name: 'TV', ok: true }], { here: film });
  await p.V.playOn(old, film);
  assert.deepStrictEqual([p.sent, p.played, p.V.watch.it], [[['c2', 'film', 77]], [], null]);
  const g = easyPage([], { here: film }); await g.V.playOn(old, film);
  assert.deepStrictEqual([g.sent, g.V.watch.it, g.toasts[0][0]], [[], film, 'TV isn’t open any more.']);
  // On standby, its connection still there: it takes what's sent, and nothing comes on.
  const z = easyPage([{ ...old, asleep: true, ok: true }], { here: film }); await z.V.playOn(old, film);
  assert.deepStrictEqual([z.sent, z.V.watch.it, z.toasts[0][0]], [[], film, 'TV isn’t answering. It may be asleep.']);
  z.toasts[0][1].fn(); await tick(10); assert.strictEqual(z.sent.length, 1, 'sent all the same, when asked to');
  // Closed here, and then it couldn't be sent: on with it here.
  const l = easyPage([{ ...old, ok: true }], { here: film, lost: true }); await l.V.playOn(old, film);
  assert.deepStrictEqual(l.played, [['film', 77, true]]);
});

// ---------------------------------------------------------------- several channels at once (the pretend page of n310-together.test.js)
const many = new Function('require', 'vm', 'read', 'fs', slice(read('test/n310-together.test.js'), 'const tick = ', '\n/** The server') + slice(read('test/n310-together.test.js'), '/** multiview.js with its page', "\ntest('multiview: a channel that also") + '\nreturn wall;')(require, vm, read, fs);
test('multiview: stopped by the sleep timer they let go of every connection, and one press has them back', async () => {
  const m = many(['a', 'b'], { a: ['A'], b: ['B'] }, { A: 1, B: 1 });
  await until(() => m.using().length === 2);
  m.V.multiview.rest(); await tick(20);
  assert.deepStrictEqual(bare([m.using(), m.V.multiview.active, m.saved().keys]), [[], false, ['a', 'b']]);
  const pl = slice(read('web/js/player.js'), 'V.setSleep = function', '\n};');
  assert.match(pl, /V\.multiview && V\.multiview\.playing\(\)/); assert.match(pl, /many\.rest\(\)/);
});
test('multiview: channels that stopped while they were on come back once the line is there again, one after another; not one that never came', async () => {
  const src = read('web/js/multiview.js'), f = slice(src, 'function revive(due) {', '\n  function failed(') + '\nreturn revive;';
  const now = Date.now(), tile = (k, x) => ({ it: { k, n: k }, revs: 0, tries: 4, ...x }), did = [];
  const tiles = [tile('a', { lost: now - 5000 }), tile('b', { lost: 0 }), tile('c', { lost: now - 40e3 }), tile('d', { lost: now - 40e3, revs: 1 })];
  const revive = new Function('tiles', 'active', 'msg', 'V', 'claim', 'failed', 'start', 'report', f)(tiles, true, () => {}, { t: (s) => s }, async (it) => { did.push('ask ' + it.k); return it.k === 'd' ? { full: true } : { alt: 2 }; }, (t) => did.push('full ' + t.it.k), (t) => did.push('start ' + t.it.k), async () => {});
  revive(true); await tick(5);
  assert.deepStrictEqual(did, ['ask c', 'start c'], 'by itself, half a minute later');
  did.length = 0; revive(); await tick(5);
  assert.deepStrictEqual(did, ['ask a', 'start a', 'ask d', 'full d']); assert.deepStrictEqual([tiles[0].tries, tiles[0].alt], [0, 2]);
  assert.match(src, /V\.on\('rt:connected', function \(\) \{ if \(active\) \{ report\(\); revive\(\); \} \}\)/);
  assert.match(src, /return t\.was && t\.tries < 4 \? again\(t\) : failed\(/);
});

test('a new episode, or a wish come true, while a film fills the screen: said once it’s over, not across the picture', async () => {
  const src = slice(read('web/js/homelists.js'), '  var missed = false;', '\n  V.alertsPreview'), on = {}, said = [], asked = [];
  const V = { on: (n, f) => { (on[n] = on[n] || []).push(f); }, watch: { it: { k: 'film' }, lastTouch: Date.now() }, player: { video: { paused: false } }, notify: (d) => said.push(d.title), api: async (u) => { asked.push(u); } };
  const doc = { hidden: false, addEventListener: (n, f) => { (on[n] = on[n] || []).push(f); } };
  new Function('V', 'S', 'document', 'window', 'Notification', 'countAlerts', 'takeUnseen', 'setTimeout', src)(V, { profile: {} }, doc, {}, null, () => {}, () => asked.push('unseen'), (f) => f());
  const fire = (n) => (on[n] || []).forEach((f) => f());
  V.notify({ kind: 'episode', title: 'New episode of Show' });
  assert.deepStrictEqual([said, asked], [[], []], 'not said, nor taken for said');
  fire('keydown'); assert.deepStrictEqual(asked, [], 'a press in the film doesn’t bring it');
  V.notify({ kind: 'subs', title: 'Subtitles are ready' }); assert.deepStrictEqual(said, ['Subtitles are ready'], 'what’s about this film is');
  V.watch.it = null; fire('stopped'); assert.deepStrictEqual(asked, ['unseen']);
});

test('messages: a reaction to what you’ve sent is said; earlier ones than the last eighty can be had', () => {
  const s = server(['a', 'b']), got = []; s.hub.toProfiles = (to, ev, d) => { if (ev === 'react') got.push(d); };
  const m = s.soc.send('a', { to: 'b', item: { k: 'film', n: 'Film', t: 'movie' } });
  s.soc.react('b', m.id, '❤️'); s.soc.react('b', m.id, '❤️'); s.soc.react('a', m.id, '👍');
  assert.deepStrictEqual(got.map((d) => [d.who, d.emoji, d.n]), [['b', '❤️', 'Film'], [undefined, undefined, undefined], [undefined, undefined, undefined]], 'not taken back, nor one’s own');
  for (let i = 0; i < 200; i++) { s.soc.send('a', { to: 'b', text: 'm' + i }); s.soc.msgs[s.soc.msgs.length - 1].at = 1000 + i; }
  const last = s.soc.thread('b', 'a', Infinity); assert.strictEqual(last.length, 80);
  assert.strictEqual(s.soc.thread('b', 'a', last[1].at).pop().id, last[0].id);
  const src = read('web/js/social.js'); assert.match(src, /'\?before=' \+ msgs\[0\]\.at/); assert.match(src, /data-earlier/);
  // On a phone it opens on the latest: the conversation scrolls, not the page, which had grown as high as all of it.
  const css = read('web/css/p28.css'), high = css.indexOf('.msg-page { height: auto'), fix = /@media \(max-width: 760px\) \{ \.msg-page\.has-conv \{ height: calc\(100vh/.exec(css);
  assert.ok(fix && fix.index > high);
});

test('a film the browser plays itself, whose connection is gone for good: picked up again, though the browser has paused it; one paused by somebody isn’t', async () => {
  const assertT = assert, src = read('web/js/player.js'), turn = () => new Promise((r) => setImmediate(r));
  const rig = new Function('vm', 'src', 'assert', 'turn', slice(read('test/n310-player.test.js'), 'function rig(', '\nconst plays') + '\nreturn rig;')(vm, src, assertT, turn);
  const answers = (u, b) => (/sources/.test(u) ? { sources: [{ alt: -1 }] } : /reach/.test(u) ? { kind: 'hls', relay: true, mse: true, url: 'https://relay/e/1', alt: b.alt } : {});
  // (The listeners that keep note of it, as the player sets them.)
  assert.match(src, /addEventListener\('pause', function \(\) \{ if \(v === self\.video && !v\.error\) self\._stopped = true; \}/); assert.match(src, /self\._stopped = false;/);
  for (const byHand of [false, true]) {
    const r = rig({ api: answers, play: (p, v) => { v.paused = false; v.readyState = 4; v.fire('playing'); } }), v = r.video;
    Object.assign(v, { ended: false, error: null, pause() { this.paused = true; } });
    r.p.load({ k: 'f1', t: 'movie', n: 'Film', u: 'http://p/1.mp4', d: 6000 }, {}); await r.run(5000);
    assert.ok(r.p.started);
    let loads = 0; const load = r.p.load; r.p.load = function () { loads++; return load.apply(this, arguments); };
    r.p._stopped = byHand; v.currentTime = 70;
    v.paused = true; v.error = { code: 2 };
    r.p._fatal(new Error('A network error stopped playback.')); await r.run(4000);
    assert.deepStrictEqual([loads, !!r.p._brokeOff, !!r.p._holdPause && byHand], [byHand ? 0 : 1, byHand, false]);
  }
});

test('"Watch together with A": a "Not now" on A’s screen is told to whoever asked', async () => {
  const h = two.house(['a', 'b']), a = two.person(h, 'a'), b = two.person(h, 'b'), asked = [];
  for (const p of [a, b]) { const api = p.V.api; p.V.api = async (u, op) => { if (u !== '/api/party/ask') return api(u, op); asked.push([p.pid, op.body.to, op.body.no]); if (op.body.no) h.hub.toProfiles([op.body.to], 'party', { kind: 'wont', who: p.pid, party: '' }); else h.hub.toProfiles([op.body.to], 'party', { kind: 'ask', who: p.pid, party: '' }); return {}; }; }
  a.V.watch.it = { k: 'film', n: 'Film', t: 'movie' }; a.pl.started = true; a.video.paused = false;
  await b.V.party.withThem('a'); await until(() => a.ask()); a.press(a.ask(), '[data-no]');
  await until(() => b.toasts.includes('A can’t just now'));
  assert.deepStrictEqual(asked, [['b', 'a', undefined], ['a', 'b', true]]);
  a.emit('party', { kind: 'wont', who: 'b', party: '' }); await tick(5); assert.strictEqual(a.toasts.length, 0, 'not asked by this page: nothing said');
  assert.match(read('server.js'), /if \(ab\.no === true\) \{ const back = to \+ '\|' \+ prof\.id; if \(partyAsks\.delete\(back\)\) hub\.toProfile\(to, 'party', \{ kind: 'wont'/);
});

test('a guest: what’s the household’s own counts as switched off, and watching together isn’t offered; on an episode neither once it’s switched off', () => {
  const src = slice(read('web/js/core.js'), 'var NOT_GUESTS', '\nV.pageOff'), S = { settings: { off: { queue: true }, allowParties: true }, profile: { guest: true } }, V = {};
  new Function('V', 'S', src)(V, S);
  assert.deepStrictEqual(['messages', 'wishlist', 'follow', 'queue', 'viewing'].map(V.areaOff), [true, true, true, true, false]); assert.strictEqual(V.canParty(), false);
  S.profile = {}; assert.deepStrictEqual(['messages', 'queue'].map(V.areaOff), [false, true]); assert.strictEqual(V.canParty(), true);
  S.settings.allowParties = false; assert.strictEqual(V.canParty(), false);
  for (const f of ['ui', 'episodes', 'watch', 'browse']) assert.match(read(`web/js/${f}.js`), /V\.canParty\(\)/);
});

test('signing in on a console starts with the code for the phone, as on a TV', () => {
  const src = read('web/login.js'), re = new RegExp(/if \(\/(SMART-TV[^/]+)\/i\.test/.exec(src)[1], 'i');
  assert.deepStrictEqual(['Mozilla/5.0 (PlayStation; PlayStation 4/11.50)', 'Mozilla/5.0 (Windows NT 10.0; Xbox; Xbox One)', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Mozilla/5.0 (iPhone)'].map((u) => re.test(u)), [true, true, false, false]);
});

test('a shared list: a title can be taken off it, with a way back; what somebody else does to one is there at once', async () => {
  const src = slice(read('web/js/ui.js'), 'V.sharedLists = function', '\nV.addToSharedList') + '\n' + slice(read('web/js/mine.js'), "V.on('shared-lists', ", "\nV.route('mine'"), on = {}, asked = [], toasts = [], drawn = [];
  let lists = [{ id: 'l', name: 'Movie night', items: [{ k: 'a' }, { k: 'b' }] }];
  const S = { profile: {} }, V = {
    t: (s, x) => s.replace(/\{(\w+)\}/g, (m, k) => x[k]), on: (n, f) => { (on[n] = on[n] || []).push(f); }, emit: (n) => (on[n] || []).forEach((f) => f()), debounce: (f) => f, updateUnread() {}, toast: (x, o) => toasts.push([x, o]), fail: (e) => { throw e; }, redraw: () => drawn.push(1),
    api: async () => ({ lists: bare(lists) }), put: async (u, b) => { asked.push([u, b]); lists = lists.map((l) => ({ ...l, items: b.remove ? l.items.filter((x) => x.k !== b.remove) : [b.add].concat(l.items) })); },
  };
  new Function('V', 'S', 'location', 'document', src)(V, S, { hash: '#/mine/shared' }, { body: { dataset: { page: 'mine' } } });
  await V.loadSharedLists(); assert.deepStrictEqual(V.onSharedLists({ k: 'a' }).map((l) => l.name), ['Movie night']);
  await V.offSharedList(V.sharedLists()[0], { k: 'a' });
  assert.deepStrictEqual([asked, V.onSharedLists({ k: 'a' }), toasts[0][0], drawn.length], [[['/api/lists/l', { remove: 'a' }]], [], 'Taken off “Movie night”', 1]);
  toasts[0][1].action.fn(); await tick(5); assert.strictEqual(V.onSharedLists({ k: 'a' }).length, 1);
  lists = lists.concat([{ id: 'm', name: 'Holidays', items: [] }]); const n = drawn.length;
  V.emit('shared-lists'); await tick(5); assert.deepStrictEqual([V.sharedLists().length, drawn.length], [2, n + 1]);
  V.emit('shared-lists'); await tick(5); assert.strictEqual(drawn.length, n + 1, 'nothing new: left as it is');
});

test('"Only I can pause and skip" can be switched during the party: everyone is told, and sees it', async () => {
  const h = two.house(['a', 'b']), a = two.person(h, 'a'), b = two.person(h, 'b'), p = two.invite(h);
  a.V.party.join(p.id); b.V.party.join(p.id); await until(() => a.pl.started && b.pl.started);
  const panel = (x) => { const box = two.node(), f = { '[data-share]': two.node(), '[data-host-only]': two.node() }; const $ = x.V.$; x.V.$ = (s, n) => (s === '.party-share' ? box : n === box ? f[s] : $(s, n)); return { box, f }; };
  const A = panel(a), B = panel(b), api = a.V.api;
  a.V.api = async (u, op) => { const m = /\/party\/(\w+)\/settings$/.exec(u); if (!m) return api(u, op); h.soc.partySettings('a', m[1], op.body); return {}; };
  a.emit('party', { kind: 'settings', party: p.id, hostOnly: true, share: false }); // (drawn)
  assert.match(A.box.innerHTML, /data-host-only checked>.*Only I can pause and skip/);
  A.f['[data-host-only]'].checked = true; A.f['[data-host-only]'].onchange();
  await until(() => b.toasts.includes('Only A can pause and skip')); assert.match(B.box.innerHTML, /data-host-only checked disabled>.*Only A can pause and skip/);
  A.f['[data-host-only]'].checked = false; A.f['[data-host-only]'].onchange();
  await until(() => b.toasts.includes('Everyone can pause and skip')); assert.doesNotMatch(B.box.innerHTML, /data-host-only/);
});
