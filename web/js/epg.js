/* TV guide data, fetched from the server: a rolling now/next window for every channel, plus ranges on demand. */
'use strict';
V.epg = (function () {
  var now = {}; // key -> [programmes] (about −3 h … +8 h)
  var ver = 0; // (goes up whenever `now` changes)
  var anyNow = false; // (is there anything in it: asked on every draw of Home, and even starting to go through 8,000 keys takes a TV a while)
  var loadedAt = 0;
  var ranges = new Map(); // key -> {from, to, list}
  var loading = null;
  var shifted = {}; // key -> the now/next list moved by the channel's time shift (made once, not on every look)
  var shift = function (it, list) {
    if (!it || !it.sh || !list) return list;
    var d = it.sh * 3600e3;
    return list.map(function (p) { return Object.assign({}, p, { s: p.s + d, e: p.e + d }); });
  };

  /**
   * The answer read in a worker and handed over a few hundred channels at a time, as the catalogue's pages are (store.js):
   * megabytes read at once held the page up for a quarter of a second on a TV, at the start and every 20 minutes — with
   * a channel playing. Without workers, or for any answer but a plain 200, asked the usual way.
   */
  var SRC = 'onmessage=function(e){fetch(e.data,{credentials:"same-origin",headers:{"X-App":"1"}}).then(function(r){if(r.status!==200)throw 0;return r.text();}).then(function(t){var a=t.indexOf("\\"p\\":{"),b=t.lastIndexOf("},\\"same\\":"),l=a<0||b<a?[]:t.slice(a+5,b).split(",\\n"),i;' +
    'if(l.length<2){var j=JSON.parse(t),p=j.p||{},ks=Object.keys(p);for(i=0;i<ks.length;i+=250){var o={};for(var q=i;q<i+250&&q<ks.length;q++)o[ks[q]]=p[ks[q]];postMessage({p:o});}postMessage({done:1,same:j.same});return;}' +
    'for(i=0;i<l.length;i+=120)postMessage({t:"{"+l.slice(i,i+120).join(",")+"}"});postMessage({done:1,same:JSON.parse(t.slice(b+9,t.length-1))});}).catch(function(){postMessage({no:1});});};';
  // Channels with another's guide (same: {key: the one its listings came with}) have that one's list itself, not a copy of it.
  // (3.0.10: a station's five copies had five: 29 MB of a TV's memory for the guide alone, now a quarter of it.)
  function whole(p, same) { for (var k in same) if (p[same[k]]) p[k] = p[same[k]]; return p; }
  function fetchNow() {
    var usual = function () { return V.api('/api/epg/now?once=1').then(function (j) { return { p: whole((j && j.p) || {}, j && j.same) }; }); };
    return new Promise(function (ok) {
      var w = null, url = '', p = {}, end = function (v) { if (w) { try { w.terminate(); URL.revokeObjectURL(url); } catch (e) {} w = null; } ok(v); };
      try {
        if (!window.Worker || !window.Blob || !window.URL || !URL.createObjectURL) return ok(usual());
        url = URL.createObjectURL(new Blob([SRC], { type: 'text/javascript' }));
        w = new Worker(url);
        w.onmessage = function (e) {
          var m = e.data;
          if (!w) return;
          if (m.t) try { m.p = JSON.parse(m.t); } catch (er) { end(usual()); return; } // (3.2.0: the text as it came, a line for each channel: store.js fetchCatalogPage)
          if (m.p) { for (var k in m.p) p[k] = m.p[k]; } else end(m.done ? { p: whole(p, m.same) } : usual());
        };
        w.onerror = function (e) { if (e && e.preventDefault) e.preventDefault(); if (w) end(usual()); };
        w.postMessage(location.protocol + '//' + location.host + '/api/epg/now?once=1');
      } catch (e) { end(usual()); }
    });
  }
  function load() {
    if (loading) return loading;
    // (Asked for by the profile that has just been left — with a big guide it takes seconds — it isn't the next one's:
    // after a kids' profile, every channel it can't see showed nothing on for twenty minutes.)
    var mine = loading = fetchNow().then(function (j) {
      if (loading !== mine) return;
      now = (j && j.p) || {}; ver++;
      anyNow = false; for (var k in now) { anyNow = true; break; }
      shifted = {};
      var late = loadedAt && Date.now() - loadedAt > 40 * 60e3;
      loadedAt = Date.now();
      ranges.clear();
      V.emit('epg');
      // (After a sleep the channels on Home had nothing on for two minutes: what's on each came with their next minute. 3.4.0)
      if (late && V.cardsMoveOn) V.cardsMoveOn();
    }).catch(function () {}).then(function () { if (loading === mine) loading = null; });
    return mine;
  }
  setInterval(function () { if (S.profile && !document.hidden && Date.now() - loadedAt > 20 * 60e3) load(); }, 60e3);
  document.addEventListener('visibilitychange', function () { if (!document.hidden && S.profile && Date.now() - loadedAt > 10 * 60e3) load(); });
  if (V.on) V.on('woke', function () { if (S.profile && loadedAt && !document.hidden && Date.now() - loadedAt > 10 * 60e3) load(); }); // (3.4.0)
  // The server has just read its guides, or got a new one: channels have one now whose programmes aren't here. (3.4.0: they
  // were asked for at the next twenty minutes. Opened as the server came back — after every update — the app said "No
  // information" of every channel till then, with nothing on now on Home and Live TV.)
  var lateT = 0, lateAt = 0, lateOf = 0;
  if (V.on) V.on('catalog', function () {
    clearTimeout(lateT);
    lateT = setTimeout(function () {
      if (!S.profile || loading || !loadedAt || S.catalogLoading || Date.now() - lateAt < 60000) return;
      var without = 0, all = 0, l = S.live || [];
      // (Not event channels: thousands of those have something some other day. And a few have nothing in these hours.)
      for (var i = 0; i < l.length; i++) if (l[i].E && !l[i].evc) { all++; if (!now[l[i].k]) without++; }
      if (without < 20 || without < all * 0.05 || without === lateOf) return;
      lateOf = without; lateAt = Date.now();
      load();
    }, 1500);
  });

  /**
   * Placeholder listings for a channel with no guide data (Admin → TV guides): hour-long blocks named after the
   * channel (or its event), so the guide isn't blank. Made on the spot, never stored. Marked ph: 1.
   */
  var phOn = function (it) { return it && !it.E && !it.lk && it.es !== 'none' && (it.t === 'live' || it.t === 'radio') && !(S.settings && S.settings.epgPlaceholders === false); }; // (an event channel with nothing on says so instead)
  function placeholders(it, from, to) {
    var out = [];
    var t = Math.floor(from / 3600e3) * 3600e3;
    var title = it.ev || it.n;
    for (; t < to; t += 3600e3) out.push({ s: t, e: t + 3600e3, t: title, ph: 1 });
    return out;
  }
  function listFor(it) {
    if (!it) return null;
    var k = it.t === 'catchup' ? it.catchupOf : it.k;
    if (now[k]) { var ent = V.entry(k) || it; if (!ent.sh) return now[k]; return shifted[k] || (shifted[k] = shift(ent, now[k])); }
    var c = V.entry(k) || it;
    if (phOn(c)) { var t = Date.now(); return placeholders(c, t - 3 * 3600e3, t + 8 * 3600e3); }
    return null;
  }

  return {
    load: load,
    /** Is there anything from the guide yet? (Until it comes, looking through every channel for what's on finds nothing.) */
    any: function () { return anyNow; },
    has: function (it) { return !!(it && (it.E || now[it.k])); },
    /** Its listings as they came, moved by its time shift, or null (nothing made up); the same list until version() goes up. */
    // (Asked of every channel by some pages: only one with a time shift, or a past programme's, needs its entry looked up. 3.2.0)
    listed: function (it) { var l = it && now[it.k]; return !l ? null : it.sh || it.t !== 'live' ? listFor(it) : l; },
    version: function () { return ver; },
    placeholders: function (it, from, to) { return phOn(it) ? placeholders(it, from, to) : []; },
    /** Listings sent separately (a locked channel's, once the parental PIN is entered). */
    inject: function (map) { ver++; Object.keys(map || {}).forEach(function (k) { anyNow = true; now[k] = map[k]; delete shifted[k]; ranges.delete(k); }); },
    nowNext: function (it, t) {
      t = t || Date.now();
      var list = listFor(it);
      if (!list) return { now: null, next: null };
      for (var i = 0; i < list.length; i++) {
        var p = list[i];
        if (p.e <= t) continue;
        if (p.s <= t) return { now: p, next: list[i + 1] || null };
        return { now: null, next: p };
      }
      return { now: null, next: null };
    },
    upcoming: function (it, n) {
      var list = listFor(it) || [];
      var t = Date.now();
      return list.filter(function (p) { return p.s > t; }).slice(0, n || 8);
    },
    earlier: function (it) {
      var list = listFor(it) || [];
      var t = Date.now();
      return list.filter(function (p) { return p.e <= t; }).reverse();
    },
    /** Programmes for many channels between two times. Resolves to {key: [programmes]} (failed: true when some couldn't be had just now). */
    range: function (keys, from, to) {
      var need = keys.filter(function (k) { var r = ranges.get(k); var it = V.entry(k); return !(r && r.from <= from && r.to >= to) && !(it && !it.E && !now[k]); });
      var done = function () {
        var out = {};
        keys.forEach(function (k) {
          var r = ranges.get(k); var it = V.entry(k);
          // (Moved by the channel's time shift first, then cut to the window asked for.)
          var l = (r ? shift(it, r.list) : (listFor(it) || [])).filter(function (p) { return p.e > from && p.s < to; });
          out[k] = !l.length || (l[0] && l[0].ph) ? (phOn(it) ? placeholders(it, from, to) : []) : l;
        });
        return out;
      };
      if (!need.length) return Promise.resolve(done());
      var chunks = [];
      for (var i = 0; i < need.length; i += 150) chunks.push(need.slice(i, i + 150));
      var f = from - 3600e3, t2 = to + 3600e3;
      // (The server sends at most 3 days at a time for many channels: a longer stretch is asked for in pieces.)
      var spans = [];
      for (var a = f; a < t2; a += 2.5 * 86400e3) spans.push([a, Math.min(t2, a + 2.5 * 86400e3)]);
      return Promise.all(chunks.map(function (c) {
        // (The server's times are the guide's own; a channel shown shifted by some hours needs that much more each side.)
        var sh = Math.max.apply(null, [0].concat(c.map(function (k) { var e = V.entry(k); return e && e.sh ? Math.abs(e.sh) : 0; }))) * 3600e3;
        return Promise.all(spans.map(function (sp, i) { return V.api('/api/epg/range?keys=' + c.map(encodeURIComponent).join(',') + '&from=' + (i === 0 ? sp[0] - sh : sp[0]) + '&to=' + (i === spans.length - 1 ? sp[1] + sh : sp[1])); })).then(function (js) {
          c.forEach(function (k) {
            var seen = {}, list = [];
            js.forEach(function (j) { (j[k] || []).forEach(function (p) { if (!seen[p.s]) { seen[p.s] = 1; list.push(p); } }); });
            list.sort(function (x, y) { return x.s - y.s; });
            ranges.set(k, { from: f, to: t2, list: list });
          });
        });
      })).then(done, function () {
        // (What's here already, marked as not all of it: the pages ask again instead of saying "No listings" for good.)
        var out = done();
        Object.defineProperty(out, 'failed', { value: true });
        return out;
      });
    },
    search: function (q) { return V.api('/api/epg/search?q=' + encodeURIComponent(q)); },
    clear: function () { now = {}; ver++; anyNow = false; shifted = {}; ranges.clear(); loadedAt = 0; loading = null; },
  };
})();
