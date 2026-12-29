'use strict';
// 3.2.0: the player as it's used — a remote, a thumb. (Pieces of the scripts, run against small stand-ins.)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const player = read('web/js/player.js'), watch = read('web/js/watch.js');
const slice = (s, from, to) => { const a = s.indexOf(from), b = s.indexOf(to, a + 1); assert.ok(a >= 0 && b > a, from); return s.slice(a, b); };
/** One "PP.name = function … };" of player.js. */
const fn = (name) => { const a = player.indexOf(name + ' = function'); assert.ok(a >= 0, name); return player.slice(a, player.indexOf('\n};\n', a) + 4); };

// ---------------------------------------------------------------- held arrows
function keys(o) {
  let now = 1000;
  const ctx = vm.createContext({ PP: {}, Math, Date: { now: () => now }, V: { skipLen: () => 10 } });
  vm.runInContext(['PP.skip', 'PP.arrow', 'PP._arrowStep'].map(fn).join('\n'), ctx);
  const p = Object.assign({ vod: true, started: true, duration: 7200, position: 600, said: [], seeks: [], along: [], osd(t) { this.said.push(t); }, seek(t) { this.seeks.push(t); this.position = t; }, _seekFrom() { return this.position; },
    _along(d) { this.along.push(d); return true; }, _alongEnd() { return false; } }, ctx.PP, o);
  return { p, wait: (ms) => { now += ms; }, hold(dir, ms, every) { for (let t = 0; t < ms; t += every) { p.arrow(dir, { repeat: true }); now += every; } } };
}
test('Left and Right: one press is the skip length, and presses in a row say what they come to', () => {
  const { p, wait } = keys();
  p.arrow(1, {}); wait(300); p.arrow(1, {}); wait(300); p.arrow(1, {});
  assert.deepStrictEqual(p.seeks, [610, 620, 630]);
  assert.deepStrictEqual(p.said, ['+10 s', '+20 s', '+30 s']);
  wait(300); p.arrow(-1, {}); assert.strictEqual(p.said.pop(), '−10 s', 'the other way: from nothing');
  wait(2000); p.arrow(-1, {}); assert.strictEqual(p.said.pop(), '−10 s', 'later: from nothing');
  p.arrow(1, { shiftKey: true }); assert.strictEqual(p.said.pop(), '+60 s');
});
test('held down: steps that grow, as far whatever the remote’s rate, and no jump until it’s let go', () => {
  const far = (dur, ms, every) => { const { p, hold } = keys({ duration: dur }); hold(1, ms, every); assert.strictEqual(p.seeks.length, 0); return p.along.reduce((a, b) => a + b, 0); };
  assert.ok(far(7200, 2000, 33) >= 300, 'five minutes of a film in two seconds');
  assert.ok(far(7200, 600, 33) <= 80, 'a short hold stays close');
  const a = far(7200, 5000, 33), b = far(7200, 5000, 100);
  assert.ok(Math.abs(a - b) / b < 0.35, `30 a second and 10 a second go as far: ${a} and ${b}`);
  assert.ok(far(1500, 2000, 50) < far(7200, 2000, 50), 'a short episode in smaller steps');
  const { p, hold } = keys(); hold(-1, 300, 50); assert.ok(p.along.every((d) => d === -10));
});
test('a channel with nothing to go back in doesn’t say it went back', () => {
  const { p } = keys({ vod: false, liveWindow: null }); p.arrow(-1, {});
  assert.deepStrictEqual([p.said, p.seeks], [[], []]);
});

// ---------------------------------------------------------------- subtitles and audio on one page
test('subtitles and audio: every choice on the first page, the viewer’s languages first', () => {
  const same = slice(player, 'var sameLang = function', '\n/**');
  const ctx = vm.createContext({ PP: {}, S: { profile: { langs: ['en', 'fr'] } }, V: { t: (x) => x, pref: () => '', langName: (l) => l } });
  vm.runInContext(same + '\n' + fn('PP._ccPage'), ctx);
  const x = (label, lang, on) => ({ label, lang, on });
  const pages = { subs: [x('Off', undefined, true), x('Arabic', 'ara'), x('Dutch', 'dut'), x('French', 'fre'), x('English', 'eng')], audio: [x('English'), x('French')], main: [{ label: 'Subtitles', page: 'subs' }, { label: 'Audio', page: 'audio' }, { label: 'Subtitle style' }] };
  const r = ctx.PP._ccPage(pages);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.items.map((i) => i.label))), ['Off', 'English', 'French', 'Arabic', 'Dutch', 'English', 'French', 'Subtitle style']);
  assert.strictEqual(r.groups.length, 3);
  assert.strictEqual(pages.subs[1].label, 'Arabic', 'the list itself (a phone’s remote goes by its order) stays as it was');
  const none = ctx.PP._ccPage({ main: [{ label: 'Subtitles', inert: true }, { label: 'Subtitle style' }] });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(none.items.map((i) => i.label))), ['None', 'Subtitle style']);
});
test('a sound track is its language; its format only where two would read the same', () => {
  const line = slice(player, "    out.audio = { value: V.trackName(ft.audio", '\n  }');
  const V = { t: (s, o) => s.replace('{x}', o && o.x), trackName: (t) => ({ eng: 'English', fre: 'French' }[t.lang] || '') };
  const labels = (audio) => { const out = {}; vm.runInNewContext(line, { out, ft: { audio }, V, self: { audioTrack: 0 } }); return out.audio.items.map((i) => i.label); };
  assert.deepStrictEqual([...labels([{ i: 0, lang: 'eng', codec: 'aac', channels: 2 }, { i: 1, lang: 'fre', codec: 'ac3', channels: 6 }])], ['English', 'French · 5.1']);
  assert.deepStrictEqual([...labels([{ i: 0, lang: 'eng', codec: 'aac', channels: 2 }, { i: 1, lang: 'eng', codec: 'ac3', channels: 2 }, { i: 2, codec: 'ac3', channels: 2 }])], ['English · AAC', 'English · AC3', 'Track 3']);
});

