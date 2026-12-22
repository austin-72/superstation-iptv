// 3.0.10: where the channels and films come from — playlists in odd shapes, Xtream panels and portals with odd answers,
// media folders, what a refresh that brings much less than before does, and what the admin is told.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http'), zlib = require('zlib');
const fs = require('fs'), os = require('os'), path = require('path');
const P = require('../lib/parse');
const { Lists } = require('../lib/lists');
const { Catalog } = require('../lib/catalog');
const { JsonFile } = require('../lib/store');

const made = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'n310s-')); made.push(d); return d; };
test.after(async () => { JsonFile.discardAll(); await JsonFile.settleAll(); for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });
const settings = () => ({ userAgent: 'test', tidyGroups: true, groupRules: [], hiddenGroups: [], hiddenKeys: [], epgDays: 2, defaultLangs: [] });
const newLists = (dir = tmp()) => Object.assign(new Lists({ dir, media: {}, getSettings: settings }), { partAgainMs: 20 });
const catalogOf = (L) => { const c = new Catalog({ lists: L, getSettings: settings }); c.build(); return c; };
async function serving(handler, fn) {
  const srv = http.createServer(handler);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try { return await fn(`http://127.0.0.1:${srv.address().port}`); } finally { srv.closeAllConnections(); srv.close(); }
}
const J = (res, x, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)); };
const INFO = (u = {}) => ({ user_info: { auth: 1, status: 'Active', exp_date: '1999999999', ...u }, server_info: { timezone: 'UTC' } });
/** A pretend Xtream panel: d[action] is the answer, or a function (res). '/get.php' too. */
const panel = (d, fn) => serving((req, res) => {
  const u = new URL(req.url, 'http://x'), a = u.pathname.endsWith('/player_api.php') ? u.searchParams.get('action') || '' : u.pathname;
  const x = d[a] === undefined && a === '' ? INFO() : d[a];
  if (typeof x === 'function') return x(res);
  if (x === undefined && a[0] === '/') { res.writeHead(404); return res.end(); }
  J(res, x === undefined ? [] : x);
}, async (base) => { const L = newLists(); return fn(L, () => L.add({ type: 'xtream', server: base, username: 'u', password: 'p', useGuide: false }), base); });
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));
const live = (n) => many(n, (i) => ({ stream_id: i, name: 'Channel ' + i, category_id: '1' }));
const count = (L, id) => { const n = { live: 0, movie: 0, show: 0 }; for (const i of L.parsed.get(id).items) n[i.type]++; return n; };

// ------------------------------------------------------------ playlists
test('one name cut in the middle of a letter doesn’t have the whole list read as Windows-1252', () => {
  const names = (b) => [...P.parse(P.decodeText(b), '').items.map((i) => i.name)];
  const line = (b) => Buffer.concat([Buffer.from('#EXTM3U\n#EXTINF:-1,Télé Québec\nhttp://h/1.ts\n#EXTINF:-1,Bad '), b, Buffer.from('\nhttp://h/2.ts\n#EXTINF:-1,Zoé\nhttp://h/3.ts\n')]);
  assert.deepStrictEqual(names(line(Buffer.from([0xe2, 0x82]))), ['Télé Québec', 'Bad', 'Zoé']); // (€ without its last byte)
  assert.deepStrictEqual(names(line(Buffer.from([0x63, 0x61, 0x66, 0xe9]))), ['Télé Québec', 'Bad café', 'Zoé']); // (one line in the old encoding)
  // As before: all of it in the old encoding, and all of it right.
  assert.strictEqual(P.decodeText(Buffer.from('Caf\xe9 d\xe9j\xe0 vu', 'latin1')), 'Café déjà vu');
  assert.strictEqual(P.decodeText(Buffer.from('\ufeffCafé 😀 €')), 'Café 😀 €');
});

test('a quote left open in a line’s tags doesn’t take the channel’s name with it', () => {
  const items = P.parse('#EXTM3U\n#EXTINF:-1 tvg-name="19" TV" group-title="A, B",Nineteen\nhttp://h/live/4711.ts\n#EXTINF:-1 tvg-logo="http://x/a,b.png group-title="G",Two, too\nhttp://h/live/2.ts\n#EXTINF:-1 group-title="A, B",Three, four\nhttp://h/3.ts\n', '').items;
  assert.deepStrictEqual([...items.map((i) => i.name)], ['Nineteen', 'Two, too', 'Three, four']);
  assert.strictEqual(items[2].group, 'A, B');
});

test('what came instead of a playlist is said in words that help', () => {
  let answer;
  return serving((q, r) => { r.writeHead(answer[1] || 200); r.end(answer[0]); }, async (base) => {
    const L = newLists();
    const say = async (body, code) => { answer = [body, code]; try { await L.add({ type: 'url', url: base + '/list.m3u' }); } catch (e) { return e.message; } return 'added'; };
    assert.match(await say('<!-- x --><html><body>Blocked</body></html>'), /returned a web page/);
    assert.match(await say('<head><title>Sign in</title></head>'), /returned a web page/);
    assert.match(await say(''), /sent nothing instead of a playlist/);
    assert.strictEqual(await say('Your subscription has expired. See http://pay.example/?user=bob'), 'This isn’t a playlist. The server answered: “Your subscription has expired. See (address)”');
    assert.strictEqual(await say('{"error":"Account expired"}'), 'This isn’t a playlist. The server answered: “Account expired”');
    assert.match(await say('x', 520), /HTTP 520 \(a problem on the provider’s side\)/);
    assert.match(await say('x', 404), /HTTP 404 \(there’s nothing at that address\)/);
    assert.match(await say('#EXTM3U\n'), /no playable entries/);
    const e = await L.add({ type: 'url', url: 'http://127.0.0.1:9/x.m3u' }).catch((x) => x.message);
    assert.match(e, /^Couldn’t download it: /);
    assert.deepStrictEqual(L.all(), []);
  });
});

