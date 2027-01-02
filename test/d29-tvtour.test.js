'use strict';
// 3.2.0: an evening on a TV with nothing but a remote: OK held on a card, Back to what was opened, Play chosen, zapping in Live TV's order.
// (The page is the small stand-in of n310-tv.test.js: boxes with places, classes and a focus.)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const stand = read('test/n310-tv.test.js');
const page = new Function('require', '__dirname', stand.slice(0, stand.indexOf("\ntest('")) + '\nreturn page;')(require, __dirname);

/** The stand-in with what holding OK needs: letting go of a key, time passing, and what a click and a right click did. */
function tv() {
  const p = page(), root = p.root, did = [];
  p.ctx.MouseEvent = function (type) { this.type = type; };
  p.V.closeMenus = () => {}; p.V.reduceMotion = () => true;
  const card = (d, r, at) => { const el = p.view.add(d, r, at); el.click = () => did.push('open ' + el.getAttribute('data-k')); el.dispatchEvent = (e) => { did.push(e.type + ' ' + el.getAttribute('data-k')); return false; }; return el; };
  const up = (k) => (p.w.on.keyup || []).forEach((f) => f({ key: k, keyCode: k === 'Enter' ? 13 : 0, target: p.doc.activeElement }));
  const tick = () => { const t = p.w.timers.splice(0); t.forEach((f) => f && f()); };
  p.w.on.keyup = p.w.on.keyup || [];
  return { ...p, root, did, card, up, tick };
}

