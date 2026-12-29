// The server not answering for 2 to 6 s, every 15 minutes and at the end of every build (3.0.12).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventGuide, parseEventName, stampZones } = require('../lib/events');
const { Catalog } = require('../lib/catalog');
const { Epg } = require('../lib/epg');

const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'd26-')); process.on('exit', () => fs.rmSync(d, { recursive: true, force: true })); return d; };
const turn = () => new Promise((r) => setImmediate(r));
const NOW = Date.parse('2026-12-26T12:00:00Z');
const SHAPES = [
  'USA | PPV %: Lions vs Bears (Sat 26 Dec 22:00 ET)', 'NFL % | Bills vs Chiefs @ 8:20 PM ET', 'EVENT % - 2026-12-27 19:45 Arsenal v Chelsea', 'ESPN+ %: NCAAF | Texas vs Michigan 12/27 3:30PM EST',
  'US (ESPN+ %) | Akron vs. Toledo Dec 27 1:00PM ET (2026-12-27 13:01:35)', 'AU (STAN %) | Sharks vs. Kings (2026-12-27 19:30:05)', 'DAZN % - NO EVENT STREAMING', 'PPV % | HD', 'MATCH %: Porto v Benfica 23:30', 'PPV %: Lions vs Bears 7-10 PM',
];
const names = (n, from = 0) => Array.from({ length: n }, (_, i) => SHAPES[i % SHAPES.length].replace('%', (i + from) % 999).replace(/ (vs?\.?) /, ` $1 X${i + from} `)); // (each its own: none read before)

/** The routes with their half-minute timer in hand. */
function setUp({ items, version = '1', profiles = [], userdata = {}, D = tmp() }) {
  const catalog = { version, items, get: (k) => catalog.items.find((x) => x.k === k), filterFor: () => ({ test: () => true }) };
  const epg = { idx: {}, virtual: new Map(), sets: 0, setVirtual(m) { this.virtual = m; this.sets++; }, onChange() {}, range(id, a, b) { return (this.virtual.get(id) || []).filter((p) => p.e > a && p.s < b); } };
  const si = global.setInterval; let every;
  global.setInterval = (f, ms) => { if (ms === 30e3) every = f; return { unref() {} }; };
  let p8;
  try {
    p8 = require('../lib/routes-p8')({ route() {}, requireProfile() {}, requireAdmin() {}, readJSON: async (b) => b, HttpError: Error, D, catalog: () => catalog, epg, lists: { all: () => [{ id: 'A', name: 'A', tz: 'Europe/Paris' }] }, userdata, accounts: { profiles }, hub: { toProfile() {}, toAll() {} }, overrides: {}, chanShift: () => 0 });
  } finally { global.setInterval = si; }
  return { p8, catalog, epg, every };
}
const live = (list) => list.map((n, i) => ({ k: 'k' + i, t: 'live', n, rn: n, src: 'A' }));
const plain = (g) => JSON.stringify([[...g.info], [...g.map]]);

test('event channels’ names are taken apart once, and mean the same as when read afresh, whatever the time', () => {
  const list = names(400), g = new EventGuide();
  const tz = (i) => ['America/New_York', 'Europe/Paris', '', 'UTC', '+05:30', 'Not/AZone'][i % 6];
  const chans = list.map((n, i) => ({ k: 'k' + i, n, tz: tz(i) }));
  const real = String.prototype.normalize;
  let read = 0;
  for (const [round, h] of [0, 0.25, 5, 11.5, 12.2, 30, 24 * 200].entries()) {
    const now = NOW + h * 36e5;
    read = 0;
    String.prototype.normalize = function (...a) { read++; return real.apply(this, a); }; // eslint-disable-line no-extend-native
    try { stampZones(list, now); g.update(chans, now); } finally { String.prototype.normalize = real; } // eslint-disable-line no-extend-native
    if (round) assert.strictEqual(read, 0, 'not read again');
    for (const c of chans) assert.deepStrictEqual(g.info.get(c.k) || null, parseEventName(c.n, { tz: c.tz, now }));
  }
});

test('whether a time zone exists is asked once, not for every channel', () => {
  const real = Intl.DateTimeFormat;
  let asked = 0;
  Intl.DateTimeFormat = function (...a) { asked++; return new real(...a); };
  try { for (let i = 0; i < 50; i++) parseEventName(`EVENT ${i} - 20:00 Porto v Benfica`, { tz: 'Atlantic/Azores', now: NOW }); } finally { Intl.DateTimeFormat = real; }
  assert.ok(asked <= 3, `asked ${asked} times`);
});

