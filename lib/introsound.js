'use strict';
/**
 * What a season's opening and closing titles sound like, and finding them in an episode while it's being watched (3.4.0).
 *
 * lib/intro.js finds them by reading several episodes beside the one being watched: three connections, so on accounts that
 * allow one or two nobody ever got a Skip intro, and elsewhere half a season was fetched again for every few episodes. But
 * an episode that's converted, or kept whole by the stream relay, or a file on this server, can be listened to without any
 * connection of its own. So: each such episode is listened to as it plays, well ahead of its viewer. The first one of a
 * season is only remembered; in the second what both have is found, and kept as that season's "print"; from then on a dozen
 * seconds of an opening are enough to know it, in this season and the next, in whichever copy is being watched.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Heard, cutPrint, findPrint, compareFingerprintsSoft } = require('./intro');

const MOST = 400;     // seasons remembered
const PRINTS = 3;     // openings kept for a season (they change half-way, or a special has its own)
const HEAD = 600, TAIL = 480, TAIL_FIRST = 200;
const wait = (ms) => new Promise((ok) => { const t = setTimeout(ok, ms); if (t.unref) t.unref(); });

const pack = (p) => p && { f: Buffer.from(p.frames.buffer, p.frames.byteOffset, p.frames.byteLength).toString('base64'), v: Buffer.from(p.valid).toString('base64'), start: p.start || 0 };
const unpack = (o) => {
  if (!o || !o.f) return null;
  const b = Buffer.from(o.f, 'base64'), frames = new Uint32Array(b.length >> 2);
  for (let i = 0; i < frames.length; i++) frames[i] = b.readUInt32LE(i * 4);
  return { hop: 0.1, offset: undefined, start: o.start || 0, frames, valid: new Uint8Array(Buffer.from(o.v || '', 'base64')), secs: frames.length * 0.1 };
};

/** Kept a file for each season, in the cache: lost, it's learnt again. */
class SeasonSounds {
  constructor(dir) { this.dir = dir; this.mem = new Map(); }
  _file(sid) { return path.join(this.dir, crypto.createHash('sha1').update(sid).digest('hex').slice(0, 24) + '.json'); }
  /** { intro: [print], credits: [print], off?: { intro }, last: { intro?: { k, l, dur, fp }, credits? } (the episode heard last that had nothing known in it) } */
  get(sid) {
    if (this.mem.has(sid)) return this.mem.get(sid);
    let d = null;
    try { d = JSON.parse(fs.readFileSync(this._file(sid), 'utf8')); } catch {}
    const un = (l) => (Array.isArray(l) ? l : []).map((x) => { const p = unpack(x); return p && p.frames.length >= 50 ? Object.assign(p, { n: x.n || 1, hand: !!x.hand }) : null; }).filter(Boolean);
    const s = { intro: un(d && d.intro), credits: un(d && d.credits), off: (d && d.off) || {}, last: {} };
    for (const kind of ['intro', 'credits']) { const x = d && d.last && d.last[kind], fp = x && unpack(x.fp); if (fp) s.last[kind] = { k: x.k, l: x.l || '', dur: x.dur || 0, fp }; }
    this.mem.set(sid, s);
    if (this.mem.size > 40) this.mem.delete(this.mem.keys().next().value);
    return s;
  }
  knows(sid, kind) { const s = this.get(sid); return s[kind].length > 0; }
  save(sid) {
    const s = this.get(sid), out = (l) => l.map((p) => ({ ...pack(p), n: p.n, ...(p.hand ? { hand: 1 } : {}) }));
    const d = { intro: out(s.intro), credits: out(s.credits), off: s.off, last: Object.fromEntries(Object.entries(s.last).map(([kind, x]) => [kind, { ...x, fp: pack(x.fp) }])) };
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const f = this._file(sid), part = f + '.part';
      fs.writeFileSync(part, JSON.stringify(d)); fs.renameSync(part, f);
      if (!(this._n = ((this._n || 0) + 1) % 20)) this._prune();
    } catch {} // (a full disk: what's in memory does for now)
  }
  _prune() {
    const l = fs.readdirSync(this.dir).map((n) => { const f = path.join(this.dir, n); try { return { f, at: fs.statSync(f).mtimeMs }; } catch { return null; } }).filter(Boolean).sort((a, b) => b.at - a.at);
    for (const x of l.slice(MOST)) fs.rmSync(x.f, { force: true });
  }
  /** One more that's known. hand: marked by a person: the only one from then on. */
  learn(sid, kind, print, { n = 2, hand = false } = {}) {
    if (!print) return;
    const s = this.get(sid);
    if (!hand && s.off[kind]) return;
    Object.assign(print, { n, hand });
    if (hand) { s[kind] = [print]; delete s.off[kind]; }
    else { s[kind] = s[kind].concat(print).sort((a, b) => (b.hand - a.hand) || b.n - a.n); while (s[kind].length > PRINTS) s[kind].splice(s[kind].length > 1 && s[kind][s[kind].length - 1] === print ? s[kind].length - 2 : s[kind].length - 1, 1); }
    this.save(sid);
  }
  /** Taken off by a person for the whole season: not found again either. */
  forget(sid, kind) { const s = this.get(sid); s[kind] = []; s.off[kind] = 1; delete s.last[kind]; this.save(sid); }
  rename(sid, to) { this.mem.delete(sid); this.mem.delete(to); try { if (!fs.existsSync(this._file(to))) fs.renameSync(this._file(sid), this._file(to)); } catch {} }
}

