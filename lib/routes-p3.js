'use strict';
/**
 * Channel editing (Admin → Channels), guide matching and offsets, placeholder listings, parental locks and the
 * "On later" listings. Registered from server.js; everything it needs is passed in.
 */
const { Catalog } = require('./catalog');
const { Overrides } = require('./overrides');
const { normName } = require('./util');
const { groupKey } = require('./titles');
const Follow = require('./follow');
const chanfame = require('./chanfame');
const { Kinds, gameOf, gameWeight, tidyGame, LIVE } = require('./tvkinds');
const turns = require('./turns');

const SPORT_CAT = /sport|football|soccer|basketball|baseball|hockey|tennis|golf|racing|motor|boxing|mma|ufc|wrestling|cricket|rugby|athletic|nfl|nba|nhl|mlb|ncaa|f1\b|formula|cycling|darts|snooker|olympic/i;
const FILM_CAT = /^(movie|movies|film|films|feature film|cinema|movie - .*)$|\bmovie\b|\bfilm\b/i;
const NEWS_CAT = /news|current affairs/i;
const KIDS_CAT = /kids|children|animation|cartoon|preschool/i;
const SPORT_GRP = /sport|espn|ppv|dazn|nfl|nba|nhl|mlb|tsn|bein|fox sports|sky sports|tnt sports|golf|racing|ufc|wwe|goal/i;
const LEAGUES = [
  ['NFL', /\bnfl\b/i], ['NBA', /\bnba\b/i], ['NHL', /\bnhl\b/i], ['MLB', /\bmlb\b/i], ['MLS', /\bmls\b/i], ['WNBA', /\bwnba\b/i],
  ['College sports', /\bncaa|college (football|basketball|baseball|hockey|softball)/i], ['UFC', /\bufc\b/i], ['WWE', /\bwwe\b/i], ['Boxing', /boxing|fight night/i],
  ['Formula 1', /formula 1|\bf1\b|grand prix/i], ['NASCAR', /nascar/i], ['IndyCar', /indycar/i], ['MotoGP', /motogp/i],
  ['Premier League', /premier league|\bepl\b/i], ['Champions League', /champions league|\bucl\b/i], ['Europa League', /europa league/i],
  ['La Liga', /la ?liga/i], ['Serie A', /serie a\b/i], ['Bundesliga', /bundesliga/i], ['Ligue 1', /ligue 1/i], ['FA Cup', /fa cup/i],
  ['World Cup', /world cup/i], ['Tennis', /tennis|\batp\b|\bwta\b|wimbledon|open championship/i], ['Golf', /golf|\bpga\b|masters/i],
  ['Cricket', /cricket|\bipl\b|test match|t20/i], ['Rugby', /rugby/i], ['Darts', /darts/i], ['Snooker', /snooker/i], ['Cycling', /cycling|tour de france/i],
];
const GENERIC = /^(sports?|sport event|sports event|live|live sport|football|soccer|other)$/i;
const obj = (b) => (b && typeof b === 'object' && !Array.isArray(b) ? b : {}); // (a body of null, a number or a list)