test('a playlist is refreshed beside the server, and one that suddenly has less than half keeps its copy for a few hours', () => {
  let n = 300;
  const text = () => '#EXTM3U\n' + many(n, (i) => `#EXTINF:-1 group-title="G",Channel ${i}\nhttp://h/live/${i}.ts`).join('\n') + '\n';
  return serving((q, r) => r.end(q.url === '/gz' ? zlib.gzipSync(text()) : text()), async (base) => {
    const dir = tmp(), L = newLists(dir), here = [];
    const was = L._parseText; L._parseText = function (l, t) { here.push(t.length); return was.call(this, l, t); };
    const { id } = await L.add({ type: 'url', url: base + '/gz' });
    assert.deepStrictEqual([here.length, L.parsed.get(id).items.length, L.get(id).status.count], [0, 300, 300]);
    n = 100; await L.refresh(id);
    const st = L.get(id).status;
    assert.deepStrictEqual([L.parsed.get(id).items.length, st.ok, st.count], [300, false, 300]);
    assert.strictEqual(st.error, 'Only 100 of its 300 entries came: the saved copy is kept for a few hours.');
    // …also after a restart; and nothing is left lying about.
    const L2 = newLists(dir); L2.loadSaved(); assert.strictEqual(L2.parsed.get(id).items.length, 300);
    assert.deepStrictEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')), []);
    st.shortSince -= 7 * 3600e3; await L.refresh(id);
    assert.deepStrictEqual([L.parsed.get(id).items.length, st.ok, st.shortSince, st.fails], [100, true, undefined, undefined]);
    n = 60; await L.refresh(id); assert.strictEqual(L.parsed.get(id).items.length, 60, 'less, but more than half');
    // (Another address: another list, however small.)
    n = 5; L.update(id, { url: base + '/other' }); await L.running.get(id);
    assert.deepStrictEqual([L.parsed.get(id).items.length, st.ok], [5, true]);
  });
});

test('a playlist that comes back the same doesn’t have the catalogue built again', () => {
  let n = 200, more = '';
  return serving((q, r) => r.end('#EXTM3U\n' + many(n, (i) => `#EXTINF:-1 group-title="G",Channel ${i}\nhttp://h/live/${i}.ts`).join('\n') + more), async (base) => {
    const L = newLists(), did = [];
    Object.assign(L, { onChange: () => did.push('changed'), onSame: () => did.push('same'), itemOpts: () => new Catalog({ lists: L, getSettings: settings }).itemOpts() });
    const { id } = await L.add({ type: 'url', url: base + '/' });
    assert.deepStrictEqual([!L.parsed.get(id).items, L.parsed.get(id).count, L.get(id).status.count, !!L.packs.get(id)], [true, 200, 200, true]);
    L.taken.set(id, L.get(id).status.sum); // (the catalogue took it: Lists.packSteps)
    more = '\n# made at 12:00'; await L.refresh(id);
    n = 199; await L.refresh(id);
    assert.deepStrictEqual(did, ['changed', 'same', 'changed']);
    n = 5; await L.refresh(id); assert.match(L.get(id).status.error, /^Only 5 of its 199 entries came/);
  });
});

test('a big list from a slow server is waited for as long as it keeps coming', () => {
  const { download } = require('../lib/lists');
  return serving((q, r) => {
    let n = 0;
    r.write('#EXTM3U\n');
    const t = setInterval(() => { if (++n > 12) { clearInterval(t); r.end(); } else if (!/stops$/.test(q.url) || n < 4) r.write('x'.repeat(100)); }, 40);
  }, async (base) => {
    const t0 = Date.now(), b = await download(base + '/slow', { ua: 'x', timeout: 300 });
    assert.ok(b.length === 1208 && Date.now() - t0 > 400, 'it took longer than the timeout');
    await assert.rejects(download(base + '/stops', { ua: 'x', timeout: 150 }), /^Error: Couldn’t download it: timed out$/);
    // (The same through an outgoing proxy: Admin → Network.)
    require('../lib/net').setProxyResolver(() => base);
    try { await assert.rejects(download('http://p.example/stops', { ua: 'x', timeout: 150 }), /timed out$/); } finally { require('../lib/net').setProxyResolver(null); }
  });
});

