// Found reviewing what others made of the app (3.0.12): downloads that failed, and films told apart by their folders' numbers.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { Media } = require('../lib/media');
const { Catalog } = require('../lib/catalog');
const { Lists } = require('../lib/lists');

// A program in ffmpeg's place that does what `sh` says; what a device asking for the download gets of it.
async function download(t, sh, times = 1) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-'));
  const bin = path.join(dir, 'ffmpeg');
  fs.writeFileSync(bin, '#!/bin/sh\n' + sh + '\n', { mode: 0o755 });
  const m = Object.assign(Object.create(Media.prototype), { available: true, cfg: {}, getSettings: () => ({}), encoders: new Set(), filters: new Set(), ffmpegBin: bin });
  const srv = http.createServer((req, res) => m.mp4('film.mkv', { transcode: false }, req, res, 'film.mp4'));
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  t.after(() => { srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const out = [];
  for (let i = 0; i < times; i++) {
    out.push(await new Promise((ok, no) => http.get({ port: srv.address().port, agent: false }, (r) => {
      let bytes = 0;
      r.on('data', (d) => { bytes += d.length; }).on('error', () => {}).on('close', () => ok({ status: r.statusCode, name: r.headers['content-disposition'], bytes, whole: r.complete }));
    }).on('error', no)));
  }
  return out;
}

test('a download whose conversion fails half-way is broken off, not saved as a whole film', { skip: process.platform === 'win32' }, async (t) => {
  const got = await download(t, 'head -c 200000 /dev/zero; echo "Connection reset" >&2; exit 1', 10);
  assert.deepStrictEqual(got.map((x) => x.whole), Array(10).fill(false));
  assert.ok(got.every((x) => x.status === 200 && x.bytes <= 200000));
});

test('a download the provider refuses is a failed download, not an empty film', { skip: process.platform === 'win32' }, async (t) => {
  const [got] = await download(t, 'echo "HTTP error 403 Forbidden" >&2; exit 1');
  assert.strictEqual(got.whole, false);
  assert.match(got.name, /film\.mp4/, 'known as a file before it failed: the browser doesn’t leave the page for an error of its own');
});

test('a film the provider drops half-way for good is a failed download, though ffmpeg says it went well', { skip: process.platform === 'win32' }, async (t) => {
  const [got] = await download(t, 'head -c 200000 /dev/zero; echo "[in#0/matroska,webm @ 0x5] Error during demuxing: Input/output error" >&2; exit 0');
  assert.deepStrictEqual([got.whole, got.bytes], [false, 200000]);
  // (Dropped and gone on with, or a film that is damaged itself: what there is of it, all the same.)
  const [on] = await download(t, 'echo "[http @ 0x5] Stream ends prematurely at 5, should be 9" >&2; head -c 200000 /dev/zero; exit 0');
  const [bad] = await download(t, 'head -c 200000 /dev/zero; echo "[in#0/mov @ 0x5] Error during demuxing: Invalid data found when processing input" >&2; exit 0');
  assert.deepStrictEqual([on.whole, bad.whole], [true, true]);
});

test('a download that goes well is all there, and ends', { skip: process.platform === 'win32' }, async (t) => {
  const got = await download(t, 'head -c 3000000 /dev/zero; exit 0', 3);
  assert.deepStrictEqual(got.map((x) => [x.whole, x.bytes]), Array(3).fill([true, 3000000]));
});

// ---- films the household's folders tell apart by their TMDB numbers
const epg = { has: () => false, resolve: () => null };
async function folder(t, files, before) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ids-')), root = path.join(tmp, 'films [tmdbid-5]');
  const S = { hiddenGroups: [], hiddenKeys: [], groupRules: [] };
  const lists = new Lists({ dir: path.join(tmp, 'data'), media: {}, getSettings: () => S });
  t.after(() => { lists.store.flush(true); for (const l of lists.libraries.values()) l.store.flush(true); fs.rmSync(tmp, { recursive: true, force: true }); });
  for (const f of files) { const p = path.join(root, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'x'); }
  const { id } = await lists.add({ type: 'folder', folder: root });
  const own = lists.parsed.get(id).items;
  const provider = [];
  const c = new Catalog({ lists: { all: () => [{ id: 'P', name: 'P', enabled: true, type: 'xtream' }, ...lists.all()], parsed: { get: (k) => (k === 'P' ? { items: provider, epgUrls: [] } : lists.parsed.get(k)) } }, epg, getSettings: () => S });
  // (As the last version had it: no numbers.)
  if (before) { const had = own.map((x) => x.fid); own.forEach((x) => { delete x.fid; }); c.build(); own.forEach((x, i) => { if (had[i]) x.fid = had[i]; }); }
  return { c, own, provider, by: (n) => c.items.find((x) => x._fid === n) || c.items.find((x) => x.tmdb === n), of: (n) => own.find((x) => x.fid === n) };
}
const PAIR = ['Harbor (2021) [tmdbid-123]/Harbor (2021).mp4', 'The Harbor (2021) [tmdbid-456]/The Harbor (2021).mp4'];
const copies = (it) => 1 + (it.alts || []).length;
const shown = (c) => c._payloadItems(c.filterFor({ restrictions: {} })).map((x) => x.k).sort();

