'use strict';
const crypto = require('crypto');
const fs = require('fs');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const hash = (s, len = 12) => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, len);
const uid = () => crypto.randomBytes(6).toString('hex');

function sendJSON(res, code, obj) {
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendText(res, code, text, type = 'text/plain; charset=utf-8', extra = {}) {
  const body = Buffer.from(text);
  res.writeHead(code, { 'Content-Type': type, 'Content-Length': body.length, 'Cache-Control': 'no-store', ...extra });
  res.end(body);
}

function readBody(req, limit = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    // (A request that never sends its body — or stops half-way — doesn't hold its connection for good: 60 seconds
    // without a byte ends it. Big uploads keep going as long as they keep coming.)
    let idle = setTimeout(function end() { reject(new HttpError(408, 'The request took too long to arrive.')); req.destroy(); }, 60000);
    const alive = () => { clearTimeout(idle); idle = setTimeout(() => { reject(new HttpError(408, 'The request took too long to arrive.')); req.destroy(); }, 60000); };
    req.on('data', alive);
    req.on('end', () => clearTimeout(idle));
    req.on('error', () => clearTimeout(idle));
    req.on('close', () => clearTimeout(idle));
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new HttpError(413, 'Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
    // (A client hanging up half-way may give only 'close': the promise was left pending for good. After 'end' this
    // does nothing — the promise is already resolved.)
    req.on('close', () => { if (!req.complete) reject(new HttpError(400, 'The request was cut off.')); });
  });
}

async function readJSON(req) {
  const buf = await readBody(req);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
}

const isUrl = (s) => /^https?:\/\//i.test(String(s || ''));

function normName(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\b(hd|fhd|uhd|4k|sd|hevc|h265|h264|1080p|720p|backup)\b/g, '')
    .replace(/[^a-z0-9]+/g, '');
}

/** Services whose plus makes them another channel than the one without: "ESPN+ 2" isn't "ESPN 2". (3.0.12) */
const SERVICE_PLUS = /\b(espn|discovery|disney|paramount|bet|amc|apple ?tv|sky sports?|documentary|nesn|me ?tv|one sport|v sport|nbcs [a-z ]{2,20}?)\s*\+/i; // (from nesn on 3.4.0: channels of their own, each was a copy of the one without)

/** A text without halves of a sign: an emoji cut in two by whoever shortened it. No address can be made of one: encodeURIComponent throws. */
const whole = (s) => String(s == null ? '' : s).replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');

function safeFilename(s) {
  return whole(whole(s || 'untitled')
    .replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)).trim() || 'untitled';
}

function clampInt(v, min, max, dflt) {
  const n = parseInt(v, 10);
  if (Number.isNaN(n)) return dflt;
  return Math.min(max, Math.max(min, n));
}

function log(...args) {
  const t = new Date().toISOString().replace('T', ' ').slice(0, 19);
  console.log(`[${t}]`, ...args);
}

/** A guest's profile id ("guest-…"): a profile that isn't kept — see Accounts.startGuest. */
const isGuestId = (id) => /^guest-[0-9a-f]{12}$/.test(String(id || ''));

/**
 * The status an app call's failure is sent with. A proxy in front of the server (Cloudflare) puts its own error page in
 * place of any 502 or 504 the server answers — so "The provider refused this stream", said by the server with a 502,
 * reached the app as "Bad gateway" with no words: it took the server for down and waited for it, asking for the same
 * dead copy again up to 30 times, instead of going to the next one. 424 (what this needed from elsewhere failed) goes
 * through as it is. Only for calls whose answer the app reads: the video's own pieces keep 502 and 504, which players
 * ask for again (they give up at once on a 4xx).
 */
function wireStatus(pathname, status) {
  if (status !== 502 && status !== 504) return status;
  return /^\/api\//.test(pathname) && !/^\/api\/(session|proxy|local|file|download|frame|img)(\/|$)/.test(pathname) ? 424 : status;
}

/**
 * A script or stylesheet as it's sent: the lines that are only a comment emptied (the lines stay, so an error's line
 * number still finds its place in web/js). A sixth of what the app's script takes to download is its comments —
 * 100 KB compressed, half a second on a slow line, at every update. Only whole lines, and a block that has code on its
 * last line is left as it is: nothing here has to understand the code.
 */
function dropComments(text) {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (t.startsWith('//')) { lines[i] = ''; continue; }
    if (!t.startsWith('/*')) continue;
    let end = i, at = t.indexOf('*/', 2), last = t;
    while (at < 0 && ++end < lines.length) { last = lines[end].trim(); at = last.indexOf('*/'); }
    if (end >= lines.length) break; // (never closed: not ours to judge)
    if (at === last.length - 2) for (let j = i; j <= end; j++) lines[j] = '';
    i = end;
  }
  return lines.join('\n');
}

/**
 * A whole file as text. (3.0.10: Node's own readFileSync(file, 'utf8') reads it 8 KB at a time, each a trip to the disk:
 * 1,900 of them for the 15 MB of TMDB's matches, at every start, seconds of it on a slow shared folder. This is one.)
 */
const readText = (file) => fs.readFileSync(file).toString('utf8');

/**
 * scrypt (N 16384) for the site password and PINs: as slow as it's meant to be, a twentieth to a tenth of a second.
 * (3.0.10: done in the server's own thread, everyone waited that long for each sign-in, each PIN typed, and each wrong
 * guess of someone trying.) scryptAhead works it out beside the server, one at a time so guesses don't keep the disk's
 * threads busy either; the check itself (scryptKept) follows in the same breath and stays in one piece, so wrong tries
 * sent together are counted one after another as before. skip(), asked when its turn comes: no need any more (locked out).
 */
const ahead = new Map();
let aheadQ = Promise.resolve();
const scryptId = (secret, salt, len) => `${len}|${salt}|${secret}`;
function scryptAhead(secret, salt, len, skip) {
  const id = scryptId(String(secret), salt, len);
  const mine = aheadQ.then(() => (skip() ? null : new Promise((ok) => crypto.scrypt(String(secret), Buffer.from(salt, 'hex'), len, { N: 16384 }, (e, k) => ok(e ? null : k)))));
  aheadQ = mine.catch(() => {});
  return mine.then((k) => { if (k) { ahead.set(id, k); setImmediate(() => ahead.delete(id)); } }, () => {});
}
const scryptKept = (secret, salt, len) => ahead.get(scryptId(String(secret), salt, len)) || crypto.scryptSync(String(secret), Buffer.from(salt, 'hex'), len, { N: 16384 });

/**
 * A program working for nobody who's watching (looking for intros, finishing a recording, pictures for the seek bar, a
 * download being converted…): the processor goes to the others first. (3.0.10: only making subtitles did so; a
 * converted channel stuttered while a download was converted with every core.) → the same process.
 */
function background(proc) {
  if (proc && proc.pid) { try { require('os').setPriority(proc.pid, 10); } catch {} }
  return proc;
}

/** Whose login an Xtream address is: the provider and the username and password in it ('' = not one). As in relay/relay.js. */
const loginOf = (u) => { const m = /^(https?:\/\/[^/]+\/)(?:(?:live|movie|series|timeshift)\/)?([^/?]+\/[^/?]+)\/(?:[^/?]+\/)*[^/?]+$/i.exec(String(u).split('?')[0]); return m ? m[1].toLowerCase() + m[2] : ''; };

module.exports = { loginOf, background, readText, scryptAhead, scryptKept, dropComments, wireStatus, isGuestId, HttpError, hash, uid, sendJSON, sendText, readBody, readJSON, isUrl, normName, SERVICE_PLUS, whole, safeFilename, clampInt, log };
