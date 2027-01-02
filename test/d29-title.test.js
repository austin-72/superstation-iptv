'use strict';
// A series' page: its seasons and episodes (web/js/episodes.js), several marked watched at once, and episodes' own names.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const fn = (src, name) => { const a = src.indexOf(`V.${name} = function`); return src.slice(a, src.indexOf('\n};', a) + 3); };

/** Episodes: `seasons` as [season, how many]; keys "s3e5". */
const eps = (...seasons) => seasons.flatMap(([s, n, skip = []]) => Array.from({ length: n }, (_, i) => i + 1).filter((e) => !skip.includes(e)).map((e) => ({ k: `s${s}e${e}`, t: 'episode', sk: 'show', s, e, n: 'Show', et: 'Name', d: 2400, i: 'x', plot: 'y' })));
function app(P = {}, o = {}) {
  const calls = [], said = [], played = [];
  const S = { data: { progress: P, prefs: {} }, settings: {}, profile: {} };
  const words = (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (v && k in v ? v[k] : m));
  const V = { canParty: () => true, tvMode: !!o.tv, device: {}, t: words, tn: (n, one, many) => words(n === 1 ? one : many, { n }), plural: (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`, esc: String, icon: () => '', tint: () => '', en: (s) => s, emit() {}, on: (n, f) => { V.heard = f; return () => {}; }, fail(e) { throw e; }, areaOff: () => false,
    midway: (p) => !!p && p.p > 20 && !p.w, progressOf: (k) => P[k] || null, pctOf: (k) => (!P[k] ? 0 : P[k].w ? 1 : P[k].p / P[k].d), epLabel: (e) => `S${e.s}:E${e.e}`, fmtLeft: (s) => Math.round(s / 60) + ' min left', fmtLen: (s) => s / 60 + ' min', epAirDate: (d) => d, airsOn: (d) => 'Airs ' + d, isNewEpisode: () => false, toast: (m, x) => said.push([m, x]), play: (e, x) => played.push([e.k, x]), menu: (b, items) => { V.items = items.filter(Boolean); },
    on: (n, f) => { V._on[n] = f; return () => { delete V._on[n]; }; }, _on: {}, showOf: () => null,
    api: async (u, x) => { calls.push([u, x.body]); return {}; } };
  const store = read('web/js/store.js');
  const parts = {}, el = (cls) => ({ innerHTML: '', className: cls, cls: new Set(), scrollLeft: 0, clientWidth: o.wide ? 1300 : 0, scrollWidth: 0, hidden: false, on: {}, classList: { toggle(c, v) { v ? this.has.add(c) : this.has.delete(c); }, has: new Set(), add() {}, remove() {}, contains: (c) => cls === c }, addEventListener(n, f) { this.on[n] = f; }, contains: () => true, focus() {}, setAttribute() {} });
  const host = el('host');
  V.$ = (s, r) => (/^\.(eps|eps-ss|eps-parts|eps-more)$/.test(s) ? (s === '.eps-ss' && !/eps-ss/.test(host.innerHTML) ? null : parts[s] || (parts[s] = el(s.slice(1)))) : null);
  V.$$ = () => [];
  const ctx = vm.createContext({ V, S, pendingProgress: {}, document: { activeElement: null, documentElement: { contains: () => true } }, setTimeout, clearTimeout, Promise, parseFloat });
  vm.runInContext(fn(store, 'markWatched') + fn(store, 'resumePoint') + read('web/js/episodes.js'), ctx);
  const list = (E, coming) => { V.entry = (k) => E.find((e) => e.k === k); let n = 0; const l = V.episodeList(host, { it: { k: 'show', n: 'Show' }, eps: E, coming, resume: (l) => V.resumePoint({}, l), changed: () => n++, order: () => false });
    const press = (at, x = {}) => host.onclick({ detail: 1, target: { closest: () => ({ hasAttribute: (a) => a in at, getAttribute: (a) => at[a], classList: { contains: (c) => c === at.cls }, closest: () => ({ getAttribute: () => at.k }), focus() {} }) }, ...x });
    return { l, press, changed: () => n, rows: () => [...parts['.eps'].innerHTML.matchAll(/<div class="ep([^"]*)" data-k="(\w+)"/g)].map((m) => m[2] + m[1].replace(/ /g, ' .')), html: () => parts['.eps'].innerHTML, strip: () => (parts['.eps-ss'] ? [...parts['.eps-ss'].innerHTML.matchAll(/class="chip([^"]*)" data-s="(\d+)"/g)].map((m) => m[2] + (/ on/.test(m[1]) ? '*' : '') + (/done/.test(m[1]) ? '✓' : '')) : []), parts }; };
  return { V, S, calls, said, played, list, host };
}
const seen = (list, at = 1000) => Object.fromEntries(list.map((e, i) => [e.k, { p: 0, d: e.d, w: true, at: at + i, sk: 'show' }]));

test('a series opens where you are: its season, the episodes before it folded into one line, the one you’re at first', () => {
  const E = eps([0, 2], [1, 10], [2, 8], [3, 12]), upTo = E.filter((e) => e.s && (e.s < 3 || e.e < 5));
  const a = app({ ...seen(upTo), s3e5: { p: 600, d: 2400, at: 5000, sk: 'show' } }), p = a.list(E, []);
  assert.deepStrictEqual(p.strip(), ['1✓', '2✓', '3*', '0'], 'the specials last, the seasons you’ve seen ticked');
  assert.strictEqual(p.l.season(), 3);
  assert.match(p.html(), /data-unfold>.*Episodes 1–4.*Watched/);
  assert.strictEqual(p.rows()[0], 's3e5 .cur .half');
  assert.match(p.html(), /ep-left">30 min left</);
  p.press({ 'data-unfold': '' });
  assert.deepStrictEqual(p.rows().slice(0, 2), ['s3e1 .seen', 's3e2 .seen']);
  p.press({ 'data-s': '1' });
  assert.deepStrictEqual([p.strip().indexOf('1*✓'), p.rows().length, /unfold/.test(p.html())], [-1, 10, false], 'another season: all of it');
  p.press({ k: 's1e4', 'data-ep': 'play' });
  assert.strictEqual(a.played[0][0], 's1e4');
  // Two columns: whole lines are folded, so the one before may stay beside it.
  const w = app({ ...seen(upTo), s3e5: { p: 600, d: 2400, at: 5000, sk: 'show' } }, { wide: true }).list(E, []);
  assert.strictEqual(w.rows()[0], 's3e5 .cur .half');
  const w2 = app(seen(upTo.slice(0, -1)), { wide: true }).list(E, []);
  assert.deepStrictEqual(w2.rows().slice(0, 2), ['s3e3 .seen', 's3e4 .cur']);
});
test('the episode that’s playing is the one marked, and the mark goes along to the next', () => {
  const E = eps([1, 4]), a = app({ s1e1: { p: 600, d: 2400, at: 5000, sk: 'show' } }), p = a.list(E, []);
  assert.strictEqual(p.rows()[0], 's1e1 .cur .half');
  a.V.watch = { it: E[1] }; a.V._on.playing(E[1]);
  assert.deepStrictEqual(p.rows().slice(0, 2), ['s1e1 .half', 's1e2 .cur']);
  assert.match(p.html(), /data-k="s1e2"[\s\S]*?ep-left">Playing</);
  a.V.watch = { it: { t: 'episode', k: 'other', sk: 'elsewhere' } }; a.V._on.playing();
  assert.strictEqual(p.rows()[0], 's1e1 .cur .half', 'another series: where you were, as before');
});
test('everything seen: the last season, where what’s still to come is; nothing seen: the first real one, with nothing “up next”', () => {
  const E = eps([0, 1], [1, 3], [2, 3]);
  const p = app(seen(E.slice(1))).list(E, [{ s: 2, e: 4, et: 'Later', air: '2027-01-07' }]);
  assert.strictEqual(p.l.season(), 2);
  assert.match(p.html(), /ep-soon[\s\S]*4\. Later[\s\S]*Airs 2027-01-07/);
  const q = app().list(E, []);
  assert.strictEqual(q.l.season(), 1);
  assert.doesNotMatch(q.html(), /Up next/);
  assert.match(app(seen(E.slice(1, 2))).list(E, []).html(), /Up next/);
});
test('drawn first with the episodes known here, then with all of them: it goes to where you are, unless you’ve moved in it', () => {
  const old = eps([1, 5], [2, 5]), E = eps([1, 5], [2, 5], [3, 4]), P = seen(E.slice(0, 11));
  const p = app(P).list(old, []);
  assert.strictEqual(p.l.season(), 1);
  assert.strictEqual(p.l.update(E, []), true);
  assert.deepStrictEqual([p.l.season(), p.rows()[1]], [3, 's3e2 .cur']);
  const q = app(P).list(old, []);
  q.press({ 'data-s': '2' });
  q.l.update(E, []);
  assert.strictEqual(q.l.season(), 2);
  assert.strictEqual(app().list(eps([1, 5]), []).l.update(E, []), false, 'one season became three: made again');
});
test('the page drawn again under someone who went to another season: that season again, until Play goes elsewhere', () => {
  const E = eps([1, 5], [2, 5], [3, 5]), a = app(seen(E.slice(0, 6))), p = a.list(E, []);
  assert.strictEqual(p.l.season(), 2);
  p.press({ 'data-s': '3' });
  assert.strictEqual(a.list(E, []).l.season(), 3);
  a.S.data.progress.s1e2.at = 9000;
  assert.strictEqual(a.list(E, []).l.season(), 1);
});
test('episodes that are missing are said between the ones that are here, not when the numbers jump by a system', () => {
  const p = app().list(eps([1, 12, [4, 8, 9]]), []);
  assert.match(p.html(), /Episode 4 isn’t here/);
  assert.match(p.html(), /Episodes 8–9 aren’t here/);
  const { V } = app();
  assert.strictEqual(V.epl.gap({ s: 1, e: 120 }, { s: 1, e: 201 }), null);
  assert.strictEqual(V.epl.gap({ s: 0, e: 1 }, { s: 0, e: 3 }), null);
  assert.strictEqual(V.epl.gap({ s: 1, e: 3 }, { s: 1, e: 3 }), null);
});
test('a season of 550: fifty at a time, open at the part you’re in', () => {
  const E = eps([1, 550]), p = app(seen(E.slice(299, 300))).list(E, []);
  assert.strictEqual((p.parts['.eps-parts'].innerHTML.match(/data-p=/g) || []).length, 11);
  assert.match(p.parts['.eps-parts'].innerHTML, /chip sm on land" data-p="6"[^>]*>301–350/);
  assert.deepStrictEqual([p.rows()[0], p.rows().length], ['s1e301 .cur', 50]);
  p.press({ 'data-p': '0' });
  assert.strictEqual(p.rows()[0], 's1e1');
  assert.strictEqual(app().V.epl.parts(eps([1, 60])).length, 0);
});
test('a name once: “12. Name”, “Episode 12” with none, or when its name is only that', () => {
  const { V } = app();
  assert.deepStrictEqual([{ e: 12, et: 'Low Tide' }, { e: 12, et: '' }, { e: 12, et: 'Episode 12' }, { e: 7, et: '7 Days' }].map(V.epl.name), ['12. Low Tide', 'Episode 12', 'Episode 12', '7. 7 Days']);
});
test('a season marked watched: in one request, with a way back; one before where you are doesn’t move where Play goes', async () => {
  const E = eps([1, 5], [2, 5], [3, 5]), half = { p: 600, d: 2400, at: 5000, sk: 'show' };
  const a = app({ s2e2: { ...half } }), p = a.list(E, []);
  const mark = (s, label) => { p.press({ 'data-s': String(s) }); p.press({ cls: 'eps-more' }); a.V.items.find((x) => x.label === label).fn(); };
  mark(1, 'Mark the season as watched');
  await 0;
  assert.strictEqual(a.V.resumePoint({}, E).ep.k, 's2e2', 'still the one half watched');
  assert.strictEqual(a.calls.length, 1);
  assert.deepStrictEqual([a.calls[0][0], a.calls[0][1].on, a.calls[0][1].eps.map((e) => e.k).join()], ['/api/progress/many', true, 's1e1,s1e2,s1e3,s1e4,s1e5']);
  assert.ok(a.calls[0][1].ago > 0);
  assert.strictEqual(p.changed(), 1);
  assert.match(a.said[0][0], /5 episodes marked as watched/);
  a.said[0][1].action.fn(); await new Promise((r) => setTimeout(r, 2));
  assert.deepStrictEqual(Object.keys(a.S.data.progress), ['s2e2']);
  // Everything up to one further on: Play goes to the one after it.
  p.press({ k: 's3e2', 'data-ep': 'menu' });
  a.V.items.find((x) => /up to here/.test(x.label)).fn();
  assert.strictEqual(a.V.resumePoint({}, E).ep.k, 's3e3');
  assert.strictEqual(Object.keys(a.S.data.progress).length, 12);
});
test('the server: many places at once, in order, behind the one you’re at; not watched any more leaves the history', async () => {
  const { UserData } = require('../lib/userdata');
  const D = fs.mkdtempSync(path.join(os.tmpdir(), 'title-')), ud = new UserData(D);
  try {
    const P = () => ud.of('p').data.progress;
    ud.progress('p', { k: 'b2', p: 600, d: 2400, sk: 's', t: 'episode' }); ud.played('p', { k: 'a1', s: 60, t: 'episode', sk: 's' });
    assert.strictEqual(ud.watchedMany('p', { sk: 's', on: true, ago: 50, eps: [{ k: 'a1', d: 2400 }, { k: 'a2', d: 0, n: 'X' }, null, {}] }), 2);
    assert.ok(P().a1.w && P().a2.w && P().a1.at < P().a2.at && P().a2.at < P().b2.at);
    assert.deepStrictEqual([P().a2.sk, P().a2.d, P().a1.p, P().a2.n], ['s', 1, 0, 'X']);
    ud.watchedMany('p', { on: false, eps: [{ k: 'a1' }] });
    assert.deepStrictEqual([P().a1, !!P().a2, ud.of('p').data.history.length], [undefined, true, 1]);
    ud.of('p').data.prefs.historyPaused = true;
    assert.strictEqual(ud.watchedMany('p', { on: true, eps: [{ k: 'a3' }] }), 0);
    assert.strictEqual(ud.watchedMany('p', { on: true, eps: 'x' }), 0);
  } finally { await ud.of('p').flush(); fs.rmSync(D, { recursive: true, force: true }); }
});
test('a remote: into the seasons and the episodes from above or below lands on the one that’s its place', () => {
  const src = read('test/n310-tv.test.js'), page = new Function('require', '__dirname', src.slice(0, src.indexOf("\ntest('")) + '\nreturn page;')(require, __dirname);
  const p = page(), play = p.view.add('button.btn', [100, 300, 200, 70]);
  const strip = p.view.add('div.chips', [100, 500, 1700, 60], { 'data-land': '' }), s = [1, 2, 3, 4].map((n) => strip.add('button.chip' + (n === 4 ? '.land' : ''), [100 + n * 80, 500, 70, 60]));
  const row = p.view.add('div.row-scroll', [0, 600, 1920, 300], { 'data-land': '' }), e = [1, 2, 3].map((n) => row.add('button.ep-play' + (n === 2 ? '.land' : ''), [100 + n * 350, 600, 330, 190]));
  const under = p.view.add('a.card', [100, 950, 270, 400]);
  play.focus();
  const all = { play, under, s1: s[0], s2: s[1], s3: s[2], s4: s[3], e1: e[0], e2: e[1], e3: e[2] }, name = (x) => Object.keys(all).find((k) => all[k] === x) || 'nothing';
  const go = (k, want) => { p.key(k); assert.strictEqual(name(p.doc.activeElement), name(want), k); };
  go('ArrowDown', s[3]); go('ArrowLeft', s[2]); go('ArrowDown', e[1]); go('ArrowRight', e[2]); go('ArrowDown', under); go('ArrowUp', e[1]); go('ArrowUp', s[3]); go('ArrowUp', play);
});
test('an episode’s own name: its number, the file’s kind and the language round it go; a name that begins with another number stays', () => {
  const { cleanEpTitle } = require('../lib/catalog');
  const c = (t) => cleanEpTitle(t, 'The Night Desk', 5);
  assert.deepStrictEqual(['5. What We Keep', '05 - What We Keep', 'Ep 5 - What We Keep', 'Episode 5: What We Keep', 'S01.E05.What We Keep', 'What We Keep [1080p] (MULTI)', 'What We Keep VOSTFR', 'What We Keep.mkv'].map(c), Array(8).fill('What We Keep'));
  assert.deepStrictEqual(['The.Night.Desk.S01E05.1080p.WEB-DL.x264.mkv', 'E05', 'S01E05'].map(c), ['', '', '']);
  for (const t of ['Episode 6: Pilot', '5 Days', '7. Heaven', 'U.S. Marshals', 'S.O.S.', 'Vol. 5: End', 'Mr. Ts']) assert.strictEqual(c(t), t);
  assert.strictEqual(cleanEpTitle('5. What We Keep', 'The Night Desk'), '5. What We Keep', 'its number not known: left');
});