/**
 * The sound of a conversion, as its pieces are made. next(from, most): what there is of it from that second on, as a
 * fingerprint; null: nothing yet; false: there won't be any more.
 * pieces(): lib/media.js; ears: an IntroDetector.
 */
function fromPieces(pieces, ears) {
  let none = 0;
  return {
    /** How long it runs, once it's made to its end: on an account of one connection nobody had a look inside to say so. null: not yet; false: it won't be. */
    async length() {
      const p = await pieces();
      if (!p) return ++none > 4 ? false : null;
      none = 0;
      return p.ended ? p.segs[p.segs.length - 1].at + p.segs[p.segs.length - 1].d : null;
    },
    async next(from, most, till, least = 8) {
      const p = await pieces();
      if (!p) return ++none > 4 ? false : null;
      none = 0;
      let i = p.segs.findIndex((x) => x.at + x.d > from + 0.1);
      if (i < 0) return p.ended ? false : null;
      if (p.segs[i].at >= till) return false; // (begun further on: this part isn't made)
      // (With the piece before it, where there is one: what lies over the join is heard too.)
      if (i > 0) i--;
      const use = [];
      let secs = 0;
      for (let k = i; k < p.segs.length && p.segs[k].at < till && p.segs[k].at < from + most; k++) { use.push(p.segs[k]); secs += p.segs[k].d; }
      const end = use[use.length - 1].at + use[use.length - 1].d;
      if (end - from < least && !p.ended && end < till - 0.5) return null;
      return ears.fingerprint('concat:' + [p.init, ...use.map((x) => x.file)].filter(Boolean).join('|'), { start: 0, duration: secs + 1, at: use[0].at });
    },
  };
}
/**
 * The sound of a file that can be read anywhere (on this server, the relay's own copy, or over a connection that's to spare).
 * when(from): may that part be read now? part: it's only there as far as it has been fetched, and ends where that does.
 */
function fromFile(input, headers, ears, { when = () => true, part = false } = {}) {
  return {
    whole: true, fails: 0,
    async next(from, most, till) {
      const may = when(from);
      if (!may) return may === false ? false : null;
      const secs = (till - from < most + 15 ? till - from : most) + 1, fp = await ears.fingerprint(input, { start: Math.max(0, from - 1), duration: secs, headers }).catch((e) => { if (!part || ears.stopped) throw e; return null; });
      // (Not there yet, or hardly any more than before: in a while, and then less often.)
      if (part && (!fp || (fp.seconds < 7 && from - 1 + fp.seconds < till - 2))) { this.fails++; return this.fails < 200 ? null : false; }
      this.fails = 0;
      return fp.frames.length ? fp : false;
    },
  };
}

/**
 * Listens to one episode, its beginning and then its end, and tells what it finds as soon as it does.
 * o: { sounds (SeasonSounds), sid, near: other seasons' ids of the series, nearest first, k, l (its provider's list), dur, sure: that's the file's own length, runs(s): told when it's found out, source,
 *      found(kind, { start, end } | null (none of what's known is in it, all of it heard), { hand, other? }), alive() }
 * other: where the same thing is in the episode heard before it, which nobody could be told of then.
 */