// ------------------------------------------------------------ Xtream panels
test('Xtream: a null among the entries, numbers, lists and objects where text belongs, dates and years written out', () => panel({
  '': INFO({ exp_date: '2027-01-31 12:00:00' }),
  get_live_categories: [null, { category_id: 1, category_name: 'News' }],
  get_live_streams: [null, { stream_id: 1, name: 1917, category_id: '1', epg_channel_id: 55, stream_icon: {} }, { stream_id: null, name: 'No id' }],
  get_vod_streams: [{ stream_id: 10, name: 300, added: '2024-01-05 10:00:00', year: 'N/A', releaseDate: '02-03-2006', stream_icon: false, tmdb: 603 }],
  get_series_info: { info: { cast: ['Ann', 'Bob'], plot: { a: 1 } }, episodes: { 1: [null, { id: 7, episode_num: '1', title: 1917, info: { plot: [], releasedate: null, air_date: '2011-05-01' } }] } },
  get_series: [{ series_id: 20, name: 24, cover: [], plot: { a: 1 }, cast: ['Ann', 'Bob'], director: null, releaseDate: '02-03-2011', last_modified: '1700000000', backdrop_path: [null] }],
}, async (L, add) => {
  const v = await add();
  assert.strictEqual(v.status.ok, true);
  assert.strictEqual(new Date(v.account.expires).getFullYear(), 2027);
  const by = Object.fromEntries(L.parsed.get(v.id).items.map((i) => [i.type, i]));
  assert.strictEqual(L.parsed.get(v.id).items.length, 3);
  assert.deepStrictEqual([by.live.name, by.live.group, by.live.logo, by.live.tvgId], ['1917', 'News', '', '55']);
  assert.deepStrictEqual([by.movie.name, by.movie.year, new Date(by.movie.added).getFullYear(), by.movie.tmdb], ['300', 2006, 2024, '603']);
  assert.deepStrictEqual([by.show.name, by.show.year, by.show.logo, by.show.plot, by.show.cast, by.show.added, by.show.backdrop], ['24', 2011, '', '', 'Ann, Bob', 1700000000000, '']);
  const s = await L.xtSeries(v.id, 20);
  assert.deepStrictEqual([s.info.cast, s.info.plot, s.episodes.map((e) => [e.season, e.episode, e.title, e.plot, e.aired])], ['Ann, Bob', '', [[1, 1, '1917', '', '2011-05-01']]]);
  for (const it of catalogOf(L).items) for (const k of ['n', 'g', 'logo', 'plot', 'cast', 'dir', 'bd', 'tvgId']) assert.ok(it[k] === undefined || typeof it[k] === 'string', `${it.t}.${k}`);
}));

test('Xtream: an account that has run out or is banned is said to be, not "works, but has no channels"', async () => {
  const say = (u) => panel({ '': INFO(u) }, (L, add) => add().then(() => 'added', (e) => e.message));
  assert.strictEqual(await say({ status: 'Expired', exp_date: '1600000000' }), 'The provider says this account ran out on 2020-09-13.');
  assert.strictEqual(await say({ status: 'Banned' }), 'The provider says this account is “Banned”.');
  assert.match(await say({}), /^The account works, but/);
  await panel({ '': (r) => r.end('<!DOCTYPE html><html><head><title>Access denied</title></head>') }, (L, add) => assert.rejects(add(), /sent a web page instead of its lists: “Access denied”/));
  // A playlist link from a panel has an account too: asked when the link gives something that isn't a list.
  await panel({ '': INFO({ status: 'Expired', exp_date: '1600000000' }), '/get.php': (r) => r.end('') }, async (L, add, base) => {
    await assert.rejects(L.add({ type: 'url', url: base + '/get.php?username=u&password=p&type=m3u_plus' }), /ran out on 2020-09-13/);
  });
});

test('Xtream: an account refused once it has run out keeps its end date', () => {
  const d = { '': INFO({ exp_date: '1600000000' }), get_live_streams: live(3) };
  return panel(d, async (L, add) => {
    const { id } = await add(); assert.strictEqual(L.get(id).account.expires, 1600000000000);
    d[''] = { user_info: { auth: 0 } };
    const a = await L.accountStatus(id, 0);
    assert.deepStrictEqual([a.expires, a.status, a.error], [1600000000000, 'Active', 'The server rejected that username or password.']);
    await L.refresh(id); assert.strictEqual(L.get(id).status.error, 'The provider says this account ran out on 2020-09-13.');
    d[''] = INFO(); assert.deepStrictEqual([(await L.accountStatus(id, 0)).error, L.get(id).account.expires], [undefined, 1999999999000]);
  });
});

test('Xtream: a moment’s error on the API doesn’t replace the list by the M3U export', () => {
  const d = { get_live_streams: live(3), get_series: [{ series_id: 1, name: 'A Show' }], '/get.php': (r) => r.end('#EXTM3U\n#EXTINF:-1,Channel 1\nhttp://h/live/u/p/1.ts\n') };
  return panel(d, async (L, add) => {
    const { id } = await add(), st = L.get(id).status;
    d[''] = (r) => J(r, {}, 502); await L.refresh(id);
    assert.deepStrictEqual([st.format, st.ok, count(L, id).show], ['Xtream Codes', false, 1]);
    assert.match(st.error, /HTTP 502/);
    // (Gone for days: then the export is better than an old copy. And from the start, for a panel without the API.)
    st.at -= 72 * 3600e3; await L.refresh(id);
    assert.deepStrictEqual([st.format, st.ok], ['Xtream Codes (M3U)', true]);
    assert.strictEqual((await add()).status.format, 'Xtream Codes (M3U)');
  });
});

