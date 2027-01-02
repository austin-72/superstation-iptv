// 3.4.0, around live channels: games (who plays, when, and which are only old ones shown again), event channels' names,
// own channels, channel lists and numbers, Right now, several channels at once. All names are made up or generic.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const E = require('../lib/events');
const F = require('../lib/follow');

const H = 3600e3, MIN = 60e3;
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// ---------------------------------------------------------------- event channels' names
const NOW = Date.UTC(2026, 11, 15, 12, 0); // a Tuesday; New York is at 7 in the morning
const ev = (n, o = {}) => E.parseEventName(n, { tz: 'Europe/Amsterdam', now: NOW, ...o });
const utc = (t) => new Date(t).toISOString().slice(0, 16);

test('an American league’s channel gives New York’s time, whatever the provider’s clock says', () => {
  for (const n of ['NFL Game Pass 1 : Harbour City @ Millbrook 8:20 PM', 'US| NHL LIVE 01 [8:20pm Harbour @ Mill]', 'NCAAF 21: 8:20PM Harbour at Mill']) assert.strictEqual(utc(ev(n).start), '2026-12-16T01:20', n);
  // A zone the name says, or that the admin chose or the list's names show, comes first; others go by the list's own.
  assert.strictEqual(utc(ev('NFL 05 | Harbour vs Mill 8:20 PM CT').start), '2026-12-16T02:20');
  assert.strictEqual(utc(ev('NFL 05 : Harbour vs Mill 8:20 PM', { sure: true }).start), '2026-12-15T19:20');
  assert.strictEqual(utc(ev('RUGBY 05 : Harbour vs Mill 8:20 PM').start), '2026-12-15T19:20');
});

test('event channels with nothing on say so: “event only”, a service’s own name, a country, a day decades off', () => {
  for (const n of ['US| FLO SPORTS 704 [EVENT ONLY]', 'PPV| SKY BOX OFFICE 1 [EVENT ONLY] ᴴᴰ', 'Setanta | Event 11', 'HBO Max UK | Event 1', 'NZ - SPARK SPORTS EVENT 6', 'PPV| EVENT 1 (BK)', 'CA (TSN+ 082) |  (2098-12-31 08:00:38)']) assert.strictEqual((ev(n) || {}).none, true, n);
  for (const n of ['LIVE EVENT 26 - MAINSTAGE Harbourland 2026', 'LIVE EVENT 21 - Harbour vs Mill']) assert.strictEqual(ev(n).none, false, n);
});

test('times as lists write them: “20:00 pm”, two in one, the day beside the date, one game named twice', () => {
  assert.strictEqual(utc(ev('Live Football 02 : Harbour vs Mill 20:00 pm').start), '2026-12-15T19:00');
  const two = ev('LIVE EVENT 08 - 6:30/8pm Harbour v Mill 2');
  assert.deepStrictEqual([two.title, utc(two.start)], ['Harbour v Mill 2', '2026-12-15T17:30']);
  assert.strictEqual(ev('SPF01 | 12:00 Harbour vs Mill // 18:00 Harbour vs Mill').title, 'Harbour vs Mill');
  const day = ev('OHL TV 00: Round 4 - Game 1: SAT @ MIL | UPCOMING | Thu Dec 17th 7:00PM');
  assert.match(day.title, /SAT @ MIL/);
  assert.strictEqual(utc(day.start), '2026-12-18T00:00');
});

test('a name with a time and no day is that day’s and the next’s, not every day’s for months', () => {
  const g = new E.EventGuide();
  const at = (n, now) => { g.update([{ k: 'a', n, tz: 'UTC' }], now); return { info: g.info.get('a'), list: g.map.get('ev:a') || [] }; };
  const name = 'RUGBY 6 : Harbour vs Mill 5:30 pm';
  assert.strictEqual(utc(at(name, NOW).info.start), '2026-12-15T17:30');
  for (let h = 6; h <= 24; h += 6) at(name, NOW + h * H);
  assert.strictEqual(utc(at(name, NOW + 24 * H).info.start), '2026-12-16T17:30'); // (lists put up tomorrow's too)
  for (let h = 30; h <= 48; h += 6) at(name, NOW + h * H);
  const third = at(name, NOW + 48 * H);
  assert.strictEqual(third.info.ended, true);
  assert.ok(third.list.every((p) => p.s < NOW + 48 * H), 'nothing ahead of it in the guide');
  // Another game on the channel, or the same after it was gone for days: new.
  assert.strictEqual(utc(at('RUGBY 6 : Harbour vs Ridge 5:30 pm', NOW + 49 * H).info.start), '2026-12-17T17:30');
  assert.strictEqual(utc(at(name, NOW + 9 * 24 * H).info.start), '2026-12-24T17:30');
  // A weekday's show is every week's; baseball is three days running.
  const other = new E.EventGuide(), ahead = (n, days) => { for (let h = 0; h <= days * 24; h += 12) other.update([{ k: 'b', n, tz: 'UTC' }], NOW + h * H); return other.info.get('b').ended; };
  assert.strictEqual(ahead('LIVE EVENT 3 : Sat 20:00 Harbour Fight Hour', 15), false);
  assert.strictEqual(ahead('MLB 03 : Harbour vs Mill 7:05 PM', 3), false);
});

