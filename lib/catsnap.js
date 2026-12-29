'use strict';
/**
 * The finished catalogue saved to disk (data/catalog.snapshot), so a restart can start from it in seconds instead of
 * reading every list again and putting the catalogue together from scratch (minutes, with millions of entries).
 *
 * File: a first line naming the format, then pieces — 4 bytes of length, then gzipped JSON. The first piece says what
 * the catalogue was built from (see `head`), then the items, a few thousand per piece, then an end piece with the
 * count (a file cut short — the server stopped while writing — isn't used). Written to a temporary file and renamed.
 * Pieces are made and read a few at a time, so the server keeps answering while this runs.
 */
const fs = require('fs');
const zlib = require('zlib');
const { promisify } = require('util');
const turns = require('./turns');

const MAGIC = 'biptv-catalog 1\n';
const CHUNK = 2000; // (items per piece: each piece is one JSON.stringify/parse that holds the server, so kept small — 5000 held it ~70 ms)
const WRITE = 4 << 20; // (bytes gathered for each write)
const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);
const tick = () => new Promise((r) => setImmediate(r));

/** Writes head + items (+ extra pieces: objects, kept as they are). Resolves to the number of bytes written. */
async function save(file, head, items, extras = []) {
  const tmp = file + '.tmp';
  const fh = await fs.promises.open(tmp, 'w');
  // (Written a few megabytes at a time. Two writes for each piece, a hundred and more in all, each waited for one after
  // another: on a shared Windows folder busy with other files a save took over a minute instead of two seconds.)
  let bytes = 0, waiting = [Buffer.from(MAGIC)], held = MAGIC.length;
  const write = async () => {
    const b = Buffer.concat(waiting);
    waiting = []; held = 0;
    for (let o = 0; o < b.length;) o += (await fh.write(b, o)).bytesWritten;
  };
  const put = async (obj) => {
    const z = await gzip(Buffer.from(JSON.stringify(obj)), { level: 1 });
    const len = Buffer.alloc(4);
    len.writeUInt32BE(z.length, 0);
    waiting.push(len, z); held += 4 + z.length;
    bytes += 4 + z.length;
    if (held >= WRITE) await write();
  };
  try {
    await put({ ...head, count: items.length });
    for (let i = 0; i < items.length; i += CHUNK) {
      await put(items.slice(i, i + CHUNK));
      await turns.back();
    }
    for (const x of extras) { await put({ extra: x }); await tick(); }
    await put({ end: true, count: items.length });
    await write();
  } catch (e) { await fh.close().catch(() => {}); await fs.promises.unlink(tmp).catch(() => {}); throw e; } // (half of one isn't left on a full disk: 3.0.10)
  await fh.close();
  try { await fs.promises.rename(tmp, file); } catch { await fs.promises.copyFile(tmp, file); await fs.promises.unlink(tmp).catch(() => {}); }
  return bytes + MAGIC.length;
}

/** A snapshot's file as it is, or null when there's none (load takes it: read early, and before anything else is). */
const read = (file) => fs.promises.readFile(file).catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
const AHEAD = 4; // (pieces unpacked on the other threads while this one makes the last into objects)

/** Reads a snapshot (its file, or read's answer): { head, items }, or null when there's none. Throws on a damaged or unfinished one. */
async function load(file) {
  const buf = typeof file === 'string' ? await read(file) : await file;
  if (!buf) return null;
  if (buf.toString('utf8', 0, MAGIC.length) !== MAGIC) throw new Error('not a catalogue snapshot');
  let o = MAGIC.length;
  const ahead = [];
  const more = () => {
    while (ahead.length < AHEAD && o + 4 <= buf.length) {
      const n = buf.readUInt32BE(o);
      if (o + 4 + n > buf.length) break;
      const p = gunzip(buf.subarray(o + 4, o + 4 + n));
      p.catch(() => {}); // (told when its turn comes: see next)
      ahead.push(p);
      o += 4 + n;
    }
  };
  const next = async () => {
    more();
    if (!ahead.length) throw new Error('cut short');
    const z = await ahead.shift();
    more();
    return JSON.parse(z.toString('utf8'));
  };
  const head = await next();
  const items = [], extras = [];
  for (;;) {
    const piece = await next();
    if (piece && piece.extra) { extras.push(piece.extra); continue; }
    if (!Array.isArray(piece)) {
      if (!piece || !piece.end || piece.count !== items.length || items.length !== head.count) throw new Error('incomplete');
      break;
    }
    for (const it of piece) items.push(it);
    await tick();
  }
  return { head, items, extras, bytes: buf.length };
}

module.exports = { save, load, read };