test('Xtream: a part refused while the others were asked for at the same time is asked for once more', () => {
  const asked = {}; let refuse = 1;
  const d = { get_live_streams: live(3), get_series: [{ series_id: 1, name: 'A Show' }] };
  for (const k of ['get_vod_streams', 'get_vod_categories']) d[k] = (r) => { asked[k] = (asked[k] || 0) + 1; if (asked[k] <= refuse) return k === 'get_vod_streams' ? J(r, {}, 429) : r.end('<html>Too many requests</html>'); J(r, k === 'get_vod_streams' ? [{ stream_id: 1, name: 'Film', category_id: 7 }] : [{ category_id: 7, category_name: 'Films' }]); };
  return panel(d, async (L, add) => {
    const { id, status } = await add();
    assert.deepStrictEqual([status.ok, count(L, id), asked], [true, { live: 3, movie: 1, show: 1 }, { get_vod_streams: 2, get_vod_categories: 2 }]);
    assert.strictEqual(L.parsed.get(id).items.find((i) => i.type === 'movie').group, 'Films');
    refuse = 99; await L.refresh(id);
    assert.deepStrictEqual([L.get(id).status.ok, asked.get_vod_streams], [false, 4], 'once more, not on and on');
  });
});

test('Xtream: a panel without films is fine; one whose series don’t come just now can be added, and they’re asked for again, less often as time goes by', () => {
  const d = { get_live_streams: live(3), get_series: (r) => J(r, {}, 500), get_vod_streams: (r) => J(r, {}, 404) };
  return panel(d, async (L, add) => {
    const v = await add(), st = L.get(v.id).status;
    assert.deepStrictEqual([st.ok, st.count, st.problems.length], [false, 3, 1]);
    assert.match(st.error, /^The series didn’t load .*asked for again later\.$/);
    const due = (min) => L.listsDue(st.triedAt + min * 60e3).length;
    assert.deepStrictEqual([due(29), due(31)], [0, 1]);
    st.fails = 13; assert.deepStrictEqual([due(119), due(121)], [0, 1]);
    d.get_series = [{ series_id: 1, name: 'A Show' }]; await L.refresh(v.id); await L.refresh(v.id);
    assert.deepStrictEqual([st.ok, st.fails, st.problems, count(L, v.id).show], [true, undefined, undefined, 1]);
    // (With every part refused there's nothing to add.)
    for (const k of ['get_live_streams', 'get_vod_streams', 'get_series']) d[k] = (r) => r.end('<html>Too many requests</html>');
    await assert.rejects(add(), /didn’t send the live channels/);
  });
});

test('Xtream: a part that comes back with less than half keeps its copy for a few hours; another provider’s account is not measured by it', () => {
  const d = { get_live_streams: live(200), get_vod_streams: many(100, (i) => ({ stream_id: i, name: 'Film ' + i })) };
  return panel(d, async (L, add, base) => {
    const { id } = await add(), st = L.get(id).status;
    d.get_live_streams = live(60); await L.refresh(id);
    assert.deepStrictEqual([count(L, id), st.ok, st.error], [{ live: 200, movie: 100, show: 0 }, false, 'Only 60 of the 200 live channels came: the saved copy of them is kept for a few hours.']);
    st.emptySince[1] -= 7 * 3600e3; await L.refresh(id);
    assert.deepStrictEqual([count(L, id).live, st.ok, st.emptySince], [60, true, undefined]);
    // A new provider that has no films: the old one's aren't kept (at the new one's addresses none of them played).
    d.get_vod_streams = [];
    L.update(id, { server: base.replace('127.0.0.1', 'localhost'), username: 'v', password: 'q' }); await L.running.get(id);
    assert.deepStrictEqual([count(L, id), st.ok, st.other], [{ live: 60, movie: 0, show: 0 }, true, undefined]);
  });
});

// ------------------------------------------------------------ portals
test('portal: channels that vanish for a moment are kept; a telephone number isn’t when the account runs out', () => {
  let n = 40, films = 30;
  return serving((req, res) => {
    const q = new URL(req.url, 'http://x').searchParams, a = q.get('action'), t = q.get('type');
    const js = a === 'handshake' ? { token: 't' } : a === 'get_main_info' ? { phone: '1555123456' } : a === 'get_genres' ? [null, { id: 1, title: 'News' }]
      : a === 'get_all_channels' ? { data: [null, ...many(n, (i) => ({ id: i, name: 'Channel ' + i, cmd: 'ffmpeg http://h/' + i, tv_genre_id: 1 }))] }
        : a === 'get_categories' && t === 'vod' ? [{ id: 5, title: 'Films' }] : a === 'get_ordered_list' && t === 'vod' ? { data: many(films, (i) => ({ id: i, name: 'Film ' + i, cmd: 'c' + i })), total_items: films, max_page_items: 100 } : [];
    J(res, { js });
  }, async (base) => {
    const L = newLists();
    const { id, account } = await L.add({ type: 'stalker', portal: base + '/c/', mac: '00:1A:79:00:00:01' }), st = L.get(id).status;
    assert.strictEqual(account.expires, null);
    assert.deepStrictEqual([count(L, id), st.ok], [{ live: 40, movie: 30, show: 0 }, true]);
    n = 0; await L.refresh(id);
    assert.deepStrictEqual([count(L, id), st.ok, L.parsed.get(id).items[0].group], [{ live: 40, movie: 30, show: 0 }, false, 'News']);
    assert.match(st.error, /^The live channels came back empty/);
    assert.ok(L.stalker.cmds.get(id).get('live:7'), 'and they can be played');
    st.emptySince[1] -= 7 * 3600e3; await L.refresh(id);
    assert.deepStrictEqual([count(L, id).live, st.ok], [0, true]);
    // (The films turned off by the admin aren't missing.)
    L.update(id, { vod: false }); await L.running.get(id);
    n = 1; await L.refresh(id); assert.deepStrictEqual([count(L, id), st.ok], [{ live: 1, movie: 0, show: 0 }, true]);
  });
});

