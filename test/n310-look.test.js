'use strict';
// 3.0.10: how the app looks and reads, page by page, on a computer.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const js = (f) => fs.readFileSync(path.join(__dirname, '..', 'web', 'js', f), 'utf8');
const css = (f) => fs.readFileSync(path.join(__dirname, '..', 'web', 'css', f), 'utf8');
const slice = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, a); const j = s.indexOf(b, i); assert.ok(j > i, b); return s.slice(i, j); };
const fr = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'web', 'lang', 'fr.json'), 'utf8'));
const FR = fr.text;

/** The app's own words and numbers (i18n.js), in English or French. */
function words(lang) {
  const window = { V: { LANGS: lang === 'fr' ? { fr: FR } : {} } };
  vm.runInNewContext(js('i18n.js'), { window, document: { documentElement: { getAttribute: () => lang }, cookie: '' }, location: {}, console, Number, String, RegExp, Math });
  return window.V;
}
/** The dates and sizes of core.js. */
function core(lang, now) {
  const V = words(lang);
  class D extends Date { constructor(...a) { super(...(a.length ? a : [now || Date.now()])); } static now() { return now || Date.now(); } }
  vm.runInNewContext(slice(js('core.js'), 'V.plural = ', 'V.initials = '), { V, Date: D, Intl, Math, String });
  return V;
}

test('what was watched over a week ago says its day like every other date, not "12/15/2026"', () => {
  const now = new Date(2026, 11, 22, 12).getTime();
  const V = core('en', now);
  V.locale = 'en-US';
  assert.strictEqual(V.fmtAgo(new Date(2026, 11, 10, 9).getTime()), 'Dec 10');
  assert.strictEqual(V.fmtAgo(new Date(2025, 2, 4, 9).getTime()), 'Mar 4, 2025');
  assert.strictEqual(V.fmtAgo(now - 2 * 3600e3), '2 h ago');
  assert.match(core('fr', now).fmtAgo(new Date(2026, 11, 10, 9).getTime()), /^10 déc/);
});

test('sizes and speeds are written the language’s way: Go and a comma in French', () => {
  const en = core('en'), f = core('fr');
  en.locale = 'en-US';
  assert.strictEqual(en.fmtSize(1.5 * 1024 ** 3), '1.5 GB');
  assert.strictEqual(en.fmtSize(0), '0 B');
  assert.strictEqual(en.fmtSize(300 * 1024), '300 KB');
  assert.strictEqual(en.fmtBits(4.25e6), '4.3 Mbit/s');
  assert.strictEqual(f.fmtSize(1.5 * 1024 ** 3), '1,5 Go');
  assert.strictEqual(f.fmtBits(4.5e6), '4,5 Mbit/s');
});

test('time left: "1 h left", not "1 h 0 min left"', () => {
  const en = core('en'), f = core('fr');
  assert.deepStrictEqual([600, 3600, 5400, 7200].map(en.fmtLeft), ['10 min left', '1 h left', '1 h 30 min left', '2 h left']);
  assert.deepStrictEqual([3600, 7200].map(f.fmtLeft), ['1 h restante', '2 h restantes']);
});

test('a title without a poster is the same tile as one whose poster didn’t load', () => {
  const V = { esc: String, t: (x) => x, pctOf: () => 0, isNew: () => false, icon: (n) => '<' + n + '>', initials: () => 'SQ', tint: () => '', hrefOf: () => '#', fmtLen: () => '', epg: { nowNext: () => ({}) }, tm: String };
  vm.runInNewContext(slice(js('ui.js'), 'V.card = function', '/**\n * Each minute') + slice(js('ui.js'), 'V.empty = function', '// ----'), { V, S: { data: {} }, Math });
  const poster = V.card({ k: 'a', t: 'movie', n: 'Seven Quiet Winters', y: 2020 });
  assert.match(poster, /<span class="card-tt big">Seven Quiet Winters<\/span>/);
  assert.ok(!poster.includes('class="ini"'), 'no initials over the name');
  assert.match(V.card({ k: 'c', t: 'live', n: 'News' }), /<span class="ini">SQ<\/span>/); // (a channel: initials, as before)
  // An empty page's picture is of what it's about.
  assert.match(V.empty('No downloads', '', '', 'download'), /<download>/);
  assert.match(V.empty('Nothing here', ''), /<tv>/);
});

