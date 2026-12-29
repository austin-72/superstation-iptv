// Subtitles (SubDL, Gestdown, OpenSubtitles), API keys and webhooks — against local stand-ins (test/mock/integrations.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const mock = require('./mock/integrations');
const { OpenSubtitles, Subtitles, srtToVtt, RESERVE } = require('../lib/subtitles');
const { langCode, pickFromDownload } = require('../lib/subsources');
const { zip } = require('../lib/zip');
const { ApiKeys } = require('../lib/apikeys');
const { Webhooks, sign } = require('../lib/webhooks');
const { shiftVtt } = require('../lib/routes-p5');
const { JsonFile } = require('../lib/store');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'p5-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('SRT becomes WebVTT', () => {
  const v = srtToVtt('﻿1\r\n00:00:01,5 --> 00:00:02,250\r\n{\\an8}Hello\r\n<font color="red">there</font>\r\n\r\n2\r\n0:01:00,000 --> 0:01:02,000\r\nBye\r\n');
  assert.match(v, /^WEBVTT\n/);
  assert.match(v, /00:00:01\.500 --> 00:00:02\.250 line:0\nHello\nthere/);
  assert.match(v, /00:01:00\.000 --> 00:01:02\.000\nBye/);
  assert.doesNotMatch(v, /\n1\n|\n2\n/, 'cue numbers dropped');
  assert.strictEqual(srtToVtt('WEBVTT\n\n00:00.000 --> 00:01.000\nx'), 'WEBVTT\n\n00:00.000 --> 00:01.000\nx\n');
  // No blank lines between cues: the next cue's number isn't shown as a line of text; a line that is just a number
  // (with no timing line after it) stays as text.
  const tight = srtToVtt('1\n00:00:01,000 --> 00:00:02,000\nHello\n2\n00:00:03,000 --> 00:00:04,000\nThe answer is\n42\n\n3\n00:00:05,000 --> 00:00:06,000\n7\n8\n4\n00:00:07,000 --> 00:00:08,000\nBye');
  assert.strictEqual(tight, 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello\n\n00:00:03.000 --> 00:00:04.000\nThe answer is\n42\n\n00:00:05.000 --> 00:00:06.000\n7\n8\n\n00:00:07.000 --> 00:00:08.000\nBye\n');
  assert.strictEqual(srtToVtt('00:00:01,000 --> 00:00:02,000\nA\n00:00:03,000 --> 00:00:04,000\nB'), 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nA\n\n00:00:03.000 --> 00:00:04.000\nB\n', 'no numbers and no blank lines');
  const s = shiftVtt('WEBVTT\n\n00:00:05.000 --> 00:00:07.500\nA\n\n00:01:00.000 --> 00:01:02.000\nB', -10);
  assert.doesNotMatch(s, /\nA/);
  assert.match(s, /00:00:50\.000 --> 00:00:52\.000\nB/);
});

