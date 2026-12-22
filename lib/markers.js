'use strict';
const path = require('path');
const { JsonFile } = require('./store');
const { HttpError, log } = require('./util');

let IntroDetector = null;
try { ({ IntroDetector } = require('./intro')); } catch {}

/**
 * "Skip intro" / "Skip credits" markers per episode.
 * Sources, best first: someone in the household marked it by hand → chapter names in the file → automatic
 * detection that compares the audio of several episodes of the same season (the intro and end credits are the
 * parts that sound the same in every episode).
 */
class Markers {
  constructor({ dataDir, catalog, media, inputOf, allowed }) {
    this.store = new JsonFile(path.join(dataDir, 'markers.json'), { m: {}, seasons: {} });
    this.catalog = catalog;
    this.inputOf = inputOf;
    this.media = media;
    this._detector = null;
    this.queue = Promise.resolve();
    this.pending = new Set();
    this.enabled = () => true;
    this.reading = ''; // the provider list a season is being read from now
    this.allowed = allowed || (() => true);
  }

  /** Made on first use (ffmpeg is only known to be there once the server has checked). */
  get detector() {
    if (!this._detector && IntroDetector && this.media.available) this._detector = new IntroDetector({ ffmpeg: this.media.ffmpegBin, ffprobe: this.media.ffprobeBin, log: () => {} });
    return this._detector;
  }

  get(key) {
    const m = this.store.data.m[key];
    return m ? { intro: m.intro || null, credits: m.credits || null, src: m.src || '' } : { intro: null, credits: null, src: '' };
  }

  /** A person marks the intro/credits. With season=true the same times are used for the rest of the season where nothing better is known. */
  set(key, kind, start, end, { season = false, by = '', dur = 0 } = {}) {
    if (!['intro', 'credits'].includes(kind)) throw new HttpError(400, 'kind must be intro or credits');
    const it = this.catalog.get(key);
    if (!it) throw new HttpError(404, 'Not found');
    const val = start === null ? null : { start: Math.max(0, Number(start) || 0), end: Math.max(0, Number(end) || 0) };
    if (val && val.end <= val.start) throw new HttpError(400, 'The end must be after the start.');
    const apply = (k, src) => {
      const m = this.store.data.m[k] || (this.store.data.m[k] = {});
      m[kind] = val; m.src = src; m.by = by; m.at = Date.now();
    };
    apply(key, 'manual');
    if (season && it.sk) {
      for (const e of this.episodesOf(it)) {
        if (e.k === key) continue;
        const cur = this.store.data.m[e.k];
        if (cur && cur.src === 'manual') continue;
        // (3.0.10: the same intro found in this one, somewhere else — after a cold open — is where it is; one put right by
        // hand moved every other episode's right one to its own place. Of another length, it was found wrong here too.)
        const had = cur && cur.src !== 'season' && cur[kind];
        if (had && val && Math.abs((had.end - had.start) - (val.end - val.start)) <= Math.max(3, (val.end - val.start) * 0.15)) continue;
        apply(e.k, 'season');
        // (Credits are as far from the end in each episode, not from the start: with the length of the one they were
        // marked in, the player moves them in one that is longer or shorter — "Next episode" came up in the middle of the
        // last scene.)
        if (kind === 'credits' && val && dur > val.start) this.store.data.m[e.k].credits = { ...val, dur };
      }
    }
    this.store.save();
    return this.get(key);
  }

  /** Titles whose key changed (map: old → new): their times go with them. (3.0.9: those marked by hand were lost.) → how many. */
  migrateKeys(map) {
    const { m, seasons } = this.store.data;
    let n = 0;
    const move = (o, from, to) => { if (!Object.hasOwn(o, to)) o[to] = o[from]; delete o[from]; n++; };
    for (const k of Object.keys(m)) {
      const to = map.get(k);
      if (!to || to === k) continue;
      // (Two that are one now: what someone marked is kept over what was worked out.)
      if (m[k].src === 'manual' && m[to] && m[to].src !== 'manual') delete m[to];
      move(m, k, to);
    }
    for (const sid of Object.keys(seasons)) {
      const i = sid.lastIndexOf(':'), to = map.get(sid.slice(0, i)), ss = seasons[sid];
      if (Array.isArray(ss.keys) && ss.keys.some((k) => map.has(k))) { ss.keys = ss.keys.map((k) => map.get(k) || k); n++; }
      if (to) move(seasons, sid, to + sid.slice(i));
    }
    if (n) this.store.save();
    return n;
  }

  episodesOf(it) {
    if (!it.sk) return [];
    const keys = this.catalog.shows.get(it.sk) || [];
    const eps = keys.map((k) => this.catalog.get(k)).filter(Boolean);
    for (const e of this.catalog.extra.values()) if (e.sk === it.sk && !keys.includes(e.k)) eps.push(e);
    return eps.filter((e) => e.s === it.s).sort((a, b) => a.e - b.e);
  }

