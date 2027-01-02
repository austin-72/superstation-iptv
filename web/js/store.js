/* The profile's data and the catalogue, kept in sync with the server. */
'use strict';

V.TYPE_NAMES = { live: V.t('Live TV'), radio: V.t('Radio'), movie: V.t('Movie'), show: V.t('Series'), episode: V.t('Episode'), catchup: V.t('Catch-up') };
/** "3 movies", "1 channel" — how many of one type. (3.0.10: Admin's categories said "3 movie" and "4 live tv".) */
V.typeCount = function (t, n) { return t === 'movie' ? V.plural(n, 'movie') : t === 'show' ? V.plural(n, 'series', 'series') : t === 'episode' ? V.plural(n, 'episode') : t === 'live' ? V.plural(n, 'channel') : t === 'radio' ? V.plural(n, 'station') : n + ' ' + t; };
V.entry = function (k) { return (S.byKey && S.byKey.get(k)) || (S.extra && S.extra.get(k)) || null; };

// ---------------------------------------------------------------- catalogue
/**
 * The light catalogue (server: Catalog.liteItem): for TVs and games consoles — a PlayStation's browser runs out of
 * memory on a big full one and the page just dies — and for any device where loading the catalogue didn't finish
 * twice running (the page died partway: catLite, kept). About half the size, in small pieces, not kept on the device.
 */
V.liteCatalog = function () {
  var c = null;
  try { c = V.ls.get('catLite'); } catch (e) {}
  if (c === '1') return true;
  if (c === '0') return false; // (turned off on this device: Settings → Look)
  return !!(V.lite && V.lite());
};
// (Loading started and never finished, twice running: from then on the light one.)
function loadStarted() {
  if (S.catCounted) return; // (once a page load: switching profiles mid-load isn't a page that died)
  S.catCounted = true;
  try {
    var n = +(V.ls.get('catLoads') || 0);
    if (n >= 2 && V.ls.get('catLite') !== '1') { V.ls.set('catLite', '1'); S.catLiteNew = true; }
    V.ls.set('catLoads', String(n + 1));
  } catch (e) {}
}
function loadFinished() {
  try {
    V.ls.set('catLoads', '0');
    var ag = V.ls.get('again', null); // (which catalogue the next start asks for ahead: early.js)
    if (ag && !!ag.lite !== !!S.catLite) { ag.lite = S.catLite ? 1 : 0; V.ls.set('again', ag); }
  } catch (e) {}
}
/** Reads a light catalogue's shortened addresses ("~3~1234.mkv": table P) and category numbers (table SC). */
V.unpackCatalog = function (items, P, SC) {
  if (!items || (!P && !SC)) return;
  var un = function (s) {
    if (typeof s !== 'string' || s.charAt(0) !== '~') return s;
    var j = s.indexOf('~', 1), h = P && P[parseInt(s.slice(1, j), 36)];
    return h === undefined || h === null ? s : h + s.slice(j + 1);
  };
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (it.i) it.i = un(it.i);
    if (it.u) it.u = un(it.u);
    if (it.a) for (var a = 0; a < it.a.length; a++) it.a[a].u = un(it.a[a].u);
    if (it.sc && SC) for (var c = 0; c < it.sc.length; c++) if (typeof it.sc[c] === 'number') it.sc[c] = SC[it.sc[c]];
  }
};
/** Stream addresses for titles from the light catalogue (sent without them), fetched when one is played. */
V.fetchAddresses = function (keys) {
  return V.api('/api/addresses?keys=' + keys.map(encodeURIComponent).join(',')).then(function (r) {
    (r.items || []).forEach(function (x) { var it = V.entry(x.k); if (!it) return; if (x.lk) it.lk = 1; if (x.u) it.u = x.u; if (x.a) it.a = x.a; if (x.h) it.h = x.h; });
  });
};

/**
 * Titles this profile is in the middle of, asked for by name while the rest of a big catalogue is still on its way: what
 * Home's first rows, My List and an address opened straight on a title need. (3.0.10: a TV has the first 12,000 of
 * 106,000 when Home is drawn; Continue watching waited for all of it, half a minute and more — and the series in it never
 * came: their episodes are read from the series, once, at the start, and it wasn't there yet. A title's own page said
 * "Not found".) They're kept aside (S.extra) until the catalogue's own comes: takeWanted.
 */
V.wantItems = function (keys, asked) {
  if (!S.catalogLoading) return Promise.resolve(0);
  var token = S.catalogLoad;
  return (asked || V.askWanted(keys)).then(function (r) {
    if (!r || token !== S.catalogLoad || !S.catalogLoading) return 0;
    var items = r.items || [], n = 0;
    V.unpackCatalog(items, r.P, r.SC);
    items.forEach(function (it) {
      if (V.entry(it.k)) return;
      ['i', 'i2', 'bd'].forEach(function (f) { if (viaServer && it[f] && it[f].lastIndexOf('http:', 0) === 0) it[f] = '/api/img?u=' + encodeURIComponent(it[f]); });
      if (!S.wanted) { S.wanted = new Map(); S.wantedBy = S.profile && S.profile.id; }
      S.wanted.set(it.k, it); S.extra.set(it.k, it); n++;
    });
    return n;
  }).catch(function () { return 0; });
};
/** (The asking only: loadCatalog does it while the first page is on its way.) */
V.askWanted = function (keys) {
  var ask = [], seen = {};
  (keys || []).forEach(function (k) { if (k && typeof k === 'string' && !seen[k] && !/[,:]/.test(k) && !(S.items && S.items.length && V.entry(k))) { seen[k] = 1; ask.push(k); } });
  if (!ask.length) return Promise.resolve(null);
  return V.api('/api/addresses?whole=1' + (V.liteCatalog() ? '&lite=1' : '') + '&keys=' + ask.slice(0, 50).map(encodeURIComponent).join(',')).catch(function () { return null; });
};
/** The ones Home starts with, the last watched first: 50 at most, as many as are sent at once. */
V.homeKeys = function () {
  var d = S.data || {}, prog = d.progress || {}, out = [], m = /^#\/(?:title|channel)\/([^?/]+)/.exec(location.hash);
  if (m) { try { out.push(decodeURIComponent(m[1])); } catch (e) {} }
  Object.keys(prog).sort(function (a, b) { return prog[b].at - prog[a].at; }).slice(0, 20).forEach(function (k) { if (prog[k].sk) out.push(prog[k].sk); else out.push(k); });
  // (My List as it's shown, the last added first.)
  return out.concat((d.favs || []).slice(0, 14), (d.list || []).slice(-15).reverse(), Object.keys(d.newEps || {}).slice(0, 5));
};
function dropWanted() { if (S.wanted) S.wanted.forEach(function (w, k) { S.extra.delete(k); }); S.wanted = null; }
/** The catalogue's own copy of a title asked for ahead of it has come: it takes its place, with the episodes read meanwhile. */
function takeWanted(it) {
  var w = S.wanted.get(it.k);
  if (!w) return;
  if (w._eps && !it._eps) it._eps = w._eps;
  if (w._epsP && !it._epsP) { it._epsP = w._epsP; it._epsP.then(function () { it._epsP = null; if (w._eps && !it._eps) it._eps = w._eps; }, function () { it._epsP = null; }); }
  if (w.u && !it.u) { it.u = w.u; it.a = w.a; it.h = w.h; } // (its addresses, fetched ahead: V.fetchAddresses)
  S.wanted.delete(it.k); S.extra.delete(it.k);
}

