'use strict';
/**
 * Films and episodes a provider lists and doesn't have (3.4.0): the file's address was refused or not found while the account was
 * fine. Nobody remembered: a child pressed Play, Try again and Try again on a cartoon that wasn't there, and so did the next one.
 *
 * A copy found missing goes after the title's others for three days, and a title none of whose copies is there says so on its
 * page before Play is pressed. Each look at it (its page opening, Play) is asked anew, and the mark goes as soon as it's there again.
 *
 * Kept in missing.json by badcopies.copyId (the provider's list and its number for the file, never the address).
 */
const path = require('path');
const { JsonFile } = require('./store');
const { copyId } = require('./badcopies');

const KEEP = 3 * 86400e3, MOST = 3000;

class Missing {
  constructor(dataDir) { this.store = new JsonFile(path.join(dataDir, 'missing.json'), { copies: {} }, { delay: 2000 }); if (!this.store.data.copies || typeof this.store.data.copies !== 'object') this.store.data.copies = {}; }
  get d() { return this.store.data.copies; }
  note(listId, type, url, now = Date.now()) {
    const id = copyId(listId, type, url), d = this.d, was = d[id];
    d[id] = { at: now, n: ((was && now - was.at < KEEP && was.n) || 0) + 1 };
    const ids = Object.keys(d);
    if (ids.length > MOST) for (const k of ids.sort((a, b) => d[a].at - d[b].at).slice(0, ids.length - MOST)) delete d[k];
    this.store.save();
  }
  /** This list's copies have other numbers now. */
  forget(listId) { let n = 0; for (const k of Object.keys(this.d)) if (k.startsWith(listId + ':')) { delete this.d[k]; n++; } if (n) this.store.save(); return n; }
  found(listId, type, url) { const id = copyId(listId, type, url); if (!this.d[id]) return false; delete this.d[id]; this.store.save(); return true; }
  has(listId, type, url, now = Date.now()) { const r = this.d[copyId(listId, type, url)]; return !!r && now - r.at < KEEP; }
}

module.exports = { Missing };