test('the half-minute round reads the names in slices, and nothing is put in place before all are read', async () => {
  const { p8, epg, every } = setUp({ items: live(names(4000, 40000)) });
  every();
  assert.strictEqual(p8.guide.info.size, 0, 'the server is let go before they are all read');
  assert.match(p8.busy(), /event channels’ names/);
  let turns = 0;
  while (!p8.guide.info.size) { assert.strictEqual(epg.virtual.size, 0); await turn(); turns++; }
  assert.ok(turns > 1, String(turns));
  await turn();
  assert.strictEqual(epg.sets, 1);
  // Just what reading them in one go gives.
  const one = setUp({ items: live(names(4000, 40000)) });
  one.p8.refreshEvents(true);
  assert.strictEqual(one.p8.guide.info.size, 4000);
  assert.strictEqual(epg.virtual.size, one.epg.virtual.size);
  assert.deepStrictEqual([...p8.guide.info.keys()], [...one.p8.guide.info.keys()]);
});

test('a build reads its event channels’ names in slices as well', () => {
  const lists = { all: () => [{ id: 'A', name: 'A', enabled: true, type: 'xtream' }], parsed: new Map([['A', { items: names(300).map((name, i) => ({ name, type: 'live', url: `http://h/live/u/p/${i}.ts`, group: 'EVENTS' })), epgUrls: [] }]]) };
  const epg = new Epg(tmp()), c = new Catalog({ lists, epg, getSettings: () => ({}) });
  let steps = 0, whole = false;
  c.beforeLinks = function* (items) { for (let i = 0; i < 5; i++) { steps++; yield; } whole = items.length > 0; };
  c.build();
  assert.strictEqual(steps, 5);
  assert.ok(whole, 'and the links wait for it');
});

test('a build’s names take the place of a round being read; an old round never puts the old names back', async () => {
  const { p8, catalog, epg } = setUp({ items: live(names(3000, 30000)) });
  const old = p8.refreshSoon(true);
  assert.strictEqual(p8.guide.info.size, 0);
  const next = live(names(3000, 5000));
  for (const _ of catalog.beforeLinks(next)); // eslint-disable-line no-unused-vars
  const made = plain(p8.guide);
  assert.strictEqual(await old, false);
  assert.strictEqual(plain(p8.guide), made);
  assert.strictEqual(epg.sets, 0);
  catalog.items = next; catalog.version = '2';
  p8.refreshEvents();
  assert.strictEqual(epg.sets, 0, 'the finished one has nothing new');
  // One that was being read when another catalogue came in place: read again at the next round, not in 15 minutes.
  catalog.items = live(names(3000, 20000));
  const again = p8.refreshSoon(true);
  catalog.items = live(names(3000, 9000)); catalog.version = '2.1';
  assert.strictEqual(await again, false);
  await p8.refreshSoon();
  assert.strictEqual(p8.guide.info.get('k1').chan, 'NFL ' + (9001 % 999));
});

test('the round that comes while a build is finishing leaves the build’s new events alone', async () => {
  const { p8, catalog, epg, every } = setUp({ items: live(names(60, 50000)) });
  p8.refreshEvents(true);
  const sets = epg.sets, next = live(names(60, 60000));
  catalog._building = true;
  const g = catalog.beforeLinks(next);
  if (g && g.next) for (const _ of g); // eslint-disable-line no-unused-vars
  const made = plain(p8.guide);
  every();
  for (let i = 0; i < 5; i++) await turn();
  assert.strictEqual(plain(p8.guide), made);
  assert.strictEqual(epg.sets, sets);
  // In place: as made, nothing new to tell.
  catalog.items = next; catalog.version = '2'; catalog._building = false;
  p8.refreshEvents();
  assert.strictEqual(epg.sets, sets);
  assert.strictEqual(plain(p8.guide), made);
  // One that came to nothing: the names of the catalogue in use, once the build is over.
  catalog._building = true;
  const h = catalog.beforeLinks(live(names(60, 70000)));
  if (h && h.next) for (const _ of h); // eslint-disable-line no-unused-vars
  catalog._building = false;
  p8.refreshEvents();
  assert.strictEqual(epg.sets, sets + 1);
});