/** A page the phone put away has its requests cut, and asking again while it's hidden only gets cut again: once it's looked at. */
function whenShown() {
  if (!document.hidden) return Promise.resolve();
  return new Promise(function (ok) {
    var on = function () { if (document.hidden) return; document.removeEventListener('visibilitychange', on); ok(); };
    document.addEventListener('visibilitychange', on);
  });
}
/** A moment for the page between two long steps of loading (a key press, the spinner): on a TV each takes a while. */
V.breath = function () { return new Promise(function (ok) { setTimeout(ok, 0); }); };
V.loadCatalog = function (force, tries, cuts) {
  var pid = S.profile.id;
  var cacheKey = 'catalog:' + pid;
  var cached = null;
  if (!tries) loadStarted();
  var lite = V.liteCatalog();
  S.catLite = lite;
  // (A newer load replaces this one: the pages still coming for this one stop.)
  var token = S.catalogLoad = (S.catalogLoad || 0) + 1;
  // (3.4.0: with all of it on screen here, what has changed since is asked for and put in where it is: changeCatalog. Each new
  // version, several a day, was all of it again on a TV or console — 5 MB, a hundred thousand titles to read, half a minute of
  // being slow — and on a phone the copy kept there read and sorted again, beside the one in use.)
  var t = S.catTag, here = !force && t && t.etag && t.pid === pid && t.lite === lite && t.items === S.items && S.itemsOf === pid && !S.catalogLoading ? { etag: t.etag, data: { here: true, version: S.catalogVersion, items: S.items } } : null;
  var start = here || force || lite ? Promise.resolve(null) : V.readCatalogCache(cacheKey);
  var tag = here ? here.etag : '', had = ''; // (the version of what's handed on below; and of the copy kept here)
  var asked = start.then(function (c) {
    if (here) {
      cached = here;
      return fetch('/api/catalog?' + (lite ? 'lite=1&' : '') + 'since=' + encodeURIComponent(here.etag), { headers: { 'If-None-Match': here.etag }, credentials: 'same-origin' });
    }
    cached = c;
    tag = had = (c && c.etag) || '';
    // (Nothing kept here: what Home begins with is asked for beside the catalogue's first page, not after it.)
    S.askedWanted = !c && V.askWanted ? V.askWanted(V.homeKeys()) : null;
    var h = {};
    if (c && c.etag) h['If-None-Match'] = c.etag;
    // With a copy here already, the server can send just what changed since.
    if (lite) {
      var url = '/api/catalog?lite=1', ask = function () { return fetch(url, { credentials: 'same-origin' }); }, ahead = V.askedAhead && V.askedAhead(url);
      return ahead ? ahead.then(function (r) { return r.ok ? r : ask(); }, ask) : ask();
    }
    return fetch('/api/catalog' + (c && c.etag && c.data && c.data.items ? '?since=' + encodeURIComponent(c.etag) : ''), { headers: h, credentials: 'same-origin' });
  });
  // (3.0.8: with nothing kept here — a TV or a phone on the lighter catalogue — one dropped request ended in "Failed to
  // fetch" and back at "Who's watching?". Asked again instead, a few times: after a cut, or a proxy's error page.)
  var askAgain = function (e) {
    if (navigator.onLine === false || (cuts || 0) >= 6) throw e;
    return new Promise(function (ok) { setTimeout(ok, 1500 * ((cuts || 0) + 1)); }).then(whenShown).then(function () { return V.loadCatalog(force, (tries || 0) + 1, (cuts || 0) + 1); });
  };
  var cut = function (e) { var err = new Error(navigator.onLine === false ? V.en('You’re offline.') : V.en('Can’t reach the server.')); err.offline = true; err.cause = e; return err; };
  // (3.0.10: with a copy here, what has changed since isn't waited for longer than two seconds — on a slow line it can be
  // megabytes, and the copy was there all along. It's put in when it has come: `late`.)
  var early = null;
  var copyFirst = start.then(function (c) { return new Promise(function (ok) { if (c && c.data) setTimeout(function () { early = c.data; ok(c.data); }, 2000); }); });
  var answer = asked.then(function (r) {
    if (r.status === 304 && cached) return cached.data;
    // Still being put together on the server (a huge catalogue after a change): the copy here meanwhile, or wait and
    // ask again.
    if (r.status === 503 && r.headers.get('Retry-After')) {
      if (cached && cached.data) { setTimeout(function () { V.emit('catalog-stale', {}); }, 15000); return cached.data; }
      if ((tries || 0) < 60) return new Promise(function (ok) { setTimeout(ok, 5000); }).then(function () { return V.loadCatalog(force, (tries || 0) + 1); });
    }
    // (The server failing — or a proxy in front of it answering 502 while it's down: the copy here, as when the
    // network is down, rather than no app at all.)
    if (!r.ok && r.status >= 500 && cached && cached.data) { S.offlineCatalog = true; return cached.data; }
    if (!r.ok) return V.catalogError(r).catch(function (e) { if (e.proxy) return askAgain(e); throw e; });
    var etag = r.headers.get('ETag');
    // (The connection dropping half-way through it is the network, like one that never got through.)
    return r.json().then(function (d) { return V.breath().then(function () { return d; }); }, function (e) { throw cut(e); }).then(function (data) {
      if (data.lite) V.unpackCatalog(data.items || data.set, data.P, data.SC);
      if (data.delta) {
        if (!cached || !cached.data) return V.loadCatalog(true);
        var d = data, of = tag, keep = function (now) { // (kept here: what changed, beside the copy it changes; else all of it)
          V.saveCatalogChange(cacheKey, of, etag, d).then(function (ok) { if (!ok && token === S.catalogLoad) V.saveCatalogCache(cacheKey, etag, now); });
        };
        if (here) {
          // (Another one meanwhile — the profile left, loaded anew: that one stays.)
          if (S.items !== here.data.items || token !== S.catalogLoad) return { here: true, version: S.catalogVersion, items: S.items };
          return V.changeCatalog(data).then(function () {
            data = { here: true, version: data.version, base: data.base, items: S.items };
            tag = etag;
            if (!lite && token === S.catalogLoad) keep({ version: data.version, base: data.base, items: data.items });
            return data;
          });
        }
        data = V.applyCatalogDelta(cached.data, data);
        tag = etag;
        keep(data);
        return data;
      } else if (data.pages > 1) {
        // A big catalogue comes in pages: start with the first (all the live channels and the first films), and
        // fetch the rest in the background. It's kept on this device once it's all here.
        // (3.0.10: with all of an older one here — the copy on this device, or what's on screen now — that stays until the
        // new one is whole: the first page is a small one now, and most titles were gone meanwhile. Not on a TV or a
        // console, which has no memory for two; nor when something was taken out for everyone.)
        var old = lite || S.catMust ? null : cached && cached.data ? cached.data : S.items && S.itemsOf === pid && S.items.length > data.items.length ? { here: true, version: S.catalogVersion, items: S.items } : null;
        V.catalogRest(token, pid, cacheKey, etag, data, !!old);
        return old || data;
      }
      tag = etag;
      if (!lite) V.saveCatalogCache(cacheKey, etag, data);
      return data;
    });
  }, function (e) { throw cut(e); }).catch(function (e) {
    if (!e.offline) throw e;
    if (cached && cached.data) { S.offlineCatalog = true; return cached.data; }
    return askAgain(e);
  });
  return Promise.race([answer, copyFirst]).then(function (data) {
    if (token !== S.catalogLoad && S.items) return data; // (a newer load already drew)
    if (data === early) answer.then(function (d) {
      // (The same as the copy; or all of it is coming in pages, and will be put in by those: catalogRest.)
      if (d === data || !d || !d.items || d.pages > 1 || token !== S.catalogLoad || !S.profile || S.profile.id !== pid) return;
      S.catalogVersion = d.base || d.version;
      V.index(d.items);
      S.catTag = { etag: tag, pid: pid, lite: lite, items: S.items };
      V.catalogComplete();
    }).catch(function () { S.heardCatalog = ''; /* (asked for again when the server is next heard from: realtime.js) */ });
    S.catalogVersion = data.base || data.version;
    var items = data.items || [];
    // A big copy from this device: the first part now (the page can be drawn), the rest in slices just after.
    if (data.here) { /* (as it is) */ }
    else if (items.length > 150000 && !data.pages) indexInParts(token, items);
    else V.index(items);
    S.itemsOf = pid;
    if (!data.pages || data.pages <= 1) {
      loadFinished();
      // (What's on screen now, and which version it is, for the next one. Not while another is coming in pages: catalogRest says it then.)
      if (!S.catalogLoading && S.items === items) S.catTag = { etag: data === early ? had : tag, pid: pid, lite: lite, items: S.items };
    }
    S.catLoadedAt = Date.now();
    if (S.catLiteNew) { S.catLiteNew = false; setTimeout(function () { V.toast(V.t('This device had trouble loading everything, so it now loads a lighter catalogue (the same titles, less kept in memory).'), { ms: 8000 }); }, 1500); }
    V.emit('catalog');
    return data;
  });
};
function indexInParts(token, items) {
  // (Opened on a title or channel that's in the later part: all of it now, rather than "not found" for a moment.)
  var m = /^#\/(title|channel)\/([^?]+)/.exec(location.hash), want = null;
  if (m) { try { want = decodeURIComponent(m[2]); } catch (e) { want = m[2]; } }
  if (want) for (var w = 100000; w < items.length; w++) if (items[w].k === want) { V.index(items); return; }
  var all = items.slice(0, 100000), i = all.length;
  V.index(all);
  var step = function () {
    if (token !== S.catalogLoad || S.items !== all) return;
    if (i >= items.length) { V.catalogComplete(); return; }
    for (var end = Math.min(items.length, i + 25000); i < end; i++) all.push(items[i]);
    V.indexMore(all).then(step);
  };
  setTimeout(step, 50);
}
/** All of a big catalogue is in: everything that uses it hears, and the page is drawn again if that won't get in the way. */
V.catalogComplete = function () {
  // (Asked for ahead and not in it: another copy of a title that's there, or gone since.)
  dropWanted();
  if (V.search && S.catLite) V.search.reset(true); // (it waited: search.js schedule)
  V.emit('catalog');
  V.renderShell();
  // (Re-drawn only when it won't get in the way: not while typing, in a dialog, or watching full screen.)
  V.redraw();
};

