'use strict';
// 3.0.9: found in a household's own log — work done over and over, or against the wrong copy.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Markers } = require('../lib/markers');
const { Catalog } = require('../lib/catalog');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'd309-'));

function season(over = {}) {
  const eps = [1, 2, 3, 4, 5].map((n) => ({ k: 'e' + n, t: 'episode', sk: 'S', s: 1, e: n, src: 'A', u: 'http://a/' + n, alts: n === 4 ? [] : [{ l: 'C', u: 'http://c/' + n }, { l: 'B', u: 'http://b/' + n }] }));
  const m = new Markers({ dataDir: tmp(), catalog: { shows: new Map([['S', eps.map((e) => e.k)]]), extra: new Map(), get: (k) => eps.find((e) => e.k === k) }, media: { available: false },
    inputOf: (e, alt) => ({ input: alt >= 0 ? e.alts[alt].u : e.u }), allowed: () => true, ...over });
  const asked = [];
  m._detector = { detectSeason: async (items) => { asked.push(items.map((x) => x.input)); return items.map((x) => (/\/\/a\//.test(x.input) ? { id: x.id, error: 'ffprobe failed (1): 403 http://a/secret' } : { id: x.id, intro: over.none ? null : { start: 0, end: 20 }, source: 'audio' })); } };
  return { m, asked };
}
test('intro detection reads the neighbours from the provider being watched, not a main copy that may be dead', async () => {
  const { m, asked } = season();
  m.want('e3', 1); await m.queue;
  assert.deepStrictEqual(asked[0], ['http://b/1', 'http://b/2', 'http://b/3', 'http://a/4', 'http://b/5']);
  assert.ok(m.get('e2').intro); assert.strictEqual(m.get('e4').intro, null);
  assert.ok(!m.store.data.seasons['S:1'].keys.includes('e4'), 'one that couldn’t be read isn’t taken for looked at');
  m.store.data.seasons['S:1'].failed = 0;
  m.want('e4', -1); await m.queue;
  assert.strictEqual(asked.length, 2, 'it’s tried again');
});
test('intro detection: nothing found isn’t looked for again each evening; nothing readable waits half an hour; no spare connection, not at all', async () => {
  const a = season({ none: true });
  a.m.want('e3', 1); await a.m.queue;
  a.m.store.data.seasons['S:1'].tried -= 12 * 3600e3; a.m.store.data.seasons['S:1'].failed = 0;
  a.m.want('e3', 1); await a.m.queue;
  assert.strictEqual(a.asked.length, 1);
  const b = season();
  b.m.want('e3', -1); await b.m.queue; b.m.want('e3', -1); await b.m.queue;
  assert.strictEqual(b.asked.length, 1);
  let free = true;
  const c = season({ allowed: () => free });
  c.m.want('e3', 1); free = false; await c.m.queue;
  assert.strictEqual(c.asked.length, 0, 'someone else started watching meanwhile');
});

test('an event channel whose event is over doesn’t give every device a new catalogue', () => {
  const ch = (name, id) => ({ name, type: 'live', url: `http://p/live/u/p/${id}.ts`, group: 'EVENTS' });
  const epg = { virtual: new Map(), idx: {}, guides: new Set(), resolve: ({ tvgId, name }) => (/PPV 1/.test(name) ? 'g1' : null), has(id) { return this.guides.has(id) || this.virtual.has(id); } };
  const c = new Catalog({ lists: { all: () => [{ id: 'A', name: 'A', enabled: true, type: 'xtream' }], parsed: new Map([['A', { items: [ch('PPV 1: Lions vs Bears 20:00', 1), ch('PPV 2: Cats vs Dogs 20:00', 2), ch('News', 3)], epgUrls: [] }]]) }, epg, getSettings: () => ({}) });
  c.build();
  const live = c.items.filter((i) => i.t === 'live');
  for (const i of live) if (!/News/.test(i.n)) i.rn = i.n;
  const ev = live.filter((i) => i.rn);
  assert.strictEqual(ev.length, 2);
  epg.virtual = new Map(ev.map((i) => ['ev:' + i.k, [{ s: 1, e: 2, t: 'x' }]]));
  assert.strictEqual(c.epgChanged(), true, 'listings for them: devices are told');
  const v = c.version;
  epg.guides.add('g1'); epg.virtual = new Map();
  assert.strictEqual(c.epgChanged(), false, 'over: nothing to tell');
  assert.strictEqual(c.version, v);
  assert.strictEqual(ev.find((i) => /PPV 1/.test(i.rn)).epg, 'g1', '(its guide’s listings, when it has one)');
  assert.ok(ev.every((i) => i.epg));
});

test('channel checks: the relay not reachable from the house isn’t the channel’s fault; the relay’s own answer is', async () => {
  const { Health, Checker, probe } = require('../lib/health');
  const it = { k: 'c1', t: 'live', n: 'News', src: 'L', u: 'http://prov/1.ts' };
  const cat = { version: '1', items: [it], get: () => it };
  let ans;
  const health = new Health(tmp(), { catalog: () => cat });
  const ck = new Checker({ health, catalog: () => cat, lists: { all: () => [] }, usage: () => [], conns: () => [], other: () => '', headers: (h) => h, via: () => ({ url: 'http://relay/x', headers: {} }), fetch: async () => ans(), log() {}, every: 1e9 });
  const c = Health.copies(it)[0];
  ans = () => { throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('getaddrinfo ENOTFOUND relay'), { code: 'ENOTFOUND' }) }); };
  await ck.check({ id: 'L' }, { it, c }); await ck.check({ id: 'L' }, { it, c });
  assert.deepStrictEqual(Object.keys(health.d.copies), []);
  ans = () => ({ ok: false, status: 502, headers: { get: () => null } });
  await ck.check({ id: 'L' }, { it, c });
  assert.strictEqual(health.d.copies[c.id].n, 1);
  clearInterval(ck._t);
  const r = await probe('http://x', {}, { fetch: async () => { const cause = new AggregateError([Object.assign(new Error('x'), { code: 'ECONNREFUSED' })]); throw Object.assign(new TypeError('fetch failed'), { cause }); } });
  assert.match(r.err, /refused to connect/);
});

test('a smaller picture the viewer chose is what’s tried first, on the next channel too', async () => {
  const vm = require('vm');
  const s = fs.readFileSync(path.join(__dirname, '../web/js/player.js'), 'utf8');
  const src = s.slice(s.indexOf('PP._planNow = function'), s.indexOf('/**\n * Does this browser let this https page'));
  const plan = async (quality, info, routing) => {
    const V = { en: (x) => x, playCaps: () => ({}), guessKind: () => 'ts', relayOn: () => true, mixedOk: async () => false, mkvPlays: () => false, mbSupported: () => false, device: {}, api: async () => info };
    const ctx = vm.createContext({ PP: {}, V, S: { settings: { ffmpeg: true, routing } }, navigator: { userAgent: '' }, location: { protocol: 'https:', origin: '' }, window: {}, Promise });
    vm.runInContext(src, ctx);
    const p = Object.assign({ url: 'https://relay/x', headers: {}, token: 1, alt: -1, _quality: () => quality, _directRoutes: () => [{ via: 'direct', kind: info.kind }] }, ctx.PP);
    return (await p._planNow({ k: 'a', t: 'live' })).map((x) => x.via).join();
  };
  const ts = { kind: 'ts', relay: true, url: 'https://relay/x' };
  assert.strictEqual(await plan(360, ts), 'session,direct');
  assert.strictEqual(await plan(0, ts), 'direct,session,session');
  assert.strictEqual(await plan(1080, ts), 'direct,session');
  assert.strictEqual(await plan(360, { ...ts, kind: 'hls' }), 'direct,session', 'in several sizes: held to it as it plays');
  assert.strictEqual(await plan(360, ts, 'direct-only'), 'direct');
});

test('a provider that hangs up as it’s asked is a provider not reached, not the converter’s own words', () => {
  const { friendlyFfmpegError, providerFailed } = require('../lib/media');
  const said = '[in#0 @ 0x1] Error opening input: End of file\nError opening input file http://p/1.ts.\nError opening input files: End of file';
  assert.match(friendlyFfmpegError(said, 1), /^Couldn’t reach the provider/);
  assert.ok(providerFailed(said));
  assert.ok(!providerFailed('Invalid data found when processing input'));
});