test('followed teams’ reminders: a breath after each profile, not a dozen in one go', async () => {
  const D = tmp(), profiles = Array.from({ length: 6 }, (_, i) => ({ id: 'p' + i }));
  fs.writeFileSync(path.join(D, 'follow.json'), JSON.stringify({ p: Object.fromEntries(profiles.map((p) => [p.id, { teams: ['Arsenal'], comps: [], auto: true }])), auto: {}, admin: {} }));
  let now = 0; const at = {};
  const d = Object.fromEntries(profiles.map((p) => [p.id, { reminders: [], favs: [] }]));
  const userdata = { of: (id) => { (at[id] = at[id] || new Set()).add(now); return { data: d[id] }; }, reminder: (id, { add }) => { if (add) d[id].reminders.push(add); } };
  const items = live([`EVENT 12 - ${new Date(Date.now() + 5 * 36e5).toISOString().slice(0, 16).replace('T', ' ')} UTC Arsenal v Chelsea`]);
  const { p8 } = setUp({ D, items, profiles, userdata });
  p8.refreshEvents(true);
  items[0].epg = 'ev:k0';
  let on = true;
  (function count() { now++; if (on) setImmediate(count); })();
  await p8.rebuildIndex(true);
  on = false;
  assert.ok(profiles.every((p) => d[p.id].reminders.length === 1), 'everybody’s set');
  const last = profiles.map((p) => Math.max(...at[p.id]));
  assert.strictEqual(new Set(last).size, 6, `each in a turn of its own: ${last}`);
  assert.match(p8.busy(), /games are on/);
});

// ---- the channels' links to the guide
const chan = (n) => ({ name: 'Station number ' + n, type: 'live', url: `http://h/live/u/p/${n}.ts`, group: 'TV', tvgId: 'c' + n });
function linkedTo(n) {
  const lists = { all: () => [{ id: 'A', name: 'A', enabled: true, type: 'xtream' }], parsed: new Map([['A', { items: Array.from({ length: n }, (_, i) => chan(i)), epgUrls: [] }]]) };
  const epg = { ids: () => false, virtual: new Map(), used: null, has: (id) => !!id, resolve: ({ tvgId }) => (epg.ids(tvgId) ? tvgId : null), useOnly(u) { epg.used = new Set(u); return Promise.resolve(false); } };
  const c = new Catalog({ lists, epg, getSettings: () => ({}) });
  c.build();
  return { c, epg, lists, on: () => c.items.filter((x) => x.epg).length };
}

test('a guide that came in: the channels are linked in slices, with the same outcome', async () => {
  const { c, epg, on } = linkedTo(6000), v = c.version;
  let asked = 0;
  epg.ids = (id) => { asked++; for (const end = performance.now() + 0.01; performance.now() < end;); return +id.slice(1) % 2 === 0; };
  const p = c.epgChangedSoon();
  assert.ok(asked < 6000, 'the server is let go before all of them are');
  assert.strictEqual(c.version, v);
  assert.strictEqual(await p, true);
  assert.strictEqual(on(), 3000);
  assert.notStrictEqual(c.version, v);
  assert.strictEqual(epg.used.size, 3000);
  assert.strictEqual(c.linking, null);
  const now = c.version;
  assert.strictEqual(await c.epgChangedSoon(), false, 'the same links: devices aren’t told');
  assert.strictEqual(c.epgChanged(), false, 'nor by the way in one go');
  assert.strictEqual(c.version, now);
});

test('another guide, a change by the admin or a new catalogue while they’re being linked: the links are the newest', async () => {
  const { c, epg, lists, on } = linkedTo(6000);
  const slow = (f) => (id) => { for (const end = performance.now() + 0.01; performance.now() < end;); return f(+id.slice(1)); };
  epg.ids = slow((n) => n % 2 === 0);
  const a = c.epgChangedSoon();
  await turn();
  epg.ids = slow((n) => n % 3 === 0);
  assert.strictEqual(c.epgChangedSoon(), a);
  assert.strictEqual(await a, true);
  assert.strictEqual(on(), 2000);
  // In one go meanwhile (the admin's own link for a channel).
  epg.ids = slow((n) => n % 4 === 0);
  const b = c.epgChangedSoon();
  await turn();
  epg.ids = slow((n) => n % 5 === 0);
  assert.strictEqual(c.epgChanged(), true);
  const v = c.version;
  await b;
  assert.strictEqual(on(), 1200);
  assert.strictEqual(c.version, v, 'one new version, not two');
  // A build begun and finished meanwhile.
  epg.ids = slow((n) => n % 2 === 1);
  const d = c.epgChangedSoon();
  await turn();
  lists.parsed.get('A').items.length = 5000;
  await c.buildAsync();
  await d;
  assert.deepStrictEqual([c.items.length, on(), epg.used.size], [5000, 2500, 2500]);
  assert.strictEqual(c.epgChanged(), false);
});

