'use strict';
/**
 * A download to somebody's phone that has to be converted is made into a file here first, as fast as the provider and
 * this machine allow, and sent from it as it grows (3.4.0).
 *
 * It was sent straight out of the conversion, at the speed of the phone: an episode took one of the provider's
 * connections for as long as the phone took — on an account of one, nobody else could watch from it, and whoever did
 * stopped the download — and when the phone locked, or lost its line at 90 %, everything began again from nothing. Now the
 * provider is done with in minutes, a download that broke off goes on from the byte where it stopped, and a second
 * tablet that wants the same episode gets the same file. Its subtitles are copied aside in the same go (lib/sidesubs.js).
 *
 * Files are kept in the folder for conversions (emptied at a restart) until they've been fetched, or six hours.
 */
const fs = require('fs');
const path = require('path');
const { uid, log } = require('./util');
const { SideSubs } = require('./sidesubs');

const NEED = 2e9, LEFT = 1e9; // free space to begin one (beside what it's expected to take), and below which one under way stops
const ALONG = 4; // conversions that go on with nobody fetching them, at a time
const ALONE = 10 * 60e3, KEEP = 6 * 3600e3, AFTER = 10 * 60e3; // nobody fetches it: while it's being made, once it's made, and once somebody has had it whole

class Job {
  constructor(key, dir) {
    this.key = key; this.id = path.basename(dir); this.dir = dir; this.file = path.join(dir, 'film.mp4');
    this.readers = 0; this.last = Date.now(); this.secs = 0; this.dur = 0; this.done = false; this.err = false; this.gave = false; this.had = 0; this.pids = new Set(); this.aside = null;
    this.waiting = new Set();
  }
  get size() { return this.out ? this.out.bytesWritten : 0; }
  tell() { for (const f of [...this.waiting]) f(); }
  more(ms = 1000) { return new Promise((ok) => { const f = () => { clearTimeout(t); this.waiting.delete(f); ok(); }; const t = setTimeout(f, ms); this.waiting.add(f); }); }
  stop() { if (this.out && !this.done) this.out.destroy(); }
  /** What's known of it for whoever waits: { size, secs, dur, done }. */
  about() { return { size: this.size, secs: this.secs, dur: this.dur, done: this.done }; }
  /** Its text subtitles, all of them read: [{ lang, title, forced, vtt }]. */
  subs(tracks) {
    if (!this.aside) return [];
    for (let i = 0; i < 200 && !this.aside.over; i++) this.aside.poll(true);
    const { TextSubs } = require('./textsubs'), out = [];
    for (const t of tracks) { const x = this.aside.tracks.get(t.i); if (x && x.list && x.list.length) out.push({ lang: t.lang || '', title: t.title || '', forced: !!t.forced, vtt: 'WEBVTT\n\n' + x.list.map((c) => TextSubs.cue(c)).join('\n') }); }
    return out;
  }
}

class Spool {
  /** deps: { media } */
  constructor(deps, { every = 30e3 } = {}) { this.deps = deps; this.jobs = new Map(); this.noSide = new Set(); this.timer = setInterval(() => this.reap(), every); this.timer.unref(); }
  find(key) { const j = this.jobs.get(key); return j && !j.err && !j.out.errored ? j : null; }
  /** One that's whole, whatever its size or sound (by what its key begins with). */
  of(start) { for (const j of this.jobs.values()) if (j.done && j.key.startsWith(start)) return j; return null; }
  byId(id) { for (const j of this.jobs.values()) if (j.id === id) return j; return null; }