// ---------------------------------------------------------------- the games
/** An index of these channels: { name: [[hours from now, minutes, title, what's told of it, more]] }. */
function index(chans, { now = NOW, first, its = {} } = {}) {
  const x = new F.SportsIndex();
  for (const [k, t] of Object.entries(first || {})) x.first.set(k, t);
  const list = Object.entries(chans).map(([n, l]) => { const ps = l.map(([h, m, t, d, o]) => ({ s: now + h * H, e: now + h * H + m * MIN, t, ...(d ? { d } : {}), ...o })); return { it: { k: n, n, g: 'Sports', epg: n, ...its[n] }, ps, list: (a, b) => ps.filter((p) => p.e > a && p.s < b) }; });
  const g = x.build(list, now);
  while (!g.next().done);
  x.chans = list;
  return x;
}
const games = (x) => x.games.map((g) => [(g.s - NOW) / H, g.t, g.ks.join()]);

test('an old game shown again isn’t a game: seen live, in a summary, of another season, or earlier in the week', () => {
  const x = index({
    'Arena 1': [[2, 120, 'Live: Harbour v Millbrook'], [3, 60, 'Live: The Desk'], [5, 60, 'Live: The Late Desk'], [30, 120, 'Harbour v Millbrook']],
    'Plaza Sport 2': [[8, 30, 'Harbour v Millbrook'], [9, 120, 'Harbour v Millbrook'], [12, 120, 'Serie A 21/22: Ridge v Lake'], [15, 30, 'Serie A HL 26/27: Ridge v Lake'], [20, 120, 'Ridge v Dale']],
  });
  assert.deepStrictEqual(games(x), [[2, 'Live: Harbour v Millbrook', 'Arena 1'], [20, 'Ridge v Dale', 'Plaza Sport 2']]);
  const p = (c, i) => x.chans[c].ps[i];
  assert.strictEqual(x.repeat(p(0, 0), p(0, 0).s), false);
  assert.strictEqual(x.repeat(p(0, 3), p(0, 3).s), true);
  assert.strictEqual(x.repeat(p(1, 0), p(1, 0).s), true, 'thirty minutes of it');
  assert.strictEqual(x.repeat(p(1, 4), p(1, 4).s), false);
  // Known from days ago (kept between restarts); and once it's known, again a fortnight later it's another.
  const y = index({ 'Plaza Sport 2': [[20, 120, 'Ridge v Dale'], [44, 120, 'Mill v Dale']] }, { first: { 'ridge~dale': NOW - 3 * 24 * H, 'mill~dale': NOW - 13 * 24 * H } });
  assert.deepStrictEqual(games(y).map((g) => g[1]), ['Mill v Dale']);
  // The return game, at the other's; and one that was to begin earlier and was put back.
  const z = index({ 'Plaza Sport 2': [[20, 120, 'Ridge v Dale'], [44, 120, 'Mill v Dale']] }, { first: { 'dale~ridge': NOW - 7 * 24 * H, 'mill~dale': NOW + 40 * H } });
  assert.deepStrictEqual(games(z).map((g) => g[1]), ['Ridge v Dale', 'Mill v Dale']);
});

test('a round long past, the last round there is being fourteen further on; “Live” before a name', () => {
  const t = (a, n) => `${a} - French Ligue 1 2026/2027 - Week ${n}`;
  const x = index({ 'Plaza Sport 2': [[2, 120, t('Cove vs Mill', 3)], [5, 120, t('Glen vs Dale', 16)], [8, 120, t('Ridge vs Lake', 17)], [11, 120, 'Live Women’s 2nd T20 - Cove v Dale']] }, { its: { 'Plaza Sport 2': {} } });
  assert.deepStrictEqual(games(x).map((g) => g[1]), [t('Glen vs Dale', 16), t('Ridge vs Lake', 17), 'Live Women’s 2nd T20 - Cove v Dale']);
  assert.strictEqual(F.compOf({ t: 'Final: Cove x Dale' }), '');
});

test('a guide that says “Live.” in what it tells: what it doesn’t say it of is an old one, on the channels beside it too', () => {
  const live = (t) => `Live. LIVE From ${t} Stadium.`;
  const x = index({
    'Megasport One': [[1, 120, 'Cup 26/27: Harbour v Mill', live('Harbour')], [4, 120, 'Cup 26/27: Ridge v Dale', live('Ridge')], [7, 120, 'Cup 26/27: Lake v Dale', live('Lake')], [9, 120, 'Cup 26/27: Old v Older', 'From Old Ground.']],
    'Megasport Two': [[2, 120, 'Cup 26/27: Cove v Mill', live('Cove')]],
    'Megasport Three': [[3, 120, 'Cup 26/27: Glen v Older', 'From the Glen.']],
    'Plaza Sport': [[5, 120, 'Cup: Glen v Mill', 'Live and exclusive on Plaza: the Cup.']],
  });
  assert.deepStrictEqual(games(x).map((g) => g[1]), ['Cup 26/27: Harbour v Mill', 'Cup 26/27: Cove v Mill', 'Cup 26/27: Ridge v Dale', 'Cup: Glen v Mill', 'Cup 26/27: Lake v Dale']);
});

