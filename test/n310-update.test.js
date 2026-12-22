'use strict';
// 3.0.10: the web app updating itself, seen in real Chrome from 3.0.9 to this one and to the next: what went wrong there.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f) => { for (let i = 0; i < 300 && !f(); i++) await wait(10); await wait(20); }; // (a busy machine takes its time)

/** The page `mine` of the app, with a server that answers what `net(url)` returns ('' = the proxy's error page). Waits are 5 ms at most. */
function open(files, { mine = 'old', js = mine, net, kept = {}, over = {} }) {
  const on = {}, doc = { body: { dataset: {} }, documentElement: { getAttribute: () => 'en' }, createElement: () => ({ style: {} }), cookie: '', addEventListener() {}, querySelector: (q) => (/^script/.test(q) ? { getAttribute: () => '/app.js?v=' + mine } : null), querySelectorAll: () => [], currentScript: { src: 'http://x/early.js?v=' + mine } };
  const store = { getItem: (k) => (k in kept ? kept[k] : null), setItem(k, v) { kept[k] = String(v); }, removeItem(k) { delete kept[k]; } };
  const w = { console, document: doc, navigator: { userAgent: 'x', onLine: true }, location: { hash: '', search: '', origin: 'http://x', reload() { w.reloads++; } }, reloads: 0, asked: [], waits: [], history: {}, screen: {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: store,
    setTimeout: (f, ms) => { w.waits.push(ms); const t = setTimeout(f, Math.min(ms || 0, 5)); t.unref(); return t; }, clearTimeout, setInterval: () => 0, clearInterval() {}, addEventListener(n, f) { (on[n] = on[n] || []).push(f); }, URL, URLSearchParams, Promise, Map, Set, Blob, ArrayBuffer, AbortController, matchMedia: () => ({ matches: false, addEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }), fetch: async (u) => { w.asked.push(u); const t = net(u); if (t === null) throw new TypeError('Failed to fetch'); return { ok: !!t, status: t ? 200 : 502, text: async () => t || '<title>Bad gateway</title>' }; },
    XMLHttpRequest: function () { this.open = (m, u) => { this.u = u; }; this.setRequestHeader = () => {}; this.send = () => { if (!/^\/app/.test(this.u)) return; w.asked.push(this.u); const t = net(this.u); setImmediate(() => { this.status = t ? 200 : 502; this.responseText = t; if (t === null) this.onerror(); else this.onload(); }); }; }, APP_V: js, ...over };
  w.window = w; w.on = on; w.kept = kept;
  vm.createContext(w);
  for (const f of files) vm.runInContext(read(f), w, { filename: f });
  if (w.V) { w.toasts = 0; w.V.$$ = () => []; w.V.toast = () => { w.toasts++; }; }
  return w;
}
const APP = ['web/js/i18n.js', 'web/js/core.js', 'web/js/realtime.js'];
const all = (v) => (u) => (u === '/' ? `<script src="/app.js?v=${v}" defer>` : /css/.test(u) ? `a{}\n:root{--app-v:${v}}` : `window.APP_V="${v}";`);

test('the server says it’s new, and the page can’t be had just then (a proxy’s error page, no saved copy over http): not opened until it can', async () => {
  let bad = 3; const good = all('new');
  const w = open(APP, { net: (u) => (u === '/' && bad-- > 0 ? (bad % 2 ? '' : null) : good(u)) });
  w.V.checkApp('new'); w.V.checkApp('new');
  await wait(20); // (a reload here would be the end of it: "Bad gateway" on a TV)
  if (bad > 0) assert.strictEqual(w.reloads, 0);
  await until(() => w.reloads);
  assert.strictEqual(w.reloads, 1);
  assert.strictEqual(w.asked.filter((u) => u === '/').length, 4, 'three times in vain, then once');
});

test('a page that gave up on one version takes the next', async () => {
  const w = open(APP, { net: all('newer'), kept: { 'ip.appFor': '"new"', 'ip.appTries': '6' } });
  w.V.checkApp('new'); await wait(40);
  assert.deepStrictEqual([w.reloads, w.toasts], [0, 1], 'only offered: loaded seven times and still the old one');
  w.V.checkApp('newer'); await until(() => w.reloads);
  assert.strictEqual(w.reloads, 1);
});

test('a film started while the new version is waited for isn’t cut off', async () => {
  let there = false; const good = all('new');
  const w = open(APP, { net: (u) => (there ? good(u) : '') });
  w.V.watch = { it: null };
  w.V.checkApp('new'); await wait(30);
  w.V.watch.it = {}; there = true; await until(() => w.toasts);
  assert.deepStrictEqual([w.reloads, w.toasts], [0, 1]);
  w.V.watch.it = null; w.V.emit('route', {}); await until(() => w.reloads);
  assert.strictEqual(w.reloads, 1, 'after it');
});

test('3.0.9’s script under the new page (kept by its service worker; it can’t tell): the page’s first script sees to it', async () => {
  const run = async ({ V = {}, js = null, kept = {}, late = 0, play }) => {
    let n = 0; const good = all('new');
    const w = open(['web/early.js'], { mine: 'new', js, kept, net: (u) => (n++ < late ? 'var V;/* 3.0.9 */' : good(u)), over: { V } });
    w.document.querySelector = () => null;
    if (play) V.watch = { it: {} };
    const due = !js && !kept['ip.early'];
    w.on.load.forEach((f) => f()); if (due && !play) await until(() => w.reloads); else await wait(40);
    if (play) { assert.strictEqual(w.reloads, 0, 'not during a film'); V.watch.it = null; await until(() => w.reloads); }
    return w.reloads;
  };
  assert.strictEqual(await run({}), 1);
  assert.strictEqual(await run({ late: 3 }), 1, 'once the new one comes');
  assert.strictEqual(await run({ play: true }), 1);
  assert.strictEqual(await run({ kept: { 'ip.early': 'new' } }), 0, 'once for each version');
  assert.strictEqual(await run({ js: 'new' }), 0);
  assert.strictEqual(await run({ js: 'older' }), 0, 'from 3.0.10 on the app does that itself');
});

test('a question that never gets an answer doesn’t keep the page on the old app: asked again', async () => {
  let n = 0; const good = all('new');
  const w = open(APP, { net: good }), f = w.fetch;
  w.fetch = (u) => (n++ < 3 ? new Promise(() => {}) : f(u));
  w.V.checkApp('new'); await until(() => w.reloads);
  assert.strictEqual(w.reloads, 1);
});

test('the styles not to be had as the page opens: Chrome has a sheet then all the same, one nobody may read; asked for again all the same', async () => {
  for (const [sheet, puts] of [[{ cssRules: [] }, 1], [null, 1], [{ cssRules: [{}] }, 0], [{ get cssRules() { throw new Error('Cannot access rules'); } }, 1]]) {
    let put = 0;
    const w = open(['web/early.js'], { mine: 'new', net: all('new') });
    w.document.querySelector = (q) => (/app\.css/.test(q) ? { href: '/app.css?v=new', sheet, parentNode: { replaceChild() { put++; } } } : null);
    w.on.load.forEach((f) => f()); if (puts) await until(() => put); else await wait(40);
    assert.strictEqual(put, puts);
  }
});

test('3.0.9’s styles under the new page: the new ones are put beside them, by another address, once they come', async () => {
  const run = async (had, answers) => {
    let put = null, gone = 0;
    const w = open(['web/early.js'], { mine: 'new', net: () => (answers.length > 1 ? answers.shift() : answers[0]), over: { CSS: { supports: () => true }, getComputedStyle: () => ({ getPropertyValue: () => had }) } });
    const l = { href: '/app.css?v=new', sheet: { cssRules: [{}] }, parentNode: { insertBefore(n) { put = n; }, removeChild() { gone++; } } };
    w.document.querySelector = (q) => (/app\.css/.test(q) ? l : null);
    w.on.load.forEach((f) => f()); if (had !== 'new') await until(() => put || /other/.test(answers[0]) && w.asked.length); else await wait(40);
    if (put) { assert.strictEqual(gone, 0, 'the old ones stay until the new ones are in'); put.onload(); assert.strictEqual(gone, 1); }
    return [put && put.href, w.asked.length];
  };
  assert.deepStrictEqual(await run('', [null, '', 'a{}', ':root{--app-v:new}']), ['/app.css?v=new&again=1', 4]);
  assert.deepStrictEqual(await run('new', ['x']), [null, 0], 'as it should be');
  assert.deepStrictEqual(await run('', [':root{--app-v:other}']), [null, 1], 'a newer one still: the app sees to that');
});
