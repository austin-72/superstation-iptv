'use strict';
const http = require('http');
const https = require('https');
const net = require('net');
const tls = require('tls');
const zlib = require('zlib');
const { Readable, pipeline } = require('stream');

/**
 * Outgoing proxies (Admin → Network). `resolver(url)` says which proxy, if any, a request to that address goes
 * through: 'http://user:pass@host:port', 'https://…' or 'socks5://user:pass@host:port'. Redirects keep the proxy
 * of the first address.
 */
let resolver = () => '';
// (3.4.0: an address of several gets 0.6 s to take the connection before the next one is tried, not Node's 0.25: a
// provider far away needs longer than that, and with an IPv6 address this server can't reach behind it — in Docker,
// mostly — every connection to it failed.)
if (net.setDefaultAutoSelectFamilyAttemptTimeout) net.setDefaultAutoSelectFamilyAttemptTimeout(600);
function setProxyResolver(fn) { resolver = typeof fn === 'function' ? fn : () => ''; }
function proxyFor(url) { try { return resolver(url) || ''; } catch { return ''; } }

/** The 16 bytes of an IPv6 address (without brackets). */
function ipv6Bytes(ip) {
  let s = ip.replace(/%.*$/, '');
  const m4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s);
  if (m4) s = s.slice(0, m4.index) + ((+m4[1] << 8) | +m4[2]).toString(16) + ':' + ((+m4[3] << 8) | +m4[4]).toString(16);
  const [a, b] = s.split('::');
  const head = a ? a.split(':') : [], tail = b !== undefined && b ? b.split(':') : [];
  const groups = b !== undefined ? [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail] : head;
  const out = Buffer.alloc(16);
  groups.forEach((g, i) => out.writeUInt16BE(parseInt(g, 16) || 0, i * 2));
  return out;
}

