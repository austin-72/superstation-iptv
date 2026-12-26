'use strict';
const fs = require('fs');
const path = require('path');
const { normName, SERVICE_PLUS, log, readText } = require('./util');
const { readGuideSync, readGuideAsync } = require('./guidefile');

/**
 * One channel's listings made safe for the lookups below (which halve the list by end time, so they need it sorted
 * with no overlaps): sorted by start, a programme cut short where the next one starts, a second one in the same slot
 * dropped, one without a sensible end given half an hour. (A long block with shorter programmes inside it made
 * "on now" come up empty.) A list that is fine already is returned as it is.
 */
function tidy(list) {
  if (!Array.isArray(list)) return [];
  let ok = !list.length || list[0].e > list[0].s;
  for (let i = 1; ok && i < list.length; i++) ok = list[i].s >= list[i - 1].e && list[i].e > list[i].s;
  if (ok) return list;
  const out = [];
  for (let p of [...list].sort((a, b) => a.s - b.s)) {
    if (!(p.e > p.s)) p = { ...p, e: p.s + 30 * 60e3 };
    const prev = out[out.length - 1];
    if (prev && p.s < prev.e) {
      if (p.s <= prev.s) continue;
      out[out.length - 1] = { ...prev, e: p.s };
    }
    out.push(p);
  }
  return out;
}

/**
 * A guide's JSON text in pieces of about a megabyte: the same text as JSON.stringify(data), which for a huge guide
 * held the whole server up while it ran and could pass the longest string there can be ("Invalid string length").
 */
function* jsonPieces(data) {
  let out = '{', first = true;
  for (const [k, v] of Object.entries(data)) {
    const key = (first ? '' : ',') + JSON.stringify(k) + ':';
    if (v && typeof v === 'object' && !Array.isArray(v) && typeof v.toJSON !== 'function') {
      out += key + '{'; first = false;
      let f = true;
      for (const [k2, v2] of Object.entries(v)) {
        const s = JSON.stringify(v2);
        if (s === undefined) continue;
        out += (f ? '' : ',') + JSON.stringify(k2) + ':' + s; f = false;
        if (out.length > 1 << 20) { yield out; out = ''; }
      }
      out += '}';
    } else {
      const s = JSON.stringify(v);
      if (s === undefined) continue;
      out += key + s; first = false;
    }
  }
  yield out + '}';
}

/** Writes a guide's file a piece at a time, letting requests through in between. */
async function writeJson(file, data) {
  const fh = await fs.promises.open(file, 'w');
  try {
    for (const piece of jsonPieces(data)) {
      const b = Buffer.from(piece);
      for (let o = 0; o < b.length;) o += (await fh.write(b, o)).bytesWritten;
    }
  } finally { await fh.close(); }
}

/**
 * A guide's channels as rebuild() indexes them: id, details, id in small letters, names as keys. Worked out once for
 * each guide as it comes in (its channels stay the same object while it's kept): the index is made again whenever any
 * guide changes, and that was most of the time it took.
 */
const KEYS = new WeakMap();
function* keysOf(channels) {
  if (!channels) return [];
  let r = KEYS.get(channels);
  if (!r) {
    r = [];
    for (const cid of Object.keys(channels)) {
      const info = channels[cid];
      r.push({ cid, info, lc: cid.toLowerCase(), ks: [...new Set([...(info.names || []), cid.replace(/\.[a-z]{2,3}$/i, '')].map(nameKey).filter(Boolean))], ls: [...new Set((info.names || []).map(looseName).filter(Boolean))], fs: country(cid) ? farKeys((info.names || [])[0]).map((k) => k + '.' + country(cid)) : [] });
      if ((r.length & 511) === 0) yield;
    }
    KEYS.set(channels, r);
  }
  return r;
}

/**
 * Two guides' listings for one channel as one: the first one's, and what the second has where the first has nothing.
 * (a is sorted by start: the first one ending after p starts is found by halving — not a full scan per programme, which
 * made merging big guides very slow.)
 */
function mergeLists(a, b) {
  const merged = [...a];
  for (const p of b) {
    let lo = 0, hi = a.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (a[mid].e <= p.s) lo = mid + 1; else hi = mid; }
    let clash = false;
    for (let j = lo; j < a.length && a[j].s < p.e; j++) if (a[j].e > p.s) { clash = true; break; }
    if (!clash) merged.push(p);
  }
  return merged.sort((x, y) => x.s - y.s);
}

/**
 * A name as it's compared, kept. (3.0.9: each guide that comes in has every channel of every guide indexed by its names
 * again, then every channel of the lists linked again: some 150,000 names, the same ones each time, worked out in one
 * go that held the server up.)
 */
const plainNames = new Map();
function plainName(s) {
  s = String(s || '');
  let v = plainNames.get(s);
  if (v === undefined) { if (plainNames.size >= 300000) plainNames.clear(); v = nameKey(s); plainNames.set(s, v); }
  return v;
}

/**
 * A name's letters and numbers. A plus that makes it another channel stays: "+1" for the same one an hour behind, and the
 * services with one in their name. (3.0.12: "ITV +1" got the listings of "ITV 1", an hour out all day, "ESPN+ 2" those
 * of "ESPN 2" and "Discovery+" the Discovery Channel's. Not "CANAL+1", whose plus is its name's.)
 */
