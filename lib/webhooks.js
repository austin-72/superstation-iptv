'use strict';
/**
 * Webhooks: when something happens (playback started, a reminder is due, a provider account is about to run out…)
 * the server POSTs a small JSON message to each URL that asked for that event. Each message is signed:
 *   X-Signature: sha256=<HMAC-SHA256 of the body with the webhook's secret>
 * Failed deliveries are retried (after 30 s, 2 min, 10 min), with the same X-Delivery: one that did arrive, and was only
 * answered too late, can be told from a new one by it. The last deliveries are kept for Admin to see.
 */
const path = require('path');
const crypto = require('crypto');
const { JsonFile } = require('./store');
const { HttpError, uid, isUrl, log } = require('./util');

const EVENTS = {
  'playback.started': 'Playback started',
  'playback.stopped': 'Playback stopped',
  'profile.signed_in': 'Profile chosen on a device',
  'screentime.asked': 'Somebody asks for more screen time', // (3.4.0: heard on a parent's phone without the app open)
  'reminder.due': 'A reminder is due',
  'episode.new': 'A new episode of a series someone follows',
  'wishlist.arrived': 'Something on a wishlist has arrived',
  'recording.finished': 'A recording is finished',
  'recording.failed': 'A recording failed',
  'account.expiring': 'A provider account runs out soon',
  'list.failed': 'A list couldn’t be refreshed',
};
const RETRIES = [30e3, 120e3, 600e3];
const MAX_WAITING = 200; // failed deliveries waiting to be tried again, at most

const sign = (secret, body) => 'sha256=' + crypto.createHmac('sha256', String(secret)).update(body).digest('hex');

/**
 * The body for this address. Discord and Slack take a message to show, not data: each of ours was refused ("HTTP 400"),
 * so theirs is the event in words. So is that for ntfy (ntfy.sh, or one of your own at ntfy.…), which shows whatever
 * it's sent, as it is, on people's phones (3.4.0: that was the data).
 */