test('who plays in “Live: NFL Football”: read from what’s told of it, also where only the home side is known', () => {
  const x = index({
    'City 7': [[6, 180, 'Live: NFL Football', 'The Detroit Lions host the New York Giants in NFL regular-season play at Ford Field. Detroit have won four of five.']],
    'City 9': [[6, 180, 'Live: NFL Football', 'From Ford Field in Detroit.']],
    'Arena 4': [[10, 150, 'Live: NHL Hockey', 'From Scotiabank Saddledome in Calgary, Alberta.']],
    'Arena 5': [[6, 150, 'Live: NBA Basketball', 'The Celtics host the Cavaliers in NBA regular-season play at TD Garden.'], [30, 120, 'NBA 26/27: LAL v HOU', 'Live. From Los Angeles.']],
    'Plaza 1': [[12, 60, 'Live: NFL Fantasy', 'Experts on the Detroit Lions.'], [14, 120, 'Live EFL', 'Harbour City play host to Millbrook Rovers at the Racecourse in the Sky Bet Championship.']],
  });
  const of = (team) => x.matching({ teams: [team], comps: [] }, { now: NOW }).map(({ g }) => [g.t, g.ks.join()]);
  assert.deepStrictEqual(of('Detroit Lions'), [['New York Giants @ Detroit Lions', 'City 7,City 9']]);
  assert.deepStrictEqual(of('Giants').length, 1);
  assert.deepStrictEqual(of('Calgary Flames'), [['NHL: Calgary Flames', 'Arena 4']]);
  const away = index({ 'Arena 4': [[10, 150, 'Live: NHL Hockey', 'From Scotiabank Saddledome in Calgary, Alberta.']], 'NHL 1': [[10, 180, 'Flames @ Kraken', '', { c: ['Sports', 'Event'], ud: 1 }]] }, { its: { 'NHL 1': { rn: 'x' } } });
  assert.deepStrictEqual(games(away).map((g) => [g[1], g[2]]), [['NHL: Calgary Flames', 'Arena 4'], ['Flames @ Kraken', 'NHL 1']]);
  assert.deepStrictEqual(of('Boston Celtics'), [['Cleveland Cavaliers @ Boston Celtics', 'Arena 5']]);
  assert.deepStrictEqual(of('Houston Rockets'), [['Los Angeles Lakers vs Houston Rockets', 'Arena 5']]);
  assert.deepStrictEqual(x.matching({ teams: [], comps: ['Championship'] }, { now: NOW }).map(({ g }) => g.t), ['Harbour City vs Millbrook Rovers']);
  assert.strictEqual(x.nameOf(x.chans[0].ps[0]), 'New York Giants @ Detroit Lions');
});

test('a game’s name with the competition run on after it is a game of both sides', () => {
  assert.deepStrictEqual(F.teamsOf('Harbour City v Millbrook Town Premier League Matchweek 19 2026/2027'), ['Harbour City', 'Millbrook Town']);
  assert.deepStrictEqual(F.teamsOf('MNF Giants at Lions'), ['Giants', 'Lions']);
  assert.deepStrictEqual(F.teamsOf('Rugby: Six Nations - England v France'), ['England', 'France']);
});

test('competitions with another’s name in theirs aren’t it', () => {
  const comp = (t, c) => F.compOf({ t, c });
  assert.strictEqual(comp('Live World Darts Championship'), 'Darts');
  assert.strictEqual(comp('Live: 2027 IIHF World Junior Championship'), 'IIHF World Junior Championship');
  assert.strictEqual(comp('Harbour vs Mill - CAF Champions League 2026/27 MD2'), 'CAF Champions League');
  assert.notStrictEqual(comp('BBL 26/27: HBH v MLS'), 'MLS');
  assert.strictEqual(comp('Live: EFL Championship'), 'Championship');
  assert.strictEqual(comp('Harbour v Mill', ['Sports', 'Championship']), 'Championship');
  assert.strictEqual(comp('Live: Premier League Soccer'), 'Premier League');
  const x = index({ 'Arena 1': [[1, 120, 'Harbour vs Mill - CAF Champions League 2026/27 MD2'], [3, 120, 'Ridge vs Dale - UEFA Champions League 2026/27']] });
  assert.deepStrictEqual(x.matching({ teams: [], comps: ['Champions League'] }, { now: NOW }).map(({ g }) => g.ks.length && g.t), ['Ridge vs Dale - UEFA Champions League 2026/27']);
});

