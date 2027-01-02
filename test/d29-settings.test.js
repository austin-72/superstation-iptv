'use strict';
// 3.2.0: Settings — one list of everything that can be set (the page, the quick launcher and Search all use it), found by
// everyday words, one part drawn at a time; the profile menu with the people first; a report that needs no typing.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const cut = (f, from, to) => { const s = read(f), i = s.indexOf(from); assert.ok(i >= 0, f + ': ' + from); return s.slice(i, s.indexOf(to, i) + to.length); };

/** The client's settings, in node: what V, S and the page need for the list, its search and the page's drawing. */
function app(o = {}) {
  const el = () => { const x = { innerHTML: '', value: '', hidden: false, style: {}, textContent: '', _on: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, setAttribute() {}, removeAttribute() {}, getAttribute: () => '', addEventListener(n, f) { (x._on[n] = x._on[n] || []).push(f); }, contains: () => false, focus() {}, click() {} }; return x; };
  const parts = {}, kept = { ...(o.session || {}) }, local = { ...(o.local || {}) }, sent = [], went = [], said = [];
  const V = {
    on: () => () => {}, emit() {}, routes: { follow: 1, review: 1 }, route(n, f) { V.routes[n] = f; }, t: (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (v && v[k] !== undefined ? v[k] : m)), tc: (a, b) => b, tn: (n, a) => a.replace('{n}', n),
    ls: { get: (k, d) => (local[k] === undefined ? d : local[k]), set: (k, v) => { local[k] = v; }, del: (k) => { delete local[k]; }, session: (k, v) => (v === undefined ? (kept[k] === undefined ? null : kept[k]) : (kept[k] = v)) },
    esc: (s) => String(s == null ? '' : s), icon: (n) => `<i ${n}>`, avatar: () => '<av>', num: String, langChosen: () => '', langName: (c) => c, langShown: (c) => c, tc: (which, s) => s, areaOff: (a) => !!(o.off || {})[a], pageOff: (a) => !!(o.off || {})[a], device: { name: 'Set', touch: !!o.touch }, tvMode: !!o.tv,
    $: (q) => (parts[q] = parts[q] || el()), $$: () => [], pageHead: (t) => `<h1>${t}</h1>`, debounce: (f) => f, skipLen: () => 10, SKIP_CHOICES: [5, 10, 30], tune: { bufKind: () => 'normal' }, liteCatalog: () => false, bannerTrailerOn: () => true, dockWanted: () => true, soundFx: { supported: true }, canManage: () => !!o.admin, entry: (k) => (o.items || []).find((x) => x.k === k), speedTest() {}, actions: {}, phoneRemoteDialog() {}, remoteKeysHtml: () => 'keys', remoteKeysNow: () => 'Usual', dataSaver: () => false, directHelper: () => false, kidMode: () => false, applyLook() {}, interestsFor: () => ['Comedy'], hrefOf: () => '#', search: { find: () => [], near: () => [] }, prompt: () => Promise.resolve(null),
    setPref: (k, v) => { S.data.prefs[k] = v; sent.push([k, v]); }, pref: (k) => S.data.prefs[k], api: () => Promise.resolve({ list: [] }), put: (u, b) => { sent.push([u, b]); return o.put ? o.put(b) : Promise.resolve({ ...S.profile, ...b, hasPin: !!b.pin }); }, toast: (m) => said.push(m), fail: (e) => said.push('!' + e.message), router: { go: (h) => went.push(h), stack: ['#/settings'], refresh() {} },
  };
  const S = { profile: { id: 'a', name: 'Ann', admin: !!o.admin, hasPin: !!o.pin, kids: !!o.kids, guest: !!o.guest }, data: { prefs: { subStyle: { size: 100 }, quality: 'auto', ...(o.prefs || {}) }, history: o.history || [] }, settings: { defaultLangs: ['en'], subtitles: 1 }, boot: { profiles: [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bo', kids: 1 }, { id: 'c', name: 'Cy', hasPin: 1 }], languages: [], uiLangs: [{ code: 'en', name: 'English' }, { code: 'fr', name: 'Français' }] }, items: [{ t: 'live' }, { t: 'movie' }], live: [{ k: 'l' }] };
  const w = { addEventListener() {}, isSecureContext: true, matchMedia: () => ({ matches: !!o.phone }), scrollTo() {} };
  const ctx = vm.createContext({ V, S, window: w, matchMedia: w.matchMedia, document: { addEventListener() {}, body: { dataset: {} }, documentElement: el(), cookie: '', createElement: el }, navigator: { language: 'en', userAgent: '' }, location: { protocol: 'http:', hash: '#/home' }, history: { replaceState: (a, b, h) => went.push('=' + h) }, setTimeout: (f) => { if (o.later) o.later.push(f); return 1; }, clearTimeout() {}, Set, Map, Promise, console });
  vm.runInContext(cut('web/js/core.js', 'V.norm = function', '\n};'), ctx);
  vm.runInContext(cut('web/js/watch.js', 'V.subChoices = function', '\n};') + cut('web/js/watch.js', 'V.subCss = function', '\n};'), ctx);
  vm.runInContext(cut('web/js/playprefs.js', '  var PAGES = ', '\n  };\n').replace(/^/, '') + cut('web/js/playprefs.js', '  V.openChosen = ', '\n') + cut('web/js/playprefs.js', '  V.startPage = function', '\n  };') + cut('web/js/playprefs.js', '  V.startupPlay = function', '\n  };'), ctx);
  for (const f of ['themes.js', 'settings.js', 'settingsnav.js', 'palette.js', 'problem.js']) vm.runInContext(read('web/js/' + f), ctx);
  V.bindPlayerPrefs = () => {};
  const plain = (x) => JSON.parse(JSON.stringify(x)); // (made in the other context: not equal to one made here)
  return { V, S, plain, parts, sent, went, said, local, ids: () => Array.from(V.settingsList(), (e) => e.id), find: (q) => Array.from(V.settingsFind(q), (e) => e.id) };
}

test('every setting there was before is still there, and each in one place', () => {
  const a = app({ touch: true }), l = a.V.settingsList(), html = l.map((e) => a.V.settingsRow(e)).join('') + l.filter((e) => e.kind === 'fold' && /^(langs|likes)$/.test(e.id)).map((e) => { a.V.langChecks = () => ''; return e.open(); }).join('');
  for (const k of ['data-pref="movingBg"', 'data-pref="bannerTrailer"', 'data-pref="reduceMotion"', 'data-pref="autoplayNext"', 'data-pref="autoSkipIntro"', 'data-pref="autoSkipCredits"', 'data-pref="phoneDock"', 'data-pref="stillWatching"', 'data-pref="newEpisodeAlerts"', 'data-pref="wishlistAlerts"', 'data-pref="presence"', 'data-pref="autoFetchSubs"',
    'data-pref-sel="tvMode"', 'data-pref-sel="idleScreen"', 'data-pref-sel="quality"', 'data-pref-sel="audioLang"', 'data-pref-sel="subLang"', 'data-pref-sel="subsMode"', 'data-pref-sel="dataSaver"', 'data-pref-sel="reminderAction"', 'data-pref-num="skipBack"', 'data-pref-num="skipFwd"', 'data-ls-sel="bufferSize"', 'data-ls-sel="rewindMin"', 'data-ls-sel="onOpen"',
    'data-row="uiScale"', 'data-theme="midnight"', 'data-theme="auto"', 'data-litecat', 'data-askprofile', 'data-uilang', 'data-devname', 'data-name', 'data-a="avatar"', 'data-a="pin"', 'data-a="langs"', 'data-interest', 'data-unknown', 'data-a="pair"', 'data-a="keys"', 'data-a="speedtest"', 'data-a="signout"', 'data-a="delete"', 'data-row="subSize"', 'data-substyle="color"', 'data-substyle="bg"', 'data-substyle="edge"', 'data-substyle="font"', '#/follow', '#/viewing', '#/mine/history']) assert.strictEqual(html.split(k).length - 1, 1, k);
  assert.strictEqual(new Set(a.ids()).size, a.ids().length, 'no id twice');
  assert.ok(l.every((e) => a.V.settingsPart(e.cat)), 'each in a part that exists');
});
test('what a guest, a child and the admin have', () => {
  const guest = app({ guest: true }).ids();
  for (const id of ['profile', 'pin', 'langs', 'presence', 'history', 'newEpisodeAlerts', 'remove']) assert.ok(!guest.includes(id), id);
  assert.ok(guest.includes('uiScale') && guest.includes('quality'));
  assert.ok(app({ admin: true }).ids().includes('children') && !app({ admin: true }).ids().includes('remove') && !app().ids().includes('children'));
  assert.ok(app({ kids: true }).ids().includes('kidSimple') && !app().ids().includes('kidSimple'));
  assert.ok(!app({ off: { follow: true, wishlist: true } }).ids().some((x) => x === 'follow' || x === 'wishlistAlerts'), 'nor what the admin switched off');
});
test('opened without a connection, on its downloads: the list and the launcher still work', () => {
  const a = app(); a.S.boot = null; a.S.settings = { brand: { name: '' } }; a.S.items = []; a.S.live = [];
  assert.ok(a.ids().includes('uiScale')); assert.ok(a.V.palette.entries().length > 20);
});
test('each says what it’s set to', () => {
  const a = app({ pin: true, prefs: { autoplayNext: true, uiScale: 1.3, subStyle: { size: 165 }, dataSaver: true, idleScreen: '20', theme: 'light', subsDefault: true } }), now = (id) => a.V.settingsValue(a.V.settingsList().find((e) => e.id === id));
  assert.deepStrictEqual(['autoplayNext', 'autoSkipIntro', 'uiScale', 'subSize', 'dataSaver', 'idleScreen', 'theme', 'subsMode', 'pin', 'onOpen', 'bufferSize'].map(now), ['On', 'Off', 'Extra large', 'Extra large', 'Always on', 'After 20 minutes', 'Daylight', 'Always on', 'On', 'Home', 'Normal']);
});
test('found by the words people use, a typo too; words that say nothing don’t count', () => {
  const a = app({ admin: true });
  for (const [q, id] of [['how do I make the subtitles bigger?', 'subSize'], ['captions', 'subsMode'], ['turn off autoplay', 'autoplayNext'], ['dark mode', 'theme'], ['letters too small', 'uiScale'], ['password', 'pin'], ['start page', 'onOpen'], ['dubbed', 'audioLang'], ["can't hear the voices", 'clearDialogue'], ['slow internet', 'speedtest'], ["movie won't play", 'report'], ['new tv', 'pair'], ['red button', 'remotekeys'], ['log out', 'signout'], ['screen time', 'children'], ['screensaver', 'idleScreen'], ['blurry', 'quality'], ['subtitels', 'subsMode'], ['app language', 'uilang']]) assert.strictEqual(a.find(q)[0], id, q);
  assert.deepStrictEqual([a.find('zzzz').length, a.find('').length], [0, 0]);
  const stat = a.V.palette.entries(), first = (q) => a.V.palette.results(q, stat)[0].id;
  assert.deepStrictEqual(['bigger subtitles', 'turn off autoplay', 'delete history', 'not working'].map(first), ['set:subSize', 'set:autoplayNext', 'page:history', 'act:report'], 'the quick launcher too');
});
test('the part asked for is all that’s drawn; the addresses there were still open something', () => {
  const drawn = (h, o) => { const a = app(o); a.V.routes.settings(a.V.$('view'), { q: { get: (k) => h[k] || '' } }); return { box: a.parts['[data-stbox]'].innerHTML, a }; };
  assert.match(drawn({}).box, /data-row="pin"/);
  assert.match(drawn({ s: 'look' }).box, /data-row="uiScale"/);
  assert.ok(!/data-row="(pin|quality|devname)"/.test(drawn({ s: 'look' }).box), 'nothing of the other parts');
  assert.match(drawn({}, { session: { 'st.cat': 'play' } }).box, /data-row="quality"/, 'the one last open');
  for (const [s, row] of [['watching', 'quality'], ['privacy', 'presence'], ['sports', 'follow'], ['remote', 'remotekeys'], ['device', 'devname']]) assert.ok(drawn({ s }).box.includes(`data-row="${row}"`), s);
  assert.strictEqual(drawn({}, { phone: true }).box, '', 'a phone starts with the list of parts');
  assert.ok(!/data-row="presence"/.test(drawn({ s: 'privacy' }, { guest: true }).box), 'a guest has no such part: the first there is');
  assert.match(drawn({ s: 'play' }).box, /data-more[\s\S]*Buffer[\s\S]*<div class="st-rest" hidden>[\s\S]*data-ls-sel="bufferSize"/, 'under More, which says what’s in it');
});
test('to one setting: its part, that one asked for', () => {
  const a = app(); a.V.settingsGo('bufferSize'); a.V.settingsGo('gone');
  assert.deepStrictEqual(a.went, ['#/settings?s=play&f=bufferSize', '#/settings']);
});
test('the app opens on another page than Home where that’s wished, once, and only instead of Home', () => {
  const live = app({ local: { onOpen: 'live' } }); live.V.startPage(); live.V.startPage();
  assert.deepStrictEqual(live.went, ['=#/live']);
  for (const o of [{}, { local: { onOpen: 'last' } }, { local: { onOpen: 'live' }, off: { live: true } }, { local: { onOpen: 'nonsense' } }]) { const a = app(o); a.V.startPage(); assert.deepStrictEqual(a.went, []); }
  assert.strictEqual(app({ local: { onOpen: 'channel' } }).V.openChosen(), 'home', 'a channel that’s gone');
  // (A page chosen, and it can't be shown: Home, not a channel chosen some time before.)
  const played = (onOpen) => { const later = [], a = app({ local: { onOpen, onOpenChannel: 'c' }, off: { live: true }, items: [{ k: 'c', t: 'live' }], later }); let n = 0; a.V.watch = {}; a.V.play = () => { n++; }; a.V.startPage(); a.V.startupPlay(); later.forEach((f) => f()); return n; };
  assert.deepStrictEqual([played('live'), played('channel')], [0, 1]);
});
test('a new PIN: the one it has, the new one twice, on the number pad; a slip asks again', async () => {
  const pads = [], a = app({ pin: true, put: (b) => (b.currentPin === '1111' ? Promise.resolve({ id: 'a', hasPin: true }) : Promise.reject(Object.assign(new Error('Wrong PIN'), { status: 403 }))) });
  const says = ['9999', '2222', '2222', '1111', '3333', '3334', '4444', '4444'];
  a.V.pinPad = (p, error, o) => { pads.push(o.title + (error ? ' !' : '')); return Promise.resolve(says.shift()); };
  assert.strictEqual(await a.V.changePin(), true);
  assert.deepStrictEqual(pads.map((x) => x.replace(/ \(.*\)/, '')), ['Current PIN', 'New PIN', 'The new PIN again', 'Current PIN !', 'New PIN', 'The new PIN again', 'New PIN !', 'The new PIN again']);
  assert.strictEqual(JSON.stringify(a.sent[1]), JSON.stringify(['/api/me', { pin: '4444', currentPin: '1111' }]));
  a.V.pinPad = () => Promise.resolve(null);
  assert.strictEqual(await a.V.changePin(), false, 'left: nothing changed');
});
test('the profile menu: the others first, one press each, then a short list', () => {
  const a = app({ admin: true, pin: true }); let items;
  a.V.menu = (b, l) => { items = l.filter(Boolean); };
  vm.runInNewContext(cut('web/js/ui.js', 'V.profileMenu = function', '\n};'), { V: a.V, S: a.S });
  const to = []; a.V.switchProfile = (id) => to.push(id); a.V.leaveProfile = (x) => to.push(x ? 'lock' : 'all');
  a.V.profileMenu({});
  const row = items.find((x) => x.row).row;
  assert.deepStrictEqual(a.plain(row.map((x) => x.label)), ['Bo', 'Cy', 'Everyone']);
  row.forEach((x) => x.fn());
  assert.deepStrictEqual(to, ['b', 'c', 'all']);
  assert.deepStrictEqual(a.plain(items.filter((x) => x.fn).map((x) => x.label)), ['Settings', 'Downloads', 'Admin', 'Lock profile']);
});
test('a problem reported with nothing playing: what it was, from what was watched last, and what’s wrong — no typing', () => {
  const items = [{ k: 'm', t: 'movie', n: 'The Blue Door' }, { k: 'l', t: 'live', n: 'News 5' }], a = app({ items, history: [{ k: 'm' }, { k: 'm' }, { k: 'x' }, { k: 'l' }] });
  let dlg; const sent = []; a.V.dialog = (o) => { dlg = o; }; a.V.reportError = (kind, e, x) => { sent.push([kind, e.message, x]); return true; };
  a.V.reportProblem();
  assert.match(dlg.body, /data-about="0"[\s\S]*The Blue Door[\s\S]*data-about="1"[\s\S]*News 5[\s\S]*data-about="app"/);
  const on = {}, box = { addEventListener: (n, f) => { on[n] = f; } }, note = { value: '', focus() {} };
  a.V.$ = (q) => (q === '[data-note]' ? note : { focus() {}, textContent: '' });
  dlg.onOpen(box);
  const press = (k, v) => on.click({ target: { closest: () => ({ hasAttribute: (x) => x === k, getAttribute: () => v, setAttribute() {} }) } }), send = dlg.actions[1].fn;
  assert.strictEqual(send({}), false, 'about what?');
  press('data-about', '1'); assert.strictEqual(send({}), false, 'what’s wrong?');
  press('data-c', 'sound'); assert.strictEqual(send({}), true);
  assert.deepStrictEqual([sent[0][0], sent[0][1], sent[0][2].item.k, sent[0][2].choice], ['user', 'No sound — News 5', 'l', 'sound']);
  press('data-about', 'app'); assert.strictEqual(send({}), false, 'something else needs words');
});
