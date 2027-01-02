#!/usr/bin/env node
// Stream relay for Superstation IPTV — run it on a small internet machine (a VPS) so viewers' devices fetch their
// streams through it instead of straight from the provider. The provider only ever sees this machine's address, and
// your home server carries none of the video. One file, Node 18+, no packages.
//
//   RELAY_SECRET=<the secret from Admin → Network & proxies> node relay.js
//
// Settings (environment variables):
//   RELAY_SECRET        required. The same secret as in Admin → Network & proxies → Stream relay.
//   PORT                where it listens (default 8090). Put https in front of it (see docs/stream-relay.md).
//   PROXY_PORT          optional: also be an HTTP proxy (with CONNECT) on this port for the server's own traffic.
//   PROXY_USER, PROXY_PASS   required with PROXY_PORT: the proxy's sign-in.
//   RELAY_ALLOW_PRIVATE=1    allow addresses on this machine's own network (off: only public internet addresses).
//   RELAY_CACHE_DIR     where whole films and episodes are kept while they're watched (default: the system's temp folder).
//   RELAY_CACHE_GB      the most they may take up (default: the free disk space minus 5 GB) — until the admin sets it in the app.
//
// How it's used: the server signs each stream address with the secret (lib/streamrelay.js). The relay checks the
// signature and the expiry, fetches the address with the headers the provider needs, and passes the answer on with
// permission for web pages to read it (CORS). HLS playlists are rewritten so their segments, keys and variants come
// through the relay too.
//
// Films and episodes (the server marks them) are fetched whole, as fast as the provider sends them, onto this
// machine's disk, and played from there: seeking is instant, and once the file is here the provider connection is
// free for someone else (the server asks /downloads which ones are finished). Seeking ahead of the download makes the
// relay jump there first. The server can also send a newer relay.js (Admin → Network & proxies → Stream relay).
//
// How films and episodes are handled is set in the app (Admin → Network & proxies → Stream relay → Films and
// episodes): the server sends those settings here (/settings, signed with the secret) and this relay keeps them in
// relay-settings.json in its cache folder, so a restart doesn't lose them. Just pass them on with nothing on disk, or
// keep them on disk — how far ahead to fetch, how much of what's been watched to keep, how long to keep a film after
// it was watched (finished ones survive a restart), when to stop downloading once nobody's watching, how much disk to
// use and leave free, and a speed limit per film. The environment variables below are only what it starts with.
'use strict';
const http = require('http');
const https = require('https');
const net = require('net');
const tls = require('tls');
const dns = require('dns');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const pathMod = require('path');
const vm = require('vm');
const zlib = require('zlib');

const VERSION = '10';
const SECRET = process.env.RELAY_SECRET || '';
const PORT = Number(process.env.PORT) || 8090;
const PROXY_PORT = Number(process.env.PROXY_PORT) || 0;
const PROXY_USER = process.env.PROXY_USER || '';
const PROXY_PASS = process.env.PROXY_PASS || '';
const ALLOW_PRIVATE = process.env.RELAY_ALLOW_PRIVATE === '1';
const MAX_PLAYLIST = 8 * 1024 * 1024;
const log = (...a) => console.log(new Date().toISOString().replace('T', ' ').slice(0, 19), ...a);