test('one game on channels that begin it at other times is one, each with its own time', () => {
  const rn = { rn: 'x' }, ends = { c: ['Sports', 'Event'] };
  const x = index({ 'SPORT 31': [[2, 180, 'Harbour v Mill Premier League Matchweek 19', '', ends]], 'SPORT 32': [[2.8, 180, 'Harbour v Mill Premier League Matchweek 19', '', ends]], 'Arena 1': [[1, 240, 'Live: Premier League', 'Harbour v Mill (Kick-off 3.00pm). Coverage of the top-flight match.']] }, { its: { 'SPORT 31': rn, 'SPORT 32': rn } });
  assert.strictEqual(x.games.length, 1);
  const on = (k) => (F.SportsIndex.on(x.games[0], k)[0] - NOW) / H;
  assert.deepStrictEqual(['SPORT 31', 'SPORT 32', 'Arena 1'].map(on).map((h) => Math.round(h * 10) / 10), [2, 2.8, 1]);
  const y = index({ 'Arena 1': [[1, 240, 'Live: Premier League', 'Harbour v Mill (Kick-off 3.00pm). Coverage of the top-flight match.']], 'Plaza 2': [[3, 120, 'Live: Harbour v Mill']] });
  assert.deepStrictEqual([y.games.length, ...y.chans.map((c) => y.repeat(c.ps[0], c.ps[0].s))], [1, false, false]);
});

/** lib/routes-p8.js with these channels and one profile: its routes, and the reminders it set. */
async function p8(chans, { its = {}, down = [], follow = {}, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd34chan-')) } = {}) {
  const now = Date.now(), routes = {}, rems = [], items = Object.keys(chans).map((n) => ({ k: n, t: 'live', n, g: 'Sports', epg: n, ...its[n] }));
  const progs = (n) => chans[n].map(([h, m, t, d]) => ({ s: now + h * H, e: now + h * H + m * MIN, t, ...(d ? { d } : {}) }));
  const lists = {}; for (const n of Object.keys(chans)) lists[n] = progs(n);
  const cat = { version: '1', items, get: (k) => items.find((x) => x.k === k), filterFor: () => ({ sig: '', test: () => true }) };
  const prof = { id: 'p' };
  const userdata = { remove() {}, of: () => ({ data: { favs: [], hidden: [], reminders: rems }, save() {} }), reminder: (pid, { add, remove }) => { if (remove) { const i = rems.findIndex((r) => r.k === remove.k && r.s === remove.s); if (i >= 0) rems.splice(i, 1); } if (add) rems.push({ k: add.k, s: add.s, t: add.t, a: 1 }); } };
  const mod = require('../lib/routes-p8')({ route: (m, p, f) => { routes[m + ' ' + p] = f; }, requireProfile: () => prof, requireAdmin() {}, readJSON: async (q) => q.body, HttpError: Error, D: dir, catalog: () => cat, epg: { range: (id, a, b) => lists[id].filter((x) => x.e > a && x.s < b), virtual: new Map(), setVirtual() {}, idx: {}, onChange() {} }, lists: { all: () => [] }, userdata, accounts: { profiles: [prof] }, hub: { toProfile() {}, toAll() {} }, overrides: { hasLocks: false }, chanShift: (it) => (it.sh || 0) * H, nowCache: new Map(), isDown: (k) => down.includes(k) });
  await routes['PUT /api/follow']({ body: follow });
  await mod.rebuildIndex(true);
  return { rems, now, mod, move: (to) => { for (const n of Object.keys(to)) lists[n] = to[n].map(([h, m, t, d]) => ({ s: now + h * H, e: now + h * H + m * MIN, t, ...(d ? { d } : {}) })); }, events: () => routes['GET /api/follow/events']({}, {}, {}, new URLSearchParams(''), {}).items, dir };
}

test('a followed team’s reminder: once, at the time it has on that channel, and not on a channel that’s down', async () => {
  const chans = { 'Arena 1': [[5, 240, 'Live: Premier League', 'Harbour City v Mill Town (Kick-off 8.15pm). Coverage of the match.'], [26, 120, 'Harbour City v Mill Town']], 'Arena 2 HD': [[5.5, 150, 'Live: Harbour City v Mill Town']], 'Plaza 3': [[12, 120, 'Harbour City v Mill Town'], [20, 30, 'Harbour City v Mill Town']] };
  const a = await p8(chans, { follow: { teams: ['Harbour City'] } });
  assert.deepStrictEqual(a.rems.map((r) => [r.k, (r.s - a.now) / H]), [['Arena 2 HD', 5.5]]);
  assert.deepStrictEqual(a.events().map((x) => [x.k, (x.s - a.now) / H]), [['Arena 2 HD', 5.5]]);
  const b = await p8(chans, { follow: { teams: ['Harbour City'] }, down: ['Arena 2 HD'] });
  assert.deepStrictEqual(b.rems.map((r) => [r.k, (r.s - b.now) / H]), [['Arena 1', 5]]);
  // Of the providers' numbered channels, this country's.
  const c = await p8({ 'STAN 31': [[5, 180, 'Harbour City vs Mill Town', 'x']], 'PEACOCK 34': [[5, 180, 'Harbour City vs Mill Town', 'x']] }, { its: { 'STAN 31': { rn: 'AU (STAN 31) | x' }, 'PEACOCK 34': { rn: 'US (PEACOCK 34) | x' } }, follow: { teams: ['Harbour City'] } });
  assert.deepStrictEqual(c.events().map((x) => x.k), ['PEACOCK 34']);
});

test('a game’s reminder that was taken away stays away when the guide moves the game', async () => {
  const chans = { 'Arena 1': [[5, 150, 'Live: Harbour City v Mill Town']] };
  const a = await p8(chans, { follow: { teams: ['Harbour City'] } });
  assert.strictEqual(a.rems.length, 1);
  a.rems.length = 0;
  chans['Arena 1'][0][0] = 6.5; a.move(chans);
  await a.mod.rebuildIndex(true);
  assert.deepStrictEqual([a.rems.length, a.events().map((x) => Math.round((x.s - a.now) / H * 10) / 10)], [0, [6.5]]);
});

test('a reminder goes along when its game is put on another of the provider’s numbered channels', async () => {
  const rn = { rn: 'x' }, its = { 'PPV 03': rn, 'PPV 05': rn };
  const a = await p8({ 'PPV 03': [[6, 180, 'Cove vs Dale', 'x']], 'PPV 05': [[6, 180, 'Harbour vs Mill', 'x']], 'Arena 1': [[9, 120, 'Ridge v Dale']] }, { its });
  const at = a.now + 6 * H;
  a.rems.push({ k: 'PPV 03', s: at, e: at + 3 * H, t: 'Harbour vs Mill' }, { k: 'PPV 03', s: at, e: at + 3 * H, t: 'Nobody vs None' });
  await a.mod.moveReminders();
  assert.deepStrictEqual(a.rems.map((r) => [r.k, r.t, r.s === at]), [['PPV 03', 'Nobody vs None', true], ['PPV 05', 'Harbour vs Mill', true]]);
});

test('what a game’s first showing was is kept over a restart; a channel some hours shifted is told of its old games too', async () => {
  const a = await p8({ 'Plaza 3': [[-3, 120, 'Harbour v Mill']] });
  assert.ok(a.mod.index.first.get('harbour~mill') > 0);
  const { JsonFile } = require('../lib/store');
  JsonFile.flushAll();
  const b = await p8({ 'Plaza 3': [[24, 120, 'Harbour v Mill'], [30, 120, 'Harbour v Dale']] }, { dir: a.dir, its: { 'Plaza 3': { sh: 1 } } });
  assert.deepStrictEqual(b.mod.index.games.map((g) => g.t), ['Harbour v Dale']);
});

test('a name left for months says “ended” in the catalogue after a restart too, and isn’t a game', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd34chan-')), now = Date.now(), name = 'RUGBY 6 : Harbour vs Mill 5:30 pm';
  fs.writeFileSync(path.join(dir, 'event-names.json'), JSON.stringify({ m: { [name]: { s: now - 9 * 24 * H, z: 'UTC', at: now - H } } }));
  const items = [name, 'RUGBY 7 : Harbour vs Dale 5:30 pm'].map((n, i) => ({ k: 'k' + i, t: 'live', n: 'RUGBY', rn: n, src: 'l' })), cat = { version: '1', items: [], get: () => null };
  const mod = require('../lib/routes-p8')({ route() {}, requireProfile() {}, requireAdmin() {}, readJSON() {}, HttpError: Error, D: dir, catalog: () => cat, epg: { range: () => [], virtual: new Map(), setVirtual() {}, onChange() {} }, lists: { all: () => [{ id: 'l', tz: 'UTC' }] }, userdata: null, accounts: { profiles: [] }, hub: {}, overrides: {}, chanShift: () => 0, nowCache: new Map() });
  for (const _ of cat.beforeLinks(items)); // eslint-disable-line no-unused-vars
  assert.deepStrictEqual(items.map((x) => x.evs), ['ended', undefined]);
  assert.deepStrictEqual([...mod.guide.map.keys()], ['ev:k1']);
});