/** A refused answer, as a readable error (a proxy's own error page isn't JSON: say what it means instead). */
V.catalogError = function (r) {
  return r.text().then(function (t) {
    var j = null;
    try { j = JSON.parse(t); } catch (e) {}
    if (j && j.error) { var said = new Error(j.error); said.status = r.status; throw said; }
    // (Not the app's own answer: the proxy in front of it — nothing in the app to fix, so not reported as a bug.)
    var err = new Error(r.status >= 500 ? V.en('The server is busy getting the catalogue ready. Try again in a minute.') : V.en('Couldn’t load the catalogue'));
    err.status = r.status; if (r.status >= 500) err.proxy = true;
    throw err;
  });
};

// The copy of the catalogue kept on this device, in parts: one put or get of half a million titles holds
// the page up for a second or more (several on a TV); parts are written in idle moments and read one at a time.
// (3.0.9: 2,000 — with 5,000, each part written just after a first load held a TV or phone up for 100-200 ms, twenty
// times over; parts of 1,000 take longer to read back.)
var CACHE_PART = 2000;
var saving = {}, stopped = {}; // (stopped: this page's own, replaced by a newer one)
// (3.0.10: a title as it came, without what the page has put on it since (_eps…). A series opened while the copy was being
// written had its episodes kept with it, and they were never asked for again: new ones didn't show. One whose episodes were
// just being asked for can't be written at all — a promise — and the whole copy was given up: all of it fetched again.)
var asSent = function (it) {
  for (var k in it) if (k.charCodeAt(0) === 95) { var c = {}; for (var q in it) if (q.charCodeAt(0) !== 95) c[q] = it[q]; return c; }
  return it;
};
V.saveCatalogCache = function (key, etag, data) {
  var items = (data && data.items) || [];
  var parts = Math.ceil(items.length / CACHE_PART);
  // The new copy goes beside the old one, which stays whole until the new one is: writing it takes a while (a part at a
  // time, when the page is idle), and the old one used to be wiped first — a catalogue that changed again meanwhile
  // left no copy at all, so the next load fetched all of it (9 MB) rather than just what changed.
  var gen = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  if (saving[key]) stopped[saving[key]] = 1;
  saving[key] = gen; // (a newer copy started meanwhile: this one stops, and leaves the newer one's parts alone)
  var pk = function (p) { return key + '#' + gen + ':' + p; };
  // (Another tab hears of the new catalogue at the same moment and keeps its own copy: each used to delete the other's
  // parts as it finished, and the copy left had holes — the next start fetched all of it again. A copy being written is
  // left alone for ten minutes; the one replaced goes at once.)
  var mayGo = function (k, was) {
    if (k.indexOf(key + '#') !== 0 || k.indexOf(key + '#' + gen + ':') === 0) return false;
    var g = k.slice(key.length + 1), c = g.indexOf(':');
    if (c < 0 || g.slice(0, c) === was || stopped[g.slice(0, c)]) return true;
    return !(Date.now() - parseInt(g.slice(0, 8), 36) < 600e3);
  };
  // (No room for it: what was written of it goes, and the copy before stays, which the next start can still use. A part
  // that couldn't be written went unnoticed, and the good copy was deleted for one with a hole in it.)
  var noRoom = function (upto) { for (var p = 0; p < upto; p++) V.idb.del(pk(p)); };
  var tidy = function (was) {
    // (Parts of the copy before, and of a copy half written.)
    if (saving[key] !== gen) return;
    // (And the copies kept for earlier guests: each visit is a new guest, and every one left 30 MB here for good.)
    var oldGuest = function (k) { return k.indexOf('catalog:guest-') === 0 && k !== key && k.indexOf(key + '#') !== 0; };
    return V.idb.keys().then(function (ks) { ks.forEach(function (k) { if (typeof k === 'string' && (mayGo(k, was) || oldGuest(k))) V.idb.del(k); }); });
  };
  var swap = function (head) {
    return V.idb.get(key).then(function (h) { return V.idb.set(key, head).then(function (ok) { if (ok === undefined) return noRoom(parts); return tidy((h && h.data && h.data.gen) || ''); }); });
  };
  var go = function () {
    if (parts <= 1) return swap({ etag: etag, data: Object.assign({}, data, { items: items.map(asSent) }) });
    var head = { etag: etag, data: { version: data.version, base: data.base, items: null, parts: parts, total: items.length, gen: gen } };
    var i = 0;
    var next = function () {
      if (saving[key] !== gen) return;
      if (i >= parts) return swap(head);
      var p = i++;
      // (A page nobody is looking at needn't wait for idle moments: a hidden tab's waits stretch to a minute each.)
      return new Promise(function (ok) { if (document.hidden) setTimeout(ok, 0); else V.idle(ok, { timeout: 1500 }); }).then(function () { return V.idb.set(pk(p), items.slice(p * CACHE_PART, (p + 1) * CACHE_PART).map(asSent)); }).then(function (ok) { if (ok === undefined) return noRoom(p); return next(); });
    };
    return next();
  };
  try { var w = go(); if (w && w.catch) w.catch(function () {}); return w; } catch (e) { return Promise.resolve(); }
};
/**
 * What changed since the copy kept here — of: the version that copy is — put beside it: the next start reads both. Resolves
 * to whether it's kept so; if not (another version's copy, or many changes by now), all of it is to be written again. (3.4.0:
 * it always was, thirty megabytes for each new film, at every start and several times a day.)
 */
V.saveCatalogChange = function (key, of, etag, d) {
  return V.idb.get(key).then(function (h) {
    var more = (h && h.more) || [], n = d.set.length + d.del.length, last = more.length ? more[more.length - 1].etag : h && h.etag;
    if (!h || !h.data || !h.data.parts || !h.data.gen || (saving[key] && saving[key] !== h.data.gen)) return false;
    if (last === etag) return true; // (another tab has)
    more.forEach(function (m) { n += m.n; });
    if (last !== of || more.length >= 40 || n > 5000) return false;
    var k = key + '#' + h.data.gen + ':c' + more.length;
    return V.idb.set(k, { set: d.set.map(asSent), del: d.del }).then(function (ok) {
      // (The copy's own version stays as it is: an older app, that knows nothing of these, reads the copy alone.)
      return ok === undefined ? false : V.idb.set(key, { etag: h.etag, data: h.data, more: more.concat([{ k: k, etag: etag, version: d.version, base: d.base, n: d.set.length + d.del.length }]) }).then(function (ok2) { return ok2 !== undefined; });
    });
  }).catch(function () { return false; });
};
V.readCatalogCache = function (key) {
  return V.idb.get(key).then(function (c) {
    // (Damaged — no titles in it, or something that isn't one: no copy, then, and all of it is fetched. Used as it was,
    // indexing it failed, at every start: back at "Who's watching?" for good.)
    var fine = function (l) { for (var q = 0; q < l.length; q++) if (!l[q] || !l[q].k) return false; return true; };
    if (!c || !c.data) return null;
    if (!c.data.parts) return Array.isArray(c.data.items) && fine(c.data.items) ? c : null;
    var items = [], i = 0, more = c.more || [], upto = { etag: c.etag, data: c.data };
    // (What changed since, all of it put in at once; up to the first that can't be read.)
    var done = function (new_) {
      var set = [], del = [];
      new_.forEach(function (it, k) { if (it) set.push(it); else del.push(k); });
      if (set.length || del.length) items = V.applyCatalogDelta({ items: items }, { set: set, del: del }).items;
      return { etag: upto.etag, data: { version: upto.data.version, base: upto.data.base, items: items } };
    };
    var later = function (n, new_) {
      if (n >= more.length) return done(new_);
      return V.idb.get(more[n].k).then(function (d) {
        if (!d || !d.set || !d.del || !fine(d.set)) return done(new_);
        d.set.forEach(function (it) { new_.set(it.k, it); });
        d.del.forEach(function (k) { new_.set(k, null); });
        upto = { etag: more[n].etag, data: more[n] };
        return later(n + 1, new_);
      });
    };
    var next = function () {
      if (i >= c.data.parts) {
        if (items.length !== c.data.total) return null;
        return later(0, new Map());
      }
      // (Copies kept before 2.9.2: their parts are "key#0", "key#1"…)
      var p = i++;
      return V.idb.get(c.data.gen ? key + '#' + c.data.gen + ':' + p : key + '#' + p).then(function (part) {
        if (!part || !part.length || !fine(part)) return null; // (a part missing: no copy, then)
        for (var j = 0; j < part.length; j++) { if (part[j]._eps) part[j] = asSent(part[j]); items.push(part[j]); } // (from a copy written before 3.0.10)
        return next();
      });
    };
    return next();
  }).catch(function () { return null; });
};