test('a guide that comes in during a build: linked before the new catalogue is used', async () => {
  const { c, epg, lists, on } = linkedTo(300);
  epg.ids = () => true;
  lists.parsed.get('A').items.push(chan(301));
  c.tagger = () => { if (c._building && !c.done) { c.done = 1; epg.ids = (id) => id !== 'c5'; c.epgChanged(); } return null; };
  await c.buildAsync();
  assert.strictEqual(on(), 300);
  assert.strictEqual(epg.used.has('c5'), false);
  assert.strictEqual(c._epgDirty, false);
  assert.strictEqual(c.epgChanged(), false);
});

test('a build that holds the server up says which part of it did', async () => {
  const { c } = linkedTo(20);
  c.beforeLinks = () => { for (const end = Date.now() + 520; Date.now() < end;); };
  await c.buildAsync();
  assert.strictEqual(c.held.at, 'event channels and the guide');
  assert.ok(c.held.ms >= 500 && Date.now() - c.held.when < 1000);
});

test('the better guide linking in steps: a pause at least every 256 channels, and the very links it makes in one go', () => {
  const epg = new Epg(tmp()), t = Date.now(), CC = ['us', 'uk', 'fr'];
  const word = (n) => [n & 7, (n >> 3) & 7, (n >> 6) & 7, (n >> 9) & 7].map((x) => ['ka', 'lo', 'mi', 'ran', 'ter', 'vos', 'del', 'fi'][x]).join('');
  const channels = {}, programmes = {}, items = [];
  const add = (id, n) => { channels[id] = { names: [n], icon: '' }; programmes[id] = [{ s: t, e: t + 36e5, t: 'A' }]; };
  for (let i = 0; i < 3000; i++) {
    const n = word(i), cc = CC[i % 3];
    if (i % 2) add(n + '.' + cc, i % 5 ? n + ' Sports' : n + ' One');
    items.push({ k: 'k' + i, t: 'live', n: i % 5 ? n + ' Sport HD' : 'The ' + n + ' 1', co: cc.toUpperCase(), ...(i % 4 ? {} : { tvgId: 'many' + (i % 40) + '.' + cc }) });
  }
  for (let i = 0; i < 40; i++) for (const cc of CC) add('many' + i + '.' + cc, 'Something Else ' + i);
  epg.setSource('g', { channels, programmes });
  const make = () => { const c = new Catalog({ lists: { all: () => [], parsed: new Map() }, epg, getSettings: () => ({}) }); c.items = items.map((x) => ({ ...x })); return c; };
  const links = (c) => c.items.map((x) => [x.epg || '', !!x._es]);
  const one = make(), sig = one._mapEpg();
  assert.ok(links(one).filter(([e]) => e).length > 1000 && links(one).some(([, s]) => s), 'some of each kind');
  // The most channels gone through between two pauses.
  const c = make(), real = epg.resolve;
  let run = 0, most = 0, pauses = 0, r;
  epg.resolve = function (x) { most = Math.max(most, ++run); return real.call(this, x); };
  const g = c._mapEpgSteps(c.items);
  while (!(r = g.next()).done) { run = 0; pauses++; }
  assert.ok(most <= 256, `${most} in one go`);
  assert.strictEqual(r.value, sig);
  assert.deepStrictEqual(links(c), links(one));
  // And the ids put on unrelated channels: looked at a few at a time.
  const named = items.filter((x) => x.tvgId).map((x) => ({ tvgId: x.tvgId, name: x.n })), h = epg.sharedSteps(named);
  let steps = 0;
  while (!(r = h.next()).done) steps++;
  assert.ok(steps >= 3, String(steps));
  assert.deepStrictEqual([...r.value.keys()], [...epg.sharedIds(named).keys()]);
});

test('a guide that comes in as a build ends: that build’s catalogue has its links, not one more version later', async () => {
  const { c, epg, on } = linkedTo(400);
  epg.ids = () => true;
  let asked = null;
  c.tagger = () => { if (c._building && !asked) { epg.ids = (id) => id !== 'c5'; asked = c.epgChangedSoon(); } return null; };
  await c.buildAsync();
  assert.strictEqual(on(), 399);
  const v = c.version;
  await asked; // (true when it was done before the build was, on a busy computer: the catalogue before it was linked too)
  assert.strictEqual(c.version, v);
});
