'use strict';
/**
 * The merged, cleaned-up catalogue for other apps:
 *  - an Xtream Codes login per profile (TiviMate, IPTV Smarters, OTT Navigator… on a TV box), showing exactly what
 *    that profile may watch: languages, kids, age limit, types, blocked categories;
 *  - an HDHomeRun tuner on the local network (Plex, Jellyfin, Emby add it as a TV tuner).
 * Both are off until the admin turns them on. Streams go straight from the provider when the app can play them
 * (a redirect); otherwise this server relays them.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const zlib = require('zlib');
const { Readable } = require('stream');
const { JsonFile } = require('./store');
const { HttpError, sendJSON, sendText, readBody, log } = require('./util');
const { localParts } = require('./screentime');
const { moreTags } = require('./xmltv');
const { fetchAny } = require('./net');

// ------------------------------------------------------------ small helpers
function fnv31(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return (h & 0x7fffffff) || 1;
}
// (Not the characters XML can't have at all, which some guides' texts bring as "&#8;": the app's reader gave up there, and with
// it the whole guide.)
const xmlEsc = (s) => String(s == null ? '' : s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
const extOf = (u, dflt) => { const m = /\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(String(u || '').split('?')[0]); return m ? m[1].toLowerCase() : dflt; };
const b64 = (s) => Buffer.from(String(s || ''), 'utf8').toString('base64');
const pad = (n) => String(n).padStart(2, '0');
const fmtXt = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`; };
const fmtXmltv = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())} +0000`; };
/** Text on one playlist line (a line break in it would start an entry of its own). */
const oneLine = (s) => String(s == null ? '' : s).replace(/[\r\n]+/g, ' ');
/** A channel's guide shift in ms (its playlist's tvg-shift plus the admin's offset), as server.js's chanShift. */
const chanShift = (it) => ((Number(it.sh) || 0) + (Number(it.eoff) || 0) + (Number(it.late) || 0)) * 3600e3;
const slug = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20) || 'user';

/** Is this a local-network (or this machine's / Tailscale's) address? */
function privateIp(ip) {
  const v = String(ip || '').replace(/^::ffff:/, '');
  return /^(127\.|10\.|192\.168\.|169\.254\.)/.test(v) || /^172\.(1[6-9]|2\d|3[01])\./.test(v) || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(v) || v === '::1' || /^f[cd][0-9a-f]{2}:/i.test(v) || /^fe[89ab][0-9a-f]:/i.test(v);
}

/** Does a proxy header on this request name an address outside the local network? */
function forwardedFromOutside(req) {
  const h = req.headers || {};
  const ips = [h['cf-connecting-ip'], h['x-real-ip'], h['true-client-ip'], h['x-forwarded-for']].join(',').split(',');
  for (const m of String(h.forwarded || '').matchAll(/for="?\[?([^\]";,]+)/gi)) ips.push(m[1]);
  return ips.map((s) => s.trim()).filter(Boolean).some((ip) => !privateIp(ip) && ip.toLowerCase() !== 'unknown');
}

const GONE_MS = 1200; // (how long a provider takes to notice that a connection was closed)
// The tuner: how long it waits for a channel's first bytes before it tries its next copy; how long one has to have played
// to be opened again when its provider ends it, and how many times in a row.
const TUNE = { first: 10e3, good: 20e3, drops: 5, pause: GONE_MS, stall: 30e3 }; // (stall: nothing has come for so long: opened again)
const BOX_FOR = 2 * 3600e3; // (an app sent to a provider is taken to be there still for this long, where there's a choice)
const ADDRESS_TRIES = 60; // (wrong passwords from one address in a quarter of an hour: see _auth)
/** A channel at an Xtream provider: http://host[/prefix]/live/user/pass/123.ts */
const XT_LIVE = /^(https?:\/\/.+?)\/live\/([^/?]+)\/([^/?]+)\/(\d+)\.(ts|m3u8)$/;

/**
 * Starts an answer that's written a piece at a time, compressed when the app takes that (most do): the lists of a big
 * catalogue and its guide are tens of megabytes, asked for again at each start of an app. Compressed outside the main
 * thread. → what to write to (it closes when the app goes); null: only asked about (HEAD), and answered.
 */
function opened(req, res, headers) {
  const gz = req.method !== 'HEAD' && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  res.writeHead(200, { ...headers, Vary: 'Accept-Encoding', ...(gz ? { 'Content-Encoding': 'gzip' } : {}) });
  if (req.method === 'HEAD') { res.end(); return null; }
  if (!gz) return res;
  const z = zlib.createGzip({ level: 4, chunkSize: 64 * 1024 });
  z.on('error', () => res.destroy());
  res.on('close', () => z.destroy());
  z.pipe(res);
  return z;
}

