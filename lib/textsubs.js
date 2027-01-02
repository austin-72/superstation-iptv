'use strict';
/**
 * A text subtitle track inside a film or episode (SRT, SubStation, MP4 text…), as WebVTT.
 *
 * Its lines are spread through the whole file, so ffmpeg has to read all of it: gigabytes, minutes from a provider.
 * (3.0.10: they were given only once all of it was read. A long film's took minutes to appear, and never did through
 * Cloudflare, which gives up after 100 seconds; nothing said why. And the reading went on for up to 15 minutes, on one
 * of the provider's connections, when whoever asked had long gone.) Now: what has been read so far is given at once and
 * the rest as it comes; reading starts from where the viewer is, then what's before; and it stops a minute and a half
 * after the last time somebody asked. A track read to the end is kept in the cache folder.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { HttpError } = require('./util');

const IDLE_MS = 90e3, KEEP_MS = 120e3, MOST_MS = 3 * 3600e3, MOST_TEXT = 64 << 20;
const TIME = /^(\d+):(\d\d):(\d\d)\.(\d{3}) --> (\d+):(\d\d):(\d\d)\.(\d{3})(.*)$/;
const ms = (h, m, s, f) => ((+h * 60 + +m) * 60 + +s) * 1000 + +f;
const stamp = (t) => { const z = (n, l = 2) => String(n).padStart(l, '0'); return `${z(Math.floor(t / 3600e3))}:${z(Math.floor(t / 60e3) % 60)}:${z(Math.floor(t / 1000) % 60)}.${z(t % 1000, 3)}`; };

class TextSubs {
  constructor(media, dir, { idleMs = IDLE_MS } = {}) {
    this.media = media; this.dir = dir; this.idleMs = idleMs;
    this.jobs = new Map(); // cache file → job
    this._reaper = setInterval(() => this._reap(), 10e3);
    this._reaper.unref();
  }
  file(input, track) { return path.join(this.dir, crypto.createHash('sha1').update(input + '#' + track).digest('hex') + '.vtt'); }
  /** Kept, or being read just now: no new connection is needed. */
  known(input, track) { const f = this.file(input, track); return this.jobs.has(f) || fs.existsSync(f); }

  /** The whole track, once it has been read. */
  async all(input, track, { headers, hold } = {}) {
    const f = this.file(input, track);
    if (!this.jobs.has(f) && fs.existsSync(f)) return require('./subtitles').tidyVtt(fs.readFileSync(f, 'utf8')); // (tidy: ones kept from before 3.0.10)
    const j = this._job(f, input, track, headers, 0, hold);
    await this._wait(j, () => false, MOST_MS);
    if (j.err) throw new HttpError(502, 'Couldn’t read that subtitle track');
    return this._text(j);
  }
  /**
   * What there is of it now. at: where the viewer is (s) — a new reading starts there, and an answer waits (wait ms at
   * most) until something from there on is known; got: what the page has had, as the last answer's `n` says.
   * → { cues: [[start, end, words, settings]…] (the ones after `got`), n, done }, { vtt, done: true } for a kept one,
   * or { again: true } when `got` was from a reading that is over (the page slept): it starts afresh.
   */
  async soon(input, track, { headers, at = 0, got = '', wait = 10e3, hold } = {}) {
    const f = this.file(input, track);
    const [id, had] = got.split('.');
    if (got && !(this.jobs.has(f) && this.jobs.get(f).id === id)) return { again: true };
    if (!this.jobs.has(f) && fs.existsSync(f)) return { vtt: await this.all(input, track), done: true };
    const j = this._job(f, input, track, headers, at, hold);
    if (!got) {
      await this._wait(j, () => j.list.some((c) => c[1] >= at), wait);
      if (!j.done) await this._wait(j, () => false, Math.min(500, wait)); // (the first lines come one by one: the next few with them, or all of a small file)
    }
    if (j.err && !j.list.length) throw new HttpError(502, 'Couldn’t read that subtitle track');
    return { cues: j.list.slice(+had || 0), n: `${j.id}.${j.list.length}`, done: j.done };
  }

  /**
   * The same from what the conversion playing the film has written aside (lib/sidesubs.js). s: that conversion. A track
   * it has read from the film's beginning to its end is kept, as one read on its own.
   */
  async beside(s, input, track, { at = 0, got = '', wait = 10e3 } = {}) {
    const a = s.aside, t = a.tracks.get(track), [id, had] = got.split('.');
    if (got && id !== s.id) return { again: true };
    const look = () => { a.poll(s.exited); return a.over || t.list.some((c) => c[1] >= at); };
    for (const till = Date.now() + (got ? 0 : wait); !look() && Date.now() < till;) await new Promise((ok) => setTimeout(ok, 150));
    if (a.over && !a.offset && s.code === 0 && t.list.length && !t.kept) {
      t.kept = true;
      const f = this.file(input, track), part = `${f}.${process.pid}.part`;
      fs.writeFile(part, this._text(t), (e) => { if (e) fs.unlink(part, () => {}); else fs.rename(part, f, () => {}); });
    }
    return { cues: t.list.slice(+had || 0), n: `${s.id}.${t.list.length}`, done: a.over };
  }

  _text(j) { return 'WEBVTT\n\n' + j.list.slice().sort((a, b) => a[0] - b[0]).map((c) => TextSubs.cue(c)).join('\n'); }
  /** One line from s to e (seconds) as a file has it → [start, end, words, place], or null when there's nothing to show. */
  static line(s, e, text) {
    const b = require('./subtitles').srtToVtt(`1\n00:00:01,000 --> 00:00:02,000\n${String(text).replace(/\r\n?/g, '\n').replace(/\n[ \t]*(?=\n)/g, '').trim()}\n`).split('\n'), i = b.findIndex((x) => TIME.test(x));
    const words = i < 0 ? '' : b.slice(i + 1).join('\n').trim();
    return words && e > s ? [Math.round(s * 1000) / 1000, Math.round(e * 1000) / 1000, words, TIME.exec(b[i])[9].trimEnd()] : null;
  }
  /** One line as WebVTT; id: its name. */
  static cue(c, id) { return `${id ? id + '\n' : ''}${stamp(Math.round(c[0] * 1000))} --> ${stamp(Math.round(c[1] * 1000))}${c[3] || ''}\n${c[2]}\n`; }

  _wait(j, enough, max) {
    j.at = Date.now();
    if (j.done || enough()) return Promise.resolve();
    j.waiting++;
    return new Promise((ok) => {
      const fin = () => { clearTimeout(t); j.wake.delete(look); j.waiting--; j.at = Date.now(); ok(); };
      const look = () => { if (j.done || enough()) fin(); };
      const t = setTimeout(fin, max);
      if (t.unref) t.unref();
      j.wake.add(look);
    });
  }

  /** hold: counts it among the connections held beside whoever watches, or throws when there's no room (lib/held.js). */
  _job(f, input, track, headers, at, hold) {
    let j = this.jobs.get(f);
    if (j) { j.at = Date.now(); return j; }
    // (Another track of the same film picked instead: the first one's reading isn't waited for any more.)
    for (const x of this.jobs.values()) if (!x.done && x.input === input && !x.waiting && Date.now() - x.at > 6000) this._stop(x);
    j = { id: crypto.randomBytes(4).toString('hex'), f, input, track, list: [], done: false, err: '', at: Date.now(), waiting: 0, wake: new Set(), proc: null, rest: '', size: 0, started: Date.now(), free: null };
    if (hold) j.free = hold(() => this._stop(j));
    this.jobs.set(f, j);
    const from = at > 120 ? Math.floor(at) - 10 : 0;
    (async () => {
      let ok = await this._read(j, headers, from, Infinity);
      // (A file that can't be read from the middle: from its start.)
      const none = !ok && !j.list.length;
      if (from && !j.stopped) ok = await this._read(j, headers, 0, none ? Infinity : from) && (ok || none);
      j.proc = null;
      if (j.free) j.free();
      j.err = ok ? '' : 'stopped';
      j.done = true; j.at = Date.now();
      for (const w of [...j.wake]) w();
      if (!ok && !j.list.length && this.jobs.get(f) === j) this.jobs.delete(f); // (asked again: tried again)
      if (!ok) return;
      // (Written beside it and renamed when whole: a request in between, or a full disk, got a cut-off file for good.)
      const part = `${f}.${process.pid}.part`;
      fs.writeFile(part, this._text(j), (e) => { if (e) fs.unlink(part, () => {}); else fs.rename(part, f, () => {}); });
    })();
    return j;
  }

  /** Reads the lines that start in [from, to) seconds. → whether the file was read to its end (or past `to`). */
  _read(j, headers, from, to) {
    const { srtToVtt } = require('./subtitles');
    // (As SRT: ffmpeg's own WebVTT forgets which lines go at the top, and leaves a "<" as it is. No moving of times: it
    // moved all of them when the first line starts before where the reading does.)
    const args = [...this.media._inputArgs(j.input, { headers, seek: from }), '-map', `0:s:${j.track}`, '-c:s', 'srt', '-avoid_negative_ts', 'disabled', '-flush_packets', '1', ...(to < Infinity ? ['-t', String(to + 5)] : []), '-f', 'srt', 'pipe:1'];
    j.rest = '';
    return new Promise((ok) => {
      let past = false, over = false;
      const take = (all) => {
        // (Up to the last line that has another after it: that one may not be all there yet.)
        let cut = all ? j.rest.length : -1;
        if (!all) { const re = /\n\n(?=\d+\n-?\d+:-?\d+:-?\d+,-?\d+ -->)/g; let m; while ((m = re.exec(j.rest))) cut = m.index + 2; }
        if (cut <= 0) return;
        for (const b of srtToVtt(j.rest.slice(0, cut)).split('\n\n')) {
          const i = b.indexOf('\n'), m = i > 0 && TIME.exec(b.slice(0, i));
          if (!m) continue; // (one that starts before `from`: its time is below zero)
          const s = ms(m[1], m[2], m[3], m[4]) + from * 1000, e = ms(m[5], m[6], m[7], m[8]) + from * 1000, words = b.slice(i + 1).trim();
          if (s >= to * 1000) { past = true; continue; }
          if (words && e > s) j.list.push([s / 1000, e / 1000, words, m[9].trimEnd()]);
        }
        j.rest = j.rest.slice(cut);
        for (const w of [...j.wake]) w();
      };
      const fin = (good) => { if (over) return; over = true; clearTimeout(timer); ok(good); };
      let p;
      try { p = j.proc = spawn(this.media.ffmpegBin, args, { stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ok(false); }
      const timer = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} }, MOST_MS);
      timer.unref();
      p.stdout.setEncoding('utf8');
      p.stdout.on('data', (d) => {
        j.rest += d; j.size += d.length;
        if (j.size > MOST_TEXT) { try { p.kill('SIGKILL'); } catch {} return; }
        take(false);
        if (past) { try { p.kill('SIGKILL'); } catch {} }
      });
      p.on('error', () => fin(false));
      p.on('close', (code) => { if (!past) take(true); fin(past || code === 0); });
    });
  }

  _stop(j) { j.stopped = true; this.jobs.delete(j.f); if (j.proc) { try { j.proc.kill('SIGKILL'); } catch {} } }
  _reap() {
    const now = Date.now();
    for (const j of [...this.jobs.values()]) {
      if (j.done ? now - j.at > KEEP_MS : !j.waiting && now - j.at > this.idleMs) this._stop(j);
    }
  }
  stopAll() { for (const j of [...this.jobs.values()]) this._stop(j); }
}

module.exports = { TextSubs };