/**
 * One page of a big catalogue. The answer is fetched in a worker and handed over a thousand titles at a time: reading
 * 100,000 titles at once holds the page up for a quarter of a second here, and seconds on a TV. (Browsers without
 * workers, or where one can't start, read it here.)
 * (3.2.0: handed over as the text it is — a line for each thousand, lib/catalog.js — and read here. Read in the worker,
 * each title was then written out again and read once more on its way here, which took this page longer than the text does.)
 */
V.fetchCatalogPage = (function () {
  var w = null, broken = false, seq = 0, waiting = {}, at = '';
  var SRC = 'onmessage=function(e){var id=e.data.id;try{fetch(e.data.url,{credentials:"same-origin"}).then(function(r){if(!r.ok){postMessage({id:id,status:r.status});return;}' +
    'return r.text().then(function(t){var a=t.indexOf("\\"items\\":["),b=t.lastIndexOf("]"),l=a<0||b<a?[]:t.slice(a+9,b).split(",\\n"),i;' +
    'if(l.length<2){var it=JSON.parse(t).items||[];for(i=0;i<it.length;i+=2000)postMessage({id:id,part:it.slice(i,i+2000)});}else for(i=0;i<l.length;i++)postMessage({id:id,text:l[i]});postMessage({id:id,status:200});});})' +
    '.catch(function(err){postMessage({id:id,error:String(err&&err.message||err)});});}catch(err){postMessage({id:id,error:String(err&&err.message||err),nofetch:true});}};';
  var here = function (url) {
    return fetch(url, { credentials: 'same-origin' }).then(function (r) {
      if (!r.ok) return { status: r.status, items: [] };
      return r.json().then(function (d) { return { status: 200, items: d.items || [] }; });
    });
  };
  var fallback = function () {
    broken = true;
    if (w) { try { w.terminate(); } catch (e) {} w = null; }
    var ws = waiting; waiting = {};
    Object.keys(ws).forEach(function (id) { here(ws[id].url).then(ws[id].ok, ws[id].no); });
  };
  var worker = function () {
    if (w || broken) return w;
    try {
      if (!window.Worker || !window.Blob || !window.URL || !URL.createObjectURL) { broken = true; return null; }
      w = new Worker(at = URL.createObjectURL(new Blob([SRC], { type: 'text/javascript' })));
      w.onmessage = function (e) {
        var m = e.data, job = waiting[m.id];
        if (!job) return;
        if (m.text) try { m.part = JSON.parse('[' + m.text + ']'); } catch (er) { delete waiting[m.id]; job.no(er); return; }
        if (m.part) { for (var i = 0; i < m.part.length; i++) job.items.push(m.part[i]); return; }
        if (m.nofetch) { fallback(); return; }
        delete waiting[m.id];
        if (m.error) job.no(new Error(m.error));
        else job.ok({ status: m.status, items: job.items });
      };
      w.onerror = function (e) { if (e && e.preventDefault) e.preventDefault(); fallback(); };
    } catch (e) { broken = true; w = null; }
    return w;
  };
  var fn = function (url) {
    var wk = worker();
    if (!wk) return here(url);
    return new Promise(function (ok, no) {
      var id = ++seq;
      waiting[id] = { ok: ok, no: no, items: [], url: url };
      wk.postMessage({ id: id, url: location.protocol + '//' + location.host + url });
    });
  };
  /** Done with pages for now (the worker isn't kept around). */
  fn.done = function () { if (w && !Object.keys(waiting).length) { try { w.terminate(); URL.revokeObjectURL(at); } catch (e) {} w = null; } };
  return fn;
})();

/** The other pages of a big catalogue, one after another. Each is indexed as it comes (a little at a time), so search
 *  finds it straight away; the pages already on screen are re-drawn once it's all here. */
// hold: what's on screen stays until all of it is here (loadCatalog above).
V.catalogRest = function (token, pid, cacheKey, etag, first, hold) {
  var all = first.items, page = 1, tries = 0, indexing = Promise.resolve();
  var stale = function () { return token !== S.catalogLoad || !S.profile || S.profile.id !== pid; };
  var show = function () {
    var el = V.$('#cat-more');
    if (!S.catalogLoading) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'cat-more'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.innerHTML = '<span class="spinner sm"></span> ' + V.t('Loading the rest of the catalogue… {n}%', { n: Math.floor(100 * S.catalogLoading.got / Math.max(1, S.catalogLoading.total)) });
  };
  S.catalogLoading = { got: all.length, total: first.total || all.length };
  show();
  var finish = function () {
    if (stale()) return;
    var data = { version: first.version, base: first.base, items: all };
    S.catalogLoading = null; show();
    V.fetchCatalogPage.done();
    S.catalogVersion = data.base || data.version;
    loadFinished();
    if (hold) V.index(all);
    S.catTag = { etag: etag, pid: pid, lite: !!first.lite, items: S.items };
    V.catalogComplete();
    // (A very big catalogue may not fit in this browser's storage: then it's fetched again next time. The light one
    // isn't kept: reading it back would cost a slow device as much as fetching it.)
    if (!first.lite) V.saveCatalogCache(cacheKey, etag, data);
  };
  var next = function () {
    if (stale()) return;
    if (page >= first.pages) { indexing.then(finish); return; }
    return V.fetchCatalogPage('/api/catalog?page=' + page + '&v=' + encodeURIComponent(etag || '') + (first.lite ? '&lite=1' : '')).then(function (r) {
      if (stale()) return;
      // The catalogue changed meanwhile: start again with the new one.
      if (r.status === 409) { S.catalogLoading = null; show(); return V.loadCatalog(true).catch(function () {}); }
      if (r.status !== 200) { var bad = new Error('HTTP ' + r.status); bad.no = r.status >= 400 && r.status < 500 && r.status !== 429; throw bad; }
      if (first.lite) V.unpackCatalog(r.items, first.P, first.SC);
      for (var i = 0; i < r.items.length; i++) all.push(r.items[i]);
      page++; tries = 0;
      S.catalogLoading.got = all.length;
      show();
      if (!hold) indexing = indexing.then(function () { if (!stale()) return V.indexMore(all); });
      return next();
    }).catch(function (e) {
      if (stale()) return;
      // (A dropped connection or a busy server: wait and ask for the same page again. 3.0.9: for as long as it takes —
      // it gave up after half a minute, and a server restarting or a longer cut left half the films missing until the
      // page was loaded again. Only the server's own no is final.)
      if (++tries === 5) V.toast(V.t('Can’t reach the server — trying again…'), { error: true });
      if (e && e.no) { S.catalogLoading = null; S.heardCatalog = ''; show(); V.toast(V.t('Part of the catalogue didn’t load. It will try again when the page reloads.'), { error: true }); return; }
      return new Promise(function (ok) { setTimeout(ok, Math.min(30000, 3000 * tries)); }).then(whenShown).then(next);
    });
  };
  next();
};

/** Applies the changes the server sent ({set, del}) to the copy kept on this device. */
V.applyCatalogDelta = function (old, d) {
  var pos = new Map();
  var items = old.items.slice();
  items.forEach(function (it, i) { pos.set(it.k, i); });
  d.set.forEach(function (it) { var i = pos.get(it.k); if (i === undefined) { pos.set(it.k, items.length); items.push(it); } else items[i] = it; });
  if (d.del.length) { var gone = new Set(d.del); items = items.filter(function (it) { return !gone.has(it.k); }); }
  return { version: d.version, base: d.base, items: items };
};

/**
 * The same on the catalogue that's on screen (S.items), where it is: a title that stays in its categories has its new facts
 * put on it; one that moved goes out of its lists and in again; new ones are added as later pages are, a few at a time.
 * Resolves once it's in. (3.4.0)
 */
