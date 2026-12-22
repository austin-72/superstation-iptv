'use strict';
// 3.0.10: what touches other apps and services: the Xtream login and the tuner, integrations, notifications.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { Catalog } = require('../lib/catalog');
const { Outputs, fnv31 } = require('../lib/outputs');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'n310o-'));
const until = async (fn, ms = 4000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await wait(15); } };
const listen = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${srv.address().port}`)));

// ---------------------------------------------------------------- other apps
/** The outputs over a small catalogue. o: { items, account, dir, deps }. */
async function other(o = {}) {
  const ls = {
    items: o.items || [], account: o.account || { maxConnections: '2', formats: ['ts', 'm3u8'] },
    all: () => [{ id: 'L', name: 'L', enabled: true, type: 'xtream', account: ls.account }], parsed: new Map(), extras: [],
    xtSeries: async () => ({ info: {}, episodes: [{ id: 77, season: 1, episode: 1, title: 'Pilot', url: 'http://prov.example/series/u/p/77.mkv' }, { id: 78, season: 1, episode: 2, title: 'Two', url: 'http://prov.example/series/u/p/78.mkv' }] }),
  };
  const now = Date.now();
  const epg = { has: (id) => !!id, resolve: ({ tvgId }) => tvgId || null, range: (id, a, b) => [{ s: now - 50 * 3600e3, e: now - 49 * 3600e3, t: 'Two days ago' }, { s: now - 7200e3, e: now - 3600e3, t: 'Ear\u0008lier', d: 'x\u0000y' }, { s: now - 600e3, e: now + 600e3, t: 'Now', ep: 'S02E05', n: 1, c: ['Drama'] }].filter((x) => x.e > a && x.s < b) };
  const cat = new Catalog({ lists: ls, epg, getSettings: () => ({ tidyGroups: false, groupRules: [], hiddenGroups: [], hiddenKeys: [], defaultLangs: [] }) });
  const me = { ls, cat, dir: o.dir || tmp() };
  me.build = (items) => { ls.parsed = new Map([['L', { items, epgUrls: [] }]]); cat.build(); };
  me.build(ls.items);
  const profiles = [{ id: 'A', name: 'Dad', admin: true, restrictions: {} }, { id: 'K', name: 'Kid', restrictions: {} }];
  me.out = new Outputs({
    dir: me.dir, catalog: cat, lists: ls, accounts: { profiles, profile: (id) => profiles.find((p) => p.id === id) || null }, epg, settings: () => ({ epgDays: 2 }), media: { available: false }, clientIp: () => '192.168.1.5', ready: async () => {},
    hiddenFor: () => new Set(), inputOf: (it) => ({ input: it.u, headers: {} }), relayPath: (u) => '/c/signed?u=' + encodeURIComponent(u), videoViaProxy: () => false, connLimit: () => 2, usage: () => 0, serveLocal: () => {}, ...(o.deps || {}),
  });
  me.srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    try { if (!(await me.out.handle(req, res, decodeURIComponent(u.pathname), u.searchParams))) { res.writeHead(404); res.end('app'); } } catch (e) { if (!res.headersSent) res.writeHead(e.status || 500); res.end(e.message); }
  });
  me.base = await listen(me.srv);
  me.get = async (p, more = {}) => { const r = await fetch(me.base + p, { redirect: 'manual', ...more }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { status: r.status, h: r.headers, t, j }; };
  me.api = (act, more = '') => me.get(`/player_api.php?username=dad&password=secret1&action=${act}${more}`).then((r) => r.j);
  me.on = () => { me.out.update({ xtream: { enabled: true }, hdhr: { enabled: true } }); me.out.setLogin('A', 'secret1'); return me; };
  me.close = () => { me.srv.closeAllConnections(); me.srv.close(); };
  return me;
}
const chan = (n, id, more = {}) => ({ name: n, type: 'live', url: `http://prov.example/live/u/p/${id}.ts`, group: 'News', lang: 'en', chno: String(id), ...more });

test('Xtream login: an app that sends its name and password as a form is let in (and not locked out)', async () => {
  const f = (await other({ items: [chan('One', 1)] })).on();
  try {
    const ask = (b) => f.get('/player_api.php', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: b });
    for (let i = 0; i < 12; i++) assert.strictEqual((await ask('username=dad&password=secret1')).status, 200);
    assert.deepStrictEqual((await ask('username=dad&password=secret1&action=get_live_streams')).j.map((x) => x.name), ['One']);
    assert.strictEqual((await ask('username=dad&password=no')).status, 401);
    // One left with an old password isn't let in, and doesn't lock the others at its address out.
    f.out.setLogin('K', 'secret2');
    for (let i = 0; i < 12; i++) await ask('username=kid&password=old-one');
    assert.strictEqual((await ask('username=kid&password=secret2')).status, 429);
    f.out.authCache.clear();
    assert.strictEqual((await ask('username=dad&password=secret1')).status, 200);
    for (let i = 0; i < 12; i++) await ask(`username=guess${i}&password=x`);
    assert.strictEqual((await ask('username=guess99&password=x')).status, 429, 'names that aren’t any count together');
    // (A profile that's gone doesn't keep the name.)
    f.out.removeLogin('K');
    f.out.cfg.logins.gone = { user: 'kid', salt: 'aa', hash: 'bb' };
    assert.strictEqual(f.out.setLogin('K').user, 'kid');
  } finally { f.close(); }
});