test('OpenSubtitles: search order, one download per file, quota message', async () => {
  const m = await mock.start({ quota: 1 });
  const dir = tmp();
  const conf = { apiKey: 'oskey', username: 'me', password: 'pw' };
  const os1 = new OpenSubtitles({ dataDir: dir, getConf: () => conf, fetch, base: m.osBase });
  try {
    const list = await os1.search({ tmdb: 603, langs: ['en'] });
    assert.deepStrictEqual(list.map((x) => x.fileId), [3, 2, 4, 1], 'English first, real before machine-translated, most downloaded first');
    assert.strictEqual(m.state.lastSearch.tmdb_id, '603');
    assert.strictEqual(m.state.lastSearch.languages, 'en');
    await os1.search({ tmdb: 603, langs: ['en'] });
    assert.strictEqual(m.state.osSearches, 1, 'searches are cached');
    await os1.search({ parentTmdb: 1399, season: 2, episode: 3, langs: ['fr', 'en'] });
    assert.deepStrictEqual([m.state.lastSearch.parent_tmdb_id, m.state.lastSearch.season_number, m.state.lastSearch.episode_number, m.state.lastSearch.languages], ['1399', '2', '3', 'en,fr']);

    const f = await os1.download(3);
    const vtt = fs.readFileSync(f, 'utf8');
    assert.match(vtt, /^WEBVTT/);
    assert.match(vtt, /Café/, 'Windows-1252 decoded');
    assert.doesNotMatch(vtt, /\\an8/);
    assert.strictEqual(m.state.lastAuth, 'Bearer jwt', 'signed in to the account for more downloads');
    await os1.download(3);
    assert.strictEqual(m.state.osDownloads, 1, 'cached on disk');
    // Two asks for the same file at once share one download (each costs one of the few allowed a day).
    m.state.osQuota = 5;
    const [a, b] = await Promise.all([os1.download(4), os1.download(4)]);
    assert.strictEqual(a, b);
    assert.strictEqual(m.state.osDownloads, 2, 'one download for two asks at once');
    assert.strictEqual(os1.downloading.size, 0);
    fs.unlinkSync(a);
    m.state.osQuota = 0;
    await assert.rejects(os1.download(2), (e) => e.status === 429 && /used up/.test(e.message));
    // The cache stays within its limits.
    for (let i = 10; i < 15; i++) fs.writeFileSync(os1.file(i), 'WEBVTT\n' + 'x'.repeat(1000));
    os1.prune(3, 1e9);
    assert.strictEqual(fs.readdirSync(os1.dir).filter((x) => x.endsWith('.vtt')).length, 3);
  } finally { m.close(); }
});

const SRT2 = (t) => `1\n00:00:01,000 --> 00:00:02,000\n${t}\n`;
test('Subtitle sources: languages, season packs', () => {
  assert.deepStrictEqual(['EN', 'english', 'BR_PT', 'pt-br', 'Portuguese', 'fr', 'French', 'Farsi/Persian', 'Chinese BG code', 'Klingon'].map(langCode), ['en', 'en', 'pt', 'pt', 'pt', 'fr', 'fr', 'fa', 'zh', '']);
  const pack = zip([{ name: 'Show.S02E02.srt', data: SRT2('two') }, { name: 'sub/Show.2x03.srt', data: SRT2('three') }, { name: 'nfo.txt', data: 'x'.repeat(500) }]);
  assert.strictEqual(pickFromDownload(pack, { season: 2, episode: 3 }).toString(), SRT2('three'));
  assert.strictEqual(pickFromDownload(Buffer.from('plain srt'), {}).toString(), 'plain srt', 'not a zip: as it is');
});

