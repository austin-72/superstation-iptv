'use strict';
const path = require('path');
const { JsonFile } = require('./store');
const { HttpError, log } = require('./util');

let IntroDetector = null, intro = null, sound = null;
try { intro = require('./intro'); ({ IntroDetector } = intro); sound = require('./introsound'); } catch {}
const DAY = 86400e3;

/**
 * "Skip intro" / "Skip credits" markers per episode.
 * Sources, best first: someone in the household marked it by hand → chapter names in the file → automatic
 * detection that compares the audio of several episodes of the same season (the intro and end credits are the
 * parts that sound the same in every episode).
 *
 * 3.4.0: an episode that can be listened to without a connection of its own (it's being converted, it's whole on the
 * stream relay, or a file here) is listened to as it's watched (lib/introsound.js), on any account. Other episodes are only
 * read beside it where the account has connections to spare and nothing is known of the season's titles yet: three of them,
 * once. After that, at most the one being watched.
 */
class Markers {
  constructor({ dataDir, catalog, media, inputOf, allowed, soundOf, watching, onFound }) {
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
    this.soundOf = soundOf || (() => null); // (it, alt, owner) → how it can be listened to, and what's known of its file: server.js
    this.watching = watching || (() => true); // (key) → does somebody still watch it?
    this.onFound = onFound || (() => {}); // (key, owner): its viewer is told
    this.sounds = sound ? new sound.SeasonSounds(path.join(dataDir, 'cache', 'intros')) : null;
    this.listening = new Map(); // key|list → the job
    this.recaps = new Map(); // key → where its file says "Previously on…" is (only as it's played: it's looked inside each time)
  }

  /** Made on first use (ffmpeg is only known to be there once the server has checked). */
  get detector() {
    if (!this._detector && IntroDetector && this.media.available) this._detector = new IntroDetector({ ffmpeg: this.media.ffmpegBin, ffprobe: this.media.ffprobeBin, log: () => {} });
    return this._detector;
  }

  /**
   * l, dur: the provider's list of the copy being watched, and how long it runs. Another provider's copy can begin with a
   * longer logo, or have advertisements in it: what was heard in one of another length isn't where it is here, until this
   * one has been heard too. (Credits are as far from its end: the player moves them.)
   */
  get(key, { l = '', dur = 0 } = {}) {
    const m = this.store.data.m[key];
    if (!m) return { intro: null, credits: null, src: '' };
    const own = l && m.c && m.c[l], x = own || m;
    const out = { intro: x.intro || null, credits: x.credits || null, src: m.src || '' };
    // (Found before 3.4.0 in two episodes that are one file: all of what was listened to. lib/intro.js)
    if (out.credits && /audio/.test(out.src) && out.credits.end - out.credits.start > 450) out.credits = null;
    if (!own && m.dur && dur > 60 && Math.abs(dur - m.dur) > 4 && m.src !== 'manual' && m.src !== 'season') {
      out.intro = null;
      if (out.credits) out.credits = { ...out.credits, dur: m.dur };
    }
    return out;
  }
  /** What was found by listening. hand: by the sound of what somebody marked: better than their times as they are in another episode. */
  _put(k, kind, val, { l = '', dur = 0, hand = false, src = 'audio' } = {}) {
    const d = this.store.data.m, cur = d[k];
    if (cur && kind in cur && (cur.src === 'manual' || (cur.src === 'season' && !hand))) return false;
    const x = val && { start: val.start, end: val.end };
    if (cur && cur.l && l && cur.l !== l && cur.dur && dur && Math.abs(cur.dur - dur) > 4) {
      const c = cur.c || (cur.c = {});
      c[l] = { ...(c[l] || { intro: null, credits: null }), [kind]: x, dur, at: Date.now() };
      const all = Object.keys(c);
      if (all.length > 4) delete c[all.sort((a, b) => c[a].at - c[b].at)[0]];
    } else {
      const m = cur || (d[k] = { intro: null, credits: null });
      m[kind] = x; m.at = Date.now();
      if (m.src === 'season') (m.found || (m.found = {}))[kind] = 1; // (by its sound: no longer another episode's times)
      if (!m.src || m.src === 'audio' || m.src === 'none') m.src = src;
      if (l) m.l = l;
      if (dur) m.dur = dur;
    }
    this.store.save();
    return true;
  }