/** Writes a big JSON array a slice at a time (no huge string, the server keeps answering in between). */
async function streamJsonArray(req, res, iter, head = '[', tail = ']') {
  res = opened(req, res, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  if (!res) return;
  res.write(head);
  let first = true, buf = [];
  const flush = async () => {
    if (!buf.length) return;
    const ok = res.write((first ? '' : ',') + buf.join(','));
    first = false; buf = [];
    if (!ok) await drained(res);
    else await new Promise((r) => setImmediate(r));
  };
  for (const o of iter) {
    buf.push(JSON.stringify(o));
    if (buf.length >= 500) await flush();
    if (res.destroyed) return;
  }
  await flush();
  res.end(tail);
}

/** Goes through a generator's steps with a breath every 15 ms, for whoever else is waiting. */
async function slowly(steps) {
  let last = Date.now();
  for (const _ of steps) if (Date.now() - last > 15) { await new Promise((r) => setImmediate(r)); last = Date.now(); }
}

/** Waits until more can be written — or the app that asked has gone (a wait for 'drain' alone then never ended, and
    kept the whole answer in memory for every download given up on). */
function drained(res) {
  return new Promise((r) => {
    if (res.destroyed || res.writableEnded) return r();
    const done = () => { res.removeListener('drain', done); res.removeListener('close', done); r(); };
    res.once('drain', done); res.once('close', done);
  });
}

class Outputs {
  /**
   * d: { dir, catalog, lists, accounts, epg, settings(), hiddenFor(pid), inputOf(it), relayPath(url, headers),
   *      videoViaProxy(listId), connLimit(it), usage(listId) → streams in use, serveLocal(req, res, it), media,
   *      origin(req) → "https://tv.example" as the app that asks sees this server, picture(res…) (see _pic),
   *      loopbackBase() → "http(s)://127.0.0.1:port" (optional: else the port the request came in on) }
   */
  constructor(d) {
    this.d = d;
    this.store = new JsonFile(path.join(d.dir, 'outputs.json'), { xtream: { enabled: false }, hdhr: { enabled: false, tuners: 2, profile: '', deviceId: '' }, logins: {} });
    if (!this.store.data.hdhr.deviceId) { this.store.data.hdhr.deviceId = crypto.randomBytes(4).toString('hex').toUpperCase(); this.store.save(); }
    this.authCache = new Map(); // sha(user:pass) → { pid, until }
    // What was handed out as a number and can't be worked out again: the tuner's channel numbers, and which series an
    // episode's number belongs to (see _lineup and _episodeKey).
    this.given = new JsonFile(path.join(d.dir, 'outputs-ids.json'), { nums: {}, eps: {} }, { delay: 3000 });
    this.checking = new Map(); // sha(user:pass) and address → the check under way (see _auth)
    this.fails = new Map(); // ip and login → { n, since, blockedUntil }
    this.ids = null; // { version, byId: Map(id → key) }
    this.active = new Map(); // stream id → { kind, pid, k, n, since, ip, bytes }
    this.seq = 0;
    this.tune = { ...TUNE };
  }

  get cfg() { return this.store.data; }

  /** This server's address as the app that asks sees it. (Behind a proxy with https — TRUST_PROXY — it was given http
      addresses to go on with: apps that build their stream addresses from them got nothing, or went unencrypted.) */
  _base(req) { return this.d.origin ? this.d.origin(req) : `${req.socket.encrypted ? 'https' : 'http'}://${req.headers.host}`; }

  // ------------------------------------------------------------ admin
  view(base = '') {
    const c = this.cfg;
    this._prune();
    return {
      xtream: { enabled: !!c.xtream.enabled, server: base, wait: !!c.xtream.wait },
      hdhr: { enabled: !!c.hdhr.enabled, tuners: c.hdhr.tuners || 2, profile: c.hdhr.profile || '', deviceId: c.hdhr.deviceId, address: base, limits: !!c.hdhr.limits, favs: !!c.hdhr.favs },
      logins: Object.entries(c.logins).map(([pid, x]) => ({ profile: pid, user: x.user, createdAt: x.createdAt })),
      active: [...this.active.values()].map((a) => ({ kind: a.kind, profile: a.pid, n: a.n, since: a.since, ip: a.ip, bytes: a.bytes })),
    };
  }

  update(patch) {
    const c = this.cfg;
    // (Only objects: `{ xtream: 5 }` would make the `in` below throw.)
    if (patch.xtream && typeof patch.xtream === 'object' && 'enabled' in patch.xtream) c.xtream.enabled = !!patch.xtream.enabled;
    if (patch.xtream && typeof patch.xtream === 'object' && 'wait' in patch.xtream) c.xtream.wait = !!patch.xtream.wait;
    if (patch.hdhr && typeof patch.hdhr === 'object') {
      if ('enabled' in patch.hdhr) c.hdhr.enabled = !!patch.hdhr.enabled;
      // (3.4.0: what it's playing stops with it. A media server went on, on the household's connection, until it was done.)
      if (!c.hdhr.enabled) for (const a of [...this.active.values()]) if (a.kind === 'hdhr' && a.live && a.stop) a.stop();
      if ('tuners' in patch.hdhr) c.hdhr.tuners = Math.max(1, Math.min(8, parseInt(patch.hdhr.tuners, 10) || 2));
      if ('limits' in patch.hdhr) c.hdhr.limits = !!patch.hdhr.limits;
      if ('favs' in patch.hdhr) c.hdhr.favs = !!patch.hdhr.favs;
      if ('profile' in patch.hdhr) c.hdhr.profile = String(patch.hdhr.profile || '');
    }
    this.store.save();
  }

  /** Sets (or makes up) a profile's password for the Xtream login. Returns it once, in clear. */
  setLogin(pid, password) {
    const p = this.d.accounts.profile(pid);
    if (!p) throw new HttpError(404, 'Profile not found');
    const pw = password ? String(password) : crypto.randomBytes(6).toString('base64url').replace(/[-_]/g, 'x').slice(0, 8);
    if (pw.length < 6) throw new HttpError(400, 'Use at least 6 characters.');
    // (A profile removed takes its name with it: another called the same got "dad2", with nothing to say why.)
    for (const id of Object.keys(this.cfg.logins)) if (!this.d.accounts.profile(id)) delete this.cfg.logins[id];
    const taken = new Set(Object.entries(this.cfg.logins).filter(([id]) => id !== pid).map(([, x]) => x.user));
    let user = (this.cfg.logins[pid] && this.cfg.logins[pid].user) || slug(p.name);
    for (let i = 2; taken.has(user); i++) user = slug(p.name) + i;
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 32).toString('hex');
    this.cfg.logins[pid] = { user, salt, hash, createdAt: Date.now() };
    this.store.save();
    this.authCache.clear();
    return { user, password: pw };
  }

  removeLogin(pid) {
    delete this.cfg.logins[pid]; this.store.save(); this.authCache.clear();
    for (const [id, a] of this.active) if (a.kind === 'xtream' && a.pid === pid) this.active.delete(id); // (nor is its app "in use" any more)
  }

  // ------------------------------------------------------------ sign-in for the Xtream login
  async _auth(req, user, pass) {
    // (Counted for each address and login — names that aren't one together: a TV box left with an old password locked out
    // every other app at its address, right password and all, for as long as it kept trying. Behind a proxy, or for
    // everyone in one house away from here, that's all of them.)
    const name = String(user || '').toLowerCase();
    const ip = `${this.d.clientIp(req)}|${Object.values(this.cfg.logins).some((x) => x.user === name) ? name : ''}`;
    const f = this.fails.get(ip);
    // (And for the address over all its names: with ten tries for each login there is, whoever knows the family's names had
    // ten times as many. Still room for five boxes in one house left with old passwords, trying for ever, before the others there notice.)
    const all = this._tries(this.d.clientIp(req));
    if ((f && f.blockedUntil > Date.now()) || all.n >= ADDRESS_TRIES) throw new HttpError(429, 'Too many wrong passwords. Try again later.');
    const key = crypto.createHash('sha256').update(`${user}\n${pass}`).digest('hex');
    const hit = this.authCache.get(key);
    if (hit && hit.until > Date.now() && this.cfg.logins[hit.pid]) return this.d.accounts.profile(hit.pid);
    // (3.0.9: the same name and password asked with several times at once — an app opening asks for the guide of every
    // channel on screen together — is one check, and counts once: each one counted, so the tenth locked the address out,
    // and the rest were told "Too many wrong passwords" with the right one, at every start and every 10 minutes.)
    const ck = `${key}|${ip}`;
    const under = this.checking.get(ck);
    if (under) return under;
    const job = this._check(ip, f, key, user, pass, all);
    this.checking.set(ck, job);
    try { return await job; } finally { this.checking.delete(ck); }
  }
  /** Wrong passwords from one address in the quarter of an hour since the first, whatever name they were for (see _auth). */
  _tries(addr) {
    const k = `${addr}|*`, t = this.fails.get(k);
    return t && Date.now() - t.since < 15 * 60e3 ? t : { n: 0, since: Date.now(), k };
  }
  async _check(ip, f, key, user, pass, all) {
    // Counted as a wrong try before the password is checked (and let off when it's right): the check now waits, so
    // tries sent all at once would otherwise all get past the limit above before the first was counted.
    const r = f && Date.now() - f.since < 15 * 60e3 ? f : { n: 0, since: Date.now(), blockedUntil: 0 };
    r.n++;
    if (r.n >= 10) r.blockedUntil = Date.now() + 15 * 60e3;
    all.n++;
    // (Only entries no longer locked are dropped: clearing them all let anyone lift every lockout by trying from 5000 addresses.)
    if (this.fails.size > 5000) for (const [k, x] of this.fails) if (k !== ip && !(x.blockedUntil > Date.now()) && !(x.n >= ADDRESS_TRIES && Date.now() - x.since < 15 * 60e3)) this.fails.delete(k);
    this.fails.set(ip, r);
    if (all.k) { this.fails.set(all.k, all); delete all.k; }
    const entry = Object.entries(this.cfg.logins).find(([, x]) => x.user === String(user || '').toLowerCase());
    let ok = false;
    if (entry && pass) {
      const want = Buffer.from(entry[1].hash, 'hex');
      // (In the thread pool, not scryptSync: each try held the whole server — every stream and page — for a tenth of a
      // second or more, and anyone could send wrong passwords for a known name.)
      const got = await new Promise((res, no) => crypto.scrypt(String(pass), Buffer.from(entry[1].salt, 'hex'), 32, (e, k) => (e ? no(e) : res(k))));
      ok = got.length === want.length && crypto.timingSafeEqual(got, want);
    }
    const prof = ok && this.d.accounts.profile(entry[0]);
    if (!prof) return null;
    this.fails.delete(ip);
    all.n--; // (the right one: not among the wrong ones)
    if (this.authCache.size > 1000) this.authCache.clear();
    this.authCache.set(key, { pid: prof.id, until: Date.now() + 10 * 60e3 });
    return prof;
  }

  // ------------------------------------------------------------ numbers for the catalogue
  /** Stable numeric ids (Xtream apps want numbers): a hash of the item's key, moved on by one when two collide. */
  _idMap() {
    if (!this.ids || this.ids.version !== this.d.catalog.version) for (const _ of this._idSteps()) ; // (in one go: see _prepare)
    return this.ids;
  }
  /** The same a thousand titles at a time: a big catalogue's are half a second's work, with everyone waiting. */
  *_idSteps() {
    const cat = this.d.catalog, version = cat.version;
    const byId = new Map();
    let n = 0;
    for (const it of cat.items) { this._place(byId, it.k); if (++n % 1000 === 0) yield; }
    // (Episodes aren't in the items — they're read when a series is opened — and the version changes with every guide
    // refresh: their numbers were forgotten then, and a player playing an episode from the series info it had kept got
    // "Not found" until it opened the series again. Ones the catalogue still has keep their number.)
    const prev = this.ids;
    if (prev) for (const [h, k] of prev.byId) { if (byId.get(h) !== k && cat.get(k)) this._place(byId, k); if (++n % 1000 === 0) yield; }
    this.ids = { version, byId };
  }
  /** Before a list is given: what's worked out once for each catalogue, in slices with a breath in between. */
  async _prepare(prof) {
    await this._numbers();
    return prof && this.d.catalog.standIns ? this.d.catalog.standIns(prof).catch(() => null) : null;
  }
  async _numbers() {
    const cat = this.d.catalog;
    for (let i = 0; i < 3; i++) { // (a new catalogue meanwhile: again)
      const v = cat.version;
      if (!this.ids || this.ids.version !== v) await slowly(this._idSteps());
      if (!this._cids || this._cids.version !== v) await slowly(this._catSteps());
      if (cat.version === v) return;
    }
  }
  _place(byId, k) {
    let h = fnv31(k);
    while (byId.has(h) && byId.get(h) !== k) h = (h % 0x7ffffffe) + 1;
    byId.set(h, k);
    return h;
  }
  idOf(k) {
    const { byId } = this._idMap();
    let h = fnv31(k);
    for (let i = 0; i < 64; i++) { const v = byId.get(h); if (v === k) return h; if (v === undefined) return this._place(byId, k); h = (h % 0x7ffffffe) + 1; }
    return this._place(byId, k);
  }
  keyOf(id) { return this._idMap().byId.get(Number(id)) || null; }
  /**
   * A category's number: a hash of its name, moved on when two have the same — with a thousand categories that's more
   * likely than not, and an app then showed both under one name, with everything of both in each.
   */
  catId(t, g) {
    const m = this._catMaps().byName.get(t);
    return (m && m.get(g)) || String(fnv31(`c|${t}|${g}`) % 900000 + 1000);
  }
  _catMaps() {
    if (!this._cids || this._cids.version !== this.d.catalog.version) for (const _ of this._catSteps()) ;
    return this._cids;
  }
  /** The categories' numbers: kind → name → number. */
  *_catSteps() {
    const cat = this.d.catalog, version = cat.version;
    const names = new Set(), byName = new Map(), used = new Set(), seen = { live: new Set(), movie: new Set(), show: new Set() };
    let n = 0;
    for (const it of cat.items) {
      const t = it.t === 'radio' ? 'live' : it.t;
      if (++n % 1000 === 0) yield;
      if (seen[t] && !seen[t].has(it.g)) { seen[t].add(it.g); names.add(`${t}|${it.g}`); }
    }
    for (const x of [...names].sort()) {
      let h = fnv31(`c|${x}`) % 900000 + 1000;
      while (used.has(h)) h++;
      used.add(h);
      const t = x.slice(0, x.indexOf('|'));
      if (!byName.has(t)) byName.set(t, new Map());
      byName.get(t).set(x.slice(t.length + 1), String(h));
    }
    this._cids = { version, byName };
  }

  /** A picture's address for another app: the ones kept here (an uploaded logo, a media folder's artwork) are for this
      app's signed-in devices only, as "/api/…" — other apps get a signed address of their own. */
  _pic(base, u) {
    const m = /^\/api\/(channel-logo|art)\/([^?]+)/.exec(u || '');
    if (!m) return /^\/api\//.test(u || '') ? '' : u || '';
    return this.d.picture ? `${base}/x-pic/${this._picSig(m[1], m[2])}/${m[1]}/${m[2]}` : '';
  }
  _picSig(kind, name) {
    if (!this.cfg.picKey) { this.cfg.picKey = crypto.randomBytes(16).toString('hex'); this.store.save(); }
    return crypto.createHmac('sha256', this.cfg.picKey).update(`${kind}/${name}`).digest('base64url').slice(0, 22);
  }

  /** The key of an episode this server gave out the number of before it was restarted (or before it let go of the
      series): apps keep a series' episodes for days, and playing one said "Not found" until its series was opened again. */
  async _episodeKey(id) {
    const n = Number(id), eps = this.given.data.eps;
    const show = n && Object.keys(eps).find((k) => eps[k].includes(n));
    if (!show) return null;
    const list = await this.d.catalog.episodes(show).catch(() => []);
    const e = list.find((x) => this.idOf(x.k) === n);
    return e ? e.k : null;
  }
  _noteEpisodes(show, ids) {
    const eps = this.given.data.eps, had = eps[show];
    if (had && had.length === ids.length && had.every((x, i) => x === ids[i])) return;
    delete eps[show]; eps[show] = ids; // (the latest last)
    for (const k of Object.keys(eps).slice(0, -300)) delete eps[k];
    this.given.save();
  }

  /** The catch-up of a channel other apps can ask for: Xtream providers' own scheme only (its days, or 0). */
  _archive(it) { return it.t === 'live' && it.cu && /^(xc|xtream)$/.test(it.cu.type) && XT_LIVE.test(it.u || '') ? it.cu.days || 7 : 0; }
  /** A channel's address at an Xtream provider in the format asked for (.ts or .m3u8), when the provider has that one. */
  _inFormat(it, url, want) {
    if ((it.t !== 'live' && it.t !== 'radio') || !/^(ts|m3u8)$/.test(want) || !XT_LIVE.test(url) || extOf(url) === want) return url;
    const l = this.d.lists.all().find((x) => x.id === it.src);
    return l && ((l.account && l.account.formats) || []).includes(want) ? url.replace(/\.\w+$/, '.' + want) : url;
  }

  /** Behind the parental PIN? Other apps can't ask for the PIN, so those are left out of them. */
  _locked(it) {
    const ov = this.d.catalog.overrides;
    return !!(ov && ov.hasLocks && ov.isLocked(it, (k) => this.d.catalog.get(k)));
  }
  /** One item a profile may have through the outputs (null: not for it). */
  _item(prof, k) {
    const it = k && this.d.catalog.visible(prof, k);
    return it && !this._locked(it) ? it : null;
  }

  /**
   * The items a profile may see, of one kind (live: live+radio; movie; show), never the in-app-only ones. once: what
   * _prepare gave — titles that are listed here as one (the same film in two of its languages) are one there too.
   */
  *_visible(prof, kind, once) {
    const f = this.d.catalog.filterFor(prof);
    const hidden = this.d.hiddenFor(prof.id);
    for (const it of this.d.catalog.items) {
      const t = it.t;
      if (kind === 'live' ? t !== 'live' && t !== 'radio' : t !== kind) continue;
      if (kind !== 'show' && !it.u) continue;
      if (/^mych:/.test(it.u || '')) continue; // (24/7 channels are played by the app itself)
      if (hidden.has(it.k) || (once && once.has(it.k)) || !f.test(it) || this._locked(it)) continue;
      yield it;
    }
  }

  async _cats(prof, kind, once) {
    const seen = new Map();
    let last = Date.now();
    for (const it of this._visible(prof, kind, once)) {
      if (Date.now() - last > 15) { await new Promise((r) => setImmediate(r)); last = Date.now(); }
      if (!seen.has(it.g)) seen.set(it.g, { category_id: this.catId(kind, it.g), category_name: it.g, parent_id: 0 });
    }
    return [...seen.values()];
  }

  // ------------------------------------------------------------ Xtream: player_api.php
  _userInfo(prof, user, pass, req) {
    const limits = this.d.lists.all().map((l) => parseInt(l.account && l.account.maxConnections, 10)).filter((n) => n > 0);
    const now = Math.floor(Date.now() / 1000);
    const base = this._base(req), tls = /^https:/.test(base);
    const host = base.replace(/^\w+:\/\//, '') || 'localhost';
    this._prune();
    const [hn, port] = host.includes(']') ? [host.replace(/:\d+$/, ''), (host.match(/:(\d+)$/) || [])[1]] : host.split(':');
    return {
      user_info: {
        username: user, password: pass, message: '', auth: 1, status: 'Active', exp_date: null, is_trial: '0', active_cons: String([...this.active.values()].filter((a) => a.pid === prof.id).length),
        created_at: String(Math.floor(((this.cfg.logins[prof.id] || {}).createdAt || Date.now()) / 1000)), max_connections: String(limits.length ? Math.max(...limits) : 1),
        allowed_output_formats: ['m3u8', 'ts'],
      },
      server_info: { url: hn, port: port || (tls ? '443' : '80'), https_port: tls ? port || '443' : '', server_protocol: tls ? 'https' : 'http', rtmp_port: '', timezone: 'UTC', timestamp_now: now, time_now: fmtXt(Date.now()), process: true },
    };
  }

  async playerApi(req, res, q) {
    const user = q.get('username'), pass = q.get('password');
    const prof = await this._auth(req, user, pass);
    if (!prof) return sendJSON(res, 401, { user_info: { auth: 0 } });
    const action = q.get('action') || '';
    const cat = q.get('category_id') || '';
    const self = this, base = this._base(req);
    if (!action) return sendJSON(res, 200, this._userInfo(prof, user, pass, req));
    const once = await this._prepare(prof);
    if (action === 'get_live_categories') return sendJSON(res, 200, await this._cats(prof, 'live'));
    if (action === 'get_vod_categories') return sendJSON(res, 200, await this._cats(prof, 'movie', once));
    if (action === 'get_series_categories') return sendJSON(res, 200, await this._cats(prof, 'show', once));
    if (action === 'get_live_streams') {
      let n = 0;
      return streamJsonArray(req, res, (function* () {
        for (const it of self._visible(prof, 'live')) {
          const c = self.catId('live', it.g);
          if (cat && cat !== c) continue;
          // (Its number here, as in this app and the exported playlist: counted along, a channel had another number in
          // each category than in the whole list, and all of them moved when one was added.)
          n++;
          yield { num: it.num || n, name: it.n, stream_type: it.t === 'radio' ? 'radio_streams' : 'live', stream_id: self.idOf(it.k), stream_icon: self._pic(base, it.logo), epg_channel_id: it.epg ? String(self.idOf(it.k)) : '', added: String(Math.floor((it.ad || 0) / 1000)), is_adult: it.adult ? '1' : '0', category_id: c, category_ids: [Number(c)], custom_sid: '', tv_archive: self._archive(it) ? 1 : 0, direct_source: '', tv_archive_duration: self._archive(it) };
        }
      })());
    }
    if (action === 'get_vod_streams') {
      let n = 0;
      return streamJsonArray(req, res, (function* () {
        for (const it of self._visible(prof, 'movie', once)) {
          const c = self.catId('movie', it.g);
          if (cat && cat !== c) continue;
          yield { num: ++n, name: it.y && !/\(\d{4}\)$/.test(it.n) ? `${it.n} (${it.y})` : it.n, stream_type: 'movie', stream_id: self.idOf(it.k), stream_icon: self._pic(base, it.poster || it.logo), rating: it.r ? String(it.r) : '', rating_5based: it.r ? Math.round(it.r * 5) / 10 : 0, added: String(Math.floor((it.ad || 0) / 1000)), is_adult: it.adult ? '1' : '0', category_id: c, category_ids: [Number(c)], container_extension: extOf(it.u, 'mp4'), custom_sid: '', direct_source: '' };
        }
      })());
    }
    if (action === 'get_series') {
      let n = 0;
      return streamJsonArray(req, res, (function* () {
        for (const it of self._visible(prof, 'show', once)) {
          const c = self.catId('show', it.g);
          if (cat && cat !== c) continue;
          yield { num: ++n, name: it.n, series_id: self.idOf(it.k), cover: self._pic(base, it.poster || it.logo), plot: it.plot || '', cast: it.cast || '', director: it.dir || '', genre: (it.gn || []).join(', '), releaseDate: it.y ? String(it.y) : '', last_modified: String(Math.floor((it.ad || 0) / 1000)), rating: it.r ? String(it.r) : '', rating_5based: it.r ? Math.round(it.r * 5) / 10 : 0, backdrop_path: it.bd ? [it.bd] : [], youtube_trailer: it.tr || '', episode_run_time: '', category_id: c, category_ids: [Number(c)] };
        }
      })());
    }
    if (action === 'get_series_info') {
      const k = this.keyOf(q.get('series_id'));
      const show = this._item(prof, k);
      if (!show || show.t !== 'show') return sendJSON(res, 200, { seasons: [], info: {}, episodes: {} });
      const eps = await this.d.catalog.episodes(show.k).catch(() => []);
      const by = {};
      this._noteEpisodes(show.k, eps.filter((e) => e.u).map((e) => this.idOf(e.k)));
      for (const e of eps) {
        if (!e.u) continue;
        (by[e.s] || (by[e.s] = [])).push({ id: String(this.idOf(e.k)), episode_num: e.e, title: e.et ? `${show.n} - S${pad(e.s)}E${pad(e.e)} - ${e.et}` : e.n, container_extension: extOf(e.u, 'mp4'), info: { duration_secs: e.d || 0, duration: e.d ? new Date(e.d * 1000).toISOString().slice(11, 19) : '', plot: e.plot || '', movie_image: this._pic(base, e.logo), rating: e.r || 0 }, custom_sid: '', added: '', season: e.s, direct_source: '' });
      }
      return sendJSON(res, 200, {
        seasons: Object.keys(by).map((s) => ({ season_number: Number(s), name: `Season ${s}`, episode_count: by[s].length, cover: this._pic(base, show.poster || show.logo) })),
        info: { name: show.n, cover: this._pic(base, show.poster || show.logo), plot: show.plot || '', cast: show.cast || '', director: show.dir || '', genre: (show.gn || []).join(', '), releaseDate: show.y ? String(show.y) : '', rating: show.r ? String(show.r) : '', backdrop_path: show.bd ? [show.bd] : [], youtube_trailer: show.tr || '', category_id: this.catId('show', show.g) },
        episodes: by,
      });
    }
    if (action === 'get_vod_info') {
      const k = this.keyOf(q.get('vod_id'));
      const it = this._item(prof, k);
      if (!it || it.t !== 'movie') return sendJSON(res, 200, { info: {}, movie_data: {} });
      await this.d.catalog.details(it.k).catch(() => {});
      return sendJSON(res, 200, {
        info: { name: it.n, movie_image: this._pic(base, it.poster || it.logo), plot: it.plot || '', description: it.plot || '', cast: it.cast || '', director: it.dir || '', genre: (it.gn || []).join(', '), releasedate: it.y ? String(it.y) : '', duration_secs: it.d || 0, duration: it.d ? new Date(it.d * 1000).toISOString().slice(11, 19) : '', rating: it.r ? String(it.r) : '', backdrop_path: it.bd ? [it.bd] : [], youtube_trailer: it.tr || '', tmdb_id: it.tmdb || '' },
        movie_data: { stream_id: this.idOf(it.k), name: it.n, added: String(Math.floor((it.ad || 0) / 1000)), category_id: this.catId('movie', it.g), container_extension: extOf(it.u, 'mp4'), custom_sid: '', direct_source: '' },
      });
    }
    if (action === 'get_short_epg' || action === 'get_simple_data_table') {
      const k = this.keyOf(q.get('stream_id'));
      const it = this._item(prof, k);
      if (!it || !it.epg) return sendJSON(res, 200, { epg_listings: [] });
      const now = Date.now();
      const full = action === 'get_simple_data_table';
      // (In the channel's own guide times, as the app's guide and the exported guide show them: a channel with a
      // tvg-shift or the admin's guide offset was listed hours off here.)
      const sh = chanShift(it), days = this._archive(it);
      let list = this.d.epg.range(it.epg, (full ? now - Math.max(1, days) * 86400e3 : now - 3 * 3600e3) - sh, now + (full ? 2 : 1) * 86400e3 - sh)
        .map((x) => (sh ? { ...x, s: x.s + sh, e: x.e + sh } : x));
      if (!full) list = list.filter((x) => x.e > now).slice(0, Math.max(1, Math.min(50, parseInt(q.get('limit'), 10) || 4)));
      const id = this.idOf(it.k);
      return sendJSON(res, 200, { epg_listings: list.map((x, i) => ({ id: String(x.s / 1000 + i), epg_id: String(id), title: b64(x.t), lang: '', start: fmtXt(x.s), end: fmtXt(x.e), description: b64(x.d || ''), channel_id: String(id), start_timestamp: String(Math.floor(x.s / 1000)), stop_timestamp: String(Math.floor(x.e / 1000)), now_playing: x.s <= now && x.e > now ? 1 : 0, has_archive: days && x.e <= now && x.s > now - days * 86400e3 ? 1 : 0 })) });
    }
    return sendJSON(res, 200, []);
  }

  // ------------------------------------------------------------ Xtream: playlist and guide for that login
  async m3u(req, res, q) {
    const user = q.get('username'), pass = q.get('password');
    const prof = await this._auth(req, user, pass);
    if (!prof) return sendText(res, 401, 'Wrong username or password');
    const once = await this._prepare(q.get('type') === 'm3u' ? null : prof);
    const base = this._base(req);
    const ext = q.get('output') === 'm3u8' || q.get('output') === 'hls' ? 'm3u8' : 'ts';
    res = opened(req, res, { 'Content-Type': 'audio/x-mpegurl; charset=utf-8', 'Content-Disposition': 'inline; filename="playlist.m3u"' });
    if (!res) return;
    res.write(`#EXTM3U url-tvg="${base}/xmltv.php?username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}"\n`);
    let lines = [];
    const U = encodeURIComponent(user), P = encodeURIComponent(pass);
    const line = (it, kind, e) => `#EXTINF:-1 tvg-id="${it.epg ? this.idOf(it.k) : ''}" tvg-name="${oneLine(it.n).replace(/"/g, "'")}"${it.num ? ` tvg-chno="${it.num}"` : ''} tvg-logo="${oneLine(this._pic(base, it.poster || it.logo)).replace(/"/g, '%22')}" group-title="${oneLine(it.g).replace(/"/g, "'")}",${oneLine(it.n)}\n${base}/${kind}/${U}/${P}/${this.idOf(it.k)}.${e}\n`;
    const flush = async () => { if (!lines.length) return; const ok = res.write(lines.join('')); lines = []; if (!ok) await drained(res); else await new Promise((r) => setImmediate(r)); };
    // (A channel ends in what it is: a player goes by the ending, and a playlist called .ts — or a stream called .m3u8 — doesn't play in many.)
    // (Stops when the app has gone: the whole catalogue was still gone through and written to nothing.)
    for (const it of this._visible(prof, 'live')) { lines.push(line(it, 'live', extOf(this._inFormat(it, it.u, ext)) === 'm3u8' ? 'm3u8' : 'ts')); if (lines.length >= 500) { await flush(); if (res.destroyed) return; } }
    if (q.get('type') !== 'm3u') for (const it of this._visible(prof, 'movie', once)) { lines.push(line(it, 'movie', extOf(it.u, 'mp4'))); if (lines.length >= 500) { await flush(); if (res.destroyed) return; } }
    await flush();
    res.end();
  }

  async xmltv(req, res, q, prof) {
    if (!prof) {
      prof = await this._auth(req, q.get('username'), q.get('password'));
      if (!prof) return sendText(res, 401, 'Wrong username or password');
    }
    await this._prepare();
    return this._writeXmltv(req, res, this._visible(prof, 'live'), (it) => String(this.idOf(it.k)), (it) => [it.n], (it) => this._archive(it));
  }

  async _writeXmltv(req, res, items, idOf, namesOf, daysBack = () => 0) {
    const epg = this.d.epg;
    const now = Date.now();
    const days = Number(this.d.settings().epgDays) || 3;
    const list = [], base = this._base(req);
    let last = Date.now();
    for (const it of items) {
      if (it.epg) list.push(it);
      if (Date.now() - last > 15) { await new Promise((r) => setImmediate(r)); last = Date.now(); }
    }
    res = opened(req, res, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-store' });
    if (!res) return;
    res.write('<?xml version="1.0" encoding="UTF-8"?>\n<tv generator-info-name="superstation-iptv">\n');
    let buf = [];
    const flush = async () => { if (!buf.length) return; const ok = res.write(buf.join('')); buf = []; if (!ok) await drained(res); else await new Promise((r) => setImmediate(r)); };
    for (const it of list) {
      buf.push(`<channel id="${xmlEsc(idOf(it))}">${namesOf(it).map((n) => `<display-name>${xmlEsc(n)}</display-name>`).join('')}${this._pic(base, it.logo) ? `<icon src="${xmlEsc(this._pic(base, it.logo))}"/>` : ''}</channel>\n`);
      if (buf.length >= 300) await flush();
    }
    for (const it of list) {
      // (Shifted like the app's own guide and the exported one: tvg-shift plus the admin's offset for the channel.)
      const sh = chanShift(it), id = xmlEsc(idOf(it));
      // (As far back as its catch-up goes: an app offers past programmes from the guide, and had two hours of them.)
      for (const x of epg.range(it.epg, now - Math.max(2 * 3600e3, daysBack(it) * 86400e3) - sh, now + days * 86400e3 - sh)) {
        buf.push(`<programme start="${fmtXmltv(x.s + sh)}" stop="${fmtXmltv(x.e + sh)}" channel="${id}"><title>${xmlEsc(x.t)}</title>${x.st ? `<sub-title>${xmlEsc(x.st)}</sub-title>` : ''}${x.d ? `<desc>${xmlEsc(x.d)}</desc>` : ''}${moreTags(x)}</programme>\n`);
      }
      if (buf.length >= 1000) await flush();
      if (res.destroyed) return;
    }
    await flush();
    res.end('</tv>\n');
  }

  // ------------------------------------------------------------ streams
  /** Where an app should get an item's stream: { redirect } (straight from the provider), { local }, or { relay }. */
  async _target(it, asked) {
    if (it.loc) return { local: true };
    let url = asked || it.u;
    if (/^\/api\/proxy\/stalker\//.test(url)) {
      const m = url.match(/^\/api\/proxy\/stalker\/([^/]+)\/([^/]+)\/([^/?]+)/);
      url = await this.d.lists.stalkerLink(m[1], m[2], decodeURIComponent(m[3]));
    }
    if (!/^(https?|rtmp|rtsp|udp|rtp):\/\//i.test(url || '')) throw new HttpError(404, 'This can only be played in the app.');
    // (A list that uses the stream relay: other apps go through it too, as in the exported playlist and the app's own
    // players — sent straight to the provider, a TV box's Xtream app showed it this home's address after all.)
    const rel = this.d.viaRelay && this.d.viaRelay(url, it.h || {}, it.src);
    if (rel && rel.url) return { redirect: rel.url };
    const needsHeaders = it.h && Object.keys(it.h).length;
    if (needsHeaders || this.d.videoViaProxy(it.src)) {
      if (!/^https?:/i.test(url)) throw new HttpError(404, 'This can only be played in the app.');
      return { relay: this.d.relayPath(url, it.h || {}) };
    }
    return { redirect: url };
  }

  /** past: { start (UTC, as the app wrote it), min (minutes) } for a programme that's over: the provider's catch-up. */
  async xtStream(req, res, kind, user, pass, idExt, past) {
    const prof = await this._auth(req, user, pass);
    if (!prof) throw new HttpError(401, 'Wrong username or password');
    const id = String(idExt).replace(/\.[a-z0-9]+$/i, '');
    const k = this.keyOf(id) || (await this._episodeKey(id));
    const own = this._item(prof, k);
    if (!own) throw new HttpError(404, 'Not found');
    if (past && !this._archive(own)) throw new HttpError(404, 'Not found');
    // (3.0.9: time's up, or past bedtime — lib/routes-p11.js: nothing new starts here either. A kids profile's login on
    // a TV box played on after its limit had stopped it everywhere in the app.)
    const stop = this.d.timeUp && this.d.timeUp(prof);
    if (stop) throw new HttpError(403, stop);
    const [pick] = past ? [{ it: own, alt: -1, busy: false }] : this._copies(prof, own, `xtream:${prof.id}:${this.d.clientIp(req)}`);
    const it = pick.it;
    // (Nobody is cut off by an app, when the admin chose so: it's told that the provider has no room.)
    if (pick.busy && this.cfg.xtream.wait) throw new HttpError(503, 'The provider has no free connection right now');
    // (The ending asked for is what the app's player will take it for.)
    const url = past ? this._pastUrl(it, past, extOf(String(idExt), 'ts')) : this._inFormat(it, it.u || '', extOf(String(idExt), ''));
    if (past && !url) throw new HttpError(404, 'Not found');
    const t = await this._target(it, url);
    this._note(req, 'xtream', prof.id, it, null);
    if (t.local) return this.d.serveLocal(req, res, it);
    // (It goes to the provider next: what's only read there beside others stops if there isn't room — lib/held.js. 3.0.10)
    // (And the provider is given a moment to notice, as before any stream started here: the app came to it sooner, and was refused.)
    if (this.d.held && it.t !== 'radio' && this.d.held.giveWay(it.src, this.d.connLimit(it), this.d.usage(it.src) + 1)) await new Promise((ok) => setTimeout(ok, GONE_MS));
    if (res.destroyed) return;
    res.writeHead(302, { Location: t.redirect || t.relay, 'Cache-Control': 'no-store' });
    res.end();
  }

  /** A title's copies for an app, the one to try first first: [{ it, alt, busy }] (server.js appCopies). me: this app's own entry among the ones in use. */
  _copies(prof, it, me = '') {
    if (!this.d.copies) return [{ it: this.d.working ? this.d.working(it) : it, alt: undefined, busy: false }];
    return this.d.copies(prof, it, (l) => this.boxes(l, me));
  }
  /** Apps sent to this list lately, which may be there still: a guess, for choosing between lists that are as good. */
  boxes(list, me = '') { let n = 0; for (const [id, a] of this.active) if (!a.live && id !== me && a.list === list && Date.now() - a.at < BOX_FOR) n++; return n; }

  /** A past programme's address at the provider: its scheme goes by its own clock (the list's time zone), and ours is
      UTC, as server_info says. */
  _pastUrl(it, { start, min }, ext) {
    const days = this._archive(it);
    if (!days) return null;
    const m = /^(\d{4})-(\d\d)-(\d\d)[ T:_](\d\d)[-:](\d\d)/.exec(start || '');
    const at = m ? Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5]) : /^\d{9,11}$/.test(start || '') ? Number(start) * 1000 : 0;
    const dur = Math.min(24 * 60, Math.ceil(Number(min) || 0));
    if (!at || dur < 1 || at > Date.now() || at < Date.now() - (days + 1) * 86400e3) return null;
    let p;
    try { p = localParts(at, it.cu.tz || 'UTC'); } catch { p = localParts(at, 'UTC'); }
    const x = XT_LIVE.exec(it.u);
    return `${x[1]}/timeshift/${x[2]}/${x[3]}/${dur}/${p.date}:${pad(Math.floor(p.min / 60))}-${pad(p.min % 60)}/${x[4]}.${extOf(this._inFormat(it, it.u, ext)) === ext && ext === 'm3u8' ? 'm3u8' : 'ts'}`;
  }

  /** Apps that are sent straight to the provider can't be watched: remember them for a while for "in use". */
  _note(req, kind, pid, it, bytes) {
    const id = `${kind}:${pid}:${this.d.clientIp(req)}`;
    this.active.set(id, { kind, pid, k: it.k, n: it.n, since: (this.active.get(id) || {}).since || Date.now(), ip: this.d.clientIp(req), bytes: bytes || 0, at: Date.now(), list: it.src });
    this._prune();
  }
  /** (Also when they're looked at: with nothing started since, the last one was "in use" for ever.) */
  _prune() { for (const [x, a] of this.active) if (!a.live && Date.now() - a.at > 4 * 3600e3) this.active.delete(x); }

  // ------------------------------------------------------------ HDHomeRun
  _hdhrProfile() {
    const pid = this.cfg.hdhr.profile;
    // (The tuner's profile was deleted: no channels until the admin picks another, not everything the admin may watch.)
    if (pid) return this.d.accounts.profile(pid) || null;
    return this.d.accounts.profiles.find((p) => p.admin) || null;
  }
  _lineup() {
    const prof = this._hdhrProfile();
    if (!prof) return [];
    const cat = this.d.catalog;
    // (Also kept by the profile's limits: tightening the tuner profile's restrictions doesn't make a new catalogue, and
    // the channels it may no longer watch stayed in Plex's lineup — and playable — until the next guide refresh.)
    // (favs: only its favourite channels, when the admin chose so — media servers do badly with thousands. 3.4.0)
    const favs = this.cfg.hdhr.favs ? new Set((this.d.favsOf && this.d.favsOf(prof.id)) || []) : null;
    const sig = cat.filterFor(prof).sig + (favs ? '\n' + [...favs].join() : '');
    if (this._lu && this._lu.version === cat.version && this._lu.pid === prof.id && this._lu.sig === sig) return this._lu.list;
    const list = [];
    const items = [...this._visible(prof, 'live')].filter((it) => it.t === 'live' && (!favs || favs.has(it.k)));
    // A channel keeps the number it was first given here. Providers number their channels by their place in the list, so
    // one added at the top moved all the others on — and Plex or Jellyfin, which tune and record by number, showed (and
    // recorded) the channel next to it until someone scanned again. (The admin's own number for a channel does count.)
    const nums = this.given.data.nums, used = new Set(), num = new Map();
    const give = (it, n) => { if (!n || used.has(n)) return false; used.add(n); num.set(it, n); return true; };
    for (const it of items) if (it._o && it.num && it.num !== it._o.num) give(it, String(it.num));
    for (const it of items) if (!num.has(it)) give(it, nums[it.k]);
    const gone = new Set(Object.values(nums)); // (nor does a new one get the number of one that's away: it may come back)
    for (const it of items) if (!num.has(it) && it.num && !gone.has(String(it.num))) give(it, String(it.num));
    for (const it of items) if (!num.has(it)) { let h = fnv31(it.k) % 90000 + 10000; while (used.has(String(h)) || gone.has(String(h))) h++; give(it, String(h)); }
    let changed = false;
    for (const it of items) { const n = num.get(it); if (nums[it.k] !== n) { nums[it.k] = n; changed = true; } list.push({ num: n, it }); }
    if (!favs && gone.size > items.length * 2 + 500) { const here = new Set(items.map((it) => it.k)); for (const k of Object.keys(nums)) if (!here.has(k)) delete nums[k]; changed = true; }
    if (changed) this.given.save();
    list.sort((a, b) => Number(a.num) - Number(b.num));
    this._lu = { version: cat.version, pid: prof.id, sig, list };
    // (Let go of after a while: the channels of a catalogue that has been replaced stayed in memory beside the new one's.)
    clearTimeout(this._luT);
    this._luT = setTimeout(() => { this._lu = null; }, 10 * 60e3); this._luT.unref();
    return list;
  }

  async hdhr(req, res, pathname) {
    const c = this.cfg.hdhr;
    const base = this._base(req);
    if (pathname === '/discover.json') {
      return sendJSON(res, 200, { FriendlyName: `${(this.d.settings().brand || {}).name || 'Superstation'} tuner`, Manufacturer: 'Silicondust', ManufacturerURL: 'https://github.com/austin-72/superstation-iptv', ModelNumber: 'HDTC-2US', FirmwareName: 'hdhomeruntc_atsc', FirmwareVersion: '20200101', DeviceID: c.deviceId, DeviceAuth: 'browseriptv', BaseURL: base, LineupURL: `${base}/lineup.json`, TunerCount: c.tuners || 2 });
    }
    if (pathname === '/lineup_status.json') return sendJSON(res, 200, { ScanInProgress: 0, ScanPossible: 1, Source: 'Cable', SourceList: ['Cable'] });
    if (pathname === '/lineup.post') { res.writeHead(200); return res.end(); }
    if (pathname === '/lineup.json' || pathname === '/lineup.m3u') {
      const lu = this._lineup();
      // (A quote in a logo address ended the attribute early, and a line break in a name or address started a line
      // of its own — both broke the entry, or let a provider's text add one: escaped, as in the Xtream playlist.)
      if (pathname === '/lineup.m3u') return sendText(res, 200, '#EXTM3U\n' + lu.map((x) => `#EXTINF:-1 tvg-chno="${x.num}" tvg-id="${x.num}" tvg-logo="${oneLine(this._pic(base, x.it.logo)).replace(/"/g, '%22')}",${oneLine(x.it.n)}\n${base}/auto/v${x.num}\n`).join(''), 'audio/x-mpegurl');
      return sendJSON(res, 200, lu.map((x) => ({ GuideNumber: x.num, GuideName: x.it.n, URL: `${base}/auto/v${x.num}` })));
    }
    if (pathname === '/device.xml') {
      return sendText(res, 200, `<?xml version="1.0" encoding="UTF-8"?><root xmlns="urn:schemas-upnp-org:device-1-0"><URLBase>${base}</URLBase><specVersion><major>1</major><minor>0</minor></specVersion><device><deviceType>urn:schemas-upnp-org:device:MediaServer:1</deviceType><friendlyName>Superstation tuner</friendlyName><manufacturer>Silicondust</manufacturer><modelName>HDTC-2US</modelName><modelNumber>HDTC-2US</modelNumber><serialNumber>${c.deviceId}</serialNumber><UDN>uuid:${c.deviceId}-0000-0000-0000-000000000000</UDN></device></root>`, 'application/xml');
    }
    if (pathname === '/hdhr/epg.xml' || pathname === '/epg.xml') {
      const lu = this._lineup();
      const num = new Map(lu.map((x) => [x.it, x.num]));
      return this._writeXmltv(req, res, lu.map((x) => x.it), (it) => num.get(it), (it) => [num.get(it), it.n]);
    }
    const m = pathname.match(/^\/auto\/v(\d+(?:\.\d+)?)$/);
    if (m) return this._hdhrStream(req, res, m[1]);
    throw new HttpError(404, 'Not found');
  }

  async _hdhrStream(req, res, num) {
    const x = this._lineup().find((y) => y.num === num);
    if (!x || this._locked(x.it)) throw new HttpError(404, 'No such channel'); // (locked since the lineup was made)
    // (Asked only about: no connection to the provider for it, which stayed open until the app hung up.)
    if (req.method === 'HEAD') { res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-store' }); return res.end(); }
    const owner = this._hdhrProfile();
    const stop = this.cfg.hdhr.limits && owner && this.d.timeUp && this.d.timeUp(owner);
    if (stop) throw new HttpError(403, stop);
    if (!owner) throw new HttpError(404, 'No such channel');
    const id = `hdhr:${++this.seq}`;
    const rec = { kind: 'hdhr', pid: owner.id, k: x.it.k, n: x.it.n, since: Date.now(), ip: this.d.clientIp(req), bytes: 0, live: true, list: '', at: Date.now() };
    rec.stop = () => res.destroy();
    const gone = () => res.destroyed || res.closed;
    const ac = new AbortController(); // (the app gone: whatever is being asked or read for it stops)
    res.on('close', () => { this.active.delete(id); ac.abort(); });
    // The channel's copies, one after another until one plays. (3.4.0: only the first was tried, whoever was on its account
    // and whether it worked: see _copies.) And once more, from the first, when a provider ends the stream while the app is
    // still there: they do, every few hours and at their restarts, and a media server's recording stopped there.
    let why = null, good = false, drops = 0;
    while (!gone()) {
      let began = 0;
      const copies = this._copies(owner, x.it);
      for (const c of copies) {
        if (gone()) return;
        const from = rec.bytes, at = Date.now();
        try { await this._tune(req, res, c, id, rec, ac.signal, this.tune.first * (c === copies[copies.length - 1] ? 3 : 1)); } catch (e) { // (the last of them gets longer)
          if (gone()) return;
          why = !why || e.best ? e : why;
          if (e.status !== 503) log(`Tuner: ${x.it.n}: ${e.message}`);
          if (e.last) break;
        } finally { this.active.delete(id); }
        if (rec.bytes > from) { began = Date.now() - at; break; }
      }
      if (gone()) return;
      if (began >= this.tune.good) { good = true; drops = 0; }
      if (!good || ++drops > this.tune.drops) break; // (none of them plays, or it's no channel: a few seconds of something)
      await new Promise((ok) => setTimeout(ok, this.tune.pause * drops));
    }
    if (gone()) return;
    if (res.headersSent) return void res.end();
    if (why && why.hdhr) res.setHeader('X-HDHomeRun-Error', why.hdhr);
    throw why && why.status ? why : new HttpError(503, 'The channel can’t be opened right now');
  }

  /**
   * One copy of a channel to the app, until it ends (or can't be opened: thrown, with the tuner's own words for it, hdhr;
   * last: no use trying another copy). patience: how long it has for its first bytes, in ms. rec is counted as in use from before its provider is asked.
   */
  async _tune(req, res, { it, alt }, id, rec, signal, patience) {
    const no = (status, text, more) => Object.assign(new HttpError(status, text), more);
    const none = (e) => no(503, 'The channel can’t be opened right now', { hdhr: '807 No Video Data', best: true, cause: e });
    const src = this.d.inputOf(it);
    if (!src) throw no(404, 'Not playable');
    let input = src.input;
    if (/^\/api\/proxy\/stalker\//.test(it.u)) {
      const t = await this._target(it);
      // (The relay's address is a path on this server ("/c/…"), which ffmpeg can't open: it gets this server's own
      // loopback address instead, like inputOf's, on the port this request came in on. Local files keep their paths.)
      input = t.redirect || (this.d.loopbackBase ? this.d.loopbackBase() : `${req.socket && req.socket.encrypted ? 'https' : 'http'}://127.0.0.1:${req.socket.localPort}`) + t.relay;
    }
    // (The app gone while the portal was being asked: nothing is opened for it.)
    if (signal.aborted) return;
    // (Checked after asking the portal, with nothing awaited until this stream is counted: two apps tuning at the same
    // moment can't both take the last connection.)
    const mine = [...this.active.values()].filter((a) => a.kind === 'hdhr' && a.live);
    if (mine.length >= (this.cfg.hdhr.tuners || 2)) throw no(503, 'All tuners are in use', { hdhr: '805 All Tuners In Use', last: true, best: true });
    // The provider's connections: the household's viewers, recordings and this server's own tuner streams on that list
    // (all in usage — see listUsage in server.js).
    const limit = this.d.connLimit(it);
    if (limit > 0 && this.d.usage(it.src) >= limit) throw no(503, 'The provider has no free connection right now');
    const gave = this.d.held ? this.d.held.giveWay(it.src, limit, this.d.usage(it.src) + 1) : 0;
    Object.assign(rec, { list: it.src, alt, at: Date.now() });
    this.active.set(id, rec);
    if (gave) await new Promise((ok) => setTimeout(ok, GONE_MS)); // (as in xtStream; it's counted by now)
    if (signal.aborted) return;
    const head = () => { if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-store', Connection: 'close' }); };
    const got = (ch) => { rec.bytes += ch.length; rec.at = Date.now(); };
    // Already MPEG-TS over HTTP: pass the bytes on. Anything else (HLS…): ffmpeg repackages it, no re-encoding.
    const isTs = /^https?:/i.test(input) && /\.ts(\?|$)|\/live\/[^/]+\/[^/]+\/\d+$/i.test(input) && !src.local;
    if (isTs) {
      // (Asking the provider stops when the app goes, and a reply that comes after that is closed at once: else the
      // provider connection stayed open, unseen by the limits, until the provider dropped it.)
      const ac = new AbortController(), off = () => ac.abort();
      signal.addEventListener('abort', off, { once: true });
      let slow = setTimeout(off, patience), body = null, full = false;
      const stuck = setInterval(() => { if (!slow && !full && Date.now() - rec.at > this.tune.stall) off(); }, this.tune.stall / 6);
      try {
        const up = await fetchAny(input, { headers: { 'User-Agent': this.d.settings().userAgent || 'VLC/3.0.21 LibVLC/3.0.21', ...(src.headers || {}) }, redirect: 'follow', signal: ac.signal });
        if (!up.ok || !up.body || /^(text\/html|application\/json)/i.test(up.headers.get('content-type') || '')) { try { up.body && up.body.cancel().catch(() => {}); } catch {} throw new Error(up.ok ? 'it sent a page, not a channel' : `HTTP ${up.status}`); }
        body = Readable.fromWeb(up.body);
        body.on('error', () => {});
        await new Promise((ok, fail) => {
          body.on('data', (ch) => {
            if (slow) { clearTimeout(slow); slow = null; head(); }
            got(ch);
            if (!res.write(ch)) { full = true; body.pause(); drained(res).then(() => { full = false; rec.at = Date.now(); body.resume(); }); }
          });
          body.once('end', ok); body.once('close', ok); body.once('error', fail);
          signal.addEventListener('abort', ok, { once: true });
        });
      } catch (e) {
        // (The provider refusing is said, as a tuner without a signal says it: it was "200 OK" and then nothing, which a
        // media server takes for a channel that works and asks for again and again.)
        if (!signal.aborted) log(`Tuner: ${it.n}: ${ac.signal.aborted ? 'no answer' : e.message}`);
        throw none(e);
      } finally { clearTimeout(slow); clearInterval(stuck); signal.removeEventListener('abort', off); off(); if (body) body.destroy(); }
      if (slow) throw none();
      return;
    }
    if (!this.d.media.available) throw none();
    const hdr = Object.entries(src.headers || {}).map(([k, v]) => `${k}: ${v}\r\n`).join('');
    const args = ['-hide_banner', '-loglevel', 'error', ...(hdr && /^https?:/i.test(input) ? ['-headers', hdr] : []), '-i', input, '-map', '0:v:0?', '-map', '0:a?', '-c', 'copy', '-f', 'mpegts', 'pipe:1'];
    const ff = spawn(this.d.media.ffmpegBin || 'ffmpeg', args, { stdio: ['ignore', 'pipe', 'ignore'] });
    const kill = () => { try { ff.kill('SIGKILL'); } catch {} };
    signal.addEventListener('abort', kill, { once: true });
    let any = false;
    const slow = setTimeout(() => { if (!any) kill(); }, patience * 2); // (an HLS channel reads a playlist and some pieces first)
    await new Promise((ok) => {
      ff.on('error', (e) => { log(`Tuner: ${it.n}: ${e.message}`); ok(); });
      ff.stdout.on('data', (ch) => {
        any = true; head(); got(ch);
        if (!res.write(ch)) { ff.stdout.pause(); drained(res).then(() => ff.stdout.resume()); }
      });
      // ('close', not 'exit': ffmpeg can have exited with its last output still unread, and ending the answer then cut
      // that off.)
      ff.on('close', ok);
    });
    clearTimeout(slow);
    signal.removeEventListener('abort', kill);
    if (!any) throw none();
  }

  /** Profiles watching through the tuner now, and the end of it for one: only when the admin has the tuner keep to its
      profile's screen time (lib/routes-p11.js counts and stops them). */
  tunerWatching() { return this.cfg.hdhr.limits ? [...this.active.values()].filter((a) => a.kind === 'hdhr' && a.live && a.bytes).map((a) => a.pid) : []; }
  stopTuner(pid) { if (this.cfg.hdhr.limits) for (const a of [...this.active.values()]) if (a.kind === 'hdhr' && a.live && a.pid === pid && a.stop) a.stop(); }

  // ------------------------------------------------------------ routing (paths outside /api)
  /** Handles the outputs' own addresses; false when the path isn't one of them. */
  async handle(req, res, pathname, q) {
    const c = this.cfg;
    const xt = /^\/(player_api|get|xmltv|panel_api)\.php$/.exec(pathname);
    const ts = /^\/timeshift\/([^/]+)\/([^/]+)\/(\d+)\/([^/]+)\/(\d+(?:\.[a-z0-9]+)?)$/i.exec(pathname) || (pathname === '/streaming/timeshift.php' ? [] : null);
    const pic = /^\/x-pic\/([\w-]{22})\/(channel-logo|art)\/(.+)$/.exec(pathname);
    if (pic) {
      if (pic[1] !== this._picSig(pic[2], pic[3])) throw new HttpError(404, 'Not found');
      await this.d.ready();
      await this.d.picture(req, res, pic[2], pic[3]);
      return true;
    }
    const xs = /^\/(api|c|k|h)\//.test(pathname) ? null : /^\/(live|movie|series)\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(pathname) || /^\/()([^/]+)\/([^/]+)\/(\d+(?:\.[a-z0-9]+)?)$/i.exec(pathname);
    const hd = /^\/(discover\.json|lineup\.json|lineup\.m3u|lineup_status\.json|lineup\.post|device\.xml|epg\.xml|hdhr\/epg\.xml|auto\/v[\d.]+)$/.test(pathname);
    if (!xt && !xs && !hd && !ts) return false;
    if ((xs || ts) && !xt && !c.xtream.enabled) return false;
    if (xt && !c.xtream.enabled) throw new HttpError(404, 'Not found');
    if (hd && !c.hdhr.enabled) return false;
    await this.d.ready();
    if (hd) {
      // (Also not for a request that came through a reverse proxy or tunnel on this machine for someone outside: without
      // TRUST_PROXY its address is 127.0.0.1, so the whole internet got the tuner — every channel, with no password.
      // These headers can only be added, so this can turn a request away but never let one in.)
      if (!privateIp(this.d.clientIp(req)) || forwardedFromOutside(req)) throw new HttpError(403, 'The tuner only answers on the local network.');
      await this.hdhr(req, res, pathname);
      return true;
    }
    if (xt && req.method === 'POST') {
      // (Some apps — IPTV Smarters — send the name, password and question as a form, not in the address: they were told
      // "wrong password", and the tenth question locked the address out.)
      const form = new URLSearchParams(String(await readBody(req, 64 * 1024)));
      q = new URLSearchParams(q);
      for (const [k, v] of form) if (!q.has(k)) q.set(k, v);
    }
    if (ts) {
      const [, user, pass, min, start, id] = ts.length ? ts : ['', q.get('username'), q.get('password'), q.get('duration'), q.get('start'), String(q.get('stream') || '')];
      await this.xtStream(req, res, 'live', user, pass, id, { start, min });
      return true;
    }
    if (xt) {
      if (xt[1] === 'player_api' || xt[1] === 'panel_api') await this.playerApi(req, res, q);
      else if (xt[1] === 'get') await this.m3u(req, res, q);
      else await this.xmltv(req, res, q);
      return true;
    }
    // (The server hands over the path already decoded: decoding the name and password again turned a password with
    // a "%" in it — sent as %25 — into a server error, or into another password.)
    await this.xtStream(req, res, xs[1] === 'series' ? 'series' : xs[1] === 'movie' ? 'movie' : 'live', xs[2], xs[3], xs[4]);
    return true;
  }
}

module.exports = { Outputs, fnv31, privateIp, streamJsonArray };