// ---------------------------------------------------------------- channels that show one series all day
test('a “24/7” channel is linked to its series when the name says so beyond doubt, and has its poster', () => {
  const { link } = require('../lib/allday');
  const show = (n, y, vo, o) => ({ k: n + y, t: 'show', n, y, vo, poster: n + y + '.jpg', ...o }), film = (n, vo) => ({ k: 'f' + n, t: 'movie', n, vo }), ch = (n, g = '24/7 Comedy', o) => ({ k: 'c' + n, t: 'live', n, g, sc: ['g:247'], ...o });
  const items = [show('The Harbour’s End', 1999, 900), show('Two Brothers', 2001, 50), show('Two Brothers', 2015, 60), show('Mill & Son', 1990, 2000), show('Mill and Son', 2020, 30), show('Ridge', 2010, 3), show('Lake House', 2005, 100), film('Lake House', 900), show('Cove Patrol', 2012, 40, { adult: true }), show('Apollo 13', 1995, 80),
    ch('24/7 THE HARBOURS END'), ch('24/7 THE HARBOURS END 2'), ch('24/7 TWO BROTHERS'), ch('MILL & SON 24/7', '24/7'), ch('24/7 RIDGE'), ch('24/7 LAKE HOUSE', '24/7 Movies & Series'), ch('24/7 LAKE HOUSE HD', '24/7 Drama'), ch('24/7 COVE PATROL'), ch('24/7 MILL MOVIES'), ch('24/7 KIDS 5'), ch('24/7 MILL AND SON', '24/7 Movies/Actors'), ch('24/7 APOLLO 13'), ch('MILL AND SON', 'News', { sc: ['g:news'] }), ch('24/7 THE HARBOURS END 3', '24/7 Shows', { logo: 'own.png' })];
  for (const _ of link(items)); // eslint-disable-line no-unused-vars
  const got = {}; for (const x of items) if (x.t === 'live') got[x.n + (x.g === '24/7 Comedy' ? '' : ' | ' + x.g)] = x.sr || '';
  assert.deepStrictEqual(got, {
    '24/7 THE HARBOURS END': 'The Harbour’s End1999', '24/7 THE HARBOURS END 2': 'The Harbour’s End1999', '24/7 TWO BROTHERS': '', 'MILL & SON 24/7 | 24/7': 'Mill & Son1990', '24/7 RIDGE': '',
    '24/7 LAKE HOUSE | 24/7 Movies & Series': '', '24/7 LAKE HOUSE HD | 24/7 Drama': 'Lake House2005', '24/7 COVE PATROL': '', '24/7 MILL MOVIES': '', '24/7 KIDS 5': '', '24/7 MILL AND SON | 24/7 Movies/Actors': '', '24/7 APOLLO 13': 'Apollo 131995', 'MILL AND SON | News': '', '24/7 THE HARBOURS END 3 | 24/7 Shows': 'The Harbour’s End1999',
  });
  const { Catalog } = require('../lib/catalog');
  const c = (n) => Catalog.compact(items.find((x) => x.n === n));
  assert.deepStrictEqual([c('24/7 THE HARBOURS END').i, c('24/7 THE HARBOURS END').sr, c('24/7 THE HARBOURS END 3').i], ['The Harbour’s End1999.jpg', 'The Harbour’s End1999', 'own.png']);
});