const isNtfy = (url) => { try { return /^ntfy\.(?:sh$|.)/.test(new URL(url).hostname); } catch { return false; } };
function bodyFor(url, msg) {
  let u;
  try { u = new URL(url); } catch { return JSON.stringify(msg); }
  const field = isNtfy(url) ? 'text' : /(^|\.)discord(app)?\.com$/.test(u.hostname) && /^\/api\/(v\d+\/)?webhooks\//.test(u.pathname) ? 'content' : u.hostname === 'hooks.slack.com' ? 'text' : '';
  if (!field) return JSON.stringify(msg);
  const d = msg.data || {};
  const which = d.episodes > 1 ? `(${d.episodes} episodes)` : d.episode ? `(season ${d.season}, episode ${d.episode}${d.episodeTitle ? `: ${d.episodeTitle}` : ''})` : '';
  const what = [d.title || (d.titles && d.titles.join(', ')) || d.programme, which, d.profiles && '— ' + d.profiles.join(', '), d.list, d.channel && (d.programme ? 'on ' : '') + d.channel, d.profile && (d.title || d.titles || d.programme ? '— ' : '') + d.profile, d.minutes && `(${d.minutes} min)`, d.device && `(${d.device})`, d.days !== undefined && (d.days < 0 ? '(it has run out)' : d.days === 0 ? '(today)' : `in ${d.days} day${d.days === 1 ? '' : 's'}`), d.error && '— ' + d.error, d.message].filter(Boolean).join(' ');
  const words = `${EVENTS[msg.event] || 'Test'}${what ? ': ' + what : ''}`.slice(0, 1900);
  // (3.4.0: a name in it is only a name. "@everyone" in a title, or as a child's profile, rang the phones of everybody on Discord;
  // and "<", ">" and "&" are signs of Slack's own, which left out what stood between them.)
  return isNtfy(url) ? words : JSON.stringify(field === 'content' ? { content: words, allowed_mentions: { parse: [] } } : { text: words.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') });
}

class Webhooks {
  /** fetch: the app's fetch; retries: delays between attempts (tests make them short). */
  constructor(dataDir, { fetch, retries = RETRIES } = {}) {
    this.store = new JsonFile(path.join(dataDir, 'webhooks.json'), { hooks: [] });
    this.fetch = fetch;
    this.retries = retries;
    this.log = []; // newest first: { id, hook, event, at, status, ok, attempt, error }
    this.timers = new Set();
  }

  list() { return this.store.data.hooks.map((h) => ({ id: h.id, name: h.name, url: h.url, events: h.events, enabled: h.enabled !== false, secretHint: h.secret ? h.secret.slice(0, 4) + '…' : '', created: h.created })); }

  save(spec, id) {
    if (!spec || typeof spec !== 'object') spec = {};
    const url = String(spec.url || '').trim().slice(0, 2000);
    let host = '';
    try { host = new URL(url).hostname; } catch {} // ("http://" alone passes the first check)
    if (!isUrl(url) || !host) throw new HttpError(400, 'Enter a web address starting with http:// or https://');
    const events = [...new Set((Array.isArray(spec.events) ? spec.events : []).filter((e) => typeof e === 'string' && Object.hasOwn(EVENTS, e)))];
    if (!events.length) throw new HttpError(400, 'Pick at least one event.');
    let h = id && this.store.data.hooks.find((x) => x.id === id);
    if (id && !h) throw new HttpError(404, 'No such webhook');
    if (!h) { h = { id: uid(), secret: crypto.randomBytes(18).toString('base64url'), created: Date.now() }; this.store.data.hooks.push(h); }
    h.name = String(spec.name || '').trim().slice(0, 60) || host;
    h.url = url;
    h.events = events;
    h.enabled = spec.enabled !== false;
    this.store.save();
    return { ...this.list().find((x) => x.id === h.id), secret: id ? undefined : h.secret };
  }

  remove(id) { this.store.data.hooks = this.store.data.hooks.filter((h) => h.id !== id); this.store.save(); }
  secret(id) { const h = this.store.data.hooks.find((x) => x.id === id); if (!h) throw new HttpError(404, 'No such webhook'); return h.secret; }

  /**
   * Has this been told already? Kept on disk: a list that has been failing, or an account running out, was told again at
   * every restart. (stamp: told again once it's another — the day, say; null: over, told afresh when it comes back.)
   */
  toldAlready(what, stamp) {
    const t = this.store.data.told || (this.store.data.told = {});
    if (stamp === null) { if (what in t) { delete t[what]; this.store.save(); } return true; }
    if (t[what] === stamp) return true;
    t[what] = stamp;
    this.store.save();
    return false;
  }

  /** Sends an event to every webhook that wants it (in the background). */
  emit(event, data) {
    if (!EVENTS[event]) return 0;
    const hooks = this.store.data.hooks.filter((h) => h.enabled !== false && h.events.includes(event));
    const msg = { event, at: new Date().toISOString(), data: data || {} };
    for (const h of hooks) this._deliver(h, msg, 0);
    return hooks.length;
  }

  test(id) {
    const h = this.store.data.hooks.find((x) => x.id === id);
    if (!h) throw new HttpError(404, 'No such webhook');
    return this._deliver(h, { event: 'test', at: new Date().toISOString(), data: { message: 'A test from your IPTV player' } }, 0, true);
  }

  async _deliver(h, msg, attempt, once, id = uid()) {
    const body = bodyFor(h.url, msg);
    let wait = 0;
    const entry = { id: uid(), hook: h.id, name: h.name, event: msg.event, at: Date.now(), attempt: attempt + 1, status: 0, ok: false, error: '' };
    try {
      const r = await this.fetch(h.url, { method: 'POST', headers: { 'Content-Type': isNtfy(h.url) ? 'text/plain; charset=utf-8' : 'application/json', 'User-Agent': 'SuperstationIPTV-Webhook/1', 'X-Event': msg.event, 'X-Signature': sign(h.secret, body), 'X-Delivery': id }, body, signal: AbortSignal.timeout(10000) });
      entry.status = r.status;
      entry.ok = r.status >= 200 && r.status < 300;
      // (Too many at once, or away for a while: the time it asks for, when that's longer than ours.)
      const ra = !entry.ok && r.headers && r.headers.get('retry-after');
      if (ra) wait = Math.min(3600e3, /^\d+$/.test(ra) ? Number(ra) * 1000 : Date.parse(ra) - Date.now()) || 0;
      try { await r.arrayBuffer(); } catch {}
    } catch (e) { entry.error = (e.cause && e.cause.message) || e.message; }
    this.log.unshift(entry);
    if (this.log.length > 60) this.log.length = 60;
    // (Retries wait in timers; while a webhook is down, a busy evening of events could pile up thousands of them.)
    if (!entry.ok && !once && attempt < this.retries.length && this.timers.size < MAX_WAITING) {
      const t = setTimeout(() => { this.timers.delete(t); const cur = this.store.data.hooks.find((x) => x.id === h.id); if (cur && cur.enabled !== false && Array.isArray(cur.events) && cur.events.includes(msg.event)) this._deliver(cur, msg, attempt + 1, false, id); }, Math.max(wait, this.retries[attempt]));
      if (t.unref) t.unref();
      this.timers.add(t);
    } else if (!entry.ok && !once) log(`Webhook “${h.name}” failed for ${msg.event}: ${entry.error || entry.status}`);
    return entry;
  }

  stop() { for (const t of this.timers) clearTimeout(t); this.timers.clear(); }
}

module.exports = { Webhooks, EVENTS, sign };
