'use strict';
// 3.4.0: an evening on all of it together: a PlayStation's ○, OK on the seek bar, Play where nothing could be got ready ahead,
// one countdown to the next episode, things said over the picture that lay on one another, and French where it had stayed English.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = (...f) => fs.readFileSync(path.join(__dirname, '..', ...f), 'utf8');
const js = (f) => read('web', 'js', f);
const css = (f) => read('web', 'css', f).replace(/\/\*[\s\S]*?\*\//g, '');
const slice = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, a); const j = s.indexOf(b, i + a.length); assert.ok(j > i, b); return s.slice(i, j); };
const PS4 = 'Mozilla/5.0 (PlayStation; PlayStation 4/11.50) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0 Safari/605.1.15';
const TV = 'Mozilla/5.0 (SMART-TV; Linux; Tizen 7.0) AppleWebKit/537.36 Chrome/94.0 TV Safari/537.36';

/** V.overBack with a browser's history: back() is its own Back, which the page hears of afterwards. */
function browser(userAgent) {
  const pops = [], E = [{ url: '#/series', state: null }]; let at = 0, now = 1e6;
  const location = { get href() { return E[at].url; }, get hash() { return E[at].url; } };
  const window = { addEventListener: (n, f) => { if (n === 'popstate') pops.push(f); } };
  const history = window.history = { get state() { return E[at].state; }, pushState: (state, _, url) => { E.length = at + 1; E.push({ url, state }); at++; }, back() { if (at > 0) { at--; pops.forEach((f) => f({ state: E[at].state })); } } };
  const V = { device: { touch: false, tv: true }, tvMode: true };
  vm.runInNewContext(slice(js('core.js'), 'V.overBack = ', '\n})();') + '\n})();', { V, window, history, location, navigator: { userAgent }, Date: { now: () => now }, setTimeout: (f) => f() });
  return { V, url: () => E[at].url, go: (url) => { E.length = at + 1; E.push({ url, state: null }); at++; }, back: () => { now += 5000; history.back(); } };
}
test('a PlayStation’s ○ makes the film small on its page; from there it’s a page back. It went to the page before the film’s', () => {
  const b = browser(PS4), shut = []; b.go('#/title/a');
  b.V.overBack(() => shut.push('film')); b.V.overBack(() => shut.push('menu'));
  b.back(); assert.deepStrictEqual([shut, b.url()], [['menu'], '#/title/a']);
  b.back(); assert.deepStrictEqual([shut, b.url()], [['menu', 'film'], '#/title/a']);
  b.back(); assert.deepStrictEqual([shut.length, b.url()], [2, '#/series']);
  const t = browser(TV); t.go('#/title/a'); t.V.overBack(() => {}); assert.strictEqual(t.V.overBack.marked(), false, 'a remote’s Back is a key: nothing of this on a TV');
  assert.match(js('watch.js'), /fullOff = V\.overBack\(function \(\) \{ fullOff = null; if \(V\.tvMode && V\.\$\('\.vp-end:not\(\[hidden\]\)', V\.player\.host\)\) V\.closePlayer\(\); else V\.setMini\(true\); \}\)/);
});

test('OK on the seek bar plays, or pauses: it did nothing', () => {
  const src = js('watch.js'), line = slice(src, "else if (k === ' ' || k === 'k' || k === 'MediaPlayPause'", '\n');
  const press = (on) => { let n = 0; const p = { el: {}, togglePlay: () => n++ }, e = { target: on === 'picture' ? p.el : { closest: (s) => (s === '.vp-' + on ? {} : null) } }; vm.runInNewContext(line.replace(/^else /, ''), { k: 'Enter', e, p }); return n; };
  assert.deepStrictEqual([press('picture'), press('seek'), press('ctrl')], [1, 1, 0]);
  assert.match(src, /k === 'Enter' && \(e\.target === p\.el \|\| e\.target\.closest\('\.vp-seek'\)\)\)\)\) \{ e\.preventDefault\(\); return; \}/, 'held down: once');
});