// ---------------------------------------------------------------- sealed addresses (the same rules as lib/streamrelay.js)
// An address is the provider's address, its headers and an expiry, encrypted and sealed with a key made from the
// secret (AES-256-GCM): only this relay and your server can make or read one, and devices never see the provider's
// address or login.
const KEY = crypto.createHash('sha256').update('relay-key:' + SECRET).digest();
const sigOf = (token) => crypto.createHmac('sha256', SECRET).update(token).digest('base64url').slice(0, 32);
// (The same address each time for the same thing: the number each is sealed with is made from what's in it, not at
// random. A live playlist is fetched again every few seconds, and every piece and key still in it came back under a new
// name each time — a protected channel's key was fetched again for every piece, a request to the provider each, and a
// console's or TV's own player may take a renamed piece for a new one: a playlist's lines aren't meant to change.)
function seal(o) {
  const text = JSON.stringify(o);
  const iv = crypto.createHmac('sha256', KEY).update('seal:' + text).digest().subarray(0, 12);
  const c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, body, c.getAuthTag()]).toString('base64url');
}
// (3.4.0: a channel that's still on when its address runs out goes on, for a day at most: each of its pieces is asked for
// with the same expiry as the playlist's, and one left on all day stopped after twelve hours with "the provider refused".
// Asked for within the ten minutes before, that is: anything else that has run out is refused, as ever.)
const inUse = new Map(); // an expiry → when something with it was last asked for
function stillGood(e) {
  const now = Date.now() / 1000;
  if (e <= now && !(now - (inUse.get(e) || 0) < 600 && now - e < 86400)) return false;
  if (e - now < 1200) { inUse.set(e, now); if (inUse.size > 300) for (const [x, t] of inUse) if (now - t > 600) inUse.delete(x); }
  return true;
}
function open(token) {
  try {
    const b = Buffer.from(token, 'base64url');
    if (b.length < 30) return null;
    const d = crypto.createDecipheriv('aes-256-gcm', KEY, b.subarray(0, 12));
    d.setAuthTag(b.subarray(b.length - 16));
    const o = JSON.parse(Buffer.concat([d.update(b.subarray(12, b.length - 16)), d.final()]).toString('utf8'));
    if (!o || typeof o.u !== 'string' || !/^https?:\/\//i.test(o.u) || !(o.e > 0) || !stillGood(o.e)) return null;
    return o;
  } catch { return null; }
}
/** { u, h, e, w?, i? } → "/e/<sealed>/<name>" (the name keeps the file type visible to players). */
function signPath(o) {
  let name = 'stream';
  try { name = decodeURIComponent(new URL(o.u).pathname.split('/').pop() || 'stream'); } catch {}
  name = name.replace(/[^\w.-]/g, '_').slice(-80) || 'stream';
  return `/e/${seal(o)}/${name}`;
}

// ---------------------------------------------------------------- only public internet addresses
function isPrivate(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const x = ip.toLowerCase();
  // (An IPv4 address written inside an IPv6 one — "::ffff:7f00:1" is 127.0.0.1, "64:ff9b::…" the same through NAT64 — is judged as that IPv4 address.)
  const m4 = /^(?:::ffff:|64:ff9b::)(?:(\d+\.\d+\.\d+\.\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/.exec(x);
  if (m4) return isPrivate(m4[1] || [parseInt(m4[2], 16) >> 8, parseInt(m4[2], 16) & 255, parseInt(m4[3], 16) >> 8, parseInt(m4[3], 16) & 255].join('.'));
  return x === '::1' || x === '::' || x.startsWith('fc') || x.startsWith('fd') || /^fe[89ab]/.test(x) || x.startsWith('::ffff:') || x.startsWith('64:ff9b:');
}
// (3.4.0: names are kept a minute once looked up, and for an hour when they can't be looked up again. Every piece of a
// channel had its provider's name looked up twice: a name server that didn't answer for a moment stopped the channel —
// and answered "only public internet addresses", a 403, which the player took for the provider refusing the account —
// and each lookup waiting for it held one of the four threads the films on disk are read with, so those stopped too.)
const NAME_FRESH = 60e3, NAME_KEPT = 3600e3, NAME_WAIT = 2000;
const names = new Map(); // host → { list, at, asking, good }
const bare = (host) => String(host).replace(/^\[|\]$/g, '');
const noName = (e) => Object.assign(new Error('The provider’s address couldn’t be looked up just now'), { code: (e && e.code) || 'EAI_AGAIN', status: 502 });
/** A name's addresses ([{ address, family }]); rejects (502) when it can't be looked up and isn't known from before. */
function addressesOf(host) {
  let n = names.get(host);
  if (!n) { if (names.size > 500) names.clear(); names.set(host, n = { list: null, at: 0, asking: null }); }
  const age = Date.now() - n.at;
  if (n.list && age < NAME_FRESH) return Promise.resolve(n.list);
  if (!n.asking) {
    n.asking = new Promise((ok, no) => dns.lookup(host, { all: true }, (e, all) => (!e && all && all.length ? ok(all) : no(noName(e)))))
      .then((all) => { n.list = all; n.at = Date.now(); return goodFirst(n); }).finally(() => { n.asking = null; });
  }
  if (!n.list || age > NAME_KEPT) return n.asking;
  // (Known from before: a moment's wait for the new answer, else the old one.)
  const old = n.list;
  let t;
  return Promise.race([n.asking.catch(() => old), new Promise((ok) => { t = setTimeout(ok, NAME_WAIT, old); })]).finally(() => clearTimeout(t));
}
/** The address that answered last comes first: one of several that doesn't work isn't waited for at every request. */
function goodFirst(n) { const i = n.good ? n.list.findIndex((x) => x.address === n.good) : 0; if (i > 0) n.list = [n.list[i], ...n.list.filter((x, j) => j !== i)]; return n.list; }
/** It answered from this address, or (none) its addresses didn't take a connection: looked up afresh the next time. */
function nameWorked(host, address) {
  const n = names.get(bare(host));
  if (!n || !n.list) return;
  if (address) { if (n.good !== address) { n.good = address; goodFirst(n); } } else { n.good = ''; n.at = Math.min(n.at, Date.now() - NAME_FRESH); }
}
// (An address of several gets 0.6 s to take the connection before the next one is tried, not Node's 0.25: a provider far
// away — through a VPN, say — needs longer than that, and with an IPv6 address this machine can't reach behind it, every
// connection failed.)
if (net.setDefaultAutoSelectFamilyAttemptTimeout) net.setDefaultAutoSelectFamilyAttemptTimeout(600);
/** Is this address (or every address of this name) on the public internet? Rejects when the name can't be looked up. */
async function publicHost(host) {
  if (ALLOW_PRIVATE) return true;
  host = bare(host);
  if (net.isIP(host)) return !isPrivate(host);
  if (/^localhost$|\.localhost$|\.local$|\.lan$|\.internal$/i.test(host)) return false;
  return (await addressesOf(host)).every((r) => !isPrivate(r.address));
}

/**
 * The address checked again as it is connected to (publicHost looked it up once; the request looks it up again, and a
 * name that answers a public address the first time and 127.0.0.1 the second — from a provider's playlist — reached
 * this machine's own network).
 */
function safeLookup(host, options, cb) {
  if (typeof options === 'function') { cb = options; options = {}; }
  addressesOf(host).then((all) => {
    if (!ALLOW_PRIVATE && all.some((x) => isPrivate(x.address))) return cb(Object.assign(new Error('Only public internet addresses can be relayed'), { code: 'EPRIVATE', status: 403 }));
    const fam = Number(options && options.family) || 0, list = fam ? all.filter((x) => x.family === fam) : all;
    if (!list.length) return cb(noName());
    if (options && options.all) cb(null, list); else cb(null, list[0].address, list[0].family);
  }, cb);
}

// ---------------------------------------------------------------- through a proxy (when the server asks for one)
// The server can send each address with a proxy (Admin → Network & proxies → Stream relay): the relay then connects
// to the provider through it, so the provider sees the proxy's address instead of this machine's. HTTP and HTTPS
// proxies (CONNECT, or the full address for plain http) and SOCKS5 (the proxy looks the name up), with a sign-in.
function tunnel(proxyUrl, host, port, timeout = 20000) {
  return new Promise((resolve, reject) => {
    let p;
    try { p = new URL(proxyUrl); } catch { return reject(new Error('Bad proxy address')); }
    const user = decodeURIComponent(p.username || ''), pass = decodeURIComponent(p.password || '');
    const isSocks = /^socks/i.test(p.protocol);
    const pport = Number(p.port) || (isSocks ? 1080 : p.protocol === 'https:' ? 443 : 8080);
    const sock = p.protocol === 'https:' ? tls.connect({ host: p.hostname, port: pport, servername: p.hostname }) : net.connect(pport, p.hostname);
    let done = false;
    const fail = (e) => { if (done) return; done = true; clearTimeout(timer); sock.destroy(); reject(Object.assign(e instanceof Error ? e : new Error(String(e)), { status: 502 })); };
    const timer = setTimeout(() => fail(new Error('The proxy didn’t answer')), timeout);
    sock.on('error', (e) => fail(new Error(`Proxy: ${e.message}`)));
    // (A proxy that hangs up without an error — refusing, or at its connection limit — used to wait out the 20 s timer.)
    sock.on('close', () => fail(new Error('The proxy closed the connection')));
    const ok = () => { if (done) return; done = true; clearTimeout(timer); sock.removeAllListeners('data'); resolve(sock); };
    let buf = Buffer.alloc(0);
    if (!isSocks) {
      sock.once(p.protocol === 'https:' ? 'secureConnect' : 'connect', () => {
        const auth = user ? `Proxy-Authorization: Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}\r\n` : '';
        sock.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n${auth}\r\n`);
      });
      sock.on('data', (c) => {
        buf = Buffer.concat([buf, c]);
        const end = buf.indexOf('\r\n\r\n');
        if (end < 0) { if (buf.length > 16384) fail(new Error('Proxy: bad answer')); return; }
        const code = parseInt(buf.slice(0, end).toString('latin1').split(' ')[1], 10);
        if (code !== 200) return fail(new Error(code === 407 ? 'The proxy wants a different username or password' : `The proxy refused (HTTP ${code})`));
        const rest = buf.slice(end + 4);
        ok();
        if (rest.length) sock.unshift(rest);
      });
      return;
    }
    let stage = 0;
    sock.once('connect', () => sock.write(Buffer.from(user ? [5, 2, 0, 2] : [5, 1, 0])));
    const connectReq = () => {
      const h = Buffer.from(host);
      // (The name's length is one byte: a longer one wrapped round and sent a garbled request.)
      if (h.length > 255) return fail(new Error('Address too long for a SOCKS proxy'));
      sock.write(Buffer.concat([Buffer.from([5, 1, 0, 3, h.length]), h, Buffer.from([port >> 8, port & 255])]));
      stage = 2;
    };
    sock.on('data', (c) => {
      buf = Buffer.concat([buf, c]);
      if (stage === 0) {
        if (buf.length < 2) return;
        const m = buf[1]; buf = buf.slice(2);
        if (m === 0xff) return fail(new Error('The proxy wants a username and password'));
        if (m === 2) { const u = Buffer.from(user), pw = Buffer.from(pass); sock.write(Buffer.concat([Buffer.from([1, u.length]), u, Buffer.from([pw.length]), pw])); stage = 1; return; }
        connectReq();
      } else if (stage === 1) {
        if (buf.length < 2) return;
        if (buf[1] !== 0) return fail(new Error('The proxy rejected the username or password'));
        buf = buf.slice(2);
        connectReq();
      } else if (stage === 2) {
        if (buf.length < 5) return;
        if (buf[1] !== 0) return fail(new Error(`The proxy couldn’t connect (SOCKS error ${buf[1]})`));
        const len = buf[3] === 1 ? 10 : buf[3] === 4 ? 22 : 7 + buf[4];
        if (buf.length < len) return;
        const rest = buf.slice(len);
        ok();
        if (rest.length) sock.unshift(rest);
      }
    });
  });
}
/** The proxy's own address must be on the public internet too (unless RELAY_ALLOW_PRIVATE). */
async function proxyOk(proxyUrl) {
  let p;
  try { p = new URL(proxyUrl); } catch { return false; }
  return /^(https?|socks5h?):$/i.test(p.protocol) && publicHost(p.hostname);
}

// ---------------------------------------------------------------- fetching from the provider
const SILENT = Number(process.env.RELAY_SILENT_MS) || 20000; // a provider that sends nothing for this long is given up on
// signal: the viewer has gone: the request is dropped at once, not when the provider answers (up to 20 s later) — it
// held one of the account's connections meanwhile, and the channel they had zapped to was refused.
function get(url, { method = 'GET', headers = {}, hops = 0, proxy = '', signal = null, again = false } = {}) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(new Error('The viewer left'));
    let u;
    try { u = new URL(url); } catch { return reject(new Error('bad address')); }
    // (Through a proxy the provider is looked up and reached by the proxy, so only a literal private address is refused.)
    const check = proxy ? proxyOk(proxy).then((ok) => ok && (ALLOW_PRIVATE || !net.isIP(u.hostname.replace(/^\[|\]$/g, '')) || !isPrivate(u.hostname.replace(/^\[|\]$/g, '')))) : publicHost(u.hostname);
    check.then(async (ok) => { try {
      if (!ok) return reject(Object.assign(new Error(proxy ? 'That proxy (or address) can’t be used' : 'Only public internet addresses can be relayed'), { status: 403 }));
      const mod = u.protocol === 'https:' ? https : http;
      let opts = { method, headers, timeout: SILENT, lookup: safeLookup };
      let target = u;
      if (proxy) {
        const p = new URL(proxy);
        if (u.protocol === 'http:' && /^https?:$/i.test(p.protocol)) {
          // Plain http through an HTTP proxy: ask the proxy for the full address.
          const auth = p.username ? { 'Proxy-Authorization': `Basic ${Buffer.from(`${decodeURIComponent(p.username)}:${decodeURIComponent(p.password)}`).toString('base64')}` } : {};
          const pmod = p.protocol === 'https:' ? https : http;
          target = null;
          opts = { method, host: p.hostname, port: Number(p.port) || (p.protocol === 'https:' ? 443 : 8080), path: u.href, headers: { Host: u.host, ...headers, ...auth }, timeout: SILENT, agent: false };
          return finish(pmod.request(opts, onRes));
        }
        let sock, conn;
        try {
          sock = await tunnel(proxy, u.hostname, Number(u.port) || (u.protocol === 'https:' ? 443 : 80));
          // (TLS to the provider inside the tunnel; its errors before the request starts are handled here.)
          conn = u.protocol !== 'https:' ? sock : await new Promise((ok, no) => {
            const c = tls.connect({ socket: sock, servername: net.isIP(u.hostname) ? undefined : u.hostname });
            c.once('secureConnect', () => { c.removeListener('error', no); c.setTimeout(0); ok(c); });
            c.once('error', no);
            c.setTimeout(20000, () => c.destroy(new Error('The provider didn’t answer in time')));
          });
        } catch (e) { if (sock) sock.destroy(); return reject(Object.assign(new Error((e && e.message) || 'The proxy failed'), { status: 502 })); }
        opts = { ...opts, agent: false, createConnection: () => conn };
      }
      finish(mod.request(target, opts, onRes));
      function onRes(res) { try {
        if (!proxy && res.socket) nameWorked(u.hostname, res.socket.remoteAddress);
        // (The proxy itself said no to the sign-in: a 407 would confuse players, which treat it as their own proxy's.)
        if (proxy && res.statusCode === 407) { res.resume(); return reject(Object.assign(new Error('Proxy: it wants a different username or password'), { status: 502 })); }
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 6) {
          res.resume();
          const next = new URL(res.headers.location, u).href;
          return get(next, { method, headers, hops: hops + 1, proxy, signal }).then(resolve, reject);
        }
        res.finalUrl = u.href;
        resolve(res);
      } catch (e) { res.resume(); reject(Object.assign(e instanceof Error ? e : new Error(String(e)), { status: 502 })); } } // (a bad redirect)
      function finish(req) {
        // (3.4.0: not when it's the viewer who takes nothing just now — paused, or with enough ready: every twenty seconds
        // of that cut a film that's only passed on, and a new connection was opened for the rest of it. Two minutes of it,
        // at most: a phone that's gone without a word mustn't hold the account.)
        let rests = 0, at = 0;
        const silent = () => {
          const r = req.res, s = req.socket;
          if (r && s && !s.destroyed && r.isPaused()) {
            if (s.bytesRead !== at) { at = s.bytesRead; rests = 0; }
            if (++rests < 6) { s.setTimeout(SILENT); s.once('timeout', silent); req.once('close', () => s.removeListener('timeout', silent)); return; }
          }
          req.destroy(new Error('The provider didn’t answer in time'));
        };
        req.on('timeout', silent);
        const gone = () => req.destroy(new Error('The viewer left'));
        if (signal) { if (signal.aborted) gone(); else { signal.addEventListener('abort', gone, { once: true }); req.once('close', () => signal.removeEventListener('abort', gone)); } }
        req.on('error', (e) => {
          // (A connection kept open from the last request that the provider closed just as this one was sent — between
          // two pieces of a channel: nothing is wrong, so asked once more on a new one, not answered with a failure.)
          if (req.reusedSocket && !again && !req.res && /^(ECONNRESET|EPIPE)$/.test(e.code || '') && !(signal && signal.aborted)) return get(url, { method, headers, hops, proxy, signal, again: true }).then(resolve, reject);
          if (!proxy && !req.res && !(signal && signal.aborted)) nameWorked(u.hostname, '');
          reject(proxy ? Object.assign(new Error((e && e.message) || 'The proxy failed'), { status: 502 }) : e);
        });
        req.end();
      }
      // (A header the request can't carry, and the like: an answer, not a promise that never settles.)
    } catch (e) { reject(Object.assign(e instanceof Error ? e : new Error(String(e)), { status: 502 })); } }, reject);
  });
}

// Logins whose connection was just let go of → when. (3.4.0: on an account of one, the next channel is asked for a moment
// after the last one was closed, and a provider that hasn't noticed yet refuses it: every other quick change of channel
// ended on "the provider refused this stream", or on another copy. Refused that soon after, it's asked again, for up to
// three seconds. Never beside another connection: the last one is closed.)
const letGo = new Map(), strict = new Map(); // (strict: logins that refused like that: when, so the next isn't asked too soon to begin with)
const noteLeft = (u) => { const l = loginOf(u); if (l) { if (letGo.size > 500) letGo.clear(); letGo.set(l, Date.now()); } };
async function getNext(u, opts) {
  const l = loginOf(u), since = () => Date.now() - (letGo.get(l) || 0);
  if (l && since() < 2 * SEEN && Date.now() - (strict.get(l) || 0) < 3600e3) await new Promise((ok) => setTimeout(ok, 2 * SEEN - since()));
  let up = await get(u, opts);
  for (const ms of [250, 500, 900, 1300]) {
    if (!l || ![401, 403, 429, 456, 458, 503, 509].includes(up.statusCode)) return up;
    // (Or it's still open here: whoever it was is being told to stop, for this one to take over. Three quarters of a second.)
    if ([...active].some((x) => x.login === l) ? ms > 500 : since() > 4000) return up;
    up.destroy();
    await new Promise((ok) => setTimeout(ok, ms));
    if (since() < 4000) { if (strict.size > 500) strict.clear(); strict.set(l, Date.now()); }
    up = await get(u, opts); // (the viewer gone meanwhile: that throws)
  }
  return up;
}

const isPlaylist = (res, url, head) => /mpegurl/i.test(res.headers['content-type'] || '') || /\.m3u8?(\?|$)/i.test(url) || /^\s*#EXTM3U/.test(head);

/** Every address in an HLS playlist → a signed relay address (relative ones resolved first). */
function rewrite(text, base, o) {
  const sign = (ref) => { try { return signPath({ u: new URL(ref, base).href, h: o.h, e: o.e, ...(o.p ? { p: o.p } : {}) }); } catch { return ref; } };
  return text.split(/\r?\n/).map((line) => {
    const t = line.trim();
    if (!t) return line;
    if (t.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (m, ref) => (/^(data|skd):/i.test(ref) ? m : `URI="${sign(ref)}"`));
    return sign(t);
  }).join('\n');
}

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Range');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type');
  res.setHeader('Timing-Allow-Origin', '*');
}

const active = new Set();
async function relay(req, res, o) {
  const headers = { 'User-Agent': 'VLC/3.0.21 LibVLC/3.0.21', Accept: '*/*', ...(o.h || {}) };
  if (req.headers.range) headers.Range = req.headers.range;
  let up;
  const left = new AbortController();
  const gone = () => left.abort();
  res.on('close', gone);
  if (makeWay(o.u)) await new Promise((ok) => setTimeout(ok, SEEN));
  try { up = await getNext(o.u, { method: req.method === 'HEAD' ? 'HEAD' : 'GET', headers, proxy: o.p || '', signal: left.signal }); } catch (e) {
    if (res.destroyed || res.writableEnded) return;
    res.writeHead(e.status || 502, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end(e.message || 'The provider couldn’t be reached');
  }
  finally { res.off('close', gone); } // (from here on, the answer itself is let go of)
  // The viewer left (zapped away) while the provider was answering: let go of the provider at once.
  if (res.destroyed || req.destroyed) { up.destroy(); return; }
  up.login = loginOf(o.u);
  res.on('close', () => { if (!res.writableFinished) up.destroy(); if (up.statusCode < 400) noteLeft(o.u); });
  const ct = up.headers['content-type'] || '';
  const headersOut = () => { const h = { 'Cache-Control': up.headers['cache-control'] || 'no-store' }; for (const k of ['content-type', 'content-length', 'content-range', 'content-encoding', 'accept-ranges', 'last-modified', 'etag']) if (up.headers[k]) h[k] = up.headers[k]; return h; };
  // Playlists: read (they're small), rewrite, send. Recognised by type, name, or their first bytes.
  // ("bytes=0-" is the whole thing: ffmpeg asks for playlists that way, and they went back unrewritten.)
  const maybe = up.statusCode < 400 && req.method !== 'HEAD' && (!req.headers.range || /^bytes=0-$/i.test(String(req.headers.range).trim())) && !/^(video|audio|image)\//i.test(ct);
  if (maybe) {
    const first = await new Promise((ok) => {
      const done = (c) => { up.off('data', done); up.off('end', end); up.off('close', end); up.off('error', end); up.pause(); ok(c || null); };
      const end = () => done(null);
      up.on('data', done); up.on('end', end); up.on('close', end); up.on('error', end); // (the provider hung up before the first byte)
    });
    if (res.destroyed) { up.destroy(); return; }
    if (!first && up.destroyed && !up.complete) { res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('The provider hung up'); }
    // (By its first bytes above all: an address ending .m3u8 that sends the video itself — it starts with a transport
    // stream's 0x47 — was read as a playlist until it was "too big".)
    const startsM3u = !!first && /^\s*(\ufeff)?#EXTM3U/.test(first.slice(0, 64).toString('utf8'));
    const looks = startsM3u || ((/mpegurl/i.test(ct) || /\.m3u8?(\?|$)/i.test(up.finalUrl)) && !(first && first[0] === 0x47));
    if (looks) {
      const chunks = first ? [first] : []; let size = first ? first.length : 0;
      up.resume();
      for await (const c of up) { size += c.length; if (size > MAX_PLAYLIST) { up.destroy(); res.writeHead(502); return res.end('Playlist too big'); } chunks.push(c); }
      let raw = Buffer.concat(chunks);
      // (Packed though nobody asked for that, as some send it: 3.4.0. It was read as if it weren't, and the channel never played.)
      if (raw[0] === 0x1f && raw[1] === 0x8b) { try { raw = zlib.gunzipSync(raw, { maxOutputLength: MAX_PLAYLIST }); } catch { res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('The provider’s playlist can’t be read'); } }
      const text = raw.toString('utf8');
      const out = Buffer.from(isPlaylist(up, up.finalUrl, text.slice(0, 200)) ? rewrite(text, up.finalUrl, o) : text);
      res.writeHead(up.statusCode === 206 ? 200 : up.statusCode, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Content-Length': out.length, 'Cache-Control': 'no-store' });
      return res.end(out);
    }
    res.writeHead(up.statusCode, headersOut());
    // (An empty answer — a 204, or a 200 with no body: it has already ended, so piping it would never end ours, and the
    // viewer's connection hung until it timed out.)
    if (!first) { up.destroy(); return res.end(); }
    res.write(first);
    active.add(up);
    up.resume();
    up.pipe(res);
    res.on('close', () => { active.delete(up); up.destroy(); });
    up.on('error', () => res.destroy());
    return;
  }
  if (req.method === 'HEAD') {
    const h = headersOut();
    // (A playlist is sent rewritten, and longer: its own length would cut it short for a player that asks first.)
    if (/mpegurl/i.test(ct) || (/\.m3u8?(\?|$)/i.test(up.finalUrl) && !/^(video|audio)\//i.test(ct))) { delete h['content-length']; delete h['accept-ranges']; }
    res.writeHead(up.statusCode, h);
    up.resume(); return res.end();
  }
  res.writeHead(up.statusCode, headersOut());
  active.add(up);
  up.pipe(res);
  const done = () => { active.delete(up); up.destroy(); };
  res.on('close', done);
  up.on('error', () => res.destroy());
}

// ---------------------------------------------------------------- whole films and episodes
const CACHE_DIR = process.env.RELAY_CACHE_DIR || pathMod.join(os.tmpdir(), 'relay-cache');
const CACHE_LIMIT = (Number(process.env.RELAY_CACHE_GB) || 0) * 1e9; // 0: the free space minus KEEP_FREE
const KEEP_FREE = 5e9;
const CHUNK = 1 << 20;                 // bookkeeping unit: which MBs of a film are here
const BLOCK = Number(process.env.RELAY_BLOCK_MB || 16) * CHUNK; // kept in pieces this big, so watched parts can go
const NEAR = 8 * CHUNK;                // a reader this far ahead of the download just waits for it
const IDLE_STOP = Number(process.env.RELAY_IDLE_STOP_MS) || 120000; // nobody reading for this long: stop downloading
// (sooner when the server says nobody's playing it any more: see /downloads)
const KEEP_FOR = 6 * 3600e3;           // a film nobody has used for this long is deleted (and after twice its length)
const AHEAD = Number(process.env.RELAY_AHEAD_S) || 600;  // the aim: 10 minutes ready ahead of every viewer
const BACK = Number(process.env.RELAY_BACK_S) || 600;    // what's kept behind the viewer: 10 minutes at most
const MIN_RUN = Number(process.env.RELAY_MIN_RUN_MS) || 20000; // a download keeps its connection this long before another film may take it
const SWAP = Number(process.env.RELAY_SWAP_S) || 240;    // …and gives it up early to a viewer this much further behind
const SEEN = 150;                       // ms before an account's last free connection is used again (the provider must see the old one go)
const GUESS_LEN = 6600;                // a film's length when the server doesn't know it (1 h 50)
const STUCK = Number(process.env.RELAY_STUCK_MS) || 8000; // a film's download that sends nothing for this long, with a viewer waiting: asked for again
const SETTLED = Number(process.env.RELAY_STRAIN_AFTER_MS) || 20000; // (waiting just after starting or seeking isn't struggling)
// ---- what the admin chose (Admin → Network & proxies → Films and episodes on the relay): sent by the server, kept on this disk
const SETTINGS_FILE = pathMod.join(CACHE_DIR, 'relay-settings.json');
const DEFAULTS = {
  mode: 'disk',                                   // 'disk': fetched onto this disk and played from it; 'pass': just passed on
  ahead: 0,                                       // fetch at most this many seconds ahead of the viewer (0: all of it)
  back: BACK,                                     // keep this much of what's been watched, in seconds (-1: all of it)
  keep: KEEP_FOR,                                 // keep a film this long (ms) after it was last watched
  idle: IDLE_STOP,                                // stop downloading this long (ms) after nobody's watching (-1: finish it)
  cacheGB: CACHE_LIMIT / 1e9,                     // the most the films may take up (0: the free space)
  freeGB: KEEP_FREE / 1e9,                        // always leave this much of the disk free
  speed: 0,                                       // at most this many Mbit/s per film (0: as fast as the provider sends)
};
let CFG = { ...DEFAULTS }, cfgTag = '';
/** The admin's settings, made safe (anything missing or odd: what it starts with). */
function cleanSettings(o) {
  const n = (v, lo, hi, d) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
  o = o && typeof o === 'object' ? o : {};
  return {
    mode: o.mode === 'pass' ? 'pass' : 'disk',
    ahead: n(o.ahead, 0, 86400, DEFAULTS.ahead),
    back: Number(o.back) < 0 ? -1 : n(o.back, 0, 86400, DEFAULTS.back),
    keep: n(o.keep, 0, 90 * 86400e3, DEFAULTS.keep),
    idle: Number(o.idle) < 0 ? -1 : n(o.idle, 10e3, 86400e3, DEFAULTS.idle),
    cacheGB: n(o.cacheGB, 0, 1e6, DEFAULTS.cacheGB),
    freeGB: n(o.freeGB, 0, 1e6, DEFAULTS.freeGB),
    speed: n(o.speed, 0, 100000, DEFAULTS.speed),
  };
}
function loadSettings() {
  try { const j = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); CFG = cleanSettings(j.cfg); cfgTag = String(j.tag || ''); } catch {}
}
function saveSettings() {
  try { fs.mkdirSync(CACHE_DIR, { recursive: true }); fs.writeFileSync(SETTINGS_FILE + '.tmp', JSON.stringify({ cfg: CFG, tag: cfgTag }), { mode: 0o600 }); fs.renameSync(SETTINGS_FILE + '.tmp', SETTINGS_FILE); } catch (e) { log('couldn’t save the settings: ' + e.message); }
}
/** New settings from the server: used at once (a film on disk that just passing on no longer wants goes when nobody's on it). */
function applySettings(o, tag) {
  const before = CFG;
  CFG = cleanSettings(o);
  cfgTag = String(tag || '').slice(0, 64);
  saveSettings();
  if (CFG.mode === 'pass' && before.mode !== 'pass') for (const w of [...wholes.values()]) if (!w.readers.size) w.remove();
  if (JSON.stringify(before) !== JSON.stringify(CFG)) log(`settings: ${CFG.mode === 'pass' ? 'just passing films on' : `films on disk, ${CFG.ahead ? Math.round(CFG.ahead / 60) + ' min ahead' : 'all of it ahead'}, ${CFG.back < 0 ? 'all' : Math.round(CFG.back / 60) + ' min'} of what’s watched kept, kept ${Math.round(CFG.keep / 3600e3 * 10) / 10} h after, ${CFG.idle < 0 ? 'finished even when nobody’s watching' : 'stopped ' + Math.round(CFG.idle / 1000) + ' s after nobody’s watching'}${CFG.cacheGB ? `, at most ${CFG.cacheGB} GB` : ''}, ${CFG.freeGB} GB left free${CFG.speed ? `, at most ${CFG.speed} Mbit/s a film` : ''}`}`);
  kick();
}
/** How much ready ahead counts as "enough" when films share connections: 10 minutes, or less when fetching less ahead. */
const aim = () => (CFG.ahead > 0 ? Math.min(CFG.ahead, AHEAD) : AHEAD);
/** How long a film nobody's watching stays (never less than the time a viewer's player takes to come back). */
const keepFor = () => Math.max(CFG.keep, (CFG.idle > 0 ? CFG.idle : IDLE_STOP) + 60e3);
const wholes = new Map();              // key → Whole
const budgets = new Map();             // provider account → { n, at }: provider connections the relay may use for its films
const strain = [];                     // times it couldn't keep up (for the server: Admin → Statistics)
let strainSeq = 0;

/**
 * One film being fetched whole. `have` marks the MBs that are on disk, in BLOCK-sized files (so the part already
 * watched can be deleted). One provider connection at a time ("a run") fills it from some point onwards; a reader that
 * needs a part that isn't here, and isn't coming soon, moves the run there. When a run reaches a part that's already
 * here, the next run starts at the next gap — first after the furthest-behind reader, then from the part still kept —
 * until everything is in.
 *
 * Films of one provider account share its connections (the server says how many: see budgets): the scheduler below
 * decides which films get one, so that every viewer has at least AHEAD seconds ready.
 */
class Whole {
  constructor(key, o) {
    this.key = key; this.o = o; this.ids = new Set(o.i ? [String(o.i)] : []);
    this.acct = typeof o.a === 'string' ? o.a.slice(0, 40) : '';
    this.len = Number(o.d) > 0 ? Number(o.d) : 0;
    this.size = 0; this.type = 'application/octet-stream'; this.ranges = true;
    this.have = null; this.haveCount = 0; this.chunks = 0;
    this.fds = new Map(); this.floor = 0; this.trimmed = 0;
    this.readers = new Set(); this.waiters = new Set();
    this.run = null; this.failed = null; this.done = false; this.bypass = false; this.errors = 0;
    this.parked = false; this.starting = false; this.grantWait = null; this.asking = 0; this.wantAt = -1;
    this.lastUse = Date.now(); this.idleTimer = null; this.started = Date.now();
  }
  headers() { return { 'User-Agent': 'VLC/3.0.21 LibVLC/3.0.21', Accept: '*/*', ...(this.o.h || {}) }; }
  chunkHave(i) { return !!(this.have && this.have[i]); }
  /**
   * Far too little for what it should be: two hours in a few megabytes. What many providers send in place of any film when
   * the account has run out, or is in use elsewhere, is a minute of video saying so, and nothing else tells it apart.
   * (3.4.0: that was kept as the film, for six hours or for days: with the account renewed, the film still was that notice.)
   */
  notice() { return this.size > 0 && (this.len >= 300 ? this.size / this.len < 16e3 : !this.len && this.size < 10e6); }
  /** Bytes a second of the film (its size over its length). */
  bps() { return this.size / (this.len || GUESS_LEN) || 1; }
  // ---- the pieces on disk
  blockFile(b) { return pathMod.join(CACHE_DIR, `${this.key}.${b}.bin`); }
  fdOf(b) {
    let fd = this.fds.get(b);
    if (fd != null) { this.fds.delete(b); this.fds.set(b, fd); return fd; }
    fd = fs.openSync(this.blockFile(b), fs.constants.O_RDWR | fs.constants.O_CREAT, 0o600);
    this.fds.set(b, fd);
    if (this.fds.size > 12) { const [ob, ofd] = this.fds.entries().next().value; this.fds.delete(ob); this.shut(ofd); }
    return fd;
  }
  /** Writes buf at byte pos of the film (across pieces as needed). */
  writeAt(buf, pos) {
    return new Promise((ok, no) => {
      const step = (off) => {
        if (off >= buf.length) return ok();
        const p = pos + off, b = Math.floor(p / BLOCK), n = Math.min(buf.length - off, (b + 1) * BLOCK - p);
        let fd;
        try { fd = this.fdOf(b); } catch (e) { return no(e); }
        this.using = (this.using || 0) + 1;
        fs.write(fd, buf, off, n, p - b * BLOCK, (err) => { this.used(); if (err) no(err); else step(off + n); });
      };
      step(0);
    });
  }
  /** Reads up to n bytes at pos (never past the end of a piece). */
  readAt(buf, n, pos) {
    const b = Math.floor(pos / BLOCK);
    n = Math.min(n, (b + 1) * BLOCK - pos);
    return new Promise((ok, no) => { let fd; try { fd = this.fdOf(b); } catch (e) { return no(e); } this.using = (this.using || 0) + 1; fs.read(fd, buf, 0, n, pos - b * BLOCK, (err, k) => { this.used(); if (err) no(err); else ok(k); }); });
  }
  /**
   * Closes one of its files: once nothing is being read or written in any of them. (3.4.0: closed while another was still
   * reading — two pictures of the seek bar side by side —, its number was the next file's, and that read came from there.)
   */
  shut(fd) { if (this.using) (this.late || (this.late = [])).push(fd); else { try { fs.closeSync(fd); } catch {} } }
  used() { if (!--this.using && this.late) { const l = this.late; this.late = null; for (const fd of l) this.shut(fd); } }
  /** Deletes one piece: its MBs are no longer here. */
  dropBlock(b) {
    const fd = this.fds.get(b);
    if (fd != null) { this.shut(fd); this.fds.delete(b); }
    try { fs.unlinkSync(this.blockFile(b)); } catch {}
    let n = 0;
    for (let i = (b * BLOCK) / CHUNK; i < Math.min(this.chunks, ((b + 1) * BLOCK) / CHUNK); i++) if (this.have[i]) { this.have[i] = 0; this.haveCount--; n++; }
    this.trimmed += Math.min(n * CHUNK, this.size);
  }
  /**
   * The part already watched goes: everything more than BACK seconds behind the furthest-behind viewer (the first and
   * the last piece stay — players read the film's index there). Nothing goes while nobody is reading.
   */
  trim() {
    if (!this.have || !this.readers.size || this.size <= 3 * BLOCK || CFG.back < 0) return;
    const behind = Math.min(...[...this.readers].map((x) => x.pos));
    const cut = behind - CFG.back * this.bps();
    if (cut <= BLOCK) return;
    this.floor = Math.max(this.floor, Math.floor(cut / CHUNK) * CHUNK);
    const last = Math.floor((this.size - 1) / BLOCK);
    const r = this.run;
    for (let b = 1; b < last && (b + 1) * BLOCK <= cut; b++) {
      if (r && r.from < (b + 1) * BLOCK && r.at >= b * BLOCK) continue; // (being written)
      let any = false;
      for (let i = (b * BLOCK) / CHUNK; i < ((b + 1) * BLOCK) / CHUNK; i++) if (this.have[i]) { any = true; break; }
      if (any) this.dropBlock(b);
    }
  }
  /** The end (exclusive) of the bytes readable from p onwards: whole MBs that are in, then the running download. */
  availEnd(p, limit) {
    if (!this.have || p >= this.size) return p;
    let i = Math.floor(p / CHUNK);
    const stop = limit ? Math.min(this.chunks, Math.ceil(limit / CHUNK)) : this.chunks;
    while (i < stop && this.have[i]) i++;
    let end = Math.min(i * CHUNK, this.size);
    const r = this.run;
    if (r && r.from <= end && r.written > end) end = r.written;
    return Math.max(end, p);
  }
  /** Seconds of film ready for a reader (Infinity once it's all there to the end). */
  aheadOf(x) { const e = this.availEnd(x.pos); return e >= this.size ? Infinity : (e - x.pos) / this.bps(); }
  /** The least any of its viewers has ready (0 for a film still starting). */
  ahead() {
    if (!this.size) return 0;
    if (!this.readers.size) return Infinity;
    let a = Infinity;
    for (const x of this.readers) a = Math.min(a, this.aheadOf(x));
    return a;
  }
  /** Wants a provider connection: starting, or a viewer has something still to come. */
  wants() {
    if (this.failed || this.bypass) return false;
    if (this.grantWait) return this.asking > 0;
    if (!this.size) return false;
    // (Nobody watching: only to finish it, when the admin chose that.)
    if (!this.readers.size) return CFG.idle < 0 && !this.done && CFG.mode !== 'pass';
    // (Fetching only so far ahead: again once a quarter of that has been watched.)
    if (this.capped(0.75)) return false;
    return !this.done || this.ahead() !== Infinity;
  }
  /** Has as much ready as the admin wants fetched ahead (times `part` of it)? */
  capped(part) { return CFG.ahead > 0 && this.readers.size > 0 && this.ahead() >= CFG.ahead * part; }
  wake() { for (const w of this.waiters) w(); this.waiters.clear(); }
  wait(ms) { return new Promise((ok) => { const t = setTimeout(done, ms); const ws = this.waiters; function done() { clearTimeout(t); ws.delete(done); ok(); } ws.add(done); }); }
  bytesHere() { return Math.min(this.haveCount * CHUNK, this.size); }
  /** What's still to download (from the part still kept to the end). */
  toFetch() {
    if (!this.have) return 0;
    let n = 0;
    for (let i = Math.floor(this.floor / CHUNK); i < this.chunks; i++) if (!this.have[i]) n++;
    return Math.min(n * CHUNK, this.size);
  }
  /** Waits for the scheduler to give this film a provider connection (false: nobody wants it any more). */
  grant() {
    if (mayStart(this)) { this.starting = true; return Promise.resolve(true); } // (taken at once, so two films can't both take the last one)
    this.askedAt = Date.now();
    return new Promise((ok) => { this.grantWait = ok; kick(); });
  }
  /** Starts the first run at `from`; resolves once the size and type are known (or this film can't be done whole). */
  async begin(from) {
    if (!(await this.grant())) return false;
    this.starting = true;
    try {
      from = Math.floor(from / CHUNK) * CHUNK;
      // (After another film on the same login: its download, unread now, stops first, and the provider gets a moment to
      // see it go. Refused, this film was only passed on — not kept here, so each jump in it went to the provider.)
      if (makeWay(this.o.u) || Date.now() - (freedAt.get(this.acct) || 0) < SEEN) await new Promise((ok) => setTimeout(ok, SEEN));
      this.first = new AbortController();
      const up = await getNext(this.o.u, { headers: { ...this.headers(), Range: `bytes=${from}-` }, proxy: this.o.p || '', signal: this.first.signal });
      const ct = up.headers['content-type'] || '';
      let total = 0;
      if (up.statusCode === 206) { const m = /\/(\d+)\s*$/.exec(up.headers['content-range'] || ''), st = /^\s*bytes\s+(\d+)-/i.exec(up.headers['content-range'] || ''); total = m && st && Number(st[1]) === from ? Number(m[1]) : 0; } // (not where it was asked: not kept whole)
      else if (up.statusCode === 200) { total = Number(up.headers['content-length']) || 0; this.ranges = false; if (from) from = 0; }
      // (Refused — "too many connections", say: no film this time, but try again next time. A playlist, a page or
      // no size: not something to keep whole.)
      if (up.statusCode >= 400) { up.destroy(); this.retryLater = true; return false; }
      if (!total || /mpegurl|text\/|json|html/i.test(ct) || /\.m3u8?(\?|$)/i.test(up.finalUrl || '')) { up.destroy(); return false; }
      if (!makeRoom(total, this)) { up.destroy(); return false; }
      this.size = total; this.type = ct || 'application/octet-stream';
      this.chunks = Math.ceil(total / CHUNK); this.have = new Uint8Array(this.chunks);
      try { fs.mkdirSync(CACHE_DIR, { recursive: true }); } catch (e) { up.destroy(); return false; }
      this.attach(up, from);
      this.holdSince = Date.now();
      this.armIdle(); // (cleared as soon as someone reads)
      return true;
    } finally { this.starting = false; kick(); }
  }
  /** Writes one provider answer into the film from `from` onwards. */
  attach(up, from) {
    const r = { up, from, at: from, written: from, stop: false, t0: Date.now() };
    this.run = r;
    let writing = Promise.resolve();
    up.on('data', (buf) => {
      if (r.stop) return;
      // Reaching an MB that's already here (another run filled it): write up to it and end this run there.
      if (this.ranges) {
        const nb = (Math.floor(r.at / CHUNK) + 1) * CHUNK;
        if (r.at + buf.length > nb && nb < this.size && this.have[nb / CHUNK]) { buf = buf.subarray(0, nb - r.at); r.last = true; }
      }
      const pos = r.at;
      r.at += buf.length; r.cameAt = Date.now();
      up.pause();
      // (Writes still queued when the run was stopped are dropped: the part may already be deleted as watched,
      // or being fetched by another run.)
      writing = writing.then(() => (r.stop && this.run !== r ? Promise.resolve(false) : this.writeAt(buf, pos).then(() => true)).then((wrote) => {
        if (!this.have || !wrote) return;
        r.written = pos + buf.length;
        gotBy.set(this.acct, (gotBy.get(this.acct) || 0) + buf.length);
        // The MBs this write finished (runs start on an MB boundary, so every MB from `pos` on is this run's).
        for (let i = Math.floor(pos / CHUNK); i < this.chunks; i++) {
          if (Math.min((i + 1) * CHUNK, this.size) > r.written) break;
          if (!this.have[i]) { this.have[i] = 1; this.haveCount++; }
        }
        this.errors = 0;
        this.wake();
        // Ran into a part that's already here (or the end): this run is done.
        const next = r.written / CHUNK;
        if (r.last || r.written >= this.size || (this.ranges && r.written % CHUNK === 0 && this.have[next])) { this.endRun(r); return; }
        // (Fetching only so far ahead, when the admin chose that: the download stops as soon as it's that far — again
        // once a quarter of it has been watched. Looked at once an MB.)
        if (CFG.ahead > 0 && this.readers.size && r.written - r.from >= 2 * CHUNK && Math.floor(r.written / CHUNK) !== Math.floor(pos / CHUNK) && this.capped(1)) { this.stopRun(); return; }
        // (A speed limit per film, when the admin set one: some providers shut accounts that download too fast.)
        if (CFG.speed > 0) {
          r.got = (r.got || 0) + buf.length;
          const wait = r.t0 + (r.got * 8) / (CFG.speed * 1e6) * 1000 - Date.now();
          if (wait > 5) { setTimeout(() => { if (!r.stop) up.resume(); }, Math.min(wait, 3000)); return; }
        }
        if (!r.stop) up.resume();
      }, () => { this.fail(new Error('The relay’s disk is full or failing')); }));
    });
    up.on('end', () => writing.then(() => { if (this.run === r && !r.stop) this.endRun(r); }));
    up.on('error', () => writing.then(() => { if (this.run === r && !r.stop) { this.errors++; this.endRun(r, true); } }));
    up.on('close', () => writing.then(() => { if (this.run === r && !r.stop) { this.errors++; this.endRun(r, true); } }));
  }
  /** Lets go of the open pieces (they're opened again when needed): a finished film, or nobody watching. */
  closeFds() { for (const fd of this.fds.values()) this.shut(fd); this.fds.clear(); }
  /**
   * Nobody reading: after a while (the admin's choice, 2 minutes to start with) the download stops, so the provider
   * connection is free again — or, when the admin chose so, it carries on to the end.
   */
  armIdle() {
    if (this.readers.size) return;
    clearTimeout(this.idleTimer);
    if (CFG.idle < 0) { if (this.done) this.closeFds(); else if (!this.run) this.next(); return; }
    this.idleTimer = setTimeout(() => { if (!this.readers.size) { if (this.run) this.stopRun(); this.closeFds(); } }, CFG.idle);
  }
  stopRun() { if (this.run) { freedAt.set(this.acct, Date.now()); noteLeft(this.o.u); this.run.stop = true; try { this.run.up.destroy(); } catch {} this.run = null; } this.holdSince = 0; kick(); }
  endRun(r, broken) {
    r.stop = true; try { r.up.destroy(); } catch {}
    if (this.run === r) this.run = null;
    if (this.missingFrom(this.floor) < 0) return this.complete();
    // (3.4.0: not while everybody watching still has some of it ready: asked again, less and less often, until somebody
    // has to wait. A provider away for ten seconds ended the film where it had got to, ten minutes later.)
    // (Ready in their players, that is, when they've read it all up to here: those have ten seconds of it or more.)
    const ready = this.readers.size > 0 && [...this.readers].every((x) => (x.pos - x.from > 2 * CHUNK ? !x.waitSince || Date.now() - x.waitSince < 10e3 : !x.waitSince && this.aheadOf(x) > 20));
    if (broken && this.errors > 4 && !ready) return this.fail(new Error('The provider keeps dropping the connection'));
    const later = broken ? Math.min(ready ? 10000 : 5000, 500 * this.errors) : lastOne(this.acct, 1) ? SEEN : 0;
    this.retryAt = Date.now() + later;
    // (Another film of this account is waiting for a connection: the scheduler decides who has it next.)
    if (!broken && budgetOf(this.acct) && othersWaiting(this)) { this.holdSince = 0; return kick(); }
    setTimeout(() => this.next(), later);
  }
  /** The first MB not here at or after byte p (-1: none). */
  missingFrom(p) {
    if (!this.have) return -1;
    for (let i = Math.floor(p / CHUNK); i < this.chunks; i++) if (!this.have[i]) return i;
    return -1;
  }
  complete() {
    if (!this.done) log(`whole ${this.key.slice(0, 8)}: all ${(this.size / 1e9).toFixed(2)} GB here in ${Math.round((Date.now() - this.started) / 1000)} s`);
    const was = this.done;
    this.done = true;
    if (!was && this.trimmed === 0 && this.missingFrom(0) < 0) this.remember();
    if (this.run) { this.run.stop = true; try { this.run.up.destroy(); } catch {} this.run = null; }
    this.holdSince = 0;
    if (!this.readers.size) this.closeFds();
    this.wake(); kick();
  }
  /** All of it is here: noted beside its pieces, so it's still here after a restart (for as long as it's kept). */
  remember() {
    if (this.notice()) return;
    try { fs.writeFileSync(this.indexFile(), JSON.stringify({ size: this.size, type: this.type, len: this.len, ids: [...this.ids], acct: this.acct, lastUse: this.lastUse, ranges: this.ranges }), { mode: 0o600 }); this.remembered = true; } catch {}
  }
  indexFile() { return pathMod.join(CACHE_DIR, `${this.key}.json`); }
  fail(e) { this.failed = e; if (this.run) { this.run.stop = true; try { this.run.up.destroy(); } catch {} this.run = null; } this.wake(); kick(); }
  /** The next gap to fill: where a viewer is waiting, after the furthest-behind reader, then from the part still kept. */
  next() {
    if (this.failed || this.run || !this.have) return;
    if (!this.readers.size && !(CFG.idle < 0)) return;
    if (this.capped(0.75)) return;
    if (!mayStart(this)) return kick();
    if (this.wantAt >= 0 && !this.chunkHave(Math.floor(this.wantAt / CHUNK))) { const at = this.wantAt; this.wantAt = -1; return this.startAt(at); }
    this.wantAt = -1;
    const behind = this.readers.size ? Math.min(...[...this.readers].map((x) => x.pos)) : this.floor;
    let i = this.missingFrom(behind);
    if (i < 0) {
      // (Nobody needs what's still missing yet. A player that has just begun — it reads the film's index at the end, then
      // goes to where it's to start — is about to say where it wants to be: going back to the beginning in between was a
      // connection opened for nothing, and on an account of one the provider refused the one that mattered. The
      // scheduler asks again every second.)
      if ([...this.readers].some((x) => Date.now() - x.t0 < 1500)) return;
      i = this.missingFrom(Math.min(this.floor, behind));
    }
    if (i < 0) return this.complete();
    this.done = false;
    this.startAt(i * CHUNK);
  }
  startAt(from) {
    if (!this.ranges) from = 0;
    if (!this.holdSince) this.holdSince = Date.now();
    // (Moving the account's only connection: the provider needs a moment to see the old one go, or it refuses the new.)
    // (And after another film on the same login, whose download nobody reads any more: that one stops first — it went on,
    // and the provider refused this one until the server's word came, half a minute later.)
    const moved = !!this.run, pause = makeWay(this.o.u, this) || (moved && lastOne(this.acct, 0)) || Date.now() - (freedAt.get(this.acct) || 0) < SEEN ? SEEN : 0;
    if (this.run) { this.run.stop = true; try { this.run.up.destroy(); } catch {} this.run = null; }
    this.done = false;
    const left = new AbortController(); // (moved again, or stopped, while the provider is still silent: let go of at once)
    this.run = { from, at: from, written: from, t0: Date.now(), up: { destroy() { left.abort(); } } }; // a placeholder while connecting
    const ph = this.run;
    // (Refused or failed: the next try is for the same place when someone is waiting there — it went back to filling the
    // film from the start instead, and the viewer's place had to be asked for all over again.)
    const missed = () => { this.run = null; this.errors++; if ([...this.readers].some((x) => Math.floor(x.pos / CHUNK) * CHUNK === from)) this.wantAt = from; this.endRun({ up: { destroy() {} }, stop: false }, true); };
    (pause ? new Promise((ok) => setTimeout(ok, pause)) : Promise.resolve()).then(() => get(this.o.u, { headers: { ...this.headers(), Range: `bytes=${from}-` }, proxy: this.o.p || '', signal: left.signal })).then((up) => {
      if (this.run !== ph) return up.destroy();
      // The same film, or nothing: a "too many connections" page or a placeholder video must not land in the file.
      const ct = up.headers['content-type'] || '';
      const m = /\/(\d+)\s*$/.exec(up.headers['content-range'] || '');
      // (A 206 starting somewhere else than asked — a provider rounding the range down — would be written at the wrong
      // place in the film: refused like any other wrong answer.)
      const st = /^\s*bytes\s+(\d+)-/i.exec(up.headers['content-range'] || '');
      const same = !/mpegurl|text\/|json|html/i.test(ct) && (up.statusCode === 206 ? m && Number(m[1]) === this.size && st && Number(st[1]) === from : up.statusCode === 200 && Number(up.headers['content-length']) === this.size);
      if (!same) { if (moved && up.statusCode >= 400) tight.set(this.acct, Date.now()); up.destroy(); return missed(); }
      // The provider ignored the range (it sends the whole film from the start): carry on that way.
      if (from && up.statusCode !== 206) { this.ranges = false; from = 0; }
      this.attach(up, from);
      this.run.t0 = ph.t0;
    }, () => { if (this.run === ph) missed(); });
  }
  /** A reader needs byte p: if it isn't here and the download won't reach it soon, move the download there. */
  need(p) {
    if (this.failed) return;
    const r = this.run;
    if (r && r.from <= p && p <= r.at + NEAR) return;
    if (!r && !this.readers.size) return;
    if (!this.ranges && r) return; // can't jump: wait
    // Another reader is being served by the current run (two TVs on one film, or a player reading the start and the
    // end of an MP4): let it get going (a few MB or seconds) before moving it, so they don't keep cancelling each
    // other's download — each move is a new connection to the provider.
    if (r && (r.written - r.from < NEAR && Date.now() - (r.t0 || 0) < 4000) && [...this.readers].some((x) => x.pos >= r.from && x.pos <= r.at + NEAR)) return;
    this.done = false;
    // (The last connection has only just ended: the next goes here, in a moment.)
    if (!r && this.settling()) { this.wantAt = Math.floor(p / CHUNK) * CHUNK; return; }
    // No connection of its own right now (another film of this account has it): the scheduler decides.
    if (!r && !mayStart(this)) { this.wantAt = Math.floor(p / CHUNK) * CHUNK; return kick(); }
    this.startAt(Math.floor(p / CHUNK) * CHUNK);
  }
  /** Between one connection and the next, when the provider allows no more than one at a time (see endRun). */
  settling() { const t = this.retryAt - Date.now(); return t > 0 && t <= SEEN; }
  addReader(x) { this.readers.add(x); this.lastUse = Date.now(); clearTimeout(this.idleTimer); if (!this.run && !this.settling()) this.next(); kick(); }
  dropReader(x) {
    if (!this.readers.delete(x)) return;
    this.lastUse = Date.now();
    if (this.remembered && !this.readers.size) this.remember(); // (watched again: kept from now)
    kick();
    if (this.readers.size) return;
    this.armIdle();
  }
  remove() {
    clearTimeout(this.idleTimer);
    if (this.run) { noteLeft(this.o.u); this.run.stop = true; try { this.run.up.destroy(); } catch {} this.run = null; }
    if (this.grantWait) { const g = this.grantWait; this.grantWait = null; g(false); }
    this.closeFds();
    const blocks = this.size ? Math.ceil(this.size / BLOCK) : 0;
    for (let b = 0; b < blocks; b++) { try { fs.unlinkSync(this.blockFile(b)); } catch {} }
    try { fs.unlinkSync(this.indexFile()); } catch {}
    this.have = null;
    if (wholes.get(this.key) === this) wholes.delete(this.key);
    kick();
  }
  status() {
    const a = this.ahead();
    return { ids: [...this.ids], size: this.size, here: this.bytesHere(), done: this.done, downloading: !!this.run, readers: this.readers.size, ahead: a === Infinity ? -1 : Math.round(a), waiting: !this.run && this.wants() };
  }
}

// ---------------------------------------------------------------- sharing an account's connections between films
/** How many provider connections films of this account may use at once (0: as many as they need). */
function budgetOf(a) { const b = a && budgets.get(a); return b ? b.n : 0; }
/** Another film of this account wants a connection and has none. */
const othersWaiting = (w) => { for (const x of wholes.values()) if (x !== w && x.acct === w.acct && !x.run && !x.starting && !x.failed && !x.bypass && x.wants()) return true; return false; };
const runningIn = (a, except) => { let n = 0; for (const w of wholes.values()) if (w !== except && w.acct === a && (w.run || w.starting)) n++; return n; };
/** May this film open a provider connection now (it has none, and its account has one free)? */
function mayStart(w) {
  if (w.run || w.starting) return true;
  const n = budgetOf(w.acct);
  if (!n) return true;
  if (w.parked) return false;
  return runningIn(w.acct, w) < n;
}
// Accounts that refused a connection opened as another was let go of: when (the server hasn't said how many they allow).
const tight = new Map();
const freedAt = new Map(); // account → when a film's download on it was last stopped to make way
/** Does this account have no connection to spare, `more` counted beside those running? */
const lastOne = (a, more) => { const n = budgetOf(a); return n ? runningIn(a) + more >= n : Date.now() - (tight.get(a) || 0) < 3600e3; };
let kicked = false;
function kick() { if (kicked) return; kicked = true; setImmediate(() => { kicked = false; schedule(); }); }
/** Whose login an Xtream address is: the provider and the username and password in it ('' = not one). */
const loginOf = (u) => { const m = /^(https?:\/\/[^/]+\/)(?:(?:live|movie|series|timeshift)\/)?([^/?]+\/[^/?]+)\/(?:[^/?]+\/)*[^/?]+$/i.exec(String(u).split('?')[0]); return m ? m[1].toLowerCase() + m[2] : ''; };
/**
 * Something else is wanted with this login — a channel, after a film: a film's download nobody is reading any more
 * stops now (true: one did). It went on until the server said so, seconds later, and an account that allows one
 * connection refused the channel meanwhile. (The film carries on where it was when someone reads it again.)
 */
function makeWay(u, self) {
  if (CFG.idle < 0) return false; // (the admin chose to finish them)
  const me = loginOf(u);
  let any = false;
  if (me) for (const w of wholes.values()) {
    if (w === self || !w.run || w.readers.size || w.asking > 0 || loginOf(w.o.u) !== me) continue;
    const n = budgetOf(w.acct);
    if (n && runningIn(w.acct) < n) continue; // (room for both)
    w.stopRun(); any = true;
  }
  return any;
}
/** Hands this film the connection (its first, or another film's). */
function resume(w) {
  w.parked = false;
  if (!w.grantWait && w.retryAt > Date.now()) return; // (the provider just dropped it: after a pause)
  if (w.grantWait) { const g = w.grantWait; w.grantWait = null; w.starting = true; g(true); return; }
  if (!w.run) w.next();
}
/**
 * For every provider account with a limit: the films whose viewers have the least ready get the connections. A film
 * that's running gives its connection up when another viewer is short of AHEAD seconds and it has more than that
 * itself (or SWAP seconds more than them) — once it has had it for MIN_RUN, so connections don't flap. Films nobody is
 * watching give theirs up first. Spare connections keep fetching ahead (all of a film, if there's time).
 */
function schedule() {
  const now = Date.now();
  const byAcct = new Map();
  for (const w of wholes.values()) {
    if (w.failed || w.bypass) continue;
    // The "starting" film whose request is gone: nobody wants it any more.
    if (w.grantWait && w.asking <= 0) { w.remove(); continue; }
    (byAcct.get(w.acct) || byAcct.set(w.acct, []).get(w.acct)).push(w);
  }
  for (const [a, list] of byAcct) {
    const n = budgetOf(a);
    const st = list.map((w) => ({ w, ahead: w.ahead(), wants: w.wants() }));
    if (!n) { for (const s of st) if (s.wants && !s.w.run && !s.w.starting) resume(s.w); noteStrain(a, st, 0, now); continue; }
    let running = st.filter((s) => s.w.run || s.w.starting);
    // Fewer connections than before (someone started watching live TV on this account): the ones with the most ready stop.
    while (running.length > n) {
      const v = running.filter((s) => !s.w.starting).sort((x, y) => y.ahead - x.ahead)[0];
      if (!v) break;
      v.w.parked = true; v.w.stopRun(); running = running.filter((s) => s !== v);
    }
    const waiting = st.filter((s) => s.wants && !s.w.run && !s.w.starting && (s.w.grantWait || !(s.w.retryAt > now))).sort((x, y) => x.ahead - y.ahead);
    for (const c of waiting) {
      if (running.length < n) { resume(c.w); running.push(c); continue; }
      if (c.ahead >= aim()) break;
      const v = running.filter((s) => s.w.run && !s.w.starting && (!s.w.readers.size || now - (s.w.holdSince || s.w.run.t0 || 0) >= MIN_RUN)).sort((x, y) => y.ahead - x.ahead)[0];
      if (!v || !(!v.w.readers.size || v.ahead >= aim() + 60 || v.ahead - c.ahead >= SWAP)) break;
      v.w.parked = true; v.w.stopRun();
      running = running.filter((s) => s !== v);
      resume(c.w); running.push(c);
    }
    // (Everyone else may run when there's room.)
    for (const s of st) if (s.w.parked && !s.wants) s.w.parked = false;
    noteStrain(a, st, n, now);
  }
}
setInterval(() => {
  schedule();
  for (const w of wholes.values()) {
    try { w.trim(); } catch {}
    // (3.4.0: a provider that goes quiet in the middle of a film with somebody waiting for it: asked again from there after
    // eight seconds. It was waited for twenty, and by then the player had given the film up.)
    const now = Date.now(), r = w.run;
    if (r && r.cameAt && now - r.cameAt > STUCK && !r.up.isPaused() && [...w.readers].some((x) => x.waitSince && now - x.waitSince > STUCK)) { r.cameAt = 0; r.up.destroy(); }
    // (Fetching only so far ahead: a download that's got that far stops — again once a quarter of it has been watched.)
    if (w.run && !w.starting && w.capped(1) && Date.now() - (w.run.t0 || 0) > 3000) w.stopRun();
    else if (!w.run && !w.starting && w.readers.size && !w.done && CFG.ahead > 0 && !w.capped(0.75) && mayStart(w) && !(w.retryAt > Date.now())) w.next();
  }
}, Number(process.env.RELAY_TICK_MS) || 1000).unref();

/**
 * Struggling to keep up: the films being watched on an account need more than the provider is sending (over the last
 * 20 s) while someone has less than half of AHEAD ready, or someone pressed play and has waited more than 5 s for a
 * connection. (How long a viewer waits for the next bytes says little: the player has its own store of the film.)
 * Noted at most once a minute per account, with the worst of it, for the server to show when it happened.
 */
const lastStrain = new Map();
const gotBy = new Map();   // account → bytes fetched for its films so far
const rateLog = new Map(); // account → [[time, bytes so far], …] (the last 20 s)
function noteStrain(a, st, n, now) {
  const hist = rateLog.get(a) || [];
  hist.push([now, gotBy.get(a) || 0]);
  while (hist.length > 2 && now - hist[1][0] >= 20000) hist.shift();
  rateLog.set(a, hist);
  const span = (now - hist[0][0]) / 1000;
  const rate = span * 1000 >= Math.min(10000, SETTLED) ? (hist[hist.length - 1][1] - hist[0][1]) / span : Infinity;
  let viewers = 0, stalled = 0, least = Infinity, need = 0;
  for (const s of st) {
    viewers += s.w.readers.size;
    // Someone pressed play and is still waiting for the film to start, because the connections are all busy.
    if (s.w.grantWait && s.w.asking > 0 && now - s.w.askedAt > 5000) { viewers++; stalled++; least = 0; }
    let settled = false;
    for (const x of s.w.readers) {
      if (now - x.t0 < SETTLED) continue;
      settled = true;
      least = Math.min(least, s.w.aheadOf(x));
    }
    if (settled && s.ahead !== Infinity) need += s.w.bps();
  }
  const short = need > 0 && rate < need * 0.95 && least < aim() / 2;
  const runs = st.filter((s) => s.w.run).length;
  if (!stalled && !short) return;
  const prev = lastStrain.get(a);
  if (prev && now - prev.t < 60000) { prev.stalled = Math.max(prev.stalled, stalled); prev.viewers = Math.max(prev.viewers, viewers); prev.least = Math.min(prev.least, Math.round(least)); return; }
  const e = { seq: ++strainSeq, t: now, a, viewers, films: st.filter((s) => s.w.readers.size).length, runs, budget: n, least: least === Infinity ? -1 : Math.round(least), stalled, need: Math.round(need), rate: rate === Infinity ? -1 : Math.round(rate) };
  lastStrain.set(a, e);
  strain.push(e);
  if (strain.length > 500) strain.splice(0, strain.length - 500);
  log(`can't keep up${a ? ' (account ' + a.slice(0, 6) + ')' : ''}: ${viewers} watching, ${runs}${n ? ' of ' + n : ''} connections, ${stalled} waiting to start${least < Infinity ? ', least ready ' + Math.round(least) + ' s' : ''}${need ? `, needs ${(need * 8 / 1e6).toFixed(1)} Mbit/s, getting ${rate === Infinity ? '?' : (rate * 8 / 1e6).toFixed(1)}` : ''}`);
}

/** What's on this disk for the admin's page: films kept, the space they take, what's free, the limit. */
function diskStatus() {
  const films = [...wholes.values()].filter((w) => w.size && !w.bypass);
  return { films: films.length, whole: films.filter((w) => w.done).length, used: films.reduce((s, w) => s + w.bytesHere(), 0), free: diskFree(), limit: CFG.cacheGB * 1e9, keepFree: CFG.freeGB * 1e9 };
}
function diskFree() { try { const s = fs.statfsSync(fs.existsSync(CACHE_DIR) ? CACHE_DIR : os.tmpdir()); return s.bavail * s.bsize; } catch { return 0; } }
/**
 * Room for a film of `size` bytes: the free disk, less what the films still downloading will take, less KEEP_FREE (and
 * within RELAY_CACHE_GB). Deletes films nobody is watching, the longest-unused first. False when it can't be found.
 */
function makeRoom(size, self) {
  const others = () => [...wholes.values()].filter((w) => w !== self && w.size);
  const room = () => {
    const o = others();
    let r = diskFree() - CFG.freeGB * 1e9 - o.reduce((s, w) => s + w.toFetch(), 0);
    if (CFG.cacheGB > 0) r = Math.min(r, CFG.cacheGB * 1e9 - o.reduce((s, w) => s + w.bytesHere() + w.toFetch(), 0));
    return r;
  };
  if (room() >= size) return true;
  for (const w of others().filter((x) => !x.readers.size).sort((x, y) => x.lastUse - y.lastUse)) { w.remove(); if (room() >= size) return true; }
  return false;
}
/** The server says which films are still being watched; downloads for any other film stop when nobody's reading. */
function stopUnwatched(activeIds) {
  if (CFG.idle < 0) return; // (the admin chose to finish them)
  for (const w of wholes.values()) {
    if (!w.run || w.readers.size || !w.ids.size) continue;
    if (![...w.ids].some((i) => activeIds.has(i))) w.stopRun();
  }
}
// A film nobody is watching is kept for as long as the admin chose (6 hours to start with) after it was last watched —
// or until its room is needed (makeRoom). (One still being finished for later stays until it's done.) Before the
// server has sent any settings (an older server), as it always was: also gone twice its length after it started.
setInterval(() => {
  const now = Date.now();
  for (const w of [...wholes.values()]) {
    if (w.readers.size || w.grantWait || w.starting || w.asking > 0) continue;
    if (w.run && CFG.idle < 0) continue;
    const old = !cfgTag && now - w.started > 2 * (w.len || GUESS_LEN) * 1000;
    if (old || now - w.lastUse > keepFor() || (w.bypass && now - w.started > 10 * 60e3)) w.remove();
  }
}, Number(process.env.RELAY_SWEEP_MS) || 60e3).unref();
/** The films kept from before a restart (whole ones, still within the time they're kept); every other leftover goes. */
function restoreFilms() {
  let files = [];
  try { files = fs.readdirSync(CACHE_DIR); } catch { return; }
  const keepKeys = new Set();
  if (CFG.mode !== 'pass') {
    for (const f of files) {
      const m = /^([0-9a-f]{32})\.json$/.exec(f);
      if (!m) continue;
      try {
        const j = JSON.parse(fs.readFileSync(pathMod.join(CACHE_DIR, f), 'utf8'));
        if (!(j.size > 0) || Date.now() - (j.lastUse || 0) > keepFor()) continue;
        const w = new Whole(m[1], { u: '', h: {}, i: '' });
        w.size = j.size; w.type = j.type || 'application/octet-stream'; w.len = j.len || 0; w.ranges = j.ranges !== false; w.acct = j.acct || '';
        for (const i of j.ids || []) w.ids.add(String(i));
        w.chunks = Math.ceil(w.size / CHUNK);
        let ok = true;
        for (let b = 0; b < Math.ceil(w.size / BLOCK); b++) { const want = Math.min(BLOCK, w.size - b * BLOCK); let st; try { st = fs.statSync(w.blockFile(b)); } catch { ok = false; break; } if (st.size < want) { ok = false; break; } }
        if (!ok) continue;
        w.have = new Uint8Array(w.chunks).fill(1); w.haveCount = w.chunks; w.done = true; w.remembered = true; w.restored = true;
        w.lastUse = j.lastUse || Date.now(); w.started = w.lastUse;
        w.ready = Promise.resolve(true);
        wholes.set(w.key, w);
        keepKeys.add(w.key);
      } catch {}
    }
  }
  for (const f of files) {
    const m = /^([0-9a-f]{32})(\.\d+)?\.(bin|json)(\.\w+)?$/.exec(f);
    if (m && !keepKeys.has(m[1])) { try { fs.unlinkSync(pathMod.join(CACHE_DIR, f)); } catch {} }
  }
  if (keepKeys.size) log(`${keepKeys.size} film${keepKeys.size === 1 ? '' : 's'} kept from before the restart`);
}

// (A viewer gone during the disk read: write() on a destroyed answer returns false and 'close' has already been
// emitted, so waiting for it hung that request forever, holding its 1 MB buffer.)
const drained = (res) => new Promise((ok) => { if (res.destroyed) return ok(); const done = () => { res.off('drain', done); res.off('close', done); ok(); }; res.on('drain', done); res.on('close', done); });

/**
 * What's on the disk of a film and nothing else ("X-Only-Here: 1"), for the seek bar's pictures: it ends at the first byte
 * that isn't here. The provider is never asked for more, and whoever is watching the film doesn't notice. (10)
 */
async function onlyHere(req, res, w) {
  const no = () => { res.writeHead(404); res.end(); };
  if (!w || !w.have || !w.size || w.failed || w.bypass) return no();
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '').trim()), size = w.size;
  let p = m && m[1] !== '' ? Number(m[1]) : m ? Math.max(0, size - Number(m[2] || 0)) : 0;
  const b = m && m[1] !== '' && m[2] !== '' ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (p > b || w.availEnd(p, p + 1) <= p) return no();
  res.writeHead(m ? 206 : 200, { 'Content-Type': w.type, 'Accept-Ranges': 'bytes', 'Content-Length': b - p + 1, 'Cache-Control': 'no-store', ...(m ? { 'Content-Range': `bytes ${p}-${b}/${size}` } : {}) });
  if (req.method === 'HEAD') return res.end();
  const buf = Buffer.allocUnsafe(1 << 18);
  try {
    while (p <= b && !res.destroyed) {
      const end = w.have ? Math.min(w.availEnd(p, Math.min(b + 1, p + buf.length)), b + 1) : p;
      const got = end > p ? await w.readAt(buf, Math.min(end - p, buf.length), p) : 0;
      if (!got) return res.destroy();
      if (!res.write(Buffer.from(buf.subarray(0, got)))) await drained(res);
      p += got;
    }
    res.end();
  } catch { res.destroy(); } finally { if (w.have && !w.readers.size && !w.run) w.closeFds(); }
}

/** Plays a film from the copy on disk, filling it from the provider as needed. Falls back to plain relaying. */
async function whole(req, res, o) {
  if (CFG.mode === 'pass') return relay(req, res, o); // (the admin chose: just pass films on)
  const key = crypto.createHash('sha256').update(o.u).digest('hex').slice(0, 32);
  let w = wholes.get(key);
  if (req.headers['x-only-here'] === '1') return onlyHere(req, res, w);
  if (w && w.restored) { w.o = o; w.restored = false; } // (kept from before a restart: this request carries its address)
  if (w && (w.failed || (w.bypass && Date.now() - w.started > 10 * 60e3))) { w.remove(); w = null; }
  // (Perhaps the provider's notice, and asked for again — not the next piece of the same play: it's asked what it has now.)
  if (w && w.notice() && !req.headers['x-only-here'] && !w.readers.size && w.asking <= 0 && Date.now() - w.lastUse > 3000) { if (w.run) freedAt.set(w.acct, Date.now()); w.remove(); w = null; }
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '').trim());
  let a = m && m[1] !== '' ? Number(m[1]) : 0;
  if (!w) {
    w = new Whole(key, o);
    wholes.set(key, w);
    w.ready = w.begin(m && m[1] === '' ? 0 : a).catch(() => { w.retryLater = true; return false; }).then((ok) => {
      if (!ok && wholes.get(key) === w && !w.have) { if (w.retryLater) w.remove(); else w.bypass = true; }
      return ok;
    });
  }
  if (o.i) w.ids.add(String(o.i));
  if (Number(o.d) > 0 && !w.len) w.len = Number(o.d);
  // (Waiting for a connection of its own: a viewer who gives up meanwhile no longer counts.)
  w.asking++;
  let gone = false;
  const left = () => {
    if (gone) return;
    gone = true; w.asking--; kick();
    // (The viewer went while the provider was still silent — up to 20 s: its connection is let go of, unless the film
    // is asked for again within a second, as players do.)
    if (w.asking <= 0 && w.starting && !w.size) setTimeout(() => { if (w.asking <= 0 && !w.size && w.first) w.first.abort(); }, 1000).unref();
  };
  res.on('close', left);
  let ok;
  try { ok = await w.ready; } finally { left(); }
  if (res.destroyed) { if (ok) w.armIdle(); return; }
  if (!ok || w.bypass) return relay(req, res, o);
  const size = w.size;
  let b = size - 1;
  if (m) {
    if (m[1] === '') { a = Math.max(0, size - Number(m[2] || 0)); }
    else if (m[2] !== '') b = Math.min(Number(m[2]), size - 1);
    if (a >= size || a > b) { w.armIdle(); res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
  }
  const head = { 'Content-Type': w.type, 'Accept-Ranges': 'bytes', 'Content-Length': b - a + 1, 'Cache-Control': 'no-store' };
  if (m) head['Content-Range'] = `bytes ${a}-${b}/${size}`;
  res.writeHead(m ? 206 : 200, head);
  if (req.method === 'HEAD') { w.armIdle(); return res.end(); }
  // (Said at once, not with the first bytes: ffmpeg keeps its old request open until the new one is answered, and that
  // old one — a reader at the start of the film — kept the download there for 4 seconds more, at each of its jumps.)
  res.flushHeaders();
  const reader = { pos: a, from: a, t0: Date.now(), waitSince: 0 };
  w.addReader(reader);
  res.on('close', () => w.dropReader(reader));
  try {
    let p = a;
    const buf = Buffer.allocUnsafe(CHUNK);
    while (p <= b && !res.destroyed) {
      if (!w.have) throw new Error('gone');
      const end = Math.min(w.availEnd(p, Math.min(b + 1, p + 2 * CHUNK)), b + 1);
      if (end > p) {
        reader.waitSince = 0;
        let got;
        try { got = await w.readAt(buf, Math.min(end - p, CHUNK), p); } catch (e) { if (w.have && !w.chunkHave(Math.floor(p / CHUNK))) continue; throw e; }
        if (!got) { if (w.have && !w.chunkHave(Math.floor(p / CHUNK))) continue; throw new Error('read'); }
        if (!res.write(Buffer.from(buf.subarray(0, got)))) await drained(res);
        p += got; reader.pos = p; w.lastUse = Date.now();
        continue;
      }
      if (w.failed) throw w.failed;
      if (!reader.waitSince) reader.waitSince = Date.now();
      w.need(p);
      await w.wait(15000);
    }
    res.end();
  } catch (e) { if (process.env.RELAY_DEBUG) log('read: ' + ((e && e.stack) || e)); res.destroy(); }
  finally { w.dropReader(reader); }
}

// ---------------------------------------------------------------- the server sends a newer relay.js
const UPDATE_MAX = 4 * 1024 * 1024;
async function update(req, res) {
  const t = String(req.headers['x-relay-time'] || '');
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > UPDATE_MAX) { res.writeHead(413); return res.end(); } chunks.push(c); }
  const body = Buffer.concat(chunks);
  const want = sigOf('update:' + t + ':' + crypto.createHash('sha256').update(body).digest('hex'));
  const got = String(req.headers['x-relay-sig'] || '');
  const fresh = /^\d+$/.test(t) && Math.abs(Date.now() / 1000 - Number(t)) < 300;
  if (!fresh || got.length !== want.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))) { res.writeHead(403, { 'Content-Type': 'application/json' }); return res.end('{"ok":false,"error":"The secret doesn’t match"}'); }
  const code = body.toString('utf8');
  const v = /const VERSION = '([^']+)'/.exec(code);
  try { new vm.Script(code, { filename: 'relay.js' }); } catch (e) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ ok: false, error: 'That isn’t a working relay.js: ' + e.message })); }
  if (!v) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end('{"ok":false,"error":"That isn’t a relay.js"}'); }
  const tmp = __filename + '.new';
  try { fs.writeFileSync(tmp, body); fs.renameSync(tmp, __filename); } catch (e) {
    try { fs.unlinkSync(tmp); } catch {}
    res.writeHead(500, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: false, error: `The relay can’t replace its own file (${e.code || e.message}). With Docker, its folder must be mounted writable — see docs/stream-relay.md.` }));
  }
  log(`updated from ${VERSION} to ${v[1]}: restarting`);
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: true, from: VERSION, to: v[1] }));
  // Docker (restart: unless-stopped) starts it again with the new file.
  setTimeout(() => process.exit(0), 300);
}