module.exports = function routesP3({ route, requireProfile, requireAdmin, readJSON, HttpError, serveFile, catalog: cat, epg, lists, overrides, hub, settings, progOut, guideOut = (prof, it, l) => l.map((x) => progOut(x, it)), chanShift, scheduleRebuild, nowCache, kinds = new Kinds(), region = () => 'US', profiles = () => [], games: gamesIdx = () => null }) {
  const pushCatalog = () => { const c = cat(); c.metaChanged(true); nowCache.clear(); hub.toAll('catalog', { version: c.version }); };
  const isChan = (it) => it && (it.t === 'live' || it.t === 'radio');
  const listName = (id) => { const l = lists.all().find((x) => x.id === id); return l ? l.name : ''; };

  // ------------------------------------------------------------ Admin → Channels
  const view = (it) => ({
    k: it.k, t: it.t, n: it.n, n0: it._o ? it._o.n : it.n, num: it.num || 0, g: it.g, g0: it._o ? it._o.g : it.g, logo: it.logo || '', logo0: it._o ? it._o.logo || '' : it.logo || '',
    so: it.so || 0, src: it.src || '', epg: it.epg || '', eo: it.eo || '', off: it.eoff || 0, ov: !!overrides.get(it.k), locked: overrides.isLocked(it), tvgId: it.tvgId || '',
  });
  const hiddenView = (k, o) => ({ k, t: o.t || 'live', n: o.n || o.n0 || k, n0: o.n0 || '', num: o.num || 0, g: o.g || o.g0 || '', g0: o.g0 || '', logo: o.logo || '', so: o.so || 0, src: '', epg: '', eo: o.eo || '', off: o.off || 0, ov: true, hidden: true, locked: false });

  /**
   * Every channel in its order, with its name as it's searched, and the categories by name: worked out once for each
   * catalogue and edit (3.2.0: for every letter typed, 33,000 names were put in search's form and as many sorted, a tenth
   * of a second or two each time, with everybody else's requests waiting). Let go of after two quiet minutes: it holds
   * the channels, so a catalogue that has been replaced stayed in memory beside the new one.
   */
  let chans = null, chansT = null;
  const chanList = (c) => {
    clearTimeout(chansT);
    chansT = setTimeout(() => { chans = null; }, 120e3);
    if (chansT.unref) chansT.unref();
    if (chans && chans.items.deref() === c.items && chans.v === c.version) return chans;
    const groups = new Map(), l = [];
    for (const it of c.items) if (isChan(it)) { groups.set(it.g, (groups.get(it.g) || 0) + 1); l.push({ it, n: normName(it.n), n0: it._o ? normName(it._o.n) : '' }); }
    l.sort((a, b) => (a.it.so || a.it.num || 0) - (b.it.so || b.it.num || 0));
    chans = { items: new WeakRef(c.items), v: c.version, l, groups: [...groups.entries()].map(([name, n]) => ({ name, n })).sort((a, b) => a.name.localeCompare(b.name)) };
    return chans;
  };
  route('GET', '/api/admin/channels', (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const c = cat();
    const nq = normName(String(q.get('q') || ''));
    const list = String(q.get('list') || ''), g = String(q.get('g') || ''), type = String(q.get('type') || '');
    const show = String(q.get('show') || ''); // '' | 'changed' | 'hidden' | 'locked' | 'noguide'
    const from = Math.max(0, Number(q.get('from')) || 0), n = Math.min(500, Math.max(1, Number(q.get('n')) || 200));
    const known = chanList(c), all = [];
    for (const { it, n: nm, n0 } of known.l) {
      if (type && it.t !== type) continue;
      if (list && it.src !== list && !(it.alts || []).some((a) => a.l === list)) continue;
      if (g && it.g !== g) continue;
      if (nq && !nm.includes(nq) && !(n0 && n0.includes(nq)) && String(it.num) !== nq) continue;
      if (show === 'changed' && !overrides.get(it.k)) continue;
      if (show === 'locked' && !overrides.isLocked(it)) continue;
      if (show === 'noguide' && it.epg) continue;
      if (show === 'hidden') continue;
      all.push(it);
    }
    // (3.0.9: only the page asked for is written out: all 33,000 channels were, to send 200.)
    let out = all, page = (l) => l.map(view);
    if (show === 'hidden' || show === 'changed' || (!list && !show)) {
      const hidden = Object.entries(overrides.d.ch).filter(([, o]) => o.hide).map(([k, o]) => hiddenView(k, o))
        .filter((h) => (!g || h.g === g) && (!type || h.t === type) && (!nq || normName(h.n).includes(nq) || normName(h.n0).includes(nq) || (h.num && String(h.num) === nq))); // (by number too, as for the shown ones)
      out = show === 'hidden' ? hidden : out.concat(show === 'changed' ? hidden : []);
      const isHidden = new Set(hidden);
      page = (l) => l.map((o) => (isHidden.has(o) ? o : view(o)));
    }
    const items = page(out.slice(from, from + n));
    for (const o of items) o.srcName = listName(o.src);
    return {
      total: out.length, items,
      groups: known.groups.map((x) => ({ name: x.name, n: x.n, locked: overrides.lockGroups.has(groupKey(x.name)) })),
      lists: lists.all().map((l) => ({ id: l.id, name: l.name })), hasPin: overrides.hasPin, placeholders: overrides.placeholders,
      changed: Object.keys(overrides.d.ch).length,
    };
  });

  /**
   * Who sees a channel, and what keeps it from the others (3.2.0: "it's gone from her Live TV" was guessing at languages, age
   * limits and blocked categories, a profile at a time). Each limit is tried alone against the profile's own filter, so
   * what's said here is what Live TV does.
   */
  const FREE = { langs: [], unknownLang: true, kids: false, admin: false };
  const LIMITS = {
    lang: (p) => ({ langs: p.langs, unknownLang: p.unknownLang }),
    type: (p) => ({ restrictions: { types: (p.restrictions || {}).types } }),
    blocked: (p) => ({ restrictions: { blockedGroups: (p.restrictions || {}).blockedGroups } }),
    adult: (p) => ({ admin: p.admin, restrictions: { adult: (p.restrictions || {}).adult, adultOff: (p.restrictions || {}).adultOff } }),
    age: (p) => ({ kids: p.kids, restrictions: { maxCert: (p.restrictions || {}).maxCert } }),
  };
  const whyNot = (c, p, it) => Object.keys(LIMITS).filter((w) => {
    const only = LIMITS[w](p);
    return !c.filterFor({ ...FREE, ...only, restrictions: { adult: true, ...(only.restrictions || {}) } }).test(it);
  });
  route('GET', '/api/admin/channels/:k/who', (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const c = cat(), it = c.get(p.k);
    if (!it || !isChan(it)) throw new HttpError(404, 'That channel isn’t in the catalogue any more.');
    return {
      lg: it.lg || [], copies: 1 + (it.alts || []).length, lists: [...new Set([it.src, ...(it.alts || []).map((a) => a.l)])].filter(Boolean).map(listName).filter(Boolean),
      // (What each person may watch is the admin's to know: a manager gets the channel, not who it's kept from.)
      who: !(ctx.profile || {}).admin ? [] : profiles().map((x) => { const sees = !!c.visible(x, it.k); return { name: x.name, avatar: x.avatar, sees, why: sees ? [] : whyNot(c, x, it) }; }),
    };
  });

  /** Changes one channel now, without rebuilding the catalogue (hiding drops it; showing it again needs a rebuild). */
  // drop: a Set to collect hidden channels in, for the caller to take out of the catalogue in one pass (bulk hide:
  // filtering all ~100,000 items once per channel blocked the server for seconds for a few thousand channels).
  function change(k, patch, drop) {
    chans = null; // (its name, number or category may be another)
    const c = cat();
    const it = c.get(k);
    const orig = it ? { n0: it._o ? it._o.n : it.n, t: it.t, g0: it._o ? it._o.g : it.g } : null;
    if ('num' in patch && !('so' in patch)) patch.so = null; // a new number puts it in that place
    const was = overrides.get(k);
    const o = overrides.set(k, patch, orig);
    let relink = false, rebuild = false;
    if (it && isChan(it)) {
      if (o && o.hide) { if (drop) drop.add(it); else c.items = c.items.filter((x) => x !== it); c.byKey.delete(k); Overrides.restore(it); }
      else if (o) { relink = (it.eo || '') !== (o.eo || ''); Overrides.applyTo(it, o); }
      else { relink = !!it.eo; Overrides.restore(it); }
    } else if (was && was.hide && !(o && o.hide)) rebuild = true;
    if (relink) c.epgChanged();
    return { o, rebuild };
  }
  const finish = (rebuild) => { if (rebuild) scheduleRebuild(300); else pushCatalog(); };

  route('PUT', '/api/admin/channels/:k', async (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const b = obj(await readJSON(req));
    const patch = {};
    for (const f of ['n', 'logo', 'num', 'g', 'so', 'hide', 'eo', 'off']) if (f in b) patch[f] = b[f];
    if ('lock' in b) { if (!ctx.profile.admin) throw new HttpError(403, 'Only the admin can lock or unlock channels.'); overrides.lock('key', p.k, !!b.lock); }
    const r = change(p.k, patch);
    finish(r.rebuild);
    const it = cat().get(p.k);
    return it ? view(it) : r.o ? hiddenView(p.k, r.o) : { k: p.k };
  });
  route('DELETE', '/api/admin/channels/:k', (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const was = overrides.get(p.k);
    const it = cat().get(p.k);
    overrides.reset(p.k);
    if (it) { const relink = !!it.eo; Overrides.restore(it); if (relink) cat().epgChanged(); }
    finish(!!(was && was.hide));
    const now = cat().get(p.k);
    return now ? view(now) : { k: p.k, gone: true };
  });

  route('POST', '/api/admin/channels/bulk', async (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const b = obj(await readJSON(req));
    const keys = (Array.isArray(b.keys) ? b.keys : []).map(String).slice(0, 5000);
    if ((b.action === 'lock' || b.action === 'unlock') && !ctx.profile.admin) throw new HttpError(403, 'Only the admin can lock or unlock channels.');
    let rebuild = false, relink = false;
    const c = cat();
    if (b.action === 'renumber') {
      let n = Math.max(1, Math.floor(Number(b.from) || 1));
      const sorted = keys.map((k) => c.get(k)).filter(isChan).sort((x, y) => (x.so || x.num || 0) - (y.so || y.num || 0));
      for (const it of sorted) rebuild = change(it.k, { num: n++ }).rebuild || rebuild;
    } else if (b.action === 'order') {
      // A category's new order: its channels take its own numbers (as sort places) in this order, so the order also
      // holds in "All channels" without changing anyone's channel number.
      const its = keys.map((k) => c.get(k)).filter(isChan);
      const places = its.map((it) => it.so || it.num || 0).sort((x, y) => x - y);
      for (let i = 1; i < places.length; i++) if (places[i] <= places[i - 1]) places[i] = places[i - 1] + 0.001;
      its.forEach((it, i) => change(it.k, { so: places[i] === it.num ? null : places[i] }));
    } else {
      const drop = new Set();
      for (const k of keys) {
        if (b.action === 'hide') rebuild = change(k, { hide: true }, drop).rebuild || rebuild;
        else if (b.action === 'unhide') rebuild = change(k, { hide: false }).rebuild || rebuild;
        else if (b.action === 'move') rebuild = change(k, { g: String(b.g || '').trim() || null }).rebuild || rebuild;
        else if (b.action === 'lock' || b.action === 'unlock') overrides.lock('key', k, b.action === 'lock');
        else if (b.action === 'reset') { const was = overrides.get(k); const it = c.get(k); overrides.reset(k); if (it) { if (it.eo) relink = true; Overrides.restore(it); } if (was && was.hide) rebuild = true; }
        else throw new HttpError(400, 'Unknown action');
      }
      if (drop.size) c.items = c.items.filter((x) => !drop.has(x));
    }
    if (relink) c.epgChanged(); // (reset guide links: linked again once, not once per channel)
    finish(rebuild);
    return { ok: true, rebuild };
  });

  route('POST', '/api/admin/channels/logo', async (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const b = obj(await readJSON(req));
    const name = overrides.saveLogo(b.data);
    return { logo: '/api/channel-logo/' + name };
  });
  route('GET', '/api/channel-logo/:name', (req, res, p) => {
    const f = overrides.logoPath(p.name);
    if (!f) throw new HttpError(404, 'Not found');
    serveFile(req, res, f, { cache: 'private, max-age=604800' });
  }, 'site');

  // ------------------------------------------------------------ guide matching and offsets
  const peek = (cid, offH) => {
    const sh = (Number(offH) || 0) * 3600e3, now = Date.now();
    return epg.range(cid, now - sh - 1, now - sh + 6 * 3600e3).slice(0, 4).map((x) => ({ s: x.s + sh, e: x.e + sh, t: x.t }));
  };
  route('GET', '/api/admin/guide-channels', (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const qs = String(q.get('q') || '').trim();
    const hits = epg.search(qs, 60, (id) => epg.has(id));
    return hits.map((h) => ({ id: h.id, name: h.name, icon: h.icon, peek: peek(h.id, Number(q.get('off')) || 0) }));
  });
  route('GET', '/api/admin/guide-peek', (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    return { id: String(q.get('id') || ''), peek: peek(String(q.get('id') || ''), Number(q.get('off')) || 0) };
  });
  route('GET', '/api/admin/guide-offsets', (req, res, p, q, ctx) => { requireAdmin(ctx); return { offsets: overrides.d.guideOffsets, placeholders: overrides.placeholders }; });
  route('PUT', '/api/admin/guides/:id/offset', async (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const b = obj(await readJSON(req));
    const h = overrides.setGuideOffset(p.id, b.hours);
    nowCache.clear();
    epg.setOffsets(overrides.d.guideOffsets).then(() => { nowCache.clear(); laterCache.clear(); hub.toAll('catalog', { version: cat().version }); }).catch(() => {});
    return { hours: h };
  });
  route('PUT', '/api/admin/epg-placeholders', async (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const b = obj(await readJSON(req));
    overrides.setPlaceholders(b.on !== false);
    hub.toAll('settings', { epgPlaceholders: overrides.placeholders });
    pushCatalog();
    return { on: overrides.placeholders };
  });

  // ------------------------------------------------------------ parental locks
  route('GET', '/api/admin/locks', (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const c = cat();
    return {
      hasPin: overrides.hasPin, groups: overrides.d.locks.groups,
      keys: overrides.d.locks.keys.map((k) => { const it = c.get(k); return { k, t: it ? it.t : '', n: it ? it.n : (overrides.get(k) || {}).n0 || k }; }),
    };
  });
  route('POST', '/api/admin/locks/toggle', async (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const b = obj(await readJSON(req));
    if (b.kind !== 'group' && b.kind !== 'key') throw new HttpError(400, 'Unknown lock');
    overrides.lock(b.kind, String(b.value || ''), !!b.on);
    pushCatalog();
    return { ok: true, groups: overrides.d.locks.groups, keys: overrides.d.locks.keys };
  });
  route('PUT', '/api/admin/parental-pin', async (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const b = obj(await readJSON(req));
    overrides.setPin(b.pin === '' || b.pin === null ? null : String(b.pin));
    hub.toAll('settings', { parentalPin: overrides.hasPin });
    return { hasPin: overrides.hasPin };
  });

  route('GET', '/api/parental', (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    return { pin: overrides.hasPin, locks: overrides.hasLocks, until: prof.kids ? 0 : overrides.unlockedUntil(ctx.sess.id, prof.id), now: Date.now(), kids: !!prof.kids };
  });
  route('POST', '/api/parental/unlock', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    const b = obj(await readJSON(req));
    await overrides.unlockAhead(ctx.sess.id, prof, b.pin);
    // (now: the server's clock, so a device whose own clock is off can still tell when the unlock ends.)
    return { until: overrides.unlock(ctx.sess.id, prof, b.pin), now: Date.now() };
  });
  route('POST', '/api/parental/lock', (req, res, p, q, ctx) => { requireProfile(ctx); overrides.relock(ctx.sess.id); return { ok: true }; });
  /** Once unlocked: the locked items' addresses and listings (they were left out of the catalogue). */
  route('GET', '/api/parental/items', (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    if (!overrides.allowed(ctx)) throw new HttpError(423, 'Enter the parental PIN first.');
    const c = cat();
    const f = c.filterFor(prof);
    const now = Date.now();
    const items = [], guide = {};
    for (const k of String(q.get('keys') || '').split(',').slice(0, 2000)) {
      const it = c.get(k);
      if (!it || !overrides.isLocked(it, (x) => c.get(x)) || !f.test(it.t === 'episode' ? (c.get(it.sk) || it) : it)) continue;
      items.push(Catalog.compact(it));
      // (In the guide's own times, as /api/epg/now: a channel shown some hours shifted had the wrong hours' listings.)
      const sh = chanShift(it);
      if (it.epg) { const l = epg.range(it.epg, now - 3 * 3600e3 - sh, now + 8 * 3600e3 - sh); if (l.length) guide[k] = guideOut(prof, it, l); }
    }
    return { items, guide, until: overrides.unlockedUntil(ctx.sess.id, ctx.profile && ctx.profile.id), now: Date.now() };
  });

  // ------------------------------------------------------------ On later
  // (sportChan: the channel's category or name says sport — SPORT_GRP — for programmes without categories.)
  // (3.2.0: most guides say nothing of a programme's kind: worked out then, lib/tvkinds.js. Of sport, the games themselves.)
  const kindOf = (x, sportChan, it) => {
    const cats = x.c && x.c.length ? [].concat(x.c).join(' | ') : '';
    if (cats) {
      if (SPORT_CAT.test(cats)) return 'sport';
      if (FILM_CAT.test(cats) || /movie|film/i.test(cats)) return 'film';
      if (KIDS_CAT.test(cats)) return 'kids';
      if (NEWS_CAT.test(cats)) return 'news';
      return '';
    }
    const kn = kinds.of(x, it).kn;
    if (kn === 'sport') return gameOf(x.t) ? 'sport' : '';
    if (!kn && sportChan && /\bvs?\.?\b|\blive\b|grand prix|match|final|derby|fight/i.test(x.t)) return gameOf(x.t) ? 'sport' : '';
    if (kn === 'film' || kn === 'news' || kn === 'kids') return kn;
    return '';
  };
  const leagueOf = (x, ch) => {
    const hay = [x.t, x.st || '', ...[].concat(x.c || []), ch || ''].join(' | '); // (ch: an event channel's name, "NCAAF 21")
    for (const [name, re] of LEAGUES) if (re.test(hay)) return name;
    const specific = [].concat(x.c || []).find((c) => SPORT_CAT.test(c) && !GENERIC.test(c.trim()));
    if (specific) return specific.trim().replace(/^sports?\s*[-:]\s*/i, '');
    const pre = /^([A-Z][\w .'&]{2,30}?)\s*[:–-]\s/.exec(x.t);
    if (pre && !/^live$/i.test(pre[1])) return pre[1].trim();
    return 'More sports';
  };
  const laterCache = new Map(), laterMaking = new Map();
  route('GET', '/api/onlater', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    const c = cat();
    const f = c.filterFor(prof);
    const hours = Math.max(1, Math.min(72, Number(q.get('h')) || 48));
    const want = new Set(String(q.get('kinds') || 'sport,film').split(',').filter((x) => ['sport', 'film', 'news', 'kids'].includes(x)));
    // (now=1: what has started and is still on, too. Live TV's first page.)
    const on = q.get('now') === '1';
    const ck = c.version + f.sig + hours + [...want].join() + (on ? '|now' : '') + region() + ((gamesIdx() || {}).version || 0);
    // (min: only those people would want to know about, by w, and no game shown again. Home's row and Live TV's first page.)
    const min = Number(q.get('min')) || 0, some = (v) => (min ? { at: v.at, items: v.items.filter((x) => x.w >= min && !x.rr) } : v);
    const hit = laterCache.get(ck);
    if (hit && Date.now() - hit.t < 5 * 60e3) return some(hit.v);
    // (3.0.9: made a little at a time, once for everyone asking: two days of 9,000 guide channels held the server up
    // for half a second or more in one go, for each set of profile limits, every five minutes.)
    let making = laterMaking.get(ck);
    if (!making) { making = later(c, f, hours, want, on, ck, !!prof.kids).finally(() => laterMaking.delete(ck)); laterMaking.set(ck, making); }
    return min ? some(await making) : making;
  });
  async function later(c, f, hours, want, on, ck, child) {
    await kinds.films(c.items, String(c.version).split('.')[0], Catalog.fameOf).catch(() => {});
    const reg = region();
    const now = Date.now(), until = now + hours * 3600e3;
    const seen = new Map();
    const out = [];
    // (Each guide channel's matching programmes worked out once, however many channels share its listings, and each
    // title's name key once: this went through every programme of every channel for two days on each request.)
    const memo = new Map(), nameKey = new Map(), idx = gamesIdx();
    let breath = Date.now();
    for (const it of c.items) {
      if (Date.now() - breath > 20) { await turns.next(); breath = Date.now(); }
      if (it.t !== 'live' || !it.epg || !f.test(it)) continue;
      if (overrides.hasLocks && overrides.isLocked(it)) continue;
      const sh = chanShift(it);
      const sportChan = SPORT_GRP.test(it.g + ' ' + it.n);
      const cc = kinds.channel(it), fm = (chanfame.of(it) || { fm: 0 }).fm;
      const mk = it.epg + '|' + sh + '|' + (sportChan ? 1 : 0) + (cc.sport ? 's' : '') + (cc.movies ? 'm' : '') + (cc.news ? 'n' : '') + (cc.kids ? 'k' : '');
      let found = memo.get(mk);
      if (!found) {
        found = [];
        const progs = epg.range(it.epg, now - sh, until - sh);
        // (A guide that marks what's live — "Live: College Football" — says of the games it doesn't mark that they're old ones.)
        const marks = !it.rn && Follow.marksLive(progs);
        for (const x of progs) {
          const s = x.s + sh;
          if (on ? x.e + sh <= now + 3 * 60e3 : s < now - 60e3) continue; // (started already: that's "on now")
          const kind = kindOf(x, sportChan, it);
          if (!kind || !want.has(kind)) continue;
          // (A child: not what they couldn't open here. A cartoon for grown-ups, on a children's channel after midnight.)
          if (child) { const it2 = kinds.titleOf(x); if (it2 && !f.test(it2)) continue; }
          // (3.0.10: a match by its two teams, starting within half an hour: "Arsenal v Chelsea", "Live: Arsenal v Chelsea"
          // and "Premier League: Arsenal v Chelsea" at five to eight were three matches in the list.)
          // (3.4.0: by the index's, which knows who plays in "Live: NBA Basketball": two of those at seven were one.)
          const gk = kind === 'sport' && idx ? idx.pairOf(x) : '', gn = gk || kind !== 'sport' || !idx ? '' : idx.nameOf(x);
          let nk = gk ? '~' + gk : gn ? normName(gn) : nameKey.get(x.t);
          if (nk === undefined) { const tm = Follow.teamsOf(x.t).map((t) => Follow.teamCanon(Follow.nk(t))); nk = tm.length === 2 && tm[0] && tm[1] ? '~' + tm.sort().join('~') : normName(x.t); nameKey.set(x.t, nk); }
          const lv = kind !== 'sport' ? 0 : LIVE.test(x.t) || it.rn ? 1 : marks ? -1 : 0;
          const film = kind === 'film' && kinds.filmOf(x); // ("The Lost Harbour" and "The Lost Harbour (1999)" at eight are one)
          found.push({ x, s, kind, lv, dk: kind === 'sport' && nk[0] === '~' ? nk : (film ? film.k : nk) + '|' + s });
        }
        memo.set(mk, found);
      }
      for (const fe of found) {
        // The same match or film on several channels: once, on the first (favourite channels come first on devices).
        const game = fe.dk[0] === '~' && fe.dk.indexOf('|') < 0, at = Math.floor(fe.s / 1800e3);
        const near = game ? [at, at - 1, at + 1].map((h) => seen.get(fe.dk + '|' + h)).find((o) => o && Math.abs(o.s - fe.s) <= 1800e3) : null;
        const prev = game ? near : seen.get(fe.dk);
        if (prev) {
          prev.also = (prev.also || 0) + 1;
          if (!prev.ks) prev.ks = [];
          // (3.2.0: on the channel people know best, not the first in the lists; the others after it.)
          if (fm > prev.fm) { prev.ks.unshift(prev.k); prev.k = it.k; prev.it = it; prev.fm = fm; prev.sh = sh; prev.s = fe.s; prev.fe = fe; if (prev.ks.length > 6) prev.ks.length = 6; } else if (prev.ks.length < 6) prev.ks.push(it.k);
          continue;
        }
        // (What's sent is made below, only for the ones kept.)
        const o = { k: it.k, s: fe.s, sh, fe, fm, it };
        seen.set(game ? fe.dk + '|' + at : fe.dk, o);
        out.push(o);
      }
      // (Not stopped at the first 3,000 found: those were the first channels' in the catalogue's order, so channels
      // further down — whole countries' sport — never showed, however soon their programmes were. Sorted below and
      // the soonest kept; this only guards against a runaway guide.)
      if (out.length > 60000) break;
    }
    // How much people would want to know (w, 0–100): a film by how well known it is, a game by its competition, and
    // both by the channel. Too many: the best of them, in the order they start.
    // (The same two teams again an hour or more later is that game shown again: the one that's live, else the first, is it.)
    const games = new Map();
    for (const o of out) if (o.fe.kind === 'sport' && o.fe.dk[0] === '~' && o.fe.dk.indexOf('|') < 0) { const g = games.get(o.fe.dk), v = o.fe.lv * 1e15 - o.s; if (!g || v > g.v) games.set(o.fe.dk, { o, v }); }
    for (const o of out) {
      const x = o.fe.x, kind = o.fe.kind, many = Math.min(6, (o.also || 0) * 0.5);
      if (kind === 'film') { o.m = kinds.filmOf(x); o.w = (o.m ? Catalog.fameOf(o.m) * 1.3 : 4) + o.fm * 0.5 + many; }
      else if (kind === 'sport') { const g = gameOf(x.t, x.c); o.lg = leagueOf(x, o.it.rn ? o.it.n : ''); o.w = g ? gameWeight([x.t, x.st || '', ...[].concat(x.c || []), o.fm ? '' : o.it.n].join(' '), reg) + (g === 2 ? 8 : 0) + o.fm * 0.6 + many + (o.fe.lv > 0 ? 12 : 0) : 2; if (!o.fe.lv && o.fm < 25) o.w *= 0.75; /* (a channel few know, and nothing says it's live) */ const one = games.get(o.fe.dk); o.rr = idx && idx.knows(x) ? idx.repeat(x, o.s) : o.fe.lv < 0 || (one && one.o !== o); if (o.rr) o.w *= 0.4; }
      else o.w = o.fm;
      o.w = Math.min(100, Math.round(o.w));
    }
    if (out.length > 1500) { out.sort((a, b) => b.w - a.w); out.length = 1500; }
    out.sort((a, b) => a.s - b.s || b.w - a.w);
    const items = out.map(({ k, s, sh, fe, also, ks, w, m, lg, rr }) => {
      const x = fe.x, kind = fe.kind;
      const o = { k, s, e: x.e + sh, t: x.t, kind, w };
      if (m) o.m = m.k;
      // (What it says of a game that matters: where, who. The rest of what's told of a programme comes when it's opened.)
      if (x.d && kind === 'sport' && w >= 35) o.d = x.d.length > 90 ? x.d.slice(0, 90) + '…' : x.d;
      if (x.st) o.st = x.st;
      if (x.ep) o.ep = x.ep;
      if (x.c) o.c = x.c;
      if (x.n) o.n = 1;
      if (kind === 'sport') { o.lg = lg; const tt = (idx && idx.nameOf(x)) || tidyGame(x.t); if (tt !== x.t) o.tt = tt; if (fe.lv > 0) o.lv = 1; if (rr) o.rr = 1; }
      if (also) { o.also = also; if (w >= 15) o.ks = ks; }
      return o;
    });
    const v = { at: now, items };
    laterCache.set(ck, { t: Date.now(), v });
    while (laterCache.size > 20) laterCache.delete(laterCache.keys().next().value);
    return v;
  }
};