test('portal: one that doesn’t give all its channels at once is asked a page at a time', () => {
  let all = (r) => { r.writeHead(500); r.end('no'); }; const pages = [];
  return serving((req, res) => {
    const q = new URL(req.url, 'http://x').searchParams, a = q.get('action'), t = q.get('type'), p = Number(q.get('p'));
    if (a === 'get_all_channels') return all(res);
    if (a === 'get_ordered_list' && t === 'itv') pages.push(p);
    J(res, { js: a === 'handshake' ? { token: 't' } : a === 'get_ordered_list' && t === 'itv' ? { total_items: '35', max_page_items: 14, data: many(35, (i) => ({ id: String(i), name: 'Channel ' + i, cmd: 'c' + i, tv_genre_id: 1 })).slice((p - 1) * 14, p * 14) } : a === 'get_genres' ? [{ id: 1, title: 'News' }] : [] });
  }, async (base) => {
    const L = newLists(), add = (mac) => L.add({ type: 'stalker', portal: base + '/c/', mac });
    assert.deepStrictEqual(count(L, (await add('00:1A:79:00:00:02')).id), { live: 35, movie: 0, show: 0 });
    assert.deepStrictEqual(pages.sort(), [1, 2, 3]);
    all = (r) => J(r, { js: false });
    const { id } = await add('00:1A:79:00:00:03'); assert.strictEqual(count(L, id).live, 35);
    assert.ok(L.stalker.cmds.get(id).get('live:35'));
  });
});

// ------------------------------------------------------------ media folders
test('media folder: a trailer, an empty file, subtitles in other capitals, a renamed file', async () => {
  const dir = tmp(), w = (f, s = 'x'.repeat(50)) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
  w('Heat (1995)/Heat (1995).mkv'); w('Heat (1995)/Heat (1995)-trailer.mkv'); w('Heat (1995)/heat (1995).EN.srt'); w('Copying (2002).mkv', ''); w('My-trailer.mkv');
  const L = newLists();
  const { id } = await L.add({ type: 'folder', folders: [dir] }), lib = L.libraries.get(id);
  const names = () => lib.items().map((i) => path.basename(i.path)).sort();
  assert.deepStrictEqual(names(), ['Heat (1995).mkv', 'My-trailer.mkv']);
  const it = lib.items().find((i) => i.title === 'Heat');
  assert.deepStrictEqual(it.subs.map((s) => s.lang), ['en']);
  it.addedAt = 1000; it.probe = { duration: 5 };
  fs.renameSync(path.join(dir, 'Heat (1995)'), path.join(dir, 'Heat')); w('Copying (2002).mkv'); await L.refresh(id);
  const now = lib.items().find((i) => i.title === 'Heat');
  assert.notStrictEqual(now.id, it.id);
  assert.deepStrictEqual([now.addedAt, now.probe], [1000, { duration: 5 }]);
  assert.ok(lib.items().find((i) => i.title === 'Copying').addedAt > 1000);
});

test('media folder: subtitles in a Subs folder beside the film are its', async () => {
  const dir = tmp(), w = (f) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), 'x'); };
  for (const f of ['Heat.1995.1080p/Heat.1995.1080p.mkv', 'Heat.1995.1080p/Heat-sample.mkv', 'Heat.1995.1080p/Subs/2_English.srt', 'Heat.1995.1080p/Subs/French.forced.srt', 'Two/One.mkv', 'Two/Other.mkv', 'Two/subs/One.en.srt', 'Two/subs/English.srt', 'Three.mkv', 'Subs/English.srt']) w(f);
  const L = newLists(), { id } = await L.add({ type: 'folder', folders: [dir] });
  const subs = Object.fromEntries(L.libraries.get(id).items().map((i) => [path.basename(i.path), i.subs]));
  const info = require('../lib/routes-p6').sidecarInfo;
  const heat = subs['Heat.1995.1080p.mkv'].map((s) => info(s.path, 'Heat.1995.1080p.mkv')).map((x) => [x.lang, x.forced]);
  assert.deepStrictEqual(heat, [['en', false], ['fr', true]]);
  assert.deepStrictEqual([subs['One.mkv'].map((s) => path.basename(s.path)), subs['Other.mkv'], subs['Three.mkv']], [['One.en.srt'], [], []]);
  assert.strictEqual(info('/m/Film.fr.srt', '/m/film.mkv').lang, 'fr');
});