const BEHIND = /[^\s+](?:\s*\+|\s+\+\s+)([12])\W*(?:(?:[fuq]?hd|sd|4k|hevc)\W*)*$/i;
const OWN_PLUS = /\b(?:canal|cin[eé]|plan[eè]te)\s*\+/i;
function nameKey(s) {
  s = String(s || '');
  if (!s.includes('+')) return normName(s);
  const m = !OWN_PLUS.test(s) && BEHIND.exec(s);
  return m ? normName(s) + '+' + m[1] : normName(s.replace(SERVICE_PLUS, '$1 plus '));
}

/**
 * A channel's name without what only says how it's sent, or that it's the eastern feed (a US channel's usual one), when
 * it has any of that; else ''. (3.0.10: "Discovery Channel RAW", "TNT 60FPS" and "TBS East" had no listings with
 * "Discovery Channel", "TNT" and "TBS" in the guide, nor "HBO" with "HBO East". Never the western feed: three hours off.)
 */
const EXTRAS = /\b(?:raw|vip|(?:50|60) ?fps|hdr(?:10)?|dolby(?: vision)?|h\.26[45]|east(?:ern)?(?: feed)?|low|lq|hq|q[hs]d|8k|\d{3,4}[pi]|x26[45])\b|\(\s*(?:e|et|east|us|usa|uk|ca|fr)\s*\)/gi;
const looseNames = new Map();
function looseName(s) {
  s = String(s || '');
  let v = looseNames.get(s);
  if (v === undefined) {
    const t = s.replace(EXTRAS, ' ');
    if (looseNames.size >= 300000) looseNames.clear();
    looseNames.set(s, (v = t === s ? '' : nameKey(t)));
  }
  return v;
}

/** The country a channel's id ends in ("BBC1.uk", "BBCOne.uk@HD"), or ''. */
const country = (id) => { const m = /\.([a-z]{2})(?:@|$)/i.exec(id); return m ? m[1].toLowerCase().replace('gb', 'uk') : ''; };

/**
 * A name for the ways of writing it that the two above tell apart: "&", "et" and "and" left out, "+" and "plus" the same,
 * "One" and "1", a "The" in front — then with "TV" or "Channel" at its end or without ("~": the guide's has it), then without
 * the s or e its words end in ("s:"). (3.0.12: "Discovery", "BBC 1", "beIN Sport 1", "Science & Vie" and "Canal+ Sport"
 * had no listings with "Discovery Channel", "BBC One", "beIN Sports 1", "Science et Vie TV" and "Canal Plus Sport" in the
 * guide.) Only used between two of the same country, and when it can only be one channel: see resolve.
 */
const DIGITS = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' };
const farNames = new Map();
function farKeys(s, asked) {
  s = String(s || '');
  const id = (asked ? '?' : '') + s;
  let v = farNames.get(id);
  if (v) return v;
  const m = !OWN_PLUS.test(s) && BEHIND.exec(s), late = m ? '+' + m[1] : '';
  const words = s.replace(EXTRAS, ' ').replace(/\+/g, m ? ' ' : ' plus ').replace(/(\p{L})(?=\d)/gu, '$1 ').split(/[^\p{L}\p{N}]+/u).map(normName).filter((w) => w && w !== 'et' && w !== 'and').map((w) => DIGITS[w] || w);
  if (words[0] === 'the' && words.length > 1) words.shift();
  const all = words.join(''), last = words.length > 1 && /^(?:tv|channel)$/.test(words[words.length - 1]);
  v = [];
  if (all.length >= 3) {
    v.push(all + late);
    const base = last ? words.slice(0, -1).join('') : all;
    // (Not "Sports" for "Sports TV", "Kids" for "Kids Channel": any channel's.)
    if (base.length >= 3 && (last || asked) && !COMMON.has(base)) v.push(base + (asked && last ? '' : '~') + late);
    v.push('s:' + words.map((w) => (w.length > 3 ? w.replace(/(?:es|e|s)$/, '') : w)).join('') + late);
  }
  if (farNames.size >= 300000) farNames.clear();
  farNames.set(id, v);
  return v;
}

/** Words a hundred channels have: sharing one says nothing. */
const COMMON = new Set('tv channel sport sports new news live cinema movie movies film films kids music plus the and one two hd world'.split(' '));
/** (And these say where a channel is for, not which it is: "E! Canada". As wordsIn leaves them.) */
const PLACES = new Set('vip usa canada america europ asia africa international franc deutschland germany italia italy polska australia india brasil mexico'.split(' '));
const wordsKept = new Map(); // (kept like the names above: asked for the same ones each time the channels are linked)
const nameWords = (s) => { let v = wordsKept.get(s); if (!v) { if (wordsKept.size >= 300000) wordsKept.clear(); wordsKept.set(s, (v = wordsIn(s))); } return v; };
const wordsIn = (s) => (String(s || '') + ' ' + String(s || '').replace(/([a-z])(?=[A-Z])/g, '$1 ')).split(/[^\p{L}\p{N}]+/u).map(normName).filter((w) => w.length >= 3 && !COMMON.has(w) && !/^\d+$/.test(w)).map((w) => (w.length > 4 ? w.replace(/(?:es|e|s)$/, '') : w));
/** Could two names be one channel's? A word in common, or one inside the other: said of too many rather than too few. */
const akin = (a, b) => { const x = plainName(a), y = plainName(b); return (x.length >= 3 && y.length >= 3 && (x.includes(y) || y.includes(x))) || nameWords(a).some((w) => y.includes(w)) || nameWords(b).some((w) => x.includes(w)); };