const sameSig = (a, b) => { a = Buffer.from(String(a || '')); b = Buffer.from(String(b || '')); return a.length === b.length && crypto.timingSafeEqual(a, b); };
const signedQuery = (req, what) => {
  const q = new URL(req.url, 'http://x').searchParams;
  const t = q.get('t') || '';
  return /^\d+$/.test(t) && Math.abs(Date.now() / 1000 - Number(t)) < 300 && sameSig(q.get('s'), sigOf(what + ':' + t));
};

const server = http.createServer(async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS', 'Access-Control-Max-Age': '86400' }); return res.end(); }
  const path = (req.url || '/').split('?')[0];
  // The server's test: is the secret the same? (Answers with nothing else.)
  if (path === '/check') {
    const ok = signedQuery(req, 'check');
    const films = [...wholes.values()].filter((w) => w.size && !w.bypass);
    res.writeHead(ok ? 200 : 403, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(ok ? { ok: true, version: VERSION, streams: active.size + films.filter((w) => w.run).length, films: films.length, update: true, settings: true, cfg: cfgTag, disk: diskStatus() } : { ok: false, error: 'The secret doesn’t match' }));
  }
  // The server asks which films are fully here (their provider connection is free again), says how many provider
  // connections each account's films may use, and collects the times the relay couldn't keep up.
  if (path === '/downloads') {
    const q = new URL(req.url, 'http://x').searchParams;
    const playing = q.get('playing') || '';
    if (!signedQuery(req, 'downloads:' + playing)) { res.writeHead(403); return res.end(); }
    if (q.has('playing')) stopUnwatched(new Set(playing.split(',').filter(Boolean)));
    const bq = q.get('budget');
    if (bq !== null && sameSig(q.get('bs'), sigOf('budget:' + bq + ':' + q.get('t')))) {
      const now = Date.now();
      for (const part of bq.split(',')) { const [acct, n] = part.split(':'); if (acct && /^\d+$/.test(n || '')) budgets.set(acct.slice(0, 40), { n: Math.min(64, Number(n)), at: now }); }
      for (const [acct, v] of budgets) if (now - v.at > 10 * 60e3) budgets.delete(acct); // (no word for 10 minutes: no limit known)
      kick();
    }
    const since = Number(q.get('since')) || 0;
    const accts = {};
    for (const w of wholes.values()) {
      if (!w.size || w.bypass) continue;
      const x = accts[w.acct] || (accts[w.acct] = { budget: budgetOf(w.acct), runs: 0, viewers: 0, films: 0, waiting: 0 });
      if (w.run) x.runs++;
      x.viewers += w.readers.size;
      if (w.readers.size) x.films++;
      if (!w.run && w.wants()) x.waiting++;
    }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ ok: true, version: VERSION, cfg: cfgTag, films: [...wholes.values()].filter((w) => w.size && !w.bypass).map((w) => w.status()), accounts: accts, strain: strain.filter((e) => e.seq > since), seq: strainSeq }));
  }
  // The admin's settings for films and episodes (Admin → Network & proxies): used at once, and kept on this disk.
  if (path === '/settings') {
    const q = new URL(req.url, 'http://x').searchParams;
    const c = q.get('c') || '';
    if (!c || c.length > 4000 || !signedQuery(req, 'settings:' + c)) { res.writeHead(403); return res.end(); }
    let o;
    try { o = JSON.parse(Buffer.from(c, 'base64url').toString('utf8')); } catch { res.writeHead(400); return res.end(); }
    // (A body of null threw at o.cfg and the request was never answered.)
    if (!o || typeof o !== 'object') { res.writeHead(400); return res.end(); }
    applySettings(o.cfg, o.tag);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ ok: true, version: VERSION, cfg: cfgTag, disk: diskStatus() }));
  }
  // Clear the disk: every film nobody is watching right now goes.
  if (path === '/clear') {
    if (!signedQuery(req, 'clear')) { res.writeHead(403); return res.end(); }
    let n = 0, bytes = 0;
    for (const w of [...wholes.values()]) if (!w.readers.size) { n++; bytes += w.bytesHere(); w.remove(); }
    log(`cleared: ${n} film${n === 1 ? '' : 's'}, ${(bytes / 1e9).toFixed(1)} GB`);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ ok: true, removed: n, bytes, disk: diskStatus() }));
  }
  if (path === '/update' && req.method === 'POST') { try { return await update(req, res); } catch { if (!res.headersSent) { res.writeHead(500); res.end(); } return; } }
  if (path === '/' || path === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('Stream relay ' + VERSION + '\n'); }
  const m = /^\/e\/([A-Za-z0-9_-]+)(?:\/[^/]*)?$/.exec(path);
  if (!m || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(404); return res.end(); }
  const o = open(m[1]);
  if (!o) { res.writeHead(403, { 'Content-Type': 'text/plain' }); return res.end('This address isn’t valid (or has expired)'); }
  try { await (o.w ? whole(req, res, o) : relay(req, res, o)); } catch (e) { if (!res.headersSent) { res.writeHead(502); res.end(); } else res.destroy(); }
});
server.keepAliveTimeout = 65000;