async function listen(o) {
  const { sounds, sid, k, l = '', source } = o;
  let D = o.dur > 0 && Number.isFinite(o.dur) ? o.dur : 0;
  const heard = (o.heard = {}), began = Date.now();
  const gone = () => !!o.alive && !o.alive();
  const known = (kind) => {
    const own = sounds.get(sid);
    if (own[kind].length) return own[kind].map((p) => ({ p, own: true }));
    for (const x of o.near || []) { const s = sounds.get(x); if (!s.off[kind] && s[kind].length) return s[kind].map((p) => ({ p, own: false })); }
    return [];
  };
  // → 'found', 'none' (all of it heard), 'more' (it goes back further than what was heard), or 'gone' (nobody watches it any more)
  const hunt = async (kind, from, to, first) => {
    const h = heard[kind] = new Heard(from, to - from), intro = kind === 'intro', s = sounds.get(sid);
    const tell = (x, how = {}) => o.found(kind, { start: intro && x.start < 1 ? 0 : x.start, end: !intro && D - x.end < 2.5 ? D : D ? Math.min(D, x.end) : x.end }, how);
    let second = null;
    for (let at = from; at < to - 0.5;) {
      if (gone()) return 'gone';
      if (s.off[kind]) return 'none'; // (taken off for the season, before or just now)
      const fp = await source.next(at, intro && at === from ? 90 : 120, to, known(kind).length || s.last[kind] ? 8 : 60); // (nothing to find yet, only to remember: no hurry)
      if (fp === false) break;
      if (!fp) { await wait(o.every || Math.min(20e3, (Date.now() - began < 90e3 ? 2000 : 6000) * (1 + (source.fails || 0) / 4))); continue; }
      const was = h.to, open = h.add(fp).to < to - 0.5;
      if (h.to <= at + 0.05) break;
      at = h.to;
      const prints = known(kind);
      for (const { p, own } of prints) {
        const hit = await findPrint(p, h.view(Math.max(from, was - p.secs - 15)), { open });
        if (!hit || (intro && hit.start > to)) continue;
        if (own) { p.n++; sounds.save(sid); } else sounds.learn(sid, kind, { ...p }, { hand: p.hand });
        tell(hit, { hand: p.hand });
        return 'found';
      }
      // Nothing known, or another opening from here on: with the one before it. (A print made by hand stays the only one.)
      const last = s.last[kind];
      if (!last || last.k === k || prints.some((x) => x.p.hand)) continue;
      const c = (await compareFingerprintsSoft(last.fp, h.view(intro ? Math.max(from, was - 165) : from), { minLen: intro ? 15 : 12, maxLen: intro ? 150 : (to - from) * 0.9, topK: 2 }))
        .filter((x) => !(open && x.bEnd > h.to - 1.5) && x.ber < 0.28 && x.len < (to - from) * 0.9 && (intro || x.len >= 25 || to - x.bEnd < 60))[0]; // (not over yet: more of it first; all of it: the same file twice; a few bars of the music, minutes from the end: a scene)
      if (c && (!second || c.len > second.len)) second = c;
      // (A short one may be the jingle before it: looked on a little.)
      if (second && (second.len >= 25 || h.to > second.bEnd + 120)) break;
    }
    if (second) {
      if (first && second.bStart < from + 2) return 'more';
      const last = s.last[kind];
      sounds.learn(sid, kind, cutPrint(h.view(), second.bStart, second.bEnd));
      tell({ start: second.bStart, end: second.bEnd }, { other: { k: last.k, l: last.l, dur: last.dur, start: intro && second.aStart < 1 ? 0 : second.aStart, end: !intro && last.dur - second.aEnd < 2.5 ? last.dur : second.aEnd } });
      return 'found';
    }
    // Kept, for the next one to be compared with.
    if (!s.off[kind] && h.share(from, to) > 0.5) { s.last[kind] = { k, l, dur: D, fp: h.view() }; sounds.save(sid); }
    if (h.share(from, to) > 0.85 && known(kind).some((x) => x.p.hand)) o.found(kind, null, { hand: true });
    return 'none';
  };
  const intro = D ? Math.min(HEAD, Math.max(D * 0.5, Math.min(D, 60))) : HEAD;
  if (await hunt('intro', 0, intro) === 'gone') return 'gone';
  while (!o.sure && source.length) { // (only what the provider's list says)
    if (gone()) return 'gone';
    const n = await source.length();
    if (n === false) return 'gone';
    if (n) { D = n; if (o.runs) o.runs(D); break; }
    await wait(o.every || 6000);
  }
  if (!(D > 60)) return 'none';
  const from = Math.max(0, D - Math.min(TAIL, Math.max(D * 0.4, 60)));
  // (One that can be read anywhere: its last minutes first, the rest only when it goes back further than those.)
  const near = source.whole ? Math.max(from, D - TAIL_FIRST) : from;
  const end = await hunt('credits', near, D, near > from);
  return end === 'more' ? hunt('credits', from, D) : end;
}

module.exports = { SeasonSounds, fromPieces, fromFile, listen };
