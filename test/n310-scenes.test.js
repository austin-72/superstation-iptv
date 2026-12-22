'use strict';
// 3.0.10: the merged app used as a family would, scene by scene (a TV, a phone, a child's tablet, the admin's computer),
// and what looked or worked wrong there.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const js = (f) => fs.readFileSync(path.join(__dirname, '..', 'web', 'js', f), 'utf8');
const css = (f) => fs.readFileSync(path.join(__dirname, '..', 'web', 'css', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
/** What a rule with exactly this selector says (the last one there is). */
const rule = (s, sel) => {
  const re = new RegExp('(?:^|[{},])\\s*' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+') + '\\s*(?:,[^{}]*)?\\{([^{}]*)\\}', 'g');
  let m, last = null;
  while ((m = re.exec(s))) { last = m[1]; re.lastIndex = m.index + 1; }
  return last;
};

test('Home: the rows from the fourth on run to the screen’s edges, as the first three do', () => {
  const r = rule(css('p28.css'), '.rows > .row.cv');
  assert.match(r, /content-visibility:\s*auto/);
  // (What content-visibility draws ends at the box: it has to hold the page's margins, where the posters run on.)
  assert.match(r, /margin-left:\s*calc\(var\(--gutter\) \* -1\)/);
  assert.match(r, /margin-right:\s*calc\(var\(--gutter\) \* -1\)/);
  assert.match(r, /padding-left:\s*var\(--gutter\)/);
  assert.match(r, /padding-right:\s*var\(--gutter\)/);
});

test('"Resume": how far one is can be seen on the button', () => {
  const s = css('p27.css'), btn = rule(css('p28.css'), '.tp-acts .btn.primary');
  assert.match(btn, /background:\s*var\(--accent\)/);
  assert.match(rule(s, '.tp-bar i'), /background:\s*var\(--on\)/); // (it was the button's own colour)
});

test('A TV’s "Right now": the names have the room they have on a computer, and an older TV’s channels aren’t under the next tile', () => {
  const s = css('p29.css');
  assert.match(s, /@media \(min-width: 1000px\) \{ \.rn\.rn-strip \.rn-ch, html\.tv \.rn\.rn-strip \.rn-ch \{ width: 19rem; \}/);
  const sup = s.slice(s.indexOf('@supports not (display: contents)'));
  assert.match(sup.slice(0, sup.indexOf('\n}')), /html\.tv \.rn\.rn-strip \.rn-sec\.rn-now \{ width: auto; \}/);
});

test('A TV’s list of channel groups: the ring round the one with the focus is drawn inside it (outside, the list cuts it off)', () => {
  // The ring is a box-shadow and the outline is off (pages.css): moving the outline did nothing.
  assert.match(css('pages.css'), /\.tv \.grp:focus[^{}]*\{[^{}]*outline:\s*none/);
  assert.match(rule(css('p29.css'), 'html.tv .groups .grp:focus'), /box-shadow:\s*inset 0 0 0 4px/);
});

test('A TV’s tip about the phone doesn’t come over a channel that’s still connecting', () => {
  const s = js('easy.js'), i = s.indexOf('var tipLater'), src = s.slice(i, s.indexOf("V.on('rt:connected'", i));
  const run = (player) => {
    let shown = 0, set = {};
    const el = () => ({ setAttribute() {}, classList: { add() {} }, remove() {} });
    const ctx = { isTV: () => true, V: { player, icon: () => '', t: (x) => x, ls: { get: (k, d) => (k in set ? set[k] : d), set: (k, v) => { set[k] = v; } } }, document: { createElement: el, body: { appendChild() { shown++; } }, addEventListener() {}, removeEventListener() {} }, setTimeout: (f, ms) => { if (ms === 25000) f(); } };
    vm.runInNewContext(src + '; tipLater();', ctx);
    return shown;
  };
  assert.strictEqual(run({ it: null, started: false }), 1);
  assert.strictEqual(run({ it: { k: 'c' }, started: false }), 0);
  assert.strictEqual(run({ it: { k: 'c' }, started: true }), 0);
});

test('Home: "Right now" and the moods run to the screen’s edges at every width, with room for the ring round the first one', () => {
  const s = css('p28.css'), all = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'web', 'order.json'), 'utf8')).css.map(css).join('\n');
  for (const sel of ['.rn.rn-strip .rn-secs', '.moods-row .moods']) {
    const r = rule(s, sel);
    assert.match(r, /margin:\s*0 calc\(var\(--gutter\) \* -1\)/, sel);
    assert.match(r, /padding:\s*\.4rem var\(--gutter\)|padding-left:\s*var\(--gutter\)/, sel);
    assert.strictEqual(rule(all, sel), r, sel + ': nothing later takes it back');
  }
});

test('A phone in TV mode ("On" goes with the profile): the page begins under the top bar’s two rows', () => {
  const s = css('p28.css'), i = s.indexOf('html.tv { --gutter: 5vw;'), m = /@media \(max-width: 760px\) \{ html\.tv \{ --top: calc\((\d+)px/.exec(s.slice(i));
  assert.ok(m && +m[1] >= 100); // (as high as a phone's own, which html.tv's took the place of)
});

test('Multiview in a light look: "Click a channel for its sound" can be read on its black page', () => {
  assert.match(css('multiview.css'), /\.theme-light \.mv-hint\.dim \{ color: rgba\(255,255,255,\.7\); \}/);
});

test('The player’s skip buttons say this profile’s seconds from the moment a title is asked for (while the first one connected, Forward said 30)', () => {
  const on = {}, btn = () => ({ innerHTML: '30', setAttribute(k, v) { this[k] = v; } }), els = { '[data-a=rw]': btn(), '[data-a=ff]': btn() };
  const s = js('tune.js'), i = s.indexOf('// ---------------------------------------------------------------- skip lengths');
  const V = { pref: (k) => (k === 'skipFwd' ? 15 : 0), $: (q) => els[q], t: (x, o) => x.replace(/\{(\w)\}/, (m, k) => o[k]), on: (n, f) => { on[n] = f; }, player: { host: {} } };
  vm.runInNewContext('(function () {' + s.slice(i), { V });
  assert.ok(on.playing, 'as soon as it’s asked for (watch.js: V.emit(\'playing\'))');
  on.playing({ k: 'a' });
  assert.match(els['[data-a=ff]'].innerHTML, />15</);
  assert.strictEqual(els['[data-a=ff]']['aria-label'], 'Forward 15 seconds');
  assert.match(els['[data-a=rw]'].innerHTML, />10</);
});
