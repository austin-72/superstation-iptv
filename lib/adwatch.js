'use strict';
// Commercials on the live channels this server passes on as pieces (lib/media.js, a conversion): looked for here, in the pieces
// themselves, which are made some seconds before a device shows them. So a break is known about as it begins on the screen, and
// on a PlayStation or a TV whose page can't see its own picture. Nothing more is asked of the provider for it.
// How a break is told from a programme: web/js/addetect.js, which the browser uses too, for the channels it plays by itself.
//
// And what was learned of each channel, by either: its logo, and how long its last breaks were (data/adbreaks.json).
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { JsonFile } = require('./store');
const { log } = require('./util');
const AdFinder = require('../web/js/addetect.js');

const FPS = 5, SIZE = AdFinder.W * AdFinder.H;
const KEEP = 400; // channels remembered: those watched last
const IDLE = 90e3; // looked for this long after the last device asked
const POINTS = 320; // of a logo that are kept: its strongest edges

// ------------------------------------------------------------------ a logo, as it's kept and sent
/** { c, i: [], x: [], y: [] } ⇄ { c, d: 'base64' }: four bytes a point (the place in two, the edge across and down). */
function pack(L) {
  let p = L.i.map((i, n) => [i, L.x[n], L.y[n]]);
  if (p.length > POINTS) p = p.sort((a, b) => Math.abs(b[1]) + Math.abs(b[2]) - Math.abs(a[1]) - Math.abs(a[2])).slice(0, POINTS).sort((a, b) => a[0] - b[0]);
  const b = Buffer.alloc(p.length * 4), lim = (v) => Math.max(-127, Math.min(127, Math.round(v / 2)));
  p.forEach(([i, x, y], n) => { b.writeUInt16LE(i, n * 4); b.writeInt8(lim(x), n * 4 + 2); b.writeInt8(lim(y), n * 4 + 3); });
  return { c: L.c, d: b.toString('base64') };
}
function unpack(o) {
  if (!o || !(o.c >= 0 && o.c <= 3) || typeof o.d !== 'string' || o.d.length > 4000) return null;
  const b = Buffer.from(o.d, 'base64'), L = { c: o.c | 0, i: [], x: [], y: [] };
  for (let n = 0; n + 4 <= b.length; n += 4) { const i = b.readUInt16LE(n); if (i < AdFinder.N) { L.i.push(i); L.x.push(b.readInt8(n + 2) * 2); L.y.push(b.readInt8(n + 3) * 2); } }
  return L.i.length >= 24 ? L : null;
}

class AdBook {
  constructor(dataDir, { now = Date.now } = {}) {
    this.now = now;
    this.f = new JsonFile(path.join(dataDir, 'adbreaks.json'), { ch: {} }, { delay: 20000, background: true });
    if (!this.f.data.ch || typeof this.f.data.ch !== 'object' || Array.isArray(this.f.data.ch)) this.f.data.ch = {};
  }
  /** What's known of a channel, as it's sent to a device: { logos: [{ c, d }], lens: [], sure }. */
  get(k) { const c = this.f.data.ch[k]; return c ? { logos: c.logos || [], lens: c.lens || [], sure: !!c.sure } : { logos: [], lens: [], sure: false }; }
  /** The same for a finder here. */
  known(k) { const c = this.get(k); return { logos: c.logos.map(unpack).filter(Boolean), lens: c.lens, sure: c.sure }; }
  /** From a finder here, or a device's: what it knows by now. */
  note(k, { logos, lens, sure }) {
    if (!k) return false;
    const l = (Array.isArray(logos) ? logos : []).slice(0, 8).filter((x) => unpack(x)).map((x) => ({ c: x.c | 0, d: x.d }));
    const c = this.f.data.ch[k] || (this.f.data.ch[k] = {});
    if (l.length) c.logos = l;
    if (Array.isArray(lens)) c.lens = lens.map(Number).filter((n) => n >= 20 && n <= 600).map((n) => Math.round(n)).slice(-12);
    c.sure = !!sure;
    c.at = this.now();
    const ks = Object.keys(this.f.data.ch);
    if (ks.length > KEEP + 20) ks.sort((a, b) => this.f.data.ch[a].at - this.f.data.ch[b].at).slice(0, ks.length - KEEP).forEach((x) => { delete this.f.data.ch[x]; });
    this.f.save();
    return true;
  }
}

// ------------------------------------------------------------------ one channel being looked at
/**
 * The pieces of one conversion, one after another, through a small ffmpeg: five little grey pictures a second, and every black or
 * silent moment (its own filters, at full speed). Times are the conversion's own: 0 is the start of the first piece seen here.
 */
