'use strict';
/**
 * Pictures from plain-http addresses (most providers' channel logos), passed along by the server for pages opened at
 * an https address — where the browser won't load http pictures at all, so three channels in four had no logo (2.9.2).
 *
 * Only addresses the catalogue itself has (a channel's logo, a title's poster): this isn't a way to fetch anything
 * else. Each picture is fetched once and kept in data/cache/img for 30 days; one that couldn't be fetched isn't asked
 * for again for an hour. A few at a time, so a page full of logos doesn't send dozens of requests to one host at once.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const dns = require('dns');
const net = require('net');
const { privateIp } = require('./outputs');

const MAX_HOPS = 5;
/** Is this address one on this machine or the local network (or not a usable address at all)? */
function localAddr(ip) {
  const v = String(ip || '').toLowerCase().replace(/^\[|\]$/g, '');
  // NAT64 (64:ff9b::a.b.c.d / 64:ff9b::XXXX:XXXX) reaches the IPv4 address inside it: judge that one. (The local-use
  // NAT64 range 64:ff9b:1::/48 is local by definition.)
  if (/^64:ff9b:1:/.test(v)) return true;
  const n64 = /^64:ff9b::(?:(\d+\.\d+\.\d+\.\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/.exec(v);
  if (n64) {
    const v4 = n64[1] || [parseInt(n64[2], 16) >> 8, parseInt(n64[2], 16) & 255, parseInt(n64[3], 16) >> 8, parseInt(n64[3], 16) & 255].join('.');
    return localAddr(v4);
  }
  return privateIp(v) || /^0\./.test(v) || v === '0.0.0.0' || v === '::' || /^::ffff:(0|127)\./.test(v) || /^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(v);
}
/** Does this host name or address lead to this machine or the local network? (Names are looked up.) */
async function localHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost')) return true;
  if (net.isIP(h)) return localAddr(h);
  try { return (await dns.promises.lookup(h, { all: true })).some((a) => localAddr(a.address)); } catch { return false; }
}

const KEEP = 30 * 86400e3;
const FRESH = 20 * 86400e3; // after this it's fetched again when it's next shown (the one here meanwhile, and for good if it can't be had)
const HOST_DOWN_FOR = 10 * 60e3;
const FIRST_MS = 6000, REST_MS = 9000; // for an answer to begin, and for the rest of it
const hostOf = (u) => { try { return new URL(u).host; } catch { return ''; } };
const FAIL_FOR = 3600e3;
const MAX_BYTES = 2 * 1024 * 1024;
const TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/svg+xml': '.svg', 'image/x-icon': '.ico', 'image/vnd.microsoft.icon': '.ico', 'image/bmp': '.bmp', 'image/avif': '.avif' };
// (Worked out once, not for every picture asked for.)
const EXTS = [...new Set(Object.values(TYPES))];
const TYPE_OF = Object.fromEntries(EXTS.map((ext) => [ext, Object.keys(TYPES).find((t) => TYPES[t] === ext)]));
const SWEEP_EVERY = 86400e3;

class ImgProxy {
  /** deps: { fetch(url, opts), allowed(url) → bool, headers() → {} (sent with each request: the player name), at once } */
  constructor(dir, deps) {
    this.dir = dir;
    this.deps = deps;
    this.failed = new Map(); // url → when it last couldn't be fetched
    this.downHosts = new Map(); // host → when it last didn't answer at all
    this.answered = new Map(); // host → when it last answered anything (0: and not the last time)
    this.asking = new Map(); // url → its fetch under way (one for everyone asking)
    this.queue = [];
    this.running = 0;
    this.max = deps.atOnce || 6;
    this.extOf = new Map(); // file name → the extension it was kept with (no looking for each of the others every time)
    fs.mkdirSync(dir, { recursive: true });
    // Pictures past their 30 days are deleted once a day: the folder otherwise only ever grew, keeping the logos and
    // posters of every channel and title the catalogue ever had (and stray .tmp files of fetches cut short).
    this._sweepTimer = setTimeout(() => this.sweep(), 60e3);
    if (this._sweepTimer.unref) this._sweepTimer.unref();
  }
  async sweep() {
    clearTimeout(this._sweepTimer);
    try {
      const now = Date.now();
      for (const f of await fs.promises.readdir(this.dir)) {
        const full = path.join(this.dir, f);
        try {
          const st = await fs.promises.stat(full);
          if (st.isFile() && now - st.mtimeMs > (f.endsWith('.tmp') ? 3600e3 : KEEP)) { await fs.promises.unlink(full); this.extOf.delete(f.replace(/\.[a-z]+$/, '')); }
        } catch {}
      }
    } catch {}
    this._sweepTimer = setTimeout(() => this.sweep(), SWEEP_EVERY);
    if (this._sweepTimer.unref) this._sweepTimer.unref();
  }
  name(url) { return crypto.createHash('sha1').update(url).digest('hex'); }
  /** The kept picture for an address: { file, type }, fetching it first if need be. Throws when it can't be had. */
  async get(url) {
    if (!/^http:\/\/[^\s]+$/i.test(url || '') || url.length > 2000) throw Object.assign(new Error('Not a picture address'), { status: 400 });
    if (!this.deps.allowed(url)) throw Object.assign(new Error('Not a picture this server has'), { status: 404 });
    const kept = this._kept(url);
    if (kept) {
      // (3.4.0: a logo was thrown away at 30 days and asked for again: a channel whose picture server had gone by then, or
      // was away just then, lost it.)
      if (kept.old && !this.asking.has(url)) {
        const later = () => { const t = (Date.now() - FRESH + 86400e3) / 1000; return fs.promises.utimes(kept.file, t, t).catch(() => {}); };
        const p = (this._isDown(hostOf(url)) ? Promise.reject(new Error('down')) : this._slot(() => this._fetch(url))).then((n) => { if (n.file !== kept.file) fs.promises.unlink(kept.file).catch(() => {}); return n; }, () => later().then(() => kept)).finally(() => this.asking.delete(url));
        this.asking.set(url, p);
      }
      return { file: kept.file, type: kept.type };
    }
    const f = this.failed.get(url);
    if (f && Date.now() - f < FAIL_FOR) throw Object.assign(new Error('That picture couldn’t be fetched'), { status: 404 });
    // (A host that didn't answer a moment ago isn't waited on again for each of its pictures: a page of logos from one
    // that's down would otherwise hold every place in the queue for seconds, and the good ones behind them.)
    if (this._isDown(hostOf(url))) throw Object.assign(new Error('That picture’s server isn’t answering'), { status: 404 });
    let p = this.asking.get(url);
    if (!p) { p = this._slot(() => this._fetch(url)).finally(() => this.asking.delete(url)); this.asking.set(url, p); }
    return p;
  }
  _isDown(host) { return Date.now() - (this.downHosts.get(host) || 0) < HOST_DOWN_FOR; }
  /**
   * This one had no answer. The whole host is passed over for a while — unless it has just been answering others: then
   * once more without an answer, first. (3.4.0: one slow picture among a page of logos took all of them away for ten minutes.)
   */
  _silent(host) {
    const at = this.answered.get(host);
    if (at && Date.now() - at < HOST_DOWN_FOR) this.answered.set(host, 0); else this.downHosts.set(host, Date.now());
  }
  _kept(url) {
    const name = this.name(url), base = path.join(this.dir, name);
    // (The extension it was kept with first; else each one, without an exception for every file that isn't there —
    // these are synchronous, and a page of logos asks for hundreds at once.)
    const known = this.extOf.get(name);
    for (const ext of known ? [known, ...EXTS.filter((e) => e !== known)] : EXTS) {
      const st = fs.statSync(base + ext, { throwIfNoEntry: false });
      if (st && Date.now() - st.mtimeMs < KEEP) {
        if (known !== ext) { if (this.extOf.size > 50000) this.extOf.clear(); this.extOf.set(name, ext); }
        return { file: base + ext, type: TYPE_OF[ext], old: Date.now() - st.mtimeMs > FRESH };
      }
    }
    return null;
  }
  _slot(fn) {
    return new Promise((ok, no) => {
      const run = () => { this.running++; fn().then(ok, no).finally(() => { this.running--; const n = this.queue.shift(); if (n) n(); }); };
      if (this.running < this.max) run(); else this.queue.push(run);
    });
  }
  async _fetch(url) {
    // (Waiting in the queue while its host was found not to answer: not asked either.)
    if (this._isDown(hostOf(url))) throw Object.assign(new Error('That picture’s server isn’t answering'), { status: 404 });
    const ac = new AbortController();
    let t = setTimeout(() => ac.abort(), FIRST_MS), came = false;
    try {
      // Redirects are followed here, a hop at a time, and never to this machine or the local network: a catalogue's
      // picture address that redirected to 127.0.0.1 or a router's page had the server fetch it for anyone asking.
      // (A picture whose own address is on the local network — a provider there — still goes there, and so may its
      // redirects.)
      let r, at = url, firstLocal = null;
      for (let hop = 0; ; hop++) {
        r = await this.deps.fetch(at, { headers: this.deps.headers ? this.deps.headers() : {}, signal: ac.signal, redirect: 'manual' });
        if (!hop) { came = true; this.answered.set(hostOf(url), Date.now()); if (this.answered.size > 5000) this.answered.clear(); }
        const loc = r.status >= 300 && r.status < 400 && r.headers.get('location');
        if (!loc) break;
        if (r.body && r.body.cancel) r.body.cancel().catch(() => {});
        if (hop >= MAX_HOPS) throw new Error('too many redirects');
        const next = new URL(loc, at);
        if (!/^https?:$/.test(next.protocol)) throw new Error('not a picture');
        if (firstLocal === null) firstLocal = await localHost(new URL(url).hostname);
        if (!firstLocal && await localHost(next.hostname)) throw new Error('redirect to the local network');
        at = next.href;
      }
      const type = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!r.ok || !TYPES[type]) throw Object.assign(new Error('not a picture'), { soon: r.status >= 500 || r.status === 429 });
      clearTimeout(t); t = setTimeout(() => ac.abort(), REST_MS);
      const len = Number(r.headers.get('content-length')) || 0;
      if (len > MAX_BYTES) throw new Error('too big');
      // Read a piece at a time and stop past the limit: an answer with no length (chunked) used to be read whole into
      // memory first, however big, and only then found too big.
      let buf;
      if (r.body && r.body.getReader) {
        const reader = r.body.getReader(), parts = [];
        let n = 0;
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            n += value.length;
            if (n > MAX_BYTES) throw new Error('too big');
            parts.push(Buffer.from(value));
          }
        } finally { reader.cancel().catch(() => {}); }
        buf = Buffer.concat(parts);
      } else buf = Buffer.from(await r.arrayBuffer());
      if (!buf.length || buf.length > MAX_BYTES) throw new Error('too big');
      const file = path.join(this.dir, this.name(url) + TYPES[type]);
      await fs.promises.writeFile(file + '.tmp', buf);
      await fs.promises.rename(file + '.tmp', file);
      this.extOf.set(this.name(url), TYPES[type]);
      this.failed.delete(url);
      return { file, type };
    } catch (e) {
      // (Not a "no" but no answer, or a bad moment of its server's: asked again in ten minutes, not in an hour. When it's
      // this server that can't look names up just now, nothing is held against anybody.)
      const code = String((e && e.cause && e.cause.code) || ''), quiet = e && (e.name === 'AbortError' || /fetch failed|ECONN|ETIMEDOUT|EHOSTUNREACH|ENOTFOUND|socket/i.test(String(e.message) + code));
      const ours = /^(EAI_AGAIN|ENETUNREACH|ENETDOWN)$/.test(code);
      if (!ours) this.failed.set(url, Date.now() - (quiet || (e && e.soon) ? FAIL_FOR - HOST_DOWN_FOR : 0));
      // (No answer at all — not a "no" from it: the whole host is passed over for a while.)
      if (quiet && !came && !ours) this._silent(hostOf(url));
      if (this.failed.size > 20000) this.failed.clear();
      throw Object.assign(new Error('That picture couldn’t be fetched'), { status: 404 });
    } finally { clearTimeout(t); }
  }
}

/** On an https page, the address a picture is shown from (http ones through the server); otherwise as it is. */
function viaServer(url) { return /^http:\/\//i.test(url || '') ? '/api/img?u=' + encodeURIComponent(url) : url; }

module.exports = { ImgProxy, viaServer, localHost };