/** web/js/ahead.js on a TV's title page, with a server that says `why` it gets nothing ready. */
async function page(why) {
  const asked = [], nx = { k: 'f', t: 'movie', n: 'A film', u: 'http://x/1' }, view = { isConnected: true };
  const p = { token: 1, alt: -1, _keepPicks() {}, _askId: () => 'ask', _plan: () => Promise.resolve([{ via: 'session', mode: 'transcode' }]), _directCopy: (x, f, plan) => Promise.resolve(plan), _usualOrder: (x) => x, _notFromStart: (x) => x, _sessionBody: (a, at) => ({ k: 'f', seek: at }) };
  const V = { player: p, watch: {}, ls: { get: (k, d) => d, set() {} }, signMedia: () => true, mostlyConverted: () => true, missing: {}, seemsMissing() {}, playCaps: () => ({}), pref: () => undefined, relayOn: () => false,
    api: (u, b) => { asked.push([u, (b || {}).body || {}]); return Promise.resolve(u === '/api/play/sources' ? { sources: [{ alt: -1, limit: 1 }], reach: null } : { ok: false, why }); } };
  vm.runInNewContext(js('ahead.js'), { V, S: { settings: { ffmpeg: true } }, document: { hidden: false, addEventListener() {} }, window: { addEventListener() {} }, location: { protocol: 'http:', origin: 'http://h' }, navigator: { userAgent: 'x' }, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, Date, Math, JSON, Promise, Object, Error, String });
  assert.strictEqual(V.aheadPage(nx, 0, view, () => {}), true);
  for (let i = 0; i < 30; i++) await Promise.resolve();
  assert.ok(asked.some((x) => x[1].early === 'page'));
  return V.aheadTake(nx, 0);
}
test('a page’s conversion that wasn’t made ahead (too much work, no room) isn’t what Play takes over: “Can’t play this right now: no room”', async () => {
  for (const why of ['heavy', 'busy']) assert.strictEqual(await page(why), null, why);
});
test('…and Play pressed while that’s still being asked: asked for as usual once it’s said', async () => {
  const code = slice(js('player.js'), "var mine = w && w.key === JSON.stringify(body)", '    this._asking = stop;');
  const start = (w) => { const asked = [], box = { w, body: {}, V: { api: (u, o) => { asked.push([u, (o.body || {}).start]); return Promise.resolve({ sessionId: 'mine' }); } }, self: { _askId: () => 'anew' }, JSON, Object, Promise, Error, Date };
    box.w.key = '{}'; vm.runInNewContext('(function () { ' + code + ' this.asked = asked; }).call(this)', box); return box.asked.then((s) => [s.sessionId, asked], (e) => [e.message, asked]); };
  const no = Object.assign(new Error('no room'), { why: 'heavy' });
  assert.deepStrictEqual(await start({ early: true, stop: 's1', p: Promise.reject(no) }), ['mine', [['/api/play/session', 'anew']]]);
  assert.deepStrictEqual(await start({ early: true, stop: 's1', p: Promise.reject(new Error('The provider refused it.')) }), ['The provider refused it.', []], 'a copy that failed has failed');
});

test('one countdown to the next episode: “Play in 6 s” is followed by “in 5 s”, not “Play in 1 s”', () => {
  const src = js('watch.js'), said = {}, box = { hidden: false };
  const up = (t, secs) => { const V = { watch: { it: { t } }, upNext: () => ({ k: 'n' }), player: { host: 'host' }, $: (s) => (s === '.vp-upnext' ? box : said), t: (x, v) => x.replace('{max}', v && v.max) }; vm.runInNewContext(slice(src, 'V.showUpNext = ', '\n};') + '\n};', { V, Math }); V.showUpNext(secs); return said.textContent; };
  assert.deepStrictEqual([up('episode', 1), up('episode', 25), up('movie', 1)], ['Play in 6 s', 'Play in 30 s', 'Play in 1 s']);
  assert.match(src, /count: counted \? 5 : 10/);
});

test('a window opened from the player’s menu gives the remote back to that menu’s button', () => {
  const src = js('core.js'), fin = slice(src, 'var nowhere = function', 'if (o.onClose)'), body = {}, at = { on: body, menu: 0, near: 0 };
  const run = (before, tvMode) => { at.on = body; vm.runInNewContext(fin, { before, document: { get activeElement() { return at.on; }, body, documentElement: { contains: () => true } }, setTimeout: (f) => f(), V: { tvMode, $: () => null, focusNear: () => at.near++, player: { toMenuButton: () => { at.menu++; at.on = {}; } } } }); };
  run({ focus() {}, closest: (s) => (s === '.vp-menu' ? {} : null) }, true); assert.deepStrictEqual([at.menu, at.near], [1, 0], 'its line in the menu is hidden by now');
  const b = { focus() { at.on = b; }, closest: () => null }; run(b, true); assert.deepStrictEqual([at.on === b, at.menu, at.near], [true, 1, 0]);
  run({ focus() {}, closest: () => null }, true); assert.strictEqual(at.near, 1, 'there, and not to be seen: the nearest thing');
});