test('a card on a TV: a short press opens it when the button is let go, held it opens its options and nothing else', () => {
  const p = tv(), a = p.card('a.card', [100, 300, 200, 300], { 'data-k': 'm1' }), b = p.card('a.card', [340, 300, 200, 300], { 'data-k': 'm2' });
  a.focus();
  // No key has been let go yet that we know of: acts at once, as it always did.
  assert.ok(!p.key('Enter').prevented); assert.ok(!p.root.has('holds'));
  p.key('ArrowRight'); p.up('ArrowRight'); assert.strictEqual(p.doc.activeElement, b); assert.ok(!p.root.has('holds'), 'an arrow let go says nothing about OK');
  assert.ok(!p.key('Enter').prevented); p.up('Enter'); assert.ok(p.root.has('holds')); assert.strictEqual(p.V.ls.m.okUp, 1, 'known on this device from now on');
  p.w.timers.length = 0;
  // Short.
  assert.ok(p.key('Enter').prevented); assert.deepStrictEqual(p.did, []); p.up('Enter'); assert.deepStrictEqual(p.did, ['open m2']);
  p.tick(); assert.deepStrictEqual(p.did, ['open m2'], 'no options after it');
  // Held: its options, once; the key's repeats and its letting go do nothing.
  p.did.length = 0; p.key('Enter'); p.tick(); assert.deepStrictEqual(p.did, ['contextmenu m2']);
  const item = p.body.add('div.popmenu', [340, 300, 300, 400]).add('button.pm-i', [340, 300, 300, 40]); item.focus();
  assert.ok(p.key('Enter', { repeat: true }).stop, 'not the first of its options');
  assert.ok(p.key('Enter').stop, 'nor on a TV that doesn’t say it’s a repeat');
  p.up('Enter'); assert.deepStrictEqual(p.did, ['contextmenu m2']);
  assert.ok(!p.key('Enter').prevented, 'a press of its own picks it');
  assert.strictEqual(p.V.ls.m.holdTip, 9, 'they know: it isn’t said any more');
});
test('holding OK is for cards: a button acts as the key goes down; an arrow lets go; drawn again meanwhile, the same one opens', () => {
  const p = tv(), a = p.card('a.chr', [100, 300, 900, 100], { 'data-k': 'c1' }), btn = a.add('button.icon-btn', [900, 320, 60, 60]);
  a.focus(); p.key('Enter'); p.up('Enter');
  btn.focus(); assert.ok(!p.key('Enter').prevented); p.up('Enter'); assert.deepStrictEqual(p.did, []);
  a.focus(); p.key('Enter'); p.key('ArrowDown'); p.up('Enter'); assert.deepStrictEqual(p.did, []);
  a.focus(); p.key('Enter'); a.remove(); const again = p.card('a.chr', [100, 300, 900, 100], { 'data-k': 'c1' }); again.focus(); p.up('Enter');
  assert.deepStrictEqual(p.did, ['open c1']);
  // Every kind of card has options to open.
  const holds = p.V.HOLDS;
  for (const [f, cls] of [['ui.js', 'card '], ['livehome.js', 'lh-c'], ['browse.js', 'chr'], ['episodes.js', 'ep-play'], ['guide.js', 'gp '], ['guide.js', 'g-ch'], ['onlater.js', 'ol-b'], ['onlater.js', 'ol-card']]) { assert.ok(read('web/js/' + f).includes('class="' + cls), f + ' ' + cls); assert.ok(holds.includes('.' + cls.trim()), cls); }
  for (const f of ['ui.js', 'livehome.js', 'episodes.js', 'guide.js', 'onlater.js']) assert.match(read('web/js/' + f), /addEventListener\('contextmenu'/, f);
});
test('a TV: Up into the bar is to the section one is in, not the app’s name; from the right, to Search', () => {
  const p = tv(), nav = p.home.parentNode;
  const brand = p.bar.add('a#brand', [96, 40, 170, 60]); brand.fixed = true;
  const movies = nav.add('a.on', [700, 40, 100, 60], { 'data-nav': 'movies' }), search = p.bar.add('a', [1700, 40, 50, 50], { 'data-nav': 'search' }); movies.fixed = search.fixed = true;
  const left = p.view.add('button.btn', [96, 200, 200, 60]), right = p.view.add('button.btn', [1690, 200, 200, 60]);
  left.focus(); p.key('ArrowUp'); assert.strictEqual(p.doc.activeElement, movies);
  right.focus(); p.key('ArrowUp'); assert.strictEqual(p.doc.activeElement, search);
  p.home.focus(); p.key('ArrowLeft'); assert.strictEqual(p.doc.activeElement, p.home);
});
test('a TV: a column of sections is gone down to its end, and beside it one stays beside it; sideways keeps to the line', () => {
  const p = tv(), nav = p.view.add('nav.st-nav', [100, 200, 240, 700]), a = nav.add('a', [100, 200, 240, 40]), b = nav.add('a', [100, 300, 240, 40]);
  const one = p.view.add('button.btn', [400, 250, 200, 40]), two = p.view.add('button.btn', [400, 420, 200, 40]), top = p.view.add('button.btn', [1600, 130, 200, 40]);
  a.focus(); p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, b, 'past the space before the next heading');
  p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, b);
  p.key('ArrowRight'); assert.ok([one, two].includes(p.doc.activeElement), 'to what’s beside it, not on its line exactly');
  two.focus(); p.key('ArrowRight'); assert.strictEqual(p.doc.activeElement, two, 'not up to the button at the top');
  one.focus(); p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, two); p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, two, 'not into the column');
  two.focus(); p.key('ArrowLeft'); assert.strictEqual(p.doc.activeElement.parentNode, nav);
  one.focus(); p.key('ArrowUp'); assert.strictEqual(p.doc.activeElement, top);
});
test('what plays small in the corner: Right from the end of a line gets to it, Left goes back, and Back at Home stops it', () => {
  const p = tv(), a = p.view.add('button.btn', [100, 300, 200, 60]), b = p.view.add('button.btn', [320, 300, 200, 60]);
  const pl = p.body.add('div#player-layer.mini', [1460, 800, 430, 250]), x = pl.add('button.icon-btn', [1470, 810, 40, 40], { 'data-mini': 'close' }), full = pl.add('button.icon-btn', [1840, 810, 40, 40], { 'data-mini': 'open' }); pl.fixed = x.fixed = full.fixed = true;
  a.focus(); p.key('ArrowRight'); assert.strictEqual(p.doc.activeElement, b); p.key('ArrowRight'); assert.strictEqual(p.doc.activeElement, x);
  p.key('ArrowRight'); assert.strictEqual(p.doc.activeElement, full); p.key('ArrowLeft'); assert.strictEqual(p.doc.activeElement, x); p.key('ArrowLeft'); assert.strictEqual(p.doc.activeElement, b);
  const c1 = p.view.add('a.card', [1500, 500, 200, 280]), c2 = p.view.add('a.card', [1500, 1000, 200, 280]); c1.focus(); p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, c2, 'Down passes it by');
  let closed = 0; p.V.closePlayer = () => { closed++; p.V.watch.it = null; }; p.V.watch = { it: {}, mini: true }; p.body.at['data-page'] = 'home';
  p.home.focus(); p.key('Back'); assert.strictEqual(closed, 1); p.key('Back'); assert.strictEqual(closed, 1);
});
test('something playing small in the corner of a TV: what has the focus is above it, not under it', () => {
  const p = tv(); p.view.add('button.btn', [100, 200, 200, 70]);
  const pl = p.body.add('div#player-layer.mini', [1460, 800, 430, 250]); pl.fixed = true;
  const row = p.view.add('a.card', [1500, 500, 270, 300]), low = p.view.add('a.card', [1500, 830, 270, 200]);
  row.focus(); p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, low);
  assert.ok(low.getBoundingClientRect().bottom <= 800 + 24 - 40 + 1, String(low.getBoundingClientRect().bottom));
});
test('Undo on a TV: under the last whole line on the screen, and back from it to where one was', () => {
  const p = tv(), rows = [300, 700, 1000].map((y, i) => p.card('a.card', [100, y, 200, 280], { 'data-k': 'm' + i }));
  const note = p.body.add('div#toasts', [800, 980, 400, 60]).add('div.toast', [800, 980, 400, 60]), undo = note.add('button.toast-act', [1050, 990, 90, 40]); undo.fixed = note.fixed = true;
  rows[0].focus(); p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, rows[1], 'the next line is on the screen: that');
  p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, undo);
  p.key('ArrowUp'); assert.strictEqual(p.doc.activeElement, rows[1]);
  p.key('ArrowDown'); p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, rows[2], 'on past it');
  p.w.y = 0; rows[1].focus(); p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, undo);
  note.remove(); p.doc.activeElement = p.body; p.V.leaveNote(); assert.strictEqual(p.doc.activeElement, rows[1], 'gone by itself');
  assert.match(read('web/js/core.js'), /if \(on && V\.leaveNote && !V\.leaveNote\(\)/);
});
test('a TV: what had the focus drawn again by itself has it again within a second, or the nearest thing does', () => {
  const p = tv(), a = p.view.add('a', [100, 300, 200, 40], { href: '#/movies?g=drama', text: 'Drama' }), b = p.view.add('button.btn', [100, 400, 200, 60]);
  let now = Date.now(); p.ctx.Date = class extends Date { static now() { return now; } };
  a.focus(); p.V.focusNet(); assert.strictEqual(p.doc.activeElement, a);
  a.remove(); const again = p.view.add('a', [100, 300, 200, 40], { href: '#/movies?g=drama', text: 'Drama' });
  p.V.focusNet(); assert.strictEqual(p.doc.activeElement, p.body, 'the page may see to it itself'); now += 800; p.V.focusNet(); assert.strictEqual(p.doc.activeElement, again);
  again.remove(); p.V.focusNet(); now += 800; p.V.focusNet(); assert.strictEqual(p.doc.activeElement, b);
  // Pushed off the screen by what came in above it: gone after.
  b.focus(); b.rect[1] = 2000; p.V.focusNet(); assert.strictEqual(p.w.y, 0); p.V.focusNet(); const r = b.getBoundingClientRect(); assert.ok(r.top > 100 && r.bottom < 1080, String(r.top));
  // (Moved on by the arrows themselves, to read on: left.)
  p.w.y = 0; b.rect[1] = 400; b.focus(); p.key('ArrowDown'); assert.ok(p.w.y > 500); p.V.focusNet(); p.V.focusNet(); assert.ok(p.w.y > 500);
  // (Not while more of the page is coming.)
  p.w.y = 0; const wait = p.view.add('div.spinner', [100, 700, 50, 50]); p.key('ArrowDown'); assert.strictEqual(p.w.y, 0); wait.remove();
  // Not under a menu, nor behind the player.
  b.remove(); p.view.add('button.btn', [100, 500, 200, 60]); p.body.add('div#player-layer', [0, 0, 1920, 1080]); p.V.focusNet(); now += 800; p.V.focusNet(); assert.strictEqual(p.doc.activeElement, p.body);
});
test('a page scrolled by hand (a PS4’s right stick, a wheel) stays where it is, whatever is chosen far above', () => {
  const p = tv(), a = p.view.add('button.btn', [100, 300, 200, 60]), far = [0, 1, 2, 3, 4, 5].map((i) => p.card('a.card', [100 + (i % 3) * 300, 2100 + (i > 2 ? 420 : 0), 200, 280], { 'data-k': 'f' + i }));
  let now = Date.now(); p.ctx.Date = class extends Date { static now() { return now; } };
  a.focus(); now += 5000; p.V.focusNet();
  p.w.y = 1900; for (let i = 0; i < 6; i++) { now += 400; p.V.focusNet(); } assert.strictEqual(p.w.y, 1900, 'it was at the top again within a second'); assert.strictEqual(p.doc.activeElement, a);
  // What comes in above what's chosen meanwhile doesn't bring it back either; nor does a page drawn again with nothing chosen for a moment.
  a.rect[1] = 700; for (let i = 0; i < 4; i++) { now += 400; p.V.focusNet(); } assert.strictEqual(p.w.y, 1900);
  a.remove(); const again = p.view.add('button.btn', [100, 700, 200, 60]); for (let i = 0; i < 6; i++) { now += 400; p.V.focusNet(); } assert.strictEqual(p.w.y, 1900); assert.strictEqual(p.V.scrolledAway(), true);
  // An arrow goes on from what's on the screen: the nearest of its first line; Up from its last.
  p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, far[0]); assert.ok(p.w.y > 1500); assert.strictEqual(p.V.scrolledAway(), false);
  again.focus(); now += 5000; p.w.y = 0; p.V.focusNet(); p.w.y = 1900; p.V.focusNet(); p.key('ArrowUp'); assert.strictEqual(p.doc.activeElement, far[3]);
  // Pushed off by something new, with the page where it was: still brought back (3.2.0).
  p.w.y = 0; again.focus(); again.rect[1] = 300; now += 5000; p.V.focusNet(); again.rect[1] = 2600; p.V.focusNet(); p.V.focusNet(); assert.ok(p.w.y > 1000, 'brought back to it');
});
test('a page drawn again by itself is as tall as it was until what it shows is there again, and leaves a page scrolled by hand alone', () => {
  const ui = read('web/js/ui.js');
  assert.match(ui, /if \(keepScroll && y0 > 0 && tall > window\.innerHeight\) holdTall\(view, tall, y0\);/);
  assert.match(ui, /if \(behind\) V\.scrolledAway\(true\); else if \(V\.tvMode\) V\.focusSeen\(\);/);
  assert.match(ui, /keepScroll && mark && y0 < 40 && V\.router\.at/, 'a child’s Home too');
  const src = /function holdTall\(view, h, y\) \{[\s\S]*?\n\}/.exec(ui)[0]; let q = [], end = 500;
  const view = { style: {}, get lastElementChild() { return { getBoundingClientRect: () => ({ bottom: end - 2000 }) }; } };
  const hold = new Function('window', 'document', 'setTimeout', src + '; return holdTall;')({ pageYOffset: 2000, innerHeight: 1000 }, { documentElement: { contains: () => true } }, (f) => q.push(f));
  const step = () => q.splice(0).forEach((f) => f());
  hold(view, 4000, 2000); assert.strictEqual(view.style.minHeight, '4000px'); step(); step(); assert.strictEqual(view.style.minHeight, '4000px');
  end = 3100; step(); assert.strictEqual(view.style.minHeight, ''); assert.strictEqual(q.length, 0);
  end = 500; hold(view, 4000, 2000); for (let i = 0; i < 40; i++) step(); assert.strictEqual(view.style.minHeight, '', 'never for good');
});
test('Right now on Home: drawn again each minute, it stays as far along as it was', () => {
  assert.match(read('web/js/rightnow.js'), /if \(along\) V\.\$\('\.rn-secs', el\)\.scrollLeft = along;/);
});

