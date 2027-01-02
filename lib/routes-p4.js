'use strict';
/**
 * Routes for: Stalker portals (play addresses), "My channels" (24/7 channels), and the outputs for other apps
 * (Xtream Codes login per profile, HDHomeRun tuner). Registered from server.js with the server's own helpers.
 */
const path = require('path');
const { MyChannels } = require('./mychannels');
const { Outputs } = require('./outputs');

module.exports = function setupP4(d) {
  const { route, requireProfile, requireAdmin, readJSON, HttpError, catalog, lists, accounts } = d;
  // A body of null, a number or a list is read as {} (rather than "Cannot read properties of null" further on).
  const obj = (b) => (b && typeof b === 'object' && !Array.isArray(b) ? b : {});
  // (The path is decoded once already: an id with a "%" of its own, "50%", must not throw "URI malformed" here.)
  const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

  // ---------------------------------------------------------------- Stalker portals: play addresses
  // /api/proxy/stalker/<list>/<live|vod|ep>/<id> → asks the portal for the stream's address just now, and redirects.
  // (Under /api/proxy so a signed cast link — and ffmpeg on this machine — can open it too.)
  route('GET', '/api/proxy/stalker/:list/:kind/:id', async (req, res, p, q, ctx) => {
    if (!['live', 'vod', 'ep'].includes(p.kind)) throw new HttpError(404, 'Not found');
    // Asked for by a browser (not a signed link, which was checked when it was made): a profile must be chosen, and
    // a channel or film must be one it may watch — hidden or locked ones answer "not found".
    if (!req.cast) {
      if (!ctx || !ctx.profile) throw new HttpError(403, 'Choose a profile first.');
      if (p.kind !== 'ep') {
        const u = `/api/proxy/stalker/${p.list}/${p.kind}/${p.id}`, u2 = `/api/proxy/stalker/${p.list}/${p.kind}/${encodeURIComponent(dec(p.id))}`;
        const hit = catalog.items.find((x) => x.u === u || x.u === u2 || (x.alts || []).some((a) => a.u === u || a.u === u2));
        if (!hit || !d.item) throw new HttpError(404, 'Not found');
        d.item(ctx, hit.k);
      } else {
        // An episode ("<series>|<season>~<n>"): only of a series this profile may watch.
        const sid = dec(p.id).split('|')[0];
        const show = catalog.items.find((x) => x.t === 'show' && [x.xt, ...(x.xts || [])].some((y) => y && y.kind === 'series' && y.l === p.list && String(y.id) === sid));
        if (!show || !d.item) throw new HttpError(404, 'Not found');
        d.item(ctx, show.k);
      }
    }
    const url = await lists.stalkerLink(p.list, p.kind, dec(p.id));
    res.writeHead(302, { Location: url, 'Cache-Control': 'no-store' });
    res.end();
  }, 'site');

  // ---------------------------------------------------------------- My channels
  const mych = new MyChannels({ dir: d.dataDir, catalog, lists, tmdb: d.tmdb, getSettings: d.settings, profiles: () => accounts.profiles,
    isLocked: (k) => { const ov = d.overrides, it = catalog.get(k); return !!(it && ov && ov.hasLocks && ov.isLocked(it, (x) => catalog.get(x))); } });
  mych.register();
  // The shared guide names only what every profile watching may see: made again when a profile's restrictions change.
  let profSig = null;
  const profWatch = setInterval(() => {
    // (And when the parental locks change: the guide doesn't name what's locked.)
    const locks = d.overrides && d.overrides.d && d.overrides.d.locks || null;
    const sig = JSON.stringify([(accounts.profiles || []).map((x) => [x.id, !!x.kids, x.restrictions || null]), locks]);
    if (profSig !== null && sig !== profSig) mych.refreshGuide();
    profSig = sig;
  }, 60e3);
  if (profWatch.unref) profWatch.unref();
  // Rebuilt once a day (new episodes, films that left the provider), quietly, outside the busy evening.
  const daily = setInterval(() => mych.daily(), 3600e3);
  if (daily.unref) daily.unref();

  route('GET', '/api/admin/mychannels', (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    return { channels: mych.all().map((c) => mych.view(c)), options: mych.options() };
  });
  route('GET', '/api/admin/mychannels/titles', (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const s = String(q.get('q') || '').trim().toLowerCase();
    if (s.length < 2) return [];
    const out = [];
    for (const it of catalog.items) {
      if ((it.t === 'movie' || it.t === 'show') && it.n.toLowerCase().includes(s)) out.push({ k: it.k, n: it.n, t: it.t, y: it.y || 0, i: it.poster || it.logo || '' });
      if (out.length >= 30) break;
    }
    return out;
  });
  route('POST', '/api/admin/mychannels', async (req, res, p, q, ctx) => { requireAdmin(ctx); return mych.create(await readJSON(req)); });
  route('PUT', '/api/admin/mychannels/:id', async (req, res, p, q, ctx) => { requireAdmin(ctx); return mych.update(p.id, await readJSON(req)); });
  route('DELETE', '/api/admin/mychannels/:id', (req, res, p, q, ctx) => { requireAdmin(ctx); mych.remove(p.id); return { ok: true }; });
  route('GET', '/api/mychannels/:id/now', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    // (Only a channel this profile has in its catalogue.)
    // (No catalogue entry — not in this profile's catalogue at all — is "not found" too, rather than no check; and a
    // channel or title this profile hid is passed over like the catalogue's other views do.)
    const chan = catalog.items.find((x) => x.u === `mych:${p.id}`);
    let hidden = new Set();
    try { hidden = new Set(d.userdata.of(prof.id).data.hidden || []); } catch {}
    if (!chan || hidden.has(chan.k) || !catalog.visible(prof, chan.k)) throw new HttpError(404, 'Channel not found');
    // Parental locks (Admin → Channels), as item() checks them: a locked film or series was otherwise named here and
    // then refused with 423 by the player, stopping the channel instead of passing over it to the next programme.
    const ov = d.overrides;
    const locked = (it) => !!(ov && ov.hasLocks && ov.isLocked(it, (x) => catalog.get(x)) && !ov.allowed(ctx));
    if (locked(chan)) throw new HttpError(423, prof.kids ? 'This is locked.' : 'This is locked. Enter the parental PIN to watch it.');
    const visible = (it) => !hidden.has(it.k) && !!catalog.visible(prof, it.k) && !locked(it);
    const r = await mych.now(p.id, visible, Number(q.get('t')) || Date.now());
    const pack = (it) => (it ? { ...d.Catalog.compact(it), plot: (it.plot || '').slice(0, 400) } : null);
    return { channel: r.channel, item: pack(r.item), offset: Math.round(r.offset), start: r.start, end: r.end, next: pack(r.next) };
  });
  route('GET', '/api/mychannels/:id/logo.svg', async (req, res, p) => {
    const svg = await mych.logo(p.id);
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'max-age=86400', 'Content-Length': svg.length });
    res.end(svg);
  }, 'site');

  // ---------------------------------------------------------------- outputs for other apps
  const outputs = new Outputs({
    dir: d.dataDir, catalog, lists, accounts, epg: d.epg, settings: d.settings, media: d.media, clientIp: d.clientIp,
    ready: () => d.ready() || Promise.resolve(),
    timeUp: d.timeUp, // (screen time: what to say when a profile's time is up, '' when it may watch)
    hiddenFor: (pid) => { try { return new Set(d.userdata.of(pid).data.hidden || []); } catch { return new Set(); } },
    favsOf: (pid) => { try { return d.userdata.of(pid).data.favs || []; } catch { return []; } },
    inputOf: d.inputOf,
    relayPath: (url, h) => d.castSign(d.proxy.sign(url, { h }), 12),
    loopbackBase: d.loopbackBase,
    viaRelay: d.viaRelay,
    videoViaProxy: d.videoViaProxy,
    origin: d.origin,
    // (Pictures kept here, for apps that can't sign in to this server: outputs.js _pic checks the address first.)
    picture: async (req, res, kind, name) => {
      let file = null;
      if (kind === 'channel-logo') file = d.overrides.logoPath(name);
      else {
        const [list, id] = name.split('/');
        const lib = lists.libraries.get(list), li = lib && lib.get(id);
        if (li) file = await lib.thumb(li).catch(() => null);
      }
      if (!file) throw new HttpError(404, 'Not found');
      return d.serveFile(req, res, file, { cache: 'private, max-age=86400' });
    },
    connLimit: d.connLimit,
    working: d.working || ((it) => it), // (with the first of its copies whose account hasn't run out)
    copies: d.appCopies, // (and all of them, in the order they're worth trying)
    // (Plus the connections the stream relay uses for that list beyond the one its films count as, once server.js
    // passes relayExtra: relayFinished.extra.)
    usage: (listId) => (d.listUsage().get(listId) || []).filter((c) => !c.bg).length + (d.relayExtra ? d.relayExtra(listId) || 0 : 0),
    held: d.held, // (what's only read beside what's watched gives way to an app that tunes in: lib/held.js)
    serveLocal: (req, res, it) => { const li = lists.libraryItem(it.loc.list, it.loc.id); if (!li) throw new HttpError(404, 'Not found'); return d.serveFile(req, res, li.path); },
  });

  route('GET', '/api/admin/outputs', (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const v = outputs.view(d.origin ? d.origin(req) : `http://${req.headers.host}`);
    // (The tuner answers only on the home network: opened at an address from outside, Admin showed that one for it, and
    // a media server given it was refused. An address at home, when one is known.)
    v.hdhr.local = (d.homeUrl && d.homeUrl()) || '';
    if (v.hdhr.enabled && catalog.items.length) v.hdhr.channels = outputs._lineup().length;
    v.profiles = accounts.profiles.map((x) => ({ id: x.id, name: x.name, avatar: x.avatar, kids: !!x.kids, admin: !!x.admin }));
    return v;
  });
  route('PUT', '/api/admin/outputs', async (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    outputs.update(obj(await readJSON(req)));
    return outputs.view(d.origin ? d.origin(req) : `http://${req.headers.host}`);
  });
  route('POST', '/api/admin/outputs/logins/:pid', async (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const b = obj(await readJSON(req));
    return outputs.setLogin(p.pid, b.password || '');
  });
  route('DELETE', '/api/admin/outputs/logins/:pid', (req, res, p, q, ctx) => { requireAdmin(ctx); outputs.removeLogin(p.pid); return { ok: true }; });

  return {
    mych, outputs,
    /** The outputs' own addresses (/player_api.php, /live/…, /discover.json…): true when handled. */
    handle: (req, res, pathname, q) => outputs.handle(req, res, pathname, q),
    /** May the relay fetch this address for this item? (A portal's stream addresses come from create_link.) */
    relayable: (it, url) => {
      if (!/^\/api\/proxy\/stalker\//.test(it.u || '') && !(it.alts || []).some((a) => /^\/api\/proxy\/stalker\//.test(a.u || ''))) return false;
      try { return lists.stalker.linkHosts.has(new URL(url).host); } catch { return false; }
    },
    /** In-app-only entries (24/7 channels) are left out of the exported playlist and guide. */
    exportable: (it) => !/^mych:/.test(it.u || ''),
    path,
  };
};
