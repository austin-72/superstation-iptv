'use strict';
/**
 * Children's profiles, for a parent (3.2.0): the "Children" page and "On children's profiles" in a title's menu
 * (web/js/family.js). The admin's alone. Registered from server.js at // [routes:p16].
 *
 *   GET  /api/admin/children            each child: watched today and lately (by title, how much), and what to look out for
 *   GET  /api/admin/children/title?k=   one title: { pick, on: 'all' | 'some' | 'none' } — what was chosen, and whether it's there now
 *   POST /api/admin/children/askpin     { id } — a device a child is on asks for the grown-ups' PINs again
 *   POST /api/admin/children/pick       { k, pick: 'yes' | 'no' | '' } — always, never, or as it's worked out (lib/forkids.js)
 *
 * deps: { hub, route, requireAdmin, readJSON, HttpError, catalog(), overrides, accounts, userdata, settings(), pushCatalog() }
 */
const { PREFS } = require('./userdata');

// A kids profile's simple pages (web/js/kidshome.js): Settings → Look turns them on or off. null: on, unless the age limit
// is for teenagers.
if (!('kidSimple' in PREFS)) PREFS.kidSimple = null;

module.exports = function p16(deps) {
  const { route, requireAdmin, readJSON, HttpError, overrides, accounts } = deps;
  const cat = () => deps.catalog();
  const kids = () => accounts.profiles.filter((x) => x.kids);
  const pic = (it) => (it.t !== 'live' && it.poster) || it.logo || '';
  const small = (it) => ({ k: it.k, n: it.n, t: it.t, i: pic(it), y: it.y || undefined });
  const titleOf = (b) => { const it = cat().get(String(b || '')); if (!it) throw new HttpError(404, 'That isn’t in the catalogue any more.'); return (it.t === 'episode' && it.sk && cat().get(it.sk)) || it; };
  const seen = (it) => { const l = kids(), n = l.filter((p) => cat().visible(p, it.k)).length; return !n ? 'none' : n === l.length ? 'all' : 'some'; };

  /** What a child watched in the last two weeks, by film or series, the most recent first. */
  const watched = (prof) => {
    const by = new Map(), since = Date.now() - 14 * 86400e3;
    let today = 0;
    const day = new Date(); day.setHours(0, 0, 0, 0);
    for (const h of (deps.userdata.of(prof.id).data || {}).history || []) {
      if (!h || h.at < since) continue;
      if (h.at >= day.getTime()) today += h.s || 0;
      const k = h.sk || h.k, had = by.get(k);
      if (had) { had.s += h.s || 0; had.n++; continue; }
      const it = cat().get(k), one = it && h.sk ? cat().get(h.k) : null;
      by.set(k, { it, k, at: h.at, s: h.s || 0, n: 1, ep: one && one.t === 'episode' ? { s: one.s, e: one.e } : null });
    }
    const list = [...by.values()].filter((x) => x.it).slice(0, 40).map((x) => ({ ...small(x.it), at: x.at, s: x.s, times: x.n, ep: x.ep || undefined, on: !!cat().visible(prof, x.it.k), pick: overrides.kidPick(x.it) }));
    return { today, list };
  };

  /** What it has on just now, and where (3.4.0). */
  const onNow = (prof) => {
    const out = [];
    for (const c of (deps.hub ? deps.hub.conns : [])) {
      if (c.pid !== prof.id || !c.playing || c.playing.idle) continue;
      const it = cat().get(c.playing.k), t = it && it.t === 'episode' && it.sk ? cat().get(it.sk) || it : it;
      if (!out.some((x) => x.k === c.playing.k && x.on === c.deviceName)) out.push({ k: c.playing.k, n: t ? t.n : c.playing.n || '', on: c.deviceName || '' });
    }
    return out.slice(0, 4);
  };

  route('GET', '/api/admin/children', (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const S = deps.settings();
    const chosen = (f) => ((overrides.d.kids || {})[f] || []).map((x) => { const it = cat().get(x.k); return it ? small(it) : { k: x.k, n: x.n, gone: true }; }).reverse();
    return {
      children: kids().map((x) => ({ id: x.id, name: x.name, avatar: x.avatar, pin: !!(x.pin && x.pin.hash), restrictions: x.restrictions || {}, now: onNow(x), ...watched(x) })),
      yes: chosen('yes'), no: chosen('no'),
      // (Ways around it that are easy to overlook: a grown-up's profile with no PIN is one press away.)
      open: kids().length ? accounts.profiles.filter((x) => !x.kids && !(x.pin && x.pin.hash)).map((x) => x.name) : [],
      guest: kids().length > 0 && S.guestProfile === true && !S.guestKids, // (3.4.0: and the Guest, who has no PIN either, and no screen time)
      kept: accounts.pinsKeptByKids ? accounts.pinsKeptByKids() : [],
      anyoneAdds: !S.adminOnlyProfiles,
    };
  });
  route('POST', '/api/admin/children/askpin', async (req, res, p, q, ctx) => { requireAdmin(ctx); accounts.forgetPins(String(((await readJSON(req)) || {}).id || '')); return { ok: true }; });
  route('GET', '/api/admin/children/title', (req, res, p, q, ctx) => { requireAdmin(ctx); const it = titleOf(q.get('k')); return { pick: overrides.kidPick(it), on: seen(it), kids: kids().length }; });
  route('POST', '/api/admin/children/pick', async (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const b = (await readJSON(req)) || {};
    const pick = b.pick === 'yes' || b.pick === 'no' ? b.pick : '';
    // (One that has left the catalogue since: only its place in the list can go.)
    const it = !pick && !cat().get(String(b.k || '')) ? { k: String(b.k || '') } : titleOf(b.k);
    if (pick === 'yes' && it.adult) throw new HttpError(400, 'Adult (18+) titles are never on children’s profiles.');
    overrides.setKidPick(it, pick);
    deps.pushCatalog();
    return { pick: overrides.kidPick(it), on: it.t ? seen(it) : 'none', kids: kids().length };
  });
};