test('Xtream login: behind https, the addresses it gives out are https; pictures kept here have one other apps can open', async () => {
  const f = (await other({
    items: [chan('One', 1, { logo: '/api/channel-logo/00112233445566778899.png', tvgId: 'g' }), chan('Two', 2, { logo: 'http://pics.example/2.png' })],
    deps: { origin: () => 'https://tv.example', picture: (req, res, kind, name) => { res.writeHead(200); res.end(`${kind}:${name}`); } },
  })).on();
  try {
    const s = (await f.get('/player_api.php?username=dad&password=secret1')).j.server_info;
    assert.deepStrictEqual([s.url, s.port, s.https_port, s.server_protocol], ['tv.example', '443', '443', 'https']);
    const m3u = (await f.get('/get.php?username=dad&password=secret1&type=m3u_plus&output=ts')).t;
    assert.match(m3u, /^#EXTM3U url-tvg="https:\/\/tv\.example\/xmltv\.php/);
    assert.match(m3u, /\nhttps:\/\/tv\.example\/live\/dad\/secret1\/\d+\.ts\n/);
    const live = await f.api('get_live_streams');
    assert.strictEqual(live[1].stream_icon, 'http://pics.example/2.png');
    assert.match(live[0].stream_icon, /^https:\/\/tv\.example\/x-pic\//);
    assert.ok(!m3u.includes('"/api/') && m3u.includes(live[0].stream_icon));
    assert.ok((await f.get('/xmltv.php?username=dad&password=secret1')).t.includes(live[0].stream_icon));
    const p = live[0].stream_icon.slice('https://tv.example'.length);
    assert.strictEqual((await f.get(p)).t, 'channel-logo:00112233445566778899.png');
    assert.strictEqual((await f.get(p.replace('0011', '0012'))).status, 404, 'only the pictures given out');
  } finally { f.close(); }
});

test('Xtream login: a channel is sent in the format its address ends in, when the provider has it', async () => {
  const f = (await other({ items: [chan('One', 1), { name: 'Plain', type: 'live', url: 'http://cdn.example/x/index.m3u8', group: 'News', lang: 'en' }] })).on();
  try {
    const live = await f.api('get_live_streams');
    const to = async (i, ext) => (await f.get(`/live/dad/secret1/${live[i].stream_id}.${ext}`)).h.get('location');
    assert.strictEqual(await to(0, 'm3u8'), 'http://prov.example/live/u/p/1.m3u8');
    assert.strictEqual(await to(0, 'ts'), 'http://prov.example/live/u/p/1.ts');
    assert.strictEqual(await to(1, 'ts'), 'http://cdn.example/x/index.m3u8');
    // The playlist says what each one is.
    const ends = (t) => t.match(/\/(\d+\.\w+)$/gm).map((x) => x.split('.').pop());
    assert.deepStrictEqual(ends((await f.get('/get.php?username=dad&password=secret1&output=ts')).t), ['ts', 'm3u8']);
    assert.deepStrictEqual(ends((await f.get('/get.php?username=dad&password=secret1&output=m3u8')).t), ['m3u8', 'm3u8']);
    // (Numbered as here, in a category of its own too.)
    f.build([chan('One', 1), chan('Six', 6, { group: 'Sport' })]);
    const six = (await f.api('get_live_categories')).find((c) => c.category_name === 'Sport').category_id;
    assert.deepStrictEqual((await f.api('get_live_streams', '&category_id=' + six)).map((x) => x.num), [6]);
    assert.match((await f.get('/get.php?username=dad&password=secret1')).t, /tvg-name="Six" tvg-chno="6"/);
    f.build(f.ls.items);
    f.ls.account = { formats: ['ts'] };
    assert.strictEqual(await to(0, 'm3u8'), 'http://prov.example/live/u/p/1.ts', 'one that only has .ts');
    assert.deepStrictEqual(ends((await f.get('/get.php?username=dad&password=secret1&output=m3u8')).t), ['ts', 'm3u8']);
  } finally { f.close(); }
});

test('Xtream login: catch-up, in the provider’s own time', async () => {
  const f = (await other({ items: [chan('One', 1, { tvgId: 'g', catchup: { type: 'xc', days: 3, tz: 'America/New_York' } }), chan('Two', 2, { tvgId: 'g' })] })).on();
  try {
    const live = await f.api('get_live_streams');
    assert.deepStrictEqual(live.map((x) => [x.tv_archive, x.tv_archive_duration]), [[1, 3], [0, 0]]);
    const table = (await f.api('get_simple_data_table', '&stream_id=' + live[0].stream_id)).epg_listings;
    assert.deepStrictEqual(table.map((x) => x.has_archive), [1, 1, 0], 'as many days back as the provider keeps');
    const at = new Date(Math.floor((Date.now() - 7200e3) / 60e3) * 60e3), start = at.toISOString().slice(0, 16).replace('T', ':').replace(/:(\d\d)$/, '-$1');
    const there = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York', dateStyle: 'short', timeStyle: 'short' }).format(at).replace(' ', ':').replace(/:(\d\d)$/, '-$1');
    const want = `http://prov.example/timeshift/u/p/60/${there}/1.ts`;
    assert.strictEqual((await f.get(`/timeshift/dad/secret1/60/${start}/${live[0].stream_id}.ts`)).h.get('location'), want);
    assert.strictEqual((await f.get(`/streaming/timeshift.php?username=dad&password=secret1&stream=${live[0].stream_id}&start=${start}&duration=60`)).h.get('location'), want);
    assert.strictEqual((await f.get(`/timeshift/dad/secret1/60/${start}/${live[1].stream_id}.ts`)).status, 404, 'a channel without it');
    assert.strictEqual((await f.get(`/timeshift/dad/secret1/60/2001-01-01:10-00/${live[0].stream_id}.ts`)).status, 404, 'too long ago');
    const xml = (await f.get('/xmltv.php?username=dad&password=secret1')).t;
    assert.strictEqual(xml.split('Two days ago').length - 1, 1, 'the guide goes back that far for that channel, not the other');
    assert.ok(!(await f.get('/hdhr/epg.xml')).t.includes('Two days ago'), 'a tuner has no catch-up');
    assert.strictEqual((await f.get(`/timeshift/dad/nope/60/${start}/${live[0].stream_id}.ts`)).status, 401);
  } finally { f.close(); }
});

test('Xtream login: two categories never have one number; an episode plays after a restart without its series being opened', async () => {
  // Two names whose number was the same.
  const seen = new Map(); let two = null;
  for (let i = 0; !two; i++) { const g = `Group ${i}`, h = fnv31(`c|live|${g}`) % 900000; if (seen.has(h)) two = [seen.get(h), g]; seen.set(h, g); }
  const show = { name: 'A Show', type: 'show', url: '', group: 'Drama', lang: 'en', xt: { kind: 'series', id: 5 } };
  const items = [chan('One', 1, { group: two[0] }), chan('Two', 2, { group: two[1] }), show];
  const f = (await other({ items })).on();
  let g = null;
  try {
    const cats = await f.api('get_live_categories');
    assert.strictEqual(new Set(cats.map((c) => c.category_id)).size, 2);
    for (const c of cats) assert.strictEqual((await f.api('get_live_streams', '&category_id=' + c.category_id)).length, 1, c.category_name);
    const [s] = await f.api('get_series');
    const ep = (await f.api('get_series_info', '&series_id=' + s.series_id)).episodes[1][1];
    f.out.given.flush(true); f.out.store.flush(true);
    g = await other({ items, dir: f.dir });
    const r = await g.get(`/series/dad/secret1/${ep.id}.mkv`);
    assert.strictEqual(r.h.get('location'), 'http://prov.example/series/u/p/78.mkv');
    assert.strictEqual((await g.get('/series/dad/secret1/12345.mkv')).status, 404);
  } finally { f.close(); if (g) g.close(); }
});

test('Guides for other apps: none of the characters XML can’t have; episodes are numbered', async () => {
  const f = (await other({ items: [chan('One', 1, { tvgId: 'g' })] })).on();
  try {
    for (const p of ['/xmltv.php?username=dad&password=secret1', '/hdhr/epg.xml']) {
      const t = (await f.get(p)).t;
      assert.match(t, /<title>Earlier<\/title><desc>xy<\/desc>/);
      assert.ok(!/[\x00-\x08]/.test(t));
      // (What a recorder tells a series' episodes by.)
      assert.match(t, /<title>Now<\/title><category>Drama<\/category><episode-num system="xmltv_ns">1\.4\.<\/episode-num><episode-num system="onscreen">S02E05<\/episode-num><new\/><\/programme>/);
    }
    assert.strictEqual(require('../lib/xmltv').xmlEsc('a\u0008\u0000&\n'), 'a&amp;\n');
  } finally { f.close(); }
});

test('Tuner: channels keep their numbers when the provider puts one at the top, after a restart too', async () => {
  const f = (await other({ items: [chan('Ay', 1), chan('Bee', 2), chan('Sea', 3)] })).on();
  let g = null;
  const lu = async (x) => Object.fromEntries((await x.get('/lineup.json')).j.map((c) => [c.GuideName, c.GuideNumber]));
  try {
    assert.deepStrictEqual(await lu(f), { Ay: '1', Bee: '2', Sea: '3' });
    const later = [chan('New', 9, { chno: '1' }), chan('Ay', 1, { chno: '2' }), chan('Bee', 2, { chno: '3' }), chan('Sea', 3, { chno: '4' })];
    f.build(later);
    const now = await lu(f);
    assert.deepStrictEqual([now.Ay, now.Bee, now.Sea], ['1', '2', '3']);
    assert.ok(!['1', '2', '3'].includes(now.New));
    f.out.given.flush(true); f.out.store.flush(true);
    g = await other({ items: later, dir: f.dir });
    assert.deepStrictEqual(await lu(g), now);
    // One away for a day: nobody gets its number, and it's the same when it's back.
    g.build(later.filter((x) => x.name !== 'Bee').concat(chan('Dee', 7, { chno: '2' })));
    assert.notStrictEqual((await lu(g)).Dee, '2');
    g.build(later);
    assert.strictEqual((await lu(g)).Bee, '2');
  } finally { f.close(); if (g) g.close(); }
});

test('Tuner: HEAD opens nothing at the provider; a refusal is said; the profile’s bedtime counts only when it’s switched on', async () => {
  let asked = 0, no = false;
  const prov = http.createServer((req, res) => { asked++; if (no) { res.writeHead(403); return res.end(); } res.writeHead(200, { 'Content-Type': 'video/mp2t' }); res.write(Buffer.alloc(1880, 0x47)); });
  const pb = await listen(prov);
  let up = '';
  const f = (await other({ items: [chan('One', 1, { url: pb + '/live/u/p/1.ts' })], deps: { timeUp: (p) => (p.id === 'K' ? up : '') } })).on();
  try {
    f.out.update({ hdhr: { profile: 'K' } });
    assert.strictEqual((await f.get('/auto/v1', { method: 'HEAD' })).status, 200);
    assert.strictEqual(asked, 0);
    no = true;
    const r = await f.get('/auto/v1');
    assert.strictEqual(r.status, 503); assert.ok(r.h.get('x-hdhomerun-error'));
    assert.strictEqual([...f.out.active.values()].filter((a) => a.live).length, 0);
    no = false; up = 'It’s past bedtime.';
    const play = () => new Promise((ok) => { const rq = http.get(f.base + '/auto/v1', (rs) => { rs.on('error', () => {}); rs.resume(); ok({ status: rs.statusCode, over: new Promise((e) => rs.on('close', e)), end: () => rq.destroy() }); }); rq.on('error', () => {}); });
    const a = await play();
    assert.strictEqual(a.status, 200, 'as before: the tuner is the whole house’s');
    assert.deepStrictEqual(f.out.tunerWatching(), []);
    a.end();
    await until(() => ![...f.out.active.values()].some((x) => x.live));
    f.out.update({ hdhr: { limits: true } });
    assert.strictEqual((await play()).status, 403);
    up = '';
    const b = await play();
    assert.ok(await until(() => f.out.tunerWatching().includes('K')));
    f.out.stopTuner('K');
    await b.over;
    assert.ok(await until(() => !f.out.tunerWatching().length));
  } finally { f.close(); prov.closeAllConnections(); prov.close(); }
});

test('Tuner: a channel ffmpeg can’t open is refused, not "200" with nothing in it', async () => {
  const bin = path.join(tmp(), 'ffmpeg');
  fs.writeFileSync(bin, '#!/bin/sh\ncase "$*" in *good*) printf GGGG;; *) exit 1;; esac\n', { mode: 0o755 });
  const f = (await other({ items: [chan('Good', 1, { url: 'http://p.example/good.m3u8' }), chan('Bad', 2, { url: 'http://p.example/bad.m3u8' })], deps: { media: { available: true, ffmpegBin: bin } } })).on();
  try {
    const a = await f.get('/auto/v1'), b = await f.get('/auto/v2');
    assert.deepStrictEqual([a.status, a.h.get('content-type'), a.t], [200, 'video/mp2t', 'GGGG']);
    assert.strictEqual(b.status, 503); assert.ok(b.h.get('x-hdhomerun-error'));
  } finally { f.close(); }
});

test('Other apps: one that played something days ago isn’t still in use', async () => {
  const f = (await other({ items: [chan('One', 1)] })).on();
  try {
    const [c] = await f.api('get_live_streams');
    await f.get(`/live/dad/secret1/${c.stream_id}.ts`);
    assert.strictEqual(f.out.view('').active.length, 1);
    for (const a of f.out.active.values()) a.at -= 5 * 3600e3;
    assert.strictEqual(f.out.view('').active.length, 0);
    assert.strictEqual((await f.get('/player_api.php?username=dad&password=secret1')).j.user_info.active_cons, '0');
  } finally { f.close(); }
});

// ---------------------------------------------------------------- services
const res = (status, body, headers = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });

test('Jellyfin: refreshing the list doesn’t sign out what’s playing; a sign-in that ended is renewed', async () => {
  const { MediaServer } = require('../lib/mediaserver');
  // As Jellyfin does it: a new sign-in from the same device ends the one before.
  let tok = '', n = 0, dead = false;
  const srv = http.createServer((rq, rs) => {
    const json = (o) => { rs.writeHead(200, { 'Content-Type': 'application/json' }); rs.end(JSON.stringify(o)); };
    if (dead) { rs.writeHead(503); return rs.end(); }
    if (rq.url === '/Users/AuthenticateByName') { rq.resume(); tok = 'T' + ++n; return json({ AccessToken: tok, User: { Id: 'U1' } }); }
    if (rq.headers['x-emby-token'] !== tok) { rs.writeHead(401); return rs.end(); }
    if (rq.url === '/Users/U1') return json({ Id: 'U1' });
    if (/^\/Shows/.test(rq.url)) return json({ Items: [{ Id: 'e1', ParentIndexNumber: 1, IndexNumber: 1, LocationType: 'FileSystem' }, { Id: 'e2', ParentIndexNumber: 1, IndexNumber: 2, LocationType: 'Virtual' }] });
    return json({ Items: [{ Id: 'm1', Type: 'Movie', Name: 'Film' }], TotalRecordCount: 1 });
  });
  const base = await listen(srv);
  try {
    const m = new MediaServer(), l = { id: 'x', kind: 'jellyfin', server: base, username: 'tv', password: 'pw' };
    const a = await m.load(l, null);
    const b = await m.load(l, a);
    assert.strictEqual(b.token, a.token, 'the address of the film being played still holds');
    tok = 'ended';
    const c = await m.load(l, b);
    assert.strictEqual(c.token, 'T2');
    assert.strictEqual((await m.load({ ...l, password: 'other' }, c)).token, 'T3', 'another account: its own sign-in');
    assert.ok(!JSON.stringify(c).includes('"pw"'));
    tok = c.token;
    // (And as the server does it: the sign-in kept with the list's copy.)
    const { Lists } = require('../lib/lists');
    const ls = new Lists({ dir: tmp(), media: {}, getSettings: () => ({ userAgent: 't', epgDays: 2 }) });
    const v = await ls.add({ type: 'mediaserver', kind: 'jellyfin', server: base, username: 'tv', password: 'pw' });
    const was = n, addr = ls.parsed.get(v.id).items[0].url;
    await ls.refresh(v.id);
    assert.deepStrictEqual([n, ls.parsed.get(v.id).items[0].url], [was, addr]);
    c.token = tok;
    assert.deepStrictEqual((await m.episodes(l, c, 's')).episodes.map((e) => e.episode), [1], 'not the ones it only knows of');
  } finally { srv.closeAllConnections(); srv.close(); }
});

test('MDBList: a few seconds’ wait isn’t the day’s limit; a new key starts afresh', async () => {
  const { MdbList } = require('../lib/mdblist');
  let next = [], key = 'one', asked = 0;
  const m = new MdbList({ dataDir: tmp(), getKey: () => key, fetch: async () => { asked++; return next.shift() || res(200, { ratings: [{ source: 'imdb', value: 7.5 }] }); } });
  next = [res(429, {}, { 'Retry-After': '1' })];
  await assert.rejects(m.media('movie', 1), /in a few minutes/);
  assert.ok(m.data.pause - Date.now() < 2000, 'waits as long as it was asked to');
  await assert.rejects(m.media('movie', 1), /in a few minutes/);
  assert.strictEqual(asked, 1, 'and asks nothing meanwhile');
  m.data.pause = Date.now() - 1;
  assert.strictEqual((await m.media('movie', 1)).ratings[0].value, 7.5);
  next = [res(429, {})];
  await assert.rejects(m.media('movie', 2), /tomorrow/);
  await assert.rejects(m.media('movie', 2), /tomorrow/);
  assert.strictEqual(asked, 3);
  key = 'two';
  assert.strictEqual((await m.media('movie', 2)).ratings[0].value, 7.5);
  next = [res(200, '<html>')];
  await assert.rejects(m.media('movie', 3), /MDBList/);
});

test('OpenSubtitles: a sign-in that ended is renewed; busy isn’t used up; a refused password isn’t sent again and again', async () => {
  const { Subtitles } = require('../lib/subtitles');
  const conf = { opensubtitles: { apiKey: 'k', username: 'me', password: 'pw' }, sources: { gestdown: false } };
  let logins = 0, tok = '', okPw = true, answer = null, asked = 0;
  const fetch = async (u, o = {}) => {
    if (/\/login$/.test(u)) { logins++; if (!okPw) return res(401, {}); tok = 'T' + logins; return res(200, { token: tok }); }
    if (/\/download$/.test(u)) {
      asked++;
      if (answer) return answer();
      const a = o.headers.Authorization;
      if (a && a !== `Bearer ${tok}`) return res(401, {});
      return res(200, { link: 'http://dl.example/x', remaining: 3 });
    }
    return res(200, '1\n00:00:01,000 --> 00:00:02,000\nHello\n');
  };
  const s = new Subtitles({ dataDir: tmp(), getConf: () => conf, fetch, osBase: 'http://os.example' });
  await s.get('os:1');
  tok = 'signed out elsewhere';
  await s.get('os:2');
  assert.strictEqual(logins, 2);
  answer = () => res(429, {}, { 'Retry-After': '1' });
  await assert.rejects(s.get('os:3'), /busy/);
  assert.strictEqual(s.quota.remaining, 3, 'nothing used up');
  answer = () => res(406, { reset_time_utc: new Date(Date.now() + 3600e3).toISOString() });
  await assert.rejects(s.get('os:3'), /used up/);
  assert.strictEqual(s.quota.remaining, 0);
  s.os.quota.resetAt = new Date(Date.now() - 1000).toISOString();
  assert.strictEqual(s.quota, null, 'a new day');
  answer = null; okPw = false; s.clear(); logins = 0;
  await s.get('os:4'); await s.get('os:5');
  assert.strictEqual(logins, 1, 'the downloads the key alone allows go on');
  // A source that stopped working is known, for Admin → Integrations, until it works again.
  let ok = false;
  const s2 = new Subtitles({ dataDir: tmp(), getConf: () => conf, fetch: async () => (ok ? res(200, { data: [] }) : res(401, {})), osBase: 'http://os.example' });
  await assert.rejects(s2.search({ tmdb: '1', langs: ['en'] }));
  assert.match(s2.trouble.opensubtitles.error, /turned down the API key/);
  ok = true; await s2.search({ tmdb: '2', langs: ['en'] });
  assert.deepStrictEqual(s2.trouble, {});
  okPw = true; s.clear();
  await s.get('os:6');
  assert.strictEqual(logins, 2, 'tried again once it was changed');
});

test('Webhooks: a list that fails is told once, over restarts too; Retry-After is kept to; Discord gets words', async () => {
  const { Webhooks } = require('../lib/webhooks');
  const dir = tmp(), got = [];
  let first = true;
  const fetch = async (u, o) => { got.push({ u, at: Date.now(), body: JSON.parse(o.body) }); if (first && /slow/.test(u)) { first = false; return res(429, '', { 'Retry-After': '1' }); } return res(200, ''); };
  const h = new Webhooks(dir, { fetch, retries: [10] });
  assert.strictEqual(h.toldAlready('fail:L', 1), false);
  assert.strictEqual(h.toldAlready('fail:L', 1), true);
  h.store.flush(true);
  const again = new Webhooks(dir, { fetch });
  assert.strictEqual(again.toldAlready('fail:L', 1), true, 'after a restart');
  again.toldAlready('fail:L', null);
  assert.strictEqual(again.toldAlready('fail:L', 1), false, 'once it had worked in between');
  h.save({ url: 'http://slow.example/x', events: ['playback.started'] });
  h.save({ url: 'https://discord.com/api/webhooks/1/abc', events: ['playback.started', 'account.expiring'] });
  h.emit('playback.started', { profile: 'Dad', device: 'TV', title: 'A Film', k: 'x' });
  assert.ok(await until(() => got.length >= 3, 3000));
  const slow = got.filter((x) => /slow/.test(x.u));
  assert.ok(slow[1].at - slow[0].at >= 950, 'not before the time asked for');
  assert.strictEqual(slow[0].body.data.title, 'A Film');
  assert.deepStrictEqual(got.find((x) => /discord/.test(x.u)).body, { content: 'Playback started: A Film — Dad (TV)' });
  got.length = 0;
  h.emit('account.expiring', { list: 'My list', id: 'L', days: -2 });
  await until(() => got.length);
  assert.strictEqual(got[0].body.content, 'A provider account runs out soon: My list (it has run out)');
  h.stop();
});

test('A Home row whose list is gone from the disk (a restored backup) is fetched again, not missing until tomorrow', async () => {
  const { HomeLists } = require('../lib/homelists');
  const dir = tmp();
  const make = () => new HomeLists({ dataDir: dir, catalog: () => ({ items: [], version: 1, get: () => null }), tmdb: null, mdblist: { enabled: () => true, listItems: async () => { asked++; return { name: 'L', entries: [{ t: 'movie', n: 'A', y: 2000, tmdb: '1' }] }; } } });
  let asked = 0;
  const a = make();
  await a.addRow('p', 'https://mdblist.com/lists/me/mine');
  a.store.flush(true);
  fs.rmSync(path.join(dir, 'cache'), { recursive: true });
  const b = make();
  assert.strictEqual(b.entriesOf('mdblist:me/mine').length, 0);
  await b.refreshDue({ gap: 0 });
  assert.strictEqual(asked, 2);
  assert.strictEqual(b.entriesOf('mdblist:me/mine').length, 1);
  await b.refreshDue({ gap: 0 });
  assert.strictEqual(asked, 2);
});

// ---------------------------------------------------------------- files, and the whole server
test('A save is on the disk itself before it takes the old one’s place; a folder that can’t do that still saves', async () => {
  const { JsonFile } = require('../lib/store');
  const dir = tmp(), f = path.join(dir, 'a.json'), write = fs.promises.writeFile, rename = fs.promises.rename, did = [];
  const mine = (p) => String(p).startsWith(dir);
  let no = false;
  try {
    fs.promises.writeFile = async (p, d, o) => { if (mine(p)) { did.push(o && o.flush ? 'down' : 'written'); if (no && o && o.flush) throw Object.assign(new Error('no'), { code: 'EINVAL', syscall: 'fsync' }); } return write.call(fs.promises, p, d, o); };
    fs.promises.rename = async (a, b) => { if (b === f) did.push('in place'); return rename.call(fs.promises, a, b); };
    const j = new JsonFile(f, { a: 0 });
    j.data.a = 1; await j.written();
    assert.deepStrictEqual(did.splice(0), ['down', 'in place']);
    j.data.big = 'x'.repeat(200e3); await j.written();
    j.data.a = 2; await j.written();
    assert.deepStrictEqual(did.splice(0), ['written', 'in place', 'written', 'in place'], 'a big one that isn’t one of the few that matter');
    const s = new JsonFile(path.join(dir, 'b.json'), {}, { sure: true });
    s.data.big = 'x'.repeat(200e3); await s.written();
    assert.deepStrictEqual(did.splice(0), ['down']);
    no = true;
    s.data.a = 3; await s.written();
    assert.strictEqual(JSON.parse(fs.readFileSync(s.file, 'utf8')).a, 3);
    assert.ok(!s._fails);
    JsonFile.all.delete(j); JsonFile.all.delete(s);
  } finally { fs.promises.writeFile = write; fs.promises.rename = rename; }
});

const { spawn } = require('child_process');
const freePort = () => new Promise((ok) => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const n = s.address().port; s.close(() => ok(n)); }); });
async function server(dataDir, env = {}) {
  const port = await freePort();
  const app = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir, NO_RESPAWN: '1', SITE_PASSWORD: 'pw-test', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const me = { base: `http://127.0.0.1:${port}`, out: '', cookie: '' };
  app.stdout.on('data', (d) => { me.out += d; }); app.stderr.on('data', (d) => { me.out += d; });
  me.stop = () => new Promise((ok) => { app.once('exit', ok); app.kill('SIGKILL'); });
  me.req = async (method, p, body) => {
    const r = await fetch(me.base + p, { method, headers: { 'X-App': '1', ...(me.cookie ? { Cookie: me.cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    const sc = r.headers.get('set-cookie'); if (sc) me.cookie = sc.split(';')[0];
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
    return { status: r.status, j, t, h: r.headers };
  };
  if (!(await until(() => /Ready/.test(me.out) && fetch(me.base + '/icon.svg').then((r) => r.ok, () => false), 30000))) { await me.stop(); throw new Error(me.out.slice(-600)); }
  assert.strictEqual((await me.req('POST', '/api/login', { password: 'pw-test' })).status, 200);
  const make = async (name, more = {}) => { const r = await me.req('POST', '/api/profiles', { name, ...more }); assert.strictEqual(r.status, 200, r.t); return r.j; };
  me.admin = await make('Dad', { pin: '4821' });
  assert.strictEqual((await me.req('POST', `/api/profiles/${me.admin.id}/select`, { pin: '4821' })).status, 200);
  me.make = make;
  return me;
}

test('The server: a person’s own backups are never deleted; the tuner stops at its profile’s bedtime when that’s on', { timeout: 60000 }, async () => {
  const dir = tmp(), bk = path.join(dir, 'backups');
  fs.mkdirSync(bk, { recursive: true });
  const own = ['backup-before-the-move.json.gz', 'backup-2020-old.json.gz', 'backup-2020-01-01-manual-1200.json.gz'];
  const nights = Array.from({ length: 10 }, (_, i) => `backup-2021-01-${String(i + 10)}.json.gz`);
  for (const f of [...own, ...nights]) fs.writeFileSync(path.join(bk, f), 'x');
  const hooks = [];
  let refuse = false;
  const prov = http.createServer((req, res) => { if (req.url === '/hook') { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { hooks.push(JSON.parse(b).event); res.end(); }); return; } if (refuse) { res.writeHead(403); return res.end(); } if (req.url === '/list.m3u') return res.end(`#EXTM3U\n#EXTINF:-1 tvg-chno="5" catchup="append" catchup-days="3" catchup-source="?utc={utc}" group-title="News",Five\nhttp://${req.headers.host}/live/u/p/5.ts\n`); res.writeHead(200, { 'Content-Type': 'video/mp2t' }); const t = setInterval(() => res.write(Buffer.alloc(1880, 0x47)), 50); res.on('close', () => clearInterval(t)); });
  const pb = await listen(prov);
  let s = null;
  try {
    s = await server(dir, { SCREENTIME_TICK_MS: '100', TRUST_PROXY: '1', PRESENCE_BACK_MS: '400' });
    assert.strictEqual((await s.req('POST', '/api/admin/backups')).status, 200);
    let list = (await s.req('GET', '/api/admin/backups')).j;
    const names = () => list.list.map((x) => x.name);
    assert.deepStrictEqual(own.filter((f) => !names().includes(f)), [], 'kept');
    assert.deepStrictEqual(names().filter((f) => nights.includes(f)).sort(), nights.slice(-7), 'the nightly ones: the last seven');
    // Switched off: those there stay.
    await s.req('PUT', '/api/admin/settings', { backupDays: 0 });
    fs.writeFileSync(path.join(bk, nights[0]), 'x');
    await s.req('POST', '/api/admin/backups');
    list = (await s.req('GET', '/api/admin/backups')).j;
    assert.ok(names().includes(nights[0]));
    // One that can't be made is said.
    fs.renameSync(bk, bk + '-away'); fs.writeFileSync(bk, '');
    assert.ok((await s.req('POST', '/api/admin/backups')).status >= 400);
    assert.ok((await s.req('GET', '/api/admin/backups')).j.failed.error);
    assert.ok((await s.req('GET', '/api/admin')).j.status.backupFailed.error);
    fs.unlinkSync(bk); fs.renameSync(bk + '-away', bk);
    await s.req('POST', '/api/admin/backups');
    assert.strictEqual((await s.req('GET', '/api/admin/backups')).j.failed, null);

    const add = await s.req('POST', '/api/admin/lists', { type: 'url', name: 'TV', url: pb + '/list.m3u' });
    assert.strictEqual(add.status, 200, add.t);
    const kid = await s.make('Kid');
    await s.req('PUT', '/api/admin/outputs', { hdhr: { enabled: true, profile: kid.id, limits: true } });
    assert.strictEqual((await s.req('GET', '/api/admin/outputs')).j.hdhr.limits, true);
    const [c] = await until(async () => { const r = (await s.req('GET', '/lineup.json')).j; return r && r.length && r; }, 15000);
    // The exported playlist, behind two proxies: addresses that open, and the channel's catch-up as its list gave it.
    const at = (await s.req('GET', '/api/admin')).j.status.exportBase + '/playlist.m3u';
    const pl = await (await fetch(s.base + at, { headers: { 'X-Forwarded-Proto': 'https, http', 'X-Forwarded-Host': 'tv.lan, inside' } })).text();
    assert.match(pl, /^#EXTM3U url-tvg="https:\/\/tv\.lan\/k\//);
    assert.strictEqual((await fetch(s.base + at.replace('playlist.m3u', 'epg.xml'))).status, 200);
    assert.match(pl, /catchup="append" catchup-days="3" catchup-source="\?utc=\{utc\}"/);
    // An uploaded logo: other apps get an address they can open.
    const up = (await s.req('POST', '/api/admin/channels/logo', { data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' })).j;
    const five = (await s.req('GET', '/api/admin/channels?q=Five')).j.items[0];
    assert.strictEqual((await s.req('PUT', '/api/admin/channels/' + encodeURIComponent(five.k), { logo: up.logo })).status, 200);
    const logo = await until(async () => (/tvg-logo="([^"]+x-pic[^"]+)"/.exec((await s.req('GET', '/lineup.m3u')).t) || [])[1], 8000);
    const pic = await fetch(logo);
    assert.deepStrictEqual([pic.status, pic.headers.get('content-type')], [200, 'image/png']);
    const day = { limit: 0 };
    await s.req('PUT', `/api/admin/screentime/${kid.id}`, { rule: { on: true, mode: 'same', same: { limit: 100 } } });
    const over = new Promise((ok, no) => { const r = http.get(c.URL, (rs) => { rs.once('data', () => s.req('PUT', `/api/admin/screentime/${kid.id}`, { rule: { on: true, mode: 'same', same: day } })); rs.on('close', () => ok(rs.statusCode)); rs.on('error', () => {}); }); r.on('error', no); });
    assert.strictEqual(await Promise.race([over, wait(8000)]), 200, 'it played, and was stopped');
    assert.strictEqual((await fetch(c.URL)).status, 403);
    assert.ok((await s.req('GET', '/api/admin/screentime')).j.profiles[kid.id].state.used >= 1, 'counted');

    // A device whose connection drops and comes back hasn't stopped (nor started again).
    await s.req('POST', '/api/admin/webhooks', { url: pb + '/hook', events: ['playback.started', 'playback.stopped'] });
    const page = async (k) => {
      const ev = await new Promise((ok) => { http.get(`${s.base}/api/events?device=D1&name=TV`, { headers: { Cookie: s.cookie } }, ok); });
      ev.on('error', () => {});
      let sse = ''; ev.on('data', (d) => { sse += d; });
      await until(() => /"conn"/.test(sse));
      await s.req('POST', '/api/presence', { conn: JSON.parse(/data: (\{"conn".*\})/.exec(sse)[1]).conn, playing: { k, n: 'A Film', alt: -1 } });
      return ev;
    };
    (await page('film')).destroy(); await wait(100);
    const two = await page('film');
    await wait(600);
    assert.deepStrictEqual(hooks, ['playback.started']);
    two.destroy();
    assert.ok(await until(() => hooks.length === 2), 'and once it stays away, it has');
    assert.strictEqual(hooks[1], 'playback.stopped');

    // The API: a refresh that didn't work isn't "ok".
    const key = (await s.req('POST', '/api/admin/apikeys', { name: 'x', scope: 'admin' })).j.key;
    const again = async () => (await fetch(`${s.base}/api/v1/lists/${add.j.id}/refresh`, { method: 'POST', headers: { Authorization: 'Bearer ' + key } })).json();
    assert.deepStrictEqual(await again(), { ok: true, items: 1 });
    refuse = true;
    const no = await again();
    assert.ok(no.ok === false && no.error, JSON.stringify(no));
  } finally { if (s) await s.stop(); prov.closeAllConnections(); prov.close(); }
});

test('TV apps: switched on before its network is up, the saved address is looked for again until it answers', async () => {
  const vm = require('vm');
  for (const tv of ['tizen', 'webos']) {
    const el = () => ({ hidden: true, value: '', textContent: '', focus() {} });
    const els = { ask: el(), wait: el(), addr: el(), err: el(), go: el(), where: el() };
    let opened = '', answers = false, timers = [];
    const ctx = {
      document: { getElementById: (id) => els[id], addEventListener() {}, activeElement: null }, localStorage: { getItem: () => 'http://10.0.0.2:8080', setItem() {} }, location: { replace: (u) => { opened = u; } }, window: {}, Date,
      Image: function () { Object.defineProperty(this, 'src', { set: () => { setImmediate(() => (answers ? this.onload() : this.onerror())); } }); },
      setTimeout: (fn, ms) => { if (ms !== 8000) timers.push(fn); return 1; }, clearTimeout() {},
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'tv-apps', tv, 'app.js'), 'utf8'), ctx);
    const go = async () => { const t = timers; timers = []; t.forEach((f) => f()); await wait(10); };
    await go();
    assert.match(els.err.textContent, /Nothing answered/);
    await go(); await go();
    assert.strictEqual(opened, '');
    answers = true; await go();
    assert.strictEqual(opened, 'http://10.0.0.2:8080/');
    // Something else being typed: left alone.
    opened = ''; answers = false; timers = []; els.err.textContent = '';
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'tv-apps', tv, 'app.js'), 'utf8'), ctx);
    await go(); els.addr.value = '10.0.0.3'; answers = true; await go(); await go();
    assert.strictEqual(opened, '');
  }
});

test('Other apps: big answers are compressed for an app that takes that, the same text; HEAD makes none', async () => {
  const f = (await other({ items: Array.from({ length: 1500 }, (_, i) => chan('Channel ' + i, i + 1, { tvgId: 'g' })) })).on();
  const ask = (p, enc, method = 'GET') => new Promise((ok, no) => http.request(f.base + p, { method, headers: { 'Accept-Encoding': enc } }, (r) => { const b = []; r.on('data', (d) => b.push(d)); r.on('end', () => ok({ h: r.headers, b: Buffer.concat(b), status: r.statusCode })); }).on('error', no).end());
  try {
    for (const p of ['/player_api.php?action=get_live_streams&', '/get.php?', '/xmltv.php?']) {
      const u = p + 'username=dad&password=secret1';
      const a = await ask(u, 'identity'), z = await ask(u, 'gzip');
      assert.strictEqual(z.h['content-encoding'], 'gzip');
      assert.ok(z.b.length * 4 < a.b.length, `${p} ${z.b.length} of ${a.b.length}`);
      assert.strictEqual(require('zlib').gunzipSync(z.b).toString(), a.b.toString());
      const h = await ask(u, 'gzip', 'HEAD');
      assert.deepStrictEqual([h.status, h.b.length], [200, 0]);
    }
  } finally { f.close(); }
});

test('Xtream login: another copy of this app, given it as a provider, reads it all: channels, films, series, catch-up and guide', async () => {
  const { Lists } = require('../lib/lists');
  const { parseXMLTV } = require('../lib/xmltv');
  const items = [
    chan('One', 1, { tvgId: 'g', logo: 'http://pics.example/1.png', catchup: { type: 'xc', days: 3, tz: 'Europe/Paris' } }), chan('Radio', 2, { type: 'radio' }),
    { name: 'A Film (2020)', type: 'movie', url: 'http://prov.example/movie/u/p/10.mkv', group: 'Films', lang: 'en' }, { name: 'A Show', type: 'show', url: '', group: 'Drama', lang: 'en', xt: { kind: 'series', id: 5 } },
  ];
  const f = (await other({ items })).on();
  try {
    const l2 = new Lists({ dir: tmp(), media: {}, getSettings: () => ({ userAgent: 't', epgDays: 2 }) });
    const v = await l2.add({ type: 'xtream', name: 'Other', server: f.base, username: 'dad', password: 'secret1' });
    assert.strictEqual(v.status.ok, true, v.status.error);
    const got = l2.parsed.get(v.id).items;
    assert.deepStrictEqual(got.map((x) => [x.type, x.name, x.group]), [['live', 'One', 'News'], ['radio', 'Radio', 'News'], ['movie', 'A Film (2020)', 'Films'], ['show', 'A Show', 'Drama']]);
    assert.deepStrictEqual([got[0].catchup.type, got[0].catchup.days, got[0].catchup.tz], ['xc', 3, 'UTC']);
    const eps = await l2.xtSeries(v.id, got[3].xt.id);
    assert.deepStrictEqual(eps.episodes.map((e) => [e.season, e.episode]), [[1, 1], [1, 2]]);
    const to = async (u) => (await fetch(u, { redirect: 'manual' })).headers.get('location');
    assert.strictEqual(await to(got[0].url), 'http://prov.example/live/u/p/1.ts');
    assert.strictEqual(await to(got[2].url), 'http://prov.example/movie/u/p/10.mkv');
    assert.strictEqual(await to(eps.episodes[1].url), 'http://prov.example/series/u/p/78.mkv');
    const g = await parseXMLTV(require('stream').Readable.fromWeb((await fetch(`${f.base}/xmltv.php?username=dad&password=secret1`)).body), { from: 0, to: Date.now() + 86400e3 });
    const p = g.programmes[got[0].tvgId];
    assert.deepStrictEqual(p.map((x) => [x.t, x.ep || '', x.n || 0]), [['Two days ago', '', 0], ['Earlier', '', 0], ['Now', 'S02E05', 1]], 'back as far as its catch-up');
  } finally { f.close(); }
});
