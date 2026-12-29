'use strict';
// 3.2.0, the finished app on a phone: Back closes an open Filter panel before it leaves the page, Enter on the number pad
// stays there, and the bar at the top keeps clear of an iPhone's clock.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

/** The router's ear for a change of address, with a history whose Back and Forward tell the page a moment later. */
function phone(o = {}) {
  const E = ['#/home', '#/movies'], timers = [], drawn = [], on = {}, closers = [];
  let at = 1, now = 1e6;
  const location = { get hash() { return E[at]; } };
  const go = (d) => { timers.push(() => { if (at + d < 0 || at + d >= E.length) return; const was = E[at]; at += d; if (E[at] !== was) on.hashchange(); }); };
  const history = { back: () => go(-1), forward: () => go(1) };
  const V = { device: { touch: o.touch !== false }, tvMode: !!o.tv, $: () => ({ hidden: false }),
    overBack: (f) => { closers.push(f); return () => { closers.splice(closers.indexOf(f), 1); }; },
    router: { fwd: 0, current: '#/movies', stack: ['#/home', '#/movies'], render: () => { drawn.push(location.hash); V.router.current = location.hash; if (V.router.stack[V.router.stack.length - 2] === location.hash) V.router.stack.pop(); else V.router.stack.push(location.hash); V.panelBack(null); } } };
  const ui = read('web/js/ui.js'), a = ui.indexOf("window.addEventListener('hashchange'"), b = ui.indexOf('V.panelBack = function', a), src = ui.slice(a, ui.indexOf('\n};', b) + 3);
  vm.runInNewContext(src, { V, location, history, document: { querySelectorAll: () => [] }, window: { addEventListener: (n, f) => { on[n] = f; }, CloseWatcher: o.CloseWatcher }, Array, Date: { now: () => now } });
  const run = () => { now += 5000; while (timers.length) timers.shift()(); };
  return { V, drawn, closers, back: () => { history.back(); run(); }, link: (h) => { V.router.fwd = now; E.length = at + 1; E.push(h); at++; on.hashchange(); }, filter: (h) => { E[at] = h; V.router.current = h; V.router.stack[V.router.stack.length - 1] = h; }, hash: () => E[at] };
}
test('Back with the Filter panel open closes it, and the page stays with what was chosen; the next Back leaves it', () => {
  const p = phone(); let shut = 0;
  p.V.panelBack(() => shut++);
  p.filter('#/movies?genre=x');
  p.V.panelBack(() => { shut += 10; }); // (drawn again: what closes it now)
  p.back();
  assert.deepStrictEqual([shut, p.hash(), p.drawn.length], [10, '#/movies?genre=x', 0], 'nothing drawn again, nothing lost');
  p.back();
  assert.deepStrictEqual([shut, p.hash(), p.drawn], [10, '#/home', ['#/home']]);
});
test('a link pressed with the panel open goes where it says, and the panel is forgotten', () => {
  const p = phone(); let shut = 0;
  p.V.panelBack(() => shut++);
  p.link('#/title/a'); assert.deepStrictEqual([shut, p.drawn], [0, ['#/title/a']]);
  p.back(); assert.deepStrictEqual([shut, p.hash()], [0, '#/movies']);
  const h = phone(); h.V.panelBack(() => shut++); h.link('#/home'); // (the page before, by its link: no Back)
  assert.deepStrictEqual([shut, h.drawn], [0, ['#/home']]);
});
test('a computer and a TV go back at once; Chrome on Android is told, and told when it’s closed another way', () => {
  for (const o of [{ touch: false }, { tv: true }]) { const p = phone(o); let shut = 0; p.V.panelBack(() => shut++); p.back(); assert.deepStrictEqual([shut, p.hash()], [0, '#/home']); }
  const p = phone({ CloseWatcher: function () {} }); let shut = 0;
  p.V.panelBack(() => shut++); p.V.panelBack(() => shut++); assert.strictEqual(p.closers.length, 1, 'one, however often it’s drawn');
  p.closers[0](); assert.deepStrictEqual([shut, p.V.router.panel], [1, null]);
  p.V.panelBack(() => shut++); p.V.panelBack(null); assert.strictEqual(p.closers.length, 1, 'only the one that was used');
});
test('Movies, Series and My List say when their panel is open, and every page starts without one', () => {
  assert.match(read('web/js/browse.js'), /V\.panelBack\(o \? shutPanel : null\)/); assert.match(read('web/js/browse.js'), /if \(keep\.open\) \{ wirePanel\(\); V\.panelBack\(shutPanel\); \}/);
  assert.match(read('web/js/mine.js'), /V\.panelBack\(st\.edit \|\| st\.open \? shut : null\)/);
  assert.match(read('web/js/searchpage.js'), /V\.panelBack\(sel\.open && !picked \? /);
  assert.match(read('web/js/ui.js'), /V\.pageCleanup = null; \}\n {4}V\.panelBack\(null\);/);
});

test('Enter on the number pad doesn’t go on to the button that opened it', () => {
  const src = /inp\.addEventListener\('keydown', (function \(e\) \{[^\n]*\})\);/.exec(read('web/js/profiles.js'))[1];
  const press = (key, value) => { let stopped = 0, got = null; vm.runInNewContext('(' + src + ')', { inp: { value }, finish: (v) => { got = v; } })({ key, preventDefault: () => stopped++ }); return [stopped, got]; };
  assert.deepStrictEqual(press('Enter', '2468'), [1, '2468']);
  assert.deepStrictEqual(press('Enter', '24'), [1, null]);
  assert.deepStrictEqual(press('5', '24'), [0, null]);
});

test('the name row slides away by its own height: the sections stay under an iPhone’s clock, and a title’s tabs follow them', () => {
  const c = read('web/css/p28.css');
  assert.match(c, /body\.hdr-up #topbar \{ transform: translateY\(-54px\); \}/);
  assert.match(c, /body\.hdr-up:not\(\.docked\) \.tp-tabs \{ top: calc\(var\(--top\) - 54px\); \}/);
});

test('upright, after a change of channel: Start over makes room in the video’s buttons (it’s on the page under it)', () => {
  assert.match(read('web/js/watch.js'), /b\.classList\.toggle\('pb-under', !!l && !l\.hidden\)/);
  assert.match(read('web/css/playerui.css'), /@media \(max-width: 430px\) \{ #player-layer\.dock \.vp-row \.pbtn\.pb-under \{ display: none; \} \}/);
});
