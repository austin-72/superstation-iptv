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

const KEEP = 30 * 86400e3;
const HOST_DOWN_FOR = 10 * 60e3;
const hostOf = (u) => { try { return new URL(u).host; } catch { return ''; } };
const FAIL_FOR = 3600e3;
const MAX_BYTES = 2 * 1024 * 1024;
const TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/svg+xml': '.svg', 'image/x-icon': '.ico', 'image/vnd.microsoft.icon': '.ico', 'image/bmp': '.bmp', 'image/avif': '.avif' };

class ImgProxy {
  /** deps: { fetch(url, opts), allowed(url) → bool, headers() → {} (sent with each request: the player name), at once } */
  constructor(dir, deps) {
    this.dir = dir;
    this.deps = deps;
    this.failed = new Map(); // url → when it last couldn't be fetched
    this.downHosts = new Map(); // host → when it last didn't answer at all
    this.asking = new Map(); // url → its fetch under way (one for everyone asking)
    this.queue = [];
    this.running = 0;
    this.max = deps.atOnce || 6;
    fs.mkdirSync(dir, { recursive: true });
  }
  name(url) { return crypto.createHash('sha1').update(url).digest('hex'); }
  /** The kept picture for an address: { file, type }, fetching it first if need be. Throws when it can't be had. */
  async get(url) {
    if (!/^http:\/\/[^\s]+$/i.test(url || '') || url.length > 2000) throw Object.assign(new Error('Not a picture address'), { status: 400 });
    if (!this.deps.allowed(url)) throw Object.assign(new Error('Not a picture this server has'), { status: 404 });
    const kept = this._kept(url);
    if (kept) return kept;
    const f = this.failed.get(url);
    if (f && Date.now() - f < FAIL_FOR) throw Object.assign(new Error('That picture couldn’t be fetched'), { status: 404 });
    // (A host that didn't answer a moment ago isn't waited on again for each of its pictures: a page of logos from one
    // that's down would otherwise hold every place in the queue for seconds, and the good ones behind them.)
    const host = hostOf(url), hd = this.downHosts.get(host);
    if (hd && Date.now() - hd < HOST_DOWN_FOR) throw Object.assign(new Error('That picture’s server isn’t answering'), { status: 404 });
    let p = this.asking.get(url);
    if (!p) { p = this._slot(() => this._fetch(url)).finally(() => this.asking.delete(url)); this.asking.set(url, p); }
    return p;
  }
  _kept(url) {
    const base = path.join(this.dir, this.name(url));
    for (const ext of new Set(Object.values(TYPES))) {
      try { const st = fs.statSync(base + ext); if (Date.now() - st.mtimeMs < KEEP) return { file: base + ext, type: Object.keys(TYPES).find((t) => TYPES[t] === ext) }; } catch {}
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
    const hd = this.downHosts.get(hostOf(url));
    if (hd && Date.now() - hd < HOST_DOWN_FOR) throw Object.assign(new Error('That picture’s server isn’t answering'), { status: 404 });
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 6000);
    try {
      const r = await this.deps.fetch(url, { headers: this.deps.headers ? this.deps.headers() : {}, signal: ac.signal, redirect: 'follow' });
      const type = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!r.ok || !TYPES[type]) throw new Error('not a picture');
      const len = Number(r.headers.get('content-length')) || 0;
      if (len > MAX_BYTES) throw new Error('too big');
      const buf = Buffer.from(await r.arrayBuffer());
      if (!buf.length || buf.length > MAX_BYTES) throw new Error('too big');
      const file = path.join(this.dir, this.name(url) + TYPES[type]);
      await fs.promises.writeFile(file + '.tmp', buf);
      await fs.promises.rename(file + '.tmp', file);
      this.failed.delete(url);
      return { file, type };
    } catch (e) {
      this.failed.set(url, Date.now());
      // (No answer at all — not a "no" from it: the whole host is passed over for a while.)
      if (e && (e.name === 'AbortError' || /fetch failed|ECONN|ETIMEDOUT|EHOSTUNREACH|ENOTFOUND|socket/i.test(String(e.message) + String(e.cause && e.cause.code)))) this.downHosts.set(hostOf(url), Date.now());
      if (this.failed.size > 20000) this.failed.clear();
      throw Object.assign(new Error('That picture couldn’t be fetched'), { status: 404 });
    } finally { clearTimeout(t); }
  }
}

/** On an https page, the address a picture is shown from (http ones through the server); otherwise as it is. */
function viaServer(url) { return /^http:\/\//i.test(url || '') ? '/api/img?u=' + encodeURIComponent(url) : url; }

module.exports = { ImgProxy, viaServer };