test('back to something that is under what plays small in the corner: it’s shown above it', () => {
  const p = tv(); for (const n of ['scrollNow', 'focusSeen']) vm.runInContext(new RegExp(`V\\.${n} = function[\\s\\S]*?\\n\\};`).exec(p.ui)[0], p.ctx);
  p.body.add('div#player-layer.mini', [1460, 800, 430, 250]).fixed = true; const c = p.view.add('a.card', [1500, 700, 250, 300]);
  c.focus(); p.V.focusSeen(); assert.strictEqual(c.getBoundingClientRect().bottom, 784);
});

// ---------------------------------------------------------------- back
test('Back on a TV: what was opened has the focus — also when it comes a moment later, and not once the remote has been used', () => {
  const p = tv(), ui = p.ui;
  const grab = (re) => vm.runInContext(re.exec(ui)[0], p.ctx);
  p.ctx.rowKeys = () => {};
  for (const n of ['placeEl', 'nearPlace']) grab(new RegExp(`function ${n}\\([\\s\\S]*?\\n\\}`));
  grab(/V\.focusLater = function[\s\S]*?\n\};/);
  const place = { k: 'm7', cls: 'card', row: '', rows: {}, mark: { sig: 'x', row: null }, xy: [400, 600] };
  p.view.add('button.btn', [100, 300, 200, 60]);
  const back = (then) => vm.runInContext('(function (view, place, since, then, other) { V.focusLater(function () { return placeEl(view, place); }, since, then, other); })', p.ctx)(p.view, place, Date.now(), then, () => vm.runInContext('nearPlace', p.ctx)(p.view, place));
  p.V.$ = ((old) => (s, r) => old(s, r))(p.V.$);
  let got = 0; p.V.pressedAt = 0; back(() => got++);
  p.tick(); p.tick(); assert.strictEqual(p.doc.activeElement, p.body, 'its films are still being asked for');
  const film = p.card('a.card', [400, 600, 200, 300], { 'data-k': 'm7' });
  p.tick(); assert.strictEqual(p.doc.activeElement, film); assert.strictEqual(got, 1);
  // Used meanwhile: left where it is.
  film.remove(); const other = p.card('a.card', [700, 600, 200, 300], { 'data-k': 'm8' });
  p.w.timers.length = 0; back(() => got++); p.V.pressedAt = Date.now() + 5; other.focus();
  p.card('a.card', [400, 600, 200, 300], { 'data-k': 'm7' }); p.tick(); p.tick(); assert.strictEqual(p.doc.activeElement, other); assert.strictEqual(got, 1);
  // It isn't there any more (taken off My List on its own page): its neighbour.
  p.view.children.slice().forEach((c) => c.remove()); p.doc.activeElement = p.body; p.V.pressedAt = 0;
  p.card('a.card', [100, 600, 200, 300], { 'data-k': 'm1' }); const near = p.card('a.card', [420, 600, 200, 300], { 'data-k': 'm2' });
  p.w.timers.length = 0; back(() => got++); for (let i = 0; i < 6; i++) p.tick();
  assert.strictEqual(p.doc.activeElement, near);
  // An episode's place is its Play, a button in it.
  p.doc.activeElement = p.body; const ep = p.view.add('div.ep', [100, 1000, 300, 300], { 'data-k': 'e1' }), play = ep.add('button.ep-play', [100, 1000, 300, 170]);
  assert.strictEqual(vm.runInContext('placeEl', p.ctx)(p.view, { k: 'e1', cls: 'ep', mark: { sig: 'gone' } }), play);
  // Opened again rather than gone back to: from its top. And the guide keeps its own place.
  assert.match(ui, /V\.tvMode && !back \? 0 : V\.router\.scroll\[r\.hash\] \|\| 0/);
  assert.match(read('web/js/guide.js'), /V\.router\.isBack && V\.tvMode/);
  assert.match(read('web/js/onlater.js'), /kept = .*\|\| V\.router\.isBack;/);
});
test('a page opened on a TV while the one before was still gliding stays at its top', () => {
  const p = tv(); vm.runInContext(/V\.scrollNow = function[\s\S]*?\n\};/.exec(p.ui)[0], p.ctx);
  p.w.y = 0; p.w.moves.length = 0; p.V.glidedAt = Date.now(); p.V.scrollNow(0); assert.deepStrictEqual(p.w.moves, [1, 0], 'told to go there although it is there');
  p.w.y = 149; p.tick(); assert.strictEqual(p.w.y, 0, 'glided on: back');
  p.w.y = 300; p.V.pressedAt = Date.now() + 1000; p.tick(); assert.strictEqual(p.w.y, 300, 'moved with the remote: left');
  // (3.2.1: nothing was gliding, so it's somebody's own scrolling: the stick of a PS4's pad presses no key.)
  const q = tv(); vm.runInContext(/V\.scrollNow = function[\s\S]*?\n\};/.exec(q.ui)[0], q.ctx);
  q.w.y = 0; q.V.glidedAt = Date.now() - 5000; q.V.scrollNow(0); q.w.y = 300; q.tick(); assert.strictEqual(q.w.y, 300, 'moved by hand: left');
  assert.match(p.ui, /if \(V\.tvMode && !keepScroll\) V\.scrollNow\(y\)/);
});