  /**
   * Begins one: make(out, { aside, progress }) has lib/media.js write into `out`. bytes: about how big it will be (0: not known).
   * over(job): it has ended, whichever way. → the job, or null when there isn't the room.
   */
  async start(key, { dur = 0, bytes = 0, subs = [], make, over }) {
    const room = await this.deps.media.room();
    if (room < NEED + bytes) return null;
    const there = this.find(key);
    if (there) return there;
    // (One of the media folder takes no provider's connection, which would count it: twenty asked for and let go of were twenty
    // conversions, for ten minutes each. What was left longest ago goes.)
    const left = [...this.jobs.values()].filter((x) => !x.done && !x.err && !x.readers).sort((a, b) => a.last - b.last);
    for (const x of left.slice(0, Math.max(0, left.length - ALONG + 1))) this.drop(x);
    const dir = path.join(this.deps.media.tmpDir, uid());
    try { fs.mkdirSync(dir, { recursive: true }); } catch { return null; }
    const j = new Job(key, dir);
    j.dur = dur;
    const text = this.noSide.has(key) ? [] : subs.filter((s) => s.text); // (subtitles that stopped it once never cost the film)
    if (text.length) { j.aside = new SideSubs(dir, text); if (!j.aside.tracks.size) j.aside = null; }
    const out = j.out = fs.createWriteStream(j.file);
    out.writeHead = () => {};
    const end = j.end = (ok) => { if (j.done || j.err) return; if (ok) j.done = true; else { j.err = true; if (j.aside && !j.dropped) this.noSide.add(key); } j.last = Date.now(); j.tell(); try { if (over) over(j); } catch {} if (!ok) setTimeout(() => this.drop(j), 15000).unref(); };
    out.on('finish', () => end(true)); out.on('error', () => end(false)); out.on('close', () => end(false));
    out.on('drain', () => j.tell());
    this.jobs.set(key, j);
    try { make(out, { aside: j.aside, progress: (s) => { j.secs = s; j.tell(); } }); } catch (e) { out.destroy(); this.drop(j); throw e; }
    return j;
  }
  drop(j) {
    j.dropped = true;
    if (this.jobs.get(j.key) === j) this.jobs.delete(j.key);
    j.stop(); j.end(false); j.tell();
    setTimeout(() => fs.rm(j.dir, { recursive: true, force: true }, () => {}), 500).unref();
  }
  async reap(now = Date.now()) {
    for (const j of [...this.jobs.values()]) if (!j.readers && now - j.last > (!j.done ? ALONE : j.had ? AFTER : KEEP)) this.drop(j);
    if (!this.jobs.size || (await this.deps.media.room()) >= LEFT) return;
    // (Next to no room left: those nobody fetches first, then the one being made.)
    for (const j of [...this.jobs.values()].filter((x) => !x.readers)) this.drop(j);
    if ((await this.deps.media.room()) < LEFT) for (const j of [...this.jobs.values()].filter((x) => !x.done)) { log('A download being converted was stopped: the disk is full.'); this.drop(j); }
  }

  /**
   * Sends it from byte `at` (when `tag` says it's this very file, else from its beginning), and on as it's made. With
   * X-From and X-Tag the app knows where it is; a browser's own downloads get what they understand (Range, once it's whole).
   */
  async send(j, req, res, { at = 0, tag = '', headers = {} } = {}) {
    const own = tag === j.id, range = !own && /^bytes=(\d+)-$/.exec(String((req && req.headers.range) || '').trim());
    const mine = range && (!req.headers['if-range'] || req.headers['if-range'] === `"${j.id}"`);
    // (A browser going on with its own download: it has to be told how long the whole of it is, so that's waited for, some minutes.)
    if (mine && !j.done) { j.readers++; for (const t = Date.now(); !j.done && !j.err && !res.destroyed && Date.now() - t < 240e3;) await j.more(); j.readers--; j.last = Date.now(); }
    let from = own ? Math.min(Math.max(0, at), j.size) : 0, part = false;
    if (mine && j.done && +range[1] < j.size) { from = +range[1]; part = true; }
    const h = { ...headers, 'X-Tag': j.id, 'X-From': from, 'Accept-Ranges': 'bytes', ETag: `"${j.id}"`, ...(j.dur ? { 'X-Duration': Math.round(j.dur) } : {}) };
    if (j.done) Object.assign(h, { 'Content-Length': j.size - from }, part ? { 'Content-Range': `bytes ${from}-${j.size - 1}/${j.size}` } : {});
    j.readers++; j.last = Date.now();
    let fh = null;
    try {
      res.writeHead(part ? 206 : 200, h);
      if (res.flushHeaders) res.flushHeaders();
      fh = await fs.promises.open(j.file, 'r').catch(() => null);
      const buf = Buffer.allocUnsafe(1 << 18);
      for (let p = from; !res.destroyed;) {
        if (fh && p < j.size) {
          const { bytesRead: n } = await fh.read(buf, 0, Math.min(buf.length, j.size - p), p);
          if (!n) { await j.more(200); continue; }
          p += n; j.last = Date.now();
          if (res.destroyed) break; // (hung up during the read: its 'close' has been, and was waited for for ever, with the file kept for it)
          if (!res.write(Buffer.from(buf.subarray(0, n))) && !res.destroyed) await new Promise((ok) => { const f = () => { res.off('drain', f); res.off('close', f); ok(); }; res.on('drain', f); res.on('close', f); });
        } else if (j.done) { res.end(); j.had = Date.now(); break; }
        else if (j.err) { res.destroy(); break; } // (broken off: a normal end would pass for the whole film)
        else { if (!fh) fh = await fs.promises.open(j.file, 'r').catch(() => null); await j.more(); }
      }
    } catch { res.destroy(); } finally { j.readers--; j.last = Date.now(); if (fh) fh.close().catch(() => {}); }
  }
  stopAll() { for (const j of [...this.jobs.values()]) this.drop(j); }
}

module.exports = { Spool };