// ---------------------------------------------------------------- optional: an HTTP proxy for the server's own traffic
function proxyAuthOk(req) {
  const h = req.headers['proxy-authorization'] || '';
  const m = /^Basic\s+(.+)$/i.exec(h);
  if (!m) return false;
  const want = Buffer.from(`${PROXY_USER}:${PROXY_PASS}`);
  const got = Buffer.from(m[1], 'base64');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
/** A port it can't have: said, and the end, so whatever started it knows. (3.4.0: a page of program code, and with the proxy on it went on without its streams.) */
const cant = (port, name) => (e) => { console.error(`The relay can’t use port ${port}: ${e.code === 'EADDRINUSE' ? 'another program has it already' : e.code === 'EACCES' ? 'this user may not (numbers below 1024 are often kept for the administrator)' : e.message}. Set ${name} to another.`); process.exit(1); };
function startProxy() {
  const px = http.createServer(async (req, res) => {
    if (!proxyAuthOk(req)) { res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="relay"' }); return res.end(); }
    let u;
    try { u = new URL(req.url); } catch { res.writeHead(400); return res.end(); }
    // (Only http and https: another scheme made request() throw here and the server was never answered.)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') { res.writeHead(400); return res.end(); }
    const pub = await publicHost(u.hostname).catch(() => null);
    if (!pub) { res.writeHead(pub === null ? 502 : 403); return res.end(pub === null ? 'That address couldn’t be looked up' : 'Only public internet addresses'); }
    const h = { ...req.headers };
    delete h['proxy-authorization']; delete h['proxy-connection'];
    // (safeLookup: the name is checked again as it's connected to, as on the relay path.)
    const up = (u.protocol === 'https:' ? https : http).request(u, { method: req.method, headers: h, lookup: safeLookup }, (r) => { res.writeHead(r.statusCode, r.headers); r.on('error', () => res.destroy()); r.pipe(res); });
    up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    // (The server stopped fetching — a film abandoned, a channel changed: the provider's connection goes too. It used
    // to stay open, holding one of the account's connections.)
    res.on('close', () => up.destroy());
    req.pipe(up);
  });
  px.on('connect', async (req, sock, head) => {
    if (!proxyAuthOk(req)) { sock.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="relay"\r\n\r\n'); return; }
    // (The port is after the last ':', and "[2001:db8::1]:443" loses its brackets: splitting on every ':' broke IPv6.)
    const t = String(req.url), i = t.lastIndexOf(':');
    const host = (i > 0 ? t.slice(0, i) : t).replace(/^\[|\]$/g, ''), port = i > 0 ? t.slice(i + 1) : '';
    sock.on('error', () => {});
    const pub = await publicHost(host).catch(() => null);
    if (!pub) { sock.end(pub === null ? 'HTTP/1.1 502 Bad Gateway\r\n\r\n' : 'HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
    // (safeLookup: checked again as it's connected to. Either side closing or going quiet closes the other; the
    // provider's side used to stay open after the server hung up.)
    const up = net.connect({ port: Number(port) || 443, host, lookup: safeLookup }, () => { sock.write('HTTP/1.1 200 Connection Established\r\n\r\n'); if (head && head.length) up.write(head); up.pipe(sock); sock.pipe(up); });
    up.setTimeout(120000, () => { up.destroy(); sock.destroy(); });
    up.on('error', () => sock.destroy());
    up.on('close', () => sock.destroy());
    sock.on('close', () => up.destroy());
    sock.on('error', () => up.destroy());
  });
  px.once('error', cant(PROXY_PORT, 'PROXY_PORT'));
  px.listen(PROXY_PORT, () => log(`HTTP proxy for the server's own traffic on port ${PROXY_PORT}`));
}

if (require.main === module) {
  if (!SECRET || SECRET.length < 16) { console.error('Set RELAY_SECRET to the secret shown in Admin → Network & proxies → Stream relay (at least 16 characters).'); process.exit(1); }
  if (PROXY_PORT && (!PROXY_USER || !PROXY_PASS)) { console.error('PROXY_PORT needs PROXY_USER and PROXY_PASS.'); process.exit(1); }
  // One bad connection must not stop everyone's streams: note it and carry on.
  process.on('uncaughtException', (e) => log('error: ' + ((e && e.stack) || e)));
  // (3.4.0: docker compose down, or a new compose file, waited ten seconds for it each time and then killed it: the first
  // process of a container isn't stopped by being asked to, unless it listens.)
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => process.exit(0));
  // The admin's settings, as last sent; then the whole films kept from before a restart (the rest goes).
  loadSettings();
  restoreFilms();
  server.once('error', cant(PORT, 'PORT'));
  server.listen(PORT, () => log(`Stream relay ${VERSION} on port ${PORT} (whole films kept in ${CACHE_DIR}, ${(diskFree() / 1e9).toFixed(0)} GB free)`));
  if (PROXY_PORT) startProxy();
}
module.exports = { signPath, seal, open, rewrite, isPrivate, VERSION, Whole, schedule, budgets, wholes, applySettings, cleanSettings, loadSettings, restoreFilms, settings: () => CFG, server, diskStatus, CACHE_DIR, drained };