V.changeCatalog = function (d) {
  var gone = new Map(), fresh = [], same = function (a, b) { return String(a || '') === String(b || ''); };
  d.del.forEach(function (k) { var o = S.byKey.get(k); if (o) gone.set(k, o); });
  d.set.forEach(function (it) {
    var o = S.byKey.get(it.k), q;
    if (o && (o.t !== it.t || o.n !== it.n || o.g !== it.g || o.sk !== it.sk || o.s !== it.s || o.e !== it.e || o.no !== it.no || o.so !== it.so || !same(o.sc, it.sc) || !same(o.gn, it.gn))) { gone.set(it.k, o); o = null; }
    if (!o) { fresh.push(it); return; }
    // (Without what was only there before, its addresses too: a light one's are asked for again when it's played. What the page keeps with it — _… — stays.)
    for (q in o) if (q.charCodeAt(0) !== 95 && it[q] === undefined) o[q] = undefined;
    for (q in it) o[q] = it[q];
    throughServer(o);
  });
  // (A series' episodes are read anew when it's next opened, as with a whole new catalogue: there may be more of them.)
  for (var j = 0; j < S.shows.length; j++) if (S.shows[j]._eps) S.shows[j]._eps = undefined;
  var items = S.items;
  if (gone.size) {
    var not = function (it) { return gone.get(it.k) !== it; }, touched = new Set();
    // (Of the many lists of categories, only those one of them was in.)
    var from = function (m, name) { var l = m && m.get(name); if (!l || touched.has(l)) return; l = l.filter(not); touched.add(l); if (l.length) m.set(name, l); else m.delete(name); };
    gone.forEach(function (o, k) {
      S.byKey.delete(k);
      from(S.groups[o.t], o.g);
      (o.sc || []).forEach(function (c) { from(S.sgroups[o.t], c); });
      if (o.t === 'movie' || o.t === 'show') (o.gn || []).forEach(function (g) { from(S.genres, g); });
      if (o.t === 'episode') from(S.epsByShow, o.sk);
    });
    items = items.filter(not);
    S.live = S.live.filter(not); S.radio = S.radio.filter(not); S.movies = S.movies.filter(not); S.shows = S.shows.filter(not); S.episodes = S.episodes.filter(not);
  }
  for (var i = 0; i < fresh.length; i++) items.push(fresh[i]);
  S.indexedN = items.length - fresh.length;
  S.items = items;
  if (V.search && V.search.change) V.search.change(gone, items, S.indexedN);
  return V.indexMore(items);
};

// ---------------------------------------------------------------- the catalogue, sorted out by kind
var epCmp = function (a, b) { return (a.s || 0) - (b.s || 0) || (a.e || 0) - (b.e || 0); };
var chCmp = function (a, b) { return (a.so || a.no || 0) - (b.so || b.no || 0); };
/** Sorts items[from..to) into the lists by kind (episodes into their series, in order). True if channels were added. */
// (A page at an https address can't show pictures from plain-http ones — three channel logos in four: those come
// through the server instead, lib/imgproxy.js.)
var viaServer = location.protocol === 'https:';
function throughServer(it) {
  if (!viaServer) return;
  if (it.i && it.i.charCodeAt(4) === 58 && it.i.lastIndexOf('http:', 0) === 0) it.i = '/api/img?u=' + encodeURIComponent(it.i);
  if (it.i2 && it.i2.charCodeAt(4) === 58 && it.i2.lastIndexOf('http:', 0) === 0) it.i2 = '/api/img?u=' + encodeURIComponent(it.i2);
  if (it.bd && it.bd.charCodeAt(4) === 58 && it.bd.lastIndexOf('http:', 0) === 0) it.bd = '/api/img?u=' + encodeURIComponent(it.bd);
}
// Lists many titles have in common (["en"], ["Drama", "Crime"]…), and the names of categories: each once, not one for every
// title. (3.0.10: as read, 106,000 titles had 106,000 lists of languages: an eighth of what a TV keeps of a catalogue. Nothing
// changes them in place.)
var sameList = new Map();
function shared(l) {
  if (!l || !l.length || l.length > 4) return l;
  var k = l[0], i = 1, had;
  for (; i < l.length; i++) k += '\n' + l[i]; // (words, all of them; 3.2.0: not by JSON.stringify, for each of 100,000 titles)
  had = sameList.get(k);
  if (had) return had;
  if (sameList.size > 5000) sameList.clear();
  sameList.set(k, l);
  return l;
}
function indexRange(items, from, to) {
  var groups = S.groups, chans = false;
  for (var i = from; i < to; i++) {
    var it = items[i];
    S.byKey.set(it.k, it);
    if (S.wanted) takeWanted(it);
    if (viaServer) throughServer(it);
    var t = it.t;
    if (t === 'live') { S.live.push(it); chans = true; }
    else if (t === 'radio') { S.radio.push(it); chans = true; }
    else if (t === 'movie') S.movies.push(it);
    else if (t === 'show') S.shows.push(it);
    else if (t === 'episode') {
      S.episodes.push(it);
      var l = S.epsByShow.get(it.sk);
      if (!l) S.epsByShow.set(it.sk, (l = []));
      // (They nearly always come in order: then it's just the end of the list.)
      if (!l.length || epCmp(l[l.length - 1], it) <= 0) l.push(it);
      else { var lo = 0, hi = l.length; while (lo < hi) { var mid = (lo + hi) >> 1; if (epCmp(l[mid], it) <= 0) lo = mid + 1; else hi = mid; } l.splice(lo, 0, it); }
    }
    if (it.lg) it.lg = shared(it.lg);
    if (it.gn) it.gn = shared(it.gn);
    if (it.sc) it.sc = shared(it.sc);
    var gm = groups[t];
    if (gm) { var g = gm.get(it.g); if (!g) gm.set(it.g, (g = [])); else if (g.length) it.g = g[0].g; g.push(it); }
    // Smarter categories (smartcats.js): a title can be in several.
    var sc = it.sc, sm = sc && S.sgroups && S.sgroups[t];
    if (sm) for (var c = 0; c < sc.length; c++) { var sg = sm.get(sc[c]); if (!sg) sm.set(sc[c], (sg = [])); sg.push(it); }
    if ((t === 'movie' || t === 'show') && it.gn) for (var j = 0; j < it.gn.length; j++) { var arr = S.genres.get(it.gn[j]); if (!arr) S.genres.set(it.gn[j], (arr = [])); arr.push(it); }
  }
  S.indexedN = to;
  return chans;
}
function sortChannels() {
  // (so: the admin's place for a channel in its category, Admin → Channels; otherwise the channel number.)
  S.live.sort(chCmp);
  S.radio.sort(chCmp);
}
V.index = function (items) {
  // (Asked for ahead by the profile before: not this one's to see.)
  if (S.wanted && S.wantedBy !== (S.profile && S.profile.id)) dropWanted();
  S.items = items;
  S.byKey = new Map();
  S.extra = S.extra || new Map();
  S.live = []; S.radio = []; S.movies = []; S.shows = []; S.episodes = [];
  S.epsByShow = new Map();
  S.groups = { live: new Map(), radio: new Map(), movie: new Map(), show: new Map() };
  S.sgroups = { live: new Map(), radio: new Map(), movie: new Map(), show: new Map() };
  S.genres = new Map();
  S.indexedN = 0;
  S.catalogStamp = (S.catalogStamp || 0) + 1; // (for lists worked out from the catalogue and kept: browse.js)
  indexRange(items, 0, items.length);
  sortChannels();
  if (V.search) V.search.reset();
};
/**
 * More of the catalogue now on screen (its later pages, added to the end of the same list): sorted in a few
 * milliseconds at a time, between key presses. Resolves once it's all in.
 */
V.indexMore = function (items) {
  if (items !== S.items) {
    if (!S.items || !S.byKey || !items.length || items[0] !== S.items[0] || items.length < S.items.length) { V.index(items); return Promise.resolve(); }
    S.items = items;
  }
  var chans = false;
  return new Promise(function (done) {
    var tick = function (dl) {
      if (S.items !== items) { done(); return; } // (another catalogue by now)
      while (S.indexedN < items.length) {
        if (indexRange(items, S.indexedN, Math.min(items.length, S.indexedN + 500))) chans = true;
        if (dl.timeRemaining() <= 0) break;
      }
      if (S.indexedN < items.length) { V.idle(tick, { timeout: 300 }); return; }
      if (chans) sortChannels();
      S.catalogStamp = (S.catalogStamp || 0) + 1;
      if (V.search) V.search.reset(true);
      done();
    };
    V.idle(tick, { timeout: 300 });
  });
};

/** Groups for a type, biggest first, as [{name, items}]. */
// (The providers' own categories. The ones to show people — smarter ones when the admin has them on: V.groupList.)
V.groupsOf = function (type) {
  var m = S.groups && S.groups[type];
  if (!m) return [];
  var out = [];
  m.forEach(function (list, name) { out.push({ name: name, items: list }); });
  return out;
};

V.showOf = function (it) { return it && it.sk ? V.entry(it.sk) : null; };
V.unit = function (it) { return it && it.t === 'episode' ? V.showOf(it) || it : it; };

