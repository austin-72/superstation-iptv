'use strict';
/**
 * The DVR: live TV recorded by this server, from the TV guide ("Record", "Record every episode") or right away from
 * the player ("Record this"). Kept in dvr.json; the files go to the recordings folder (Admin → DVR).
 *
 * A recording starts a minute early and ends a couple of minutes late (the admin's padding), uses one connection to
 * the channel's provider while it runs (it shows as "Recording" among the people watching, and is never bumped by
 * someone else), copies the stream as it comes (no converting), and if the stream drops it carries on in a new piece
 * as soon as it's back. When it ends the pieces are joined and, when possible, turned into an MP4 so it plays in any
 * browser with instant seeking. Waiting for a free connection: it keeps trying until the programme is over.
 *
 * Who may record (Admin → DVR): everyone, only priority profiles (and admins), or nobody. Recordings already made stay
 * watchable by their profile either way; scheduled ones of a profile that may no longer record are skipped.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { JsonFile } = require('./store');
const { HttpError, log, background } = require('./util');
const { scrub } = require('./errors');

const MIN = 60e3;
const MAX_LEN = 12 * 3600e3;      // the longest one recording may be
const SCAN_EVERY = 5 * MIN;       // series rules look at the guide this often
const AHEAD = 3 * 86400e3;        // …this far ahead
// (3.0.10: recordings lie beside everything else the server keeps — accounts, settings, what's been watched — and went on
// until the last byte: after that nothing could be saved any more. None starts with less than START free, and one that's
// running stops at LEAVE, to go on by itself once there's room.)
const START = 1e9, LEAVE = 500e6;
const UNDO = 90e3;  // (a recording taken away can be put back this long: its file goes after)
const HELD = /^(EBUSY|EPERM|EACCES)$/; // (what Windows says of a file something is reading)
const STUCK = 60e3; // (nothing recorded for this long: the stream is asked for again)
const FULL = 'The server’s disk is full. Recording goes on as soon as there’s room.';
const ACCESS = ['everyone', 'priority', 'off'];
const newId = () => crypto.randomBytes(9).toString('base64url');
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
/** What a guide puts round a programme's name when it's new or live. ("Every episode" of a name without it is those too; of "Live: …", the live ones.) */
const plain = (t) => norm(t).replace(/^(?:live|new|nouveau|neu|nuevo|nieuw|nuovo)\s*[:!]\s*/, '').replace(/\s*(?:\((?:live|new)\)|[\u1d2c-\u1d6a\u02b0-\u02b8\u2c7c\u2c7d]+)$/, '');
const isIts = (rule, p) => { const t = norm(rule.t); return norm(p.t) === t || plain(p.t) === t; };
/** An episode by its name and number, where the guide has them. */
const numbered = (x) => (x.st || x.ep ? norm(x.st) + '|' + norm(x.ep) : '');
/** …else by what it's about: the same words, the same episode (see storied). */
const story = (x) => { const d = norm(String(x.d || '').slice(0, 400)); return d.length < 40 ? '' : 'd:' + crypto.createHash('sha1').update(d).digest('base64url').slice(0, 12); };
/**
 * Which of a programme's airings are the same episode (3.4.0). Most guides give neither name nor number, and then every repeat was
 * recorded again: of a comedy shown eight times a day, five episodes, three of them twice. They do say what each is about. Not
 * where that's about the series (the same words each time, or in two airings one after the other). → (airing) => its episode, or ''.
 */
function storied(progs) {
  const n = new Map(), l = progs.slice().sort((a, b) => a.s - b.s);
  for (const p of l) { const d = story(p); if (d) n.set(d, (n.get(d) || 0) + 1); }
  for (let i = 1; i < l.length; i++) { const d = story(l[i]); if (d && d === story(l[i - 1]) && l[i].s - l[i - 1].e < 5 * MIN) n.delete(d); }
  const told = n.size > 1;
  return (p) => { const d = story(p); return numbered(p) || (told && d && n.get(d) <= Math.max(1, l.length / 2) ? d : ''); };
}

const DEFAULTS = {
  config: { access: 'everyone', dir: '', maxGB: 0, keepDays: 0, watchedDays: 0, pre: 1, post: 2 },
  recs: [],   // { id, pid, k, ch, t, st, ep, d, m?, s, e, pre, post, rule, state, at, started, ended, parts, file, size, drops, err, keep, pic?, until? (state 'deleted': its file goes then) }
  rules: [],  // { id, pid, k, ch, t, at, keepN? (only the latest N episodes are kept; 0 or absent: all) }
};

class Dvr {
  /**
   * deps: {
   *   ffmpeg: () => ({ bin, available, netArgs(input, headers) }),
   *   source: (k) => ({ input, headers, list, name }) | null      the channel's stream (null: it's gone)
   *   programmes: (k, from, to) => [{ s, e, t, st, ep, d }]        its guide, in real time (shift applied)
   *   ready?: () => bool                                           are the channels in (just after the server starts)?
   *   allowed: (pid) => bool                                       may this profile record? (uses the access setting)
   *   mayWatch?: (pid, k) => bool                                  may this profile still watch this channel?
   *   choose?: (rec, some, without?) => list id                   which list to record its channel from (some: there's some of it already)
   *   failed?: (rec) => void                                      nothing came from that one
   *   connFree: (k, recId, without?, from?) => bool                       is a provider connection free for this channel? (without: were that recording over)
   *   vcodec?: (file) => Promise<string>                           what a file's picture is ('hevc', …)
   *   notify?: (pid, rec, what) => void
   *   watchedAt?: (pid, recId) => ms                               when its profile watched it to the end (0: not yet)
   * }
   */
  constructor(dataDir, deps, { tick = 10e3 } = {}) {
    this.dataDir = dataDir;
    this.deps = deps;
    this.store = new JsonFile(path.join(dataDir, 'dvr.json'), DEFAULTS);
    this.procs = new Map(); // rec id → { proc, part, stopping }
    this.lastScan = 0;
    this._gone = new Map(); // series rules taken away since the start, for Undo
    this._late = new Map(); // files of recordings taken away while somebody watched them (Windows keeps them then) → whose
    this.now = () => Date.now();
    // Recordings that were running when the server stopped: carry on (if still on) or finish what's there.
    for (const r of this.store.data.recs) if (r.state === 'recording' || r.state === 'saving') r.state = 'resume';
    this._timer = setInterval(() => this.tick().catch((e) => log('DVR: ' + e.message)), tick);
    this._timer.unref();
  }

  /** Bytes free where the recordings go (Infinity: it can't be told — some network folders don't say). */
  room(dir) { try { const s = fs.statfsSync(fs.existsSync(dir) ? dir : this.dataDir); return s.blocks > 0 ? s.bavail * s.bsize : Infinity; } catch { return Infinity; } }

  get cfg() { return this.store.data.config; }
  get dir() { return this.cfg.dir || path.join(this.dataDir, 'recordings'); }
  /** A recording's own folder: where it started (so changing the setting mid-recording doesn't lose it). */
  dirOf(r) { return r.dir || this.dir; }
  save() { this.store.save(); }
  /** The server is stopping: end the recorders (what they wrote stays; they carry on in a new piece after the restart). */
  stop() { this.stopped = true; clearInterval(this._timer); for (const [, p] of this.procs) { try { p.proc.kill('SIGKILL'); } catch {} } this.procs.clear(); }

