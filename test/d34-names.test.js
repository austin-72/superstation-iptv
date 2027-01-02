'use strict';
// 3.4.0: descriptions and casts as they're meant, not as they're written for a web page ("&amp;").
const test = require('node:test');
const assert = require('node:assert');
const T = require('../lib/titles');

test('"&amp;" in a description or a cast is the sign it stands for; a full stop isn’t a description', () => {
  assert.strictEqual(T.plainText('A documentary &amp; cross-media p'), 'A documentary & cross-media p'); assert.strictEqual(T.plainText(undefined), undefined);
  const { Catalog } = require('../lib/catalog'), c = new Catalog({ lists: null, epg: null, getSettings: () => ({}) }), l = { id: 'L1', name: 'L', type: 'xtream' };
  const of = (x) => c._item(l, { name: 'The Tall Ship (2001)', url: 'http://x/movie/u/p/1.mp4', type: 'movie', group: 'Films', ...x }, new Map());
  const a = of({ plot: 'Bread &amp; salt.', cast: 'Ann &quot;Bo&quot; Lee', director: 'Cy &amp; Di' }); assert.deepStrictEqual([a.plot, a.cast, a.dir], ['Bread & salt.', 'Ann "Bo" Lee', 'Cy & Di']);
  assert.strictEqual(of({ plot: '.' }).plot, undefined); assert.strictEqual(of({ plot: '…\n ' }).plot, undefined); assert.strictEqual(of({ plot: '愛と哀しみ' }).plot, '愛と哀しみ');
});
test('a channel whose commercials aren’t muted stays so under its new name', () => {
  const { UserData } = require('../lib/userdata'), u = new UserData(require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'd34-names-')));
  u.setPrefs('p', { adsOff: { old: 1, other: 1 } }); u.migrateKeys('p', new Map([['old', 'new']])); assert.deepStrictEqual(u.prefs('p').adsOff, { new: 1, other: 1 });
});

