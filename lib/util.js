'use strict';
const crypto = require('crypto');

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

function safeFilename(s) {
  return String(s || 'untitled')
    .replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'untitled';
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
  return /^\/api\//.test(pathname) && !/^\/api\/(session|proxy|local|file|download|frame|img|subs)(\/|$)/.test(pathname) ? 424 : status;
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

module.exports = { dropComments, wireStatus, isGuestId, HttpError, hash, uid, sendJSON, sendText, readBody, readJSON, isUrl, normName, safeFilename, clampInt, log };