// (3.1.1: a series' episodes as last read, for when its entry has none. They were kept on the entry alone, and a new
// catalogue — several a day — brings a new entry: an episode playing at that moment had no next one any more, and ended
// with "That was the last episode". A series that got another key, or went, too.)
var epsKept = { pid: '', m: new Map() };
/** The episodes of a series known here, in order; [] when none are (yet). */
V.episodesOf = function (sk) {
  var list = S.epsByShow.get(sk) || [], show = V.entry(sk);
  if (show && show._eps && show._eps.length > list.length) list = show._eps;
  if (!list.length && epsKept.pid === (S.profile && S.profile.id)) list = epsKept.m.get(sk) || list;
  return list;
};
function keepEps(sk, eps) {
  var pid = S.profile && S.profile.id;
  if (epsKept.pid !== pid) epsKept = { pid: pid, m: new Map() };
  epsKept.m.delete(sk); epsKept.m.set(sk, eps);
  if (epsKept.m.size > 20) epsKept.m.delete(epsKept.m.keys().next().value);
}
/** Episodes of a show: from the catalogue, or loaded from the server (Xtream series load on demand). fresh: asked for again. */
V.loadEpisodes = function (show, fresh) {
  if (!show) return Promise.resolve([]); // (an episode whose series isn't in the catalogue any more: nothing to list)
  if (show._eps && !(fresh && show.x)) return Promise.resolve(show._eps);
  var local = S.epsByShow.get(show.k) || [];
  if (!show.x && local.length) { show._eps = local; return Promise.resolve(local); }
  // (Asked for once at a time: playing an episode, its page and the player's buttons all want them at once.)
  if (show._epsP) return show._epsP;
  show._epsP = V.api('/api/show/' + encodeURIComponent(show.k) + '/episodes').then(function (eps) {
    show._epsP = null;
    eps.forEach(function (e) {
      if (viaServer) ['i', 'i2'].forEach(function (f) { if (e[f] && e[f].lastIndexOf('http:', 0) === 0) e[f] = '/api/img?u=' + encodeURIComponent(e[f]); });
      if (!S.byKey.has(e.k)) S.extra.set(e.k, e);
    });
    if (V.search) V.search.changed();
    if (!eps.length && show._eps) return show._eps; // (asked for again, and the provider had nothing to say: what was known)
    show._eps = eps.map(function (e) { return V.entry(e.k) || e; });
    keepEps(show.k, show._eps);
    return show._eps;
  }, function (e) { show._epsP = null; throw e; });
  return show._epsP;
};
/** The entry of something another screen or person named (a party, a message, "play this here"). An episode is only known
 *  here once its series (sk) has been opened: it was "not available on your profile". → the entry, or null. (3.0.10) */
V.entryOf = function (k, sk, asked) {
  var it = V.entry(k), show = !it && sk ? V.entry(sk) : null;
  // (The catalogue is still on its way — a TV just switched on, a console for half a minute —: this one is asked for by name. What a
  // phone sent there then, or the film a party was at, "isn't available on this profile". 3.4.0)
  if (!it && !show && !asked && S.catalogLoading) return V.wantItems([k, sk]).then(function () { return V.entryOf(k, sk, true); });
  if (it || !show || show.t !== 'show') return Promise.resolve(it);
  return V.loadEpisodes(show).then(function () { return V.entry(k); }, function () { return null; });
};

/**
 * Episodes of Xtream series are fetched only when a show is opened, so after a reload the ones in your progress
 * and history aren't known yet. Fetch them for the shows you've been watching (a few at a time) and re-draw.
 */
V.warmEpisodes = function () {
  if (!S.data || !S.byKey) return Promise.resolve(false);
  var want = [], seen = {};
  var add = function (k, sk) {
    if (!sk || seen[sk] || V.entry(k)) return;
    var show = V.entry(sk); // (one asked for ahead of the catalogue too: V.wantItems)
    if (!show || show._eps) return;
    seen[sk] = 1; want.push(show);
  };
  var prog = S.data.progress;
  Object.keys(prog).sort(function (a, b) { return prog[b].at - prog[a].at; }).forEach(function (k) { add(k, prog[k].sk); });
  S.data.history.forEach(function (h) { add(h.k, h.sk); });
  want = want.slice(0, 20);
  S.warmTried = { of: S.profile && S.profile.id, k: {} }; want.forEach(function (sh) { S.warmTried.k[sh.k] = 1; });
  if (!want.length) return (S.warming = Promise.resolve(false));
  var i = 0;
  var next = function () { if (i >= want.length) return Promise.resolve(); var sh = want[i++]; return V.loadEpisodes(sh).catch(function () {}).then(next); };
  S.warming = Promise.all([next(), next(), next()]).then(function () { V.emit('episodes-warm'); return true; });
  return S.warming;
};

// ---------------------------------------------------------------- the profile's data
V.progressOf = function (k) { return (S.data && S.data.progress[k]) || null; };
/**
 * Left part-way, so that Play goes on from there? (p: a place, as V.progressOf has it.) Also in what's been seen before and
 * is being watched again: that always began at 0:00, however far the second time had got — a child's favourite film, every
 * evening. Its place is 0 once it has been seen to its end, so any other is this time's; only past a tenth of it, or a
 * minute's look at an episode to see whether it's been seen would bring the series back to it. (3.4.0)
 */
V.midway = function (p) { return !!p && p.p > 20 && (!p.w || (p.p > p.d * 0.1 && p.p < p.d * 0.92)); };
V.pctOf = function (k) { var p = V.progressOf(k); if (!p) return 0; if (p.w && !V.midway(p)) return 1; return p.d ? V.clamp(p.p / p.d, 0, 1) : 0; };

var pendingProgress = {};
var flushProgress = V.debounce(function () { V.flushProgress(); }, 2500);
V.flushProgress = function (keepalive) {
  var list = Object.keys(pendingProgress).map(function (k) { return pendingProgress[k]; });
  pendingProgress = {};
  var gen = progressGen;
  // (ago: how old this position is — one that failed is sent again later, and the server mustn't let it replace a
  // newer one another device saved in the meantime.)
  return Promise.all(list.map(function (b) {
    var body = { k: b.k, p: b.p, d: b.d, sk: b.sk, n: b.n, t: b.t, ago: Math.max(0, Date.now() - b.at) };
    return V.api('/api/progress', { body: body, keepalive: !!keepalive }).then(function () { V.emit('progress-sent', b); }, function (e) { // (a download's place is kept with it until then: downloads.js)
      if (gen !== progressGen) return; // (the profile was left meanwhile: not kept for the next one)
      pendingProgress[b.k] = pendingProgress[b.k] || b;
      V.emit('progress-unsent', b.k);
      // (Sent again in a while, not only at the next save or when the page is hidden; not for an answer that won't change.)
      if (!retryProgressT && !(e && e.status >= 400 && e.status < 500)) retryProgressT = setTimeout(function () { retryProgressT = 0; V.flushProgress(); }, 30000);
    });
  }));
};
var retryProgressT = 0, progressGen = 0;
/** Places reached here and not sent yet, as S.data.progress has them: kept over a fresh copy from the server (realtime.js). */
V.unsentProgress = function () {
  var out = {};
  Object.keys(pendingProgress).forEach(function (k) {
    var b = pendingProgress[k], w = b.p / b.d > 0.92 || (b.d > 1200 && b.d - b.p < 180);
    out[k] = { p: w ? 0 : b.p, d: b.d, w: w || !!(S.data.progress[k] || {}).w, at: b.at, sk: b.sk, n: b.n, t: b.t };
  });
  return out;
};
V.saveProgress = function (it, pos, dur, immediate) {
  if (!it || !it.k || it.t === 'live' || it.t === 'catchup' || S.data.prefs.historyPaused) return;
  if (!dur || !isFinite(dur)) return;
  var watched = pos / dur > 0.92 || (dur > 1200 && dur - pos < 180);
  var prev = S.data.progress[it.k] || {};
  S.data.progress[it.k] = { p: watched ? 0 : pos, d: dur, w: watched || !!prev.w, at: Date.now(), sk: it.sk, n: it.n, t: it.t };
  pendingProgress[it.k] = { k: it.k, p: pos, d: dur, sk: it.sk || '', n: it.n, t: it.t, at: Date.now() };
  if ((S.data.prefs.cwOff || {})[it.sk || it.k]) V.leaveContinue(it, true); // (watched again)
  if (immediate) V.flushProgress(true); else flushProgress();
  V.emit('progress', it.k);
};
/**
 * Several episodes of one series, in order, marked watched (on) or not, without playing them: a season, or everything up
 * to one. behind: they come before the episode you're at, which stays the one you're at. → a promise
 */