  setConfig(b) {
    // (A body of null or a list would crash below as a 500.)
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new HttpError(400, 'Send the settings as an object.');
    const c = this.cfg;
    if (b.access !== undefined) { if (!ACCESS.includes(b.access)) throw new HttpError(400, 'Unknown setting'); c.access = b.access; }
    if (b.dir !== undefined) {
      const d = String(b.dir || '').trim();
      if (d && !path.isAbsolute(d)) throw new HttpError(400, 'The folder must be a full path on the server, like /media/recordings.');
      if (d) { try { fs.mkdirSync(d, { recursive: true }); fs.accessSync(d, fs.constants.W_OK); } catch (e) { throw new HttpError(400, `The server can’t write to ${d} (${e.code || e.message}).`); } }
      c.dir = d;
    }
    const num = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
    if (b.maxGB !== undefined) c.maxGB = num(b.maxGB, 0, 100000);
    if (b.keepDays !== undefined) c.keepDays = num(b.keepDays, 0, 3650);
    if (b.watchedDays !== undefined) c.watchedDays = num(b.watchedDays, 0, 365);
    if (b.pre !== undefined) c.pre = num(b.pre, 0, 30);
    if (b.post !== undefined) c.post = num(b.post, 0, 120);
    this.save();
    return c;
  }

  // ------------------------------------------------------------ scheduling
  find(id) { return this.store.data.recs.find((r) => r.id === id) || null; }
  of(pid) { return this.store.data.recs.filter((r) => r.pid === pid); }
  rulesOf(pid) { return this.store.data.rules.filter((r) => r.pid === pid); }
  /** The same programme already wanted by this profile (or being recorded for it). */
  _dupe(pid, k, s, { forRule = false } = {}) {
    return this.store.data.recs.find((r) => r.pid === pid && r.k === k && Math.abs(r.s - s) < MIN && r.state !== 'cancelled' && r.state !== 'failed' && (r.state !== 'deleted' || forRule) && (forRule || (r.state !== 'skipped' && !r.stoppedEarly))) || null;
  }

  /** p: { k, ch, s, e, t, st?, ep?, d? } → the recording (scheduled, or started straight away when it's on now). */
  add(pid, p, { rule = '' } = {}) {
    const now = this.now();
    const s = Number(p.s), e = Number(p.e);
    if (!(s > 0) || !(e > s)) throw new HttpError(400, 'When is it on?');
    if (e - s > MAX_LEN) throw new HttpError(400, 'A recording can be at most 12 hours.');
    if (e <= now) throw new HttpError(400, 'That has already ended.');
    const dup = this._dupe(pid, p.k, s, { forRule: !!rule });
    if (dup) return dup;
    // (Asking again for an episode that was skipped: record it after all.)
    const skipped = !rule && this.store.data.recs.find((r) => r.pid === pid && r.k === p.k && Math.abs(r.s - s) < MIN && r.state === 'skipped');
    if (skipped) { skipped.state = 'scheduled'; skipped.err = ''; this.save(); if (s - skipped.pre * MIN <= now) this.tick().catch(() => {}); return skipped; }
    const r = {
      id: newId(), pid, k: String(p.k), ch: String(p.ch || ''), t: String(p.t || 'Recording').slice(0, 200),
      st: p.st ? String(p.st).slice(0, 200) : '', ep: p.ep ? String(p.ep).slice(0, 40) : '', d: p.d ? String(p.d).slice(0, 400) : '',
      ...(p.m ? { m: String(p.m).slice(0, 80) } : {}), // (the film it is, when the guide's was found: its poster stands for it)
      s, e, pre: this.cfg.pre, post: this.cfg.post, rule, state: 'scheduled', at: now, started: 0, ended: 0, parts: 0, file: '', size: 0, drops: 0, err: '', keep: false,
    };
    this.store.data.recs.push(r);
    this.save();
    if (s - r.pre * MIN <= now) this.tick().catch(() => {});
    return r;
  }

  /** "Record every episode": this title on this channel, whenever the guide has it. */
  addRule(pid, { k, ch, t }) {
    const title = String(t || '').trim().slice(0, 200);
    if (!title) throw new HttpError(400, 'Which programme?');
    let rule = this.store.data.rules.find((x) => x.pid === pid && x.k === k && norm(x.t) === norm(title));
    if (!rule) { rule = { id: newId(), pid, k: String(k), ch: String(ch || ''), t: title, at: this.now() }; this.store.data.rules.push(rule); this.save(); }
    this.scan(rule);
    return rule;
  }
  /** "Keep the latest N episodes" for a series rule (0: all of them). */
  setRule(pid, id, patch, admin) {
    const rule = this.store.data.rules.find((x) => x.id === id && (admin || x.pid === pid));
    if (!rule) throw new HttpError(404, 'Not found');
    if (patch && patch.keepN !== undefined) {
      const n = Math.max(0, Math.min(100, Math.round(Number(patch.keepN) || 0)));
      if (n) rule.keepN = n; else delete rule.keepN;
    }
    this.save();
    this._cleanup();
    return rule;
  }
  removeRule(pid, id, admin) {
    const rule = this.store.data.rules.find((x) => x.id === id && (admin || x.pid === pid));
    if (!rule) throw new HttpError(404, 'Not found');
    this.store.data.rules = this.store.data.rules.filter((x) => x !== rule);
    this._gone.set(id, rule);
    // Its upcoming recordings go too (ones made, or being made, stay).
    // (One waiting for a free connection hasn't recorded anything yet: it goes too, else it still started once one
    // was free, after the rule was deleted.)
    for (const r of this.store.data.recs) if (r.rule === id && (r.state === 'scheduled' || (r.state === 'waiting' && !r.parts))) r.state = 'cancelled';
    this._prune();
    this.save();
  }

  /** "Record every episode" back as it was (what it had recorded already isn't recorded again). */
  restoreRule(pid, id, admin) {
    const rule = this._gone.get(id);
    if (!rule || (!admin && rule.pid !== pid)) throw new HttpError(404, 'Not found');
    this._gone.delete(id);
    if (!this.store.data.rules.some((x) => x.pid === rule.pid && x.k === rule.k && norm(x.t) === norm(rule.t))) this.store.data.rules.push(rule);
    this.scan(rule);
    this.save();
    return rule;
  }