test('a profile with an age limit: not the “24/7” channel of a series that’s above it', () => {
  const { Catalog } = require('../lib/catalog');
  const c = Object.create(Catalog.prototype), shows = [{ k: 's1', t: 'show', n: 'Grown', c: 'TV-MA' }, { k: 's2', t: 'show', n: 'Mild', c: 'TV-PG' }];
  Object.assign(c, { getSettings: () => ({}), byKey: new Map(shows.map((x) => [x.k, x])) });
  const sees = (maxCert, sr) => c.filterFor({ restrictions: { maxCert } }).test({ k: 'x', t: 'live', n: 'X', g: '24/7', sr });
  assert.deepStrictEqual([sees(2, 's1'), sees(2, 's2'), sees(2, undefined), sees(undefined, 's1')], [false, true, true, true]);
});

// ---------------------------------------------------------------- own channels (web/js/mychannels.js)
/** mychannels.js with a server that answers now(at), and what was played. */
function own({ now, pref = {}, touched = Date.now() }) {
  const played = [], asked = [], on = {}, S = { live: [] };
  const V = { adminTabs: {}, watch: { lastTouch: touched }, _playSeq: 1, entry: () => null, t: (s, o) => s.replace(/\{(\w+)\}/g, (m, k) => (o && k in o ? o[k] : m)), en: (s) => s, fail: (e) => { throw e; }, $: () => null, pref: (k) => pref[k], ls: { session: () => null }, on: (e, f) => { on[e] = f; }, askStillWatching: (f) => { asked.push(f); }, player: { osd() {}, host: {} },
    api: (u) => Promise.resolve(now(Number((/t=(\d+)/.exec(u) || [])[1]) || 0)), play: (it, o) => { V._playSeq++; V.watch.it = it; V.watch.mych = o.mych; V.player.own = o.mych; V.player._failedWith = null; played.push([it.n, o.startAt, !!o.mini]); } };
  new Function('V', 'S', 'setTimeout', read('web/js/mychannels.js'))(V, S, (f, ms) => { if (ms >= 5000) V.later = f; });
  return { V, S, played, asked, on };
}
const tick = () => new Promise((r) => setImmediate(r));

test('an own channel: the next title from its beginning, past one that doesn’t play, small if it was small; what was pressed since wins', async () => {
  const t0 = Date.now(), slot = (n) => ({ channel: { name: 'Ours' }, item: { k: n, n }, next: { n: 'x' } });
  const ch = { k: 'c', u: 'mych:1', n: 'Ours' };
  // What's on now is joined where it is; it runs ten minutes over its slot: the next one isn't joined ten minutes in.
  let over = 10 * MIN;
  const x = own({ now: (at) => (at ? { ...slot('after'), offset: 1, end: t0 + H } : { ...slot('now'), offset: 600, end: t0 - over }) });
  await x.V.mychPlay(ch); assert.deepStrictEqual(x.played.pop(), ['now', 600, false]);
  assert.strictEqual(x.V.watch.channel, ch);
  x.V.watch.mini = true;
  x.V.mychNext(); await tick(); await tick();
  assert.deepStrictEqual(x.played.pop(), ['after', 0, true]);
  // Hours later (a device asleep): what's on then.
  over = 3 * H; await x.V.mychPlay(ch); x.played.pop(); x.V.mychNext(); await tick(); await tick();
  assert.deepStrictEqual(x.played.pop().slice(0, 2), ['now', 600]);
  // One of its titles doesn't play: on with the next; not for ever.
  over = -H; await x.V.mychPlay(ch); x.played.length = 0;
  for (let i = 0; i < 5; i++) { x.V.later = null; x.V.player._failedWith = new Error('404'); x.on['play-failed'](x.V.player); if (x.V.later) x.V.later(); await tick(); await tick(); }
  assert.strictEqual(x.played.length, 2);
  // Another channel was chosen while the answer was on its way.
  x.played.length = 0; const p = x.V.mychPlay(ch); x.V._playSeq++; await p;
  assert.deepStrictEqual(x.played, []);
  // Nobody near it for hours: it asks first.
  const y = own({ touched: Date.now() - 5 * H, now: () => ({ ...slot('now'), offset: 0, end: Date.now() + H }) });
  await y.V.mychPlay(ch); y.V.mychNext(); await tick();
  assert.deepStrictEqual([y.asked.length, y.played.length], [1, 1]);
});

