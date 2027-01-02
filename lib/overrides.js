'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { JsonFile } = require('./store');
const { groupKey, recase } = require('./titles');
const { HttpError, scryptAhead, scryptKept } = require('./util');

/**
 * The admin's own touches to the channel line-up, kept apart from the providers' lists so they survive every refresh:
 *  - per channel: a new name, logo, number, category, place in its category (sort key), hidden, which guide channel
 *    to use and a guide time offset;
 *  - per guide: a time offset (hours) for guides whose times are off;
 *  - placeholder listings on/off (channels with no guide data get hourly blocks in the guide);
 *  - parental locks: categories and channels that need the parental PIN;
 *  - films, series and channels a parent chose by hand for children's profiles: always there, or never (3.2.0).
 * Stored in data/channels.json. Only channels the admin changed have an entry, so it stays tiny however big the lists.
 */
const DEFAULT = { ch: {}, guideOffsets: {}, placeholders: true, locks: { groups: [], keys: [] }, pin: null };
const FIELDS = ['n', 'logo', 'num', 'g', 'so', 'hide', 'eo', 'off'];
const UNLOCK_MS = 30 * 60e3;
const PIN_RE = /^\d{4,8}$/;

// Channel keys and guide ids come from requests and index plain objects: "__proto__" would replace the object's
// prototype (and "constructor" reads a built-in), so such keys are refused or treated as unknown.
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined;
const checkKey = (k) => { if (BAD_KEYS.has(String(k))) throw new HttpError(400, 'Unknown channel'); };

const scrypt = (pw, salt) => scryptKept(pw, salt, 32);

class Overrides {
  constructor(dir) {
    this.file = new JsonFile(path.join(dir, 'channels.json'), DEFAULT, { sure: true });
    this.logoDir = path.join(dir, 'logos');
    this.unlocked = new Map(); // session id → until (ms)
    this.unlockedBy = new Map(); // session id → the profile that entered the PIN
    this.fails = new Map(); // session id → { n, until }
    this._sets();
  }

  get d() { return this.file.data; }
  save() { this.file.save(); }

  _sets() {
    this.lockGroups = new Set((this.d.locks.groups || []).map(groupKey));
    this.lockKeys = new Set(this.d.locks.keys || []);
    // (What a filter asks for: lib/catalog.js filterFor. A title's key, or its TMDB number, "movie:862" — its other copies.)
    const of = (l) => { const s = new Set(); for (const x of l || []) { s.add(x.k); if (x.id) s.add(x.id); } return s; };
    const K = this.d.kids || {}, yes = of(K.yes), no = of(K.no);
    this.kids = {
      yes, no, has: (s, it) => s.size > 0 && (s.has(it.k) || (!!it.tmdb && it.t !== 'live' && s.has(it.t + ':' + it.tmdb))),
      sig: yes.size + no.size ? crypto.createHash('md5').update(JSON.stringify([[...yes].sort(), [...no].sort()])).digest('hex').slice(0, 8) : '',
    };
  }

  /** A title on children's profiles: 'yes' always, 'no' never, '' as it's worked out. */
  kidPick(it) { return this.kids.has(this.kids.no, it) ? 'no' : this.kids.has(this.kids.yes, it) ? 'yes' : ''; }
  setKidPick(it, pick) {
    checkKey(it.k);
    const id = it.tmdb && it.t !== 'live' ? it.t + ':' + it.tmdb : '', K = this.d.kids || (this.d.kids = { yes: [], no: [] });
    for (const f of ['yes', 'no']) K[f] = (K[f] || []).filter((x) => x.k !== it.k && !(id && x.id === id));
    if (pick === 'yes' || pick === 'no') K[pick] = K[pick].concat([Object.assign({ k: it.k, n: it.n }, id ? { id } : null)]).slice(-5000);
    this._sets();
    this.save();
    return this.kidPick(it);
  }

  /** A short fingerprint of everything that changes what devices are sent (part of the catalogue cache key). */
  sig() { return crypto.createHash('md5').update(JSON.stringify([this.d.locks, this.d.placeholders])).digest('hex').slice(0, 8); }