  /**
   * The guide changed since a programme was set to record (3.0.10): it follows, as a series' always did — one programme
   * chosen in the guide was recorded at the time it had then, and a film put back by a match was half missing. The same
   * title on the same channel, at its own time or else the nearest that overlaps it. One already running, of either
   * kind, isn't moved, but goes on for as long as its programme now does.
   */
  _follow() {
    const now = this.now(), taken = new Set();
    let changed = false;
    for (const r of this.store.data.recs.filter((x) => x.state === 'scheduled' || x.state === 'recording' || x.state === 'waiting').sort((a, b) => a.s - b.s)) {
      if (r.stoppedEarly || r.e <= now) continue;
      let progs = [];
      try { progs = this.deps.programmes(r.k, r.s - 6 * 3600e3, r.e + 6 * 3600e3) || []; } catch {}
      const ident = (x) => (x.st || x.ep ? norm(x.st) + '|' + norm(x.ep) : '');
      const same = progs.filter((p) => norm(p.t) === norm(r.t) && p.e - p.s <= MAX_LEN && (!ident(p) || !ident(r) || ident(p) === ident(r)));
      let p = same.find((x) => Math.abs(x.s - r.s) < MIN);
      if (!p && !(r.rule && r.state === 'scheduled')) { // (a series' is moved by its rule: scan)
        p = same.filter((x) => x.s < r.e && r.s < x.e && !taken.has(r.pid + r.k + x.s)).sort((a, b) => Math.abs(a.s - r.s) - Math.abs(b.s - r.s))[0];
      }
      if (!p) continue;
      taken.add(r.pid + r.k + p.s);
      const s = r.state === 'scheduled' ? p.s : r.s, e = r.state === 'scheduled' ? p.e : Math.max(r.e, Math.min(p.e, r.s + MAX_LEN));
      if (s !== r.s || e !== r.e) { log(`DVR: “${r.t}” is ${e > r.e ? 'on until later' : 'on at another time'} now, by the guide`); r.s = s; r.e = e; changed = true; }
    }
    if (changed) this.save();
  }

  /** Series rules: schedule their programmes in the guide (each episode once; a repeat of one already recorded is skipped). */
  scan(only) {
    const now = this.now();
    this.lastScan = now;
    if (!only) this._follow();
    for (const rule of only ? [only] : this.store.data.rules) {
      if (!this.deps.allowed(rule.pid) || (this.deps.mayWatch && !this.deps.mayWatch(rule.pid, rule.k))) continue;
      let progs = [];
      try { progs = this.deps.programmes(rule.k, now - 2 * 86400e3, now + AHEAD) || []; } catch {}
      const its = storied(progs.filter((p) => isIts(rule, p))); // (also by what was on already)
      progs = progs.filter((p) => p.e > now);
      const all = this.store.data.recs.filter((r) => r.rule === rule.id && r.state !== 'cancelled');
      const mine = all.filter((r) => r.state !== 'failed');
      // (One that began late, or had a piece missing, isn't had: its repeat is, whole. 3.4.0)
      const part = (r) => r.state === 'done' && !r.stoppedEarly && (r.started > r.s + 3 * MIN || r.lost > 3 * MIN);
      const seen = new Set(mine.filter((r) => !part(r)).flatMap((r) => [numbered(r), story(r)]).filter(Boolean));
      // (Episodes made and then deleted by the clean-up — "keep the latest N", days, space — count as had: else a
      // repeat of one was recorded again, and with "keep the latest 1" it then pushed out the newer episode.)
      for (const h of rule.had || []) seen.add(h);
      const mineProgs = progs.filter((q) => isIts(rule, q));
      for (const p of progs) {
        if (!isIts(rule, p) || p.e <= now) continue;
        if (all.some((r) => Math.abs(r.s - p.s) < MIN)) continue; // (this airing: already scheduled, skipped, made or failed)
        const ident = its(p);
        // The guide moved this airing (an updated guide shifts times by a few minutes): move the recording waiting
        // for it, instead of scheduling a second one of the same programme (two connections, two files).
        // (One the viewer skipped moves too, and stays skipped: else the shifted airing was scheduled again.)
        const moved = all.filter((r) => (r.state === 'scheduled' || r.state === 'skipped') && r.s < p.e && p.s < r.e && (!numbered(p) || !numbered(r) || numbered(r) === numbered(p)) &&
          !mineProgs.some((q) => Math.abs(q.s - r.s) < MIN)).sort((a, b) => Math.abs(a.s - p.s) - Math.abs(b.s - p.s))[0];
        if (moved && p.e - p.s <= MAX_LEN) { moved.s = p.s; moved.e = p.e; this.save(); continue; }
        if (ident && seen.has(ident) && !this._dupe(rule.pid, rule.k, p.s)) continue;
        try { this.add(rule.pid, { k: rule.k, ch: rule.ch, s: p.s, e: p.e, t: p.t, st: p.st, ep: p.ep, d: p.d, m: p.m }, { rule: rule.id }); if (ident) seen.add(ident); } catch {}
      }
      // An airing that wouldn't be whole, another programme being recorded then: the same episode at another time, when it's
      // on again with a connection free. (It was offered on the page of recordings, to whoever happened to look. 3.4.0)
      for (const id of this.clashes().keys()) {
        const r = this.find(id);
        if (!r || r.rule !== rule.id || r.state !== 'scheduled') continue;
        const was = [r.s, r.e], me = progs.find((p) => isIts(rule, p) && Math.abs(p.s - r.s) < MIN), ident = me && its(me);
        if (!ident) continue;
        for (const p of progs) {
          if (p.s <= now + 2 * MIN || p === me || !isIts(rule, p) || its(p) !== ident || p.e - p.s > MAX_LEN || this.store.data.recs.some((x) => x !== r && x.rule === rule.id && Math.abs(x.s - p.s) < MIN)) continue;
          r.s = p.s; r.e = p.e;
          if (!this.clashes().has(r.id)) { log(`DVR: “${r.t}” is recorded at another time it’s on: another recording has the connection`); this.save(); break; }
          [r.s, r.e] = was;
        }
      }
    }
  }

