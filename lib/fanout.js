'use strict';
const crypto = require('crypto');
const { HttpError } = require('./util');

/**
 * Watch-party streaming: one provider connection, many viewers.
 *
 * Normally every viewer's browser fetches the stream itself (one provider connection each). In a watch party the
 * members watch the same thing at the same moment, so the server fetches it once and hands the same bytes to
 * everyone:
 *  - HLS ('pl' playlists, 'seg' segments/keys): a short-lived shared cache keyed by the upstream address, so N
 *    members cause one upstream request per playlist refresh and per segment (requests in flight are shared too).
 *  - Continuous MPEG-TS ('ts'): one upstream request, broadcast to every member. Someone joining later starts at the
 *    last whole picture (or the next 188-byte packet), with the latest PAT/PMT tables first so the player can start
 *    decoding. A member who can't keep up is dropped (their player reconnects) rather than holding everyone else back.
 *  - Files ('file': MP4 films and episodes): fetched in 2 MB pieces, one at a time, and shared — the members play in
 *    sync, so they ask for the same pieces.
 * Only addresses this server signed can be fetched (like the relay), so it can't be used as an open proxy.
 */
const CHUNK = 2 * 1024 * 1024;
const TS = 188;
const SLOW = 8 * 1024 * 1024; // bytes waiting for one member before they're dropped
const IDLE_MS = 8000; // keep a broadcast open this long after the last member leaves (zapping, reconnecting)
const FORGET_MS = 15 * 60e3; // a file or party nobody has asked about for this long is forgotten (pieces are cached 10 min)

class Fanout {
  /**
   * fetch(url, opts) → Response (WHATWG); headers(target) → request headers for upstream; maxBytes: cache size.
   * onUpstream(kind) is called for every request made to the provider (tests and statistics).
   */
  constructor({ fetch, headers, maxBytes = 96 * 1024 * 1024, onUpstream, onBytes, now, slowBytes, timeout = 30000 } = {}) {
    this.fetch = fetch;
    this.headers = headers || (() => ({}));
    this.secret = crypto.randomBytes(32);
    this.maxBytes = maxBytes;
    this.cache = new Map(); // key -> { at, ttl, size, value, pending }
    this.size = 0;
    this.ts = new Map(); // upstream url -> broadcast
    this.files = new Map(); // upstream url -> { total, type, queue, at }
    this.streams = new Map(); // party id -> { k, url, kind, list, at }
    this.seen = new Map(); // party id -> last request time
    this.onUpstream = onUpstream || (() => {});
    this.onBytes = onBytes || null;
    this.now = now || (() => Date.now());
    this.upstream = 0;
    this.slowBytes = slowBytes || SLOW;
    this.timeout = timeout; // a playlist or segment the provider doesn't finish sending in this time fails (file pieces get twice as long)
    this.pruned = this.now();
  }

  /** Forgets files and parties nobody has used for a while (else both lists grew for as long as the server ran). */
  _prune() {
    const now = this.now();
    if (now - this.pruned < 60e3) return;
    this.pruned = now;
    for (const [u, f] of this.files) if (now - f.at > FORGET_MS) this.files.delete(u);
    for (const [p, t] of this.seen) if (now - t > FORGET_MS) this.seen.delete(p);
    // (A party's stream nobody has fetched for that long, as a backstop to forget() when a party ends.)
    for (const [p, s] of this.streams) if (!this.seen.has(p) && now - s.at > FORGET_MS) this.streams.delete(p);
  }

  // ------------------------------------------------------------------ signing
  sign(t) {
    const d = Buffer.from(JSON.stringify(t)).toString('base64url');
    const s = crypto.createHmac('sha256', this.secret).update(d).digest('base64url').slice(0, 32);
    return `/api/fan?d=${d}&s=${s}`;
  }
  verify(d, s) {
    if (!d || !s) throw new HttpError(400, 'Missing signature');
    const expect = crypto.createHmac('sha256', this.secret).update(d).digest('base64url').slice(0, 32);
    // (Compared as bytes: a 32-character signature with a non-ASCII character is longer in bytes and made timingSafeEqual throw — a 500.)
    const sb = Buffer.from(String(s));
    if (sb.length !== expect.length || !crypto.timingSafeEqual(sb, Buffer.from(expect))) throw new HttpError(403, 'Invalid party stream link (restart playback)');
    return JSON.parse(Buffer.from(d, 'base64url').toString('utf8'));
  }