  // ------------------------------------------------------------ channel overrides
  get(k) { return own(this.d.ch, k) || null; }

  /** Sets or clears fields on one channel. A field set to null / '' / false is removed; an empty entry is dropped. */
  set(k, patch, original) {
    checkKey(k);
    const o = { ...(own(this.d.ch, k) || {}) };
    for (const f of FIELDS) {
      if (!(f in patch)) continue;
      let v = patch[f];
      if (f === 'num' || f === 'so') v = Number(v) > 0 ? Math.round(Number(v) * 1000) / 1000 : null;
      else if (f === 'off') v = Number(v) ? Math.max(-24, Math.min(24, Math.round(Number(v) * 2) / 2)) : null;
      else if (f === 'hide') v = !!v || null;
      else if (v !== null && v !== undefined) v = String(v).trim().slice(0, f === 'logo' ? 2000 : 200) || null;
      if (v === null || v === undefined || v === false) delete o[f]; else o[f] = v;
    }
    if (original) { o.n0 = original.n0 || o.n0; o.t = original.t || o.t; if (original.g0) o.g0 = original.g0; }
    const any = FIELDS.some((f) => f in o);
    if (any) { o.at = Date.now(); this.d.ch[k] = o; } else delete this.d.ch[k];
    this.save();
    return any ? o : null;
  }

  reset(k) { const had = !!own(this.d.ch, k); delete this.d.ch[k]; if (had) this.save(); return had; }

  /** Applies an override to a catalogue item (keeping its own values to go back to). */
  static applyTo(it, o) {
    if (!it._o) it._o = { n: it.n, logo: it.logo, num: it.num, g: it.g };
    const b = it._o;
    it.n = o.n || b.n;
    it.logo = o.logo || b.logo;
    it.num = o.num || b.num;
    it.g = o.g ? recase(o.g) : b.g;
    if (o.so) it.so = o.so; else delete it.so;
    if (o.eo) it.eo = o.eo; else delete it.eo;
    if (o.off) it.eoff = o.off; else delete it.eoff;
  }

  static restore(it) {
    if (!it._o) return;
    Object.assign(it, it._o);
    delete it._o; delete it.so; delete it.eo; delete it.eoff;
  }

  /** Has the admin hidden this channel? */
  isHidden(k) { const o = own(this.d.ch, k); return !!(o && o.hide); }
  /**
   * During a catalogue build: moves overrides of renamed channels to their new keys, applies the rest and leaves out
   * hidden channels. `renamed`: old key → new key. Returns the items to keep.
   */
  apply(items, renamed) {
    // (3.0.9: a locked channel too. Its key changes when another list's copy of it comes first — the lists put in
    // another order — and the lock stayed on the old key: the channel was open to everyone, a kids profile too.)
    if (renamed && renamed.size && this.lockKeys.size && [...this.lockKeys].some((k) => renamed.has(k))) this.setLocks({ keys: [...this.lockKeys].map((k) => renamed.get(k) || k) });
    if (renamed && renamed.size && this.d.kids && ['yes', 'no'].some((f) => (this.d.kids[f] || []).some((x) => renamed.has(x.k)))) {
      for (const f of ['yes', 'no']) for (const x of this.d.kids[f] || []) if (renamed.has(x.k)) x.k = renamed.get(x.k);
      this._sets();
      this.save();
    }
    const ch = this.d.ch;
    const keys = Object.keys(ch);
    if (!keys.length) return items;
    let dirty = false;
    if (renamed && renamed.size) {
      for (const k of keys) {
        const to = renamed.get(k);
        if (to && !BAD_KEYS.has(to) && !own(ch, to)) { ch[to] = ch[k]; delete ch[k]; dirty = true; }
      }
    }
    const out = [];
    for (const it of items) {
      const o = (it.t === 'live' || it.t === 'radio') ? own(ch, it.k) : null;
      if (o) {
        if (!o.n0 || o.n0 !== (it._o ? it._o.n : it.n)) { o.n0 = it._o ? it._o.n : it.n; o.t = it.t; o.g0 = it._o ? it._o.g : it.g; dirty = true; }
        if (o.hide) continue;
        Overrides.applyTo(it, o);
      }
      out.push(it);
    }
    if (dirty) this.save();
    return out;
  }