  /** Cancel (scheduled), stop and delete (recording), or delete (made). */
  remove(pid, id, admin) {
    const r = this.find(id);
    if (!r || (!admin && r.pid !== pid)) throw new HttpError(404, 'Not found');
    const p = this.procs.get(id);
    if (p) { p.stopping = 'delete'; this._kill(p); }
    // (A series episode made and deleted by its viewer counts as had, like one the clean-up deleted: else its repeat
    // was recorded again. Not one stopped early: the repeat is the chance to get all of it.)
    if (r.state === 'done' && !r.stoppedEarly) this._remember(r);
    this._deleteFiles(r);
    this._drop(r);
    this._prune();
    this.save();
  }
  /** Gone from the list. One episode of "every episode" that isn't over yet stays as "skipped" (hidden), so the
   *  rule doesn't schedule it again. */
  _drop(r) { r.state = r.rule && this.now() < this.endAt(r) && r.state !== 'done' ? 'skipped' : 'cancelled'; }
  /** Stop a recording now and keep what's there. */
  stopNow(pid, id, admin) {
    const r = this.find(id);
    if (!r || (!admin && r.pid !== pid)) throw new HttpError(404, 'Not found');
    // Waiting to carry on after the stream dropped: save what's there.
    if (r.state === 'waiting' && r.parts) { r.e = Math.min(r.e, this.now()); r.post = 0; r.stoppedEarly = true; r.state = 'saving'; this._finish(r); this.save(); return r; }
    if (r.state === 'scheduled' || r.state === 'waiting') { this._drop(r); this._prune(); this.save(); return r; }
    if (r.state !== 'recording') return r;
    r.e = Math.min(r.e, this.now()); r.post = 0; r.stoppedEarly = true;
    const p = this.procs.get(id);
    if (p) { p.stopping = 'stop'; this._kill(p); }
    this.save();
    return r;
  }
  /**
   * Taken away by its viewer, with a minute and a half to change their mind (3.2.0: Undo, instead of "Are you sure?"):
   * out of every list at once, its file after that. A full disk doesn't wait. → true: it can still be put back.
   */
  trash(pid, id, admin) {
    const r = this.find(id);
    if (!r || (!admin && r.pid !== pid)) throw new HttpError(404, 'Not found');
    if (r.state !== 'done' || this.room(this.dirOf(r)) < START) { this.remove(pid, id, admin); return false; }
    r.state = 'deleted'; r.until = this.now() + UNDO;
    this.save();
    return true;
  }
  restore(pid, id, admin) {
    const r = this.find(id);
    if (!r || r.state !== 'deleted' || (!admin && r.pid !== pid)) throw new HttpError(404, 'That recording isn’t here any more.');
    r.state = 'done'; delete r.until;
    this.save();
    return r;
  }
  /** Those whose time to be put back is over (all: every one, for the room). */
  _empty(all) {
    const now = this.now();
    for (const [f, id] of this._late) {
      const r = this.find(id);
      if (r && r.state !== 'cancelled' && r.state !== 'skipped') { this._late.delete(f); continue; } // (recorded after all)
      try { fs.unlinkSync(f); this._late.delete(f); } catch (e) { if (!HELD.test(e.code)) this._late.delete(f); }
    }
    for (const r of this.store.data.recs.filter((x) => x.state === 'deleted' && (all || !(x.until > now)))) { r.state = 'done'; delete r.until; this.remove(r.pid, r.id, true); }
  }
  /** It goes on so many minutes longer than its programme (a match that runs late): until now only the same late minutes for everything. 3.4.0 */
  setMore(pid, id, minutes, admin) {
    const r = this.find(id);
    if (!r || (!admin && r.pid !== pid)) throw new HttpError(404, 'Not found');
    if (!/^(scheduled|waiting|recording)$/.test(r.state) || r.stoppedEarly) throw new HttpError(409, 'That recording is over already.');
    const more = Math.max(0, Math.min(240, Math.round(Number(minutes) || 0)));
    r.post = Math.max(0, (r.post || 0) - (r.more || 0)) + more;
    if (more) r.more = more; else delete r.more;
    this.save();
    return r;
  }
  setKeep(pid, id, keep, admin) {
    const r = this.find(id);
    if (!r || (!admin && r.pid !== pid)) throw new HttpError(404, 'Not found');
    r.keep = !!keep;
    this.save();
    return r;
  }
  _prune() {
    // Cancelled entries leave the list (after the tick that might still need them).
    this.store.data.recs = this.store.data.recs.filter((r) => r.state !== 'cancelled' || this.procs.has(r.id));
  }

  // ------------------------------------------------------------ the clock
  startAt(r) { return r.s - (r.pre || 0) * MIN; }
  endAt(r) { return r.e + (r.post || 0) * MIN; }

  async tick() {
    // (3.0.10: the server has only just started and its channels aren't in yet — 20 seconds and more on a slow disk: every
    // recording under way at a restart, and any due just then, ended with "That channel isn't in the lists any more".)
    // (Asked only until they are: with every list taken out later, one under way was never stopped at its end.)
    if (this.deps.ready && !this._in && !(this._in = !!this.deps.ready())) return;
    const now = this.now();
    let dirty = false;
    this._empty();
    for (const r of this.store.data.recs) {
      if (r.state === 'failed' && r.saveAt && r.saveAt <= now && r.parts) { dirty = true; r.state = 'saving'; this._finish(r); continue; } // (see _finish: there may be room now)
      if (r.state === 'resume') { dirty = true; if (now < this.endAt(r) && this.deps.allowed(r.pid)) { r.state = 'waiting'; } else { r.state = 'saving'; this._finish(r); continue; } }
      if (r.state === 'scheduled' || r.state === 'waiting') {
        if (now >= this.endAt(r)) {
          dirty = true;
          if (r.parts) { r.state = 'saving'; this._finish(r); } else { r.err = r.full ? 'The server’s disk was full.' : r.state === 'waiting' ? r.why || 'There was no free connection to the provider.' : r.err || 'It didn’t start (was the server off?).'; r.state = 'failed'; this._note(r, 'failed'); }
          continue;
        }
        if (now < this.startAt(r)) continue;
        if (r.state === 'waiting' && r.retry > now) continue; // (a stream that keeps dying: not before its wait is over)
        if (!this.deps.allowed(r.pid)) { dirty = true; this._cantGoOn(r, 'Recording is turned off for this profile (Admin → DVR).'); continue; }
        dirty = true;
        this._start(r);
      } else if (r.state === 'recording' && now >= this.endAt(r)) {
        const p = this.procs.get(r.id);
        if (p && !p.stopping) { p.stopping = 'stop'; this._kill(p); }
        else if (!p) { r.state = 'saving'; this._finish(r); }
      } else if (r.state === 'recording') {
        const p = this.procs.get(r.id);
        if (p && !p.stopping && this.room(this.dirOf(r)) < LEAVE) { p.stopping = 'full'; this._kill(p); }
        // (3.0.10: a recorder that's running and gets nothing any more — an HLS channel whose provider started its
        // numbering again: ffmpeg waits for the old numbers, for hours — was left at it, and what was "recorded" ended
        // there. Ended, it carries on in a new piece, as after any other drop.)
        else if (p && !p.stopping && !p.stuck) {
          let size = 0;
          try { size = fs.statSync(this._part(r, p.part)).size; } catch {}
          if (size !== p.size) { p.size = size; p.grew = now; } else if (now - (p.grew || p.at) > STUCK) { p.stuck = true; log(`DVR: nothing has come for “${r.t}” for ${Math.round((now - (p.grew || p.at)) / 1000)} s: asking for the channel again`);
            // (The stream itself, with everything that's recorded from it: one that had joined it later kept it, this one joined it again, and so on, in turns.)
            for (const x of p.feed ? [...p.feed.taps] : [p]) { x.stuck = true; this._kill(x); }
          }
        }
      }
    }
    if (now - this.lastScan >= SCAN_EVERY) this.scan();
    if (dirty) this.save();
    this._cleanup();
  }