// ---------------------------------------------------------------- the title's page, options, channels
test('a title’s page on a TV: Play is chosen when it can be pressed, not over what the remote has gone to', () => {
  const src = read('web/js/title.js'), body = /var openedAt = Date\.now\(\)[\s\S]*?\n  \};/.exec(src)[0];
  const run = (o) => {
    const play = { disabled: !!o.disabled, focus() { doc.activeElement = play; } }, elsewhere = {}, b = {}, view = {};
    const doc = { body: b, activeElement: o.on ? elsewhere : b, documentElement: { contains: () => true } };
    const V = { tvMode: o.tv !== false, router: { isBack: !!o.back }, $: (s) => (s === '.tp-play' ? play : null), pressedAt: 0, watch: {} };
    const f = new Function('V', 'document', 'view', body + '\nreturn choosePlay;')(V, doc, view);
    if (o.pressed) V.pressedAt = Date.now() + 1000;
    f(); if (o.then) { play.disabled = false; f(); }
    return doc.activeElement === play;
  };
  assert.ok(run({})); assert.ok(!run({ disabled: true })); assert.ok(run({ disabled: true, then: true }), 'once the episodes are here');
  assert.ok(!run({ on: true })); assert.ok(!run({ pressed: true })); assert.ok(!run({ back: true })); assert.ok(!run({ tv: false }));
  assert.match(src, /if \(back\) back\.focus\(\{ preventScroll: true \}\); \} else choosePlay\(\);/);
});
test('a card’s options on a TV begin with what a short press doesn’t do: a film plays, a channel becomes a favourite', () => {
  const src = read('web/js/ui.js'), body = /V\.itemMenu = function[\s\S]*?\n\};/.exec(src)[0];
  const menu = (it, o = {}) => {
    let out = null;
    const V = { canParty: () => true, tvMode: o.tv !== false, device: { tv: true }, unit: (x) => x, t: (s) => s, inList: () => !!o.fav, midway: (p) => !!p && p.p > 20 && !p.w, progressOf: () => null, inContinue: () => !!o.cw, sharedLists: () => [], areaOff: () => false, showOf: () => ({ n: 'Harbour Lights' }), epLabel: () => 'S1:E2', menu: (a, items) => { out = items.filter(Boolean); } };
    new Function('V', 'S', body)(V, { settings: { allowDownloads: true }, live: [] });
    V.itemMenu({ closest: () => !!o.cw }, it, o.opts); return out.map((x) => x.label || x.header || '-');
  };
  assert.deepStrictEqual(menu({ t: 'movie', k: 'm', n: 'The Lantern' }).slice(0, 4), ['The Lantern', 'Play', 'Add to My List', 'Details']);
  assert.deepStrictEqual(menu({ t: 'live', k: 'c', n: 'Channel One' }).slice(0, 4), ['Channel One', 'Add to favourites', 'Programme guide', 'Watch']);
  assert.deepStrictEqual(menu({ t: 'live', k: 'c', n: 'Channel One' }, { fav: true }).slice(0, 4), ['Channel One', 'Programme guide', 'Watch', 'Remove from favourites'], 'one press too many doesn’t take it away');
  assert.deepStrictEqual(menu({ t: 'episode', k: 'e', n: 'HARBOUR LIGHTS S01E02 1080p' }, { cw: true }).slice(0, 3), ['Harbour Lights · S1:E2', 'Play', 'Remove from Continue Watching']);
  assert.ok(!menu({ t: 'movie', k: 'm', n: 'x' }).includes('Download'), 'nowhere to put it on a TV');
  assert.deepStrictEqual(menu({ t: 'movie', k: 'm', n: 'x' }, { tv: false }).slice(1, 4), ['Play', 'Details', 'Add to My List'], 'as it was elsewhere');
  // A programme: its own first, with its name; "Watch" once.
  const p = menu({ t: 'live', k: 'c', n: 'Channel One' }, { opts: { title: 'The News · Channel One', first: [{ label: 'Remind me', icon: 'bell' }], noPlay: true } });
  assert.deepStrictEqual(p.slice(0, 4), ['The News · Channel One', 'Remind me', '-', 'Add to favourites']); assert.ok(!p.includes('Watch'));
});
test('Channel up and down, and the player’s list, go by Live TV’s order; the list one came from is kept', () => {
  const src = read('web/js/watch.js'), S = { live: [{ k: 'a', t: 'live' }, { k: 'b', t: 'live' }, { k: 'c', t: 'live' }], radio: [], settings: {} }, V = { watch: {}, ls: { get: (k, d) => d }, inList: () => false, eventEmpty: (c) => c.k === 'b' };
  const cl = read('web/js/chanlists.js');
  V.channelsFor = (g) => (g === '__fav' ? [S.live[2], S.live[0]] : S.live); V.chanOrder = (l) => l.slice().reverse();
  new Function('V', 'S', /V\.channelsShown = function[\s\S]*?\n  \};/.exec(cl)[0] + '\n' + /V\.zapList = function[\s\S]*?\n\};/.exec(src)[0] + '\n' + /V\.zapAll = .*/.exec(src)[0])(V, S);
  const ks = (l) => l.map((c) => c.k).join('');
  assert.strictEqual(ks(V.zapList()), 'cba'); assert.ok(V.zapAll());
  assert.strictEqual(ks(V.channelsShown('g:news', 'live')), 'ca', 'no event channel with nothing on');
  assert.strictEqual(ks(V.channelsShown('__fav', 'live')), 'ca', 'yours in your order');
  V.watch.list = [S.live[1], S.live[0]]; assert.strictEqual(ks(V.zapList()), 'ba'); assert.ok(!V.zapAll());
  assert.match(src, /V\.zap = function \(dir\) \{\n  var it = V\.watch\.it;\n  var list = V\.zapList\(\);/);
  assert.match(src, /V\.channelsShown\(sg\.value, ctype\)/);
});
test('on to the next one from the end of this one: this one has been seen', () => {
  const src = read('web/js/watch.js'), saved = [], V = { player: { vod: true, duration: 660, position: 610 }, watch: { it: { k: 'e1', t: 'episode' } }, saveProgress: (it, p, d) => saved.push([it.k, p, d]) };
  new Function('V', /V\.seenToEnd = function[\s\S]*?\n\};/.exec(src)[0])(V);
  V.seenToEnd(); assert.deepStrictEqual(saved, [['e1', 660, 660]]);
  V.player.position = 300; V.seenToEnd(); V.watch.it = { k: 'c', t: 'live' }; V.player.position = 650; V.seenToEnd(); assert.strictEqual(saved.length, 1, 'not from the middle, nor a channel');
  assert.strictEqual(src.match(/V\.seenToEnd\(\);/g).length, 2);
});
test('older TVs: a rule that begins with html.tv gets its spacing too', () => {
  const { cssFallbacks } = require('../lib/cssfallbacks');
  const out = cssFallbacks('.box { display: flex; gap: 4px; } html.tv .box { gap: 1rem; } html .x { display: flex; gap: 2px; }');
  assert.match(out, /html\.no-flexgap\.tv \.box > \* \+ \*[^{]*\{ margin-left: 1rem; \}/); assert.match(out, /html\.no-flexgap \.x > \* \+ \*/);
  assert.ok(!/\.no-flexgap html/.test(out));
});

// ---------------------------------------------------------------- the finished whole (3.2.0)
test('a note over the picture: Down from the player’s buttons goes to it, Up is back; its ▼ shows only then', () => {
  const p = tv(), pl = p.body.add('div#player-layer', [0, 0, 1920, 1080]), vp = pl.add('div.vp', [0, 0, 1920, 1080]);
  const rec = vp.add('div.vp-ctrl', [60, 900, 1800, 100]).add('button.pbtn', [600, 920, 80, 80]); pl.fixed = vp.fixed = rec.fixed = true;
  const note = p.body.add('div#toasts', [800, 100, 400, 60]).add('div.toast', [800, 100, 400, 60]), undo = note.add('button.toast-act', [1050, 110, 90, 40]), x = note.add('button.toast-x', [1150, 110, 40, 40]); undo.fixed = x.fixed = note.fixed = true;
  rec.focus(); assert.ok(p.body.classList.contains('note-below'));
  p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, undo);
  p.key('ArrowRight'); assert.strictEqual(p.doc.activeElement, x); p.key('ArrowLeft'); assert.strictEqual(p.doc.activeElement, undo);
  p.key('ArrowUp'); assert.strictEqual(p.doc.activeElement, rec);
  vp.focus(); assert.ok(!p.body.classList.contains('note-below'), 'on the picture Down is something else');
  assert.match(read('web/css/p29.css'), /body\.watching:not\(\.note-below\) \.toast-dn \{ display: none; \}/);
});
test('Down from a page’s name in the bar: what’s under it, not a lone button at the far right', () => {
  const p = tv(), movies = p.home.parentNode.add('a.on', [700, 40, 100, 60], { 'data-nav': 'movies' }); movies.fixed = true;
  const trailers = p.view.add('a.btn', [1700, 140, 150, 60]), chip = p.view.add('button.chip', [650, 230, 120, 50]), card = p.view.add('a.card', [640, 330, 200, 300]);
  movies.focus(); p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, chip);
  p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, card);
  // (With nothing nearer below, still that one.)
  chip.remove(); card.remove(); movies.focus(); p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, trailers);
});
test('a TV: Back from the card at the end closes the player; a setting chosen in it is what one is on afterwards', () => {
  const w = read('web/js/watch.js'), i = w.indexOf("V.$('.vp-end:not([hidden])', p.host)) V.closePlayer();");
  assert.ok(i > 0 && i < w.indexOf('else V.setMini(true);\n    } else if'));
  assert.match(read('web/js/player.js'), /if \(came\) items\.forEach\(function \(x, i\) \{ if \(x\.page === came\) cameI = i; \}\);/);
});
test('a TV: a page with nothing but its tabs starts on the open one, and a list of channels on a channel, not on its heart', () => {
  const ui = read('web/js/ui.js'), start = /function startFocus\(\) \{.*\n/.exec(ui)[0];
  assert.ok(start.indexOf("'#view .chr'") > 0 && start.indexOf("'#view .chr'") < start.indexOf("'#view button'"));
  assert.ok(start.includes("f = V.$('.tab.on', tabs) || f;"));
});
test('a menu for something longer than the screen is placed by the part of it that shows', () => {
  const menu = /\nV\.menu = function[\s\S]*?\n\};\n/.exec(read('web/js/core.js'))[0];
  const m = { style: {}, offsetWidth: 280, offsetHeight: 560, setAttribute() {}, addEventListener() {}, querySelector: () => null };
  const body = { appendChild() {} }, V = { areaOff: () => false, closeMenus() {}, overBack: () => () => {}, esc: String, icon: () => '', clamp: (v, a, b) => Math.max(a, Math.min(b, v)) };
  vm.runInNewContext(menu, { V, document: { createElement: () => m, body }, window: { innerWidth: 1280, innerHeight: 720 }, getComputedStyle: () => ({ overflowX: 'auto' }), setTimeout() {} });
  const grid = { nodeType: 1, scrollWidth: 9000, clientWidth: 940, getBoundingClientRect: () => ({ left: 272, right: 1216 }) };
  V.menu({ closest: () => null, parentNode: grid, getBoundingClientRect: () => ({ left: -695, right: 2183, top: 407, bottom: 467, width: 2878, height: 60 }) }, [{ label: 'x' }], { align: 'left', beside: true });
  assert.strictEqual(m.style.left, '936px', 'at its end, so its name on the left is still to be seen');
});
test('On later on a TV starts at the first of what it shows: your teams’ games, not a page and a half below them', () => {
  const s = read('web/js/onlater.js');
  assert.match(s, /games = V\.eventsSection && [^;]*V\.eventsSection\(/); assert.match(s, /if \(games && games\.then\) games\.then\(first\);/); assert.match(s, /f = V\.\$\('\.ol-b', view\)/);
  assert.match(read('web/js/follow.js'), /if \(!box\) return null;\n    return loadEvents\(\)/);
});
test('a note lies over the last line: Right goes to what is beside, not to the note; Down does', () => {
  const p = tv(), a = p.view.add('button.ol-b', [600, 900, 550, 110]), b = p.view.add('button.ol-b', [1200, 900, 550, 110]);
  const note = p.body.add('div#toasts', [800, 940, 500, 60]).add('div.toast', [800, 940, 500, 60]), undo = note.add('button.toast-act', [1160, 950, 90, 40]); undo.fixed = note.fixed = true;
  a.focus(); p.key('ArrowRight'); assert.strictEqual(p.doc.activeElement, b); p.key('ArrowRight'); assert.strictEqual(p.doc.activeElement, b); p.key('ArrowLeft'); assert.strictEqual(p.doc.activeElement, a);
  p.key('ArrowDown'); assert.strictEqual(p.doc.activeElement, undo); p.key('ArrowUp'); assert.strictEqual(p.doc.activeElement, a);
});