/** A socket to host:port through the proxy (SOCKS5, or an HTTP(S) proxy's CONNECT). */
function tunnel(proxyUrl, host, port, signal, timeout = 20000) {
  return new Promise((resolve, reject) => {
    let p;
    try { p = new URL(proxyUrl); } catch { return reject(new Error('Bad proxy address')); }
    const user = decodeURIComponent(p.username || ''), pass = decodeURIComponent(p.password || '');
    const isSocks = /^socks/i.test(p.protocol);
    const pport = Number(p.port) || (isSocks ? 1080 : p.protocol === 'https:' ? 443 : 8080);
    const sock = p.protocol === 'https:' ? tls.connect({ host: p.hostname, port: pport, servername: p.hostname }) : net.connect(pport, p.hostname);
    let done = false;
    // (The abort listener comes off once this is settled: else they piled up on a long-lived signal.)
    const onAbort = () => fail(new Error('aborted'));
    const settle = () => { done = true; clearTimeout(timer); if (signal) signal.removeEventListener('abort', onAbort); };
    const fail = (e) => { if (done) return; settle(); sock.destroy(); reject(e instanceof Error ? e : new Error(String(e))); };
    const timer = setTimeout(() => fail(new Error('The proxy didn’t answer')), timeout);
    if (signal) { if (signal.aborted) return fail(new Error('aborted')); signal.addEventListener('abort', onAbort, { once: true }); }
    sock.on('error', (e) => fail(new Error(`Proxy: ${e.message}`)));
    // (A proxy that hangs up without answering: said at once, not after the 20-second wait.)
    sock.on('close', () => fail(new Error('Proxy: it closed the connection without answering')));
    const ok = () => { if (done) return; settle(); sock.removeAllListeners('data'); resolve(sock); };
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
    // SOCKS5 (RFC 1928/1929); the proxy looks the name up (socks5h behaviour, which also avoids DNS leaks).
    let stage = 0;
    sock.once('connect', () => sock.write(Buffer.from(user ? [5, 2, 0, 2] : [5, 1, 0])));
    const connectReq = () => {
      // (URL hostnames keep the brackets round an IPv6 address: that goes as an address (type 4), not as a name.)
      const bare = String(host).replace(/^\[|\]$/g, '');
      const v6 = net.isIPv6(bare) ? ipv6Bytes(bare) : null;
      const h = Buffer.from(bare);
      const addr = v6 ? Buffer.concat([Buffer.from([5, 1, 0, 4]), v6]) : Buffer.concat([Buffer.from([5, 1, 0, 3, h.length]), h]);
      sock.write(Buffer.concat([addr, Buffer.from([port >> 8, port & 255])]));
      stage = 2;
    };
    sock.on('data', (c) => {
      buf = Buffer.concat([buf, c]);
      if (stage === 0) {
        if (buf.length < 2) return;
        const m = buf[1]; buf = buf.slice(2);
        if (m === 0xff) return fail(new Error('The proxy wants a username and password'));
        // (Only "none" or, when we offered it, username/password: anything else the proxy picked we can't speak.)
        if (m !== 0 && !(m === 2 && user)) return fail(new Error(`The proxy asked for a login method this app doesn’t support (${m})`));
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

/** Can the server reach a test address through this proxy? (Admin → Network → Test) */
async function testProxy(proxyUrl, target = 'https://www.cloudflare.com/cdn-cgi/trace') {
  const t0 = Date.now();
  const res = await fetchAny(target, { proxy: proxyUrl, signal: AbortSignal.timeout(20000) });
  const text = await res.text();
  const ip = (text.match(/^ip=(.+)$/m) || [])[1] || '';
  return { ok: res.ok, status: res.status, ms: Date.now() - t0, ip };
}

/**
 * fetch() that also works for streams on "bad ports".
 * Node's built-in fetch follows the browser rule that refuses ports such as 554, 5060, 6000 or
 * 10080. IPTV servers do sometimes use them, so when fetch refuses a port this falls back to a
 * plain http(s) request that returns the same shape (ok, status, url, headers, body, text...).
 */
async function fetchAny(url, opts = {}) {
  const proxy = opts.proxy !== undefined ? opts.proxy : proxyFor(url);
  if (proxy) return legacy(url, { ...opts, proxy }, 0);
  try {
    return await fetch(url, opts);
  } catch (e) {
    const why = String((e.cause && e.cause.message) || e.message);
    if (!/bad port/i.test(why)) throw e;
    return legacy(url, opts, 0);
  }
}

async function legacy(url, opts, hops) {
  const u = new URL(url);
  const port = Number(u.port) || (u.protocol === 'https:' ? 443 : 80);
  let reqOpts = {};
  if (opts.proxy) {
    const p = new URL(opts.proxy);
    if (u.protocol === 'http:' && /^https?:$/.test(p.protocol)) {
      // Plain http through an HTTP proxy: ask the proxy for the full address.
      const auth = p.username ? { 'Proxy-Authorization': `Basic ${Buffer.from(`${decodeURIComponent(p.username)}:${decodeURIComponent(p.password)}`).toString('base64')}` } : {};
      reqOpts = { viaProxy: { mod: p.protocol === 'https:' ? https : http, host: p.hostname, port: Number(p.port) || (p.protocol === 'https:' ? 443 : 8080), path: u.href, headers: { Host: u.host, ...auth } } };
    } else {
      const sock = await tunnel(opts.proxy, u.hostname, port, opts.signal);
      const conn = u.protocol === 'https:' ? tls.connect({ socket: sock, servername: u.hostname }) : sock;
      reqOpts = { agent: false, createConnection: () => conn };
    }
  }
  return new Promise((resolve, reject) => {
    const mod = u.protocol === 'https:' ? https : http;
    const headers = { 'Accept-Encoding': 'gzip, deflate', ...(opts.headers || {}) };
    const done = (res) => {
      const code = res.statusCode;
      if (code >= 300 && code < 400 && res.headers.location && opts.redirect !== 'manual') {
        res.resume();
        if (hops >= 10) return reject(new TypeError('fetch failed', { cause: new Error('too many redirects') }));
        return resolve(legacy(new URL(res.headers.location, u).href, opts, hops + 1));
      }
      const h = new Headers();
      for (const [k, v] of Object.entries(res.headers)) {
        if (Array.isArray(v)) v.forEach((x) => h.append(k, x)); else if (v != null) h.set(k, String(v));
      }
      let stream = res;
      const enc = (res.headers['content-encoding'] || '').toLowerCase();
      // (pipeline, not pipe: an answer cut off half-way fails instead of hanging or looking complete, and a reader
      // that gives up closes the connection to the server)
      if (enc === 'gzip' || enc === 'x-gzip') stream = pipeline(res, zlib.createGunzip(), () => {});
      else if (enc === 'deflate') stream = pipeline(res, zlib.createInflate(), () => {});
      const empty = code === 204 || code === 304 || opts.method === 'HEAD';
      let web = null;
      const buf = async () => {
        const parts = [];
        for await (const c of stream) parts.push(c);
        return Buffer.concat(parts);
      };
      resolve({
        ok: code >= 200 && code < 300, status: code, statusText: res.statusMessage || '', url: u.href, headers: h, get body() { if (empty) return null; return web || (web = Readable.toWeb(stream)); }, redirected: hops > 0,
        text: async () => (await buf()).toString('utf8'),
        arrayBuffer: async () => { const b = await buf(); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); },
        json: async () => JSON.parse((await buf()).toString('utf8')),
      });
    };
    const vp = reqOpts.viaProxy;
    const req = vp
      ? vp.mod.request({ host: vp.host, port: vp.port, path: vp.path, method: opts.method || 'GET', headers: { ...headers, ...vp.headers }, signal: opts.signal }, done)
      : mod.request(u, { method: opts.method || 'GET', headers, signal: opts.signal, ...reqOpts }, done);
    req.on('error', (err) => reject(new TypeError('fetch failed', { cause: err })));
    // (3.4.0: not when it's the reader who takes nothing just now — a player with enough ready, or paused: every half minute
    // of that cut a film that goes through a proxy. Two minutes of it, at most. As in relay/relay.js.)
    const idle = opts.idleMs || 30000;
    let rests = 0, at = 0;
    const silent = () => {
      const r = req.res, s = req.socket;
      if (r && s && !s.destroyed && r.isPaused()) {
        if (s.bytesRead !== at) { at = s.bytesRead; rests = 0; }
        if (++rests < 4) { s.setTimeout(idle); s.once('timeout', silent); req.once('close', () => s.removeListener('timeout', silent)); return; }
      }
      req.destroy(new Error('timed out'));
    };
    req.setTimeout(idle, silent);
    // (the body of a POST, e.g. a media server's sign-in, when it goes through an outgoing proxy)
    const body = opts.body == null ? undefined : typeof opts.body === 'string' || opts.body instanceof Uint8Array ? opts.body : String(opts.body);
    req.end(body);
  });
}

/**
 * Why an address couldn't be fetched, in words. (3.0.10: "getaddrinfo ENOTFOUND", "terminated", "0A00010B:SSL
 * routines:…wrong version number" stood in Admin as they were, to somebody adding a first list with a typing mistake in it.)
 * What isn't known here is given as it is, its first line.
 */
function netWhy(e) {
  const c0 = (e && e.cause) || e || {}, c = (c0.errors && c0.errors[0]) || c0, code = String(c.code || (e && e.code) || ''), m = String(c.message || (e && e.message) || e);
  if ((e && e.name === 'TimeoutError') || /^(ETIMEDOUT|UND_ERR_(CONNECT|HEADERS|BODY)_TIMEOUT)$/.test(code) || /^timed out$|aborted/i.test(m)) return 'timed out';
  if (code === 'ENOTFOUND') return 'that address couldn’t be found';
  if (code === 'EAI_AGAIN') return 'names can’t be looked up just now — is this server on the internet?';
  if (code === 'ECONNREFUSED') return 'the server refused to connect';
  if (/^(EHOSTUNREACH|ENETUNREACH)$/.test(code)) return 'that address can’t be reached from this server';
  if (/wrong version number|packet length too long/i.test(m)) return 'it isn’t a secure address — try http:// instead of https://';
  // (A small computer without a battery for its clock starts in 1970 until it has asked the time: every https address fails.)
  if (code === 'CERT_NOT_YET_VALID') return `its https certificate isn’t valid yet: this server’s clock says ${new Date().toISOString().slice(0, 10)} — is that right?`;
  if (/^(CERT_|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_|ERR_TLS_CERT)/.test(code)) return 'its https certificate isn’t valid';
  if (/^(ECONNRESET|EPIPE|UND_ERR_SOCKET)$/.test(code) || /^terminated$|other side closed|socket hang up/i.test(m)) return 'the server closed the connection';
  if (/redirect count exceeded|too many redirects/i.test(m)) return 'it sends every request on to another address, without end';
  return m.split('\n')[0].slice(0, 200);
}

module.exports = { netWhy, fetchAny, setProxyResolver, proxyFor, testProxy, tunnel };