test('what’s seen on an own channel isn’t put in Continue watching: it’s the channel that was watched', () => {
  const src = read('web/js/player.js');
  const fn = (name) => { const i = src.indexOf(`PP.${name} = function`), j = src.indexOf('\n};', i); return src.slice(i, j + 3); };
  const saved = [], played = [], PP = {}, V = { saveProgress: (it) => saved.push(it.n), played: (it) => played.push(it.n) };
  new Function('PP', 'V', fn('_saveProgress') + fn('_accountWatched'))(PP, V);
  const at = (o) => ({ it: { t: 'movie', n: 'Film' }, vod: true, started: true, position: 300, duration: 6000, _watchStart: 1, _watched: 60, _heard() {}, video: {}, ...o });
  PP._saveProgress.call(at({})); PP._accountWatched.call(at({}));
  PP._saveProgress.call(at({ own: { ch: { n: 'Ours' } } })); PP._accountWatched.call(at({ own: { ch: { n: 'Ours' } } }));
  assert.deepStrictEqual([saved, played], [['Film'], ['Film', 'Ours']]);
});

// ---------------------------------------------------------------- Live TV's pages
test('a channel whose programme has three minutes to go shows what comes next', () => {
  const V = { on: () => () => {}, route() {} };
  new Function('V', 'S', 'document', 'window', read('web/js/livehome.js'))(V, { data: {}, live: [] }, {}, {});
  const t = Date.now(), p = (a, b, o) => ({ s: t + a * MIN, e: t + b * MIN, t: 'x', ...o });
  const next = p(2, 60);
  assert.strictEqual(V.soonOn({ now: p(-50, 2), next }), next);
  assert.strictEqual(V.soonOn({ now: p(-50, 10), next: p(10, 60) }), null);
  assert.strictEqual(V.soonOn({ now: p(-50, 2), next: p(30, 60) }), null);
  assert.strictEqual(V.soonOn({ now: null, next }), null);
});

test('the guide’s programmes are asked for again when channels get a guide after the page has loaded', async () => {
  const on = {}, timers = [], S = { profile: { id: 'p' }, live: Array.from({ length: 40 }, (_, i) => ({ k: 'c' + i, t: 'live', n: 'C' + i })) };
  let asked = 0;
  const V = { on: (e, f) => { on[e] = f; }, emit() {}, entry: (k) => S.live.find((c) => c.k === k), api: () => { asked++; return Promise.resolve({ p: { c0: [{ s: 1, e: 2, t: 'x' }] }, same: {} }); } };
  new Function('V', 'S', 'window', 'document', 'setInterval', 'setTimeout', 'clearTimeout', read('web/js/epg.js'))(V, S, {}, { addEventListener() {} }, () => {}, (f) => timers.push(f), () => {});
  const turn = async () => { on.catalog(); timers.pop()(); await tick(); await tick(); };
  await V.epg.load(); assert.strictEqual(asked, 1);
  await turn(); assert.strictEqual(asked, 1, 'none has a guide');
  for (const c of S.live) { c.E = 1; c.evc = 1; }
  await turn(); assert.strictEqual(asked, 1, 'event channels, with something some other day');
  for (const c of S.live) delete c.evc;
  await turn(); assert.strictEqual(asked, 2);
  await turn(); assert.strictEqual(asked, 2, 'not again and again');
});

test('a channel on the lock screen: what’s on and where, and next and previous change channel', () => {
  const src = read('web/js/watch.js'), i = src.indexOf('V.channelSession = function'), code = src.slice(i, src.indexOf('\n};', i) + 3);
  const did = [], h = {}, ms = { setActionHandler: (a, f) => { h[a] = f; } }, V = { zap: (d) => did.push(d), epg: { nowNext: () => ({ now: { t: 'The Harbour Hour' } }) } };
  new Function('V', 'S', 'navigator', 'MediaMetadata', code)(V, { settings: {} }, { mediaSession: ms }, function (o) { Object.assign(this, o); });
  const p = { it: { k: 'c', t: 'radio', n: 'Mill FM', i: 'm.png' } };
  V.channelSession(p);
  assert.deepStrictEqual([ms.metadata.title, ms.metadata.artist, ms.metadata.artwork[0].src], ['The Harbour Hour', 'Mill FM', 'm.png']);
  h.nexttrack(); h.previoustrack();
  assert.deepStrictEqual([did, h.seekforward], [[1, -1], null]);
});