V.markWatched = function (eps, on, behind) {
  if (!eps.length) return Promise.resolve();
  if (on && S.data.prefs.historyPaused) return Promise.reject(new Error(V.t('History is paused, so nothing was marked.')));
  var P = S.data.progress, sk = eps[0].sk, now = Date.now(), last = now;
  if (behind) {
    var mine = {}, top = 0;
    eps.forEach(function (e) { mine[e.k] = 1; });
    Object.keys(P).forEach(function (k) { if (P[k].sk === sk && !mine[k]) top = Math.max(top, P[k].at); });
    if (top) last = Math.min(now, top - 1);
  }
  eps.forEach(function (e, i) {
    delete pendingProgress[e.k];
    if (on) P[e.k] = { p: 0, d: e.d || 1, w: true, at: last - (eps.length - 1 - i), sk: sk, n: e.n, t: 'episode' }; else delete P[e.k];
  });
  eps.forEach(function (e) { V.emit('progress', e.k); });
  return V.api('/api/progress/many', { body: { sk: sk, on: !!on, ago: now - last, eps: eps.map(function (e) { return on ? { k: e.k, d: e.d || 0, n: e.n } : { k: e.k }; }) } });
};
window.addEventListener('pagehide', function () { V.flushProgress(true); });
document.addEventListener('visibilitychange', function () { if (document.hidden) V.flushProgress(true); });

V.played = function (it, seconds, leaving) {
  if (!it || !it.k || !S.data || S.data.prefs.historyPaused) return;
  var k = it.t === 'catchup' ? it.catchupOf : it.k;
  var t = it.t === 'catchup' ? 'live' : it.t;
  var h = S.data.history;
  if (h[0] && h[0].k === k && Date.now() - h[0].at < 6 * 3600e3) { h[0].at = Date.now(); h[0].s = (h[0].s || 0) + seconds; } else h.unshift({ k: k, at: Date.now(), s: seconds, t: t, sk: it.sk, n: it.n });
  V.api('/api/played', { body: { k: k, s: seconds, t: t, sk: it.sk || '', n: it.n || '' }, keepalive: !!leaving }).catch(function () {});
  V.emit('history');
};

// (Looked up for every title when lists are drawn — with a big catalogue, a Set rather than searching the array each
// time. It's made again whenever the list is a different one or has changed length or ends.)
var inListCache = {};
V.inList = function (field, k) {
  var a = S.data[field];
  if (!a) return false;
  if (a.length < 50) return a.indexOf(k) >= 0;
  var c = inListCache[field];
  if (!c || c.a !== a || c.n !== a.length || c.first !== a[0] || c.last !== a[a.length - 1]) c = inListCache[field] = { a: a, n: a.length, first: a[0], last: a[a.length - 1], set: new Set(a) };
  return c.set.has(k);
};
V.toggle = function (field, k, on) {
  var list = S.data[field];
  var has = list.indexOf(k) >= 0;
  var want = on === undefined ? !has : !!on;
  if (want && !has) list.unshift(k);
  if (!want && has) S.data[field] = list.filter(function (x) { return x !== k; });
  // (When it went on My List, as the server keeps it: My List is sorted by that, and one just added — with no time
  // here — went to the end of it until the page was loaded again.)
  if (field === 'list' && want !== has) { var at = S.data.listAt || (S.data.listAt = {}); if (want) at[k] = Date.now(); else delete at[k]; }
  delete inListCache[field];
  V.emit('data', field);
  return V.api('/api/toggle', { body: { field: field, k: k, on: want } }).then(function () { return want; }, function (e) {
    // (Not saved: put it back as it was, so the button and the list agree.)
    var l2 = S.data[field];
    if (want && l2.indexOf(k) >= 0 && !has) S.data[field] = l2.filter(function (x) { return x !== k; });
    else if (!want && has && l2.indexOf(k) < 0) l2.unshift(k);
    delete inListCache[field];
    V.emit('data', field);
    V.fail(e); return has;
  });
};
V.rate = function (k, v) {
  var was = S.data.ratings[k], data = S.data;
  if (!v) delete S.data.ratings[k]; else S.data.ratings[k] = v;
  V.emit('data', 'ratings');
  return V.api('/api/rate', { body: { k: k, v: v } }).catch(function (e) {
    // (Not saved: as it was, like a title put on My List — the thumb stayed lit here until the page was loaded again.)
    if (S.data === data && (S.data.ratings[k] || 0) === (v || 0)) { if (was) S.data.ratings[k] = was; else delete S.data.ratings[k]; V.emit('data', 'ratings'); }
    V.fail(e);
  });
};
V.ratingOf = function (k) { return S.data.ratings[k] || 0; };

// Changes made close together are gathered and sent as one (each one is kept, not just the last).
var prefPatch = {};
var retryPrefsT = 0;
var sendPrefs = function (keepalive, again) {
  var p = prefPatch; prefPatch = {};
  if (!Object.keys(p).length) return Promise.resolve();
  var gen = progressGen;
  return V.api('/api/me/prefs', { method: 'PUT', body: p, keepalive: !!keepalive }).catch(function (e) {
    // (3.0.9: the server couldn't be reached, or not just now: kept, and sent again in a while, as a place in a film is.
    // The setting showed as changed here, never reached the server, and was back as before at the next refresh.)
    if (gen === progressGen && !(e && e.status >= 400 && e.status < 500)) {
      prefPatch = Object.assign({}, p, prefPatch);
      if (!retryPrefsT) retryPrefsT = setTimeout(function () { retryPrefsT = 0; sendPrefs(false, true); }, 30000);
      if (again) return; // (said once, not every half a minute)
    }
    V.fail(e);
  });
};
var savePrefs = V.debounce(function () { sendPrefs(); }, 600);
/**
 * Sends a change still waiting out the 600 ms now. Before leaving the profile (Switch profile, the quick launcher's
 * "Switch to"): sent late, it was saved into the next profile picked; and when the page goes (a reload, the app's
 * language changed), where it was lost.
 */
// (The last position of what was just closed too — it waits 2.5 s: sent after leaving, it was refused, kept, and then
// saved into the next profile picked. One that still can't be sent is dropped rather than given to another profile.)
V.flushPrefs = function () {
  // (Waited for a few seconds at most: a server restarting is asked again for minutes, and leaving mustn't hang.)
  var sent = Promise.race([V.flushProgress(), new Promise(function (ok) { setTimeout(ok, 3000); })]);
  return Promise.all([sendPrefs(), sent]).then(function () { progressGen++; pendingProgress = {}; clearTimeout(retryProgressT); retryProgressT = 0; prefPatch = {}; clearTimeout(retryPrefsT); retryPrefsT = 0; });
};
/** Changes made here and not sent yet: kept over a fresh copy of the settings from the server (realtime.js). */
V.unsentPrefs = function () { return prefPatch; };
window.addEventListener('pagehide', function () { sendPrefs(true); });
document.addEventListener('visibilitychange', function () { if (document.hidden) sendPrefs(true); });
V.setPref = function (k, v) {
  S.data.prefs[k] = v;
  prefPatch[k] = v;
  savePrefs();
  V.emit('prefs', k);
};
V.pref = function (k) { return S.data && S.data.prefs ? S.data.prefs[k] : undefined; };

V.addBookmark = function (it, t, note) {
  return V.api('/api/bookmarks', { body: { k: it.k, sk: it.t === 'episode' && it.sk || undefined, t: t, note: note || '', n: it.n } }).then(function (b) { S.data.bookmarks.unshift(b); V.emit('data', 'bookmarks'); return b; });
};
V.removeBookmark = function (id) { S.data.bookmarks = S.data.bookmarks.filter(function (b) { return b.id !== id; }); V.emit('data', 'bookmarks'); return V.del('/api/bookmarks/' + id).catch(V.fail); };
V.editBookmark = function (id, note) { var b = S.data.bookmarks.filter(function (x) { return x.id === id; })[0]; if (b) b.note = note; V.emit('data', 'bookmarks'); return V.put('/api/bookmarks/' + id, { note: note }).catch(V.fail); };

// The last 10; a longer search replaces the bits of it typed before ("sabri" → "sabrina").
// (Not while history is paused: the server doesn't keep it then, and it stayed in the recent searches here until a reload.)
V.addSearch = function (q) { if (!q || S.data.prefs.historyPaused) return; var lq = q.toLowerCase(); S.data.searches = [q].concat(S.data.searches.filter(function (x) { var lx = x.toLowerCase(); return lx !== lq && lq.indexOf(lx) !== 0; })).slice(0, 10); V.api('/api/searches', { body: { q: q } }).catch(function () {}); };
/** Forget one recent search, or all of them (q = null). */
V.removeSearch = function (q) {
  S.data.searches = q === null ? [] : S.data.searches.filter(function (x) { return x !== q; });
  V.del('/api/searches' + (q === null ? '' : '?q=' + encodeURIComponent(q))).catch(V.fail);
};

