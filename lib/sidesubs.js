'use strict';
/**
 * A film's own subtitles, copied aside by the conversion that is playing it (3.4.0).
 *
 * They were read by an ffmpeg of their own, over a connection of its own — so on an account that allows one connection
 * they never could be: the player listed them, and said no to each. The conversion reads the whole file anyway: it now
 * writes them into one small Matroska file next to the pieces, which is read here as it grows. Text ones are given as
 * lib/textsubs.js gives them, picture ones as lib/picsubs.js does, so the player doesn't know the difference. They begin
 * where the conversion does; a jump makes another one, with its own.
 */
const fs = require('fs');
const path = require('path');
const { MkvReader, packetFlags, picKind } = require('./picsubs');

const PIECE = 4 << 20, MOST = 60; // (bytes read at a time; tracks)
const WORDS = /^(?:subrip|srt|ass|ssa|mov_text|webvtt|text|microdvd|subviewer1?|sami|stl|realtext|mpl2|jacosub|pjs|vplayer)$/; // (what every ffmpeg reads: one it can't would stop the conversion)

class SideSubs {
  /** tracks: the file's, as probed ([{ i, codec, text, pic }]). */
  constructor(dir, tracks, offset = 0) {
    this.dir = dir; this.file = path.join(dir, 'subs.mkv'); this.offset = offset;
    this.tracks = new Map(); // subtitle stream number → { text, list: [[start, end, words, place]…] } or { kind, priv, idx, size }
    this.byNum = {}; // number in our file → subtitle stream number
    for (const t of tracks.filter((x) => (x.text ? WORDS.test(x.codec) : x.pic)).slice(0, MOST)) {
      this.byNum[this.tracks.size + 1] = t.i;
      this.tracks.set(t.i, t.text ? { text: true, list: [] } : { kind: picKind(t.codec), priv: '', idx: [], size: 0 });
    }
    this.pos = 0; this.over = false;
    this.reader = new MkvReader({ onTrack: (tr) => { const t = this._of(tr.num); if (t && tr.priv && t.kind === 'vobsub') t.priv = tr.priv.toString('latin1').slice(0, 4000); }, onPacket: (p) => this._packet(p) });
  }
  _of(num) { return this.tracks.get(this.byNum[num]); }
  /** What's added to the conversion. from: where its clock is 0 in the film (s). Nothing waits for a track that says little. */
  args(from) {
    const ids = [...this.tracks.keys()];
    return [...ids.flatMap((i) => ['-map', `0:s:${i}`]), ...ids.flatMap((i, n) => [`-c:s:${n}`, this.tracks.get(i).text ? 'srt' : 'copy']),
      ...(from ? ['-output_ts_offset', String(from)] : []), '-avoid_negative_ts', 'disabled', '-max_interleave_delta', '1000', '-flush_packets', '1', '-f', 'matroska', this.file];
  }
  _packet(p) {
    const t = this._of(p.track);
    if (!t || !p.data.length || !(p.t >= 0)) return;
    if (!t.text) {
      const i = this.byNum[p.track];
      try { fs.appendFileSync(this._bin(i), p.data); } catch { return; }
      t.idx.push([Math.round(p.t * 1000) / 1000, Math.round(p.d * 1000) / 1000, t.size, p.data.length, packetFlags(t.kind, p.data)]);
      t.size += p.data.length;
      return;
    }
    const c = require('./textsubs').TextSubs.line(p.t, p.t + p.d, p.data.toString('utf8'));
    if (c) t.list.push(c);
  }
  /** Packets of a picture track, as its index lists them. */
  read(i, off, len) {
    const t = this.tracks.get(i), end = Math.min(off + len, t.size);
    if (end <= off) return Buffer.alloc(0);
    let fd;
    try { fd = fs.openSync(this._bin(i), 'r'); } catch { return null; }
    try { const b = Buffer.alloc(end - off); fs.readSync(fd, b, 0, b.length, off); return b; } finally { fs.closeSync(fd); }
  }
  _bin(i) { return path.join(this.dir, `pics-${i}.bin`); }
  /** Reads what the conversion has written since, some megabytes at a time (the pictures of a whole film would hold the server up). ended: it has ended. */
  poll(ended = false) {
    if (this.over) return;
    let fd;
    try { fd = fs.openSync(this.file, 'r'); } catch { if (ended) this.over = true; return; }
    try {
      const b = Buffer.alloc(Math.min(PIECE, Math.max(0, fs.fstatSync(fd).size - this.pos) + 1)), n = fs.readSync(fd, b, 0, b.length, this.pos);
      if (n) { this.pos += n; this.reader.push(b.subarray(0, n)); }
      if (n === b.length) return; // (there's more)
    } catch { ended = true; } finally { fs.closeSync(fd); }
    if (ended) { this.reader.end(); this.over = true; }
  }
}

module.exports = { SideSubs };