  // ------------------------------------------------------------------ which parties are sharing right now
  /** Remembers the shared stream for a party (one at a time: a new title replaces the old one). */
  register(party, info) { this.streams.set(party, { ...info, at: this.now() }); }
  streamFor(party, k) { const s = this.streams.get(party); return s && s.k === k ? s : null; }
  /** How the party's shared stream last went (3.0.9): one that fails is given up for the copy a member moves on to (lib/routes-p2.js). */
  _went(party, ok) { const s = this.streams.get(party); if (s) s.failed = !ok; }
  forget(party) { this._over(party); this.streams.delete(party); this.seen.delete(party); }
  /** The party's channel isn't wanted by it any more: closed with its last member, not eight seconds later (IDLE_MS). → the broadcast, or null. */
  _over(party) {
    const s = this.streams.get(party), b = s && s.u && this.ts.get(s.u);
    if (!b || [...b.clients].some((r) => r._fanParty !== party)) return null; // (another party is on it too)
    b.over = true;
    if (!b.clients.size) this._close(b);
    return b;
  }
  /**
   * The party goes on to something else: what it had is let go of before that is asked for (its members are on their way
   * from it: 1.5 s at most). → whether a connection was closed. (3.0.10: it was kept for eight seconds in case somebody
   * came back, and on an account that allows one connection the party's next channel was refused.)
   */
  async letGo(party) {
    const b = this._over(party);
    for (let i = 0; b && !b.closed && i < 30; i++) await new Promise((ok) => setTimeout(ok, 50));
    if (b && !b.closed) this._close(b);
    return !!b;
  }
  /** Has anyone in this party fetched the shared stream in the last 20 seconds? */
  active(party) { const t = this.seen.get(party); return !!t && this.now() - t < 20000; }
  _touch(party) { if (party) this.seen.set(party, this.now()); }

  // ------------------------------------------------------------------ requests
  async handle(req, res, q) {
    const t = this.verify(q.get('d'), q.get('s'));
    this._prune();
    this._touch(t.p);
    if (t.m === 'ts') return this._ts(req, res, t);
    try {
      const r = await (t.m === 'file' ? this._file(req, res, t) : t.m === 'pl' ? this._playlist(req, res, t) : this._segment(req, res, t));
      // (416: a player asking past the end of a film isn't the stream failing.)
      this._went(t.p, res.statusCode < 400 || res.statusCode === 416);
      return r;
    } catch (e) { this._went(t.p, false); throw e; }
  }

