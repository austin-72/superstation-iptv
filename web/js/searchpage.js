/* Search: titles, channels and episodes as you type (typos forgiven), TV listings, voice input, recent searches. */
'use strict';
V.route('search', function (view, r) {
  var q0 = r.q.get('q') || '';
  var voice = window.SpeechRecognition || window.webkitSpeechRecognition;
  var oskWanted = V.tvMode || !(V.device && V.device.touch);
  // (3.1.3: the on-screen keyboard is beside the results where there's room, not on top of them: on a TV, everything
  // found was under it, off the screen, until the keyboard was closed.)
  view.innerHTML = '<h1 class="sr-only">' + V.t('Search') + '</h1><div class="search-page"><form class="search-box" role="search"><span class="sb-i">' + V.icon('search') + '</span>' +
    '<input type="search" class="input" data-q placeholder="' + V.t('Movies, series, channels, people…') + '" aria-label="' + V.t('Search') + '" autocomplete="off" enterkeyhint="search" value="' + V.esc(q0) + '">' +
    (voice ? '<button type="button" class="icon-btn" data-voice aria-label="' + V.t('Search by voice') + '">' + V.icon('mic') + '</button>' : '') +
    // (An on-screen keyboard for a TV remote with no keys to type with — and anyone else who'd rather; not on a phone,
    // which has its own.)
    (oskWanted ? '<button type="button" class="icon-btn" data-osk aria-label="' + V.t('On-screen keyboard') + '" aria-expanded="false" aria-controls="sr-osk">' + V.icon('keyboard') + '</button>' : '') +
    '</form><div class="sr-cols">' + (oskWanted ? '<div class="sr-side" hidden><div class="sr-osk" id="sr-osk" role="group" aria-label="' + V.t('On-screen keyboard') + '" hidden></div><div class="sr-sugg"></div></div>' : '') + '<div class="search-out"></div></div></div>';
  var input = V.$('[data-q]', view), out = V.$('.search-out', view), side = V.$('.sr-side', view), sugg = V.$('.sr-sugg', view);
  var epgReq = 0, peopleReq = 0, rec = null, partial = false, ranLen = 0;
  // Voice input still listening when the page is left: stop it (a late result would search on another page).
  V.pageCleanup = function () { epgReq++; peopleReq++; if (rec) { try { rec.abort(); } catch (e) {} rec = null; } };
  var hiddenK = function (it) { return V.inList('hidden', it.k); };
  /** Nothing typed yet: what was searched for before, categories to look in, and a few suggestions. */
  var idle = function () {
    V.panelBack(null);
    var recent = S.data.searches.slice(0, 10);
    var trending = (S.recs && S.recs.top || []).slice(0, 12).map(V.entry).filter(Boolean);
    var cats = V.smart && V.smart.on() ? V.browseWords(14) : [];
    if (V.kidMode && V.kidMode()) { V.kidStart(out); return; } // (a child's: kidshome.js)
    out.innerHTML = (recent.length ? '<div class="sr-recent-h"><h2>' + V.t('Recent searches') + '</h2><button class="btn sm ghost" data-clear-s>' + V.t('Clear all') + '</button></div><div class="chips">' + recent.map(function (x) { return '<span class="chip"><button class="chip-b" data-s="' + V.esc(x) + '">' + V.icon('clock', 'tiny') + ' ' + V.esc(x) + '</button><button class="x" data-del-s="' + V.esc(x) + '" aria-label="' + V.t('Remove “{esc}” from recent searches', { esc: V.esc(x) }) + '">' + V.icon('x') + '</button></span>'; }).join('') + '</div>' : '') +
      (cats.length ? '<h2 class="sr-h">' + V.t('Look in') + '</h2><div class="chips sr-look">' + cats.map(function (c) { return '<button type="button" class="chip" data-s="' + V.esc(c) + '">' + V.esc(c) + '</button>'; }).join('') + '</div>' : '') + '<div class="sr-rows"></div>';
    var row = V.row({ id: 'sugg', title: V.t('Suggestions for you'), items: trending });
    if (row) V.$('.sr-rows', out).appendChild(row);
    if (sugg) sugg.innerHTML = '';
  };
  var run = function (q) {
    if (!document.contains(view)) return; // (another page by now)
    q = q.trim();
    history.replaceState(null, '', '#/search' + (q ? '?q=' + encodeURIComponent(q) : ''));
    V.router.current = location.hash; V.router.stack[Math.max(0, V.router.stack.length - 1)] = V.router.current;
    var launch = V.$('.pal-launch', view);
    if (launch) launch.hidden = !!q; // (what it finds is among the results: goTo)
    if (!q) { cur = null; peopleReq++; epgReq++; idle(); return; }
    // "with tom hanks", "directed by nolan": people only.
    var pq = V.peopleQuery(q), nq = V.norm(q);
    var D = { q: q, nq: nq, pq: pq, all: [], by: { movie: [], show: [], live: [], radio: [], episode: [] }, top: [], best: null, ph: null, main: null, like: null, cats: [], named: [], people: [], aka: [], about: [], games: null, tv: [], miss: [], pplF: null, wait: false, near: null, go: goTo(q) };
    cur = D; sel.cat = null; sel.dec = 0;
    // (Titles too when it's asked as a person — "with love", "director's cut" are titles as well.)
    var found = V.search.find(q, { limit: V.tvMode && nq.length < 3 ? 100 : 300, episodes: true });
    D.scores = found.scores || [];
    D.all = found;
    partial = !!found.partial; ranLen = S.items ? S.items.length : 0;
    // (Categories first: rank goes by them for the best match.)
    D.named = V.smart && V.smart.on() ? V.smart.matching(q) : [];
    // (What's called exactly that first: "comedy" is Comedy before Comedy Central.)
    var exact = function (d) { return V.smart.searchNames(d.id).indexOf(nq) >= 0 ? 0 : V.smart.called(d.id, nq) ? 1 : 2; };
    D.named = D.named.map(function (d, i) { return { d: d, e: exact(d), i: i }; }).sort(function (a, b) { return a.e - b.e || a.i - b.i; }).slice(0, 3).map(function (x) { return x.d; });
    rank(D);
    // "christmas movies", "90s comedy", "best horror", "new films", "movies like shrek": what's asked for, not a name.
    // ("star wars", "scary movie": a title that starts with exactly that is that title.)
    var ph = V.searchPhrase(q), first = D.top[0];
    if (ph && !ph.only && first && V.norm(first.n).lastIndexOf(nq, 0) === 0 && (first.t === 'movie' || first.t === 'show') && (ph.like || ph.f && ph.f.rest || ph.kind || ph.sort)) ph = null;
    if (ph && ph.f && ph.f.rest && !ph.f.genres.length) ph = null; // ("dune 1984": a title and its year, which search goes by)
    D.ph = ph;
    // A category's name ("christmas", "halloween", "netflix"): its films, series and channels, the best known first.
    if (ph && ph.rest && ph.rest !== nq) D.named = V.smart && V.smart.on() ? V.smart.matching(ph.rest) : [];
    if (ph && (ph.kind || ph.sort)) D.named = D.named.filter(function (d) { return V.smart.called(d.id, ph.rest); }).slice(0, 1);
    if (ph && !ph.like) {
      var f = ph.f;
      if (f && f.rest) D.main = { title: f.label, items: order(V.search.find(f.rest, { types: ['movie', 'show'], limit: 2000 }).filter(function (it) { return fits(it, ph); }), ph.sort, 200) };
      else if (f || ph.only) D.main = { title: f ? f.label : ph.label, items: order((ph.kind === 'show' ? [] : S.movies).concat(ph.kind === 'movie' ? [] : S.shows), ph.sort, 60, function (it) { return fits(it, ph); }) };
      if (D.main && !D.main.items.length) D.main = null;
    }
    if (ph && ph.like) {
      var like = V.search.find(ph.like, { types: ['movie', 'show'], limit: 5 })[0] || V.search.near(ph.like, { types: ['movie', 'show'], limit: 1 })[0];
      if (like) { D.like = like; alike(D, like); } else D.ph = ph = null;
    }
    // (3.0.10: while the server's part of the answer is still to come, nothing found here isn't "No matches" yet: that
    // showed for half a second before the films of each actor searched for.)
    D.wait = (pq ? pq.name : q).length >= 3;
    draw();
    suggest(D);
    // Actors, directors and creators; the other names titles go by; what they're about; a team's games (the server's), after
    // a short pause.
    var my2 = ++peopleReq;
    var who = pq ? pq.name : q;
    if (who.length >= 3) setTimeout(function () {
      if (my2 !== peopleReq) return;
      V.api('/api/search/extra?q=' + encodeURIComponent(who) + (pq ? '&people=only' + (pq.role ? '&role=' + pq.role : '') : '') + (D.best ? '&k=' + encodeURIComponent(D.best.k) : '')).then(function (x) {
        if (my2 !== peopleReq || cur !== D) return;
        // (Someone spelled nearly like that: only when no title is.)
        D.people = (x.people || []).filter(function (pp) { return !pp.near || pq || (!D.top.length && !D.go.length); });
        D.people.forEach(function (pp) { pp.sure = !!pq || sureOf(pp, D); });
        D.aka = (x.aka || []).map(V.entry).filter(Boolean).map(function (it) { return { it: it, s: 88 }; }).concat((x.akaMore || []).map(V.entry).filter(Boolean).map(function (it) { return { it: it, s: 62, loose: 1 }; }));
        D.about = (x.about || []).map(function (a) { return { name: a.name, items: a.keys.map(V.entry).filter(Boolean) }; }).filter(function (a) { return a.items.length; });
        if (x.games && x.games.length) D.games = { items: x.games, name: x.sport, sure: !!x.sure };
        if (x.plot && D.best && x.plot.k === D.best.k) D.plot = x.plot.t;
        rank(D);
        suggest(D);
        // "tom hanks comedy": nobody's called that — the person, then the genre or years as a filter on their titles.
        if (!D.people.length && ph && ph.f && ph.f.rest && ph.f.rest.length >= 3) {
          return V.api('/api/search/people?q=' + encodeURIComponent(ph.f.rest)).then(function (pp) {
            if (my2 !== peopleReq || cur !== D) return;
            D.wait = false; D.people = pp || []; D.people.forEach(function (o) { o.sure = 1; }); D.pplF = ph.f; draw(true);
          });
        }
        // (Nothing more than what's there already: not drawn again.)
        var more = D.people.length || D.aka.length || D.about.length || D.games || D.plot || !D.top.length;
        D.wait = false; if (more) draw(true); missing(D);
      }).catch(function () { if (my2 === peopleReq && cur === D && D.wait) { D.wait = false; draw(true); } });
    }, 180);
    // TV listings matching (from the guide), after a short pause.
    var my = ++epgReq;
    if (!pq && q.length >= 3 && S.live.length) setTimeout(function () {
      if (my !== epgReq) return;
      V.epg.search(q).then(function (hits) {
        if (my !== epgReq || cur !== D || !hits.length) return;
        D.tv = hits; draw(true);
      }).catch(function () {});
    }, 500);
  };
  /** The titles and channels found, by how well they match and how well known they are: the other names titles go by among them. */
  var rank = function (D) {
    var list = D.all.map(function (it, i) { return { it: it, s: D.scores[i] || 0, i: i }; }), at = {};
    list.forEach(function (x) { at[x.it.k] = x; });
    D.aka.forEach(function (x) {
      var s = x.s + V.search.fame(x.it), was = at[x.it.k];
      if (was) { if (s > was.s) was.s = s; } else if (!hiddenK(x.it)) { list.push(at[x.it.k] = { it: x.it, s: s, i: list.length, loose: x.loose }); }
    });
    list.sort(function (a, b) { return b.s - a.s || a.i - b.i; });
    Object.keys(D.by).forEach(function (t) { D.by[t] = []; });
    // (Each thing once — a channel in HD and SD, a film in two versions — except with only its kind chosen: all of them.)
    list.forEach(function (x) { if (D.by[x.it.t]) D.by[x.it.t].push(x.it); });
    D.ranked = V.search.once(list.map(function (x) { return x.it; }));
    D.top = D.ranked.filter(function (it) { return it.t !== 'episode'; });
    // The one that's meant, when it's clear: its name is what's typed, or starts with it and everybody knows it.
    var b = D.top[0], s0 = b ? at[b.k].s : 0, s1 = D.top[1] ? at[D.top[1].k].s : 0, same = b && V.norm(b.n) === D.nq;
    D.first = s0;
    // (A category called that — "disney" — or somebody: those, not a title that starts with it.)
    // ("comedy" is comedies before a channel called Comedy; "history" is the History channel, a category too.)
    var cats = D.named.filter(function (d) { return V.smart.called(d.id, D.nq); });
    D.genre = cats.some(function (d) { return d.k !== 'net'; }) && !cats.some(function (d) { return d.k === 'net' && V.norm(String(d.n).split(/[,&]/)[0]) === D.nq; });
    if (!same && (cats.length || D.people.some(function (pp) { return V.norm(pp.name) === D.nq; })) || (b && D.genre && b.t === 'live')) b = null;
    D.best = b && !D.pq && !hiddenK(b) && !at[b.k].loose && (same || (D.nq.length > 2 && (s0 >= 98 || (s0 >= 84 && s0 - s1 >= 8)))) ? b : null;
  };
  /** Is this person who's meant? Their whole name typed, or a surname that's no title. */
  var sureOf = function (pp, D) {
    if (pp.near) return true; // (only asked for when no title is found)
    var ws = V.norm(pp.name).split(' '), toks = D.nq.split(' ');
    if (!toks.every(function (t) { return ws.indexOf(t) >= 0; })) return D.first < 60;
    // (A surname that's a title too: whoever is better known. "spielberg" is him, not the documentary about him.)
    if (toks.length > 1 && V.norm(pp.name) !== D.nq && (pp.fm || 0) < 15) return false; // ("james bond" isn't James Bond III)
    return toks.length > 1 ? D.first < 116 || !D.best : D.first < 96 || (ws[ws.length - 1] === D.nq && !!D.best && (pp.fm || 0) > (D.best.fm || 0) + 8);
  };
  /** Films and series like one, from what the server knows of it. */
  var alike = function (D, it) {
    V.api('/api/alike', { body: { k: it.k, n: 60 } }).then(function (x) {
      if (cur !== D) return;
      var items = (x.keys || []).map(V.entry).filter(function (y) { return y && !hiddenK(y) && (!D.ph.kind || y.t === D.ph.kind); });
      D.main = items.length ? { title: V.t('Like “{name}”', { name: it.n }), items: items } : { title: it.n, items: [it] }; // (nothing's known to be like it: itself, at least)
      draw(true);
    }).catch(function () {});
  };
  // ("Not in your lists": films and series of that name TMDB knows, to be told when one arrives. Asked for once typing has
  // stopped a moment, and not when what's typed is here.)
  var missT = null;
  var missing = function (D) {
    clearTimeout(missT);
    if (!S.settings.tmdb || V.areaOff('wishlist') || (S.profile && S.profile.guest) || D.pq || D.nq.length < 4) return;
    if (D.ph && (D.ph.only || D.ph.like || D.ph.f || D.named.length)) return;
    if (D.top.some(function (it) { return (it.t === 'movie' || it.t === 'show') && V.norm(it.n).replace(/^(the|a|an) /, '') === D.nq.replace(/^(the|a|an) /, ''); })) return;
    missT = setTimeout(function () {
      if (cur !== D || !document.contains(view)) return;
      V.api('/api/wishlist/search?q=' + encodeURIComponent(D.q)).then(function (x) {
        if (cur !== D) return;
        var toks = D.nq.split(' ');
        var list = (x.results || []).filter(function (y) { var n = ' ' + V.norm(y.n); return toks.every(function (t) { return n.indexOf(t) >= 0; }) || !D.top.length; });
        // (Here after all, under another name.)
        var here = list.filter(function (y) { return y.k && !D.top.some(function (it) { return it.k === y.k; }); }).map(function (y) { return V.entry(y.k); }).filter(Boolean);
        if (here.length) { D.aka = D.aka.concat(here.map(function (it) { return { it: it, s: 88 }; })); rank(D); }
        D.miss = list.filter(function (y) { return !y.k && y.p; }).slice(0, 12);
        if (here.length || D.miss.length) draw(true);
      }).catch(function () {});
    }, 700);
  };
  /** Pages and settings called what's typed ("movies", "subtitles"): palette.js. */
  var goTo = function (q) { return V.palette && V.palette.pages ? V.palette.pages(q) : []; };
  var fits = function (it, ph) {
    var f = ph.f;
    return (!ph.kind || it.t === ph.kind) && (!f || ((!f.from || (it.y && it.y >= f.from && it.y <= f.to)) && f.genres.every(function (g) { return (it.gn || []).indexOf(g) >= 0; }))) && !hiddenK(it);
  };
  /** The first n of a list: the best known first, or the newest, or the best rated of those people know. */
  var order = function (list, sort, n, ok) {
    var yr = new Date().getFullYear(), known = function (it) { return (it.fm || 0) + Math.min(18, 3 * Math.log(1 + (it.pp || 0))); };
    var val = sort === 'new' ? function (it) { return (it.y && it.y <= yr ? it.y : 0) * 100 + known(it); } : sort === 'best' ? function (it) { var v = Math.pow(10, (it.fm || 0) / 10); return (v * (it.r || 0) + 500 * 6) / (v + 500); } : known; // (a 9 from twenty people is no better than a 7 from thousands)
    // (Only the n shown are kept in order: not a sort of the whole catalogue per key press.)
    var best = [], vals = [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i], v = val(it), p = best.length;
      if ((p >= n && v <= vals[p - 1]) || (ok && !ok(it))) continue;
      while (p > 0 && vals[p - 1] < v) p--;
      best.splice(p, 0, it); vals.splice(p, 0, v);
      if (best.length > n) { best.pop(); vals.pop(); }
    }
    return V.search.once(best);
  };

  // ---------------------------------------------------------------- drawing: one line of chips, the best match, then the rest
  var cur = null, sel = { type: 'all', cat: null, dec: 0, sort: '', open: false }, drawNo = 0;
  var TYPES = [['all', V.t('All')], ['movie', V.t('Movies')], ['show', V.t('Series')], ['live', V.t('Channels')], ['people', V.t('People')], ['episode', V.t('Episodes')], ['radio', V.t('Radio')]];
  var showOf = function (it) { return it.t === 'episode' ? V.showOf(it) || it : it; };
  /** The category chips: what the results fall into (and categories named like the search), most of them first. */
  var catsOf = function (D, list) {
    var smart = V.smart && V.smart.on(), n = {}, ty = {}, order = [], seen = {};
    var add = function (id, t) { if (!n[id]) { n[id] = 0; ty[id] = {}; order.push(id); } n[id]++; ty[id][t] = (ty[id][t] || 0) + 1; };
    list.slice(0, 150).forEach(function (it) {
      var b = showOf(it), t = b.t;
      if (seen[b.k]) return; // (a series' episodes: the series once)
      seen[b.k] = 1;
      if (smart) (b.sc || []).forEach(function (id) { var d = V.smart.def(id); if (d && d.k !== 'top') add(id, t); });
      else (b.gn || []).forEach(function (g) { add('gn:' + g, t); });
    });
    var named = (D.named || []).map(function (d) { return d.id; });
    var ids = order.filter(function (id) { return n[id] >= 2 || list.length < 8 || named.indexOf(id) >= 0; });
    ids.sort(function (a, b) { return (named.indexOf(b) >= 0) - (named.indexOf(a) >= 0) || n[b] - n[a]; });
    return ids.slice(0, 12).map(function (id) {
      var t = Object.keys(ty[id]).sort(function (a, b) { return ty[id][b] - ty[id][a]; })[0];
      return { id: id, n: n[id], label: id.indexOf('gn:') === 0 ? V.t(id.slice(3)) : V.smart.label(id, t), t: t };
    });
  };
  var inDec = function (it) { if (!sel.dec) return true; var b = showOf(it); return b.t === 'live' || b.t === 'radio' || (!!b.y && b.y >= sel.dec && b.y < sel.dec + 10); };
  var inCat = function (it) {
    if (!sel.cat) return true;
    var b = showOf(it);
    return sel.cat.indexOf('gn:') === 0 ? (b.gn || []).indexOf(sel.cat.slice(3)) >= 0 : (b.sc || []).indexOf(sel.cat) >= 0;
  };
  var uniq = function (list) { var seen = {}; return list.filter(function (it) { if (!it || seen[it.k]) return false; seen[it.k] = 1; return true; }); };
  var sorted = function (list) {
    if (!sel.sort) return list;
    var v = sel.sort === 'new' ? function (it) { return it.y || 0; } : function (it) { return it.r || 0; };
    return list.map(function (it, i) { return { it: it, v: v(it), i: i }; }).sort(function (a, b) { return b.v - a.v || a.i - b.i; }).map(function (x) { return x.it; });
  };
  var chip = function (attr, val, label, on, n) { return '<button type="button" class="chip' + (on ? ' on' : '') + '" aria-pressed="' + !!on + '" ' + attr + '="' + V.esc(val) + '">' + V.esc(label) + (n !== undefined ? ' <span class="dim">' + n + '</span>' : '') + '</button>'; };
  /** The best match, large: what it is, and Play. */
  var bestOf = function (D, it) {
    var ch = it.t === 'live' || it.t === 'radio', now = ch ? V.epg.nowNext(it).now : null, p = V.progressOf(it.k);
    var bits = ch ? [it.t === 'radio' ? V.t('Radio') : V.t('Channel') + (it.no ? ' ' + it.no : ''), now && !now.ph && V.norm(now.t) !== V.norm(it.n) ? V.t('On now:') + ' ' + now.t : '']
      : [it.t === 'show' ? V.t('Series') : V.t('Movie'), it.y || '', it.t === 'show' ? (it.ne ? V.plural(it.ne, 'episode') : '') : it.d ? V.fmtLen(it.d) : '', it.r ? '★ ' + (Math.round(it.r * 10) / 10) : '', (it.gn || []).slice(0, 3).map(function (g) { return V.t(g); }).join(', ')];
    var href = V.esc(V.hrefOf(it)), listed = V.inList(ch ? 'favs' : 'list', it.k);
    var sec = document.createElement('section');
    sec.className = 'sr-best' + (ch ? ' ch' : '');
    sec.dataset.row = 'best';
    sec.setAttribute('aria-label', V.t('Best match'));
    // (With a remote: just the buttons. Its picture and name would be two more stops on the way to Play.)
    var tv = V.tvMode;
    sec.innerHTML = (tv ? '<div class="sbm-art">' : '<a class="sbm-art" href="' + href + '" data-k="' + V.esc(it.k) + '" tabindex="-1" aria-hidden="true">') + V.art(it.i || '', it.n, 'art') + (tv ? '</div>' : '</a>') + '<div class="sbm-t"><h2>' + (tv ? V.esc(it.n) : '<a href="' + href + '" data-k="' + V.esc(it.k) + '">' + V.esc(it.n) + '</a>') + '</h2>' +
      '<p class="sbm-m">' + bits.filter(Boolean).map(function (b) { return '<span>' + V.esc(b) + '</span>'; }).join('') + '</p>' + (D.plot && !ch ? '<p class="sbm-p dim">' + V.esc(D.plot) + '</p>' : '') +
      '<div class="sbm-b"><button type="button" class="btn primary" data-best="play" data-k="' + V.esc(it.k) + '">' + V.icon('play') + ' ' + (ch ? V.t('Watch') : p && !p.w && p.p > 20 ? V.t('Resume') : V.t('Play')) + '</button>' +
      (ch ? '' : '<a class="btn" href="' + href + '" data-k="' + V.esc(it.k) + '">' + V.icon('info') + ' ' + V.t('Details') + '</a>') +
      '<button type="button" class="icon-btn" data-best="list" aria-pressed="' + listed + '" aria-label="' + (ch ? listed ? V.t('Remove from favourites') : V.t('Add to favourites') : listed ? V.t('Remove from My List') : V.t('Add to My List')) + '">' + V.icon(ch ? listed ? 'heartf' : 'heart' : listed ? 'check' : 'plus') + '</button></div></div>';
    sec.addEventListener('click', function (e) {
      var b = e.target.closest('[data-best]');
      if (!b) return;
      if (b.getAttribute('data-best') === 'play') { V.play(it); return; }
      V.toggle(ch ? 'favs' : 'list', it.k).then(function (on) { b.setAttribute('aria-pressed', on); b.innerHTML = V.icon(ch ? on ? 'heartf' : 'heart' : on ? 'check' : 'plus'); }).catch(V.fail);
    });
    return sec;
  };
  /** Posters in lines, as many whole ones as fit in `lines` of them; the rest at a press. (A row to scroll sideways showed two and a half on a phone.) */
  var gridOf = function (o) {
    var sec = document.createElement('section');
    sec.className = 'sr-grid'; sec.dataset.row = o.id;
    sec.setAttribute('aria-label', o.title);
    sec.innerHTML = '<div class="row-h"><h2>' + (o.more ? '<a href="' + o.more + '">' + V.esc(o.title) + ' ' + V.icon('next') + '</a>' : V.esc(o.title)) + '</h2></div><div class="grid poster" data-list></div>';
    var g = V.$('.grid', sec);
    g._items = o.items;
    sec._draw = function () {
      // (How many fit side by side: asked of the page once for each width, not at every letter — it has to lay itself out to say.)
      var key = window.innerWidth + (osk && !osk.hidden ? 'k' : ''), cols = COLS[key] || 0;
      if (!cols) {
        try { cols = getComputedStyle(g).gridTemplateColumns.split(' ').length; } catch (e) {}
        if (cols > 1) COLS[key] = cols; else cols = V.tvMode ? 6 : window.innerWidth < 600 ? 3 : 6;
      }
      var n = Math.min(o.items.length, cols * o.lines);
      g.innerHTML = o.items.slice(0, n).map(function (it) { return V.card(it, { showName: true }); }).join('');
      if (n < o.items.length) {
        sec.insertAdjacentHTML('beforeend', '<button type="button" class="btn sm sr-more">' + V.icon('down') + ' ' + V.t('Show all {n}', { n: o.items.length }) + '</button>');
        V.$('.sr-more', sec).onclick = function () {
          sec.removeChild(this);
          V.grid(g.parentNode.insertBefore(document.createElement('div'), g), o.items, { cardOpts: { showName: true } });
          sec.removeChild(g);
          var c = V.$$('.card', sec)[n]; if (c) c.focus({ preventScroll: true });
          o.opened();
        };
        if (o.open) V.$('.sr-more', sec).onclick();
      }
    };
    return sec;
  };
  var COLS = {};
  var kept = {}, keptOf = null; // (the blocks as last drawn, and for which search)
  var opened = {}; // (lists opened with "Show all", for this search: what comes later doesn't close them)
  var missOf = function (D) {
    var sec = document.createElement('section');
    sec.className = 'row sr-miss'; sec.dataset.row = 'miss';
    sec.innerHTML = '<div class="row-h"><h2>' + V.t('Not in your lists') + '</h2></div><p class="dim small">' + V.t('Press one to be told when it arrives.') + '</p><div class="row-wrap"><div class="row-scroll">' + D.miss.map(function (x, i) {
      return '<button type="button" class="card poster sr-mi" data-mi="' + i + '" aria-pressed="' + !!x.wish + '" aria-label="' + V.esc(x.n + (x.y ? ' (' + x.y + ')' : '')) + '"><div class="card-art">' + V.art(x.p, x.n, 'art') + '<span class="sr-mw">' + V.icon(x.wish ? 'check' : 'bell') + '</span></div><div class="card-meta"><div class="card-t truncate">' + V.esc(x.n) + '</div><div class="card-s truncate">' + (x.wish ? V.t('On your wishlist') : [x.y || '', x.t === 'show' ? V.t('Series') : V.t('Movie')].filter(Boolean).join(' · ')) + '</div></div></button>';
    }).join('') + '</div></div>';
    sec.addEventListener('click', function (e) {
      var b = e.target.closest('[data-mi]');
      if (!b || b._busy) return;
      var x = D.miss[+b.getAttribute('data-mi')];
      b._busy = true;
      (x.wish ? V.del('/api/wishlist/' + x.wish).then(function () { x.wish = 0; V.toast(V.t('Removed from your wishlist')); })
        : V.api('/api/wishlist', { body: { t: x.t, n: x.n, y: x.y, tmdb: x.tmdb, p: x.p } }).then(function (r2) { if (r2.here) { V.router.go('#/title/' + encodeURIComponent(r2.here)); return; } x.wish = r2.item.id; V.toast(V.t('On your wishlist — you’ll get an alert when it arrives')); })).then(function () {
        b._busy = false; b.setAttribute('aria-pressed', !!x.wish);
        V.$('.sr-mw', b).innerHTML = V.icon(x.wish ? 'check' : 'bell');
        V.$('.card-s', b).textContent = x.wish ? V.t('On your wishlist') : [x.y || '', x.t === 'show' ? V.t('Series') : V.t('Movie')].filter(Boolean).join(' · ');
      }).catch(function (er) { b._busy = false; V.fail(er); });
    });
    return sec;
  };
  var draw = function (late) {
    var D = cur;
    if (!D || !document.contains(view)) return;
    if (!late) opened = {};
    // (Something in the results has the focus — a remote moving through them: it keeps it.)
    var fk = null, fr = null, fb = null, fc = '', ae = document.activeElement;
    if (late && out.contains(ae)) {
      if (ae.closest('.sr-filters, .sr-go')) ['data-ty', 'data-cat', 'data-dec', 'data-sort', 'data-go', 'data-filter'].forEach(function (a) { if (ae.hasAttribute(a)) fc = '[' + a + '="' + String(ae.getAttribute(a)).replace(/["\\]/g, '\\$&') + '"]'; });
      var cd = ae.closest('[data-k]'), rw = ae.closest('[data-row]'); fk = cd && cd.getAttribute('data-k'); fr = rw && rw.getAttribute('data-row'); fb = ae.getAttribute('data-best') || (fk && fr === 'best' ? 'info' : null); }
    var byT = D.by, ph = D.ph;
    var everything = D.ranked.slice();
    // People asked for: their titles are what's searched.
    if (D.pq) D.people.forEach(function (pp) { everything = everything.concat(pp.cast.concat(pp.dir).map(V.entry).filter(Boolean)); });
    if (D.main) everything = D.main.items.concat(everything);
    everything = uniq(everything);
    D.cats = catsOf(D, everything);
    if (sel.cat && !D.cats.some(function (c) { return c.id === sel.cat; })) sel.cat = null;
    // Decades: of the films and series found, and of the categories named like the search ("horror": all horror).
    var decN = {}, decList = everything.slice();
    (D.named || []).forEach(function (d) { ['movie', 'show'].forEach(function (t) { decList = decList.concat(V.groupItems(t, d.id).slice(0, 3000)); }); });
    var seenD = {};
    decList.forEach(function (it) { var b = showOf(it); if (seenD[b.k] || !b.y || (b.t !== 'movie' && b.t !== 'show')) return; seenD[b.k] = 1; var dd = Math.floor(b.y / 10) * 10; decN[dd] = (decN[dd] || 0) + 1; });
    var decs = Object.keys(decN).map(Number).filter(function (d) { return decN[d] >= 2; }).sort(function (a, b) { return b - a; }).slice(0, 8);
    if (decs.length < 2) decs = [];
    if (sel.dec && decs.indexOf(sel.dec) < 0) sel.dec = 0;
    var cnt = { all: 1, people: D.people.length };
    Object.keys(byT).forEach(function (t) { cnt[t] = byT[t].filter(inCat).length; });
    if (sel.type !== 'all' && !cnt[sel.type]) sel.type = 'all';
    var types = TYPES.filter(function (t) { return t[0] === 'all' || cnt[t[0]]; });
    // (One line of chips. The categories and decades — two more lines, above everything found — open with "Filter".)
    var more = D.cats.length || decs.length, picked = (sel.cat ? 1 : 0) + (sel.dec ? 1 : 0) + (sel.sort ? 1 : 0), show = sel.open || picked;
    var chips = (types.length > 2 || more ? '<div class="sr-filters"><div class="sr-bar">' +
      (types.length > 2 ? '<div class="chips sr-types" role="group" aria-label="' + V.t('Show') + '">' + types.map(function (t) { return chip('data-ty', t[0], t[1], sel.type === t[0], t[0] !== 'all' ? cnt[t[0]] : undefined); }).join('') + '</div>' : '') +
      (more ? '<button type="button" class="chip sr-f' + (picked ? ' on' : '') + '" data-filter aria-expanded="' + !!show + '">' + V.icon('sliders', 'tiny') + ' ' + V.t('Filter') + (picked ? ' <span class="dim">' + picked + '</span>' : '') + '</button>' : '') + '</div>' +
      (show && more ? (D.cats.length && sel.type !== 'people' ? '<div class="chips sr-cats" role="group" aria-label="' + V.t('In the category') + '"><span class="sr-cats-h">' + V.t('In') + '</span>' + D.cats.map(function (c) { return chip('data-cat', c.id, c.label, sel.cat === c.id, c.n); }).join('') + '</div>' : '') +
        (decs.length && sel.type !== 'live' && sel.type !== 'radio' ? '<div class="chips sr-cats" role="group" aria-label="' + V.t('From') + '"><span class="sr-cats-h">' + V.t('From') + '</span>' + decs.map(function (d) { return chip('data-dec', d, d + 's', sel.dec === d, decN[d]); }).join('') + '</div>' : '') +
        '<div class="chips sr-cats" role="group" aria-label="' + V.t('Sort') + '"><span class="sr-cats-h">' + V.t('Sort') + '</span>' + [['', V.t('Best match')], ['new', V.t('Newest')], ['best', V.t('Best rated')]].map(function (s) { return chip('data-sort', s[0], s[1], sel.sort === s[0]); }).join('') + '</div>' : '') +
      '</div>' : '');
    var plainAll = sel.type === 'all' && !picked;
    out.innerHTML = chips + (plainAll && D.go.length ? '<div class="chips sr-go"><span class="sr-cats-h">' + V.t('Go to') + '</span>' + D.go.map(function (g, i) { return '<button type="button" class="chip" data-go="' + i + '">' + V.icon(g.icon || 'next', 'tiny') + ' ' + V.esc(g.label) + '</button>'; }).join('') + '</div>' : '') + '<div class="sr-rows"></div>';
    // (A phone's Back: the Filter lines close first. With something chosen in them they stay, and Back is for the page.)
    V.panelBack(sel.open && !picked ? function () { sel.open = false; draw(); } : null);
    var rows = V.$('.sr-rows', out), any = false;
    var want = function (t) { return sel.type === 'all' || sel.type === t; };
    // (Typed with the remote on the on-screen keyboard: the first two blocks at once, the others one at a time, so the next
    // press isn't kept waiting for all of them. 3.0.10: each letter held a slow TV up for half a second to a second.)
    var typing = V.tvMode && osk && osk.contains(document.activeElement), later = [], nRows = 0, my = ++drawNo;
    // (3.2.0: more has come for the same words — people, what's on TV — and a block that says the same as before is the one that
    // was there, pictures and all: each letter had every block made and laid out two or three times over.)
    var was = late && keptOf === D ? kept : {};
    kept = {}; keptOf = D;
    var put = function (o, at) {
      var sig = [o.title, o.more, o.lines, o.open, o.items.map(function (x) { return x.k; }).join()].join('|'), w = was[o.id], el = w && w.sig === sig ? w.el : null, had = !!el;
      delete was[o.id];
      if (!el) el = o.lines ? gridOf(o) : V.row(o);
      kept[o.id] = { sig: sig, el: el };
      rows.insertBefore(el, at || null);
      if (el._draw && !had) el._draw();
    };
    var add = function (o) {
      o.items = uniq(o.items).filter(inCat).filter(inDec);
      if (!o.items.length) return;
      any = true;
      if (typing && ++nRows > 2) later.push(o); else put(o);
    };
    var addLater = function () {
      if (my !== drawNo || !document.contains(rows)) return;
      put(later.shift(), V.$('.sr-tv, .sr-miss', rows)); // (what's on TV, and what isn't here, stay last)
      if (later.length) setTimeout(addLater, 40);
    };
    var LINES = typing ? 2 : window.innerWidth < 600 ? 4 : 3;
    var grid = function (id, title, items, more, lines) { add({ id: id, title: title, items: sorted(items), more: more, lines: lines || LINES, open: opened[id], opened: function () { opened[id] = 1; } }); };
    // One kind chosen: all of them, as a grid.
    if (sel.type === 'movie' || sel.type === 'show' || sel.type === 'live') {
      var g = document.createElement('div'); rows.appendChild(g);
      var list = byT[sel.type].filter(inCat).filter(inDec);
      if (sel.type !== 'live') list = sorted(list);
      if (list.length) { V.grid(g, list, sel.type === 'live' ? { shape: 'channel' } : {}); any = true; }
    }
    // A category: a link to all of it.
    var c0 = sel.cat && D.cats.filter(function (c) { return c.id === sel.cat; })[0];
    if (c0 && c0.id.indexOf('gn:') < 0 && (c0.t === 'movie' || c0.t === 'show' || c0.t === 'live')) rows.insertAdjacentHTML('afterbegin', '<p class="sr-catlink"><a class="btn sm" href="#/' + (c0.t === 'movie' ? 'movies' : c0.t === 'show' ? 'series' : 'live') + '?g=' + encodeURIComponent(c0.id) + '">' + V.esc(V.t('Everything in {label}', { label: c0.label })) + ' ' + V.icon('next') + '</a></p>');
    var asked = ph && (D.main || (ph.kind || ph.sort) && D.named.length); // ("christmas movies": those first, not what's called that)
    var best = plainAll && !asked && !(D.like && D.main) ? D.best : null;
    var games = function () {
      if (sel.type !== 'all' || picked || !D.games || !V.gamesRow) return;
      var g2 = V.gamesRow(D.games.name, D.games.items);
      if (g2) { rows.appendChild(g2); any = true; }
    };
    if (D.games && D.games.sure) games(); // (a competition or a whole team's name: what's on comes before a channel called that)
    if (best) { rows.appendChild(bestOf(D, best)); any = true; if (typing) nRows++; }
    // People: a row of each one's titles, as actor and as director or creator.
    var people = function (sure) {
      // (Those who may be meant come last, and only by a whole name of theirs when there's plenty else.)
      D.people.filter(function (pp) { return !!pp.sure === sure && (sure || sel.type === 'people' || (!D.genre && (D.top.length < 12 || ((pp.fm || 0) >= 18 && V.norm(pp.name).split(' ').pop() === D.nq)))); }).slice(0, sel.type === 'people' ? 9 : sure ? 3 : 2).forEach(function (pp) {
        var both = pp.dir.length && pp.cast.length, made = ' ' + (pp.role === 'creator' ? V.t('· created') : V.t('· directed'));
        var keep = function (it) { return !D.pplF || fitsF(it, D.pplF); };
        var mk = function (keys, label, first) {
          // (Their best known first, as everywhere here; the newest first on their own page.)
          var items = order(keys.map(V.entry).filter(Boolean).filter(keep), '', 200), title = pp.name + label + (D.pplF ? ' · ' + D.pplF.label : ''), to = V.personLink ? V.personLink(pp.name) : '';
          // (The name opens their page — photo, everything of theirs: titlemore.js — when those are on.)
          if (items.length && sure && first && D.people.length === 1) grid('p:' + pp.name + label, title, items, to);
          else if (items.length) add({ id: 'p:' + pp.name + label, title: title, items: items, more: to });
        };
        // (What they're known for first: an actor's films before the one they directed.)
        var acts = pp.role === 'cast', dir = function (f) { if (pp.dir.length) mk(pp.dir, both || pp.role !== 'cast' ? made : '', f); };
        if (!acts) dir(1);
        if (pp.cast.length) mk(pp.cast, both ? ' ' + V.t('· starring') : '', acts);
        if (acts) dir(0);
      });
    };
    if (sel.type === 'people') { people(true); people(false); } else if (sel.type === 'all' && D.people.length) people(true);
    if (sel.type === 'all' && !sel.cat && D.main) grid('main', D.main.title, D.main.items, '', D.like ? LINES + 1 : 0);
    // (Channels first when what's typed is a channel's name more than a title's: "espn" is ESPN and ESPN 2 before the category.)
    var isCh = function (it) { return it.t === 'live'; }, chFirst = D.top[0] && isCh(D.top[0]) && !asked && !D.genre;
    var chans = D.top.filter(function (it) { return it !== best && isCh(it); }), channels = function () { add({ id: 'ch', title: V.t('Channels'), items: chans, play: true }); };
    if (sel.type === 'all' && chFirst) channels();
    if (sel.type === 'all' && !sel.cat && !D.pq && !(D.main && !D.like)) (D.named || []).forEach(function (d) {
      [['movie', function (c) { return V.t('{category} films', c); }, 'movies'], ['show', function (c) { return V.t('{category} series', c); }, 'series'], ['live', function (c) { return V.t('{category} channels', c); }, 'live']].forEach(function (t) {
        if (ph && ph.kind && ph.kind !== t[0]) return;
        var items = V.groupItems(t[0], d.id).filter(function (x) { return !hiddenK(x) && inDec(x); });
        if (!items.length) return;
        // (Best known first: only those shown are kept, a big category isn't sorted whole on every draw.)
        if (t[0] !== 'live') items = order(items, sel.sort || (ph ? ph.sort : ''), ph && ph.kind ? 120 : 40, null); else items = V.search.once(items.map(function (x, i) { return { x: x, f: V.search.fame(x), i: i }; }).sort(function (a, b) { return b.f - a.f || a.i - b.i; }).map(function (o) { return o.x; }));
        var title = t[1]({ category: V.smart.label(d.id, t[0]) }) + (ph && t[0] !== 'live' && ph.sort === 'new' ? ' · ' + V.t('Newest') : ph && t[0] !== 'live' && ph.sort === 'best' ? ' · ' + V.t('Best rated') : ''), to = '#/' + t[2] + '?g=' + encodeURIComponent(d.id);
        if (ph && ph.kind && t[0] !== 'live') grid('cat:' + d.id + ':' + t[0], title, items, to, LINES + 1);
        else add({ id: 'cat:' + d.id + ':' + t[0], title: title, items: items.slice(0, 40), more: to, play: t[0] === 'live' });
      });
    });
    if (sel.type === 'all') {
      var titles = D.top.filter(function (it) { return it !== best && (it.t === 'movie' || it.t === 'show'); });
      if (!(ph && ph.only && ph.sort)) grid('top', asked || D.like ? V.t('Called “{q}”', { q: D.q }) : V.t('Movies and series'), titles, '', asked ? 1 : 0);
      if (!chFirst) channels();
      if (D.games && !D.games.sure) games();
      if (D.people.length) people(false);
    }
    if (want('episode')) add({ id: 'ep', title: V.t('Episodes'), items: byT.episode, play: true, cardOpts: { showName: true } });
    if (want('radio')) add({ id: 'ra', title: V.t('Radio'), items: byT.radio, play: true });
    // What titles are about (TMDB's keywords: "heist", "time travel").
    if (sel.type === 'all' || sel.type === 'movie' || sel.type === 'show') D.about.forEach(function (a) {
      if (D.genre && V.norm(a.name) === D.nq) return; // (its category is above)
      add({ id: 'kw:' + a.name, title: V.t('About “{name}”', { name: a.name }), items: sel.type === 'all' ? a.items : a.items.filter(function (it) { return it.t === sel.type; }) });
    });
    // On TV: programmes in the guide.
    if ((sel.type === 'all' || sel.type === 'live') && D.tv.length && !sel.cat) {
      var now = Date.now(), sec = document.createElement('section');
      sec.className = 'row sr-tv';
      sec.innerHTML = '<div class="row-h"><h2>' + V.t('On TV') + '</h2></div><ul class="hits">' + D.tv.slice(0, 20).map(function (h, i) { var c = V.entry(h.k); if (!c) return ''; return '<li><button class="hit" data-h="' + i + '"><span class="dim num">' + V.fmtDay(h.s) + ' ' + V.fmtClock(h.s) + '</span><b>' + V.esc(h.t) + '</b><span class="dim truncate">' + V.esc(c.n) + (h.e <= now ? ' ' + (V.catchup.canPlay(c, h) ? V.t('· catch-up') : V.t('· ended')) : h.s <= now ? ' ' + V.t('· on now') : '') + '</span></button></li>'; }).join('') + '</ul>';
      sec.onclick = function (e) { var b = e.target.closest('[data-h]'); if (b) { var h = D.tv[+b.dataset.h]; V.programmeDialog(V.entry(h.k), h); } };
      rows.appendChild(sec); any = true;
    }
    // Nothing by that name, and nobody: what comes nearest ("top gun 2", "law and order svu").
    if (!any && !D.pq && !D.wait && !sel.cat && sel.type === 'all') {
      if (!D.near) D.near = V.search.once(V.search.near(D.q));
      grid('near', V.t('No matches for “{q}”. The closest:', { q: D.q }), D.near);
    }
    if (!any) rows.innerHTML = D.wait && !D.pq ? '<div class="empty"><h2>' + V.t('Looking for “{name}”…', { name: V.esc(D.q) }) + '</h2></div>'
      : D.pq ? '<div class="empty"><h2>' + (!D.wait ? V.t('Nobody called “{name}”', { name: V.esc(D.pq.name) }) : V.t('Looking for “{name}”…', { name: V.esc(D.pq.name) })) + '</h2>' + (!D.wait ? '<p>' + V.t('Check the spelling, or try just their surname.') + '</p>' : '') + '</div>'
      : '<div class="empty' + (D.miss.length ? ' sm' : '') + '"><h2>' + V.t('No matches for “{q}”', { q: V.esc(D.q) }) + (sel.cat ? ' ' + V.t('in this category') : '') + '</h2>' + (D.miss.length ? '' : '<p>' + (sel.cat ? V.t('Try another category, or all of them.') : V.t('Try fewer words, check the spelling, or search for an actor or director.')) + '</p>' +
        (sel.cat ? '' : '<div class="btn-row empty-acts">' + (S.movies && S.movies.length ? '<a class="btn" href="#/movies">' + V.t('Browse movies') + '</a>' : '') + (S.shows && S.shows.length ? '<a class="btn" href="#/series">' + V.t('Browse series') + '</a>' : '') + '</div>')) + '</div>';
    if (D.miss.length && plainAll) rows.appendChild(missOf(D));
    if (later.length) setTimeout(addLater, 40);
    // (Quoted for the selector: a row named after a person — 'p:Dwayne "The Rock" Johnson' — or a key with a quote or
    // backslash made querySelector throw, and the rest of the drawing stopped.)
    var cq = function (s) { return window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&'); };
    if (fc) { var fcb = V.$(fc, out); if (fcb) fcb.focus({ preventScroll: true }); }
    if (fk || fr) { var back = (fb && V.$('.sr-best [data-best="' + fb + '"], .sr-best a.btn', out)) || (fr && fk && V.$('[data-row="' + cq(fr) + '"] [data-k="' + cq(fk) + '"]', out)) || (fk && V.$('.card[data-k="' + cq(fk) + '"], .btn[data-k="' + cq(fk) + '"]', out)); if (back) try { back.focus({ preventScroll: true }); } catch (e) {} }
  };
  var fitsF = function (it, f) { return (!f.from || (it.y && it.y >= f.from && it.y <= f.to)) && (!f.genres.length || f.genres.every(function (g) { return (it.gn || []).indexOf(g) >= 0; })); };
  /** Under the on-screen keyboard: what's being typed, whole, so a few letters are enough. */
  var suggest = function (D) {
    if (!sugg || side.hidden || cur !== D) return;
    var seen = {}, list = [];
    var put = function (n, icon) { var k = V.norm(n); if (list.length < 6 && k !== D.nq && !seen[k]) { seen[k] = 1; list.push([n, icon]); } };
    D.people.filter(function (p) { return p.sure; }).slice(0, 2).forEach(function (p) { put(p.name, 'user'); });
    D.top.slice(0, 20).forEach(function (it) { put(it.n, it.t === 'live' ? 'tv' : it.t === 'show' ? 'stack' : it.t === 'radio' ? 'radio' : 'film'); });
    D.people.slice(0, 3).forEach(function (p) { put(p.name, 'user'); });
    var html = list.map(function (x) { return '<button type="button" class="sr-sg" data-sg="' + V.esc(x[0]) + '">' + V.icon(x[1], 'tiny') + '<span class="truncate">' + V.esc(x[0]) + '</span></button>'; }).join('');
    if (sugg._html === html) return;
    var ae = document.activeElement, i = ae && sugg.contains(ae) ? Array.prototype.indexOf.call(sugg.children, ae) : -1;
    sugg.innerHTML = sugg._html = html;
    if (i >= 0) { var b = sugg.children[Math.min(i, sugg.children.length - 1)]; if (b) b.focus({ preventScroll: true }); }
  };
  if (sugg) sugg.addEventListener('click', function (e) {
    var b = e.target.closest('[data-sg]');
    if (!b) return;
    clearTimeout(typeT); typeT = null;
    input.value = lastRun = b.getAttribute('data-sg'); run(input.value); V.addSearch(input.value);
    toResults();
  });
  /** The focus on the first of what's found (not on the chips above it). */
  var toResults = function () { var f = V.$('.sr-rows [data-best]', out) || V.$('.sr-rows .card', out) || V.$('.sr-rows button', out) || V.$('.sr-filters button', out); if (f) f.focus(); };
  // A search is remembered when it's used (Enter, or opening a result) — not every half-typed word.
  // Results follow typing after a short pause (and only the latest counts); the suggestions under the box sooner.
  // (With a remote a little later, and not between one press and the next, but no later than a good second: 3.0.10.)
  var typeT = null, lastRun = null, waitFrom = 0;
  var runSoon = function (remote) { clearTimeout(typeT); if (!typeT) waitFrom = Date.now(); typeT = setTimeout(function () { typeT = null; if (input.value !== lastRun) { lastRun = input.value; run(input.value); } }, remote === true && Date.now() - waitFrom < 1000 ? 350 : 120); };
  input.addEventListener('input', runSoon);
  // (No suggestions under the box: the results below follow what's typed.)
  V.$('form', view).onsubmit = function (e) { e.preventDefault(); clearTimeout(typeT); if (input.value !== lastRun) { lastRun = input.value; run(input.value); } V.addSearch(input.value.trim()); input.blur(); };

  // ---------------------------------------------------------------- the on-screen keyboard
  var osk = V.$('#sr-osk', view), oskBtn = V.$('[data-osk]', view);
  // (Letters and digits: search goes by those alone. Six across, as TV apps have them: nothing is more than a few presses away.)
  var KEYS = 'abcdefghijklmnopqrstuvwxyz1234567890'.split('');
  var beside = function () { return window.innerWidth >= 1000; }; // (the keyboard and the results side by side: p27.css)
  var oskOpen = function (on, focusKey) {
    if (!osk) return;
    if (on && !osk.firstChild) {
      osk.innerHTML = '<div class="osk-acts">' +
        '<button type="button" class="osk-k wide" data-key=" ">' + V.t('Space') + '</button>' +
        '<button type="button" class="osk-k wide" data-key="del" aria-label="' + V.t('Delete a letter') + '">' + V.icon('backspace') + '</button>' +
        '<button type="button" class="osk-k wide" data-key="clear">' + V.t('Clear') + '</button>' +
        '<button type="button" class="osk-k wide" data-key="close" aria-label="' + V.t('Close the keyboard') + '">' + V.icon('x') + '</button></div>' +
        '<div class="osk-keys">' + KEYS.map(function (k) { return '<button type="button" class="osk-k" data-key="' + V.esc(k) + '">' + V.esc(k.toUpperCase()) + '</button>'; }).join('') + '</div>' +
        '<button type="button" class="osk-k wide go" data-key="go">' + V.icon('search') + ' ' + V.t('Search') + '</button>';
    }
    osk.hidden = side.hidden = !on;
    V.$('.sr-cols', view).classList.toggle('osk-on', on);
    if (on && cur) suggest(cur);
    if (oskBtn) { oskBtn.setAttribute('aria-expanded', String(on)); oskBtn.classList.toggle('on', on); }
    try { V.ls.set('osk', on ? 1 : 0); } catch (e) {}
    if (on && focusKey !== false) { var k = V.$('.osk-keys .osk-k', osk); if (k) k.focus(); }
  };
  if (oskBtn) oskBtn.onclick = function () { oskOpen(osk.hidden); if (osk.hidden) oskBtn.focus(); };
  if (osk) {
    osk.onclick = function (e) {
      var b = e.target.closest('[data-key]');
      if (!b) return;
      var k = b.getAttribute('data-key'), v = input.value;
      if (k === 'close') { oskOpen(false); if (oskBtn) oskBtn.focus(); return; }
      if (k === 'go') { clearTimeout(typeT); if (input.value !== lastRun) { lastRun = input.value; run(input.value); } if (input.value.trim()) V.addSearch(input.value.trim()); if (!beside()) oskOpen(false); toResults(); return; }
      // (An emoji is two code units: half of one left behind made encodeURIComponent throw in run().)
      input.value = k === 'del' ? v.slice(0, /[\uD800-\uDBFF][\uDC00-\uDFFF]$/.test(v) ? -2 : -1) : k === 'clear' ? '' : v + k;
      runSoon(!!V.tvMode);
      V.announce(input.value ? input.value : V.t('Empty'));
    };
    // Back on the remote, or Escape: the keyboard closes (and not the page).
    osk.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' || e.key === 'Esc' || e.key === 'Backspace' && V.tvMode || e.key === 'GoBack' || e.keyCode === 10009 || e.keyCode === 461) {
        e.preventDefault(); e.stopPropagation(); oskOpen(false); if (oskBtn) oskBtn.focus();
        return;
      }
      if (typeT && V.tvMode && /^Arrow/.test(e.key)) runSoon(true);
      // (A real keyboard too, while a key has the focus: what's typed goes in the box.)
      if (e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.key === ' ' && e.target.closest('[data-key]'))) {
        e.preventDefault(); input.value += e.key; runSoon();
      }
    });
  }
  // The search index was still being built when this was typed (or more of a big catalogue has come since): the full
  // answer, now it's ready — unless you've moved on into the results.
  var offReady = V.on('search-ready', function () {
    if (!document.contains(view)) { offReady(); return; }
    V.search.warm();
    var ae = document.activeElement;
    if (input.value.trim() && (partial || (S.items && S.items.length !== ranLen)) && (ae === input || !out.contains(ae))) run(input.value);
  });
  var cleanup0 = V.pageCleanup;
  V.pageCleanup = function () { clearTimeout(typeT); offReady(); if (cleanup0) cleanup0(); };
  out.addEventListener('click', function (e) {
    var d = e.target.closest('[data-del-s]');
    if (d) { e.stopPropagation(); e.preventDefault(); V.removeSearch(d.dataset.delS); run(''); return; }
    if (e.target.closest('[data-clear-s]')) { V.removeSearch(null); run(''); return; }
    var ty = e.target.closest('[data-ty]');
    if (ty) { sel.type = ty.getAttribute('data-ty'); draw(); var t2 = V.$('[data-ty="' + sel.type + '"]', out); if (t2) t2.focus(); return; }
    if (e.target.closest('[data-filter]')) { sel.open = !sel.open; if (!sel.open) { sel.cat = null; sel.dec = 0; sel.sort = ''; } draw(); var f2 = V.$('[data-filter]', out); if (f2) f2.focus(); return; }
    var so = e.target.closest('[data-sort]');
    if (so) { sel.sort = so.getAttribute('data-sort'); draw(); var s2 = V.$('[data-sort="' + sel.sort + '"]', out); if (s2) s2.focus(); return; }
    var gt = e.target.closest('[data-go]');
    if (gt) { var gg = cur && cur.go[+gt.getAttribute('data-go')]; if (gg) gg.run(); return; }
    var de = e.target.closest('[data-dec]');
    if (de) { var dv = +de.getAttribute('data-dec'); sel.dec = sel.dec === dv ? 0 : dv; draw(); var d2 = V.$('[data-dec="' + dv + '"]', out); if (d2) d2.focus(); return; }
    var ca = e.target.closest('[data-cat]');
    if (ca) { var id = ca.getAttribute('data-cat'); sel.cat = sel.cat === id ? null : id; draw(); var c2 = V.$('[data-cat="' + id + '"]', out); if (c2) c2.focus(); return; }
    var b = e.target.closest('[data-s]');
    if (b) { input.value = b.dataset.s; lastRun = input.value; run(b.dataset.s); return; }
    // (Not two letters on their way to a word — "as", "hi" filled the recent searches.)
    // (Opened from half a name — "str" — what's remembered is what it was: Stranger Things. 3.1.3)
    var o1 = e.target.closest('[data-k]'), it1 = o1 && V.entry(o1.getAttribute('data-k')), q1 = input.value.trim();
    if (o1 && q1.length > 2) V.addSearch(it1 && V.norm(it1.n).replace(/^(the|a|an) /, '').indexOf(V.norm(q1).replace(/^(the|a|an) /, '')) === 0 ? it1.n : q1);
  }, true);
  var vb = V.$('[data-voice]', view);
  if (vb) vb.onclick = function () {
    if (rec) { try { rec.abort(); } catch (e) {} }
    rec = new voice();
    rec.lang = navigator.language || 'en-US';
    rec.interimResults = true;
    vb.classList.add('listening');
    V.announce(V.t('Listening'));
    var me = rec;
    rec.onresult = function (ev) { if (me !== rec || !document.contains(view)) return; var t = Array.prototype.map.call(ev.results, function (x) { return x[0].transcript; }).join(''); input.value = t; run(t); };
    rec.onend = function () { if (me !== rec) return; rec = null; vb.classList.remove('listening'); if (input.value && document.contains(view)) V.addSearch(input.value); };
    rec.onerror = function (ev) { if (me !== rec) return; vb.classList.remove('listening'); if (ev.error === 'no-speech' || ev.error === 'aborted') return;
      // (The browser's own word for it, "not-allowed", said nothing about what to do.)
      V.toast(/not-allowed/.test(ev.error) ? V.t('The microphone is blocked for this site. Allow it in the browser’s settings for this site, then try again.') : ev.error === 'audio-capture' ? V.t('No microphone was found.') : V.t('Voice search: {error}', { error: ev.error }), { error: true, ms: 8000 }); };
    rec.start();
  };
  lastRun = q0;
  run(q0);
  V.search.warm();
  // On a TV, the keyboard is open to start with when there's nothing to search for yet (or it was left open); elsewhere
  // the box has the focus, the cursor after what's there (typing started in the top bar's box carries on here).
  // (Or the top bar's voice or keyboard button brought you here: that one goes.)
  var start = V.searchStart; V.searchStart = null;
  var oskWas = 0; try { oskWas = +V.ls.get('osk', 0); } catch (e) {}
  if (osk && start === 'osk') { oskOpen(true, false); setTimeout(function () { var k = V.$('.osk-keys .osk-k', osk); if (k && !osk.hidden) k.focus(); }, 50); }
  else if (osk && V.tvMode && (!q0 || oskWas)) oskOpen(true);
  else if (osk && oskWas && !V.tvMode) oskOpen(true, false);
  if (start === 'voice' && vb) vb.click();
  if (!V.device.tv && !V.tvMode && start !== 'osk') setTimeout(function () {
    var ta = V.searchTypeAhead && V.searchTypeAhead.take();
    if (ta && ta !== input.value) { input.value = ta; lastRun = ta; run(ta); }
    input.focus({ preventScroll: true }); // (Back to results further down the page: they stay in view, not the box)
    try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) {}
  }, 50);
});