/** A block that only says nothing is known. */
const FILLER = /^\W*(?:no (?:programme?|program|event|guide|epg|tv|listings?)?\s*(?:information|info|data|details|listings?|available)(?: (?:available|yet|found))?|to be (?:announced|advised|determined|confirmed)|tb[acd]|(?:programme?|program) information (?:not |un)available|not available|n\/a|unknown(?: programme?)?|untitled|aucune information|pas d.information)\W*$/i;
const filler = (p) => FILLER.test(p.t || '');
/** Those in a channel's listings, or null. (Looked at once for each list: the index is made again whenever any guide changes.) */
const FILLS = new WeakMap();
const fillersOf = (list) => { let r = FILLS.get(list); if (r === undefined) { r = list.filter(filler); FILLS.set(list, (r = r.length ? new Set(r) : null)); } return r; };

/** The first in a list (tidy: sorted, no overlaps) that runs into s–e, or -1. */
const runsInto = (list, s, e) => { let lo = 0, hi = list.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid].e <= s) lo = mid + 1; else hi = mid; } return lo < list.length && list[lo].s < e ? lo : -1; };
/** A channel's listings without the filler blocks another guide has a programme for (one that fits between the rest). */
function unfilled(list, fill, other, fill2) {
  const real = list.filter((p) => !fill.has(p));
  return list.filter((p) => {
    if (!fill.has(p)) return true;
    for (let i = runsInto(other, p.s, p.e); i >= 0 && i < other.length && other[i].s < p.e; i++) if (!(fill2 && fill2.has(other[i])) && runsInto(real, other[i].s, other[i].e) < 0) return false;
    return true;
  });
}

/**
 * Several guides' listings for a channel as one, the first guide winning. (3.0.10: "No information" and "To be announced"
 * fill a guide's gaps, not another guide's programmes: a first guide with one such block for the whole day kept the day's
 * listings of the next one out.)
 */
function joinLists(ls) {
  let all = ls[0], had = fillersOf(all);
  for (let i = 1; i < ls.length; i++) {
    const fills = fillersOf(ls[i]);
    if (had) all = unfilled(all, had, ls[i], fills);
    all = mergeLists(all, ls[i]);
    if (fills) had = had ? new Set([...had, ...fills]) : fills;
  }
  return all;
}

/** Has a guide run out: its last programme over? */
const ranOut = (src, now) => src.until > 0 && src.until < now;

/** Programmes in a guide (all channels). */
const countProgs = (progs) => { let n = 0; for (const cid in progs) n += (progs[cid] || []).length; return n; };
const TRUNCATED = Symbol.for('biptv.guideTruncated'); // set by lib/xmltv.js on a guide whose download stopped early

/**
 * Holds parsed guide data for every EPG source (one JSON file per source on disk)
 * and a merged index used to look up programmes by EPG channel id.
 *
 * Guides cover far more channels than the lists have (dozens of guides, millions of programmes, gigabytes in memory).
 * So only the programmes of channels the catalogue actually uses are kept in memory (`useOnly`, remembered in
 * keep.json for the next start); the files on disk keep everything, and a channel that becomes used later is read
 * back from them. The channel names stay for all, so new channels can still be linked.
 */