  async _get(t, kind, extra) {
    this.upstream++;
    this.onUpstream(kind, t.u);
    const headers = { ...this.headers(t), ...(extra || {}) };
    // A time limit for the whole answer: otherwise a provider that stalls holds every member (they all wait for
    // the same request) and, for files, everything queued behind it.
    const ms = this.timeout * (kind === 'file' ? 2 : 1);
    const signal = AbortSignal.timeout(ms);
    // (A provider hanging up half-way is its fault, said as such: thrown as it came, it was a server error, reported.)
    const read = (fn) => async () => { try { return await fn(); } catch (e) { throw signal.aborted ? new HttpError(504, 'The provider didn’t answer in time') : e instanceof HttpError ? e : new HttpError(502, `The provider stopped sending: ${(e.cause && e.cause.message) || e.message}`); } };
    let r;
    try { r = await this.fetch(t.u, { headers, redirect: 'follow', signal }); } catch (e) { throw signal.aborted ? new HttpError(504, 'The provider didn’t answer in time') : new HttpError(502, `The provider couldn’t be reached: ${(e.cause && e.cause.message) || e.message}`); }
    const cancel = () => { if (r.body) r.body.cancel().catch(() => {}); };
    /** At most `max` bytes of it: what comes after isn't waited for (`all`: then it's too big, and fails). */
    const some = async (max, all) => {
      if (!r.body) return Buffer.alloc(0);
      const reader = r.body.getReader(), parts = [];
      let n = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return Buffer.concat(parts, n);
        n += value.length;
        parts.push(value);
        if (n <= max) continue;
        reader.cancel().catch(() => {});
        if (all) throw new HttpError(502, 'That file is too big to be shared');
        return Buffer.concat(parts, n).subarray(0, max);
      }
    };
    return { ok: r.ok, status: r.status, url: r.url, headers: r.headers, cancel, text: read(() => r.text()), arrayBuffer: read(() => r.arrayBuffer()), read: (max, all) => read(() => some(max, all))() };
  }

  /** A shared, short-lived cache: everyone asking for `key` while it's being fetched waits for the same answer. */
  _cached(key, ttl, fn) {
    const now = this.now();
    const hit = this.cache.get(key);
    if (hit && hit.pending) return hit.pending;
    if (hit && now - hit.at < hit.ttl) { this.cache.delete(key); this.cache.set(key, hit); return Promise.resolve(hit.value); }
    if (hit) this._drop(key);
    const entry = { at: now, ttl, size: 0, value: null, pending: null };
    entry.pending = Promise.resolve().then(fn).then((v) => {
      entry.pending = null;
      entry.value = v;
      entry.ttl = typeof v.ttl === 'number' ? v.ttl : ttl;
      entry.at = this.now();
      entry.size = v.body ? v.body.length : 0;
      this.size += entry.size;
      this._trim();
      return v;
    }, (e) => { this.cache.delete(key); throw e; });
    this.cache.set(key, entry);
    return entry.pending;
  }
  _drop(key) { const e = this.cache.get(key); if (e) { this.size -= e.size; this.cache.delete(key); } }
  _trim() {
    for (const [k, e] of this.cache) {
      if (this.size <= this.maxBytes) break;
      if (!e.pending) this._drop(k);
    }
  }

  async _playlist(req, res, t) {
    const v = await this._cached('pl:' + t.u, 1500, async () => {
      const up = await this._get(t, 'playlist');
      const text = await up.text();
      if (!up.ok) return { status: up.status, type: 'text/plain', body: Buffer.from(text), ttl: 1000 };
      const body = Buffer.from(this.rewrite(text, up.url || t.u, t));
      // Live playlists change every few seconds; finished ones (films) never do.
      const live = !/#EXT-X-ENDLIST/i.test(text);
      const td = Number((/#EXT-X-TARGETDURATION:\s*(\d+(?:\.\d+)?)/i.exec(text) || [])[1]) || 6;
      return { status: 200, type: 'application/vnd.apple.mpegurl', body, ttl: live ? Math.max(500, Math.min(3000, td * 1000 / 3)) : 10 * 60e3 };
    });
    this._send(res, v, { 'Cache-Control': 'no-cache' });
  }

  async _segment(req, res, t) {
    const v = await this._cached('seg:' + t.u, 30e3, async () => {
      const up = await this._get(t, 'segment');
      const body = Buffer.from(await up.arrayBuffer());
      return { status: up.status, type: up.headers.get('content-type') || 'video/mp2t', body, ttl: up.ok ? 30e3 : 1000 };
    });
    // (Byte-range playlists ask for parts of one file: serve them from the cached whole.)
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (range && (range[1] || range[2]) && v.status === 200) {
      const len = v.body.length;
      // (A suffix "bytes=-N" is the last N bytes; an end before the start, or nothing left to send, is unsatisfiable.)
      const suffix = !range[1];
      const a = suffix ? Math.max(0, len - Number(range[2])) : Number(range[1]);
      const b = range[2] && !suffix ? Math.min(Number(range[2]), len - 1) : len - 1;
      if (a >= len || (suffix && !Number(range[2])) || (!suffix && range[2] && Number(range[2]) < a)) { res.writeHead(416, { 'Content-Range': `bytes */${len}` }); return res.end(); }
      const part = v.body.subarray(a, b + 1);
      res.writeHead(206, { 'Content-Type': v.type, 'Content-Length': part.length, 'Content-Range': `bytes ${a}-${b}/${v.body.length}`, 'Accept-Ranges': 'bytes' });
      return res.end(part);
    }
    this._send(res, v, { 'Cache-Control': 'max-age=60' });
  }

  _send(res, v, extra) {
    if (this.onBytes) this.onBytes(v.body.length);
    res.writeHead(v.status, { 'Content-Type': v.type, 'Content-Length': v.body.length, ...extra });
    res.end(v.body);
  }

  /** Points every address in an HLS playlist back here (playlists as 'pl', segments and keys as 'seg'). */
  rewrite(text, base, t) {
    const abs = (u) => { try { return new URL(u, base).href; } catch { return u; } };
    const master = /#EXT-X-STREAM-INF/i.test(text);
    const mk = (u, m) => this.sign({ p: t.p, k: t.k, h: t.h, ua: t.ua, ref: t.ref, u: abs(u), m });
    return text.split(/\r?\n/).map((line) => {
      const s = line.trim();
      if (!s) return line;
      if (s.startsWith('#')) {
        if (!s.includes('URI="')) return line;
        // Alternative renditions (#EXT-X-MEDIA) are playlists; keys, init sections and parts are files.
        const isPl = /^#EXT-X-(MEDIA|I-FRAME-STREAM-INF)\b/i.test(s);
        // (A key written into the playlist itself — "data:…" — stays there, as in lib/proxy.js and the relay: on a list
        // with a proxy it went to the proxy as an address to connect to, and the whole stream failed.)
        return s.replace(/URI="([^"]+)"/g, (m0, u) => (/^(data|skd):/i.test(u) ? m0 : `URI="${mk(u, isPl ? 'pl' : 'seg')}"`));
      }
      return mk(s, master ? 'pl' : 'seg');
    }).join('\n');
  }

  // ------------------------------------------------------------------ continuous MPEG-TS, broadcast
  _ts(req, res, t) {
    // (HEAD: the headers and nothing else — it joined the broadcast, sent nothing, and never ended.)
    if (req && req.method === 'HEAD') { res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-cache' }); return res.end(); }
    let b = this.ts.get(t.u);
    // (A provider that stops sending but keeps the connection open: the members' players reconnect, each time within
    // IDLE_MS, and joined the same silent broadcast again — it never closed. Nothing for this long: start afresh.)
    if (b && this.now() - (b.last || b.opened) > this.timeout) { this._close(b); b = null; }
    if (!b) { b = this._open(t); this.ts.set(t.u, b); }
    clearTimeout(b.idle);
    if (b.over && this.streams.has(t.p)) b.over = false; // (wanted again)
    res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-cache' });
    if (res.flushHeaders) res.flushHeaders();
    // Start with the latest programme tables, so a late joiner's player knows what's in the stream.
    if (b.pat) res.write(b.pat);
    for (const pkt of b.pmt.values()) res.write(pkt);
    // (3.4.0: and what has come since its last whole picture: somebody joining in the middle looked at nothing until the
    // next one, two to ten seconds later, sound or no sound.)
    if (b.key) for (const x of b.key) res.write(x);
    res._fanParty = t.p; // (see _data: a member's one long request keeps the party marked as watching)
    b.clients.add(res);
    res.on('close', () => {
      b.clients.delete(res);
      if (!b.bytes) this._went(t.p, false); // (gone before the provider had sent anything)
      if (!b.clients.size && b.over) this._close(b);
      else if (!b.clients.size) b.idle = setTimeout(() => this._close(b), IDLE_MS);
    });
  }

  _open(t) {
    const b = { url: t.u, clients: new Set(), ac: new AbortController(), carry: Buffer.alloc(0), pat: null, pmt: new Map(), pmtPids: new Set(), idle: null, bytes: 0, opened: this.now(), last: 0 };
    (async () => {
      try {
        this.upstream++;
        this.onUpstream('ts', t.u);
        const up = await this.fetch(t.u, { headers: this.headers(t), signal: b.ac.signal, redirect: 'follow' });
        if (!up.ok || !up.body) throw new Error('HTTP ' + up.status);
        const reader = up.body.getReader();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          this._data(b, Buffer.from(value.buffer, value.byteOffset, value.length));
          await this._breath(b);
        }
      } catch (e) { /* the members' players reconnect */ }
      if (!b.bytes) for (const r of b.clients) this._went(r._fanParty, false);
      this._close(b);
    })();
    return b;
  }

  /**
   * (3.4.0) A provider sends the first ten seconds of a channel — or all of it, when it's really a file — as fast as it
   * can, and whoever took it slower than that was dropped for being behind. So the next piece waits while even the quickest
   * member has half of what they may have waiting (as it would for one viewer), or while anybody has and what's been sent
   * is still seconds ahead of the clock: then the others have plenty. Who takes nothing at all for ten seconds is dropped.
   */
  async _breath(b) {
    const half = this.slowBytes / 2;
    while (!b.closed && b.clients.size) {
      let least = Infinity, most = 0;
      for (const r of b.clients) { least = Math.min(least, r.writableLength); most = Math.max(most, r.writableLength); }
      if (most <= half || (least <= half && this._lead(b) < 3)) { for (const r of b.clients) r._fanLow = undefined; return; }
      for (const r of [...b.clients]) {
        if (r.writableLength <= half) r._fanLow = undefined;
        else if (r._fanLow === undefined || r.writableLength < r._fanLow) { r._fanLow = r.writableLength; r._fanLowAt = Date.now(); }
        else if (Date.now() - r._fanLowAt > 10e3) { b.clients.delete(r); try { r.destroy(); } catch {} }
      }
      await new Promise((ok) => setTimeout(ok, 20));
    }
  }
  /** How many seconds of the channel have been sent beyond the time that has passed, by the clock in it (0: none in it). */
  _lead(b) { return b.pcr === undefined ? 0 : b.pcr - b.pcr0 - (Date.now() - b.wall0) / 1000; }
  _clock(b, p, pid) {
    if (b.pcrPid === undefined) b.pcrPid = pid;
    if (pid !== b.pcrPid) return;
    const t = (p[6] * 0x2000000 + p[7] * 0x20000 + p[8] * 0x200 + p[9] * 2 + (p[10] >> 7)) / 90000;
    // (It jumped — another programme, or round to nothing after a day — or the channel comes slower than it plays: counted from here.)
    const jumped = b.pcr === undefined || t < b.pcr || t - b.pcr > 10;
    b.pcr = t;
    if (jumped || this._lead(b) < 0) { b.pcr0 = t; b.wall0 = Date.now(); }
  }

  _close(b) {
    clearTimeout(b.idle);
    b.closed = true;
    if (this.ts.get(b.url) === b) this.ts.delete(b.url);
    try { b.ac.abort(); } catch {}
    for (const r of b.clients) { try { r.end(); } catch {} }
    b.clients.clear();
  }

  /** Passes on whole 188-byte packets only, so anyone can start at the next piece; notes the PAT and PMTs. */
  _data(b, chunk) {
    b.last = this.now();
    let buf = b.carry.length ? Buffer.concat([b.carry, chunk]) : chunk;
    // Find the packet boundary (sync byte every 188 bytes).
    let start = 0;
    while (start < buf.length && !(buf[start] === 0x47 && (start + TS >= buf.length || buf[start + TS] === 0x47))) start++;
    const n = Math.floor((buf.length - start) / TS) * TS;
    const out = buf.subarray(start, start + n);
    b.carry = Buffer.from(buf.subarray(start + n));
    if (!n) return;
    let key = -1;
    for (let i = 0; i < out.length; i += TS) {
      const pid = ((out[i + 1] & 0x1f) << 8) | out[i + 2];
      if (pid === 0 || b.pmtPids.has(pid)) this._tables(b, out.subarray(i, i + TS));
      if ((out[i + 3] & 0x20) && out[i + 4] >= 7 && (out[i + 5] & 0x10)) this._clock(b, out.subarray(i, i + TS), pid);
      // (A packet that begins a picture one can start at, by the mark for it.)
      if (pid === b.video && (out[i + 1] & 0x40) && (out[i + 3] & 0x20) && out[i + 4] && (out[i + 5] & 0x40)) key = i;
    }
    if (key >= 0) { b.key = [out.subarray(key)]; b.keyBytes = out.length - key; } else if (b.key) { b.key.push(out); b.keyBytes += out.length; }
    if (b.keyBytes > this.slowBytes / 2) { b.key = null; b.keyBytes = 0; } // (too far apart to be worth it)
    if (!b.bytes) for (const r of b.clients) this._went(r._fanParty, true);
    b.bytes += out.length;
    if (this.onBytes) this.onBytes(out.length * b.clients.size);
    // (A continuous stream is one request per member, made once: noted only then, the party stopped counting as
    // "active" 20 s in and each member counted as their own provider connection again.)
    const now = this.now();
    // (Only while the party still has its stream registered: after forget() — the party ended — a broadcast still
    // running put it back in `seen`, kept there for as long as anyone kept watching.)
    if (!b.touched || now - b.touched > 5000) { b.touched = now; for (const r of b.clients) if (this.streams.has(r._fanParty)) this._touch(r._fanParty); }
    for (const r of b.clients) {
      // Someone whose connection can't keep up: drop them rather than make everyone wait.
      if (r.writableLength > this.slowBytes) { b.clients.delete(r); try { r.destroy(); } catch {} continue; }
      r.write(out);
    }
  }

  _tables(b, p) {
    if (p[0] !== 0x47) return;
    const pid = ((p[1] & 0x1f) << 8) | p[2];
    if (pid === 0) {
      b.pat = Buffer.from(p);
      if (!(p[1] & 0x40)) return; // not the start of a table
      const afc = (p[3] >> 4) & 3;
      let off = 4 + (afc & 2 ? p[4] + 1 : 0);
      off += 1 + p[off]; // pointer field
      if (p[off] !== 0) return;
      const len = ((p[off + 1] & 0x0f) << 8) | p[off + 2];
      const end = Math.min(TS - 4, off + 3 + len - 4);
      for (let i = off + 8; i + 4 <= end; i += 4) {
        const prog = (p[i] << 8) | p[i + 1];
        if (prog) b.pmtPids.add(((p[i + 2] & 0x1f) << 8) | p[i + 3]);
      }
    } else if (b.pmtPids.has(pid)) {
      b.pmt.set(pid, Buffer.from(p));
      if (b.video !== undefined || !(p[1] & 0x40)) return;
      // Which packets are the picture's: the first video stream the table names.
      let off = 4 + ((p[3] & 0x20) ? p[4] + 1 : 0);
      off += 1 + p[off];
      if (p[off] !== 2) return;
      const end = Math.min(TS, off + 3 + (((p[off + 1] & 0x0f) << 8) | p[off + 2]) - 4);
      for (let i = off + 12 + (((p[off + 10] & 0x0f) << 8) | p[off + 11]); i + 5 <= end; i += 5 + (((p[i + 3] & 0x0f) << 8) | p[i + 4])) {
        if ([0x01, 0x02, 0x10, 0x1b, 0x24, 0x33].includes(p[i])) { b.video = ((p[i + 1] & 0x1f) << 8) | p[i + 2]; return; }
      }
    }
  }

  // ------------------------------------------------------------------ files, in shared pieces
  async _file(req, res, t) {
    const f = this.files.get(t.u) || this.files.set(t.u, { total: 0, type: '', queue: Promise.resolve(), at: 0 }).get(t.u);
    f.at = this.now();
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    let a = m && m[1] ? Number(m[1]) : 0;
    let want = m && m[2] ? Number(m[2]) : Infinity;
    if (m && !m[1] && m[2]) { a = -Number(m[2]); want = Infinity; } // suffix range (the last N bytes): resolved once the size is known
    // (An end before the start can't be satisfied: it was answered 206 with an empty body and "bytes a-(a-1)".)
    if (a >= 0 && want < a) { res.writeHead(416, f.total ? { 'Content-Range': `bytes */${f.total}` } : {}); return res.end(); }
    // Past the end (a size we already know): say so, rather than asking the provider for a piece that isn't there.
    if (f.total && a >= f.total) { res.writeHead(416, { 'Content-Range': `bytes */${f.total}` }); return res.end(); }
    if (a < 0 && f.total) a = Math.max(0, f.total + a); // (size known: no need to fetch the first piece to learn it)
    const idx = Math.floor(Math.max(0, a) / CHUNK);
    let piece = await this._piece(t, f, idx);
    if (a < 0) { a = Math.max(0, f.total + a); piece = await this._piece(t, f, Math.floor(a / CHUNK)); }
    if (!f.total) { res.writeHead(502); return res.end(); }
    if (a >= f.total) { res.writeHead(416, { 'Content-Range': `bytes */${f.total}` }); return res.end(); }
    const from = a - piece.start;
    const to = Math.min(piece.body.length, (want === Infinity ? Infinity : want - piece.start + 1));
    const part = piece.body.subarray(from, to);
    if (this.onBytes) this.onBytes(part.length);
    res.writeHead(206, { 'Content-Type': f.type || 'video/mp4', 'Content-Length': part.length, 'Content-Range': `bytes ${a}-${a + part.length - 1}/${f.total}`, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' });
    res.end(part);
    // The next piece, ready before anyone asks (still one request at a time).
    const next = piece.start + piece.body.length;
    // (The piece after the one sent: for a request for the last bytes that's not idx + 1, which was piece 1.)
    if (next < f.total) this._piece(t, f, Math.floor(next / CHUNK)).catch(() => {});
  }

  /** One piece of a file; requests to the provider go one after another (one connection). */
  _piece(t, f, idx) {
    return this._cached(`file:${t.u}:${idx}`, 10 * 60e3, () => {
      const run = f.queue.then(async () => {
        const start = idx * CHUNK;
        const up = await this._get(t, 'file', { Range: `bytes=${start}-${start + CHUNK - 1}` });
        if (!up.ok) { up.cancel(); throw new HttpError(502, `The provider answered HTTP ${up.status}`); }
        const cr = /^\s*bytes\s+(\d+)-\d*\/(\d+)\s*$/i.exec(up.headers.get('content-range') || '');
        // (3.4.0: a film from a provider that doesn't do ranges was read whole into memory, gigabytes of it, before anybody
        // got its first piece. One that fits in half the cache still is; for a bigger one everybody plays it themselves.
        // And one that starts somewhere else than asked, or sends on to the end, was handed out as if it were the piece.)
        const most = this.maxBytes / 2, off = cr ? start - Number(cr[1]) : 0;
        if (off < 0 || off > most || (up.status === 200 && Number(up.headers.get('content-length')) > most)) { up.cancel(); throw new HttpError(502, 'The provider doesn’t send parts of this film: it can’t be shared'); }
        let body = await up.read(up.status === 200 ? most : off + CHUNK, up.status === 200);
        if (off) body = Buffer.from(body.subarray(off));
        // (Less than was asked for — some send a megabyte at most — is asked on from there: what was missing of the piece
        // was answered with nothing at all, again and again.)
        for (const need = cr ? Math.min(CHUNK, Number(cr[2]) - start) : 0; body.length < need;) {
          const from = start + body.length, more = await this._get(t, 'file', { Range: `bytes=${from}-${start + CHUNK - 1}` });
          const at = /^\s*bytes\s+(\d+)-/i.exec(more.headers.get('content-range') || '');
          const next = more.status === 206 && at && Number(at[1]) === from ? await more.read(need - body.length) : Buffer.alloc(0);
          if (!next.length) { more.cancel(); throw new HttpError(502, 'The provider sent only part of it'); }
          body = Buffer.concat([body, next]);
        }
        if (cr) f.total = Number(cr[2]);
        else if (up.status === 200) f.total = body.length; // the provider ignored the range: the whole file
        f.type = up.headers.get('content-type') || f.type;
        // (The provider ignored the range and sent the whole film: keep the pieces that follow too, else each 2 MB
        // piece asked for next downloaded the whole film again. Up to half the cache, farthest first so the
        // nearest are the last to be trimmed.)
        if (up.status === 200 && !cr) {
          const now = this.now();
          for (let j = Math.min(idx + Math.floor(this.maxBytes / 2 / CHUNK), Math.ceil(body.length / CHUNK) - 1); j > idx; j--) {
            const key = `file:${t.u}:${j}`;
            if (this.cache.has(key)) continue;
            const value = { start: j * CHUNK, body: Buffer.from(body.subarray(j * CHUNK, (j + 1) * CHUNK)) };
            this.cache.set(key, { at: now, ttl: 10 * 60e3, size: value.body.length, value, pending: null });
            this.size += value.body.length;
          }
          this._trim();
        }
        return { start, body: up.status === 200 ? Buffer.from(body.subarray(start, start + CHUNK)) : body }; // (a copy: a view kept the whole film in memory for each 2 MB piece)
      });
      f.queue = run.catch(() => {});
      return run;
    });
  }
}

module.exports = { Fanout, CHUNK };