test('what the player says stands under notes over the picture, not behind them', () => {
  const PP = {}, o = { style: {}, classList: { remove() {} }, offsetParent: { getBoundingClientRect: () => ({ top: 0 }) }, getBoundingClientRect: () => ({ left: 800, right: 1100, top: 190, bottom: 240 }) };
  const notes = { firstChild: {}, getBoundingClientRect: () => ({ left: 680, right: 1240, top: 156, bottom: 420 }) };
  vm.runInNewContext(slice(js('player.js'), 'PP.osd = ', '\n};') + '\n};', { PP, V: { $: (s) => (s === '#toasts' ? notes : o), esc: String }, clearTimeout() {}, setTimeout: () => 0, Math });
  const p = { host: {}, osd: PP.osd };
  p.osd('Robin: New message', 2500); assert.strictEqual(o.style.top, '432px');
  notes.firstChild = null; p.osd('Paused'); assert.strictEqual(o.style.top, '', 'none there: where it always is');
});
test('“Can’t reach the server” is at the top of a video that fills the screen, off its buttons; offline in a phone’s strip, the button fits', () => {
  assert.match(css('base.css'), /body\.watching #netbar \{[^}]*bottom: auto; top: /);
  assert.match(css('p23.css'), /body\.watching\.has-netbar #toasts/);
  assert.match(css('playerui.css'), /#player-layer\.dock \.vp\.asks \.vp-msg \.spinner \{ display: none; \}/);
});
test('the ring around the largest pictures of a TV has room above it, at any size of letters', () => {
  const pad = +/\.tv \.row-scroll \{ padding-top: ([\d.]+)rem;/.exec(css('pages.css'))[1], grow = +/\.tv \.card:focus \.card-art \{ transform: scale\(([\d.]+)\); box-shadow: 0 0 0 4px/.exec(css('pages.css'))[1] - 1;
  const wide = Math.max(...[...css('kids.css').matchAll(/\.tv \.kid-page[^{]*\.card \{ width: ([\d.]+)rem/g)].map((m) => +m[1]), +/\.tv \.row-scroll \.card \{ width: ([\d.]+)rem/.exec(css('pages.css'))[1]);
  for (const px of [16, 24, 36]) assert.ok(pad * px >= wide * 1.5 * px * grow / 2 + 4, px + ' px letters');
});
test('multiview’s bar is dark in every theme, and so are its two layouts: the one that’s on looks on', () => {
  assert.match(css('multiview.css'), /\.mv-lay \.chip\.on \{ background: #f4f4f6;[^}]*color: #0b0b0d/);
});

test('a child opening the app with three minutes left is told three, not five', () => {
  const said = []; const V = { t: (x) => x, tn: (n, a, b) => (n === 1 ? a : b).replace('{n}', n), toast: (m) => said.push(m), watch: { it: {} }, screenTime: {} };
  const code = slice(js('screentime.js'), '[5, 1].forEach(function (n) {', "\n      });") + '\n      });';
  vm.runInNewContext(code, { V, s: { left: 3, reason: 'limit' }, warned: {}, Math }); vm.runInNewContext(code, { V, s: { left: 5, reason: 'limit' }, warned: {}, Math });
  assert.deepStrictEqual(said, ['3 minutes of TV left today.', '5 minutes of TV left today.']);
});
test('“Continue …?” goes when something else is played meanwhile', () => {
  const src = slice(js('main.js'), 'V.offerResume = ', '\n};') + '\n};', on = {}; let open = 0, page = 'b';
  const S = { profile: {}, data: {} }, V = { continueWatching: () => [{ it: { k: 'a', n: 'A film', t: 'movie' } }], progressOf: () => ({ at: Date.now(), p: 100 }), ls: { session: () => null }, t: (x) => x, fmtDur: String, $: () => null, on: (n, f) => { on[n] = f; return () => { delete on[n]; }; }, toast: () => { open++; return () => { open--; }; }, router: { parse: () => ({ args: [page] }) } };
  vm.runInNewContext(src, { V, S, document: { body: { dataset: { page: 'title' } } }, Date, Math }); V.offerResume(); assert.strictEqual(open, 1);
  on.playing(); assert.deepStrictEqual([open, on.playing], [0, undefined]);
  page = 'a'; V.offerResume(); assert.strictEqual(open, 0, 'on its own page the button says it');
});

test('a PIN typed on a remote’s own number keys: OK is next (it pressed the 5 the pad starts on)', async () => {
  const heard = {}, on = { k: '5' }, inp = { value: '', addEventListener() {} }, keys = { '[data-k=ok]': { focus: () => { on.k = 'ok'; } } };
  const d = { addEventListener: (n, f) => { (heard[n] = heard[n] || []).push(f); } };
  const V = { tvMode: true, device: {}, t: (x) => x, tm: (x) => x, tn: (n, a, b) => b, esc: String, icon: () => '', avatar: () => '', pinKept: () => true, ls: { set() {} }, dialog: (o) => { o.onOpen(d, () => {}); }, $: (s) => (s === '.pin-input' ? inp : keys[s] || { innerHTML: '', addEventListener() {} }) };
  vm.runInNewContext(slice(js('profiles.js'), 'V.pinPad = ', '\n};') + '\n};', { V, setTimeout() {}, Array, Math }); V.pinPad({}, '', { title: 'x' });
  for (const k of '2468') heard.keydown.forEach((f) => f({ key: k, target: {}, preventDefault() {} }));
  assert.deepStrictEqual([inp.value, on.k], ['2468', 'ok']);
});
test('a locked film unlocked by pressing Play: back from it, its page doesn’t still say it’s locked', () => {
  const code = slice(js('parental.js'), "V.on('parental', function () {\n", '\n  });') + '\n  });'; let hear, drawn = 0, later, button = {};
  const box = { V: { on: (n, f) => { hear = f; }, $: () => button, router: { refresh: () => drawn++ } }, location: { hash: '#/title/a' }, setTimeout: (f) => { later = f; } };
  vm.runInNewContext(code, box); hear(); assert.strictEqual(drawn, 0, 'not as the film starts'); later(); assert.strictEqual(drawn, 1);
  button = null; later = null; hear(); assert.strictEqual(later, null, 'a page that isn’t locked is left alone');
  box.location.hash = '#/guide'; hear(); assert.strictEqual(drawn, 2);
});

test('French: why a page’s details may be of another film, whichever the reason; genres wherever they’re written', () => {
  const window = { V: { LANGS: { fr: JSON.parse(read('web', 'lang', 'fr.json')).text } } };
  vm.runInNewContext(js('i18n.js'), { window, document: { documentElement: { getAttribute: () => 'fr' }, cookie: '' }, location: {}, console, Number, String, RegExp, Math });
  const F = require('../lib/copyfit'), { sameTitle } = require('../lib/titles'), m = { title: 'Zero', y: 2026, d: 7200 }, film = { kind: 'movie', name: 'Zero', year: 2026 };
  const why = [F.verdict(film, m, [{ len: 1200, cls: 'off' }], sameTitle), F.verdict(film, m, [{ len: 1200, cls: 'off' }, { len: 1500, cls: 'off' }], sameTitle), F.verdict(film, { ...m, d: 0 }, [{ castV: 'no', dirV: 'no' }], sameTitle), F.verdict({ kind: 'movie', name: 'Hill', year: 2020 }, { title: 'The Lake', y: 2011 }, [], sameTitle)].flatMap((v) => v.reasons);
  assert.strictEqual(why.length, 5);
  for (const r of why) assert.doesNotMatch(window.V.tm(r), /TMDB’s|provider|copies here|another name/, r);
  assert.match(js('title.js'), /V\.esc\(V\.tm\(x\)\)/);
  for (const f of ['ambient.js', 'onlater.js', 'home.js', 'guide.js']) assert.doesNotMatch(js(f), /\.gn \|\| \[\]\)\.slice\(0, \d\)\.join/, f);
});