test('an own channel has no stream to record or to put beside others: neither is offered, and the server doesn’t begin it', () => {
  const own = { k: 'o', t: 'live', n: 'Our own', u: 'mych:1' }, chan = { k: 'c', t: 'live', n: 'Mill 1', u: 'http://x/1.ts' };
  const D = { state: { can: true, ffmpeg: true } };
  new Function('D', read('web/js/dvr.js').match(/^ {2}D\.can = .*$/m)[0])(D);
  assert.deepStrictEqual([D.can(), D.can(chan), D.can(own)], [true, true, false]);
  const isChannel = new Function(read('lib/routes-p12.js').match(/^ {2}const isChannel = .*$/m)[0] + ' return isChannel;')();
  assert.deepStrictEqual([isChannel(chan), isChannel(own), isChannel(null)], [true, false, false]);
  for (const f of ['ui', 'multiview']) assert.match(read('web/js/' + f + '.js'), /\^mych:/);
});

test('a series that a “24/7” channel has on says so on its own page: your favourite of several, not a locked one', () => {
  const src = read('web/js/browse.js'), i = src.indexOf('V.allDayOn = '), code = src.slice(i, src.indexOf('\n})();', i) + 6);
  const favs = ['c3'], S = { down: {}, live: [{ k: 'c0', t: 'live', fm: 9 }, { k: 'c1', t: 'live', sr: 's', fm: 5 }, { k: 'c2', t: 'live', sr: 's', fm: 7, lk: 1 }, { k: 'c3', t: 'live', sr: 's', fm: 1 }] };
  const V = { inList: (l, k) => favs.includes(k), chanRank: (c) => c.fm, parental: { open: () => false } };
  new Function('V', 'S', i < 0 ? '' : code)(V, S);
  const on = (k, t = 'show') => (V.allDayOn({ k, t }) || {}).k;
  assert.deepStrictEqual([on('s'), on('x'), on('s', 'movie')], ['c3', undefined, undefined]);
  favs.length = 0;
  assert.strictEqual(on('s'), 'c1');
  S.down.c1 = 1;
  assert.strictEqual(on('s'), 'c3');
  S.live = S.live.slice(0, 1); // (another catalogue)
  assert.strictEqual(on('s'), undefined);
  assert.match(read('web/js/title.js'), /pill\('allday'/);
});

test('a number typed on Live TV or the guide puts that channel on, with its name while it’s typed; on an own channel too', () => {
  const src = read('web/js/watch.js'), a = src.indexOf("  var numBuf = ''"), b = src.indexOf("    } else if (inMenu && (k === 'Enter'"), c0 = src.indexOf('V.chanNo = '), code = src.slice(c0, src.indexOf('\n};', c0) + 3);
  const S = { live: [{ k: 'a', t: 'live', no: 12, n: 'Mill & Sons' }, { k: 'b', t: 'live', no: 1, n: 'Harbour 1' }], radio: [{ k: 'r', t: 'radio', no: 12, n: 'Mill FM' }] };
  const box = { hidden: true, contains: () => false, classList: { contains: () => false }, setAttribute() {} }, layer = { hidden: true, contains: () => false }, keys = [], put = [];
  let due = null;
  const V = { watch: { it: null }, esc: (x) => x.replace('&', '&amp;'), zapTo: (n) => put.push((V.chanNo(n) || {}).n || n), $: (q) => (q === '#player-layer' ? layer : /^dialog|^\.pop/.test(q) ? null : box) };
  const document = { body: { dataset: { page: 'live' }, appendChild() {} }, createElement: () => box, addEventListener: (t, f) => keys.push(f) };
  new Function('V', 'S', 'p', 'document', 'setTimeout', 'clearTimeout', (c0 < 0 ? '' : code) + src.slice(a, b) + '\n} });')(V, S, { host: {}, el: box }, document, (f) => { due = f; return 1; }, () => { due = null; });
  const press = (...l) => l.forEach((k) => { let gone = false; for (const f of keys) if (!gone) f({ key: k, target: { closest: () => null }, preventDefault() {}, stopPropagation() { gone = true; } }); });
  press('1', '2');
  assert.strictEqual(box.innerHTML, '12<small>Mill &amp; Sons</small>');
  due();
  press('1', 'Enter');
  assert.deepStrictEqual(put, ['Mill & Sons', 'Harbour 1']);
  press('1', 'Backspace'); // (not that one after all)
  assert.deepStrictEqual([box.hidden, due], [true, null]);
  document.body.dataset.page = 'radio'; press('1', '2', 'Enter');
  document.body.dataset.page = 'home'; press('1', '2', 'Enter'); // (nothing there)
  Object.assign(V.watch, { it: { t: 'movie' }, mych: {} }); layer.hidden = false; press('1', 'Enter');
  assert.deepStrictEqual(put.slice(2), ['Mill FM', 'Harbour 1']);
});
