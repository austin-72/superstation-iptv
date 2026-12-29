'use strict';
// 3.2.0: what a slow device has to fetch, read and work out: Admin's script apart from the app's, a TV's own spaces on older TVs.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { cssFallbacks, withoutGaps, hasGap } = require('../lib/cssfallbacks');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const order = JSON.parse(read('web/order.json'));
const PS4 = 'Mozilla/5.0 (PlayStation; PlayStation 4/14.04) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
const code = (f) => read('web/js/' + f).replace(/\/\*[\s\S]*?\*\/|(^|[\s;{}(,])\/\/.*$/gm, '$1');

test('older TVs: a rule for the page as a whole goes with no-flexgap on <html> itself', () => {
  const gap = (sel) => (/\} (\S[^{]*?) > \* \+ \*/.exec(cssFallbacks(sel + ' { display: flex; gap: 2px; }')) || [])[1];
  assert.strictEqual(gap('html.tv .a'), 'html.no-flexgap.tv .a');
  assert.strictEqual(gap('.tv .a'), '.no-flexgap.tv .a');
  assert.strictEqual(gap('html:not(.tv) .a'), 'html.no-flexgap:not(.tv) .a');
  assert.strictEqual(gap('html[data-theme=x] .a'), 'html.no-flexgap[data-theme=x] .a');
  assert.strictEqual(gap('.lite.tv .a'), '.no-flexgap.lite.tv .a');
  // (Names that only begin like those are things on the page.)
  assert.deepStrictEqual(['.tv-tip .a', '.kbd .a', 'body.x .a', '.a:not(.b)'].map(gap), ['.no-flexgap .tv-tip .a', '.no-flexgap .kbd .a', '.no-flexgap body.x .a', '.no-flexgap .a:not(.b)']);
  // The gap in one TV rule and the box in another: both count.
  assert.match(cssFallbacks('html.tv .a { gap: 3px; } html.tv .a { display: flex; }'), /html\.no-flexgap\.tv \.a > \* \+ \*[^{]*\{ margin-left: 3px; \}/);
  // Nothing of the app's own is written under .no-flexgap any more where it can't be.
  const all = cssFallbacks(order.css.map((f) => read('web/css/' + f)).join('\n'));
  assert.ok(!/\.no-flexgap (html|:root|\.tv\b(?!-)|\.lite\b(?!-))/.test(all));
});

test('Admin is a script of its own, and nothing in the app needs it before it is there', () => {
  assert.ok(order.admin.length >= 9 && !order.admin.some((f) => order.js.includes(f)));
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'web/js'))) assert.ok(order.js.concat(order.admin).includes(f), f + ' is in web/order.json');
  // What is made in Admin's files, and read somewhere else.
  const made = new Set(), others = order.js.map((f) => [f, code(f)]);
  for (const f of order.admin) for (const m of code(f).matchAll(/\bV\.(\w+)\s*=(?!=)/g)) made.add(m[1]);
  for (const [, t] of others) for (const m of t.matchAll(/\bV\.(\w+)\s*=(?!=)/g)) made.delete(m[1]);
  assert.ok(made.has('addListDialog') && made.has('channelEditDialog'));
  // (Only inside sections Admin draws: they run once it's there.)
  const fine = { adminSave: ['playerlayout.js', 'integrations.js', 'smartcats.js'], testsSaved: ['integrations.js'], adminIndex: ['palette.js'], adminGo: ['palette.js'] }; // (the launcher fetches it when an admin opens it)
  for (const n of made) for (const [f, t] of others) if (new RegExp('\\bV\\.' + n + '\\b').test(t)) assert.ok((fine[n] || []).includes(f), `${f} uses V.${n}, which is in Admin's script (web/order.json)`);
});

test('Admin’s script: fetched once, what adds to a section after it, in order; a failure can be tried again', async () => {
  const put = [], did = [];
  let drawn = 0;
  const view = {};
  const V = { t: (s) => s, en: (s) => s, $: () => view, routes: {}, route(n, f) { V.routes[n] = f; }, router: { render() { drawn++; } }, failed: (e) => 'failed: ' + e.message, ls: { session() {} } };
  const w = { V, APP_V: 'v1', Promise, Error, document: { createElement: () => ({ parentNode: { removeChild() {} } }), head: { appendChild: (s) => put.push(s) } }, location: { reload() { did.push('reload'); } } };
  w.window = w; vm.runInNewContext(read('web/js/later.js'), w);
  V.onAdmin(() => did.push('one')); V.onAdmin(() => did.push('two'));
  V.routes.admin(view); V.routes.admin(view);
  assert.deepStrictEqual(put.map((s) => s.src), ['/admin.js?v=v1']);
  put[0].onerror(); await new Promise((r) => setTimeout(r, 5));
  assert.match(view.innerHTML, /failed/); assert.strictEqual(drawn, 0);
  V.routes.setup(view); assert.strictEqual(put.length, 2);
  put[1].onload(); await new Promise((r) => setTimeout(r, 5));
  assert.deepStrictEqual([did, drawn], [['one', 'two'], 1]);
  V.onAdmin(() => did.push('three')); assert.strictEqual(did[2], 'three', 'there already: at once');
});