test('media folder: a disk that isn’t there keeps what was on it, and the admin is told', async () => {
  const dir = tmp(), disk = path.join(dir, 'disk'), L = newLists();
  fs.mkdirSync(path.join(disk, 'Sub'), { recursive: true }); fs.writeFileSync(path.join(disk, 'A (2001).mkv'), 'x'); fs.writeFileSync(path.join(disk, 'Sub', 'B (2002).mkv'), 'x');
  const { id } = await L.add({ type: 'folder', folders: [disk] }), st = L.get(id).status, n = () => L.parsed.get(id).items.length;
  // Not mounted: the place it's mounted at is there, with nothing in it.
  fs.renameSync(disk, disk + '.off'); fs.mkdirSync(disk); await L.refresh(id);
  assert.deepStrictEqual([n(), st.ok], [2, false]); assert.match(st.error, /is empty now .*kept for three days/);
  // Nor even that.
  fs.rmdirSync(disk); await L.refresh(id);
  assert.deepStrictEqual([n(), st.ok], [2, false]); assert.match(st.error, /can’t be reached/);
  // Back, with a folder that can't be read this once.
  fs.renameSync(disk + '.off', disk);
  const rd = fs.promises.readdir; fs.promises.readdir = (d, o) => (String(d).endsWith('Sub') ? Promise.reject(Object.assign(new Error('EIO'), { code: 'EIO' })) : rd.call(fs.promises, d, o));
  try { await L.refresh(id); } finally { fs.promises.readdir = rd; }
  assert.deepStrictEqual([n(), st.ok], [2, false]); assert.match(st.error, /Sub” couldn’t be read/);
  await L.refresh(id); assert.deepStrictEqual([n(), st.ok], [2, true]);
  // Emptied for good: believed after those days.
  fs.rmSync(disk, { recursive: true }); fs.mkdirSync(disk); await L.refresh(id); assert.strictEqual(n(), 2);
  L.libraries.get(id).store.data.emptySince[disk] -= 4 * 86400e3; await L.refresh(id);
  assert.deepStrictEqual([n(), st.ok], [0, true]);
});