test('Subtitles from every source: free ones first, OpenSubtitles kept back', async () => {
  const m = await mock.start({ quota: 3 });
  const env = { SUBDL_BASE: m.subdlBase, SUBDL_DL_BASE: m.subdlDlBase, GESTDOWN_BASE: m.gestdownBase };
  const saved = {}; for (const k in env) { saved[k] = process.env[k]; process.env[k] = env[k]; }
  const dir = tmp();
  const conf = { subdl: { apiKey: 'sdkey' }, sources: { gestdown: true }, opensubtitles: { apiKey: 'oskey' } };
  const subs = new Subtitles({ dataDir: dir, getConf: () => conf, fetch, osBase: m.osBase });
  try {
    assert.deepStrictEqual(subs.active(), ['subdl', 'gestdown', 'opensubtitles']);
    // A film: SubDL and OpenSubtitles; English first, free before OpenSubtitles.
    const film = await subs.search({ tmdb: 603, query: 'Film', year: 2020, langs: ['en', 'fr'] });
    assert.deepStrictEqual(film.filter((x) => x.lang === 'en').map((x) => x.source), ['subdl', 'opensubtitles', 'opensubtitles', 'opensubtitles']);
    assert.ok(film.filter((x) => x.source === 'opensubtitles').every((x) => x.costly && x.from === 'OpenSubtitles'));
    assert.ok(film.filter((x) => x.source !== 'opensubtitles').every((x) => !x.costly));
    assert.strictEqual(m.state.subs.subdl[0].tmdb_id, '603');
    assert.strictEqual(m.state.subs.subdl[0].languages, 'EN,FR');
    assert.strictEqual(m.state.subs.gestdown.length, 0, 'Gestdown is for episodes only');

    // Fetching from SubDL: the zip is opened and turned into WebVTT, and only fetched once.
    const tok = await subs.get(film[0].id);
    assert.match(tok, /^[0-9a-f]{24}$/);
    assert.match(fs.readFileSync(subs.file(tok), 'utf8'), /^WEBVTT[\s\S]*SubDL film-en/);
    await subs.get(film[0].id);
    assert.strictEqual(m.state.subs.subdlDownloads, 1);
    const again = await subs.search({ tmdb: 603, query: 'Film', year: 2020, langs: ['en', 'fr'] });
    assert.ok(again.find((x) => x.id === film[0].id).cached, 'shown as saved here');

    // An episode: all four; the single episode before the season pack; Addic7ed's unfinished one left out.
    const ep = await subs.search({ parentTmdb: 4242, query: 'Show', season: 2, episode: 3, langs: ['en'] });
    const srcs = ep.map((x) => x.source);
    assert.ok(srcs.includes('subdl') && srcs.includes('gestdown') && srcs.includes('opensubtitles'));
    assert.ok(!ep.some((x) => /WIP|S02E04/.test(x.name)));
    const sd = ep.filter((x) => x.source === 'subdl');
    assert.deepStrictEqual(sd.map((x) => x.pack), [false, true]);
    assert.ok(srcs.indexOf('opensubtitles') > srcs.lastIndexOf('gestdown'));
    assert.match(m.state.subs.gestdown.find((p) => /subtitles\/get/.test(p)), /show-uuid\/2\/3\/English$/);
    // A season pack picks the right episode out of the zip.
    assert.match(fs.readFileSync(subs.file(await subs.get(sd[1].id)), 'utf8'), /Episode three/);
    assert.match(fs.readFileSync(subs.file(await subs.get(ep.find((x) => x.source === 'gestdown').id)), 'utf8'), /Addic7ed g1/);

    // Fetching automatically: a free one, never OpenSubtitles unless allowed.
    conf.subdl.apiKey = ''; conf.sources = { gestdown: false }; subs.clear();
    const before = m.state.osDownloads;
    assert.strictEqual(await subs.auto({ tmdb: 1, query: 'Film', year: 2020 }, 'en'), null, 'only OpenSubtitles has it: not used yet');
    assert.strictEqual(m.state.osDownloads, before);
    const got = await subs.auto({ tmdb: 1, query: 'Film', year: 2020 }, 'en', { allowCostly: true });
    assert.strictEqual(got.source, 'opensubtitles');
    assert.strictEqual(subs.quota.remaining, RESERVE, 'down to the reserve');
    // With only the reserve left, automatic fetching leaves it for choosing by hand (what's already saved still works).
    const saved1 = got.id;
    const r2 = await subs.auto({ tmdb: 1, query: 'Film', year: 2020 }, 'en', { allowCostly: true });
    assert.strictEqual(r2.id, saved1, 'the saved one is reused, free');
    fs.unlinkSync(subs.file(got.token));
    assert.strictEqual(await subs.auto({ tmdb: 1, query: 'Film', year: 2020 }, 'en', { allowCostly: true }), null);
    assert.strictEqual(m.state.osDownloads, before + 1);
    // …but can still be picked by hand.
    await subs.get(saved1);
    assert.strictEqual(m.state.osDownloads, before + 2);

    // A bad SubDL key is reported; a source that's down doesn't stop the others.
    conf.subdl.apiKey = 'wrong'; conf.sources = { gestdown: true }; conf.opensubtitles.apiKey = ''; subs.clear();
    m.state.subs.gestdownDown = true;
    await assert.rejects(subs.search({ parentTmdb: 4242, query: 'Show', season: 2, episode: 3, langs: ['en'] }), /SubDL: Invalid API key/);
    const t = await subs.test();
    assert.deepStrictEqual([t.subdl.ok, t.gestdown.on, t.opensubtitles.on], [false, true, false]);
    conf.subdl.apiKey = 'sdkey'; subs.clear();
    assert.strictEqual((await subs.search({ parentTmdb: 4242, query: 'Show', season: 2, episode: 3, langs: ['en'] })).length, 2, 'SubDL still answers with Gestdown down');
    // Not under its TMDB number at SubDL: asked again by name and year. No language field on its subtitles: the one
    // language asked for.
    subs.clear();
    const nameless = await subs.search({ tmdb: '777', query: 'Nameless Film', year: 2019, langs: ['en'] });
    const sdl = nameless.filter((x) => x.source === 'subdl');
    assert.strictEqual(sdl.length, 1, JSON.stringify(nameless));
    assert.strictEqual(sdl[0].lang, 'en');
    const asks = m.state.subs.subdl.slice(-2);
    assert.deepStrictEqual([asks[0].tmdb_id, asks[1].tmdb_id, asks[1].film_name, asks[1].year], ['777', undefined, 'Nameless Film', '2019']);
    // SubDL refusing (today's searches used up) while another source answers: said with the results, not dropped.
    const osKey = conf.opensubtitles.apiKey; conf.opensubtitles.apiKey = 'oskey'; subs.clear();
    const broken = await subs.search({ query: 'Broken', year: 2001, langs: ['en'] });
    assert.ok(broken.length > 0);
    assert.deepStrictEqual(broken.warnings, ['SubDL: Daily limit reached']);
    conf.opensubtitles.apiKey = osKey; subs.clear();

    m.state.subs.gestdownDown = false;
    await assert.rejects(subs.get('zz:1'), /Bad subtitle/);
    await assert.rejects(subs.get('pn:0:0:abc'), /Bad subtitle/);
    await assert.rejects(subs.get('sd:0:0:../../etc/passwd'), /isn’t one this player can fetch/);
    // SubDL's file given as a whole address on its own site, or a path with spaces and brackets: fetched (both were
    // "Bad subtitle"). Another site: refused. Only styled .ass subtitles in the zip: shown as plain ones.
    assert.match(fs.readFileSync(subs.file(await subs.get(`sd:0:0:${m.subdlDlBase}/subtitle/film-en.zip`)), 'utf8'), /-->/);
    assert.match(fs.readFileSync(subs.file(await subs.get('sd:0:0:/subtitle/Odd Name (2019) [x264].zip')), 'utf8'), /Odd name/);
    await assert.rejects(subs.get('sd:0:0:https://elsewhere.example/subtitle/x.zip'), /isn’t one this player can fetch/);
    const styled = fs.readFileSync(subs.file(await subs.get('sd:1:1:/subtitle/styled.zip')), 'utf8');
    assert.match(styled, /00:00:01\.000 --> 00:00:03\.000\nStyled line/);
  } finally {
    for (const k in saved) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
    m.close();
  }
});