  // ------------------------------------------------------------ recording
  _part(r, n) { return path.join(this.dirOf(r), `${r.id}.${n}.ts`); }
  /** Is there anything of it yet? */
  _some(r) { for (let i = 0; i < r.parts; i++) { try { if (fs.statSync(this._part(r, i)).size > 0) return true; } catch {} } return false; }
  _start(r) {
    const ff = this.deps.ffmpeg();
    if (!ff || !ff.available) return this._cantGoOn(r, 'Recording needs ffmpeg on the server.');
    // (3.4.0: a channel that several lists have: from one with a connection free. It was the first list's, always, and waited
    // for that one — or wasn't recorded at all — while the same channel was there on the others. Once there's some of it, from
    // the same one: pieces of two copies don't go into one file.)
    const some = this._some(r);
    // (And another one of this very channel being recorded: the same stream goes into both, over one connection.)
    const mate = [...this.procs.values()].find((p) => p.feed && p.feed.k === r.k && !p.feed.over && !p.stopping && !p.stuck && (!some || !r.from || r.from === p.feed.from));
    if (mate) r.from = mate.feed.from; else if (this.deps.choose) r.from = this.deps.choose(r, some) || undefined;
    const src = this.deps.source(r.k, r.from);
    if (!src) return this._cantGoOn(r, 'That channel isn’t in the lists any more.');
    // (3.0.9: a channel its profile may no longer watch — a kids profile's, blocked or locked by the admin since: what
    // it had set to record, and its "every episode", went on recording it, to be watched like anything else.)
    if (this.deps.mayWatch && !this.deps.mayWatch(r.pid, r.k)) return this._cantGoOn(r, 'That isn’t available.');
    if (this.room(this.dirOf(r)) < START) this._empty(true);
    if (this.room(this.dirOf(r)) < START) return this._full(r);
    r.full = false;
    // (Tried again each minute until the programme is over, as without a connection: the account may be renewed by then.)
    const over = this.deps.over && this.deps.over(r.k);
    if (over) { if (r.err !== over) log(`DVR: “${r.t}” can’t be recorded: ${over}`); r.state = 'waiting'; r.err = r.why = over; r.retry = this.now() + 60e3; return; }
    delete r.why;
    if (!mate && !this.deps.connFree(r.k, r.id, undefined, r.from)) {
      let soon = false; // (one is on its way)
      // (3.0.9: two programmes one after the other, on a provider with one connection: the first one's end padding —
      // the minutes after it's over — kept the second waiting, and it began that much late, every time. A recording
      // whose programme has ended gives its connection up to one that is on; not for the other's early minute.)
      if (this.now() >= r.s) {
        // (Not one whose stream goes into another that's still on: that wouldn't free a connection.)
        const taps = (x) => { const p = this.procs.get(x.id); return p.feed ? [...p.feed.taps] : [p]; };
        const over = this.running().find((x) => x !== r && x.e <= this.now() && this.procs.has(x.id) && !this.procs.get(x.id).stopping && taps(x).every((p) => !p.r || p.r.e <= this.now()) && this.deps.connFree(r.k, r.id, x.id, this.deps.choose ? this.deps.choose(r, some, x.id) : undefined));
        if (over) { soon = true; const p = this.procs.get(over.id); for (const x of taps(over)) { (x.r || over).post = 0; x.stopping = 'stop'; this._kill(x); } p.proc.once('exit', () => { if (!this.stopped) this.tick().catch(() => {}); }); }
      }
      // (3.2.0: and its viewer hears of it, once: whoever is watching can still make way.)
      if (r.state !== 'waiting') { log(`DVR: “${r.t}” is waiting for a free connection`); if (!r.parts && this.now() >= r.s && !soon) this._note(r, 'waiting'); else r.tell = !r.parts; } else if (r.tell && this.now() >= r.s && !soon) { r.tell = false; this._note(r, 'waiting'); }
      r.state = 'waiting'; r.err = 'Waiting for a free connection to the provider…'; return;
    }
    if (!r.dir) r.dir = this.dir;
    try { fs.mkdirSync(r.dir, { recursive: true }); } catch (e) { return this._cantGoOn(r, `Can’t write to the recordings folder (${e.code || e.message}).`); }
    const n = r.parts;
    r.parts++;
    const out = this._part(r, n);
    if (mate) { this._tap(r, n, mate.feed); return; }
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', ...ff.netArgs(src.input, src.headers)];
    if (/^https?:/i.test(src.input)) args.push('-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '10', '-rw_timeout', '20000000');
    args.push('-fflags', '+genpts+discardcorrupt', '-i', src.input, '-map', '0:v?', '-map', '0:a?', '-c', 'copy', '-f', 'mpegts');
    if (this._shared(r)) {
      const proc = spawn(ff.bin, [...args, 'pipe:1'], { stdio: ['ignore', 'pipe', 'pipe'] });
      const feed = { k: r.k, from: r.from, proc, taps: new Set(), n: 0, over: false };
      proc.stderr.on('data', (d) => { for (const p of feed.taps) p.errText = (p.errText + d).slice(-600); });
      proc.stdout.on('data', (d) => {
        let wait = 0;
        // (Each from the beginning of one of the stream's packets, of 188 bytes: it may have joined in the middle of one.)
        for (const p of feed.taps) { const skip = p.skip; p.skip = 0; if (!p.out.write(skip ? d.subarray(skip) : d)) { wait++; p.out.once('drain', () => { if (!--wait) proc.stdout.resume(); }); } }
        feed.n += d.length;
        if (wait) proc.stdout.pause();
      });
      const end = () => { if (feed.over) return; feed.over = true; for (const p of [...feed.taps]) this._untap(p); };
      proc.on('error', (e) => { feed.over = true; for (const p of [...feed.taps]) { this.procs.delete(p.r.id); p.out.destroy(); this._cantGoOn(p.r, 'The recorder couldn’t start: ' + e.message); } this.save(); });
      proc.on('close', end);
      this._tap(r, n, feed);
      return;
    }
    args.push('-y', out);
    const proc = spawn(ff.bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    const p = { proc, part: n, stopping: '', errText: '', at: this.now() };
    proc.stderr.on('data', (d) => { p.errText = (p.errText + d).slice(-600); });
    this._began(r, p);
    proc.on('error', (e) => { this.procs.delete(r.id); this._cantGoOn(r, 'The recorder couldn’t start: ' + e.message); this.save(); });
    proc.on('exit', () => this._ended(r, p));
  }
  _began(r, p) {
    this.procs.set(r.id, p);
    if (!r.started) r.started = this.now();
    if (r.broke) { r.lost = (r.lost || 0) + Math.max(0, this.now() - r.broke); delete r.broke; }
    r.state = 'recording'; r.err = '';
    if (p.part === 0) { log(`DVR: recording “${r.t}” (${r.ch || r.k})${p.feed && p.feed.taps.size > 1 ? ', from the stream that’s being recorded already' : ''}`); this._note(r, 'started'); }
  }
  /**
   * Is anything else of this channel set to record while this one is (3.4.0)? Two episodes one after the other — the first's
   * last minutes are the second's early ones — or the same programme for two people. Each took a connection of its own:
   * on a provider that allows one, the first lost its end, the second its beginning, or all of it.
   * Then ffmpeg hands the stream to this server, which writes it to each one's file. (Alone: ffmpeg writes the file. Not where an
   * account allows one connection: what's asked for while it runs can still join it there.)
   */
  _shared(r) {
    let l = null;
    try { const ls = (this.deps.limitsOf ? this.deps.limitsOf(r) : [this.deps.limitOf && this.deps.limitOf(r.k)]).filter(Boolean); l = ls.find((x) => r.from && x.list === r.from) || ls[0]; } catch {}
    return (!!l && l.limit === 1) || this.store.data.recs.some((x) => x !== r && x.k === r.k && (x.state === 'scheduled' || x.state === 'waiting' || x.state === 'recording') && this.startAt(x) < this.endAt(r) && this.endAt(x) > this.startAt(r));
  }
  /** Records from that stream too, in its own file. */
  _tap(r, n, feed) {
    const p = { r, proc: feed.proc, feed, part: n, stopping: '', errText: '', at: this.now(), out: fs.createWriteStream(this._part(r, n)), skip: (188 - feed.n % 188) % 188 };
    p.out.on('error', (e) => { p.errText += `\n${e.code === 'ENOSPC' ? 'No space left' : e.message}`; if (feed.taps.has(p)) this._untap(p); });
    feed.taps.add(p);
    this._began(r, p);
  }
  /** That one is over, or the stream is. */
  _untap(p) {
    const feed = p.feed;
    if (!feed.taps.delete(p)) return;
    let left = 1;
    const done = () => { if (--left <= 0 && !p.gone) { p.gone = true; this._ended(p.r, p); } };
    // (The last one from it has its connection until ffmpeg has gone, as one that's recorded alone: what began at that very
    // moment on an account of one was refused by the provider.)
    if (!feed.taps.size && !feed.over) {
      feed.over = true;
      if (feed.proc.exitCode === null && feed.proc.signalCode === null) { left++; p.last = true; feed.proc.once('exit', () => { p.last = false; done(); }); }
      this._end(feed.proc);
    }
    if (feed.proc.stdout) feed.proc.stdout.resume(); // (it may have waited for this one)
    if (p.out.destroyed) return setImmediate(done);
    p.out.on('close', done); p.out.end();
  }
  /** Does this one ride on the stream another recording began? (One connection for both: lib/routes-p12.js.) */
  rides(r) { const p = this.procs.get(r.id); return !!(p && p.feed && !p.last && [...p.feed.taps][0] !== p); }
  _ended(r, p) {
    if (this.stopped) return; // (the server is stopping: it carries on after the restart)
    if (this.procs.get(r.id) === p) this.procs.delete(r.id); // (not a newer recorder started for it meanwhile)
    if (p.stopping === 'delete') {
      // (Asked for again meanwhile — a skipped episode recorded after all — and already started in a new piece:
      // deleting now would take that piece too.)
      if (r.state === 'cancelled' || r.state === 'skipped') this._deleteFiles(r);
      // (Its entry was kept while the recorder ran: it can leave the list now.)
      if (r.state === 'cancelled' && !this.procs.has(r.id)) { this._prune(); this.save(); }
      return;
    }
    if (r.state === 'failed') return;
    // (The disk filled up, before or after this noticed: not the stream's doing, and the provider isn't asked again
    // and again for what there's no room for.)
    if (r.state === 'recording' && this.now() < this.endAt(r) - 2000 && (p.stopping === 'full' || (!p.stopping && (/No space left|Disk quota exceeded/i.test(p.errText) || this.room(this.dirOf(r)) < LEAVE)))) { r.retry = this.now() + 30e3; this._full(r); this.save(); return; }
    if (!p.stopping && r.state === 'recording' && this.now() < this.endAt(r) - 2000) {
      // The stream dropped: carry on in a new piece (a few seconds later, or on the next tick).
      r.drops++; r.broke = this.now();
      // (ffmpeg's own words can name the address, with its sign-in: whoever set it to record reads them.)
      r.err = scrub(p.errText.trim().split('\n').pop() || 'The stream stopped').slice(0, 200);
      r.state = 'waiting';
      // A stream that dies straight away again and again (gone at the provider): wait longer each time, up to a
      // minute, instead of asking the provider every few seconds.
      r.quick = this.now() - p.at < 15000 ? (r.quick || 0) + 1 : 0;
      if (this.deps.failed && !this._some(r)) this.deps.failed(r); // (another list's copy next)
      const wait = Math.min(60000, 3000 * Math.pow(2, Math.max(0, r.quick - 1)));
      r.retry = this.now() + wait;
      this.save();
      setTimeout(() => { if (!this.stopped && r.state === 'waiting' && this.now() < this.endAt(r)) { this._start(r); this.save(); } }, wait).unref();
      return;
    }
    r.state = 'saving';
    this.save();
    this._finish(r);
  }
  /** No room on the disk: it waits for some (looked at again at every tick), and its viewer is told, once. */
  _full(r) {
    if (!r.full) { log(`DVR: “${r.t}” isn’t being recorded: the disk is full`); this._note(r, 'full'); }
    r.full = true; r.state = 'waiting'; r.err = FULL;
  }
  /** It can't (re)start: fail it, or, when part of it was already recorded, save that part. */
  _cantGoOn(r, err) {
    r.err = err;
    if (r.parts) { r.state = 'saving'; this._finish(r); } else { r.state = 'failed'; this._note(r, 'failed'); }
  }
  _kill(p) { if (p.feed) this._untap(p); else this._end(p.proc); }
  _end(proc) {
    try { proc.kill('SIGINT'); } catch {}
    setTimeout(() => { try { proc.kill('SIGKILL'); } catch {} }, 8000).unref();
  }

  /** Joins the pieces into one file, then makes it an MP4 when the streams allow (else it stays MPEG-TS). */
  async _finish(r) {
    // (Deleted while it was being saved: what was made so far goes too, and it isn't "done".)
    const gone = () => { if (r.state !== 'cancelled' && r.state !== 'skipped') return false; this._deleteFiles(r); return true; };
    let joining = false;
    try {
      const parts = [];
      for (let i = 0; i < Math.max(r.parts, 1); i++) { const f = this._part(r, i); try { if (fs.statSync(f).size > 0) parts.push(f); } catch {} }
      let ts = path.join(this.dirOf(r), `${r.id}.ts`);
      const there = (f) => { try { return fs.statSync(f).size > 1024; } catch { return false; } };
      if (!parts.length) {
        // (The server stopped while it was being saved: the pieces were already joined.)
        const mp4 = path.join(this.dirOf(r), `${r.id}.mp4`);
        if (!there(ts) && there(mp4)) { r.file = mp4; r.size = fs.statSync(mp4).size; r.ended = r.ended || this.now(); r.state = 'done'; this.save(); this._note(r, 'done'); return; }
        if (!there(ts)) { r.state = 'failed'; r.err = r.err || 'Nothing was recorded.'; this.save(); this._note(r, 'failed'); return; }
      } else if (parts.length === 1) {
        // (3.2.0: Windows doesn't let a file be renamed while something reads it, and it can be watched as it's recorded now:
        // whoever was still watching at its end cost everybody the recording — "Couldn't save it" — for good. Used as it's called.)
        try { fs.renameSync(parts[0], ts); } catch (e) { if (!HELD.test(e.code)) throw e; ts = parts[0]; }
      } else {
        // MPEG-TS pieces join by putting them one after the other.
        // (A write that fails, e.g. the disk is full, ends the saving with that error instead of leaving it stuck.)
        joining = true;
        // (Said before it's tried: the last of the room would go, and everything else the server saves with it.)
        if (this.room(this.dirOf(r)) < parts.reduce((n, f) => n + fs.statSync(f).size, 0) + LEAVE) throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
        const out = fs.createWriteStream(ts);
        const broke = new Promise((ok, no) => out.on('error', no));
        broke.catch(() => {});
        for (const f of parts) {
          const rs = fs.createReadStream(f);
          try { await Promise.race([broke, new Promise((ok, no) => { rs.on('error', no); rs.on('end', ok); rs.pipe(out, { end: false }); })]); } finally { rs.destroy(); }
        }
        await Promise.race([broke, new Promise((ok) => out.end(ok))]);
        joining = false;
        if (gone()) return;
        for (const f of parts) this._take(r, f);
      }
      r.file = ts;
      const ff = this.deps.ffmpeg();
      // (As big again while it's made: without the room for it, it stays as it was recorded.)
      if (ff && ff.available && this.room(this.dirOf(r)) >= fs.statSync(ts).size * 1.02 + LEAVE) {
        const mp4 = path.join(this.dirOf(r), `${r.id}.mp4`);
        // (3.0.10: HEVC marked the way Apple's players take it, "hvc1": they refused the file as it was.)
        const hevc = this.deps.vcodec ? /^(hevc|h265)$/.test((await Promise.resolve(this.deps.vcodec(ts)).catch(() => '')) || '') : false;
        const ok = await new Promise((done) => {
          const p = background(spawn(ff.bin, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-fflags', '+genpts', '-i', ts, '-map', '0:v?', '-map', '0:a?', '-c', 'copy', ...(hevc ? ['-tag:v', 'hvc1'] : []), '-movflags', '+faststart', '-f', 'mp4', '-y', mp4], { stdio: 'ignore' }));
          p.on('error', () => done(false));
          p.on('exit', (code) => done(code === 0));
        });
        if (gone()) return;
        let good = false;
        try { good = ok && fs.statSync(mp4).size > 1024; } catch {}
        if (good) { this._take(r, ts); r.file = mp4; } else { try { fs.unlinkSync(mp4); } catch {} }
      }
      try { r.size = fs.statSync(r.file).size; } catch { r.size = 0; }
      r.ended = this.now();
      if (r.saveAt) { r.err = ''; delete r.saveAt; }
      r.state = 'done';
      log(`DVR: saved “${r.t}” (${(r.size / 1e9).toFixed(2)} GB${r.drops ? `, the stream dropped ${r.drops}×` : ''})`);
      this._note(r, 'done');
    } catch (e) {
      // (The half-joined file goes; the pieces stay.)
      if (joining) { try { fs.unlinkSync(path.join(this.dirOf(r), `${r.id}.ts`)); } catch {} }
      if (gone()) return;
      r.state = 'failed'; r.err = joining && /^(ENOSPC|EDQUOT)$/.test(e.code) ? `The server’s disk is full (${e.code}), so its pieces can’t be put together. Make some room on it: it’s tried again every 10 minutes.` : 'Couldn’t save it: ' + e.message;
      // (Its viewer is told, as when it fails any other way.)
      if (!r.saveAt) this._note(r, 'failed');
      // (3.0.9: no room to join its pieces — a second copy of it all, for a moment — isn't the end of it: everything
      // was recorded, but its pieces were only left to be deleted a week later, however soon there was room again.
      // Tried again every 10 minutes while they're there: see tick.)
      if (joining && /^(ENOSPC|EDQUOT)$/.test(e.code)) r.saveAt = this.now() + 10 * MIN;
      else delete r.saveAt;
    }
    this.save();
  }
  _deleteFiles(r) {
    const files = [r.file, path.join(this.dirOf(r), `${r.id}.ts`), path.join(this.dirOf(r), `${r.id}.mp4`), this.picFile(r)];
    for (let i = 0; i < Math.max(r.parts, 1); i++) files.push(this._part(r, i));
    for (const f of files) if (f) { try { fs.unlinkSync(f); this._late.delete(f); } catch (e) { if (HELD.test(e.code)) this._late.set(f, r.id); else this._late.delete(f); } }
  }
  /** A series episode deleted by the clean-up: remember it on its rule, so a repeat isn't recorded again. */
  _remember(r) {
    if (!r.rule || !(numbered(r) || story(r))) return;
    const rule = this.store.data.rules.find((x) => x.id === r.rule);
    if (!rule) return;
    const ids = [numbered(r), story(r)].filter(Boolean);
    rule.had = (rule.had || []).filter((x) => !ids.includes(x)).concat(ids).slice(-300);
  }
  _note(r, what) { try { if (this.deps.notify) this.deps.notify(r.pid, r, what); } catch {} }

  /** A file of a recording that isn't needed any more. One that's still being read (Windows keeps it then) goes later: _cleanup. */
  _take(r, f) { try { fs.unlinkSync(f); return true; } catch (e) { if (HELD.test(e.code) && !(r.left || []).includes(path.basename(f))) r.left = [...(r.left || []), path.basename(f)]; return !HELD.test(e.code); } }

  /**
   * Old recordings go after the admin's number of days, watched ones that many days after they were watched, a series'
   * beyond the number of episodes its rule keeps, and the oldest first when they take more than the limit. One marked
   * "keep" is never deleted by any of these.
   */
  _cleanup() {
    const now = this.now();
    const c = this.cfg;
    let changed = false;
    for (const r of this.store.data.recs) if (r.left && r.state === 'done') {
      const was = r.left; r.left = [];
      for (const f of was) if (path.join(this.dirOf(r), f) !== r.file) this._take(r, path.join(this.dirOf(r), f));
      if (r.left.length !== was.length) changed = true;
      if (!r.left.length) delete r.left;
    }
    const done = this.store.data.recs.filter((r) => r.state === 'done');
    const drop = (r) => { this._remember(r); this._deleteFiles(r); r.state = 'cancelled'; changed = true; };
    if (c.watchedDays > 0 && this.deps.watchedAt) {
      for (const r of done) {
        if (r.keep || r.state !== 'done') continue;
        let w = 0;
        try { w = this.deps.watchedAt(r.pid, r.id) || 0; } catch {}
        if (w && now - w > c.watchedDays * 86400e3) drop(r);
      }
    }
    for (const rule of this.store.data.rules) {
      if (!(rule.keepN > 0)) continue;
      const mine = done.filter((r) => r.rule === rule.id && r.state === 'done' && !r.keep).sort((a, b) => (b.ended || b.e) - (a.ended || a.e));
      for (const r of mine.slice(rule.keepN)) drop(r);
    }
    if (c.keepDays > 0) for (const r of done) if (r.state === 'done' && !r.keep && now - (r.ended || r.e) > c.keepDays * 86400e3) drop(r);
    if (c.maxGB > 0) {
      let total = done.filter((r) => r.state === 'done').reduce((a, r) => a + (r.size || 0), 0);
      for (const r of done.filter((x) => x.state === 'done' && !x.keep).sort((a, b) => (a.ended || a.e) - (b.ended || b.e))) {
        if (total <= c.maxGB * 1e9) break;
        total -= r.size || 0; drop(r);
      }
    }
    // Failed and missed ones are listed for a week.
    for (const r of this.store.data.recs) if (r.state === 'failed' && now - this.endAt(r) > 7 * 86400e3) { this._deleteFiles(r); r.state = 'cancelled'; changed = true; }
    for (const r of this.store.data.recs) if (r.state === 'skipped' && now > this.endAt(r)) { r.state = 'cancelled'; changed = true; }
    if (changed) { this._prune(); this.save(); }
  }

  // ------------------------------------------------------------ for the rest of the server
  /**
   * Channels' keys changed in the catalogue (map: old key → new key; 3.0.9): what's scheduled, and "every episode",
   * goes on with the channel. ("That channel isn't in the lists any more", for one that plays fine: its key is
   * another list's copy's once that list comes first.)
   */
  migrateKeys(map) {
    let n = 0;
    for (const x of [...this.store.data.recs, ...this.store.data.rules]) { const to = map.get(x.k), film = x.m && map.get(x.m); if (to) { x.k = to; n++; } if (film) { x.m = film; n++; } } // (m: the film it is, for its poster)
    if (n) this.save();
    return n;
  }
  /** Recordings running now, as "viewers" of their channel (they use a provider connection). */
  running() { return this.store.data.recs.filter((r) => r.state === 'recording'); }
  /** A picture out of a recording, beside its file. */
  picFile(r) { return path.join(this.dirOf(r), `${r.id}.jpg`); }
  /** One that's being recorded and can be watched already: its pieces so far, and how long they are (seconds); or null. */
  growing(r) {
    if (!r || !(r.state === 'recording' || r.state === 'waiting') || !r.parts || !r.started) return null;
    const parts = [];
    for (let i = 0; i < r.parts; i++) { const f = this._part(r, i); try { if (fs.statSync(f).size > 200000) parts.push(f); } catch {} }
    if (!parts.length) return null;
    // (One piece: read on as it grows. More, after the stream dropped: those there are now, one behind the other.)
    return { path: parts.length === 1 ? parts[0] : 'concat:' + parts.join('|'), follow: parts.length === 1 && r.state === 'recording', secs: Math.max(1, (this.now() - r.started) / 1000) };
  }
  /** The file of a finished recording ({ path }), for playing it. */
  fileOf(id) {
    const r = this.find(id), g = this.growing(r);
    if (g) return g;
    if (!r || r.state !== 'done' || !r.file) return null;
    try { fs.accessSync(r.file); } catch { return null; }
    return { path: r.file };
  }
  /**
   * How much there's room for: bytes free for recordings, and hours at what an hour has taken here so far (2.5 GB until
   * there are some). limited: the admin's own limit, where the oldest make room for the new.
   */
  space() {
    const recs = this.store.data.recs, done = recs.filter((r) => r.state === 'done' && r.size > 0 && r.ended > r.started && r.started);
    let bytes = 0, secs = 0;
    for (const r of done.slice(-60)) { bytes += r.size; secs += (r.ended - r.started) / 1000; }
    const hour = secs > 1800 && bytes > 0 ? bytes / secs * 3600 : 2.5e9;
    const used = recs.reduce((a, r) => a + (r.state === 'done' ? r.size || 0 : 0), 0), room = this.room(this.dir), disk = Number.isFinite(room) ? Math.max(0, room - START) : -1;
    const max = this.cfg.maxGB > 0 ? this.cfg.maxGB * 1e9 : 0, left = max ? Math.max(0, max - used) : -1;
    const free = left < 0 ? disk : disk < 0 ? left : Math.min(left, disk);
    // (What's set to record until the guide ends, of everybody's: does it still fit?)
    const now = this.now();
    let need = 0;
    for (const r of recs) if (r.state === 'scheduled' || r.state === 'waiting' || r.state === 'recording') need += Math.max(0, this.endAt(r) - Math.max(now, this.startAt(r))) / 3600e3 * hour;
    return { used, free, hours: free < 0 ? -1 : free / hour, limited: max > 0 && (disk < 0 || left <= disk), short: disk >= 0 && need > disk ? Math.max(1, Math.round((need - disk) / hour)) : 0 };
  }
  /**
   * What's coming up that has no connection to begin with, by what's set to record now: each provider allows so many at a
   * time, and who begins first has one until its programme is over (as _start does it). → Map id → { with: title, from: ms
   * (when one is free, 0: not before it's over), limit }. people watching aren't known ahead.
   */
  clashes() {
    const out = new Map(), at = new Map(), now = this.now();
    if (!this.deps.limitOf && !this.deps.limitsOf) return out;
    const list = this.store.data.recs.filter((r) => r.state === 'recording' || ((r.state === 'scheduled' || r.state === 'waiting') && this.endAt(r) > now));
    const begins = (r) => (r.state === 'recording' ? 0 : Math.max(now, this.startAt(r)));
    list.map((r, i) => ({ r, i })).sort((a, b) => begins(a.r) - begins(b.r) || a.i - b.i).forEach(({ r }) => {
      // (limitsOf: each list that has its channel, 3.4.0 — one with a connection free then will do.)
      let ls = [];
      try { ls = (this.deps.limitsOf ? this.deps.limitsOf(r) : [this.deps.limitOf(r.k)]).filter(Boolean); } catch {}
      if (!ls.length || ls.some((x) => !x.limit)) return;
      const from = begins(r), onOf = (x) => at.get(x.list) || at.set(x.list, []).get(x.list);
      // (The same channel's, one going over into the other: one connection. Not when that one began alone: _shared.)
      const mate = ls.map((x) => onOf(x).find((y) => y.k === r.k && y.to + y.post > from && (!y.p || y.p.feed))).find(Boolean);
      if (mate) { if (r.e > mate.to) { mate.to = r.e; mate.t = r.t; mate.post = (r.post || 0) * MIN; } return; }
      const me = { to: r.e, t: r.t, k: r.k, post: (r.post || 0) * MIN, p: this.procs.get(r.id) };
      const busyOn = (x) => onOf(x).filter((y) => y.to > Math.max(from, r.s)).sort((a, b) => a.to - b.to);
      const open = ls.find((x) => busyOn(x).length < x.limit);
      if (open) { onOf(open).push(me); return; }
      const l = ls[0], on = onOf(l), busy = busyOn(l);
      const free = busy[busy.length - l.limit].to, last = busy[busy.length - l.limit];
      if (free < r.e) { on.push(me); out.set(r.id, { with: last.t, from: free, limit: l.limit }); } else out.set(r.id, { with: last.t, from: 0, limit: l.limit });
    });
    return out;
  }
  usage() {
    const done = this.store.data.recs.filter((r) => r.state === 'done');
    let free = 0;
    try { const s = fs.statfsSync(fs.existsSync(this.dir) ? this.dir : this.dataDir); free = s.bavail * s.bsize; } catch {}
    return { count: done.length, bytes: done.reduce((a, r) => a + (r.size || 0), 0), free, dir: this.dir };
  }
  /** Minutes of its programme that aren't in it: begun late (no connection free), or while the stream was gone. Not what was left out on purpose. */
  missing(r) { return r.state !== 'done' || !r.started ? 0 : Math.round((Math.max(0, Math.min(r.started, r.e) - Math.max(r.s, r.at || 0)) + (r.lost || 0)) / MIN); }
  /** What a device sees of a recording. */
  view(r) {
    return { id: r.id, k: r.k, ch: r.ch, t: r.t, st: r.st, ep: r.ep, d: r.d, s: r.s, e: r.e, state: r.state, rule: r.rule || '', started: r.started, ended: r.ended, size: r.size, drops: r.drops, err: r.err, full: r.state === 'waiting' && !!r.full, keep: !!r.keep, ...(r.more ? { more: r.more } : {}), ext: r.file ? path.extname(r.file).slice(1) : '', ...(r.m ? { m: r.m } : {}), ...(r.pic ? { pic: 1 } : {}), ...(r.stoppedEarly ? { cut: 1 } : {}), ...(this.missing(r) >= 2 ? { miss: this.missing(r) } : {}), ...((g) => (g ? { grow: Math.round(g.secs) } : {}))(this.growing(r)) };
  }
}

module.exports = { Dvr, ACCESS };
