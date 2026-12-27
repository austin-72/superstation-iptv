'use strict';
// 3.1.1: older browsers (a PlayStation 4, TVs up to 2021): spaces, pictures and letters where they belong, and less to do at the start.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { cssFallbacks } = require('../lib/cssfallbacks');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const order = JSON.parse(read('web/order.json'));
const all = cssFallbacks(order.css.map((f) => read('web/css/' + f)).join('\n'));

test('space between: from rules apart, in lines that wrap, and gone where another rule changes the box', () => {
  // The gap in one rule, "flex" in another.
  assert.match(cssFallbacks('.nav { display: flex; } .tv .nav { gap: 2rem; }'), /\.no-flexgap \.tv \.nav > \* \+ \*[^{]*\{ margin-left: 2rem; \}/);
  assert.match(cssFallbacks('.w { display: flex; flex-wrap: wrap; gap: 1rem .5rem; }'), /\.no-flexgap \.w > \* \{ margin-right: \.5rem; margin-bottom: 1rem; \}/);
  // Lines that wrapped are a column there: nothing of the lines' own space stays.
  assert.match(cssFallbacks('.a { display: flex; flex-wrap: wrap; gap: 1rem; } .x .a { display: flex; flex-direction: column; gap: 3px; }'), /\.no-flexgap \.x \.a > \* \{ margin-right: 0; margin-bottom: 0; \} \.no-flexgap \.x \.a > \* \+ \* \{ margin-top: 3px; \}/);
  // One pushed to the side stays there; one after what's hidden, or lies over the box, begins at the edge.
  assert.match(cssFallbacks('.h h1 { margin-right: auto; }'), /\.no-flexgap \.h h1 \{ margin-right: auto !important; \}/);
  const over = cssFallbacks(".hero { display: flex; gap: 1rem; }");
  assert.match(over, /\.no-flexgap \[hidden\]:first-child \+ \*, \.no-flexgap \.sr-only:not\(h1\):not\(h2\):first-child \+ \*, \.no-flexgap \.hero-bg:first-child \+ \*[^{]*\{ margin-left: 0; \}/);
  assert.ok(!/margin-left: 0 !important/.test(all), 'only in the boxes it is for: a banner drawn to the screen’s edge stays there');
});

test('a comment never becomes part of a selector', () => {
  const css = '/* one; two { three */\n.a { display: flex; gap: 4px; } .b { content: "/* kept */"; }';
  const out = cssFallbacks(css);
  assert.ok(!/one|\*\/\s*\./.test(out)); assert.match(out, /content: "\/\* kept \*\/"/); assert.match(out, /\.no-flexgap \.a > \* \+ \*/);
  assert.ok(!all.replace(/"[^"]*"/g, '').includes('*/'));
});

test('a value with var() in something the browser hasn’t got: the plain one, rather than none', () => {
  const out = cssFallbacks(':root { --g: 10px; } .p { padding: clamp(1px, var(--g), 5px); }');
  assert.match(out, /@supports not \([^)]*clamp\([^)]*\)\) \{ \.p \{ padding: 5px; \} \}/);
});

test('a picture in a box of a set shape lies over it, and a box that is placed stays where it is', () => {
  const out = cssFallbacks('.ep-img { aspect-ratio: 16 / 9; } .p .bd { position: absolute; } .p .bd { aspect-ratio: 2; }');
  assert.match(out, /\.ep-img \{ position: relative; \}/);
  assert.match(out, /\.ep-img > img[^{]*\{ position: absolute; top: 0; left: 0; width: 100%; height: 100%; \}/);
  assert.ok(!/\.p \.bd \{ position: relative; \}/.test(out));
});

// ---------------------------------------------------------------- the letters, and the player's library
/** web/early.js in a browser that says `ua`; what it put on the page. */
function early(ua, win = {}, kept = {}) {
  const el = { className: '' }, put = [];
  const w = { navigator: { userAgent: ua }, document: { documentElement: el, head: { appendChild: (s) => put.push(s.src) }, createElement: () => ({}), getElementsByTagName: () => [] }, localStorage: { getItem: (k) => kept[k] || null }, addEventListener() {}, setTimeout() {}, location: { search: '', hash: '' }, JSON, Math, Date, RegExp, String, ...win };
  w.window = w; vm.runInNewContext(read('web/early.js'), w);
  return { plain: /plain-font/.test(el.className), put };
}
const PS4 = 'Mozilla/5.0 (PlayStation; PlayStation 4/14.04) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
const CH = (n) => `Mozilla/5.0 (SMART-TV; Linux) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${n}.0.0.0 TV Safari/537.36`;
test('one font file for each weight where the variable one is drawn wrong', () => {
  assert.deepStrictEqual([PS4, CH(69), CH(78), CH(79), CH(120)].map((u) => early(u).plain), [true, true, true, false, false]);
  assert.ok(early(CH(120), {}, { 'ip.font': 'plain' }).plain, 'and where it was found to be');
  for (const w of [400, 600, 700, 800]) {
    assert.ok(all.includes(`schibsted-grotesk-latin-${w}.woff2`));
    assert.strictEqual(fs.readFileSync(path.join(__dirname, '..', 'public/vendor', `schibsted-grotesk-latin-${w}.woff2`)).toString('latin1', 0, 4), 'wOF2');
  }
  // (The sign-in page chooses the same way.)
  const rule = /var u=navigator\.userAgent,m=[^\n]*plain-font'\}/;
  assert.strictEqual(rule.exec(read('web/login.js'))[0], rule.exec(read('web/early.js'))[0]);
});

test('hls.js is only fetched where it can play', () => {
  assert.deepStrictEqual(early(PS4).put, []);
  assert.deepStrictEqual(early(CH(120), { MediaSource: function () {} }).put, ['/vendor/hls.min.js']);
  assert.deepStrictEqual(early('iPhone', { ManagedMediaSource: function () {} }).put, ['/vendor/hls.min.js']);
  assert.ok(!read('web/index.html').includes('hls.min.js'));
});

// ---------------------------------------------------------------- less to do
test('Home isn’t drawn again for each thing that comes while a TV’s catalogue is still on its way', () => {
  const src = read('web/js/ui.js'), i = src.indexOf('var redrawT = null'), code = src.slice(i, src.indexOf('\n};', src.indexOf('V.redraw = ', i)) + 3);
  const run = (S, page, now) => {
    let t = 0, timer = null, drawn = [];
    const view = {}, V = { $: () => view, pageBusy: () => false, router: { refresh: () => drawn.push(t) } };
    vm.runInNewContext(code, { V, S, document: { body: { dataset: { page } } }, Date: { now: () => t }, setTimeout: (f, ms) => { timer = { f, at: t + ms }; return timer; }, clearTimeout: () => { timer = null; } });
    const go = (to) => { while (timer && timer.at <= to) { t = timer.at; const f = timer.f; timer = null; f(); } t = to; };
    V.redraw(now); go(1000);
    if (S.catalogLoading) { V.redraw(now); go(3000); }
    S.catalogLoading = null; V.redraw(); go(20000);
    return drawn;
  };
  assert.deepStrictEqual(run({ catLite: true, catalogLoading: {} }, 'home'), [3080], 'once, with all of it');
  assert.strictEqual(run({ catLite: false, catalogLoading: {} }, 'home').length, 3, 'elsewhere as before');
  assert.strictEqual(run({ catLite: true, catalogLoading: {} }, 'movies').length, 3);
  assert.strictEqual(run({ catLite: true, catalogLoading: {} }, 'home', true)[0], 80, 'names it is waiting for: at once');
  // Five seconds at most.
  let t = 0, timer = null; const drawn = [], view = {}, V = { $: () => view, pageBusy: () => false, router: { refresh: () => drawn.push(t) } };
  vm.runInNewContext(code, { V, S: { catLite: true, catalogLoading: {} }, document: { body: { dataset: { page: 'home' } } }, Date: { now: () => t }, setTimeout: (f, ms) => { timer = { f, at: t + ms }; return timer; }, clearTimeout: () => { timer = null; } });
  V.redraw();
  while (timer && t < 60000) { t = timer.at; const f = timer.f; timer = null; f(); }
  assert.ok(drawn.length === 1 && drawn[0] >= 5000 && drawn[0] < 6000, String(drawn));
});

test('Settings: the parts that aren’t shown are out of sight before the page is laid out', () => {
  const heard = {}, kept = {}, later = [];
  const sec = (h) => ({ h2: { getAttribute: () => h, textContent: h }, dataset: {}, hidden: false });
  const secs = [sec('Profile'), sec('Look'), sec('Playback'), sec('Privacy')];
  const V = { on: (n, f) => { heard[n] = f; }, $: (q, el) => (q === 'h2' ? el.h2 : null), $$: () => secs, ls: { session: (k, v) => (v === undefined ? kept[k] : (kept[k] = v)) }, guestGone: { Profile: 1 } };
  const S = { profile: {} };
  vm.runInNewContext(read('web/js/settingsnav.js'), { V, S, window: {}, document: {}, setTimeout: (f) => later.push(f), matchMedia: () => ({ matches: false }) });
  const shown = (r) => { heard.route({ name: 'settings', q: { get: () => r || '' } }); return secs.filter((s) => !s.hidden).map((s) => s.h2.textContent); };
  assert.deepStrictEqual(shown(), ['Profile']);
  assert.deepStrictEqual(shown('look'), ['Look']);
  assert.deepStrictEqual(shown('priv'), ['Privacy'], 'by a heading’s first word');
  kept['st.cat'] = 'watching'; assert.deepStrictEqual(shown(), ['Playback'], 'the one last open');
  delete kept['st.cat']; S.profile.guest = true; assert.deepStrictEqual(shown(), ['Look'], 'a guest has no profile part');
  assert.ok(later.length, 'the list of parts is made after, as before');
});

test('no blur over a playing video on a slow device', () => {
  const css = order.css.map((f) => read('web/css/' + f)).join('\n');
  for (const s of ['.vp-end', '.vp-menu.big']) assert.match(css, new RegExp(`html\\.lite ${s.replace(/\./g, '\\.')} \\{[^}]*backdrop-filter: none`));
});