/**
 * What a search asks for, when it's not a name (3.1.3): "christmas movies", "best horror", "new series", "90s comedies",
 * "movies like shrek", "films". { kind: 'movie' | 'show' | 'live' | '', sort: 'new' | 'best' | 'pop' | '', like, rest (the
 * words left: a category's name, or part of a title), f: V.searchFilters of those, only (just a kind: "movies"), label },
 * or null. The page still looks for titles called that as well.
 */
V.searchPhrase = function (q) {
  var nq = V.norm(q), m, kind = '', sort = '';
  if (!nq) return null;
  // (In French too: "films de noel", "meilleures series", "nouveaux films".)
  var KIND = { movies: 'movie', films: 'movie', movie: 'movie', film: 'movie', series: 'show', serie: 'show', shows: 'show', tv: 'show', show: 'show', channels: 'live', chaines: 'live' };
  var SORT = { 'new': 'new', newest: 'new', latest: 'new', recent: 'new', recents: 'new', recentes: 'new', nouveaux: 'new', nouvelles: 'new', best: 'best', top: 'best', greatest: 'best', good: 'best', meilleurs: 'best', meilleures: 'best', popular: 'pop', trending: 'pop', famous: 'pop', populaires: 'pop' };
  if ((m = /^(?:(movies?|films?|shows?|series|tv shows?|something|stuff|anything|titles?)\s+)?(?:like|similar to)\s+(.{2,})$/.exec(nq))) return { like: m[2], kind: KIND[(m[1] || '').replace(/^tv /, '')] || '', sort: '', rest: '', f: null, only: false };
  if ((m = /^(films?|series?) comme (.{2,})$/.exec(nq))) return { like: m[2], kind: KIND[m[1]], sort: '', rest: '', f: null, only: false };
  var words = nq.split(' ');
  // (At the start and the end only: "the movies that made us", "a new hope" are names.)
  var i = 0, j = words.length, n;
  do {
    n = j - i;
    if (i < j && !sort && SORT.hasOwnProperty(words[i]) && j - i > 1) sort = SORT[words[i++]];
    if (i < j && !kind && KIND.hasOwnProperty(words[i]) && (j - i === 1 || /s$/.test(words[i]) || words[i] === 'tv')) { kind = KIND[words[i++]]; if (kind === 'show' && /^(shows?|series)$/.test(words[i] || '')) i++; }
    if (i && i < j && /^(of|from|in|about|on|the|for|with|de|des|du|d)$/.test(words[i]) && j - i > 1) i++;
    if (i < j && !kind && KIND.hasOwnProperty(words[j - 1])) { kind = KIND[words[--j]]; if (words[j - 1] === 'tv' && j - i > 1) j--; }
    if (i < j - 1 && /^(of|from|in|the)$/.test(words[j - 1])) j--;
  } while (j - i < n && j > i);
  var rest = words.slice(i, j).join(' ');
  var f = rest ? V.searchFilters(rest) : null, named = rest && V.smart && V.smart.on() && V.smart.matching(rest).some(function (d) { return V.smart.called(d.id, rest); });
  var only = !rest && !!(kind || sort);
  if (!(f || only || (named && (kind || sort)))) return null;
  if (only && !kind) return null;
  if (kind === 'live' && !named) return null;
  var what = kind === 'show' ? V.t('Series') : kind === 'movie' ? V.t('Movies') : '';
  var ph = { kind: kind, sort: sort, like: '', rest: rest, f: named && !(f && f.from) ? null : f, only: only, label: only ? (sort === 'new' ? kind === 'show' ? V.t('New series') : V.t('New movies') : sort === 'best' ? kind === 'show' ? V.t('Best rated series') : V.t('Best rated movies') : kind === 'show' ? V.t('Popular series') : V.t('Popular movies')) : '' };
  if (ph.f && what) ph.f.label += ' · ' + what;
  return ph;
};