// ------------------------------------------------------------ titles TMDB didn't know
test('films TMDB didn’t know are asked for again after a while, a few hundred a day, the new ones sooner', async () => {
  const vm = require('vm'), { Tmdb } = require('../lib/tmdb'), Titles = require('../lib/titles');
  const DAY = 86400e3, now = Date.now(), Y = new Date().getFullYear();
  let known = false; const asked = [];
  await serving((req, res) => {
    const u = new URL(req.url, 'http://x'); asked.push(u.pathname);
    J(res, u.pathname.startsWith('/search/') ? { results: known ? [{ id: 9, title: 'Late Entry', release_date: `${Y}-01-01` }] : [] } : { id: 9, title: 'Late Entry', release_date: `${Y}-01-01` });
  }, async (base) => {
    const t = new Tmdb({ dataDir: tmp(), getKey: () => 'k', base }), m = t.map.data.m;
    const it = { k: 'L', t: 'movie', n: 'Late Entry', y: Y, ad: now }, old = { k: 'O', t: 'movie', n: 'Home Video', y: 1999, ad: now - 900 * DAY };
    const is = (x, days, nt, more) => { m[x.k] = { none: now - days * DAY, sn: 1, nt, ...more }; return t.askAgain(x); };
    assert.deepStrictEqual([is(it, 7), is(it, 9), is(it, 9, 2), is(it, 16, 2), is(it, 29, 3), is(it, 31, 3), is(it, 99, 1, { manual: 1 })], ['', 'new', '', 'new', '', 'new', '']);
    assert.deepStrictEqual([is(old, 29), is(old, 31), is(old, 31, 2), is(old, 91, 2), is(old, 8, 1, { gone: 1 })], ['', 'old', '', 'old', 'old']);
    is(it, 9); await t.match(it);
    assert.deepStrictEqual([m.L.nt, now - m.L.none < DAY, t.askAgain(it)], [2, true, '']);
    const n = asked.length; await t.match(it); assert.strictEqual(asked.length, n, 'not before it’s time');
    for (const f of fs.readdirSync(t.dir)) fs.unlinkSync(path.join(t.dir, f)); // (its answers are kept for a week)
    is(it, 16, 2); known = true; assert.strictEqual((await t.match(it)).id, 9);
    // The background job: so many a day, and never those that are as they were.
    const src = /^function startEnrich\(.*?^}\n/ms.exec(fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8'))[0];
    const items = many(1000, (i) => ({ k: 'k' + i, t: 'movie', n: 'Film ' + i, y: i > 500 ? Y : 1999, lg: [] }));
    for (const x of items) m[x.k] = { none: now - (x.y === Y ? 9 : 31) * DAY, sn: 1 };
    m.k1.none = now; let todo = [];
    t.doubtful = () => false; t.wantExtras = () => false; t.enrich = async (x) => { todo = x; };
    const deps = { enrichJob: null, enrichCounts: null, lastEnrich: null, Titles, tmdb: t, log() {}, userdata: { of: () => ({ data: { history: [], list: [] } }) }, settings: () => ({}), accounts: { profiles: [{ id: 'p' }] }, hub: { toAll() {} }, fixSoon: new Set(), scheduleTmdbFix() {}, tmdbRebuild() {}, sameTmdbPending: async () => 0, catalog: { items, version: '1', filterFor: () => ({ test: () => true }), metaChanged() {} } };
    const start = vm.runInNewContext(`${src};startEnrich`, Object.assign(deps, { Date, Math, Set, Map, Object, setTimeout }));
    start(true); await new Promise((r) => setImmediate(r));
    assert.deepStrictEqual([todo.length, todo.filter((x) => x.y === Y).length, todo.some((x) => x.k === 'k1')], [500, 300, false]);
    assert.strictEqual(start(true).nothing, true, 'no more that day');
    t.againLeft.day--; start(true); assert.strictEqual(todo.length, 500);
  });
});

// ------------------------------------------------------------ do the channels work
test('checking channels: a provider that’s down isn’t twenty dead channels, and is left alone; a web page is no video', async () => {
  const { Health, Checker, probe } = require('../lib/health');
  const say = async (body, type) => serving((q, r) => { r.writeHead(200, { 'Content-Type': type }); r.end(body); }, (base) => probe(base + '/1.ts', {}, { fetch }));
  const page = await say('<!DOCTYPE html><html><style>p{x:y}</style><body>Not from your country' + ' '.repeat(9000) + '</body></html>', 'text/html');
  assert.deepStrictEqual([page.ok, page.err], [false, 'The provider answered with a message instead of video: “Not from your country”']);
  assert.strictEqual((await say(Buffer.alloc(9000, 'G'), 'text/html')).ok, true, 'video called a page (some panels do) is video');
  const items = many(30, (i) => ({ k: 'c' + i, t: 'live', n: 'Channel ' + i, src: 'L', u: 'http://p.example/' + i + '.ts' }));
  const cat = { version: '1', items, get: (k) => items.find((x) => x.k === k) };
  const health = new Health(tmp(), { catalog: () => cat }); health.setOpts({ on: true, from: 0, to: 0, gap: 2 });
  const l = { id: 'L', enabled: true, type: 'xtream', account: { maxConnections: '5' } };
  let up = () => true; const asked = [];
  const ck = new Checker({ health, catalog: () => cat, lists: { all: () => [l], _accountSays: Lists.prototype._accountSays }, usage: () => [], conns: () => [], other: () => '', headers: (h) => h, log() {}, every: 1e9,
    fetch: async (u) => { const n = Number(/(\d+)\.ts/.exec(u)[1]); asked.push(n); const c = up(n); return c === true ? new Response(Buffer.alloc(5000, 'G')) : new Response('', { status: c }); } });
  const go = async (n) => { for (let i = 0; i < n; i++) { ck.lastOn.clear(); await ck.tick(); } };
  const bad = () => Object.values(health.d.copies).filter((r) => r.n > 0).length;
  // Events that aren't on, one after the other: those are dead, the provider isn't.
  up = (n) => (n > 1 && n <= 9 ? 404 : true);
  await go(12);
  assert.deepStrictEqual([asked, bad()], [[1, 2, 3, 4, 5, 6, 1, 7, 8, 9, 10, 11], 8]);
  // The provider down: five, then one that played — and nothing more, nor held against them.
  asked.length = 0; up = () => 503;
  await go(12);
  assert.deepStrictEqual([asked, bad(), ck.status('L').waiting], [[12, 13, 14, 15, 16, 11], 8, 'Nothing from this provider plays just now: its channels are looked at again in half an hour.']);
  const later = () => { ck.rest.get('L').until = 0; asked.length = 0; };
  later(); await go(5); assert.deepStrictEqual([asked, bad()], [[11], 8], 'half an hour later: that one again');
  up = () => true; later(); await go(3); assert.deepStrictEqual(asked, [11, 16, 17]);
  // Too many streams in use: left alone too.
  up = () => 458; asked.length = 0; await go(4); assert.deepStrictEqual([asked, bad()], [[18], 8]);
  // An account that has run out isn't checked.
  ck.rest.clear(); l.account = { ...l.account, status: 'Expired', checkedAt: 1 }; asked.length = 0; await go(3);
  assert.deepStrictEqual([asked, ck.status('L').waiting], [[], 'The provider says this account has run out.']);
  clearInterval(ck._t);
});

// ------------------------------------------------------------ the catalogue
let url = 0;
const film = (name, x = {}) => ({ name, type: 'movie', url: `http://p/movie/u/p/${++url}.mp4`, group: '|EN| MOVIES', ...x });
const show = (name, x = {}) => ({ name, type: 'show', url: '', group: '|EN| SERIES', xt: { kind: 'series', id: String(++url) }, ...x });
/** A catalogue of these items (one list's); c.again(items): refreshed, built once more. */
function catalogue(items, hooks = {}) {
  const parsed = new Map([['L', { items, epgUrls: [] }]]);
  const c = new Catalog({ lists: { all: () => [{ id: 'L', name: 'L', enabled: true, type: 'xtream' }], parsed }, epg: { has: () => false, resolve: () => null }, getSettings: settings });
  c.keepLangs = () => ({ langs: new Set(['en']), unknown: true });
  Object.assign(c, hooks); c.build();
  c.again = (x) => { parsed.set('L', { items: x, epgUrls: [] }); c.build(); return c; };
  return c;
}
test('a film’s 3D copy isn’t the one that plays, nor its name', () => {
  const c = catalogue([film('EN - Avatar (3D) (2009)', { url: 'http://p/movie/3d.mkv' }), film('EN - Avatar (2009)', { url: 'http://p/movie/flat.mkv' })], { tmdbOf: () => ({ id: 19995 }) });
  assert.strictEqual(c.items.length, 1);
  const it = c.items[0];
  assert.deepStrictEqual([it.n, it.u, it.d3, it.alts.map((a) => [a.u, a.d3])], ['Avatar', 'http://p/movie/flat.mkv', undefined, [['http://p/movie/3d.mkv', 1]]]);
  // (A name that has it: all its copies do.)
  const saw = catalogue([film('EN - Saw 3D (2010)', { url: 'http://p/1.mkv' }), film('EN - Saw 3D (2010)', { url: 'http://p/2.mkv' })]).items;
  assert.deepStrictEqual([saw.length, saw[0].n, saw[0].u], [1, 'Saw 3D', 'http://p/1.mkv']);
});

test('a film in a category of another language, that TMDB says is in English, is one with the English one', () => {
  const { Tmdb } = require('../lib/tmdb');
  const a = [film('FR - Le Un (2001)', { group: 'FR FILMS' }), film('FR - Le Deux (2002)', { group: 'FR FILMS' }), film('Heat (1995)', { group: 'FR FILMS' }), film('EN - Heat (1995)')];
  let meta = {};
  const c = catalogue(a, { tmdbOf: (k, it) => (meta[k] && /Heat/.test(it.n) ? { id: 949 } : null), tmdbLang: (it) => Tmdb.langFor(it, meta[it.k], { en: 'English', fr: 'French' }),
    decorate: (it) => { const lg = Tmdb.langFor(it, meta[it.k], { en: 'English', fr: 'French' }); if (lg) it.lg = lg; } });
  c.keepLangs = () => ({ langs: new Set(['en', 'fr']), unknown: true }); c.again(a);
  const heat = () => c.items.filter((x) => x.n === 'Heat');
  assert.deepStrictEqual(heat().map((x) => x.lg[0]).sort(), ['en', 'fr']);
  const [fr, en] = ['fr', 'en'].map((l) => heat().find((x) => x.lg[0] === l).k);
  meta = { [fr]: { ol: 'en', sl: ['en'] }, [en]: { ol: 'en', sl: ['en'] } };
  c.again(a);
  assert.deepStrictEqual([heat().length, heat()[0].k, heat()[0].alts.length, heat()[0].alts[0].lg], [1, en, 1, ['en']]);
  assert.strictEqual(c.renamed.get(fr), en, 'and what was watched by the other goes with it');
  assert.deepStrictEqual(c.pendingSameTmdb(), []);
  // (Really spoken in French too: a copy of its own, as before.)
  meta[fr] = { ol: 'en', sl: ['en', 'fr'] }; c.again(a);
  assert.strictEqual(heat().length, 2);
});

test('accounts running out: each said once, the most pressing first', () => {
  const src = /^function accountAlerts\(.*?^}\n/ms.exec(fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8'))[0], DAY = 86400e3, now = Date.now();
  const L = (name, account) => ({ id: name, name, enabled: true, account });
  const all = [L('A', { status: 'Active', expires: now + 13.5 * DAY }), L('B', { status: 'Active', expires: now + 90 * DAY }), L('C', { status: 'Expired', expires: now - 1.5 * DAY }), L('D', { status: 'Active', expires: now + DAY / 2 }), L('E', { status: 'Banned', expires: null })];
  const got = require('vm').runInNewContext(`${src};accountAlerts`, { lists: { all: () => all }, Date, Math })();
  assert.deepStrictEqual([...got.map((x) => `${x.list} ${x.kind} ${x.days !== undefined ? x.days : x.status}`)], ['C expiry -2', 'E status Banned', 'D expiry 0', 'A expiry 13']);
});

test('channels tried while their provider was away aren’t marked once it’s back; dead ones are', () => {
  const { Health } = require('../lib/health');
  const items = many(8, (i) => ({ k: 'c' + i, t: 'live', n: 'Channel ' + i, src: 'L', u: 'http://p.example/' + i + '.ts' }));
  const health = new Health(tmp(), { catalog: () => ({ version: '1', items, get: (k) => items.find((x) => x.k === k) }) });
  const ok = (i) => health.record(items[i - 1], -1, { ok: true, by: 'p' }), fail = (i) => health.record(items[i - 1], -1, { ok: false, by: 'p', msg: 'The stream server answered HTTP 503.' });
  for (const i of [1, 2, 3, 4]) ok(i);
  for (let n = 0; n < 3; n++) for (const i of [1, 2, 3, 6]) fail(i); // (the evening it was down; 6 never played)
  assert.deepStrictEqual(health.downKeys(), ['c1', 'c2', 'c3', 'c6'], 'while it lasts');
  ok(4);
  assert.deepStrictEqual(health.downKeys(), ['c6']);
  // Three events that never play, zapped through: dead, whatever plays after them. And one channel that stopped.
  for (let n = 0; n < 3; n++) for (const i of [5, 7, 8, 1]) fail(i);
  ok(4);
  assert.deepStrictEqual(health.downKeys(), ['c1', 'c5', 'c6', 'c7', 'c8']);
});