// ---------------------------------------------------------------- what comes from outside, whatever is in it
const fs = require('fs'), path = require('path'), vm = require('vm');
const js = (f) => fs.readFileSync(path.join(__dirname, '..', 'web', 'js', f), 'utf8');
const css = (f) => fs.readFileSync(path.join(__dirname, '..', 'web', 'css', f), 'utf8');
const slice = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, a); const j = s.indexOf(b, i); assert.ok(j > i, b); return s.slice(i, j); };
const HALF = '\ud83d', ODD = ['<img src=x class=pwn onerror="window.p=1">', '"><b class=pwn>x</b>', '\' onfocus=\'p()\' class=\'pwn', '</script><script class=pwn>p()</script>', 'Salt &amp; Pepper', '$& $1 {n} {name}', '\u202eabc', 'W'.repeat(2000), 'x' + HALF, '', null, undefined, 0, 12345, false];
/** The tags of a piece of HTML, with the names of their attributes: what a browser would make of it. */
const tags = (h) => [...String(h).matchAll(/<([a-z][\w-]*)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*\/?>/gi)].map((m) => [m[1].toLowerCase(), ...[...m[2].matchAll(/([\w:-]+)(?:="([^"]*)")?/g)].map((a) => a[1] + (a[1] === 'class' ? '=' + a[2] : ''))].join(' '));
function clean(html, what) {
  assert.ok(!/<(?![a-z/!])/i.test(html), what + ': a loose "<"');
  for (const t of tags(html)) assert.ok(!/pwn|onerror|onfocus|^script/.test(t), what + ': ' + t);
  assert.ok(!/\bundefined\b|\bnull\b|\bNaN\b|\[object/.test(html), what + ': ' + String(html).slice(0, 200));
}

test('cards, pictures and notes stay what they are, whatever a name, category or picture address holds', () => {
  const box = { children: [], appendChild(t) { this.children.push(t); }, parentNode: null };
  const el = () => { const e = { classList: { add() {}, contains: () => false }, setAttribute() {}, querySelector: () => ({}), set innerHTML(h) { clean(h, 'note'); e.h = h; }, get innerHTML() { return e.h; } }; return e; };
  const document = { body: box, createElement: el }, V = { t: (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (v && k in v ? v[k] : m)), pctOf: () => 0, isNew: () => false, epg: { nowNext: () => ({ now: V.on, next: V.on }) }, tm: String, _toasts: box, $: () => box, $$: () => [], tn: (n, a, b) => (n === 1 ? a : b).replace('{n}', n), locale: 'en', ls: { get: (k, d) => d }, device: {}, showOf: () => null, entry: () => null };
  const c = js('core.js'), S = { data: {}, byKey: new Map() };
  vm.runInNewContext([slice(c, 'V.esc = ', 'V.uid = '), slice(c, 'V.hash = ', '/** V.norm of'), slice(c, 'V.clamp = ', 'V.pick = '), slice(c, 'V.plural = ', '// ---------- storage'), slice(c, 'V.toast = ', '  // The same message again') + '};', slice(c, 'V.art = ', '// (A text box marked'), slice(c, 'V.tint = ', 'V.avatar = '), slice(js('ui.js'), 'V.card = function', '/**\n * Each minute'), slice(js('ui.js'), 'V.hrefOf = function', '/** Clicking a card'), slice(js('ui.js'), 'V.empty = function', '// ----')].join('\n'),
    { V, S, Math, String, Date, Intl, document, parseInt, isNaN, encodeURIComponent, setTimeout() {}, clearTimeout() {} });
  assert.strictEqual(V.esc('\u202eabc <\'&'), 'abc &lt;&#39;&amp;'); // (the sign that has all after it read backwards)
  for (const x of ODD) {
    V.on = { s: Date.now() - 1e6, e: Date.now() + 1e6, t: x, st: x, d: x, c: [x], ep: x };
    for (const t of ['movie', 'show', 'live', 'episode']) { const it = { k: 'a', t, n: String(x || 'A'), g: x, i: x, i2: x, gn: [x], y: undefined, no: undefined }; clean(V.card(it), t + ' ' + String(x).slice(0, 20)); }
    clean(V.art(x, x), 'art'); clean(V.empty(String(x || 'A'), String(x || 'B')), 'empty');
    if (x) V.toast(String(x), { action: { label: String(x), fn() {} } });
  }
});
test('a text that holds "$&" or "{name}" is said as it is', () => {
  const window = { V: {} }; vm.runInNewContext(js('i18n.js'), { window, document: { documentElement: { getAttribute: () => 'en' }, cookie: '' }, location: {}, console, Number, String, RegExp, Math });
  assert.strictEqual(window.V.t('Delete {name}? {n}', { name: '$& $1 {n}', n: 'x' }), 'Delete $& $1 {n}? x');
});
test('a guide’s, TMDB’s and a category’s "&amp;" is the sign it stands for too', async () => {
  const { parseXMLTV } = require('../lib/xmltv'), { Readable } = require('stream');
  const at = (h) => new Date(Date.now() + h * 36e5).toISOString().replace(/[-:T]|\.\d+Z/g, '') + ' +0000';
  const xml = `<tv><channel id="a"><display-name>Salt &amp;amp; Pepper</display-name></channel><programme start="${at(0)}" stop="${at(1)}" channel="a"><title>Salt &amp;amp; Pepper</title><sub-title>Q&amp;A; the rest</sub-title><desc><![CDATA[It&#039;s on.]]></desc></programme></tv>`;
  const got = await parseXMLTV(Readable.from([Buffer.from(xml)]), {}), p = got.programmes.a[0];
  assert.deepStrictEqual([p.t, p.st, p.d, got.channels.a.names], ['Salt & Pepper', 'Q&A; the rest', 'It\'s on.', ['Salt & Pepper']]);
  assert.strictEqual(T.tidyGroup('US| Kids &amp; Family'), 'Kids & Family'); assert.strictEqual(T.groupKey('Kids &amp; Family'), T.groupKey('Kids & Family')); // (one hidden under its old name stays hidden)
  const http = require('http'), { Tmdb } = require('../lib/tmdb');
  const srv = http.createServer((q, r) => r.end('{"name":"Salt &amp; Pepper","n":5,"l":["\\"a\\" &quot;b&quot;"]}')); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'd34-names-')), t = new Tmdb({ dataDir: dir, getKey: () => 'key', base: 'http://127.0.0.1:' + srv.address().port, getLang: () => '', getRegion: () => 'US' });
  try { assert.deepStrictEqual(await t.get('/x'), { name: 'Salt & Pepper', n: 5, l: ['"a" "b"'] }); } finally { srv.close(); srv.closeAllConnections(); }
});
test('files’ names: no half of an emoji, no folder that ends in a dot or a space, none of Windows’ own names', () => {
  const U = require('../lib/util'), D = require('../lib/server-downloads');
  for (const s of ['a' + HALF + 'b', HALF, 'a'.repeat(119) + '👨', '\ude00x', ...ODD.map((x) => x && String(x))]) assert.doesNotThrow(() => encodeURIComponent(U.safeFilename(s)), JSON.stringify(s));
  assert.strictEqual(U.safeFilename('a 👨 b'), 'a 👨 b'); assert.strictEqual(U.safeFilename('a' + HALF + 'b'), 'ab');
  for (const n of ['CON', 'aux.', '\u4e00'.repeat(53) + '👨', '\u4e00'.repeat(53) + ' \u4e00', '\u4e00'.repeat(53) + '.\u4e00', '../../x. . .']) { const s = D.nameOf(n); assert.ok(Buffer.byteLength(s) <= 161 && !/[. ]$|^(con|aux)(\.|$)|[\ud800-\udbff]$|[/\\]/i.test(s), JSON.stringify(s)); }
});
test('a subtitle’s name with a number that is no sign in it is read, not the end of the search', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'subnames.js'), 'utf8'), m = { exports: {} };
  vm.runInNewContext(slice(src, src.includes('const sign = ') ? 'const sign = ' : 'const decodeEntities', '\n\n') + '\nmodule.exports = decodeEntities;', { module: m, String, parseInt });
  assert.strictEqual(m.exports('a &#99999999; &#xffffffff; &#39;b&#39;'), 'a &#99999999; &#xffffffff; \'b\'');
});
test('words longer than their line go on in the next: an episode’s name, a note, a menu', () => {
  assert.match(css('base.css'), /\nbody \{[^}]*overflow-wrap: break-word/); assert.match(css('base.css'), /\.toast span \{[^}]*min-width: 0/); assert.match(css('base.css'), /\.pm-i span \{[^}]*min-width: 0/); assert.match(css('pages.css'), /\.ep-t b \{[^}]*min-width: 0/);
  // (A grid's column and a row's part are as wide as their longest word, unless they may be smaller.)
  for (const [f, r] of [['pages.css', /\.hit \{[^}]*9rem minmax\(0, 1fr\)/], ['p9.css', /\.hl-provs \{[^}]*minmax\(0, 1fr\)/], ['sources.css', /\.mc-list \{[^}]*minmax\(0, 1fr\)/], ['kids.css', /\.ch-note > div \{ min-width: 0/], ['p10.css', /\.vw-li > span \{ min-width: 0/], ['settings.css', /max-width: calc\(100vw - 16px\)/]]) assert.match(css(f), r);
});
test('a picture’s address that is none isn’t asked of this server; a webhook’s words are only words', async () => {
  const { Catalog } = require('../lib/catalog'), c = new Catalog({ lists: null, epg: null, getSettings: () => ({}) }), l = { id: 'L1', name: 'L', type: 'xtream' };
  const logo = (x) => c._item(l, { name: 'The Tall Ship (2001)', url: 'http://x/movie/u/p/1.mp4', type: 'movie', group: 'Films', logo: x }, new Map()).logo;
  assert.deepStrictEqual(['null', 'N/A', 'logo.png', 'javascript:p()', '</script>', undefined, 5].map(logo), ['', '', '', '', '', '', '']);
  for (const x of ['http://x/a.png', 'HTTPS://x/a.png', '//x/a.png', '/api/art/a/b', 'data:image/png;base64,AA']) assert.strictEqual(logo(x), x);
  const { Webhooks } = require('../lib/webhooks'), sent = [], dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'd34-names-'));
  const w = new Webhooks(dir, { fetch: async (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true, status: 200 }; }, retries: [] });
  for (const url of ['https://discord.com/api/webhooks/1/a', 'https://hooks.slack.com/services/a']) w.save({ name: 'x', url, events: ['recording.finished'] });
  w.emit('recording.finished', { title: '@everyone <b> & co' }); for (let i = 0; i < 100 && sent.length < 2; i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepStrictEqual(sent, [{ content: 'A recording is finished: @everyone <b> & co', allowed_mentions: { parse: [] } }, { text: 'A recording is finished: @everyone &lt;b&gt; &amp; co' }]);
});
test('the initials of a name with an emoji in it are letters, or the emoji: not half of one', () => {
  const V = {}; vm.runInNewContext(slice(js('core.js'), 'V.initials = ', 'V.epLabel = '), { V, String });
  assert.deepStrictEqual(['👨 Harbor', 'Harbor 👨 Sport', '👨', 'Harbor Sport', 'PPV 03', ''].map(V.initials), ['H', 'HS', '👨', 'HS', 'PPV 3', '?']);
});
test('half of an emoji in a name doesn’t stop a page: its address goes without', () => {
  const s = js('compat.js'), a = s.indexOf('  (function (enc) {'); assert.ok(a > 0);
  const window = { encodeURIComponent }; vm.runInNewContext(s.slice(a, s.indexOf('(window.encodeURIComponent);', a) + 28), { window, String });
  assert.deepStrictEqual(['a' + HALF + 'b', 'a 👨', null, 5].map((x) => window.encodeURIComponent(x)), ['ab', 'a%20%F0%9F%91%A8', 'null', '5']);
});