  // ------------------------------------------------------------ guides
  guideOffset(gid) { return Number(own(this.d.guideOffsets, gid)) || 0; }
  setGuideOffset(gid, hours) {
    checkKey(gid);
    const h = Math.max(-24, Math.min(24, Math.round((Number(hours) || 0) * 2) / 2));
    if (h) this.d.guideOffsets[gid] = h; else delete this.d.guideOffsets[gid];
    this.save();
    return h;
  }
  get placeholders() { return this.d.placeholders !== false; }
  setPlaceholders(on) { this.d.placeholders = !!on; this.save(); }

  // ------------------------------------------------------------ parental locks
  /** Is this item behind the parental PIN? (Episodes follow their series.) */
  isLocked(it, get) {
    if (!it || (!this.lockKeys.size && !this.lockGroups.size)) return false;
    if (this.lockKeys.has(it.k)) return true;
    if (this.lockGroups.size && (this.lockGroups.has(groupKey(it.g)) || (it.rg && this.lockGroups.has(groupKey(it.rg))))) return true;
    if (it.sk && get) { const show = get(it.sk); if (show && show !== it) return this.isLocked(show); }
    return false;
  }
  get hasLocks() { return this.lockKeys.size + this.lockGroups.size > 0; }

  setLocks({ groups, keys }) {
    if (Array.isArray(groups)) this.d.locks.groups = [...new Set(groups.map((g) => String(g).trim()).filter(Boolean))].slice(0, 2000);
    if (Array.isArray(keys)) this.d.locks.keys = [...new Set(keys.map(String).filter(Boolean))].slice(0, 20000);
    this._sets();
    this.save();
  }
  lock(kind, value, on) {
    if (kind !== 'group') checkKey(value);
    const list = kind === 'group' ? this.d.locks.groups : this.d.locks.keys;
    const lc = groupKey(value);
    const i = list.findIndex((x) => (kind === 'group' ? groupKey(x) === lc : x === value));
    if (on && i < 0) list.push(String(value));
    if (!on && i >= 0) list.splice(i, 1);
    this._sets();
    this.save();
  }

  get hasPin() { return !!(this.d.pin && this.d.pin.hash); }
  setPin(pin) {
    if (pin === '' || pin === null) { this.d.pin = null; this.save(); return; }
    if (!PIN_RE.test(String(pin))) throw new HttpError(400, 'The parental PIN is 4 to 8 digits.');
    const salt = crypto.randomBytes(16).toString('hex');
    this.d.pin = { salt, hash: scrypt(pin, salt).toString('hex') };
    this.unlocked.clear();
    this.save();
  }