test('API keys: shown once, stored hashed, scoped, slowed down when guessed', () => {
  const dir = tmp();
  const k = new ApiKeys(dir);
  const { id, key } = k.create({ name: 'HA', scope: 'control' });
  assert.match(key, /^iptv_/);
  k.store.flush();
  const saved = fs.readFileSync(path.join(dir, 'apikeys.json'), 'utf8');
  assert.ok(!saved.includes(key), 'only a hash is kept');
  const got = k.verify(`Bearer ${key}`, '1.2.3.4');
  assert.strictEqual(got.id, id);
  assert.ok(ApiKeys.allows(got, 'read') && ApiKeys.allows(got, 'control') && !ApiKeys.allows(got, 'admin'));
  assert.strictEqual(k.verify('Bearer nope', '5.5.5.5'), null);
  assert.strictEqual(k.verify('Basic xyz', '5.5.5.5'), null);
  for (let i = 0; i < 10; i++) k.verify('Bearer wrong' + i, '6.6.6.6');
  assert.throws(() => k.verify(`Bearer ${key}`, '6.6.6.6'), (e) => e.status === 429);
  assert.ok(k.verify(`Bearer ${key}`, '1.2.3.4'), 'other addresses unaffected');
  // (Slips more than an hour apart aren't added up: the tenth over weeks doesn't lock the address out.)
  for (let i = 0; i < 9; i++) k.verify('Bearer slip' + i, '7.7.7.7');
  k.fails.get('7.7.7.7').at -= 3600e3 + 1;
  k.verify('Bearer slip9', '7.7.7.7');
  assert.ok(k.verify(`Bearer ${key}`, '7.7.7.7'), 'not locked out by old slips');
  assert.throws(() => k.create({ name: 'x', scope: 'root' }));
  k.revoke(id);
  assert.strictEqual(k.verify(`Bearer ${key}`, '1.2.3.4'), null);
});