test('an error in Admin’s script names its file and line too', () => {
  const { ErrorReports } = require('../lib/errors');
  const r = new ErrorReports({ dataDir: fs.mkdtempSync(path.join(require('os').tmpdir(), 'sp-')) });
  r.setBundle('v1', [{ file: 'a.js', text: 'one\ntwo' }], [{ file: 'admin.js', text: 'x\ny\nz' }, { file: 'b.js', text: 'q' }]);
  assert.match(r.mapStack('E\n    at f (http://h/admin.js?v=v1:3:7)', 'v1').stack, /web\/js\/admin\.js:2:7\)\n\s+> y/);
  assert.match(r.mapStack('E\n    at f (http://h/admin.js?v=v1:7:1)', 'v1').stack, /web\/js\/b\.js:1:1/);
  assert.match(r.mapStack('E\n    at f (http://h/app.js?v=v1:3:1)', 'v1').stack, /web\/js\/a\.js:2:1/);
});

test('search: when more comes for the same words, the blocks that say the same as before stay', () => {
  const s = read('web/js/searchpage.js'), part = /var typing = [\s\S]*?var addLater = function \(\) \{[\s\S]*?\n    \};\n/.exec(s)[0];
  const made = [], rows = { list: [], insertBefore(x) { this.list.push(x.id + x.no); } };
  const c = vm.createContext({ V: { tvMode: false, row: (o) => { made.push(o.id); return { id: o.id, no: made.length }; }, $: () => null }, osk: null, document: { activeElement: null, contains: () => true }, rows, uniq: (x) => x, inCat: () => true, inDec: () => true, any: false, setTimeout() {} });
  vm.runInContext(`var drawNo = 0, kept = {}, keptOf = null, D = {}; this.draw = function (late, list, other) { if (other) D = {}; rows.list = []; ${part}; list.forEach(add); };`, c);
  const it = (...k) => k.map((x) => ({ k: x }));
  c.draw(false, [{ id: 'a', title: 'A', items: it('1', '2') }, { id: 'b', title: 'B', items: it('3') }]);
  c.draw(true, [{ id: 'p', title: 'P', items: it('9') }, { id: 'a', title: 'A', items: it('1', '2') }, { id: 'b', title: 'B', items: it('3', '4') }]);
  assert.deepStrictEqual([made, [...rows.list]], [['a', 'b', 'p', 'b'], ['p3', 'a1', 'b4']]);
  // (Other words, or a filter: all of it anew.)
  c.draw(false, [{ id: 'a', title: 'A', items: it('1', '2') }]); assert.deepStrictEqual([...rows.list], ['a5']);
  c.draw(true, [{ id: 'a', title: 'A', items: it('1', '2') }], true); assert.deepStrictEqual([...rows.list], ['a6']);
});

test('older TVs: one pushed to the side by an automatic margin, and on a TV not any more, is where it is on others', () => {
  const css = cssFallbacks('.more { margin-left: auto; } html.tv .more { margin-left: 0; }');
  assert.match(css, /\.no-flexgap \.more \{ margin-left: auto !important; \}/);
  assert.match(css, /html\.no-flexgap\.tv \.more \{ margin-left: 0 !important; \}/);
  assert.ok(!/margin-left: 1px !important/.test(cssFallbacks('.more { margin-right: auto; } html.tv .more { margin-left: 1px; }')), 'the other side: nothing to undo');
});