test('two films of one name and year whose folders say which is which: two titles, the key stays where it was', async (t) => {
  const { c, own, by, of } = await folder(t, PAIR, true);
  assert.strictEqual(c.items.length, 1, 'one film and its “backup” before');
  const key = c.items[0].k, first = c.items[0].loc.id;
  c.build();
  assert.deepStrictEqual(c.items.map((x) => [x.n, x.tmdb, copies(x)]).sort(), [['Harbor', '123', 1], ['The Harbor', '456', 1]]);
  assert.strictEqual(c.items.find((x) => x.k === key).loc.id, first, 'what was watched stays with the film that played');
  assert.strictEqual(shown(c).length, 2, 'two cards');
  const keys = [by('123').k, by('456').k];
  // The files in another order, one of them away for two builds, back again: the same keys.
  own.reverse(); c.build();
  assert.deepStrictEqual([by('123').k, by('456').k], keys);
  for (const away of ['123', '456']) {
    const x = of(away), other = away === '123' ? '456' : '123';
    own.splice(own.indexOf(x), 1);
    for (let i = 0; i < 2; i++) { c.build(); assert.strictEqual(by(other).k, keys[other === '123' ? 0 : 1]); assert.ok(!c.renamed.size, 'the other’s history isn’t given to it'); }
    own.push(x); c.build();
    assert.deepStrictEqual([by('123').k, by('456').k], keys);
  }
});

test('a match found before for both of them doesn’t put them together again, nor their cards', async (t) => {
  const { c } = await folder(t, PAIR);
  c.tmdbOf = () => ({ id: 123 });
  c.foldId = () => 'movie:123';
  c.build();
  assert.strictEqual(c.items.length, 2);
  assert.deepStrictEqual(c.pendingSameTmdb(), []);
  assert.strictEqual(shown(c).length, 2);
});

test('a provider’s number that differs is no reason to split a film: its copies and key stay as they were', async (t) => {
  const { c, provider } = await folder(t, ['Harbor (2021) [tmdbid-123]/Harbor (2021).mp4'], false);
  provider.push({ name: 'EN - Harbor (2021)', type: 'movie', url: 'http://p/movie/u/p/1.mp4', group: 'EN | Films', tmdb: '999' });
  c.lists.parsed.get(c.lists.all()[1].id).items.forEach((x) => { x.was = x.fid; delete x.fid; });
  c.byKey = new Map(); c.items = []; c.build();
  const before = c.items.map((x) => [x.k, copies(x)]);
  c.lists.parsed.get(c.lists.all()[1].id).items.forEach((x) => { x.fid = x.was; });
  c.build();
  assert.deepStrictEqual(c.items.map((x) => [x.k, copies(x)]), before);
  assert.deepStrictEqual(before.map((x) => x[1]), [2]);
});

test('a provider’s copy goes with the one of the two films its number says', async (t) => {
  const { c, provider, by } = await folder(t, PAIR);
  provider.push({ name: 'EN - The Harbor (2021)', type: 'movie', url: 'http://p/movie/u/p/1.mp4', group: 'EN | Films', tmdb: '456' });
  c.build();
  assert.strictEqual(c.items.length, 2);
  assert.deepStrictEqual([copies(by('123')), copies(by('456'))], [1, 2]);
});

test('the number is read as Jellyfin, Emby, Plex and Radarr write it, of the film’s own folder or file only', async (t) => {
  const { own } = await folder(t, ['A (2001) [tmdbid-11]/A (2001).mp4', 'B (2002) {tmdb-12}/B (2002).mkv', 'C (2003) [tmdbid=13]/C (2003).mkv', 'D (2004) [tmdbid-14].mp4',
    'E (2005) [tmdbid-0]/E (2005).mp4', 'F (2006) [tmdbid-12x]/F (2006).mp4', 'G (2007).mp4', 'Lot [tmdbid-9]/H (2008)/H (2008).mp4']);
  assert.deepStrictEqual(own.map((x) => [x.name, x.fid || '']).sort(), [['A', '11'], ['B', '12'], ['C', '13'], ['D', '14'], ['E', ''], ['F', ''], ['G', ''], ['H', '']]);
});

test('two files of one film by its number are one title; with no numbers, names and years decide as before', async (t) => {
  const a = await folder(t, ['Harbor (2021) [tmdbid-123]/Harbor (2021).mp4', 'The Harbor (2021) [tmdbid-123]/The Harbor (2021).mp4']);
  a.c.build();
  assert.deepStrictEqual(a.c.items.map((x) => [x.tmdb, copies(x)]), [['123', 2]]);
  const b = await folder(t, ['Harbor (2021)/Harbor (2021).mp4', 'The Harbor (2021)/The Harbor (2021).mp4', 'Harbor (2021) [tmdbid-123]/Harbor (2021).mp4']);
  b.c.build();
  assert.deepStrictEqual(b.c.items.map((x) => [x.tmdb, copies(x)]), [['123', 3]]);
});