class Epg {
  /**
   * background: the saved guides are read once load() is called, a little at a time (the server answers meanwhile;
   * `ready` resolves when they're all in). Otherwise (tests) they're read straight away.
   */
  constructor(dir, { offsets, background = false } = {}) {
    this.dir = dir;
    // Per guide: hours to add to every programme time (a guide whose times are off). Applied as the guide is read.
    // (A copy: the server hands in its saved settings' own object, which it changes in place when an offset is set,
    // so setOffsets then saw no difference and the new offset only took effect after a restart.)
    this.offsets = { ...(offsets || {}) };
    fs.mkdirSync(dir, { recursive: true });
    this.sources = new Map();
    this._writes = new Map(); // guide id → its file being written
    this.order = [];
    this.onChange = () => {};
    this.keep = null; // Set of channel ids whose programmes are kept in memory (null: all)
    this.background = background;
    this._joined = new Map(); // channel id → [its listings from every guide as one, …the guides' own they were made from]
    this._making = null; // the index being made in slices (see rebuildLater)
    this.madeAt = 0; // when that was last done (server.js busyDoing)
    this.virtual = new Map(); // listings made here, not read from a guide: event channels ("ev:<key>", lib/events.js)
    try { const k = JSON.parse(readText(path.join(dir, 'keep.json'))); if (Array.isArray(k)) this.keep = new Set(k); } catch {}
    this._touched = new Set(); // guides given new listings (or removed) while the saved ones were still being read
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'keep.json');
    if (!background) {
      for (const f of files) {
        try { this.sources.set(path.basename(f, '.json'), this._readFile(f, readGuideSync(fs.readFileSync(path.join(dir, f)), this._want()))); } catch (e) { console.warn(`Skipping unreadable guide cache ${f}: ${e.message}`); }
      }
      this.loaded = true;
      this.rebuild();
      this.ready = Promise.resolve();
      return;
    }
    this.loaded = false;
    this.rebuild(true);
    // (Started by load(): the server puts its catalogue in place first, then reads these.)
    this._files = files;
    this.ready = new Promise((r) => { this._go = r; }).then(() => this._loadAll(this._files));
  }
  /** Starts reading the saved guides (background mode); `ready` resolves when they're in. */
  load() { if (this._go) { this._go(); this._go = null; } return this.ready; }

  /** Which channels' programmes to turn into objects while reading a guide's file (null: all). */
  _want() { const keep = this.keep; return keep ? (cid) => keep.has(cid) : null; }
  /** A guide as read from its file (only the wanted channels' programmes in it) → as kept in memory. */
  _readFile(f, data) { return this._trim(data, path.basename(f, '.json'), false, true); }

  /** The saved guides, one after another in the background; the index once, when they're all in. */
  async _loadAll(files) {
    const t0 = Date.now();
    let bytes = 0, n = 0;
    // (The next one is read from the disk while this one is made into listings.)
    const read = (f) => { const r = f ? fs.promises.readFile(path.join(this.dir, f)) : Promise.resolve(null); r.catch(() => {}); return r; };
    let ahead = read(files[0]);
    for (const [i, f] of files.entries()) {
      const sid = path.basename(f, '.json'), mine = ahead;
      ahead = read(files[i + 1]);
      try {
        const buf = await mine;
        bytes += buf.length;
        const data = await readGuideAsync(buf, this._want());
        // (New listings arrived for it meanwhile, or it was removed: those stand, not the older file.)
        if (!this._touched.has(sid)) { this.sources.set(sid, this._readFile(f, data)); n++; }
      } catch (e) {
        console.warn(`Skipping unreadable guide cache ${f}: ${e.message}`);
      }
    }
    this.loaded = true;
    this._touched.clear();
    await this.rebuildLater();
    if (n) log(`Guides: ${n} read in ${((Date.now() - t0) / 1000).toFixed(1)} s (${Math.round(bytes / 1048576)} MB)`);
    // (A catalogue that asked for other channels meanwhile: now.)
    if (this._pendingUse) { const ids = this._pendingUse; this._pendingUse = null; await this.useOnly(ids); }
  }

  /** A source as kept in memory: every channel, every channel id that has programmes, the needed programmes. */
  _trim(data, sid, inMemory, fromFile) {
    const progs = data.programmes || {};
    const ids = data.ids || Object.keys(progs);
    // The whole guide's count, also once most of it is out of memory. (Read from a file by lib/guidefile.js: counted
    // there, and only the wanted channels' programmes are in it.)
    const count = inMemory || fromFile ? data.count : countProgs(progs);
    // When its listings end, by the channels at hand: a guide that stopped being made is over (rebuild).
    let until = inMemory ? data.until || 0 : 0;
    if (!inMemory) for (const cid in progs) { const l = progs[cid]; if (l && l.length) until = Math.max(until, l[l.length - 1].e || 0); }
    // (An offset only copies the programmes kept in memory; the file on disk keeps the guide's own times.
    // A source already in memory has its offset applied: only dropping channels then.)
    const want = (Number(this.offsets[sid]) || 0) * 3600e3;
    const off = inMemory ? 0 : want;
    // (Read from a guide: tidied once here. Already in memory: tidy already.)
    const shifted = (list) => { if (!inMemory) list = tidy(list); return off ? list.map((p) => ({ ...p, s: p.s + off, e: p.e + off })) : list; };
    if (!this.keep) { if (inMemory) return { channels: data.channels || {}, programmes: progs, ids, count, until }; const all = {}; for (const cid of Object.keys(progs)) all[cid] = shifted(progs[cid]); return { channels: data.channels || {}, programmes: all, ids, count, until }; }
    const kept = {};
    for (const cid of Object.keys(progs)) if (this.keep.has(cid)) kept[cid] = shifted(progs[cid]);
    return { channels: data.channels || {}, programmes: kept, ids, count, until };
  }

  /**
   * A guide read again from its file. Waits for the guide's new listings still being written (reading the file before
   * that brought the older listings back), and leaves alone a guide that got new listings while it was being read.
   */
  async _reread(sid, only = null) {
    if (this._writes.has(sid)) await this._writes.get(sid);
    const before = this.sources.get(sid);
    if (!before) return;
    // (3.0.10: only — just these channels' listings, beside the ones in memory already. One channel newly linked by a
    // build had every guide's listings read and made again, all of them: 20 s of work and as much memory again.)
    if (only && !(before.ids || []).some((cid) => only.has(cid))) return;
    try {
      const buf = await fs.promises.readFile(path.join(this.dir, sid + '.json'));
      const data = await readGuideAsync(buf, only ? (cid) => only.has(cid) : this._want());
      if (this.sources.get(sid) !== before || this._writes.has(sid)) return;
      const src = this._trim(data, sid, false, true);
      this.sources.set(sid, only ? { ...before, programmes: { ...before.programmes, ...src.programmes } } : src);
    } catch {}
  }

  /** New guide offsets (hours by guide id): the guides whose offset changed are read again from disk. */
  setOffsets(map) {
    const next = { ...(map || {}) };
    const changed = [...this.sources.keys()].filter((sid) => (Number(next[sid]) || 0) !== (Number(this.offsets[sid]) || 0));
    this.offsets = next;
    if (!changed.length) return Promise.resolve(false);
    return (async () => {
      for (const sid of changed) {
        await new Promise((r) => setImmediate(r));
        await this._reread(sid);
      }
      await this.rebuildLater();
      return true;
    })();
  }

  /**
   * The channel ids the catalogue links to. Programmes of other channels are dropped from memory; ones that are now
   * needed but were dropped are read back from disk (one guide at a time, letting requests through in between).
   */
  useOnly(ids) {
    // (Still reading the saved guides: a catalogue linked to half of them would drop the rest's channels. Afterwards.)
    // (3.0.10: nor while the first index of them is being made: nothing in it yet, so nothing seemed to be missing — the
    // channels a build had just linked stayed without listings until their guide was next fetched.)
    if (this.loaded === false || !this._whole) { this._pendingUse = new Set(ids); return this.ready.then(() => false); }
    this._pendingUse = null; // (an older catalogue's, asked while they were being read)
    const next = new Set(ids);
    const lacking = this.keep ? new Set([...next].filter((id) => !this.keep.has(id) && this.idx.withProgs.has(id))) : new Set();
    const missing = lacking.size > 0;
    // (The same channels, not just as many: one swapped for a channel without listings kept the old one's programmes
    // in memory, and in keep.json.)
    if (this.keep && !missing && this.keep.size === next.size && [...next].every((id) => this.keep.has(id))) return Promise.resolve(false);
    // (Waits before taking the new set: taken first, the call after the wait found nothing missing and read nothing back —
    // the guides the running reload had already read again stayed without the newly linked channels' programmes.)
    if (missing && this._reloading) return this._reloading.then(() => this.useOnly(next));
    this.keep = next;
    // (In the background, each after the one before, and only in place once whole: half a megabyte written straight away
    // after nearly every build held the server up on a slow disk, and cut short it had every guide read whole next time.)
    const f = path.join(this.dir, 'keep.json');
    const saved = this._keepSaved = (this._keepSaved || Promise.resolve()).then(() => (this.keep === next ? fs.promises.writeFile(f + '.tmp', JSON.stringify([...next])).then(() => fs.promises.rename(f + '.tmp', f).catch(() => fs.promises.copyFile(f + '.tmp', f))) : null)).catch(() => {});
    if (!missing) {
      for (const [sid, src] of this.sources) this.sources.set(sid, this._trim(src, sid, true));
      // (Only programmes go: the index without them, not made again whole — that's what a build of the catalogue ended
      // with whenever one channel left it, a quarter of a second with nobody answered. A new object: others go by it.)
      const programmes = new Map();
      for (const [cid, list] of this.idx.programmes) if (next.has(cid)) programmes.set(cid, list);
      this.idx = { ...this.idx, programmes };
      for (const cid of [...this._joined.keys()]) if (!next.has(cid)) this._joined.delete(cid);
      return saved.then(() => true);
    }
    const files = [...this.sources.keys()];
    this._reloading = (async () => {
      for (const sid of files) {
        await new Promise((r) => setImmediate(r));
        await this._reread(sid, lacking);
        const src = this.sources.get(sid);
        if (src) this.sources.set(sid, this._trim(src, sid, true)); // (and without the ones no longer used)
      }
      await this.rebuildLater();
      if (this.onRead) this.onRead(); // (channels' listings that weren't in memory are now: server.js, their categories)
    })().finally(() => { this._reloading = null; });
    return this._reloading;
  }

  setOrder(ids) {
    // (Asked after every guide of a burst: the same order again isn't a reason to build the whole index again.)
    if (Array.isArray(this.order) && Array.isArray(ids) && this.order.length === ids.length && this.order.every((x, i) => x === ids[i])) return;
    this.order = ids;
    this._changed();
  }

  /**
   * A guide's new listings. soon: written to disk in the background and the index rebuilt a moment later, once for a
   * whole burst (a list with dozens of guides refreshes them one after another; rebuilding after each one, then
   * linking every channel again, kept the server busy for minutes).
   */
  setSource(id, data, { soon = false } = {}) {
    const file = path.join(this.dir, id + '.json'), tmp = file + '.tmp';
    // A download that stopped early (no </tv>) with under half the programmes of the guide there was: keep that one.
    // (Thrown: the guide is shown as failed and tried again sooner. A whole document is always taken.)
    const old = this.sources.get(id);
    if (data && data.programmes && data.programmes[TRUNCATED] && old && old.count > 0) {
      const n = countProgs(data.programmes);
      if (n < old.count / 2) throw new Error(`The guide stopped part way (${n} programmes, the last one had ${old.count}): kept the last one`);
    }
    this._touched.add(id);
    this.sources.set(id, this._trim(data, id));
    if (!soon) {
      // (Written a piece at a time, not as one string: see jsonPieces.)
      const fd = fs.openSync(tmp, 'w');
      try { for (const piece of jsonPieces(data)) fs.writeFileSync(fd, piece); } catch (e) { fs.unlinkSync(tmp); throw e; } finally { fs.closeSync(fd); }
      fs.renameSync(tmp, file);
      this.rebuild();
      return;
    }
    const prev = this._writes.get(id) || Promise.resolve();
    const w = prev.then(() => writeJson(tmp, data)).then(() => fs.promises.rename(tmp, file).catch(() => fs.promises.copyFile(tmp, file))).catch((e) => { fs.unlink(tmp, () => {}); console.warn(`Couldn’t save guide ${id}: ${e.message}`); }); // (not left half-written on a full disk)
    this._writes.set(id, w);
    w.finally(() => { if (this._writes.get(id) === w) this._writes.delete(id); });
    this.rebuildSoon();
  }
  rebuildSoon() {
    const now = Date.now();
    if (!this._soonFirst) this._soonFirst = now;
    clearTimeout(this._soonT);
    this._soonT = setTimeout(() => { this._soonFirst = 0; this._soonT = null; this.rebuildLater(); }, Math.max(0, Math.min(3000, this._soonFirst + 30000 - now)));
  }
  /** The guides or their order changed: the index again, on the server a moment later and in slices (tests: at once). */
  _changed() { if (this.background) { if (this.sources.size || this.idx.withProgs.size) this.rebuildSoon(); } else this.rebuild(); }

  removeSource(id) {
    this._touched.add(id);
    this.sources.delete(id);
    const rm = () => { try { fs.unlinkSync(path.join(this.dir, id + '.json')); } catch {} };
    if (this._writes.has(id)) this._writes.get(id).then(rm); else rm();
    this._changed();
  }

  rebuild(quiet) {
    const g = this._indexSteps(this._inputs());
    let r;
    while (!(r = g.next()).done);
    this._indexed(r.value, quiet);
  }

  /**
   * The same in slices, letting requests through in between. (3.0.10: seven guides with 200,000 programmes each took 2.5 s
   * to put together, in one go and with nobody answered, each time one of them was fetched — hours after the last
   * build, with nothing else going on.) The index in use stays until the new one is whole; guides that changed
   * meanwhile: once more with those.
   */
  rebuildLater() {
    if (this._making) return this._making;
    const run = async () => {
      for (;;) {
        const inputs = this._inputs(), g = this._indexSteps(inputs);
        let r;
        for (;;) {
          const end = Date.now() + 15;
          while (!(r = g.next()).done && Date.now() < end);
          if (r.done) break;
          await new Promise((ok) => setImmediate(ok));
        }
        // (Not in the same breath: what's told of it goes through every channel. And before looking whether a guide changed:
        // one that came in while this waited was told it would be in this index, and was only in the next one, hours later.)
        await new Promise((ok) => setImmediate(ok));
        const now = this._inputs();
        if (now.length !== inputs.length || now.some(([sid, src], i) => sid !== inputs[i][0] || src !== inputs[i][1])) continue;
        this._making = null; // (one asked for from here on is another one)
        this.madeAt = Date.now();
        this._indexed(r.value);
        return;
      }
    };
    this._making = run().catch((e) => { this._making = null; log(`Guides: ${e.stack || e.message}`); });
    return this._making;
  }

  /** The guides in the order they count: [[id, guide], …]. (Those that have run out after the others: 3.0.10.) */
  _inputs() {
    const ids = [...this.order.filter((i) => this.sources.has(i)), ...[...this.sources.keys()].filter((i) => !this.order.includes(i))].map((sid) => [sid, this.sources.get(sid)]);
    const now = Date.now();
    return ids.some(([, src]) => ranOut(src, now)) ? [...ids.filter(([, src]) => !ranOut(src, now)), ...ids.filter(([, src]) => ranOut(src, now))] : ids;
  }

  _indexed({ idx, joined }, quiet) {
    this.idx = idx;
    this._joined = joined;
    if (this.loaded !== false) this._whole = true;
    // (While the saved guides are still being read: once, when they're all in.)
    if (!quiet && this.loaded !== false) this.onChange();
  }

  *_indexSteps(inputs) {
    const channels = new Map();
    const names = new Map(), loose = new Map(); // (loose: for a name none has)
    const more = new Map(); // name → every channel that has it, when there are several ("~" and a loose one's)
    const far = new Map(); // farKeys + its country → the one channel it can be (as keysOf has it), or null when there are two
    const lower = new Map();
    const programmes = new Map();
    const withProgs = new Set(); // channels with programmes in some guide (kept in memory or not)
    let n = 0;
    for (const [, src] of inputs) for (const cid of src.ids || Object.keys(src.programmes || {})) { withProgs.add(cid); if ((++n & 2047) === 0) yield; }
    // (3.0.10: guides whose listings have run out come after the others, whatever their order — see _inputs: a guide that
    // stopped last week kept its channels, with nothing on, from another that lists them under another id.)
    const now = Date.now(), fresh = new Set();
    for (const [, src] of inputs) { if (ranOut(src, now)) continue; for (const cid of src.ids || Object.keys(src.programmes || {})) { fresh.add(cid); if ((++n & 2047) === 0) yield; } }
    // (A name two guides have a channel for: the first one's — or the first that has listings for it. 3.0.9: a guide
    // that names a channel but has nothing on it — a provider's own often does — kept another guide's listings off it.)
    const named = (k, cid, map = names) => { if (!k) return; const h = map.get(k); if (h === undefined || (h !== cid && ((!withProgs.has(h) && withProgs.has(cid)) || (!fresh.has(h) && fresh.has(cid))))) map.set(k, cid);
      if (h !== undefined && h !== cid) { const m = map === names ? k : '~' + k, l = more.get(m); if (!l) more.set(m, [h, cid]); else if (l.length < 60 && !l.includes(cid)) l.push(cid); } };
    const parts = new Map(); // channel id → each guide's listings for it, in order
    for (const [, src] of inputs) {
      for (const row of yield* keysOf(src.channels)) {
        const { cid, info, lc, ks, ls, fs } = row;
        if (!channels.has(cid)) channels.set(cid, info);
        lower.set(lc, cid);
        for (const k of ks) named(k, cid);
        for (const k of ls) named(k, cid, loose);
        if (withProgs.has(cid)) for (const k of fs) {
          const h = far.get(k);
          if (h === undefined) far.set(k, row);
          else if (h && h.cid !== cid) { if (!h.ks.some((x) => ks.includes(x))) far.set(k, null); else if (!fresh.has(h.cid) && fresh.has(cid)) far.set(k, row); }
        }
        if ((++n & 1023) === 0) yield;
      }
      for (const cid of src.ids || Object.keys(src.programmes || {})) {
        if (!channels.has(cid)) { channels.set(cid, { names: [cid], icon: '' }); lower.set(cid.toLowerCase(), cid); }
        if ((++n & 2047) === 0) yield;
      }
      for (const cid of Object.keys(src.programmes || {})) {
        if (!channels.has(cid)) { channels.set(cid, { names: [cid], icon: '' }); lower.set(cid.toLowerCase(), cid); }
        const l = parts.get(cid);
        if (l) l.push(src.programmes[cid]); else parts.set(cid, [src.programmes[cid]]);
        if ((++n & 2047) === 0) yield;
      }
    }
    // Several guides' listings for the same channel as one; the first guide wins where they overlap.
    // (Made from the same listings as last time: that one. One guide of seven that was fetched has a seventh to do again.)
    const joined = new Map();
    n = 0;
    for (const [cid, ls] of parts) {
      if (ls.length < 2) { programmes.set(cid, ls[0]); continue; }
      let j = this._joined.get(cid);
      if (!j || j.length !== ls.length + 1 || !ls.every((l, i) => l === j[i + 1])) j = [joinLists(ls), ...ls];
      joined.set(cid, j);
      programmes.set(cid, j[0]);
      if ((++n & 15) === 0) yield;
    }
    return { idx: { channels, names, loose, more, far, lower, programmes, withProgs, fresh }, joined };
  }

  /** Listings made from event channels' names (id → programmes). They take part like any guide's. */
  setVirtual(map) {
    this.virtual = map || new Map();
    if (this.loaded !== false) this.onChange(); // (still reading the saved guides: with them, when they're in)
  }

  /**
   * Finds the EPG channel id for a playlist channel: manual mapping, then tvg-id, then name.
   * (3.0.9: a tvg-id no guide has listings for gives way to a channel of the same name that has.)
   * co: the country its name or category says. shared: its tvg-id is one the provider puts on anything (see sharedIds).
   */
  resolve({ epgOverride, tvgId, tvgName, name, co, shared }) {
    const { channels, names, loose, more, far, lower, withProgs, fresh } = this.idx;
    if (epgOverride) return epgOverride;
    if (shared) tvgId = '';
    // ("AR" is Arabic in the lists, not Argentina.)
    const cc = (co && co !== 'AR' ? String(co).toLowerCase() : '') || country(tvgId || '');
    // (3.0.12: of several countries' channels of that name, its own country's. The first guide's was taken: "UK: Discovery
    // Channel" had the American one's listings. None of its own, or nothing on it: the first, as before.)
    const rank = (cid) => (fresh.has(cid) ? 2 : withProgs.has(cid) ? 1 : 0);
    const own = (k, map = names) => {
      const h = k && map.get(k), l = h && cc && country(h) !== cc && more.get(map === names ? k : '~' + k);
      if (!l) return h;
      let best = null;
      for (const cid of l) if (country(cid) === cc && rank(cid) >= rank(h) && (!best || rank(cid) > rank(best))) best = cid;
      return best || h;
    };
    let empty = null;
    if (tvgId) {
      const l = channels.has(tvgId) ? tvgId : lower.get(tvgId.toLowerCase());
      if (l) { if (fresh.has(l)) return l; empty = l; }
    }
    // (Not another country's channel of that name: "ABC.us" isn't "ABC.au".)
    const ok = (hit) => hit && (!empty || ((withProgs.has(empty) ? fresh : withProgs).has(hit) && !(country(empty) && country(hit) && country(empty) !== country(hit))));
    for (const n of [tvgName, name, tvgId]) {
      const hit = n && own(plainName(n));
      if (ok(hit)) return hit;
    }
    // Then without what's extra in either name.
    for (const n of [tvgName, name]) {
      if (!n) continue;
      const l = looseName(n), hit = (l && (own(l) || own(l, loose))) || own(plainName(n), loose);
      if (ok(hit) && withProgs.has(hit) && !(country(tvgId || '') && country(hit) && country(tvgId) !== country(hit))) return hit;
    }
    // Then written another way: in the same country only, where just one channel can be meant.
    if (cc && name) for (const k of farKeys(name, true)) {
      const row = far.get(k + '.' + cc);
      if (row && ok(row.cid)) return row.cid;
    }
    return empty;
  }

  /**
   * The guide ids a provider puts on channels that have nothing to do with each other, each with whether a channel's name
   * goes with it. (3.0.12: one id on dozens of them, and all of them showed one channel's programmes.) channels: [{ tvgId,
   * name }]. Only from three unrelated names on, and when in doubt it's the channel's: a wrong guess would take right
   * listings away. Not a "dummy" guide's: those are made for any channel.
   */
  sharedIds(channels) {
    const g = this.sharedSteps(channels);
    let r;
    while (!(r = g.next()).done);
    return r.value;
  }
  /** The same in steps: every id with several names has them compared with each other. */
  *sharedSteps(channels) {
    const { channels: known, lower } = this.idx, by = new Map(), out = new Map();
    let n = 0;
    for (const { tvgId, name } of channels) {
      if ((++n & 2047) === 0) yield;
      if (!tvgId) continue;
      const l = by.get(tvgId);
      if (!l) by.set(tvgId, new Set([name])); else if (l.size < 40) l.add(name);
    }
    let many = 0;
    for (const [tvgId, names] of by) {
      if ((++n & 1023) === 0) yield;
      if (names.size < 3 || /dummy/i.test(tvgId)) continue;
      if ((++many & 7) === 0) yield;
      const cid = known.has(tvgId) ? tvgId : lower.get(tvgId.toLowerCase());
      if (!cid) continue;
      const its = [cid.replace(/\.[a-z]{2,3}$/i, ''), ...(known.get(cid).names || [])];
      // (Nothing in it to tell by — "VIP E!" — or too few plain letters, another alphabet, or an American station's call sign: its network's is right.)
      const fits = (name) => nameWords(name).every((w) => PLACES.has(w)) || plainName(name).replace(/\d+/g, '').length < 3 || /\b[KW][A-Z]{2,3}\b/.test(name) || its.some((x) => akin(x, name));
      const kinds = [];
      let mine = 0;
      for (const name of names) {
        if (fits(name)) mine = 1; else if (!kinds.some((x) => akin(x, name))) kinds.push(name);
        if (kinds.length + mine >= 3) { out.set(tvgId, fits); break; }
      }
    }
    return out;
  }

  _firstEndingAfter(list, t) {
    let lo = 0, hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].e <= t) lo = mid + 1; else hi = mid;
    }
    return lo;
  }

  range(epgId, from, to) {
    const list = epgId && (this.virtual.get(epgId) || this.idx.programmes.get(epgId));
    if (!list) return [];
    const out = [];
    for (let i = this._firstEndingAfter(list, from); i < list.length && list[i].s < to; i++) out.push(list[i]);
    return out;
  }

  nowNext(epgId, t = Date.now()) {
    const list = epgId && (this.virtual.get(epgId) || this.idx.programmes.get(epgId));
    if (!list) return { now: null, next: null };
    const i = this._firstEndingAfter(list, t);
    const p = list[i];
    if (p && p.s <= t) return { now: p, next: list[i + 1] || null };
    return { now: null, next: p || null };
  }

  /** Does some guide have programmes for this channel? (Also when they're not in memory right now.) */
  has(epgId) {
    return !!(epgId && (this.idx.withProgs.has(epgId) || this.virtual.has(epgId)));
  }

  search(q, limit = 40, keep = null) {
    const nq = normName(q);
    const out = [];
    for (const [id, info] of this.idx.channels) {
      // (keep filters before the limit: filtering the capped result afterwards could leave few or no hits when the
      // first matches were guide channels without programmes, though later ones had them.)
      if (keep && !keep(id)) continue;
      const hay = [id, ...(info.names || [])];
      if (!nq || hay.some((h) => normName(h).includes(nq))) {
        out.push({ id, name: (info.names || [])[0] || id, icon: info.icon || '', programmes: (this.idx.programmes.get(id) || []).length });
        if (out.length >= limit) break;
      }
    }
    return out;
  }

  stats() {
    let programmes = 0;
    const ends = [];
    for (const l of this.idx.programmes.values()) { programmes += l.length; if (l.length) ends.push(l[l.length - 1].e); }
    ends.sort((a, b) => a - b);
    // When the listings run out for a typical channel (the median), so the admin can see a guide that stopped updating.
    return { channels: this.idx.channels.size, programmes, until: ends.length ? ends[ends.length >> 1] : null };
  }
}