/** Words to start a search with when nothing's typed: the categories with the most in them, a holiday's in its weeks first. */
V.browseWords = function (n) {
  var now = new Date(), md = (now.getMonth() + 1) * 100 + now.getDate(), soon = md >= 1115 || md <= 102 ? 'h:christmas' : md >= 1001 && md <= 1031 ? 'h:halloween' : '';
  var list = ((S.settings.smart || {}).defs || []).filter(function (d) { return d.k === 'genre' || d.k === 'theme' || d.k === 'hol' && d.id === soon; }).map(function (d) {
    return { d: d, n: d.id === soon ? 1e9 : V.groupItems('movie', d.id).length + V.groupItems('show', d.id).length };
  }).filter(function (x) { return x.n >= 5; });
  list.sort(function (a, b) { return b.n - a.n; });
  return list.slice(0, n).map(function (x) { return V.smart.label(x.d.id, 'movie'); });
};

/** "90s comedy" → { genres: ['Comedy'], from: 1990, to: 1999, rest: '', label: 'Comedy from the 1990s' }; null when there's nothing to filter on. */
V.searchFilters = function (q) {
  var words = V.norm(q).split(' ').filter(Boolean);
  if (!words.length) return null;
  var genres = [], from = 0, to = 0, rest = [];
  var known = {};
  S.genres.forEach(function (list, name) { known[V.norm(name)] = name; });
  var alias = { scifi: 'Science Fiction', 'sci': 'Science Fiction', romcom: 'Romance', cartoon: 'Animation', cartoons: 'Animation', animated: 'Animation', docs: 'Documentary', documentaries: 'Documentary', doc: 'Documentary', scary: 'Horror', funny: 'Comedy', comedies: 'Comedy', thrillers: 'Thriller', westerns: 'Western', musicals: 'Music', kids: 'Family', war: 'War' };
  for (var i = 0; i < words.length; i++) {
    var w = words[i], two = words[i + 1] ? w + ' ' + words[i + 1] : '';
    var m;
    if (two && known[two]) { genres.push(known[two]); i++; continue; }
    if (two === 'sci fi' || two === 'science fiction') { genres.push('Science Fiction'); i++; continue; }
    if (known[w] && w.length > 2) { genres.push(known[w]); continue; }
    if (known[w.replace(/s$/, '')] && w.length > 3) { genres.push(known[w.replace(/s$/, '')]); continue; }
    if (alias[w] && known[V.norm(alias[w])]) { genres.push(alias[w]); continue; }
    if ((m = /^(19|20)?(\d)0s$/.exec(w))) { var c = m[1] ? +(m[1] + m[2] + '0') : (+m[2] >= 3 ? 1900 + +m[2] * 10 : 2000 + +m[2] * 10); from = c; to = c + 9; continue; }
    if ((m = /^((?:19|20)\d\d)$/.exec(w)) && +m[1] <= new Date().getFullYear() + 2) { from = to = +m[1]; continue; }
    rest.push(w);
  }
  if (!genres.length && !from) return null;
  var label = (genres.length ? genres.join(' & ') : V.t('Films and series')) + (from ? (from === to ? ' ' + V.t('from {from}', { from: from }) : ' ' + V.t('from the {from}s', { from: from })) : '');
  return { genres: genres, from: from, to: to, rest: rest.join(' '), label: label };
};

/** "with tom hanks", "starring …", "actor …" → { name, role: 'cast' }; "directed by nolan", "director …", "created by …",
 *  "films by …" → { name, role: 'dir' }; null for anything else. */
V.peopleQuery = function (q) {
  var s = String(q || '').trim().replace(/\s+/g, ' ');
  var forms = [
    [/^(?:(?:films?|movies?|shows?|series|anything|stuff)\s+)?(?:with|starring|featuring|feat\.?|ft\.?)\s+(.{3,})$/i, 'cast'],
    [/^(?:actor|actress|cast)\s*:?\s+(.{3,})$/i, 'cast'],
    [/^(?:(?:films?|movies?|shows?|series)\s+)?(?:directed by|director|dir\.?|created by|creator|made by)\s*:?\s+(.{3,})$/i, 'dir'],
    [/^(?:films?|movies?|shows?|series)\s+by\s+(.{3,})$/i, 'dir'],
    [/^(?:person|people|who)\s*:?\s+(.{3,})$/i, '']
  ];
  for (var i = 0; i < forms.length; i++) { var m = forms[i][0].exec(s); if (m) return { name: m[1].trim(), role: forms[i][1] }; }
  return null;
};