test('Webhooks: signed, only the events asked for, retried after a failure', async () => {
  const m = await mock.start({ hookFailFirst: 1 });
  const dir = tmp();
  const h = new Webhooks(dir, { fetch, retries: [50, 50, 50] });
  try {
    const saved = h.save({ url: `${m.base}/hook`, name: 'HA', events: ['playback.started', 'reminder.due'] });
    assert.ok(saved.secret);
    assert.throws(() => h.save({ url: 'ftp://x', events: ['playback.started'] }));
    assert.throws(() => h.save({ url: `${m.base}/hook`, events: ['nope'] }));
    assert.strictEqual(h.emit('playback.stopped', {}), 0, 'not subscribed');
    assert.strictEqual(h.emit('playback.started', { title: 'Film' }), 1);
    for (let i = 0; i < 80 && (m.state.hooks.length < 2 || h.log.length < 2); i++) await wait(25); // (and its answer read)
    assert.strictEqual(m.state.hooks.length, 2, 'failed once, then delivered');
    const got = m.state.hooks[1];
    assert.strictEqual(got.headers['x-signature'], sign(saved.secret, got.body));
    assert.strictEqual(got.headers['x-signature'], 'sha256=' + crypto.createHmac('sha256', saved.secret).update(got.body).digest('hex'));
    assert.strictEqual(JSON.parse(got.body).data.title, 'Film');
    assert.strictEqual(h.log[0].ok, true);
    assert.strictEqual(h.log[1].ok, false);
    const t = await h.test(saved.id);
    assert.ok(t.ok);
  } finally { h.stop(); m.close(); JsonFile.all.delete(h.store); }
});

test('subtitles from a conversion that started part-way: ffmpeg’s short times move too, earlier lines are dropped', () => {
  const { shiftVtt } = require('../lib/routes-p5');
  // (ffmpeg writes "mm:ss.mmm" under an hour: the end times of those weren't moved, so every earlier line showed at
  // once from 0:00 — a screen full of subtitles on a film resumed through the server.)
  const vtt = 'WEBVTT\n\n04:56.000 --> 04:59.000\nbefore\n\n04:58.000 --> 05:03.000\nacross\n\n05:02.000 --> 05:05.000 line:90%\nafter\n\n01:02:03.500 --> 01:02:05.000\nlater';
  assert.strictEqual(shiftVtt(vtt, -300), 'WEBVTT\n\n00:00:00.000 --> 00:00:03.000\nacross\n\n00:00:02.000 --> 00:00:05.000 line:90%\nafter\n\n00:57:03.500 --> 00:57:05.000\nlater');
});

test('SubDL file addresses: only its own, over https, and nothing that climbs out', () => {
  const { SubDL, assToSrt } = require('../lib/subsources');
  const f = (u) => SubDL.fileUrl(u);
  assert.ok(f('/subtitle/123-456.zip'));
  assert.ok(f('https://dl.subdl.com/subtitle/a b [x].zip'));
  for (const bad of ['http://dl.subdl.com/x.zip', 'https://subdl.com.evil.tld/x.zip', 'https://evil.tld/subdl.com/x.zip', 'https://user@dl.subdl.com/x.zip', 'https://u:p@subdl.com/x.zip',
    '//evil.tld/x.zip', '/a/../../etc/passwd', '/a/%2e%2e/b.zip', '/%2e%2e%2fsecret', '/a\\b.zip', '/%5c%5cevil/x', 'ftp://subdl.com/x', '/%2f%2fevil.tld/x']) assert.strictEqual(f(bad), '', bad);
  // (A blank line inside an ASS line would end the cue early once converted.)
  const srt = assToSrt('[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,One\\N\\NTwo\n');
  assert.match(srt, /One\nTwo\n/);
  assert.doesNotMatch(srt, /One\n\nTwo/);
});
