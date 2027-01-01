'use strict';
/**
 * Commercials on live channels (3.3.0): web/js/adbreak.js. Registered from server.js at // [routes:p17].
 *
 *   POST /api/ads/live/:sid  { k }   this device shows conversion `sid` of channel k. → lib/adwatch.js Run.state(), or { on: false }
 *                                    when it can't be looked at here. Asked again every 20 s; what changes meanwhile comes
 *                                    over the live connection ("ads").
 *   GET  /api/ads/channel?k=         what's known of a channel, for a device that looks by itself: { logos, lens, sure }
 *   POST /api/ads/channel    { k, logos, lens, sure }   what such a device has learned of it
 *
 * deps: { route, requireProfile, readJSON, HttpError, item(ctx, k), media, hub, D }
 */
const { AdWatch } = require('./adwatch');

module.exports = function p17({ route, requireProfile, readJSON, HttpError, item, media, hub, D }) {
  const watch = new AdWatch({ dataDir: D, sessions: () => media.sessions, ffmpeg: () => media.ffmpegBin, tell: (c, m) => { if (hub.conns.has(c)) hub.send(c, 'ads', m); } });
  const channel = (ctx, k) => { const it = item(ctx, String(k || '').slice(0, 300)); if (!it || it.t !== 'live') throw new HttpError(400, 'Not a channel'); return it.k; };

  route('POST', '/api/ads/live/:sid', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx), b = await readJSON(req), k = channel(ctx, b.k), s = media.sessions.get(p.sid);
    if (!s || (s.owner && s.owner !== prof.id && !prof.admin)) return { on: false };
    return watch.watch(p.sid, k, [...hub.conns].find((c) => c.id === ctx.conn) || null);
  });
  route('GET', '/api/ads/channel', (req, res, p, q, ctx) => { requireProfile(ctx); return watch.book.get(channel(ctx, q.get('k'))); });
  route('POST', '/api/ads/channel', async (req, res, p, q, ctx) => {
    requireProfile(ctx);
    const b = await readJSON(req);
    return { ok: watch.book.note(channel(ctx, b.k), b) };
  });
  return watch;
};