class Run {
  constructor(w, s, k) {
    this.w = w; this.dir = s.dir; this.k = k; this.fmp4 = s.seg === 'fmp4'; this.sound = !s.noAudio;
    this.conns = new Map(); // connection → when it last asked
    this.pieces = new Map(); // number → { at, d }
    this.next = null; this.end = 0; this.done = false; this.fed = 0; this.startedAt = w.now(); this.brk = null; this.past = [];
    const had = w.left.get(k), known = w.book.known(k);
    this.finder = new AdFinder({ ...known, on: (e) => this._event(e) });
    // (The channel started over a moment ago — the provider dropped it, another device asked differently: a break goes on.)
    if (had && w.now() - had.at < 60e3 && had.brk) this.again = had;
    this.timer = setInterval(() => this._read(), 500);
    if (this.timer.unref) this.timer.unref();
    this._read();
  }

  /** The list as it is now: what's new in it goes to ffmpeg. */
  async _read() {
    if (this.busy || this.done) return;
    this.busy = true;
    try {
      const text = await fs.promises.readFile(path.join(this.dir, 'index.m3u8'), 'utf8').catch(() => '');
      const fresh = [];
      for (const m of text.matchAll(/#EXTINF:([\d.]+)[^\n]*\n(?:#[^\n]*\n)*(seg(\d+)\.(?:ts|m4s))/g)) {
        const n = Number(m[3]), d = Number(m[1]) || 0;
        if (this.pieces.has(n)) continue;
        // (Some went by unseen — a busy computer: the clock can't be right any more. From here on with another.)
        if (this.next !== null && n !== this.next) { this._stopProc(); this.finder.reset(); }
        this.pieces.set(n, { at: this.end, d }); this.end += d; this.next = n + 1;
        fresh.push([n, m[2]]);
      }
      for (const n of this.pieces.keys()) { if (this.pieces.size <= 120) break; this.pieces.delete(n); }
      for (const [n, file] of fresh) { if (this.done) break; await this._feed(n, file); }
    } catch (e) { this._fail(e); } finally { this.busy = false; }
  }
  async _feed(n, file) {
    const buf = await fs.promises.readFile(path.join(this.dir, file)).catch(() => null);
    if (!buf || this.done) return;
    if (!this.proc) {
      if (!this._start(this.pieces.get(n).at)) return;
      if (this.fmp4) { const init = await fs.promises.readFile(path.join(this.dir, 'init.mp4')).catch(() => null); if (init && this.proc) this.proc.stdin.write(init); }
    }
    const p = this.proc;
    if (p && !p.stdin.write(buf)) await new Promise((ok) => { const go = () => { p.stdin.off('drain', go); p.off('close', go); ok(); }; p.stdin.once('drain', go); p.once('close', go); });
    this.fed++;
  }

  _start(base) {
    if (this.fails >= 3) { this.stop(); return false; }
    const v = `[0:v:0]scale=${AdFinder.W}:${AdFinder.H}:flags=fast_bilinear,blackdetect=d=0.03:pix_th=0.10:pic_th=0.97,fps=${FPS},format=gray[v]`;
    const a = '[0:a:0]silencedetect=n=-45dB:d=0.12[a]';
    const args = ['-hide_banner', '-nostats', '-loglevel', 'info', '-threads', '2', '-skip_frame', 'noref', '-fflags', '+genpts+discardcorrupt', '-probesize', '1500000', '-analyzeduration', '1500000',
      '-f', this.fmp4 ? 'mp4' : 'mpegts', '-i', 'pipe:0', '-filter_complex', this.sound ? `${v};${a}` : v, '-map', '[v]', '-f', 'rawvideo', 'pipe:1', ...(this.sound ? ['-map', '[a]', '-f', 'null', '-'] : [])];
    const p = this.w.spawn(this.w.ffmpeg(), args, { stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc = p;
    try { require('os').setPriority(p.pid, 10); } catch {} // (what plays comes first)
    let parts = [], have = 0, frame = 0, err = '';
    p.stdin.on('error', () => {});
    p.stdout.on('data', (d) => {
      if (this.proc !== p) return;
      parts.push(d); have += d.length;
      if (have < SIZE) return;
      let b = parts.length === 1 ? parts[0] : Buffer.concat(parts);
      while (b.length >= SIZE) { this.at = base + frame++ / FPS; this.finder.look(b.subarray(0, SIZE), this.at); this._resume(); b = b.subarray(SIZE); }
      parts = b.length ? [b] : []; have = b.length;
    });
    p.stderr.on('data', (d) => {
      if (this.proc !== p) return;
      err = (err + d).slice(-3000);
      const end = err.lastIndexOf('\n');
      if (end < 0) return;
      for (const m of err.slice(0, end).matchAll(/black_start:\s*([\d.]+)|silence_start:\s*([\d.]+)/g)) this.finder.mark(base + Number(m[1] || m[2]), m[1] ? 'black' : 'silent');
      this.last = err.slice(0, end).split('\n').slice(-3).join(' '); err = err.slice(end + 1);
    });
    p.on('error', (e) => { if (this.proc === p) { this.proc = null; this._fail(e); } });
    p.on('close', () => {
      if (this.proc !== p) return;
      this.proc = null; this.fails = (this.fails || 0) + 1;
      // (No sound in it after all: without, the next time.)
      if (/matches no streams|does not contain any stream/i.test(this.last + err) && this.sound) this.sound = false;
      this.finder.reset();
    });
    return true;
  }
  /** The channel was in a break as it started over: it still is, if what's on now isn't the programme. */
  _resume() {
    const h = this.again;
    if (!h) return;
    if (this.finder.score > 0.42 || this.finder.brk) { this.again = null; return; }
    if (this.at < 1.5) return;
    this.again = null;
    this.finder.resume(this.at - 1.5 - (h.gone + (this.startedAt - h.at) / 1000), h.brk.len);
  }

  _event(e) {
    const was = this.brk;
    if (e.type === 'start') this.brk = { at: e.at, len: e.len };
    else if (e.type === 'end' || e.type === 'off') { if (was) this.past.push({ at: was.at, end: e.at }); if (this.past.length > 4) this.past.shift(); this.brk = null; }
    if (e.type !== 'start') this.w.keep(this.k, this.finder); // (also what was only watched, without a word)
    if (e.type === 'start' || was) this.w.tell(this, this.state());
  }
  /** As a device hears it. pieces: where the last ones begin, for it to work out what it's showing just now. */
  state(s) {
    const p = [...this.pieces].slice(-30).map(([n, x]) => [n, Math.round(x.at * 1000) / 1000]), o = { on: true, sid: s ? s.id : undefined, brk: this.brk, past: this.past.slice(-2), pieces: p, edge: this.end, known: !!this.finder.logos.length, sure: this.finder.sure };
    const q = s && s.at !== undefined && this.pieces.get(s.at);
    if (q) o.got = q.at + q.d; // (the end of the last piece it has fetched)
    return o;
  }
  _stopProc() { const p = this.proc; this.proc = null; if (p) { try { p.stdin.destroy(); } catch {} try { p.kill('SIGKILL'); } catch {} } }
  _fail(e) { this.fails = (this.fails || 0) + 1; if (this.fails === 3) log(`Commercials: this channel can’t be looked at here (${String((e && e.message) || e).slice(0, 120)}).`); this._stopProc(); }
  stop() {
    if (this.done) return;
    this.done = true; clearInterval(this.timer); this._stopProc();
    this.w.runs.delete(this.dir);
    this.w.left.set(this.k, { at: this.w.now(), brk: this.brk, gone: this.brk ? (this.at || 0) - this.brk.at : 0 });
    if (this.w.left.size > 50) this.w.left.delete(this.w.left.keys().next().value);
    this.w.keep(this.k, this.finder);
  }
}

class AdWatch {
  /** deps: { dataDir, sessions() → the conversions (lib/media.js), ffmpeg() → its program, tell(conn, message) } */
  constructor({ dataDir, sessions, ffmpeg, tell = () => {}, max = 0, spawn: sp = spawn, now = Date.now }) {
    this.sessions = sessions; this.ffmpeg = ffmpeg; this.send = tell; this.spawn = sp; this.now = now;
    this.max = max || Math.max(1, Math.min(6, Math.floor(require('os').cpus().length / 3)));
    this.book = new AdBook(dataDir, { now });
    this.runs = new Map(); // a conversion's folder → Run (devices that share a conversion share it)
    this.left = new Map(); // channel → how it was when the last one ended
    this.timer = setInterval(() => this.sweep(), 15e3);
    if (this.timer.unref) this.timer.unref();
  }
  /** A device shows this conversion of this channel, and wants to know. → its state, or { on: false }. */
  watch(sid, k, conn) {
    const s = this.sessions().get(sid);
    if (!s || !s.live || s.exited || !this.ffmpeg()) return { on: false };
    let r = this.runs.get(s.dir);
    if (!r) {
      if (this.runs.size >= this.max) return { on: false, full: true };
      r = new Run(this, s, k); this.runs.set(s.dir, r);
    }
    if (r.fails >= 3) return { on: false };
    r.askedAt = this.now();
    if (conn) r.conns.set(conn, this.now());
    return r.state(s);
  }
  tell(r, state) { for (const [c, at] of r.conns) { if (this.now() - at > IDLE) r.conns.delete(c); else this.send(c, state); } }
  keep(k, f) { const l = f.logos.filter((x) => x.good); if (l.length) this.book.note(k, { logos: l.map(pack), lens: f.lens, sure: f.sure }); }
  sweep() {
    const dirs = new Set([...this.sessions().values()].filter((s) => !s.exited).map((s) => s.dir));
    for (const r of [...this.runs.values()]) if (!dirs.has(r.dir) || this.now() - r.askedAt > IDLE) r.stop();
  }
  close() { clearInterval(this.timer); for (const r of [...this.runs.values()]) r.stop(); }
}

module.exports = { AdWatch, AdBook, pack, unpack };
