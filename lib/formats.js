'use strict';
// What was found inside a film's or an episode's file: its picture's and its sound's format, how tall it is. Kept, so the next
// start of it knows at once whether a device can play it as it is, and what the conversion has to do.
//
// The looks inside were remembered for ten minutes and lost with a restart. A console was handed each episode of a series
// straight from its provider again, 12 seconds each time until it was clear that it couldn't play that sound either, though
// the episode before had been looked into and converted a quarter of an hour earlier. The episodes of a series on one list
// come out of one machine: when the ones looked into are alike, one that wasn't is taken to be like them. (3.2.1)
const path = require('path');
const { JsonFile } = require('./store');

const KEEP = 5000, KEEP_KIN = 2000; // (files, and series: the ones used last)
const AGE = 90 * 86400e3;
const FIELDS = ['v', 'a', 'pix', 'tr'];
const word = (x) => String(x || '').toLowerCase().replace(/[^\w.+-]/g, '').slice(0, 20);
/** An address's kind of file ("mkv", "mp4"), or ''. */
const extOf = (url) => ((String(url || '').split(/[?#]/)[0].match(/\.([a-z0-9]{2,5})$/i) || [])[1] || '').toLowerCase();

class Formats {
  constructor(dataDir, { now = Date.now } = {}) {
    this.now = now;
    this.f = new JsonFile(path.join(dataDir, 'formats.json'), { m: {}, kin: {} }, { delay: 20000, background: true });
    const d = this.f.data;
    for (const k of ['m', 'kin']) if (!d[k] || typeof d[k] !== 'object' || Array.isArray(d[k])) d[k] = {};
  }
  /** Series, list and kind of file: what an episode's relatives share. */
  static kin(list, show, url) { return show && list ? `${list}|${show}|${extOf(url)}` : ''; }

  /** pr: a look inside (lib/media.js probe). kin: Formats.kin(…) for an episode. */
  note(id, pr, kin = '') {
    if (!id || !pr || !pr.vcodec || !(pr.height > 0)) return false;
    const x = { v: word(pr.vcodec), a: word(pr.acodec), pix: word(pr.pixfmt), tr: word(pr.transfer), h: Math.round(pr.height), w: Math.round(pr.width || 0), at: this.now() };
    const { m, kin: ks } = this.f.data, had = m[id];
    m[id] = x;
    if (kin) {
      const k = ks[kin], same = k && FIELDS.every((f) => k[f] === x[f]);
      // (n: how many in a row were alike. Another kind among them starts the count again.)
      if (!same) ks[kin] = { ...x, n: 1 };
      else ks[kin] = { ...k, at: x.at, h: Math.max(k.h || 0, x.h), w: Math.max(k.w || 0, x.w), n: k.n + (had && FIELDS.every((f) => had[f] === x[f]) ? 0 : 1) };
    }
    this._trim(m, KEEP); this._trim(ks, KEEP_KIN);
    this.f.save();
    return true;
  }
  /** This very file, as it was found: { v, a, pix, tr, h, w }, or null. */
  get(id) { return this._fresh(this.f.data.m[id]); }
  /** An episode nobody has looked into, as its relatives are: the same, with n, how many of them were alike in a row. */
  like(kin) { return kin ? this._fresh(this.f.data.kin[kin]) : null; }
  /** What was found in this list's files since then is forgotten, as in lib/copyfit.js CopyLens. */
  forget(list, since) {
    let n = 0;
    for (const [o, mark] of [[this.f.data.m, list + ':'], [this.f.data.kin, list + '|']]) for (const k of Object.keys(o)) if (k.startsWith(mark) && o[k].at > since) { delete o[k]; n++; }
    if (n) this.f.save();
    return n;
  }
  _fresh(x) { return x && this.now() - x.at < AGE ? x : null; }
  _trim(o, max) {
    const ks = Object.keys(o);
    if (ks.length <= max + 50) return;
    ks.sort((a, b) => o[a].at - o[b].at).slice(0, ks.length - max).forEach((k) => { delete o[k]; });
  }
}

module.exports = { Formats, extOf };
