'use strict';
// 3.0.10: the app on a TV with a remote, a console with a controller, and the browsers those have.
// (The scripts run against a small stand-in for the page: boxes with places, classes and a focus.)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// ---------------------------------------------------------------- a small page
const splitTop = (s, sep) => { const out = []; let d = 0, c = ''; for (const ch of s) { if ('([' .includes(ch)) d++; if (')]'.includes(ch)) d--; if (!d && ch === sep) { out.push(c); c = ''; } else c += ch; } out.push(c); return out.map((x) => x.trim()).filter(Boolean); };
function one(el, sel) { // tag#id.class[attr=v]:not(...)
  let m; const re = /^(?:([a-z0-9]+)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:="?([^\]"]*)"?)?\]|:not\(([^()]*(?:\([^()]*\))?[^()]*)\)|(:[\w-]+))/i;
  while (sel) {
    if (!(m = re.exec(sel))) return false;
    if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
    if (m[2] && el.id !== m[2]) return false;
    if (m[3] && !el.cls.has(m[3])) return false;
    if (m[4] && (el.getAttribute(m[4]) === null || (m[5] !== undefined && el.getAttribute(m[4]) !== m[5]))) return false;
    if (m[6] && is(el, m[6])) return false;
    sel = sel.slice(m[0].length);
  }
  return true;
}
const is = (el, sel) => splitTop(sel, ',').some((s) => { const p = splitTop(s, ' '); if (!one(el, p.pop())) return false; let a = el.parentNode; while (p.length) { const q = p.pop(); while (a && !one(a, q)) a = a.parentNode; if (!a) return false; a = a.parentNode; } return true; });
function page({ height = 5000, tv = true } = {}) {
  const w = { y: 0, moves: [], on: {}, late: 0, now: 1000, timers: [] };
  const body = make('body');
  function make(d, rect, at = {}) {
    const [, tag, id, cls] = /^([a-z0-9]+)(?:#([\w-]+))?((?:\.[\w-]+)*)$/.exec(d);
    const el = { nodeType: 1, tagName: tag.toUpperCase(), id: id || '', cls: new Set(cls.split('.').filter(Boolean)), at: { ...(tag === 'a' ? { href: '#' } : {}), ...at }, children: [], parentNode: null, rect: rect || [0, 0, 1920, height], textContent: at.text || '', disabled: false, _hidden: false };
    return Object.assign(Object.defineProperties(el, {
      hidden: { get: () => el._hidden, set: (v) => { el._hidden = v; } }, dataset: { get: () => ({ page: el.at['data-page'] }) },
      offsetParent: { get: () => { for (let a = el; a; a = a.parentNode) if (a._hidden) return null; return el.parentNode ? body : null; } }, isConnected: { get: () => body.contains(el) } }), {
      classList: { contains: (c) => el.cls.has(c), add: (c) => el.cls.add(c), remove: (c) => el.cls.delete(c) },
      getAttribute: (a) => (a === 'class' ? [...el.cls].join(' ') : a === 'hidden' ? (el._hidden ? '' : null) : a in el.at ? el.at[a] : null), setAttribute: (a, v) => { el.at[a] = v; },
      closest: (s) => { for (let a = el; a; a = a.parentNode) if (is(a, s)) return a; return null; }, contains: (x) => { for (; x; x = x.parentNode) if (x === el) return true; return false; },
      add: (...a) => { const c = make(...a); c.parentNode = el; el.children.push(c); return c; }, remove: () => { const p = el.parentNode; p.children.splice(p.children.indexOf(el), 1); el.parentNode = null; if (doc.activeElement === el) doc.activeElement = body; },
      getBoundingClientRect: () => { const [l, t, wd, h] = el.rect, dy = el.fixed ? 0 : w.y; return { left: l, top: t - dy, right: l + wd, bottom: t + h - dy, width: wd, height: h }; },
      focus: () => { doc.activeElement = el; (w.on.focusin || []).forEach((f) => f({ target: el })); }, blur: () => { doc.activeElement = body; }, scrollIntoView() {}, click() { w.clicked = el; } });
  }
  const all = (root) => root.children.flatMap((c) => [c, ...all(c)]);
  const root = new Set(), ls = { m: {}, get(k, d) { return k in this.m ? this.m[k] : d; }, set(k, v) { this.m[k] = v; } };
  const doc = { body, documentElement: { classList: { contains: (c) => root.has(c), add: (c) => root.add(c) }, style: { scrollBehavior: '' } }, activeElement: body, addEventListener: (n, f) => { (w.on[n] = w.on[n] || []).push(f); } };
  const V = { ls, tvMode: tv, device: { tv }, watch: {}, router: {}, t: (s) => s, $: (s, r) => all(r || body).find((e) => is(e, s)) || null, $$: (s, r) => all(r || body).filter((e) => is(e, s)) };
  const scroll = (to) => { w.moves.push(to); w.y = Math.max(0, Math.min(height - 1080, to)); };
  const window = { innerHeight: 1080, innerWidth: 1920, get pageYOffset() { return w.y; }, scrollBy: (x, d) => scroll(w.y + d), scrollTo: (x, t) => scroll(typeof x === 'object' ? x.top : t), performance: { now: () => w.now }, matchMedia: null };
  const ctx = vm.createContext({ V, S: { profile: { id: 'me' } }, document: doc, window, performance: window.performance, location: { hash: '#/x' }, getComputedStyle: (e) => ({ position: 'static', overflowY: e.overflowY || 'visible' }), setTimeout: (f) => { w.timers.push(f); return w.timers.length; }, clearTimeout: (n) => { if (n) w.timers[n - 1] = null; }, Date, console });
  vm.runInContext(read('web/js/tv.js'), ctx);
  const ui = read('web/js/ui.js');
  vm.runInContext(/function markEl\([\s\S]*?\n\}/.exec(ui)[0], ctx);
  for (const n of ['focusMark', 'focusSig', 'focusBack']) vm.runInContext(new RegExp(`V\\.${n} = function[\\s\\S]*?\\n(\\};)|V\\.${n} = function.*?\\n`).exec(ui)[0], ctx);
  const key = (k, o = {}) => { let stop = false, prevented = false; const e = { key: k, keyCode: { Enter: 13, Back: 10009 }[k] || 0, target: doc.activeElement, timeStamp: w.now - w.late, preventDefault() { prevented = true; }, stopPropagation() {}, stopImmediatePropagation() { stop = true; }, ...o }; for (const f of w.on.keydown) { if (stop) break; f(e); } return { prevented, stop }; };
  const bar = body.add('header#topbar', [0, 0, 1920, 114]); bar.fixed = true;
  const home = bar.add('nav.mainnav', [300, 40, 700, 60]).add('a', [310, 40, 100, 60], { 'data-nav': 'home', text: 'Home' }); home.fixed = true;
  const view = body.add('main#view');
  return { V, w, doc, body, view, bar, home, key, ctx, ui, root };
}

test('a TV: Up past tall posters keeps what has the focus on the screen, below the top bar, and comes back to the page’s top', () => {
  const p = page(), title = p.view.add('button.btn', [100, 480, 200, 70]);
  const a = p.view.add('a.card', [100, 900, 270, 480]), b = p.view.add('a.card', [100, 1420, 270, 480]), c = p.view.add('a.card', [100, 1940, 270, 480]);
  c.focus(); p.w.y = 1780; // (the row above is all above the screen's top but its last 120 px)
  const seen = (el) => { const r = el.getBoundingClientRect(); assert.ok(r.top >= 114 && r.bottom <= 1080, `${r.top}–${r.bottom}`); };
  p.key('ArrowUp'); assert.strictEqual(p.doc.activeElement, b); seen(b); assert.strictEqual(p.w.moves.length, 1, 'one scroll, nothing to break it off');
  p.key('ArrowUp'); assert.strictEqual(p.doc.activeElement, a); seen(a);
  p.key('ArrowUp'); assert.strictEqual(p.doc.activeElement, title); assert.strictEqual(p.w.y, 0);
  // (Down: clear of the bottom edge.)
  p.key('ArrowDown'); p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, b); seen(b);
});
test('a TV: something always has the focus — the nearest thing, when what had it is gone from a page drawn again', () => {
  const p = page(); p.view.add('button.btn', [100, 200, 200, 70]); const x = p.view.add('a.card', [100, 900, 270, 400]), y = p.view.add('a.card', [100, 1000, 270, 400]);
  x.focus(); x.remove(); assert.strictEqual(p.doc.activeElement, p.body);
  p.V.focusNear(); assert.strictEqual(p.doc.activeElement, y);
  p.home.focus(); p.V.focusNear(); assert.strictEqual(p.doc.activeElement, p.home, 'only when nothing has it');
  assert.match(p.ui, /V\.focusBack\(view, mark\);[\s\S]{0,700}V\.focusNear, 2\);/);
});
test('search on a TV: Up and Down stay in the keyboard or in the results, Right from the keyboard goes to what was found', () => {
  const p = page(), side = p.view.add('div.sr-side', [100, 230, 500, 700]), keys = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) keys.push(side.add('button.osk-k', [100 + c * 80, 330 + r * 80, 70, 70]));
  const word = side.add('button.sr-sg', [100, 600, 500, 60]);
  const out = p.view.add('div.search-out', [640, 230, 1180, 1500]), all = out.add('div.sr-filters', [640, 230, 1180, 50]).add('div.chips', [640, 230, 500, 50]).add('button.chip', [640, 236, 60, 44]);
  const rows = out.add('div.sr-rows', [640, 300, 1180, 1400]), play = rows.add('section.sr-best', [640, 310, 1180, 300]).add('button.btn', [850, 480, 130, 60]), card = rows.add('a.card', [640, 700, 200, 400]);
  keys[5].focus(); p.key('ArrowRight'); assert.strictEqual(p.doc.activeElement, play, 'the best match, though the chips are nearer');
  p.key('ArrowUp'); assert.strictEqual(p.doc.activeElement, all); p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, play, 'not the keyboard, whose keys are nearer below the chips');
  p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, card);
  keys[12].focus(); p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, word); keys[0].focus(); p.key('ArrowRight'); assert.strictEqual(p.doc.activeElement, keys[1], 'and along the keys as before');
});
test('Settings on a TV: Up and Down stay in the list of parts, or in the part beside it, however much nearer the other column is', () => {
  const p = page(), wrap = p.view.add('div.st-wrap'), side = wrap.add('div.st-side', [60, 200, 400, 700]), box = wrap.add('div.settings', [560, 200, 1000, 800]);
  const n = [0, 1, 2, 3].map((i) => side.add('a.st-n', [60, 220 + i * 80, 400, 70])), one = box.add('button.st-row', [560, 220, 1000, 70]), two = box.add('button.st-row', [560, 620, 1000, 70]);
  one.focus(); p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, two, 'over the picture between them, not into the list');
  p.key('ArrowUp'); assert.strictEqual(p.doc.activeElement, one);
  n[1].focus(); p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, n[2]);
});
test('a TV: the bar at the top goes round — Left from Home is the profile picture, Right from there Home', () => {
  const p = page(), nav = p.home.parentNode, live = nav.add('a', [430, 40, 100, 60], { 'data-nav': 'live' }), me = p.bar.add('button.me-btn', [1800, 40, 60, 60]);
  live.fixed = me.fixed = true; p.view.add('a.card', [100, 300, 200, 300]);
  p.home.focus(); p.key('ArrowLeft'); assert.strictEqual(p.doc.activeElement, me);
  p.key('ArrowRight'); assert.strictEqual(p.doc.activeElement, p.home);
  live.focus(); p.key('ArrowLeft'); assert.strictEqual(p.doc.activeElement, p.home, 'one at a time in between');
  const pc = page({ tv: false }), pic = pc.bar.add('button.me-btn', [1800, 40, 60, 60]); pic.fixed = true;
  pc.home.focus(); pc.key('ArrowLeft'); assert.notStrictEqual(pc.doc.activeElement, pic, 'only with a remote');
});
test('a slow TV: Home in the top bar keeps the focus however long the first drawing takes, and until a key is pressed', () => {
  const p = page(); const rule = /if \(a && a\.closest && a\.closest\('#topbar'\) && \((.*?)\)\) return;/.exec(p.ui); assert.ok(rule);
  const stays = (a, had, name = 'home') => !!vm.runInNewContext(rule[1], { V: p.V, a, had, r: { name } });
  p.V.focusHomeTab(); assert.strictEqual(p.doc.activeElement, p.home);
  p.V._homeTabAt -= 60000; assert.ok(stays(p.home, p.home), 'a minute later too');
  assert.ok(!stays(p.home, p.home, 'live'), 'another page opened since (a phone as the remote): into that');
  p.key('ArrowRight'); assert.ok(!stays(p.home, p.home), 'the remote is used: a section opened from the bar gets the focus');
  assert.ok(stays(p.home, p.view), 'but not what it has moved to in the bar meanwhile');
});
test('a TV: Back to Home from the bar marks Home with the small player open too', () => {
  const p = page(), pl = p.body.add('div#player-layer.mini', [1500, 800, 400, 225]), live = p.bar.add('a', [420, 40, 100, 60], { 'data-nav': 'live' });
  live.focus(); p.V.focusHomeTab(); assert.strictEqual(p.doc.activeElement, p.home);
  live.focus(); pl.cls.delete('mini'); p.V.focusHomeTab(); assert.strictEqual(p.doc.activeElement, live, 'not over the full one');
});
test('Live TV: Right from any channel goes to the panel about it, and Left back to that channel', () => {
  const p = page(); p.view.add('input', [1270, 130, 390, 64], { type: 'search' });
  const chs = [0, 1, 2, 3, 4, 5].map((i) => p.view.add('a.chr', [410, 217 + i * 132, 980, 130], { 'data-k': 'c' + i }));
  const ci = p.view.add('aside.ch-info', [1416, 217, 408, 670], { 'data-k': 'c1' }), watch = ci.add('button', [1446, 656, 348, 60]), heart = ci.add('button', [1446, 730, 348, 60]);
  chs[1].focus(); p.key('ArrowRight'); assert.strictEqual(p.doc.activeElement, watch);
  p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, heart);
  p.key('ArrowLeft'); assert.strictEqual(p.doc.activeElement, chs[1]);
  assert.match(read('web/js/browse.js'), /info\.setAttribute\('data-k', c\.k\)/);
});
test('a TV: closing the player, or making it small, puts the remote back where it was', () => {
  const p = page(); p.view.add('button.grp', [96, 217, 270, 60]); const ch = p.view.add('a.chr', [410, 900, 980, 130], { 'data-k': 'c6' });
  const vp = p.body.add('div#player-layer', [0, 0, 1920, 1080]).add('div.vp', [0, 0, 1920, 1080], { tabindex: '0' });
  ch.focus(); p.V.keepPlace(); vp.focus(); p.V.keepPlace(); // (the second: zapped from the player itself)
  vp.parentNode.cls.add('mini'); p.V.returnToPlace(); assert.strictEqual(p.doc.activeElement, ch);
  // Closed, the page is drawn again: the same channel in the new drawing.
  vp.focus(); ch.remove(); const again = p.view.add('a.chr', [410, 900, 980, 130], { 'data-k': 'c6' });
  p.V.returnToPlace(); assert.strictEqual(p.doc.activeElement, again);
  // Moved on in the meantime: left alone.
  p.home.focus(); p.V.returnToPlace(); assert.strictEqual(p.doc.activeElement, p.home);
  const w = read('web/js/watch.js');
  assert.match(w, /V\.router\.refresh\(\);\n  if \(V\.returnToPlace\) V\.returnToPlace\(\);/); assert.match(w, /if \(!opts\._addr && !opts\.mini && V\.keepPlace\) V\.keepPlace\(\);/);
});
test('OK held down counts on what it was pressed on only; arrows held down don’t queue up behind a slow page', () => {
  const p = page(), card = p.view.add('a.card', [100, 300, 270, 400]), play = p.view.add('button.btn', [500, 300, 200, 70]);
  card.focus(); assert.ok(!p.key('Enter').stop);
  assert.ok(!p.key('Enter', { repeat: true }).stop, 'still on it (the on-screen keyboard’s Delete)');
  play.focus(); assert.ok(p.key('Enter', { repeat: true }).stop, 'the film’s page came up: its Play isn’t pressed');
  assert.ok(!p.key('Enter').stop, 'a press of its own is');
  p.w.late = 300; card.focus();
  assert.ok(p.key('ArrowRight', { repeat: true }).stop); assert.strictEqual(p.doc.activeElement, card);
  p.key('ArrowRight'); assert.strictEqual(p.doc.activeElement, play, 'never a press of its own');
  p.w.late = 20; p.key('ArrowLeft', { repeat: true }); assert.strictEqual(p.doc.activeElement, card);
  // In the player: once for Back, Play/Pause, a digit; again and again for skipping, volume and channels.
  const m = /if \(e\.repeat && \((\/.*?\/)\.test\(k\)/.exec(read('web/js/watch.js')), re = vm.runInNewContext(m[1]);
  for (const k of ['Escape', 'GoBack', 'MediaPlayPause', ' ', '1', 'm']) assert.ok(re.test(k), k);
  for (const k of ['ArrowLeft', 'ArrowUp', 'ChannelUp', 'MediaFastForward', 'j', 'l', '.', 'g']) assert.ok(!re.test(k), k);
});

// ---------------------------------------------------------------- the browsers older TVs have
const { cssFallbacks } = require('../lib/cssfallbacks');
const sheet = () => cssFallbacks(JSON.parse(read('web/order.json')).css.map((f) => read('web/css/' + f)).join('\n'));
test('old TV browsers: inset, gap in a grid and place-items have their older names in front', () => {
  const out = cssFallbacks('.a { position: absolute; inset: 0; } .b { inset: 1px auto calc(2px + 1px) !important; } .c { display: grid; gap: 1rem .5rem; place-items: center; } .d { display: flex; gap: 4px; } .e { row-gap: 3px; box-shadow: inset 0 0 1px red; }');
  assert.match(out, /\.a \{ position: absolute; top: 0; right: 0; bottom: 0; left: 0; inset: 0; \}/);
  assert.match(out, /top: 1px !important; right: auto !important; bottom: calc\(2px \+ 1px\) !important; left: auto !important; inset: 1px auto/);
  assert.match(out, /grid-gap: 1rem \.5rem; gap: 1rem \.5rem; align-items: center; justify-items: center; place-items: center/);
  assert.match(out, /\.d \{ display: flex; gap: 4px; \}/, 'a flex box has its own');
  assert.match(out, /\.e \{ grid-row-gap: 3px; row-gap: 3px; box-shadow: inset 0 0 1px red; \}/);
  // In the app's own: every one of them.
  const css = sheet().replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of css.matchAll(/\{([^{}]*)\}/g)) if (/(^|[;\s])inset\s*:/.test(m[1])) assert.match(m[1], /left: \w+/, m[1].slice(0, 90));
});
test('TVs without CSS grid (Tizen 4, webOS 4): the same columns as wrapping boxes, in a block newer browsers skip', () => {
  const css = sheet(), blocks = [...css.matchAll(/@supports not \(display: grid\) \{ ((?:[^{}]*\{[^{}]*\} ?)+)\}/g)].map((m) => m[1]).join('\n');
  // Posters seven across on a TV (six until 3.1.3), the keyboard ten, the PIN pad three; Live TV's groups beside its channels; the guide in its four parts.
  assert.match(blocks, /html\.tv \.lib \.grid > \* \{ flex: none; width: calc\(14\.2857% - 1\.1rem - \.1px\); margin: 0 1\.1rem 1\.6rem 0; \}/);
  assert.match(blocks, /\.osk-keys > \* \{ flex: none; width: calc\(10% - \.4rem - \.1px\)/);
  assert.match(blocks, /\.pin-keys \{ display: flex; flex-wrap: wrap; max-width: calc\(\(4\.2rem \+ \.7rem\) \* 3 \+ 1px\); \}/);
  assert.match(blocks, /html\.tv \.live-layout > :nth-child\(3n\+2\) \{ flex: 0 0 calc\(\(100% - 11\.5rem - 17rem - 1\.4rem \* 3\) \/ 1 - \.1px\)/);
  assert.match(blocks, /\.guide > :nth-child\(2n\+1\) \{ flex: 0 0 13rem; width: 13rem; min-width: 0; margin: 0 0px 0 0; \}/);
  // (Movies and Series: the list down the side is gone since 2.9, and the posters have its width too.)
  assert.match(blocks, /\.lib \{ display: block; \} \.lib > :nth-child\(n\) \{ width: auto; margin: 0 0 0; \}/);
  assert.ok(!/minmax|\dfr|repeat\(|undefined|NaN|var\(/.test(blocks), 'nothing in them that such a browser wouldn’t know');
  // (Only added: the grid itself is as it was.)
  assert.match(css, /\.osk-keys \{ display: grid; grid-template-columns: repeat\(10, minmax\(0, 1fr\)\)/);
});

// ---------------------------------------------------------------- the on-screen keyboard
test('typing with the remote: the search waits for a pause between presses, and draws two rows at once and the rest after', async () => {
  const s = read('web/js/searchpage.js');
  const wait = /var typeT = null, lastRun = null, waitFrom = 0;\n\s*var runSoon = [^\n]*\n/.exec(s)[0];
  let now = 0; const set = [], ran = [];
  const ctx = vm.createContext({ input: { value: 'a' }, run: (q) => ran.push(q), clearTimeout() {}, setTimeout: (f, ms) => { set.push([f, ms]); return set.length; }, Date: { now: () => now } });
  vm.runInContext(wait + 'this.runSoon = runSoon;', ctx);
  ctx.runSoon({}); assert.strictEqual(set.pop()[1], 120, 'typed on a real keyboard: as before');
  ctx.runSoon(true); assert.strictEqual(set.pop()[1], 350);
  now = 1200; ctx.runSoon(true); const [f, ms] = set.pop(); assert.strictEqual(ms, 120, 'but no later than a good second');
  f(); assert.deepStrictEqual(ran, ['a']);
  // Rows: two, then one at a time; dropped when something else has been typed.
  const part = /var typing = [\s\S]*?var addLater = function \(\) \{[\s\S]*?\n    \};\n/.exec(s)[0];
  const rows = { list: [], appendChild(x) { this.list.push(x.id); }, insertBefore(x) { this.list.push(x.id); } }, timers = [];
  const make = (typing) => { const c = vm.createContext({ V: { tvMode: true, row: (o) => o, $: () => null }, osk: { contains: () => typing }, document: { contains: () => true }, rows, uniq: (x) => x, inCat: () => true, inDec: () => true, any: false, setTimeout: (fn) => timers.push(fn) }); vm.runInContext(`var drawNo = 0, kept = {}, keptOf = null, late = false, D = {}; (function () { ${part}; this.add = add; this.go = function () { if (later.length) addLater(); }; }).call(this); this.again = function () { drawNo++; };`, c); return c; };
  const all = ['top', 'mv', 'sh', 'none', 'ep'];
  let c = make(true); all.forEach((id) => c.add({ id, items: id === 'none' ? [] : [1] }));
  assert.deepStrictEqual(rows.list, ['top', 'mv']);
  c.go(); while (timers.length) timers.shift()(); assert.deepStrictEqual(rows.list, ['top', 'mv', 'sh', 'ep']); assert.strictEqual(c.any, true);
  rows.list = []; c = make(true); all.forEach((id) => c.add({ id, items: [1] })); c.again(); c.go(); assert.deepStrictEqual(rows.list, ['top', 'mv'], 'typed on');
  rows.list = []; c = make(false); all.forEach((id) => c.add({ id, items: [1] })); assert.strictEqual(rows.list.length, 5, 'not with the keyboard: all at once');
});

test('a TV: after a sort, a filter or a category in Movies, the focus is on a title that shows, not nowhere', () => {
  const s = read('web/js/ui.js'), p = page();
  const run = () => vm.runInContext(/var pick = \[[\s\S]*?if \(f\) f\.focus\(\{ preventScroll: true \}\);/.exec(s)[0], p.ctx);
  const side = p.view.add('nav.lib-side', [0, 0, 0, 0]); side.hidden = true; side.add('a.grp.on', [0, 0, 0, 0]);
  p.view.add('button.chip', [100, 200, 200, 60]); const card = p.view.add('a.card', [100, 500, 270, 480]);
  p.V.$$ = ((f) => (q, r) => f(q, r))(p.V.$$); run(); assert.strictEqual(p.doc.activeElement, card);
  side.hidden = false; run(); assert.ok(p.doc.activeElement.cls.has('grp'), 'the chosen group where there is one to see (Live TV)');
});
test('a TV: a dialog’s long text scrolls with Up and Down, not the page behind it', () => {
  const p = page(); p.w.y = 300; const d = p.body.add('dialog.dlg', [600, 300, 700, 500], { open: '' }), b = d.add('div.dlg-b', [600, 350, 700, 300]), ok = d.add('button.btn', [1100, 700, 150, 60]);
  b.scrollTop = 0; b.clientHeight = 300; d.fixed = b.fixed = ok.fixed = true; ok.focus();
  assert.ok(p.key('ArrowDown').prevented); assert.deepStrictEqual([b.scrollTop, p.w.y], [180, 300]);
  p.key('ArrowUp'); assert.strictEqual(b.scrollTop, 0);
});
test('a drop-down or a menu in a dialog opens in that dialog, on top', () => {
  const s = read('web/js/core.js'), menu = /\nV\.menu = function[\s\S]*?\n\};\n/.exec(s)[0];
  const open = (showModal) => {
    const el = () => ({ style: {}, offsetWidth: 100, offsetHeight: 50, on: {}, setAttribute() {}, addEventListener(n, f) { this.on[n] = f; }, querySelector: () => null });
    const host = { dlg: [], body: [] }, dlg = { showModal, appendChild: (m) => host.dlg.push(m) };
    const V = { areaOff: () => false, closeMenus() {}, overBack: () => () => {}, esc: String, icon: () => '', clamp: (v) => v };
    vm.runInNewContext(menu, { V, document: { createElement: el, body: { appendChild: (m) => host.body.push(m) } }, window: { innerWidth: 1920, innerHeight: 1080 }, setTimeout() {} });
    const m = V.menu({ closest: (q) => (q === 'dialog[open]' ? dlg : null), getBoundingClientRect: () => ({ left: 0, right: 100, top: 0, bottom: 20 }) }, [{ label: 'x' }]);
    return { host, m };
  };
  let r = open(() => {}); assert.strictEqual(r.host.dlg[0], r.m);
  let stopped = 0; r.m.on.click({ target: { closest: () => null }, stopPropagation: () => stopped++ }); assert.strictEqual(stopped, 1);
  r = open(undefined); assert.deepStrictEqual([r.host.body.length, r.m.style.zIndex], [1, 1002]);
  assert.ok(!/sel\.closest\('dialog'\)/.test(s));
});
test('a TV: a channel’s page that opens at what’s on now takes the remote along', () => {
  const p = page(), head = p.view.add('header.ch-head', [96, 130, 1700, 300]), watch = head.add('button.btn', [300, 300, 200, 70], { 'data-a': 'play' });
  const cur = p.view.add('li.prog.now', [96, 2000, 1700, 90]), now = cur.add('button.btn', [1500, 2010, 150, 50], { 'data-p': 'live' });
  const go = () => vm.runInContext(/if \(cur[^)]*\) (setTimeout\(function \(\) \{\n[\s\S]*?\n    \}, 50\);)/.exec(read('web/js/browse.js'))[1], Object.assign(p.ctx, { cur, setTimeout: (f) => f() }));
  watch.focus(); go(); assert.strictEqual(p.doc.activeElement, now);
  p.home.focus(); go(); assert.strictEqual(p.doc.activeElement, p.home, 'not when it’s elsewhere by then');
  p.V.tvMode = false; watch.focus(); go(); assert.strictEqual(p.doc.activeElement, watch, 'nor off a TV');
});