  /** The slow part of unlock, beside the server (lib/util.js scryptAhead): waited for just before it. */
  unlockAhead(sessId, profile, pin) {
    if (!this.hasPin || !pin || (profile && profile.kids)) return null;
    const ids = ['*', sessId, profile && profile.id ? `p:${profile.id}` : null];
    return scryptAhead(pin, this.d.pin.salt, 32, () => !this.hasPin || ids.some((id) => (this.fails.get(id) || {}).until > Date.now()));
  }
  /** Unlocks locked channels on one device for 30 minutes. Kids profiles can't; 5 wrong PINs → 5 minutes' wait. */
  unlock(sessId, profile, pin) {
    if (profile && profile.kids) throw new HttpError(403, 'Kids profiles can’t unlock locked channels.');
    if (!this.hasPin) throw new HttpError(409, 'No parental PIN has been set yet (Admin → Channels).');
    // Wrong PINs count per device and per profile: a profile can open new sessions (sign-in links, pairing), so
    // counting only per device would let it keep guessing.
    // And over everyone together: a new sign-in plus a throwaway profile (or a Guest) is a fresh device and a fresh
    // profile, so those two counts alone let all 10,000 PINs be tried in minutes. 15 wrong in a row from anywhere
    // lock it for 15 minutes, twice as long each time (a day at most), until the right PIN is entered.
    const g = this.fails.get('*');
    if (g && g.until > Date.now()) throw new HttpError(429, `Too many wrong PINs. Try again in ${Math.ceil((g.until - Date.now()) / 60e3)} min.`);
    const ids = [sessId, profile && profile.id ? `p:${profile.id}` : null].filter(Boolean);
    for (const id of ids) {
      const f = this.fails.get(id);
      if (f && f.until > Date.now()) throw new HttpError(429, `Too many wrong PINs. Try again in ${Math.ceil((f.until - Date.now()) / 60e3)} min.`);
    }
    const want = Buffer.from(this.d.pin.hash, 'hex');
    const got = scrypt(String(pin || ''), this.d.pin.salt);
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) {
      for (const id of ids) {
        const f = this.fails.get(id);
        const n = (f && !(f.until && f.until <= Date.now()) ? f.n : 0) + 1; // (a lockout that has run out starts again)
        this.fails.set(id, { n, until: n >= 5 ? Date.now() + 5 * 60e3 : 0 });
      }
      const all = this.fails.get('*') || { n: 0, locks: 0, until: 0 };
      all.n++;
      if (all.n >= 15) { all.n = 0; all.locks++; all.until = Date.now() + Math.min(24 * 60, 15 * 2 ** (all.locks - 1)) * 60e3; }
      this.fails.set('*', all);
      if (this.fails.size > 2000) for (const [k, x] of this.fails) if (k !== '*' && x.until && x.until < Date.now()) this.fails.delete(k);
      throw new HttpError(403, 'That PIN isn’t right.');
    }
    for (const id of ids) this.fails.delete(id);
    this.fails.delete('*');
    const until = Date.now() + UNLOCK_MS;
    this.unlocked.set(sessId, until);
    // (Unlocked for the profile that entered the PIN: not for whoever picks another profile on that device next.)
    this.unlockedBy.set(sessId, (profile && profile.id) || '');
    if (this.unlockedBy.size > 600) for (const k of this.unlockedBy.keys()) if (!this.unlocked.has(k)) this.unlockedBy.delete(k);
    if (this.unlocked.size > 500) for (const [k, t] of this.unlocked) if (t < Date.now()) this.unlocked.delete(k);
    return until;
  }
  relock(sessId) { this.unlocked.delete(sessId); this.unlockedBy.delete(sessId); }
  unlockedUntil(sessId, pid) {
    const t = this.unlocked.get(sessId) || 0, by = this.unlockedBy.get(sessId);
    if (pid !== undefined && by && by !== pid) return 0;
    return t > Date.now() ? t : 0;
  }
  /** May this request see locked things? (Only a device that entered the parental PIN in the last 30 minutes; never a kids profile.) */
  allowed(ctx) {
    if (!ctx || !ctx.profile) return false;
    if (ctx.profile.kids) return false;
    return !!(ctx.sess && this.unlockedUntil(ctx.sess.id, ctx.profile.id));
  }

  // ------------------------------------------------------------ uploaded logos
  saveLogo(dataUrl) {
    const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m) throw new HttpError(400, 'Send the logo as a PNG, JPEG or WebP picture.');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 600e3) throw new HttpError(413, 'That picture is too big (600 KB at most).');
    fs.mkdirSync(this.logoDir, { recursive: true });
    const name = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 20) + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]);
    fs.writeFileSync(path.join(this.logoDir, name), buf);
    return name;
  }
  logoPath(name) {
    if (!/^[a-f0-9]{20}\.(png|jpg|webp)$/.test(name)) return null;
    const f = path.join(this.logoDir, name);
    return fs.existsSync(f) ? f : null;
  }
}

module.exports = { Overrides };