var impressions = new Set();
var flushImpressions = V.debounce(function () { var keys = Array.from(impressions); impressions.clear(); if (keys.length) V.api('/api/impressions', { body: { keys: keys } }).catch(function () {}); }, 8000);
V.impression = function (k) { impressions.add(k); flushImpressions(); };

V.saveHome = function () { return V.put('/api/home', S.data.home).catch(V.fail); };

// ---------------------------------------------------------------- what to show
/** Continue watching: started and unfinished, newest first. For series, the episode to resume or the next one.
 *  waiting: a series whose episodes haven't been read yet is in it as itself (wait: its last episode's place), so that Home
 *  has everything in its place from the start, and not another film in the banner until then. (3.2.0) */
V.continueWatching = function (waiting) {
  var out = [];
  var seenShows = new Set();
  // (No profile open — back at "Who's watching?" while something was still on its way: nothing to continue.)
  if (!S.data || !S.data.progress) return out;
  var prog = S.data.progress, off = (S.data.prefs || {}).cwOff, tried = S.warmTried && S.profile && S.warmTried.of === S.profile.id ? S.warmTried.k : null;
  var keys = Object.keys(prog).sort(function (a, b) { return prog[b].at - prog[a].at; });
  // (How many entries each series has, counted once: looking through every entry again for each series took a third
  // of a second per call with a few thousand of them — and Home and the Movies / Series pages call this several times.)
  var perShow = {};
  for (var c = 0; c < keys.length; c++) { var sk0 = prog[keys[c]].sk; if (sk0) perShow[sk0] = (perShow[sk0] || 0) + 1; }
  for (var i = 0; i < keys.length && out.length < 40; i++) {
    var k = keys[i], p = prog[k];
    var it = V.entry(k);
    if (!it) {
      var sh = waiting && p.sk && !seenShows.has(p.sk) ? V.entry(p.sk) : null;
      // (Once they're being read: only the ones that are. Series further back aren't, and may have been seen to the end.)
      if (!sh || sh._eps || (tried && !tried[p.sk]) || sh.t !== 'show' || V.inList('hidden', p.sk) || (off && off[p.sk]) || !(p.w || p.p > 20 || perShow[p.sk] > 1)) continue;
      seenShows.add(p.sk);
      out.push({ it: sh, wait: p, next: !!p.w && !V.midway(p), at: p.at });
      continue;
    }
    if (V.inList('hidden', k)) continue;
    if (it.sk && V.inList('hidden', it.sk)) continue; // "Not interested" on the series
    if (off && off[it.sk || k]) continue; // (taken out by hand: V.leaveContinue)
    if (it.t === 'episode') {
      if (seenShows.has(it.sk)) continue;
      seenShows.add(it.sk);
      if (p.w && !V.midway(p)) {
        // (3.0.10: the next one not seen yet. An episode watched again, with the one after it seen already, took the
        // series out of Continue watching, however many were still to come.)
        var nx = V.nextEpisode(it);
        for (var g = 0; nx && prog[nx.k] && prog[nx.k].w && g < 3000; g++) nx = (V.nextInOrder || V.nextEpisode)(nx); // (not V.nextEpisode: while shuffling that draws lots, and what it drew is what plays next)
        if (nx && !(prog[nx.k] && prog[nx.k].w)) out.push({ it: nx, next: true, at: p.at });
        continue;
      }
      // The latest episode you started; if it's barely begun, still show it when you've watched more of the series.
      if (p.p > 20 || (prog[k].sk === it.sk ? perShow[it.sk] > 1 : perShow[it.sk] > 0)) out.push({ it: it, at: p.at });
      continue;
    }
    if (it.t === 'movie' && p.p > 30 && (!p.w || (V.midway(p) && Date.now() - p.at < 30 * 86400e3))) out.push({ it: it, at: p.at }); // (one seen before, for a month)
  }
  return out;
};

/**
 * Taken out of Continue watching by hand (back: put in again): a film, or a series whichever of its episodes it is. Its
 * place and the episodes seen are kept; watching it again brings it back (V.saveProgress here, userdata.js on the server).
 */
V.leaveContinue = function (it, back) {
  var k = it.sk || it.k, was = (S.data.prefs || {}).cwOff || {}, now = {};
  // (The place just reached, if it hasn't been sent yet: after this, it would bring it back.)
  V.flushProgress();
  Object.keys(was).sort(function (a, b) { return was[b] - was[a]; }).slice(0, 299).forEach(function (x) { if (x !== k) now[x] = was[x]; });
  if (!back) now[k] = Date.now();
  V.setPref('cwOff', now);
};
V.inContinue = function (it) {
  var k = it.sk || it.k;
  return V.continueWatching().some(function (c) { return (c.it.sk || c.it.k) === k; });
};

V.nextEpisode = function (ep) {
  var list = V.episodesOf(ep.sk);
  for (var i = 0; i < list.length; i++) if (list[i].k === ep.k) return list[i + 1] || null;
  for (var j = 0; j < list.length; j++) if (list[j].s > ep.s || (list[j].s === ep.s && list[j].e > ep.e)) return list[j];
  return null;
};
V.nextInOrder = V.nextEpisode; // (whatever the shuffle makes of the other: playprefs.js)

/** Where to start a show: the episode in progress, else the one after the last watched, else the first. */
V.resumePoint = function (show, eps) {
  var prog = S.data.progress;
  var best = null;
  // (Episodes come sorted by season, so a series' specials — season 0 — are first: a new viewer starts at its first
  // real episode, not at a special.)
  var start = (eps || []).filter(function (e) { return e.s !== 0; })[0] || (eps || [])[0] || null;
  (eps || []).forEach(function (e) { var p = prog[e.k]; if (p && (!best || p.at > prog[best.k].at)) best = e; });
  if (!best) return { ep: start, pos: 0, label: V.t('Play') };
  var p = prog[best.k];
  if (p.w && !V.midway(p)) {
    var i = eps.indexOf(best);
    var nx = eps[i + 1];
    return nx ? { ep: nx, pos: 0, label: V.t('Play {nx}', { nx: V.epLabel(nx) }) } : { ep: start, pos: 0, label: V.t('Watch again'), done: best };
  }
  return { ep: best, pos: p.p, label: V.t('Resume {best}', { best: V.epLabel(best) }) };
};

V.recentChannels = function () {
  var out = [];
  var seen = new Set();
  S.data.history.forEach(function (h) { var it = V.entry(h.k); if (it && (it.t === 'live' || it.t === 'radio') && !seen.has(h.k)) { seen.add(h.k); out.push(it); } });
  return out;
};

V.isNew = function (it) { return it.ad && Date.now() / 1000 - it.ad < 14 * 86400; };
// (Tracks inside files and streams name their language with three letters: "eng", "ger"/"deu"…)
/** The same for a page to show: in the app's own language ("Français", "Néerlandais"), where langName is also what tracks are compared by. (3.0.10) */
V.langShown = function (code) {
  if (V.lang !== 'en' && /^[a-z]{2,3}$/.test(code || '')) {
    try { var s = new Intl.DisplayNames([V.lang], { type: 'language', fallback: 'none' }).of(code); if (s) return s.charAt(0).toUpperCase() + s.slice(1); } catch (e) {}
  }
  return V.langName(code);
};
V.langName = (function () {
  var LANG3 = { eng: 'en', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', spa: 'es', ita: 'it', por: 'pt', dut: 'nl', nld: 'nl', swe: 'sv', nor: 'no', nob: 'no', dan: 'da', fin: 'fi', pol: 'pl', rus: 'ru', ukr: 'uk', jpn: 'ja', chi: 'zh', zho: 'zh', kor: 'ko', ara: 'ar', tur: 'tr', gre: 'el', ell: 'el', heb: 'he', hin: 'hi', cze: 'cs', ces: 'cs', slo: 'sk', slk: 'sk', hun: 'hu', rum: 'ro', ron: 'ro', bul: 'bg', hrv: 'hr', srp: 'sr', slv: 'sl', ice: 'is', isl: 'is', tha: 'th', vie: 'vi', ind: 'id', may: 'ms', msa: 'ms', per: 'fa', fas: 'fa', cat: 'ca', wel: 'cy', cym: 'cy', gle: 'ga', est: 'et', lav: 'lv', lit: 'lt' };
  /** Its two letters, as subtitles are asked for and compared: "ger" → "de", not "ge". */
  V.lang2 = function (code) { var c = String(code || '').toLowerCase(); return LANG3[c] || c.slice(0, 2); };
  return function (code) { var n = S.settings && S.settings.langNames, c = String(code || '').toLowerCase(); return (n && (n[code] || n[c] || n[LANG3[c]])) || String(code || '').toUpperCase(); };
})();