/** A worker's script as the app writes it, on a page of text → what it hands on, as it's put together again. */
async function worker(file, text, data) {
  const src = vm.runInNewContext('(' + /var SRC = ('onmessage=[\s\S]*?);\n/.exec(read(file))[1] + ')'), got = [];
  const w = vm.createContext({ fetch: async () => ({ ok: true, status: 200, text: async () => text, json: async () => JSON.parse(text) }), postMessage: (m) => got.push(m), JSON, Object, String });
  vm.runInContext(src, w); w.onmessage({ data });
  for (let i = 0; i < 20 && !got.some((m) => m.status || m.done || m.no || m.error); i++) await new Promise((r) => setTimeout(r, 2));
  return JSON.parse(JSON.stringify(got));
}
test('a page of the catalogue is handed on as text, a thousand titles at a time; one without lines as before', async () => {
  const items = Array.from({ length: 5 }, (_, i) => ({ k: 'k' + i, n: 'a "name",\n{ ' + i }));
  const lines = '{"page":1,"P":{"a":"]"},"items":[' + JSON.stringify(items[0]) + ',' + JSON.stringify(items[1]) + ',\n' + JSON.stringify(items[2]) + ',\n' + JSON.stringify(items[3]) + ',' + JSON.stringify(items[4]) + ']}';
  assert.deepStrictEqual(JSON.parse(lines).items, items, 'still the JSON it was');
  const a = await worker('web/js/store.js', lines, { id: 7, url: 'x' });
  assert.deepStrictEqual(a.map((m) => (m.text ? 'text' : m.status)), ['text', 'text', 'text', 200]);
  assert.deepStrictEqual(a.filter((m) => m.text).flatMap((m) => JSON.parse('[' + m.text + ']')), items);
  const b = await worker('web/js/store.js', JSON.stringify({ items }), { id: 7, url: 'x' });
  assert.deepStrictEqual([b[0].part, b[1].status], [items, 200]);
});
test('the guide: a line for each channel, handed on as text', async () => {
  const p = { a: [{ s: 1, e: 2, t: 'x},"same":y' }], b: [], c: [{ s: 3, e: 4, t: 'z' }] }, same = { d: 'a' };
  const text = '{"at":1,"p":{' + Object.keys(p).map((k) => JSON.stringify(k) + ':' + JSON.stringify(p[k])).join(',\n') + '},"same":' + JSON.stringify(same) + '}';
  const got = await worker('web/js/epg.js', text, 'x');
  assert.deepStrictEqual(Object.assign({}, ...got.filter((m) => m.t).map((m) => JSON.parse(m.t))), p);
  assert.deepStrictEqual(got[got.length - 1], { done: 1, same });
  const old = await worker('web/js/epg.js', JSON.stringify({ at: 1, p, same }), 'x');
  assert.deepStrictEqual([old[0].p, old[1].same], [p, same]);
  // (The server writes them so.)
  assert.match(read('server.js'), /text \+= \(first \? '' : ',\\n'\) \+ JSON\.stringify\(it\.k\)/);
  assert.match(read('lib/catalog.js'), /i > at\[p\] \? ',\\n' : ''/);
});

test('browsers that know gap get the styles without what stands in for it', () => {
  const css = cssFallbacks('.a { display: flex; gap: 2px; color: red; } @media (x) { .b { display: flex; gap: 1px; } } .no-flexgap .c, .d { top: 0; }');
  const out = withoutGaps(css);
  assert.ok(/\.no-flexgap \.a >/.test(css) && !/\.no-flexgap \.a >|\.no-flexgap \.b >/.test(out));
  assert.ok(out.includes('.a { display: flex; gap: 2px; color: red; }') && /@media \(x\) \{ \.b \{ display: flex; gap: 1px; \}\s*\}/.test(out) && out.includes('.no-flexgap .c, .d { top: 0; }'), 'and all of the rest');
  const all = cssFallbacks(order.css.map((f) => read('web/css/' + f)).join('\n')), less = withoutGaps(all), n = (t, c) => t.split(c).length;
  assert.ok(less.length < all.length * 0.87); assert.strictEqual(n(less, '{'), n(less, '}'));
  assert.strictEqual(n(less, '@media'), n(all, '@media'));
  const ch = (v, x = '') => `Mozilla/5.0 (X11; Linux) AppleWebKit/537.36 (KHTML, like Gecko) ${x}Chrome/${v}.0.0.0 Safari/537.36`;
  assert.deepStrictEqual([ch(56), ch(69, 'Version/5.5 '), ch(83), ch(84), ch(140)].map(hasGap), [false, false, false, true, true]);
  const ios = (v) => `Mozilla/5.0 (iPhone; CPU iPhone OS ${v} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0 Mobile/15E148 Safari/604.1`;
  assert.deepStrictEqual([ios('14_2'), ios('14_5'), ios('18_7'), PS4, '', undefined].map(hasGap), [false, true, true, false, false, false]);
});

test('older TVs: a shape a picture has on a phone only stays the phone’s', () => {
  const css = cssFallbacks('.bg { position: absolute; } @media (max-width: 600px) { .s .bg { aspect-ratio: 2 / 1; } } .p { aspect-ratio: 2 / 3; }');
  const t = css.slice(css.indexOf('@supports not (aspect-ratio: 1)')).split('\n');
  const of = (sel) => t.filter((l) => l.includes(sel));
  assert.ok(of('.s .bg').length && of('.s .bg').every((l) => l.startsWith('@media (max-width: 600px) { ') && l.endsWith(' }')));
  assert.ok(of('.p::before').every((l) => !l.startsWith('@media')));
});