// ---------------------------------------------------------------- the layouts
function layouts(saved, tv = true) {
  const V = { t: (x) => x, on() {}, watch: {}, device: { touch: false }, tvMode: tv, adminTabs: {}, $: () => null };
  vm.runInNewContext(read('web/js/playerlayout.js'), { V, S: { settings: { playerLayout: saved } }, document: { addEventListener() {} }, window: { innerWidth: 1920, innerHeight: 1080, addEventListener() {} } });
  return V;
}
test('a TV has a layout of its own, without what the admin left out on the computer', () => {
  const V = layouts(null);
  V.watch.it = { t: 'episode' }; assert.strictEqual(V.plLayoutId(), 'tv-episode');
  V.watch.it = { t: 'live' }; assert.strictEqual(V.plLayoutId(), 'tv-live');
  assert.strictEqual(V.plLayout('tv-episode')['row-left'].join(), 'play,next,episodes,cc,gear,restart');
  assert.strictEqual(layouts(null, false).plLayoutId(), 'desk-episode');
  const own = { 'desk-episode': { 'row-left': ['play', 'cc'], 'top-right': ['gear'], hidden: ['bookmark'] } };
  const z = layouts(own).plLayout('tv-episode');
  assert.strictEqual(z['row-left'].join(), 'play,next,episodes,cc,gear,restart'); assert.ok(z.hidden.includes('bookmark')); assert.ok(!z['row-right'].includes('bookmark'));
  assert.ok(layouts({ 'desk-episode': { hidden: ['gear', 'cc'] } }).plLayout('tv-episode')['row-left'].includes('gear'), 'what can’t be left out stays');
  own['tv-episode'] = { 'row-left': ['play', 'gear'] };
  assert.strictEqual(layouts(own).plLayout('tv-episode')['row-left'].slice(0, 2).join(), 'play,gear', 'its own goes first');
});
test('every control is once in each layout', () => {
  const V = layouts(null);
  for (const id of Object.keys(V.PL_DEFAULT)) { const all = [].concat(...Object.values(V.PL_DEFAULT[id])); assert.strictEqual(all.filter((c, i) => all.indexOf(c) !== i).join(), '', id); all.forEach((c) => assert.ok(V.PL_CONTROLS[c], id + ' ' + c)); }
});

// ---------------------------------------------------------------- the end of an episode
test('“Skip credits” isn’t shown under the “Up next” card, and is once that’s been put away', () => {
  const src = slice(watch, 'V.watchTick = function', '/** What plays after this');
  const skip = { hidden: true, dataset: {}, focus() {} }, up = { hidden: true };
  const doc = { activeElement: skip };
  const prefs = {};
  const V = { t: (x) => x, icon: () => '', device: {}, watch: { it: { t: 'episode' }, skipped: {}, upnextDismissed: false }, player: { vod: true, host: {}, video: { playbackRate: 1 }, el: { focus() { doc.activeElement = this; } }, markers: { intro: { start: 0, end: 60 }, credits: { start: 1100, end: 1200 } }, seek() {} },
    $: (s) => (s === '.vp-skip' ? skip : up), pref: (k) => prefs[k], upNext: () => ({ k: 'b' }), stillHere() {}, shown: 0, showUpNext() { this.shown++; up.hidden = false; } };
  vm.runInNewContext(src, { V, document: doc, Math });
  V.watchTick(10, 1200); assert.strictEqual(skip.hidden, false); assert.strictEqual(skip.dataset.kind, 'intro');
  V.watchTick(70, 1200); assert.strictEqual(skip.hidden, true); assert.strictEqual(doc.activeElement, V.player.el, 'the remote goes back to the picture');
  V.watchTick(1110, 1200); assert.strictEqual(skip.hidden, true); assert.strictEqual(V.shown, 1);
  V.watch.upnextDismissed = true; V.watchTick(1111, 1200); assert.strictEqual(skip.hidden, false); assert.strictEqual(skip.dataset.kind, 'credits');
});

// ---------------------------------------------------------------- the page itself
test('a touch that brings the controls back doesn’t press them', () => {
  assert.match(player, /if \(self\._idleAtTouch\) \{ self\.el\.classList\.add\('fresh'\)/);
  assert.match(read('web/css/playerui.css'), /\.vp\.fresh \.vp-top, \.vp\.fresh \.vp-ctrl, \.vp\.fresh \.vp-center \{ pointer-events: none; \}/);
});
test('a remote’s arrows stay in a list or a menu that’s open over the picture', () => {
  const src = slice(read('web/js/tv.js'), '  function scope() {', '\n  }\n') + '\n  }\n; out = scope();';
  const pl = { hidden: false, classList: { contains: () => false } }, menu = {};
  const at = (el) => { const ctx = { out: null, V: { $$: () => [], $: (s) => (s === '#player-layer' ? pl : null) }, document: { activeElement: el, body: {} } }; vm.runInNewContext(src, ctx); return ctx.out; };
  assert.strictEqual(at({ closest: (s) => (/\.vp-menu/.test(s) ? menu : null) }), menu);
  assert.strictEqual(at({ closest: () => null }), pl);
});
