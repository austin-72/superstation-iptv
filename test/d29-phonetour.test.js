'use strict';
// 3.2.0: the app on a phone as a whole — Back closes what's open, strips fade only where there's more, buttons a finger can
// hit, the episode that's playing marked, a bell that stays where it was pressed, and the browser's own text size.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const css = (f) => read('web/css/' + f);

/** A browser's history of one page, as V.overBack uses it: entries of address and state, Back telling the page a moment later. */
function browser(o = {}) {
  const pops = [], timers = [], E = [{ url: '#/movies', state: null }];
  let at = 0;
  const location = { get href() { return E[at].url; }, get hash() { return E[at].url; } };
  const window = { addEventListener: (n, f) => { if (n === 'popstate') pops.push(f); }, CloseWatcher: o.CloseWatcher };
  const history = window.history = { get state() { return E[at].state; }, pushState: (state, _, url) => { E.length = at + 1; E.push({ url, state }); at++; },
    back: () => { timers.push(() => { if (at > 0) { at--; pops.forEach((f) => f({ state: E[at].state })); } }); } };
  let now = 1e6;
  const V = { device: { touch: o.touch !== false }, tvMode: !!o.tv };
  const src = read('web/js/core.js'), a = src.indexOf('V.overBack = '), code = src.slice(a, src.indexOf('\n})();', a) + 6);
  vm.runInNewContext(code, { V, window, history, location, navigator: { userAgent: 'x' }, Date: { now: () => now }, setTimeout: (f) => timers.push(f) });
  const run = () => { now += 100; while (timers.length) timers.shift()(); };
  return { V, run, depth: () => at, state: () => E[at].state, url: () => E[at].url, back: () => { now += 5000; history.back(); run(); }, go: (url) => { E.length = at + 1; E.push({ url, state: null }); at++; } };
}
test('a phone’s Back closes what’s open and the page stays; the next one leaves it', () => {
  const b = browser(); let shut = 0;
  b.go('#/title/x');
  b.V.overBack(() => shut++);
  assert.deepStrictEqual([b.url(), b.V.overBack.marked()], ['#/title/x', true], 'an entry stands for it, with the page’s own address');
  b.back();
  assert.deepStrictEqual([shut, b.url(), b.V.overBack.marked()], [1, '#/title/x', false]);
  b.back();
  assert.deepStrictEqual([shut, b.url()], [1, '#/movies']);
});
test('closed with its own button: its entry goes, so the next Back isn’t for nothing; one over another closes first', () => {
  const b = browser(), log = [];
  b.go('#/title/x');
  const done = b.V.overBack(() => log.push('menu'));
  done(); b.run();
  assert.deepStrictEqual([b.depth(), b.V.overBack.marked(), log.length], [1, false, 0]);
  b.V.overBack(() => log.push('video')); b.V.overBack(() => log.push('settings'));
  assert.strictEqual(b.depth(), 2, 'one entry for both');
  b.back(); assert.deepStrictEqual(log, ['settings']);
  b.back(); assert.deepStrictEqual([log, b.url()], [['settings', 'video'], '#/title/x']);
});
test('two things closed in the same moment (the player with its settings open): one step back, not a page back or out of the app', () => {
  const b = browser();
  b.go('#/title/x');
  const video = b.V.overBack(() => {}), settings = b.V.overBack(() => {});
  settings(); video(); b.run(); b.run();
  assert.deepStrictEqual([b.url(), b.V.overBack.marked(), b.depth()], ['#/title/x', false, 1]);
  const watch = read('web/js/watch.js'), close = watch.slice(watch.indexOf('V.closePlayer = '), watch.indexOf('\n};', watch.indexOf('V.closePlayer = ')));
  assert.match(close, /if \(V\.watch\.side\) V\.closeSide\(\)/, 'a list open beside the video goes with it');
});
test('one thing closing as another opens (a menu that opens a dialog) doesn’t close the second', () => {
  const b = browser(), log = [];
  const done = b.V.overBack(() => log.push('menu'));
  done(); b.V.overBack(() => log.push('dialog')); b.run();
  assert.deepStrictEqual([log, b.V.overBack.marked()], [[], true]);
  b.back(); assert.deepStrictEqual(log, ['dialog']);
});
test('a page opened from a menu takes the place of its entry (ui.js), and only phones and tablets do any of this', () => {
  const ui = read('web/js/ui.js');
  assert.match(ui, /if \(replace \|\| \(V\.overBack\.marked\(\) && location\.hash !== hash\)\) location\.replace\(hash\)/);
  for (const o of [{ touch: false }, { tv: true }]) { const b = browser(o); b.V.overBack(() => {}); assert.strictEqual(b.depth(), 0); }
});
test('a browser that knows Back is for closing (Android) is told instead, and nothing is added to the history', () => {
  const made = [];
  class CloseWatcher { constructor() { made.push(this); this.gone = false; } destroy() { this.gone = true; } }
  const b = browser({ CloseWatcher }); let shut = 0;
  const done = b.V.overBack(() => shut++);
  assert.deepStrictEqual([made.length, b.depth()], [1, 0]);
  made[0].onclose(); assert.strictEqual(shut, 1); done(); assert.strictEqual(made[0].gone, false, 'it has closed: nothing left to take away');
  const again = b.V.overBack(() => shut++); again(); assert.deepStrictEqual([made[1].gone, shut], [true, 1]);
});
test('menus, dialogs, the player’s settings, its lists and the video full screen all close with Back', () => {
  const core = read('web/js/core.js'), watch = read('web/js/watch.js'), player = read('web/js/player.js');
  assert.match(core, /m\._offBack = V\.overBack\(/); assert.match(core, /if \(m\._offBack\) m\._offBack\(\)/);
  assert.match(core, /offBack = V\.overBack\(function \(\) \{ finish\(null\); \}\)/); assert.match(core, /if \(offBack\) offBack\(\)/);
  assert.match(watch, /V\.watch\.sideOff = V\.overBack\(/); assert.match(watch, /fullOff = V\.overBack\(function \(\) \{ fullOff = null; if \(V\.tvMode .*else V\.setMini\(true\); \}\)/);
  assert.match(player, /self0\._menuBack\(\)/);
});

test('strips of sections and chips fade on the side there is more, and only there', () => {
  const src = read('web/js/look.js'), ends = /var ends = function \(el\) \{[^\n]*\};/.exec(src)[0], V = {};
  const strip = (left, wide, all) => { const c = {}; const el = { scrollLeft: left, clientWidth: wide, scrollWidth: all, classList: { toggle: (k, on) => { c[k] = !!on; } } }; vm.runInNewContext(ends + ' ends(el)', { V, el }); return c; };
  assert.deepStrictEqual(strip(0, 360, 500), { 'at-end': false, moved: false });
  assert.deepStrictEqual(strip(60, 360, 500), { 'at-end': false, moved: true });
  assert.deepStrictEqual(strip(140, 360, 500), { 'at-end': true, moved: true });
  assert.deepStrictEqual(strip(0, 360, 360), { 'at-end': true, moved: false }, 'all of it there: no fade at all');
  V.tvMode = true; assert.deepStrictEqual(strip(60, 360, 500), {});
  const p28 = css('p28.css');
  for (const s of ['#topbar .mainnav', '.lib-chips', '.tabs', '.groups']) for (const c of ['.moved', '.at-end', '.moved.at-end']) assert.ok(p28.includes(`${s}${c} { -webkit-mask-image:`), s + c);
});
test('a finger gets 44px: buttons, chips, round buttons and menu lines on any touch screen that isn’t a TV', () => {
  const p21 = css('p21.css');
  for (const s of ['.chip:not(.sm):not(.x)', '.icon-btn:not(.sm):not(.xs)', '.pm-i', '.btn.sm', 'summary']) {
    const m = [...p21.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter((x) => x[1].split(',').some((y) => y.trim().replace(/^[\s\S]*\*\/\s*/, '') === 'html:not(.tv) ' + s));
    assert.ok(m.some((x) => /min-height: 44px/.test(x[2])), s);
  }
  // (In the video's strip the buttons in its middle lie over the dark edges of the bars, which took part of each press.)
  assert.match(css('p27.css'), /#player-layer\.dock \.vp-center \{[^}]*z-index: 5/);
});
test('what lies over the page lets nothing of it through; a channel without a picture can be read in a light look', () => {
  assert.match(css('p27.css'), /#player-layer\.dock \.vp-side \{[^}]*background: #[0-9a-f]{6}/);
  const app = css('app.css');
  assert.match(app, /\.card\.channel \.ini, \.card\.channel \.chno \{ color: var\(--dim\); \}/);
  assert.match(app, /\.card\.channel \.card-art \{ background: linear-gradient\(135deg, var\(--card2\), var\(--card\)\)/, '(on the look’s own colours, so in the look’s own grey)');
});

test('the text size set in the browser is where the app’s own starts, up to twice the usual; big text is told apart', () => {
  const src = read('web/js/settings.js'), fn = (n) => { const a = src.indexOf(`V.${n} = function`); return src.slice(a, src.indexOf('\n};', a) + 3); };
  const look = (browserPx, uiScale, tv) => {
    const cls = {}, style = { fontSize: '16px' }, root = { style, classList: { toggle: (k, on) => { cls[k] = !!on; } } };
    const V = { device: { tv }, lite: () => false, movingBg: () => true };
    vm.runInNewContext(fn('browserFont') + fn('applyLook') + ' V.applyLook();', { V, S: { data: { prefs: { uiScale } } }, document: { documentElement: root }, window: { innerWidth: 1920 }, getComputedStyle: () => ({ fontSize: (style.fontSize || browserPx + 'px') }), Math, parseFloat });
    return [style.fontSize, !!cls.big];
  };
  assert.deepStrictEqual(look(16), ['16px', false]);
  assert.deepStrictEqual(look(16, 1.25), ['20px', false]);
  assert.deepStrictEqual(look(32), ['32px', true]);
  assert.deepStrictEqual(look(20, 1.25), ['25px', true]);
  assert.deepStrictEqual(look(60), ['32px', true], 'no more than twice');
  assert.deepStrictEqual(look(9), ['16px', false], 'and never smaller than it was');
  assert.deepStrictEqual(look(32, 1, true), ['24px', false], 'a TV goes by the width of its screen');
});

test('On later: a bell pressed further down stays under the finger when the list of reminders comes on top', () => {
  const src = read('web/js/onlater.js'), body = /var offRem = V\.on\('reminders', (function \(\) \{[\s\S]*?\n    \})\);/.exec(src)[1];
  const at = (over = {}) => {
    const c = { top: 300, moved: 0, window: { scrollY: 0, scrollBy: (x, y) => { c.moved += y; } }, remBox: { contains: () => false }, rung: { getBoundingClientRect: () => ({ top: c.top }) }, drawRems: () => { c.top += 98; }, document: { activeElement: null, documentElement: { contains: () => true } }, Math, ...over };
    vm.runInNewContext(`(${body})()`, c); return c;
  };
  assert.strictEqual(at().moved, 98);
  assert.strictEqual(at({ rung: null }).moved, 0, 'not set here: nothing to keep in place');
  const own = at({ remBox: { contains: () => true } }); assert.deepStrictEqual([own.moved, own.top], [0, 300], 'one of the list itself: left as it is until later');
});

test('a message shows over an open dialog, and goes back to the page when that closes', () => {
  const core = read('web/js/core.js'), a = core.indexOf('V.toast = function'), src = core.slice(a, core.indexOf('\n};', a) + 3);
  const kid = () => { const e = { children: [], className: '', innerHTML: '', classList: { add() {} }, setAttribute() {}, remove() {}, querySelector: (q) => (q === '.toast-act' && !/toast-act/.test(e.innerHTML) ? null : {}), appendChild(c) { if (c.parentNode) c.parentNode.children = c.parentNode.children.filter((x) => x !== c); c.parentNode = e; e.children.push(c); } }; return e; };
  const body = kid(), box = kid(), dlg = Object.assign(kid(), { showModal() {} }); body.appendChild(box);
  let open = [];
  const V = { $: () => (box.parentNode ? box : null), $$: () => open, esc: String, t: (x) => x, icon: () => '' };
  vm.runInNewContext(src, { V, document: { body, createElement: kid }, setTimeout() {}, Array });
  V.toast('Saved'); assert.strictEqual(box.parentNode, body);
  open = [dlg]; V.toast('Couldn’t save'); assert.strictEqual(box.parentNode, dlg);
  open = []; box.parentNode = null; V.toast('Again'); assert.strictEqual(box.parentNode, body, 'taken away with a dialog: found again');
  assert.match(core, /V\._toasts\.parentNode === d\) document\.body\.appendChild\(V\._toasts\)/);
});
test('the page behind a video that fills the screen is out of reach of Tab — not on a TV, and not once it’s small or closed', () => {
  const w = read('web/js/watch.js'), src = /var behind = function[^\n]*/.exec(w)[0];
  const go = (full, tv) => { const sh = { inert: false }; vm.runInNewContext(src + ' behind(full);', { V: { $: () => sh, tvMode: tv }, full }); return sh.inert; };
  assert.deepStrictEqual([go(true, false), go(false, false), go(true, true)], [true, false, false]);
  assert.match(w, /behind\(!on && !dock && !layer\.hidden\)/); assert.match(w, /fullBack\(false\);\n  behind\(false\);/);
});

test('a tap beside an open menu closes it and does no more; the next tap, a mouse and a remote are as before', () => {
  const core = read('web/js/core.js'), a = core.indexOf('var tapped = 0;'), src = core.slice(a, core.indexOf('\n});', core.indexOf('window.PointerEvent ?', a)) + 4);
  const run = (o = {}) => {
    const on = {}, w = { menu: true, now: 1000 };
    const V = { tvMode: !!o.tv, $: () => (w.menu ? {} : null), closeMenus: () => { w.menu = false; } };
    vm.runInNewContext(src, { V, window: { PointerEvent: o.old ? undefined : 1 }, Date: { now: () => w.now }, document: { addEventListener: (n, f) => { on[n] = f; } } });
    w.tap = (type = 'touch', inMenu = false) => { let stopped = false; const e = { pointerType: type, target: { closest: () => (inMenu ? {} : null) }, preventDefault() {}, stopImmediatePropagation() { stopped = true; } };
      for (const n of o.old ? ['touchstart', 'mousedown'] : ['pointerdown']) on[n](e); w.now += 90; on.click(e); return stopped; };
    return w;
  };
  let w = run(); assert.deepStrictEqual([w.tap(), w.menu, w.tap()], [true, false, false]);
  w = run(); assert.deepStrictEqual([w.tap('touch', true), w.menu], [false, true], 'a choice in the menu is pressed');
  w = run(); assert.strictEqual(w.tap('mouse'), false);
  w = run({ tv: true }); assert.strictEqual(w.tap(), false);
  w = run({ old: true }); assert.strictEqual(w.tap(undefined), true, 'an old iPhone without pointer events');
});