  /** A person marks the intro/credits. With season=true the same times are used for the rest of the season where nothing better is known. */
  set(key, kind, start, end, { season = false, by = '', dur = 0, alt = -1 } = {}) {
    if (!['intro', 'credits'].includes(kind)) throw new HttpError(400, 'kind must be intro or credits');
    const it = this.catalog.get(key);
    if (!it) throw new HttpError(404, 'Not found');
    const val = start === null ? null : { start: Math.max(0, Number(start) || 0), end: Math.max(0, Number(end) || 0) };
    if (val && val.end <= val.start) throw new HttpError(400, 'The end must be after the start.');
    const apply = (k, src) => {
      const m = this.store.data.m[k] || (this.store.data.m[k] = {});
      m[kind] = val; m.src = src; m.by = by; m.at = Date.now();
      if (m.found) delete m.found[kind];
    };
    apply(key, 'manual');
    // (3.4.0: by its sound it's found in the other episodes wherever it is there, and in the ones to come: after a cold
    // open of another length, one episode's times were wrong in every other.)
    if (this.sounds && it.sk) {
      const sid = `${it.sk}:${it.s}`, job = [...this.listening.values()].concat(this._heard || []).find((j) => j.k === key && j.heard && j.heard[kind]), h = job && job.heard[kind];
      if (val && h && h.share(val.start, val.end) > 0.8) this.sounds.learn(sid, kind, intro.cutPrint(h.view(), val.start, val.end), { hand: true });
      else if (val) this._hearAgain(it, alt, by, sid, kind, val).catch(() => {});
      else if (!val && season) this.sounds.forget(sid, kind);
    }
    if (season && it.sk) {
      for (const e of this.episodesOf(it)) {
        if (e.k === key) continue;
        const cur = this.store.data.m[e.k];
        if (cur && cur.src === 'manual') continue;
        // (3.0.10: the same intro found in this one, somewhere else — after a cold open — is where it is; one put right by
        // hand moved every other episode's right one to its own place. Of another length, it was found wrong here too.)
        const had = cur && (cur.src !== 'season' || (cur.found && cur.found[kind])) && cur[kind];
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
      if (to) { move(seasons, sid, to + sid.slice(i)); if (this.sounds) this.sounds.rename(sid, to + sid.slice(i)); }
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

  _listOf(it, alt) { return (alt >= 0 && it.alts && it.alts[alt] ? it.alts[alt].l : it.src) || ''; }
  /** The series' other seasons, the nearest first: a new one mostly begins as the last one did. */
  _near(it) {
    const all = new Set((this.catalog.shows.get(it.sk) || []).map((k) => this.catalog.get(k)).filter(Boolean).map((e) => e.s));
    if (this.catalog.extra) for (const e of this.catalog.extra.values()) if (e.sk === it.sk) all.add(e.s);
    return [...all].filter((x) => x !== it.s && x > 0).sort((a, b) => Math.abs(a - it.s) - Math.abs(b - it.s) || a - b).slice(0, 6).map((x) => `${it.sk}:${x}`);
  }
  /** Is it being looked for in this one just now? (The player asks again then.) */
  busy(key) {
    const it = this.catalog.get(key);
    return [...this.listening.values()].some((j) => j.k === key) || !!(it && this.pending.has(`${it.sk}:${it.s}`));
  }

  /**
   * Called when an episode starts: its own titles are listened for where that takes no connection; else, and when nothing is
   * known of its season yet, its neighbours are read beside it (in the background, one season at a time).
   * alt: the copy being watched. Its neighbours are read from the same provider — it works, and the main copy's may
   * not: "0 of 5 episodes in 1 s", every one of them refused while a backup played fine, and no Skip intro.
   * o: { owner (the profile that watches), dur (how long it runs there; said: by the provider's list only) }. → how long it runs, as far as is known.
   */
  want(key, alt = -1, o = {}) {
    const it = this.catalog.get(key);
    if (!it || (it.t !== 'episode' && it.t !== 'movie')) return;
    const snd = this.soundOf(it, alt, o.owner) || {}, l = this._listOf(it, alt), told = Number(o.dur) > 60 ? Number(o.dur) : 0, sure = Number(snd.dur) > 0 || (told > 0 && !o.said), dur = Number(snd.dur) > 0 ? Number(snd.dur) : told;
    // (3.4.0: what its file says itself — a chapter called Intro, or End credits — was only looked at where other episodes
    // could be read beside it, and never in a film. The look inside before it plays has it already.)
    if (snd.chapters && snd.chapters.length && intro) {
      // (A film's "Opening" and "Ending" are its first and last scenes: only what is called credits counts there.)
      const film = it.t === 'movie', ch = intro.chaptersToMarkers(film ? snd.chapters.map((c) => (/\b(?:credits?|end titles?)\b/i.test(c.title) && !/open/i.test(c.title) ? c : { ...c, title: '' })) : snd.chapters, dur), cur = this.store.data.m[key] || {};
      for (const kind of film ? ['credits'] : ['intro', 'credits']) if (ch[kind] && !cur[kind] && !(film && ch.credits.start < dur * 0.7)) this._put(key, kind, ch[kind], { l, dur, src: 'chapters' });
      const recap = !film && intro.recapOf(snd.chapters, dur);
      if (recap && !(this.recaps.get(key) || {}).end) { this.recaps.set(key, recap); if (this.recaps.size > 300) this.recaps.delete(this.recaps.keys().next().value); }
    }
    if (!this.detector || !this.enabled() || it.t !== 'episode') return dur;
    this._look(it, alt, o, snd, l, dur, sure);
    return sure ? dur : 0;
  }
  _look(it, alt, o, snd, l, dur, sure) {
    const key = it.k;
    const sid = `${it.sk}:${it.s}`, m = this.store.data.m[key], now = this.get(key, { l, dur: sure ? dur : 0 });
    const by = m && (m.src === 'manual' || m.src === 'season') ? m : null;
    const hand = (kind) => this.sounds && this.sounds.get(sid)[kind].some((p) => p.hand);
    const off = (kind) => !!this.sounds && !!this.sounds.get(sid).off[kind]; // (taken off for the whole season)
    const lacks = (kind) => !off(kind) && !now[kind] && !(by && by.src === 'manual' && kind in by) || (!!by && by.src === 'season' && kind in by && !(by.found && by.found[kind]) && hand(kind));
    if (!lacks('intro') && !lacks('credits')) return;
    const knows = (kind) => !!this.sounds && [sid, ...this._near(it)].some((x) => this.sounds.knows(x, kind));
    const free = !!snd.way && !!this.sounds, known = knows('intro') || knows('credits');
    // (Just a moment ago, all of it: nothing new would be heard.)
    const id = key + '|' + l, was = this._told && this._told.get(id);
    if (this.listening.has(id)) return;
    if (free && (known || this.sounds.get(sid).last.intro || this.allowed(it, alt) !== true)) { if (!(was > Date.now() - 3600e3)) this._listen(it, sid, alt, snd, { l, dur, sure, owner: o.owner }); return; }

    const may = this.allowed(it, alt); // (false: a one-connection provider, reading other episodes would cut the viewer off)
    // (null: no room just now. Its tracks are looked at as it starts, a second or two on one of the three connections
    // these need: asked once more in a moment, or no intro was looked for at all. 3.0.10)
    const tries = o.tries || 0;
    if (may === null && tries < 3) { const t = setTimeout(() => { try { this.want(key, alt, { ...o, tries: tries + 1 }); } catch {} }, this.againMs || 15e3); if (t.unref) t.unref(); }
    if (!may) return;
    const ss = this.store.data.seasons[sid];
    if (m && (now.intro || now.credits)) return;
    // (Read before, with nothing the same in them found: not again for a week — a series without a title sequence had
    // all its files fetched again each evening it was watched. None of them could be read: in half an hour, then less and
    // less often: an episode its provider doesn't have was asked for, with its four neighbours, every half hour. 3.4.0)
    if (ss && (ss.done || Date.now() - (ss.tried || 0) < 7 * DAY) && (ss.keys || []).includes(key)) return;
    if (ss && Date.now() - (ss.failed || 0) < 30 * 60e3 * Math.pow(4, Math.min(4, Math.max(0, (ss.fails || 1) - 1)))) return;
    if (this.pending.has(sid)) return;
    if (known && snd.input) { this._listen(it, sid, alt, snd, { l, dur, sure, owner: o.owner, paid: true }); return; }
    this.pending.add(sid);
    this.queue = this.queue.then(() => this._season(it, sid, alt)).catch((e) => log('Intro detection:', e.message)).finally(() => { this.pending.delete(sid); if (o.owner) this.onFound(key, o.owner); });
  }

  /** Just that part of it, for what it sounds like: marked by hand in one that wasn't listened to this time (something was found in it before, the wrong thing). */
  async _hearAgain(it, alt, owner, sid, kind, val) {
    const snd = this.soundOf(it, alt, owner);
    if (!snd || !snd.way || !this.detector || val.end - val.start > 600) return;
    const ears = new IntroDetector({ ffmpeg: this.media.ffmpegBin, ffprobe: this.media.ffprobeBin, log: () => {} });
    const src = snd.way === 'pieces' ? sound.fromPieces(snd.pieces, ears) : sound.fromFile(snd.input, snd.headers, ears, { when: snd.when, part: !!snd.part });
    const h = new intro.Heard(val.start, val.end - val.start);
    for (let at = val.start, n = 0; at < val.end - 0.5 && n < 20; n++) {
      const fp = await src.next(at, val.end - at + 1, val.end + 1);
      if (fp === false) break;
      if (fp) at = h.add(fp).to; else await new Promise((ok) => setTimeout(ok, this.everyMs || 2000).unref());
    }
    if (h.share(val.start, val.end) > 0.8) this.sounds.learn(sid, kind, intro.cutPrint(h.view(), val.start, val.end), { hand: true });
  }

  /** Listens to the one being watched, from its beginning, ahead of its viewer. paid: over a connection of its own (the account has one to spare). */
  _listen(it, sid, alt, snd, { l, dur, sure = false, owner, paid = false }) {
    if (this.listening.size >= 4) return;
    const id = it.k + '|' + l, t0 = Date.now(), got = [];
    const ears = new IntroDetector({ ffmpeg: this.media.ffmpegBin, ffprobe: this.media.ffprobeBin, log: () => {} });
    const free = paid && this.onRead ? this.onRead(it, l, 1, () => { j.gaveWay = true; ears.stop(); }) : null;
    const j = {
      k: it.k, l, sid, sounds: this.sounds, near: this._near(it), dur, sure, every: this.everyMs,
      runs: (d) => { j.sure = true; j.dur = d; const m = this.store.data.m[it.k]; if (m && m.l === l && !m.dur) { m.dur = d; this.store.save(); } }, alive: () => !j.gaveWay && (snd.way === 'pieces' || (snd.still ? snd.still() : this.watching(it.k))),
      source: snd.way === 'pieces' ? sound.fromPieces(snd.pieces, ears) : sound.fromFile(snd.input, snd.headers, ears, { when: snd.when, part: !!snd.part }),
      found: (kind, x, how = {}) => {
        if (this._put(it.k, kind, x, { l, dur: j.sure ? j.dur : 0, hand: how.hand })) { if (x) got.push(kind); if (owner) this.onFound(it.k, owner); }
        if (how.other && this._put(how.other.k, kind, how.other, { l: how.other.l, dur: kind === 'credits' ? how.other.dur : 0 }) && owner) this.onFound(how.other.k, owner); // (it may be on this person's device too: downloads.js)
      },
    };
    this.listening.set(id, j);
    const told = this._told || (this._told = new Map());
    j.done = sound.listen(j).then((x) => { if (x === 'gone') return; told.set(id, Date.now()); if (told.size > 200) told.delete(told.keys().next().value); }, (e) => { if (!j.gaveWay) j.error = e.message; }).finally(() => {
      if (free) free();
      this.listening.delete(id);
      this._heard = [j, ...(this._heard || [])].slice(0, 3); // (for what somebody marks by hand in it: set)
      const ss = this.store.data.seasons[sid] || (this.store.data.seasons[sid] = {});
      if (paid && !j.gaveWay) {
        if (j.error) { ss.failed = Date.now(); ss.fails = (ss.fails || 0) + 1; } else { ss.tried = Date.now(); ss.keys = [...new Set([...(ss.keys || []), it.k])]; delete ss.failed; delete ss.fails; }
        this.store.save();
      }
      if (got.length || j.error) log(`Intro detection for ${it.show || it.n} season ${it.s}, episode ${it.e}: ${got.length ? got.join(' and ') + ' found' : 'couldn’t listen to it'} ${paid ? 'in it' : 'as it plays'}, ${Math.round((Date.now() - t0) / 1000)} s${j.error ? ` (${String(j.error).replace(/https?:\/\/\S+/g, 'its address').slice(0, 120)})` : ''}`);
      if (owner) this.onFound(it.k, owner);
    });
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
    // The episode being watched and the two nearest to it (detection needs at least two). Four of them until 3.4.0: what's
    // found now is known by its sound in all the others. Not one that couldn't be read this week.
    const ss = this.store.data.seasons[sid] || (this.store.data.seasons[sid] = {});
    const idx = Math.max(0, eps.findIndex((e) => e.k === it.k)), no = ss.bad || {};
    for (const k of Object.keys(no)) if (Date.now() - no[k] > 7 * DAY) delete no[k];
    const pick = eps.map((e, i) => ({ e, i })).filter((x) => x.i === idx || !no[x.e.k]).sort((a, b) => Math.abs(a.i - idx) - Math.abs(b.i - idx) || b.i - a.i).slice(0, 3).sort((a, b) => a.i - b.i).map((x) => x.e);
    const inputs = [];
    const lid = alt >= 0 && it.alts && it.alts[alt] ? it.alts[alt].l : it.src;
    for (const e of pick) {
      const inp = this.inputOf(e, e.k === it.k ? alt : this._copyOn(e, lid));
      if (inp) inputs.push({ id: e.k, input: inp.input, headers: inp.headers });
    }
    ss.tried = Date.now();
    if (!inputs.length) return;
    const t0 = Date.now();
    let res = [];
    const prints = { intro: [], credits: [] }, lasts = {}, durs = new Map();
    const sounds = (id, kind, fp, at, D) => {
      durs.set(id, D);
      if (at) prints[kind].push({ p: intro.cutPrint(fp, at.start, at.end), c: at.confidence || 0 }); else if (kind === 'intro' && !lasts.intro) lasts.intro = { k: id, l: lid || '', dur: D, fp: { ...fp, frames: fp.frames.slice(), valid: fp.valid.slice() } };
    };
    this.reading = lid || '';
    const free = this.onRead ? this.onRead(it, this.reading) : null; // (counted while it lasts: lib/held.js)
    this.detector.stopped = false;
    try {
      if (inputs.length >= 2) res = await this.detector.detectSeason(inputs, { sounds });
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
    for (const r of bad) (ss.bad || (ss.bad = {}))[r.id] = Date.now();
    for (const x of read) if (ss.bad) delete ss.bad[x.id];
    if (ss.bad && !Object.keys(ss.bad).length) delete ss.bad;
    if (read.length < 2 && bad.length || bad.some((r) => r.id === it.k)) { ss.failed = Date.now(); ss.fails = (ss.fails || 0) + 1; } else { delete ss.failed; delete ss.fails; }
    if (this.sounds) for (const kind of ['intro', 'credits']) { const best = prints[kind].filter((x) => x.p).sort((a, b) => b.c - a.c)[0]; if (best) this.sounds.learn(sid, kind, best.p, { n: prints[kind].length }); else if (lasts[kind]) { this.sounds.get(sid).last[kind] = lasts[kind]; this.sounds.save(sid); } }
    let found = 0;
    for (const r of res || []) {
      const cur = this.store.data.m[r.id];
      // (Times a person gave for the whole season count as theirs too: a newly added episode's detection, which
      // reads its neighbours, mustn't replace their hand-set times with guessed ones.)
      if (cur && (cur.src === 'manual' || cur.src === 'season')) continue;
      if (!r.intro && !r.credits) continue;
      this.store.data.m[r.id] = { intro: r.intro ? { start: r.intro.start, end: r.intro.end } : null, credits: r.credits ? { start: r.credits.start, end: r.credits.end } : null, src: r.source || 'audio', at: Date.now(), ...(durs.get(r.id) ? { l: lid || '', dur: durs.get(r.id) } : {}) };
      found++;
    }
    ss.keys = [...new Set([...(ss.keys || []), ...read.map((x) => x.id)])];
    if (read.length) ss.done = found > 0;
    this.store.save();
    log(`Intro detection for ${it.show || it.n} season ${it.s}: ${found} of ${inputs.length} episodes in ${Math.round((Date.now() - t0) / 1000)} s${bad.length ? ` — ${bad.length} couldn’t be read (${String(bad[0].error).replace(/https?:\/\/\S+/g, 'its address').slice(0, 120)})` : ''}`);
  }
}

module.exports = { Markers };