  /**
   * Called when an episode starts: make sure its season has been analysed (in the background, one at a time).
   * alt: the copy being watched. Its neighbours are read from the same provider — it works, and the main copy's may
   * not: "0 of 5 episodes in 1 s", every one of them refused while a backup played fine, and no Skip intro.
   */
  want(key, alt = -1, tries = 0) {
    if (!this.detector || !this.enabled()) return;
    const it = this.catalog.get(key);
    if (!it || it.t !== 'episode') return;
    const may = this.allowed(it, alt); // (false: a one-connection provider, reading other episodes would cut the viewer off)
    // (null: no room just now. Its tracks are looked at as it starts, a second or two on one of the three connections
    // these need: asked once more in a moment, or no intro was looked for at all. 3.0.10)
    if (may === null && tries < 3) { const t = setTimeout(() => { try { this.want(key, alt, tries + 1); } catch {} }, this.againMs || 15e3); if (t.unref) t.unref(); }
    if (!may) return;
    const sid = `${it.sk}:${it.s}`;
    const ss = this.store.data.seasons[sid];
    const m = this.store.data.m[key];
    if (m && (m.intro || m.credits)) return;
    // (Read before, with nothing the same in them found: not again for a week — a series without a title sequence had
    // all its files fetched again each evening it was watched. None of them could be read: in half an hour.)
    if (ss && (ss.done || Date.now() - (ss.tried || 0) < 7 * 86400e3) && (ss.keys || []).includes(key)) return;
    if (ss && Date.now() - (ss.failed || 0) < 30 * 60e3) return;
    if (this.pending.has(sid)) return;
    this.pending.add(sid);
    this.queue = this.queue.then(() => this._season(it, sid, alt)).catch((e) => log('Intro detection:', e.message)).finally(() => this.pending.delete(sid));
  }

  /** Somebody else needs the connections it reads with: stopped, and tried again another time. */
  giveWay() { if (this.reading && this._detector && this._detector.stop) this._detector.stop(); }

  /** An episode's copy from this list (the main one when it has none there). */
  _copyOn(e, lid) {
    if (!lid || e.src === lid) return -1;
    return (e.alts || []).findIndex((a) => a && a.l === lid);
  }

  async _season(it, sid, alt = -1) {
    if (!this.allowed(it, alt)) return; // (asked again: others may have started watching from it since)
    const eps = this.episodesOf(it);
    if (!eps.length) return;
    // The episode being watched plus its neighbours (detection needs at least two).
    const idx = Math.max(0, eps.findIndex((e) => e.k === it.k));
    const pick = eps.slice(Math.max(0, idx - 2), idx + 3);
    if (pick.length < 2 && eps.length >= 2) pick.push(...eps.filter((e) => !pick.includes(e)).slice(0, 2 - pick.length));
    const inputs = [];
    const lid = alt >= 0 && it.alts && it.alts[alt] ? it.alts[alt].l : it.src;
    for (const e of pick) {
      const inp = this.inputOf(e, e.k === it.k ? alt : this._copyOn(e, lid));
      if (inp) inputs.push({ id: e.k, input: inp.input, headers: inp.headers });
    }
    const ss = this.store.data.seasons[sid] || (this.store.data.seasons[sid] = {});
    ss.tried = Date.now();
    if (!inputs.length) return;
    const t0 = Date.now();
    let res = [];
    this.reading = lid || '';
    const free = this.onRead ? this.onRead(it, this.reading) : null; // (counted while it lasts: lib/held.js)
    this.detector.stopped = false;
    try {
      if (inputs.length >= 2) res = await this.detector.detectSeason(inputs, {});
    } finally { this.reading = ''; if (free) free(); }
    // (What it had is of no use without the rest: a missing episode counts as one with nothing the same in it.)
    if (this.detector.stopped) { ss.failed = Date.now(); this.store.save(); return log(`Intro detection for ${it.show || it.n} season ${it.s}: stopped, its provider's connections are needed`); }
    if (inputs.length < 2) {
      const ch = await this.detector.chapters(inputs[0].input, { headers: inputs[0].headers }).catch(() => null);
      res = [{ id: inputs[0].id, intro: ch && ch.intro, credits: ch && ch.credits, source: 'chapters' }];
    }
    // (Only those that could be read count as looked at: the others are tried again another time.)
    const bad = (res || []).filter((r) => r.error);
    const read = inputs.filter((x) => !bad.some((r) => r.id === x.id));
    if (bad.length) ss.failed = Date.now(); else delete ss.failed;
    let found = 0;
    for (const r of res || []) {
      const cur = this.store.data.m[r.id];
      // (Times a person gave for the whole season count as theirs too: a newly added episode's detection, which
      // reads its neighbours, mustn't replace their hand-set times with guessed ones.)
      if (cur && (cur.src === 'manual' || cur.src === 'season')) continue;
      if (!r.intro && !r.credits) continue;
      this.store.data.m[r.id] = { intro: r.intro ? { start: r.intro.start, end: r.intro.end } : null, credits: r.credits ? { start: r.credits.start, end: r.credits.end } : null, src: r.source || 'audio', at: Date.now() };
      found++;
    }
    ss.keys = [...new Set([...(ss.keys || []), ...read.map((x) => x.id)])];
    if (read.length) ss.done = found > 0;
    this.store.save();
    log(`Intro detection for ${it.show || it.n} season ${it.s}: ${found} of ${inputs.length} episodes in ${Math.round((Date.now() - t0) / 1000)} s${bad.length ? ` — ${bad.length} couldn’t be read (${String(bad[0].error).replace(/https?:\/\/\S+/g, 'its address').slice(0, 120)})` : ''}`);
  }
}

module.exports = { Markers };