/**
 * A search in the listings: what's typed → a test for a programme's title and subtitle. Every word, in any order,
 * whatever stands between them; without the small ones. (3.0.10: only the letters exactly as typed were found: "spider
 * man" wasn't in "Spider-Man", "law and order" not in "Law & Order", "greys anatomy" not in "Grey’s Anatomy", nor
 * "leafs canucks" in "Canucks at Maple Leafs".) fold: takes the accents off.
 */
const SMALL = new Set(['the', 'a', 'an', 'of', 'and', 'vs', 'v', 'at', 'le', 'la', 'les', 'l', 'de', 'du', 'des', 'd', 'et']);
function titleFinder(q, fold) {
  const words = fold(q).replace(/['’‘`´]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 10);
  if (words.join('').length < 2) return null;
  let main = words.filter((w) => !SMALL.has(w));
  if (!main.length) main = words;
  // (Its letters with an apostrophe or dot between them left out: "greys" in "Grey's". A long one, a space or a dash too.)
  const spread = (w) => [...w].join(w.length >= 5 ? "['’‘. -]?" : "['’‘.]?");
  const whole = spread(words.join(''));
  // (One word: anywhere, "ball" in "Football". Several: each at the start of a word.)
  const src = main.length === 1 ? (words.length === 1 ? whole : `(?:^|[^a-z0-9])${spread(main[0])}`) : `^${main.map((w) => `(?=(?:.*[^a-z0-9])?${spread(w)})`).join('')}|(?:^|[^a-z0-9])${whole}`;
  const re = new RegExp(src, 'is');
  const ODD = /[^\x00-\x7f]/;
  const hit = (t) => re.test(t) || (ODD.test(t) && re.test(fold(t)));
  return (t, st) => (!!t && hit(t)) || (!!st && (hit(st) || (main.length > 1 && !!t && hit(t + ' ' + st))));
}

module.exports = { Epg, jsonPieces, titleFinder };
