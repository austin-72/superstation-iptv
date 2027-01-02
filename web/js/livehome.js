/* Live TV's first page, "For you" (3.2.0): your favourites and what you watched last with what's on each, the games on
   now, films on now, what's on the channels people know, and the best of tonight. One press plays any of them. The list
   of every channel, by number or as suggested, is "All channels" beside it (browse.js). */
'use strict';
(function () {
  var NOTHING = /^\s*((paid|sponsored) program|infomercial|tele-?shopping|sign[\s-]*(off|on)\b|off[\s-]*air|close[\s-]*down|channel no longer|no (programme|program|broadcast|signal|event|information)|to be announced|station (is )?closed|sendepause|sendeschluss|\.?programmes? start at|fin des programmes)|paid programming/i;
  var nowOf = function (c) { var l = V.epg.listed ? V.epg.listed(c) : null, p = l || !V.epg.listed ? V.epg.nowNext(c).now : null; return p && !p.ph ? p : null; };
  /** What's next on a channel whose programme has three minutes to go, or null: that's what somebody choosing now will see. (3.4.0) nn: V.epg.nowNext's. */
  V.soonOn = function (nn) { var p = nn && nn.now, x = nn && nn.next, t = Date.now(); return p && !p.ph && x && !x.ph && p.e - t < 3 * 60000 && x.s - t < 5 * 60000 && x.s > t ? x : null; };
  var leftOf = function (p) { return V.fmtLeft((p.e - Date.now()) / 1000); };
  var pct = function (p) { return V.clamp((Date.now() - p.s) / (p.e - p.s), 0, 1) * 100; };
  var tidy = function (t) { return String(t || '').replace(/^\s*(live|new)\s*:\s*/i, ''); };
  V.liveTidy = tidy;

  /** Your channels: favourites in your order, then the ones watched last. A station's copies once. */
  V.yourChannels = function (type) {
    var seen = {}, out = [];
    V.favChannels(type || 'live').concat(V.recentChannels().filter(function (c) { return c.t === (type || 'live'); })).forEach(function (c) {
      if (seen[c.k] || (c.fk && seen['f:' + c.fk] && !V.inList('favs', c.k)) || V.inList('hidden', c.k)) return;
      seen[c.k] = 1; if (c.fk) seen['f:' + c.fk] = 1;
      out.push(c);
    });
    return out;
  };

  /**
   * What's on now, looked for once a minute: { games, films, known }, each [{ c, p, it (the film) }], best first. A game or a
   * film on several channels is on the one people know best. known: the channels people know, in that order, with something on.
   */
  var memo = { stamp: '', v: null };
  V.liveNow = function () {
    var hid = S.data.hidden || [];
    var stamp = [Math.floor(Date.now() / 60000), S.catalogStamp, V.epg.version ? V.epg.version() : 0, (S.data.favs || []).length, hid.length].join('|');
    if (memo.stamp === stamp) return memo.v;
    // (Not by way of the order of every channel, which takes a TV a while with 33,000: only those with a game, a known film
    // or a known channel's programme on are ranked. A station's copies share its listings — epg.js — looked at once.)
    var hidden = null, live = S.live, n = live.length, t = Date.now(), games = [], films = [], known = [], seen = {}, i, on = new Map(), cand = [];
    if (hid.length) { hidden = {}; for (i = 0; i < hid.length; i++) hidden[hid[i]] = 1; }
    for (i = 0; i < n; i++) {
      var c0 = live[i], l = c0.E && V.epg.listed ? V.epg.listed(c0) : null, p0;
      if (!l || (hidden && hidden[c0.k])) continue;
      p0 = on.get(l);
      if (p0 === undefined) { p0 = null; for (var q = 0; q < l.length; q++) if (l[q].e > t) { if (l[q].s <= t) p0 = l[q]; break; } on.set(l, p0); }
      if (!p0 || p0.ph || !(c0.fm || p0.g || p0.m) || (c0.lk && V.parental && !V.parental.open(c0))) continue;
      cand.push({ c: c0, p: p0, r: V.chanRank(c0), i: i });
    }
    cand.sort(function (x, y) { return y.r - x.r || x.i - y.i; });
    for (i = 0; i < cand.length; i++) {
      var c = cand[i].c, p = cand[i].p, left, id;
      left = (p.e - t) / 60000;
      if (p.g && left > 4) {
        id = 'g:' + V.norm(p.gt || tidy(p.t)) + '|' + p.s; // (gt: who plays, of one called "Live: NBA Basketball": two of those at seven are two)
        // (On a channel few here know, and nothing says it's live: likely an old one shown again.)
        var isLive = c.evc || /^\s*live\b/i.test(p.t);
        if (!seen[id]) { seen[id] = 1; games.push({ c: c, p: p, w: (p.g + (c.fm || 0) * 0.6) * (isLive || c.fm >= 25 ? 1 : 0.6) }); }
      } else if (p.m && left > 12) {
        var it = V.entry(p.m);
        id = 'm:' + p.m;
        // (One that has just begun before one that's nearly over.)
        if (it && !seen[id]) { seen[id] = 1; films.push({ c: c, p: p, it: it, w: (it.fm || 0) * 1.3 + (c.fm || 0) * 0.5 + (t - p.s < 15 * 60000 ? 10 : 0) - Math.max(0, 45 - left) * 0.8 }); }
      }
      if (c.fm && known.length < 60 && !(c.fk && seen['c:' + c.fk]) && !NOTHING.test(p.t)) { if (c.fk) seen['c:' + c.fk] = 1; known.push({ c: c, p: p }); }
    }
    var top = function (a, b) { return b.w - a.w; };
    memo = { stamp: stamp, v: { games: games.sort(top), films: films.sort(top), known: known } };
    return memo.v;
  };
  V.on('epg', function () { memo.stamp = ''; });

  // ---------------------------------------------------------------- your city's own stations
  // "NBC 5 CHICAGO IL (WMAQ)", "NBC 05 (WMAQ) CHICAGO", "ABC (WLS) Chicago": two thousand of them, numbered by network. The
  // city is chosen once (kept with the profile), and its stations are on "For you" and first in Local channels.
  var NETS = ['ABC', 'CBS', 'FOX', 'NBC', 'PBS', 'CW', 'MY'];
  var STATE = ' AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY ';
  function station(n) {
    var m = /^\s*(?:USA?\s*[:|\-]\s*)?(ABC|CBS|NBC|FOX|PBS|CW|MY)\b[\s\-]*(?:\d{1,2}(?:\/\d+)?\b)?\s*(.*)$/i.exec(n);
    if (!m) return null;
    var call = /[(\[]\s*([KW][A-Z]{2,3})(?:[\s\-]*(?:DT|CD|LD|TV|D)\d?)?\s*[)\]]/.exec(m[2]), rest = m[2].replace(/\([^)]*\)/g, ' ').replace(/[[\]]/g, ' ').replace(/\b(?:HD|FHD|SD|PLUS|LQ|HEVC|RAW)\b/g, ' ').replace(/\s+/g, ' ').trim();
    var st = /[\s,]([A-Z]{2})$/.exec(rest);
    st = st && STATE.indexOf(' ' + st[1] + ' ') >= 0 ? st[1] : '';
    if (st) rest = rest.slice(0, -3).replace(/[\s,]+$/, '');
    rest = rest.split(/\s*[\/]\s*/)[0];
    return /\d/.test(rest) ? null : { net: m[1].toUpperCase(), call: call ? call[1] : '', city: rest, st: st };
  }
  var areaMemo = { stamp: '', list: [], by: {} };
  /** The cities with stations here: [{ id: 'chicago|IL', n: 'Chicago, IL', items: [every channel], best: [one a network] }], A–Z. */
  V.localAreas = function () {
    var stamp = S.catalogStamp + '|' + S.live.length;
    if (areaMemo.stamp === stamp) return areaMemo.list;
    var got = [], byCall = {}, states = {}, by = {}, list = [];
    S.live.forEach(function (c) {
      if (!c.sc || c.sc.indexOf('g:local') < 0) return;
      var x = station(c.n);
      if (!x) return;
      x.c = c; x.key = V.norm(x.city).replace(/^(ft|fort) /, 'fort ').replace(/^(st|saint) /, 'st ');
      got.push(x);
      if (x.key && x.st) { if (x.call && !byCall[x.call]) byCall[x.call] = x; (states[x.key] = states[x.key] || {})[x.st] = 1; }
    });
    got.forEach(function (x) {
      var at = x.st ? x : x.call && byCall[x.call] || null;
      if (!at) { var ss = states[x.key] ? Object.keys(states[x.key]) : []; if (ss.length !== 1) return; at = { key: x.key, st: ss[0], city: x.city }; }
      var id = at.key + '|' + at.st, a = by[id] || (by[id] = { id: id, city: at.city, st: at.st, nets: {}, items: [] });
      a.items.push(x.c);
      if (!a.nets[x.net] || V.chanRank(x.c) > V.chanRank(a.nets[x.net])) a.nets[x.net] = x.c;
    });
    for (var id in by) {
      var a = by[id];
      a.best = NETS.map(function (n) { return a.nets[n]; }).filter(Boolean);
      if (a.best.length < 2) continue;
      a.n = a.city.toLowerCase().replace(/(^|[\s.\-])([a-z])/g, function (m, p, l) { return p + l.toUpperCase(); }) + ', ' + a.st;
      list.push(a);
    }
    list.sort(function (x, y) { return V.nameCmp(x.n, y.n); });
    areaMemo = { stamp: stamp, list: list, by: by };
    return list;
  };
  V.localArea = function () { var id = V.pref('localArea'); if (!id || id === '-') return null; return V.localAreas().filter(function (a) { return a.id === id; })[0] || null; };
  // (Which channels are its own, for the order: asked of every channel, so kept. Not while the cities are being worked out,
  // which asks for the order itself.)
  var mineMemo = { stamp: '', is: {} }, going = false;
  V.isLocal = function (c) {
    if (going || !V.pref('localArea') || V.pref('localArea') === '-') return false;
    var stamp = V.pref('localArea') + '|' + S.catalogStamp + '|' + S.live.length;
    if (mineMemo.stamp !== stamp) {
      going = true;
      var a = V.localArea(), is = {};
      going = false;
      if (a) a.best.forEach(function (x) { is[x.k] = 1; });
      mineMemo = { stamp: stamp, is: is };
    }
    return !!mineMemo.is[c.k];
  };
  /** A network's feed or another city's station with programme x on: your own station of that network, or null. */
  V.localFor = function (c, x) {
    var a = V.localArea(), m = a && /^(?:l:)?(abc|cbs|fox|nbc|pbs|cw)/.exec(c.fk || ''), own = m && a.nets[m[1].toUpperCase()];
    if (!own || !/^(l:.*|abc|cbs|fox|nbc|pbs|cw)(-w)?$/.test(c.fk)) return null;
    // (Another programme at that time there: not that one. Further ahead than what's here says, the network's own is likely.)
    var l = V.epg.listed ? V.epg.listed(own) : null, p = l && l.filter(function (y) { return y.s <= x.s && y.e > x.s; })[0];
    return p && V.norm(tidy(p.t)) !== V.norm(tidy(x.t)) ? null : own;
  };
  /** Choosing the city: a list with a search. done(): after it's been chosen. */
  V.chooseArea = function (done) {
    var cur = V.pref('localArea') || '', list = V.localAreas();
    var btn = function (id, n, c) { return '<button class="grp' + (id === cur ? ' on' : '') + '" data-area="' + V.esc(id) + '"' + (id === cur ? ' aria-current="true"' : '') + '><span class="truncate">' + V.esc(n) + '</span><small>' + (c || '') + '</small></button>'; };
    V.dialog({ title: V.t('Your local channels'), cls: 'lib-sheet live-sheet', body: '<label class="lib-find">' + V.icon('search') + '<input type="search" class="input" data-afind placeholder="' + V.t('Find your city') + '" aria-label="' + V.t('Find your city') + '"></label><div class="lib-list">' + btn('-', V.t('Every city')) + list.map(function (a) { return btn(a.id, a.n, a.best.length); }).join('') + '</div>',
      onOpen: function (d) {
        var inp = V.$('[data-afind]', d);
        inp.addEventListener('input', function () { var q = V.norm(inp.value); V.$$('.grp', d).forEach(function (b) { b.hidden = !!q && (' ' + V.norm(b.firstChild.textContent)).indexOf(' ' + q) < 0; }); });
        d.addEventListener('click', function (e) { var b = e.target.closest('[data-area]'); if (!b) return; V.setPref('localArea', b.getAttribute('data-area')); d.close(); if (done) done(); });
        var on = V.$('.grp.on', d); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'center' });
      } });
  };

  // ---------------------------------------------------------------- tiles
  var tile = function (o) {
    return '<a class="lh-c' + (o.cls ? ' ' + o.cls : '') + '" href="#/channel/' + encodeURIComponent(o.c.k) + '" data-k="' + V.esc(o.c.k) + '"' + (o.s ? ' data-s="' + o.s + '"' : '') + ' aria-label="' + V.esc(o.label) + '" draggable="false">' + o.art +
      '<span class="lh-m"><b class="lh-t truncate">' + V.esc(o.title) + '</b><span class="lh-s truncate">' + o.sub + '</span>' + (o.p ? '<span class="lh-p"><span class="bar"><i style="width:' + pct(o.p) + '%"></i></span><small class="dim num">' + V.esc(leftOf(o.p)) + '</small></span>' : '') + '</span>' + (o.end || '') + '</a>';
  };
  var chanArt = function (c) { return V.art(c.i, c.n, 'art lh-logo'); };
  var chanTile = function (c) {
    var p = nowOf(c), soon = p ? V.soonOn(V.epg.nowNext(c)) : null, playing = V.watch && V.watch.it && V.watch.it.k === c.k, locked = c.lk && !V.parental.open(c);
    var sub = locked ? V.icon('lock', 'tiny') + ' ' + V.t('Locked') : soon ? '<b class="num lh-w">' + V.fmtClock(soon.s) + '</b> ' + V.esc(tidy(soon.t)) : p ? V.esc(tidy(p.t)) : c.ev ? V.eventLabel(c) : '<span class="dim">' + V.esc(c.es === 'none' ? V.t('No event right now') : V.catLabel ? V.catLabel(c) : c.g) + '</span>';
    return tile({ c: c, cls: playing ? 'on' : '', art: chanArt(c), title: c.n, sub: sub, p: locked || soon ? null : p, s: p ? p.s : 0, label: c.n + (p ? V.t(', now: {t}', { t: tidy(p.t) }) : '') });
  };
  var gameTile = function (x) {
    var live = /^\s*live\b/i.test(x.p.t) || x.c.es === 'live', about = V.aboutGame ? V.aboutGame(x.p) : '';
    return tile({ c: x.c, cls: 'lh-g1', art: chanArt(x.c), title: V.gameName(x.p.gt || x.p.t), sub: (live ? '<b class="ev-live">' + V.t('Live') + '</b> ' : '') + V.esc(x.c.n) + (about ? ' · ' + V.esc(about) : ''), p: x.p, s: x.p.s, label: V.gameName(x.p.gt || x.p.t) + ', ' + V.t('{a} on {b}', { a: V.t('live now'), b: x.c.n }) });
  };
  var filmTile = function (x) {
    return tile({ c: x.c, cls: 'lh-f', art: V.art(x.it.i, x.it.n, 'art lh-poster'), title: x.it.n, sub: (x.it.y ? '<span class="num">' + x.it.y + '</span> · ' : '') + V.esc(x.c.n), p: x.p, s: x.p.s, label: x.it.n + ', ' + V.t('{a} on {b}', { a: leftOf(x.p), b: x.c.n }) });
  };
  var laterTile = function (x) {
    var c = x.c, it = x.x.m && V.entry(x.x.m), rem = V.hasReminder(c, x.x);
    return tile({ c: c, cls: 'lh-l' + (it ? ' lh-f' : ''), art: it ? V.art(it.i, it.n, 'art lh-poster') : chanArt(c), s: x.x.s, title: it ? it.n : x.x.tt || x.x.t, sub: '<b class="num lh-w">' + V.fmtClock(x.x.s) + '</b> ' + V.esc(c.n), label: (it ? it.n : x.x.tt || x.x.t) + ', ' + V.t('{a} on {b}', { a: V.fmtClock(x.x.s), b: c.n }), end: rem ? V.icon('bellf', 'tiny') : '' });
  };
  /** "NFL: Harbour City @ Millbrook" → "Harbour City @ Millbrook": the game, without what's before it. */
  V.gameName = function (t) {
    t = tidy(t);
    var parts = t.split(/\s+[-–|:]\s+|:\s+/), i;
    if (parts.length > 1) for (i = 0; i < parts.length; i++) if (/\s(vs?\.?|@|at|x)\s/i.test(parts[i])) return parts[i];
    return t;
  };

  // ---------------------------------------------------------------- the page
  /** The best of what's on later: tonight before five, the next hours after. → [{ x, c }], in the order they start. */
  function tonight(v) {
    var now = Date.now(), d = new Date(), eve = d.getHours() < 17 && d.getHours() >= 5, from = eve ? new Date(d.getFullYear(), d.getMonth(), d.getDate(), 18).getTime() : now + 10 * 60000;
    var to = eve ? from + 5.5 * 3600000 : now + 6 * 3600000, films = [], games = [], seen = {};
    v.items.forEach(function (x) {
      if (x.s < from || x.s > to || x.rr || x.w < 30) return;
      var c = V.laterChannel ? V.laterChannel(x) : V.entry(x.k), id = x.m || (x.tt || x.t);
      if (!c || (x.kind === 'film' && !(x.m && V.entry(x.m)))) return;
      (x.kind === 'film' ? films : games).push({ x: x, c: c, id: id });
    });
    var best = function (l, n) { return l.sort(function (a, b) { return b.x.w - a.x.w; }).filter(function (o) { if (seen[o.id]) return false; seen[o.id] = 1; return true; }).slice(0, n); };
    films = best(films, 9); games = best(games, 5);
    var out = games.concat(films.slice(0, 9 - games.length)).sort(function (a, b) { return a.x.s - b.x.s; });
    return { title: eve ? V.t('Tonight') : V.t('On later'), items: out };
  }
  V.liveHome = function (box) {
    var data = {}, html = {}, night = null;
    box.innerHTML = '<div class="lh"></div>';
    var root = V.$('.lh', box), ORDER = ['yours', 'local', 'games', 'now', 'films', 'later', 'ask'];
    var small = window.innerWidth <= 760;
    // (On a TV the names aren't links: a stop more for the remote at each of them, and the groups are beside them. All that's
    // on later has a tile at the end.)
    var section = function (id, title, items, inner, more) {
      data[id] = items;
      return items.length ? '<section class="lh-r" data-row="lh-' + id + '" aria-label="' + V.esc(title) + '"><h2>' + (more && !V.tvMode ? '<a href="' + more + '">' + V.esc(title) + ' ' + V.icon('next') + '</a>' : V.esc(title)) + '</h2><div class="lh-g">' + inner + '</div></section>' : '';
    };
    /** Each part's drawing put in place where it changed; what had the focus keeps it. */
    var put = function (id, h) {
      var sig = h.replace(/width:[\d.]+%|<small class="dim num">[^<]*<\/small>/g, ''); // (how far along each is moves on by itself: tick)
      if (html[id] === sig) return;
      html[id] = sig;
      var was = V.$('[data-row="lh-' + id + '"]', root), ae = document.activeElement, k = was && was.contains(ae) ? ae.getAttribute('data-k') : null;
      var tmp = document.createElement('div');
      tmp.innerHTML = h;
      var is = tmp.firstElementChild;
      if (was && is) root.replaceChild(is, was);
      else if (was) root.removeChild(was);
      else if (is) { var next = null; for (var i = ORDER.indexOf(id) + 1; i < ORDER.length && !next; i++) next = V.$('[data-row="lh-' + ORDER[i] + '"]', root); root.insertBefore(is, next); }
      if (k && is) { var f = V.$('[data-k="' + k.replace(/"/g, '\\"') + '"]', is) || V.$('.lh-c', is); if (f) f.focus({ preventScroll: true }); }
    };
    var draw = function () {
      var mine = V.yourChannels('live'), favN = V.favChannels('live').length, shown = {};
      mine = mine.slice(0, small ? 8 : V.tvMode ? 9 : Math.max(9, Math.min(12, Math.ceil(favN / 3) * 3)));
      mine.forEach(function (c) { shown[c.k] = 1; if (c.fk) shown['f:' + c.fk] = 1; });
      put('yours', section('yours', V.t('Your channels'), mine, mine.map(chanTile).join(''), favN > mine.length ? '#/live?g=__fav' : ''));
      var area = V.localArea(), local = area ? area.best.filter(function (c) { return !shown[c.k]; }) : [];
      local.forEach(function (c) { shown[c.k] = 1; if (c.fk) shown['f:' + c.fk] = 1; });
      if (area) Object.keys(area.nets).forEach(function (n) { shown['f:' + n.toLowerCase()] = 1; }); // (not the network's own feed as well)
      put('local', section('local', area ? V.t('Local channels: {city}', { city: area.n }) : '', local, local.map(chanTile).join(''), '#/live?g=' + encodeURIComponent('g:local')));
      var on = V.liveNow(), games = on.games.filter(function (x) { return x.w >= 34; }).slice(0, 6), films = on.films.filter(function (x) { return x.w >= 30; }).slice(0, 6);
      put('games', section('games', V.t('Games on now'), games.map(function (x) { return x.c; }), games.map(gameTile).join(''), V.smart && V.smart.on() ? '#/live?g=' + encodeURIComponent('g:sports') : ''));
      put('films', section('films', V.t('Movies on now'), films.map(function (x) { return x.c; }), films.map(filmTile).join(''), V.smart && V.smart.on() ? '#/live?g=' + encodeURIComponent('g:movies') : ''));
      games.concat(films).forEach(function (x) { shown[x.c.k] = 1; if (x.c.fk) shown['f:' + x.c.fk] = 1; });
      var known = on.known.filter(function (x) { return !shown[x.c.k] && !(x.c.fk && shown['f:' + x.c.fk]); }).slice(0, 12).map(function (x) { return x.c; });
      if (!known.length) known = V.chanOrder(S.live).filter(function (c) { return !shown[c.k] && !V.eventEmpty(c); }).slice(0, 12); // (no guide at all, or none of these known: the channels in their order)
      put('now', section('now', mine.length ? V.t('On other channels') : V.t('On now'), known, known.map(chanTile).join(''), '#/live?g='));
      // (Asked at the foot of the page, until it's answered: "Every city" is an answer.)
      put('ask', !V.pref('localArea') && S.settings.smart && S.settings.smart.region === 'US' && S.sgroups && S.sgroups.live && (S.sgroups.live.get('g:local') || []).length > 40 ? '<div class="lh-ask" data-row="lh-ask"><button class="btn" data-area-ask>' + V.icon('tv') + ' ' + V.t('Add your local channels') + '</button></div>' : '');
      if (night) put('later', section('later', night.title, night.items, night.items.slice(0, V.tvMode ? 8 : 9).map(laterTile).join('') + (V.tvMode ? '<a class="lh-c lh-all" href="#/onlater" aria-label="' + V.t('On later') + ': ' + V.t('See all') + '"><span class="lh-m"><b class="lh-t">' + V.t('See all') + ' ' + V.icon('next') + '</b></span></a>' : ''), '#/onlater'));
    };
    draw();
    var there = function () { return document.documentElement.contains(root); };
    if (S.live.length) V.laterBest().then(function (v) { if (!there()) return; night = tonight(v); draw(); }, function () {});
    root.addEventListener('click', function (e) {
      if (e.target.closest('[data-area-ask]')) { V.chooseArea(function () { draw(); var f = V.$('[data-row="lh-local"] .lh-c', root); if (f) { f.focus({ preventScroll: true }); f.parentNode.parentNode.scrollIntoView({ block: 'center' }); } }); return; }
      var a = e.target.closest('.lh-c');
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
      var c = V.entry(a.getAttribute('data-k')), id = a.closest('[data-row]').getAttribute('data-row').slice(3);
      if (!c) return;
      e.preventDefault();
      if (id === 'later') { var x = data.later.filter(function (o) { return o.c.k === c.k && String(o.x.s) === a.getAttribute('data-s'); })[0]; if (x) V.openLater(c, x.x); return; }
      V.play(c, { list: data[id] });
    });
    // (OK held on a TV, the right button of a mouse, on something that's on later: its reminder first. The others: ui.js.)
    root.addEventListener('contextmenu', function (e) {
      var a = e.target.closest('.lh-l'), c = a && V.entry(a.getAttribute('data-k')), x = c && data.later.filter(function (o) { return o.c.k === c.k && String(o.x.s) === a.getAttribute('data-s'); })[0];
      if (x) { e.preventDefault(); e.stopPropagation(); V.programmeMenu(a, c, x.x); }
    });
    var off = [V.on('epg', function () { if (there()) draw(); }), V.on('data', function (f) { if ((f === 'favs' || f === 'history' || f === '*') && there()) draw(); }), V.on('reminders', function () { if (there()) draw(); })];
    var tick = setInterval(function () {
      // (Not behind a channel that fills the screen: a TV has enough to do with the picture.)
      if (document.hidden || !there() || (V.watch && V.watch.it && !V.watch.mini)) return;
      draw();
      V.$$('.lh-c', root).forEach(function (a) { var c = V.entry(a.getAttribute('data-k')), p = c && nowOf(c), b = V.$('.bar i', a), t = V.$('.lh-p small', a); if (p && b && String(p.s) === a.getAttribute('data-s')) { b.style.width = pct(p) + '%'; if (t) t.textContent = leftOf(p); } });
    }, 30000);
    return { root: root, stop: function () { clearInterval(tick); off.forEach(function (f) { if (typeof f === 'function') f(); }); } };
  };
})();