test('one word for a movie beside the Movies section: the filters and what a title is', () => {
  for (const f of ['searchpage.js', 'mine.js', 'playqueue.js', 'palette.js', 'trailers.js', 'titlemore.js', 'homelists.js']) assert.ok(!/V\.t\('Films?'\)/.test(js(f)), f);
});

test('Admin’s categories: "3 movies", "1 channel", not "3 movie" and "4 live tv"', () => {
  const V = words('en');
  const S = {};
  vm.runInNewContext(slice(js('core.js'), 'V.plural = ', '\n') + '\n' + slice(js('store.js'), 'V.TYPE_NAMES', '\n\n'), { V, S });
  assert.deepStrictEqual(['movie', 'show', 'live', 'radio'].map((t) => V.typeCount(t, 3)), ['3 movies', '3 series', '3 channels', '3 stations']);
  assert.deepStrictEqual(['movie', 'show', 'live', 'radio'].map((t) => V.typeCount(t, 1)), ['1 movie', '1 series', '1 channel', '1 station']);
});

test('a kids profile’s wishlist search shows what’s for children only', () => {
  const { forKids } = require('../lib/wishlist');
  assert.ok(forKids({ genre_ids: [16, 10751] }));
  assert.ok(forKids({ genre_ids: [10762] }));
  assert.ok(forKids({ genre_ids: [35, 10751] }));
  assert.ok(!forKids({ genre_ids: [16, 27] }), 'a horror cartoon');
  assert.ok(!forKids({ genre_ids: [27, 53] }));
  assert.ok(!forKids({ genre_ids: [18] }), 'a drama');
  assert.ok(!forKids({}), 'one TMDB says nothing about');
  // …and the search and a list's own page use it for a kids profile (nobody else).
  const r = fs.readFileSync(path.join(__dirname, '..', 'lib', 'routes-p10.js'), 'utf8');
  assert.match(slice(r, "'/api/wishlist/search'", '\n  });'), /if \(prof\.kids && !forKids\(r\)\) continue;/);
  assert.match(slice(r, 'const wholeList = ', '\n  };'), /if \(prof\.kids\) \{ out\.items = out\.items\.filter\(\(x\) => x\.k\)/);
  assert.strictEqual(r.match(/lists\.fullView\(/g).length, 1, 'by no other way');
});

test('a kids profile isn’t asked whether it likes horror; what it had ticked can still be unticked', () => {
  const V = {};
  vm.runInNewContext(slice(js('profiles.js'), 'V.INTERESTS = ', '\n\n'), { V });
  assert.strictEqual(V.interestsFor(false).length, V.INTERESTS.length);
  for (const g of ['Horror', 'Crime', 'Thriller', 'War']) assert.ok(!V.interestsFor(true, []).includes(g), g);
  assert.ok(V.interestsFor(true, []).includes('Animation'));
  assert.ok(V.interestsFor(true, ['War']).includes('War'));
});

test('in French, a title’s language is said in French; tracks are still compared by the list’s own names', () => {
  const V = words('fr');
  vm.runInNewContext(js('store.js').slice(js('store.js').indexOf('V.langShown = ')), { V, S: { settings: { langNames: { fr: 'French', en: 'English' } } }, Intl, String });
  assert.strictEqual(V.langShown('fr'), 'Français');
  assert.strictEqual(V.langShown('en'), 'Anglais');
  assert.strictEqual(V.langName('fr'), 'French');
  V.lang = 'en';
  assert.strictEqual(V.langShown('fr'), 'French');
});

test('a page that couldn’t be loaded can be asked for again', () => {
  const V = { esc: String, tm: String, t: (x) => x };
  let click = null, again = 0;
  V.router = { refresh() { again++; } };
  vm.runInNewContext(slice(js('ui.js'), 'V.failed = ', 'V.pageHead = '), { V, document: { addEventListener: (t, f) => { click = f; } } });
  assert.match(V.failed({ message: 'Can’t reach the server.' }), /^<p class="err">Can’t reach the server\. <button[^>]*data-page-again>Try again<\/button><\/p>$/);
  click({ target: { closest: (q) => (q === '[data-page-again]' ? {} : null) } });
  assert.strictEqual(again, 1);
  for (const f of ['viewing.js', 'dvr.js', 'onlater.js', 'follow.js', 'homelists.js', 'social.js', 'remote.js', 'adminstats.js', 'adminerrors.js']) assert.ok(js(f).includes('V.failed('), f);
});

test('a new server’s Home says what to do, also with "Right now" waiting on it, hidden', () => {
  const V = {}, S = { items: [] };
  vm.runInNewContext(slice(js('home.js'), 'V.homeBare = ', '\n\n'), { V, S });
  assert.strictEqual(V.homeBare({ children: [{ hidden: true }] }), true);
  S.items = [{}];
  assert.strictEqual(V.homeBare({ children: [{ hidden: true }] }), false, 'a row that’s filled in a moment');
  assert.strictEqual(V.homeBare({ children: [] }), true);
  assert.ok(/if \(V\.homeBare\(rows\)\)/.test(js('home.js')));
});

test('in French, words English uses for two things are said right in each place', () => {
  const V = words('fr');
  assert.strictEqual(V.t('Open'), 'Ouvrir', 'the button on a note, not the "open" reports');
  assert.strictEqual(V.tc('reports', 'Open'), 'Ouverts');
  assert.strictEqual(V.tc('key', 'Down'), 'Bas', 'the remote’s arrow said "Hors service"');
  assert.strictEqual(V.tc('people', 'Cast'), 'Distribution', 'the tab said "Caster", as the button for a Chromecast');
  assert.strictEqual(V.tc('step', 'Next'), 'Suivant');
  assert.strictEqual(V.tc('messages', 'Updates'), 'Nouveautés');
  for (const [f, w] of [['remote.js', "V.tc('key', 'Down')"], ['title.js', "V.tc('people', 'Cast')"], ['adminerrors.js', "V.tc('reports', 'Open')"], ['setupguide.js', "V.tc('step', 'Next')"]]) assert.ok(js(f).includes(w), f);
});

test('the style sheet: an error’s note can be read, a film’s bookmarks have no gap under them, no message in capitals', () => {
  const all = css('p29.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const bg = /\.toast\.error \{ background: (#[0-9a-f]{6}); color: #fff; \}/.exec(all);
  assert.ok(bg);
  const lum = (h) => [1, 3, 5].map((i) => { const v = parseInt(h.substr(i, 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  assert.ok(1.05 / (lum(bg[1]) + 0.05) >= 4.5);
  assert.ok(1.05 / (lum('#ff5a5f') + 0.05) < 3.2, 'what it was');
  assert.match(all, /\.tp-stacked \.tp-panel \{ min-height: 0; \}/);
  assert.match(all, /\.toast-act \{ text-transform: none;/);
});

test('Admin → Playback: a choice’s text on its own line doesn’t begin with the dash', () => {
  const f = /tx\.nodeValue\.replace\((\/.*?\/), (function \(m, c\) \{.*?\})\)/.exec(js('adminnav.js'));
  assert.ok(f);
  const fix = vm.runInNewContext('(function (s) { return s.replace(' + f[1] + ', ' + f[2] + '); })');
  assert.strictEqual(fix(' — each device connects straight to the provider.'), 'Each device connects straight to the provider.');
  assert.strictEqual(fix(' : chaque appareil'), 'Chaque appareil');
  assert.strictEqual(fix('Direct only'), 'Direct only');
});
