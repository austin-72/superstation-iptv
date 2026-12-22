/* Home: hero, then rows — continue watching, recommendations, live now, new… in the order the profile chose. */
'use strict';

V.HOME_ROWS = [
  { id: 'continue', name: V.t('Continue watching') },
  { id: 'neweps', name: V.t('New episodes') },
  { id: 'shared', name: V.t('Sent to you') },
  { id: 'list', name: V.t('My List') },
  { id: 'top', name: V.t('Top picks for you') },
  { id: 'mix', name: V.t('Recommended by several things you watched') },
  { id: 'because', name: V.t('Because you watched…') },
  { id: 'people', name: V.t('Actors and directors you like') },
  { id: 'live', name: V.t('On now') },
  { id: 'ontv', name: V.t('On TV now: sports, films, kids, news') },
  { id: 'events', name: V.t('Events: teams and competitions you follow') },
  { id: 'onlater', name: V.t('On later today: films and sport') },
  { id: 'favs', name: V.t('Favourite channels') },
  { id: 'household', name: V.t('Popular in your household') },
  { id: 'new', name: V.t('New additions') },
  { id: 'genres', name: V.t('Your favourite genres') },
  { id: 'pinned', name: V.t('Pinned categories') },
  { id: 'sharedlists', name: V.t('Shared lists') },
  { id: 'recentch', name: V.t('Recently watched channels') },
  { id: 'random', name: V.t('Something different') },
];

V.MOODS = [
  { id: 'funny', label: V.t('Something funny'), g: ['comedy', 'sitcom', 'stand-up', 'comédie', 'comedia'] },
  { id: 'tense', label: V.t('Edge of my seat'), g: ['thriller', 'action', 'crime', 'mystery', 'suspense'] },
  { id: 'feelgood', label: V.t('Feel-good'), g: ['family', 'romance', 'music', 'musical', 'animation', 'comedy'] },
  { id: 'mind', label: V.t('Mind-bending'), g: ['science fiction', 'sci-fi', 'sci-fi & fantasy', 'fantasy', 'mystery'] },
  { id: 'scary', label: V.t('Something scary'), g: ['horror', 'terror'] },
  { id: 'learn', label: V.t('Learn something'), g: ['documentary', 'history', 'news', 'docu'] },
  { id: 'kids', label: V.t('For the kids'), g: ['kids', 'family', 'animation', 'children'] },
  { id: 'epic', label: V.t('Big & epic'), g: ['adventure', 'war', 'western', 'action & adventure', 'history'] },
];
V.moodItems = function (id) {
  var m = V.MOODS.filter(function (x) { return x.id === id; })[0];
  if (!m) return [];
  var out = [];
  // (Whether a genre or category name fits is worked out once per name, not once per title: there are a few hundred
  // names and a hundred thousand titles.)
  var fit = Object.create(null);
  var fits = function (name) {
    var v = fit[name];
    if (v === undefined) { var g = String(name).toLowerCase(); v = fit[name] = m.g.some(function (w) { return g.indexOf(w) >= 0; }); }
    return v;
  };
  [S.movies, S.shows].forEach(function (list) {
    for (var i = 0; i < list.length; i++) {
      var it = list[i], gn = it.gn, hit = fits(it.g);
      if (!hit && gn) for (var j = 0; j < gn.length && !hit; j++) hit = fits(gn[j]);
      if (hit) out.push(it);
    }
  });
  return V.shuffle(out.filter(function (it) { return !V.inList('hidden', it.k); }), V.hash(id + new Date().toDateString()));
};
/** n items picked at random (the same ones for the same seed) from several lists, without copying them: ok() filters. */
V.sample = function (lists, n, seed, ok) {
  var total = 0, i;
  for (i = 0; i < lists.length; i++) total += (lists[i] || []).length;
  var out = [], seen = {}, s = parseInt(String(seed || Math.random()).replace(/\D/g, '').slice(0, 9) || '7', 10) || 7;
  var at = function (j) { for (var q = 0; q < lists.length; q++) { var l = lists[q] || []; if (j < l.length) return l[j]; j -= l.length; } return null; };
  for (var tries = 0; out.length < n && tries < n * 40 && total; tries++) {
    s = (s * 9301 + 49297) % 233280;
    var j = Math.floor((s / 233280) * total) + (tries % 7) * 104729 % total; // (a step that reaches past the generator's 233280 values)
    j %= total;
    if (seen[j]) continue;
    seen[j] = 1;
    var x = at(j);
    if (ok(x)) out.push(x);
  }
  return out;
};
V.shuffle = function (arr, seed) {
  var a = arr.slice();
  var s = parseInt(String(seed || Math.random()).replace(/\D/g, '').slice(0, 9) || '7', 10) || 7;
  for (var i = a.length - 1; i > 0; i--) { s = (s * 9301 + 49297) % 233280; var j = Math.floor((s / 233280) * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
};

/** Nothing in the catalogue: because the very first one is still being put together? Said, then, and not "add your playlists".
 *  (It's loaded and Home drawn again when it's there: main.js catalog-stale. Asked again in case that word got lost.) */
function firstCatalog(rows) {
  V.api('/api/catalog/state').then(function (st) {
    if (!rows.isConnected || S.items.length) return;
    if (!st.building) { if (st.total && rows._wait) V.emit('catalog-stale', {}); return; }
    if (!rows._wait) rows.innerHTML = V.empty(V.t('Getting the channels and films ready…'), V.t('A big playlist takes a minute or two the first time. This page fills by itself.'), '<div class="spinner"></div>');
    rows._wait = true;
    setTimeout(function () { firstCatalog(rows); }, 5000);
  }).catch(function () {});
}
V.route('home', function (view) {
  var recs = S.recs || { top: [], rows: [], household: [] };
  var hid = new Set(S.data.home.hidden || []);
  var order = (S.data.home.order && S.data.home.order.length ? S.data.home.order : []).concat(V.HOME_ROWS.map(function (r) { return r.id; })).filter(function (x, i, a) { return a.indexOf(x) === i; });
  var hiddenSet = new Set(S.data.hidden);
  var notHidden = function (it) { return it && !hiddenSet.has(it.k); };
  var keysToItems = function (keys) { return (keys || []).map(V.entry).filter(notHidden); };
  var hasVod = S.movies.length + S.shows.length > 0;

  // Hero
  // What you're in the middle of leads (watched in the last two weeks): its picture, how much is left, one Resume
  // button. The film picked for you is for when there's nothing to resume.
  var cw0 = V.continueWatching()[0];
  var resumeIt = cw0 && cw0.it && (cw0.it.t === 'movie' || cw0.it.t === 'episode') && Date.now() - (cw0.at || 0) < 14 * 86400e3 ? cw0.it : null;
  var resumeNext = !!(resumeIt && cw0.next);
  // (The pick for you is from recs fetched up to five minutes ago: not a title hidden since — "Not interested".)
  var heroRec = V.entry(recs.hero);
  if (!notHidden(heroRec)) heroRec = null;
  var heroIt = resumeIt || heroRec || (cw0 || {}).it;
  if (heroIt && heroIt.t === 'episode') heroIt = V.showOf(heroIt) || heroIt;
  if (resumeIt && !(heroIt.t === 'movie' || heroIt.t === 'show')) { resumeIt = null; heroIt = heroRec; }

  var resumeMeta = function () {
    var pr = V.progressOf(resumeIt.k), left = pr && pr.d && !pr.w ? Math.max(1, Math.round((pr.d - pr.p) / 60)) : 0;
    return [resumeIt.t === 'episode' ? V.epLabel(resumeIt) + (resumeIt.et ? ' · ' + resumeIt.et : '') : heroIt.y, resumeNext ? V.t('Next episode') : left ? V.t('{left} min left', { left: left }) : ''].filter(Boolean);
  };
  // (What the banner shows isn't shown again in the Continue watching row right under it: inBanner. Everything else
  // you're in the middle of is in that one row — 2.9: no "Also in progress" in the banner.)
  var inBanner = {};
  // (Only the first 200 with a picture are picked from: those, not a copy of the whole catalogue on every draw of Home.)
  if (!heroIt && hasVod) { var pool = []; [S.movies, S.shows].forEach(function (l) { for (var pi = 0; pi < l.length && pool.length < 200; pi++) if (l[pi].i && notHidden(l[pi])) pool.push(l[pi]); }); heroIt = pool[Math.floor(Math.random() * pool.length)]; }
  var html = '';
  if ((S.data.home.hidden || []).indexOf('hero') >= 0) { heroIt = null; resumeIt = null; } // (Customise → "The big banner at the top": off)
  if (heroIt && (heroIt.t === 'movie' || heroIt.t === 'show')) {
    if (resumeIt) inBanner[resumeIt.k] = 1;
    html += '<section class="hero" style="--tint:' + V.tint(heroIt.n) + '"><div class="hero-bg">' + (heroIt.bd || heroIt.i ? '<img src="' + V.esc(heroIt.bd || heroIt.i) + '" alt="" referrerpolicy="no-referrer"' + (heroIt.bd ? '' : ' class="blur"') + '>' : '') + '</div>' +
      '<div class="hero-body"><div class="hero-kicker">' + (resumeIt ? V.t('Continue watching') : V.esc(heroIt.t === 'show' ? V.t('Series') : V.t('Movie')) + (recs.hero === heroIt.k ? ' ' + V.t('· Picked for you') : '')) + '</div><h2 class="hero-t">' + V.esc(heroIt.n) + '</h2>' +
      '<div class="hero-meta">' + (resumeIt ? resumeMeta() : [heroIt.y, heroIt.c, heroIt.r ? '★ ' + heroIt.r : '', (heroIt.gn || []).slice(0, 3).map(function (g) { return V.t(g); }).join(' · ')].filter(Boolean)).map(function (x) { return '<span class="hm-i">' + V.esc(x) + '</span>'; }).join('') + '</div>' +
      (resumeIt && !resumeNext && V.pctOf(resumeIt.k) > 0 ? '<div class="hero-prog" role="presentation"><i style="width:' + Math.round(V.pctOf(resumeIt.k) * 100) + '%"></i></div>' : '') +
      '<p class="hero-plot" hidden></p>' +
      '<div class="hero-acts"><button class="btn primary lg" data-hero="play">' + V.icon('play') + (resumeIt ? (resumeNext ? ' ' + V.t('Play') + ' ' : ' ' + V.t('Resume') + ' ') + (resumeIt.t === 'episode' ? V.esc(V.epLabel(resumeIt)) : '') : ' ' + V.t('Play')) + '</button><a class="btn lg hero-more" href="' + V.hrefOf(heroIt) + '" aria-label="' + V.t('More info') + '">' + V.icon('info') + '<span> ' + V.t('More info') + '</span></a>' +
      '<button class="icon-btn lg" data-hero="list" aria-label="' + V.t('My List') + '">' + V.icon(V.inList('list', heroIt.k) ? 'check' : 'plus') + '</button></div></div>' +
      '</section>';
  }
  if (hasVod && !V.areaOff('moods')) html += '<section class="row moods-row" aria-label="' + V.t('Moods') + '"><div class="row-h"><h2>' + V.t('In the mood for…') + '</h2></div><div class="moods"><button class="chip accent" data-home="surprise">' + V.icon('sparkle') + ' ' + V.t('Surprise me') + '</button>' + (S.boot && S.boot.profiles && S.boot.profiles.length > 1 ? '<a class="chip" href="#/together">' + V.icon('party') + ' ' + V.t('Pick for several of us') + '</a>' : '') + V.MOODS.filter(function (m) { return !(S.profile && S.profile.kids && (m.id === 'scary' || m.id === 'kids')); }).map(function (m) { return '<a class="chip" href="#/mood/' + m.id + '">' + V.esc(m.label) + '</a>'; }).join('') /* (a kids' profile: no "Something scary", and everything is for kids already) */ + '</div></section>';
  html += '<div class="rows"></div><div class="home-foot"><button class="btn ghost" data-home="customize">' + V.icon('sliders') + ' ' + V.t('Customise this page') + '</button>' + (V.homeFootExtra ? V.homeFootExtra() : '') + '</div>';
  view.innerHTML = '<h1 class="sr-only">' + V.t('Home') + '</h1>' + html;
  if (heroIt) {
    // (3.0.0: its trailer plays behind the words a few seconds later — web/js/ambient.js.)
    if (V.heroTrailer) V.heroTrailer(view, heroIt);
    V.$('[data-hero=play]', view) && (V.$('[data-hero=play]', view).onclick = function () { V.play(resumeIt || heroIt); });
    var lb = V.$('[data-hero=list]', view);
    if (lb) lb.onclick = function () { var hadIt = V.inList('list', heroIt.k); V.toggle('list', heroIt.k).then(function (on) { lb.innerHTML = V.icon(on ? 'check' : 'plus'); if (on !== hadIt) V.toast(on ? V.t('Added to My List') : V.t('Removed from My List')); }); };
    // The banner's words fade in once its story and lettering are here — not drawn, then pushed about as they come.
    // (A moment at most: 0.7 s. Usually they're at hand already.)
    var hb = V.$('.hero-body', view), hbShown = false;
    var hbShow = function () { if (hbShown) return; hbShown = true; if (hb) hb.classList.remove('hb-wait'); };
    if (hb) hb.classList.add('hb-wait');
    setTimeout(hbShow, 700);
    var heroWait = [];
    heroWait.push(V.details(heroIt.k).then(function (d) {
      // (The page may have been drawn again with another title by now.)
      var ht = V.$('.hero-t', view);
      if (!ht || ht.textContent !== heroIt.n) return;
      var p = V.$('.hero-plot', view);
      if (p && d.plot && !resumeIt) { p.textContent = d.plot; p.hidden = false; }
      // Swap the blurred poster for the backdrop (something else may already have copied the details onto the item).
      if (d.bd) { if (!heroIt.bd) heroIt.bd = d.bd; var img = V.$('.hero-bg img.blur', view); if (img) { img.src = d.bd; img.classList.remove('blur'); } }
    }).catch(function () {}));
    // The title in its own lettering (TMDB's logo), when there is one: titlemore.js.
    if (S.settings.tmdb && V.titleMoreData && !V.areaOff('logos') && (heroIt.t === 'movie' || heroIt.t === 'show')) {
      heroWait.push(V.titleMoreData(heroIt.k).then(function (m) { if (m && m.logo) return V.titleLogo(V.$('.hero-t', view), m.logo, heroIt.n); }).catch(function () {}));
    }
    Promise.all(heroWait).then(hbShow, hbShow);
  }
  V.$('[data-home=customize]', view).onclick = V.customizeHome;
  var sb = V.$('[data-home=surprise]', view);
  if (sb) sb.onclick = function () { V.surprise(); };

  var rows = V.$('.rows', view);
  // Rows are built first, then put in order and cut to a page's worth (see below).
  var built = [], curId = '';
  var push = function (el, id) { if (el) built.push({ id: id || curId, el: el }); };
  var add = function (o) { push(V.row(o)); };
  // The recommendation rows (top picks, because you watched…, genres, people) are one row, "For you", with a chip
  // for each; the two channel rows are one, "Your channels". Each sits where the first of its parts would have.
  var recSets = [], chanSets = {};
  var recTitle = V.recTitle;
  var rec = function (o) { if (o.items && o.items.length) { if (!recSets.length) built.push({ id: 'foryou', ph: 'foryou' }); recSets.push(o); } };
  var chan = function (which, items) { if (!chanSets.favs && !chanSets.recentch) built.push({ id: 'channels', ph: 'channels' }); chanSets[which] = items; };
  var builders = {
    continue: function () {
      var cw = V.continueWatching();
      // (Light catalogue: these are the likeliest to be played next — their stream addresses fetched now, not after Play.)
      var need = cw.map(function (c) { return c.it; }).filter(function (x) { return x && x.lz && !x.u; }).slice(0, 40).map(function (x) { return x.k; });
      if (need.length && V.fetchAddresses) V.fetchAddresses(need).catch(function () {});
      add({ id: 'continue', title: V.t('Continue watching for {name}', { name: S.profile.name }), items: cw.filter(function (c) { return !(c.it && inBanner[c.it.k]); }).map(function (c) { return { it: c.it, next: c.next }; }), cardOpts: { shape: 'wide', showName: true } }); // (opens its page, with Resume: ui.js V.cardClick)
    },
    list: function () { add({ id: 'list', title: V.t('My List'), items: V.myListOrdered ? V.myListOrdered().filter(notHidden) : keysToItems(S.data.list), more: '#/mine' }); },
    neweps: function () {
      var ne = S.data.newEps || {};
      var items = Object.keys(ne).sort(function (a, b) { return ne[b].at - ne[a].at; }).map(V.entry).filter(notHidden);
      add({ id: 'neweps', title: V.t('New episodes'), items: items });
    },
    ontv: function () {
      if (!S.live.length) return;
      V.ON_TV.forEach(function (kind) {
        var items = V.onTvOnce(kind.id, 30);
        if (items.length >= 3) add({ id: 'ontv:' + kind.id, title: kind.label, items: items, play: true, more: '#/guide?kind=' + kind.id }); // (only those channels: guide.js)
      });
    },
    onlater: function () { push(V.onLaterRow && V.onLaterRow()); },
    events: function () { push(V.eventsRow && !V.areaOff('follow') && V.eventsRow()); },
    shared: function () {
      var soc = S.socialCache;
      if (!soc || V.areaOff('messages')) return;
      var seen = new Set(), items = [];
      (S.recentShares || []).forEach(function (m) { var it = V.entry(m.item.k); if (it && !seen.has(it.k)) { seen.add(it.k); items.push(it); } });
      add({ id: 'shared', title: V.t('Sent to you'), items: items.slice(0, 20), more: '#/messages' });
    },
    top: function () { rec({ id: 'top', title: V.t('Top picks'), items: keysToItems(recs.top).slice(0, 30) }); },
    mix: function () { (recs.rows || []).filter(function (r) { return r.id.indexOf('mix:') === 0; }).forEach(function (r) { rec({ id: r.id, title: recTitle(r), items: keysToItems(r.keys) }); }); },
    people: function () { (recs.rows || []).filter(function (r) { return r.id.indexOf('cast:') === 0 || r.id.indexOf('dir:') === 0; }).forEach(function (r) { rec({ id: r.id, title: recTitle(r), items: keysToItems(r.keys) }); }); },
    because: function () { (recs.rows || []).filter(function (r) { return r.id.indexOf('because:') === 0; }).forEach(function (r) { rec({ id: r.id, title: recTitle(r), items: keysToItems(r.keys) }); }); },
    genres: function () { (recs.rows || []).filter(function (r) { return r.id.indexOf('genre:') === 0; }).forEach(function (r) { rec({ id: r.id, title: recTitle(r), items: keysToItems(r.keys) }); }); },
    live: function () {
      var favs = keysToItems(S.data.favs).filter(function (x) { return x.t === 'live'; });
      var recent = V.recentChannels().filter(function (x) { return x.t === 'live'; });
      var seen = new Set(), items = [];
      favs.concat(recent).forEach(function (c) { if (!seen.has(c.k)) { seen.add(c.k); items.push(c); } });
      // (The first 40 with something on: not a look at every channel.)
      if (items.length < 12) for (var i = 0, got = 0; got < 40 && i < S.live.length; i++) { var c = S.live[i], np = V.epg.has(c) ? V.epg.nowNext(c).now : null; /* (a made-up block of a channel without a guide isn't something on) */ if (np && !np.ph) { got++; if (!seen.has(c.k)) { seen.add(c.k); items.push(c); } } }
      if (!items.length) items = S.live.slice(0, 30);
      // (Not again the eight channels the "Right now" row above already shows: the same ones, in the same order.)
      var inStrip = V.rightNow && V.rightNow.stripChannels ? V.rightNow.stripChannels().map(function (c) { return c.k; }) : [];
      if (inStrip.length) items = items.filter(function (c) { return inStrip.indexOf(c.k) < 0; });
      add({ id: 'live', title: V.t('On now'), items: items.slice(0, 40), more: '#/live', play: true });
    },
    favs: function () { chan('favs', keysToItems(S.data.favs).filter(function (x) { return x.t === 'live' || x.t === 'radio'; })); },
    recentch: function () { chan('recentch', V.recentChannels().slice(0, 30)); },
    household: function () { add({ id: 'household', title: V.t('Popular in your household'), items: keysToItems(recs.household), numbered: true }); },
    new: function () {
      // (Kept until the catalogue or what's hidden changes: a look at all 73,000 titles, on every draw of Home.)
      var items = V.browseMemo('home.new|' + S.data.hidden.join('|'), function () { return V.topN([S.movies, S.shows], 40, function (x) { return x.ad && notHidden(x) ? x.ad : 0; }); });
      add({ id: 'new', title: V.t('New additions'), items: items, more: '#/movies?sort=new' });
    },
    pinned: function () {
      (S.data.home.pinned || []).forEach(function (p) {
        var parts = p.split('|'), type = parts[0], g = parts.slice(1).join('|');
        var m = V.groupItems(type, g);
        // (Not the titles hidden with "Not interested" — the category's own page leaves them out too: browse.js.)
        var mi = [];
        for (var q = 0; m && q < m.length && mi.length < 40; q++) if (notHidden(m[q])) mi.push(m[q]);
        if (mi.length) add({ id: 'pinned:' + p, title: V.smart ? V.smart.label(g, type) : g, items: mi, more: '#/' + ({ live: 'live', radio: 'radio', movie: 'movies', show: 'series' }[type]) + '?g=' + encodeURIComponent(g), play: type === 'live' || type === 'radio' });
      });
    },
    sharedlists: function () { V.sharedLists().forEach(function (l) { add({ id: 'shared:' + l.id, title: l.name + ' ' + V.t('· shared list'), items: l.items.map(function (x) { return V.entry(x.k); }).filter(notHidden), more: '#/mine' }); }); },
    random: function () {
      if (!hasVod) return;
      // (24 picked straight from the lists — the same ones all day for this profile — instead of sorting all of them
      // into a random order first: on a big catalogue that was a quarter of a second of every visit to Home.)
      var ok = function (x) { return x && x.i && notHidden(x) && !V.progressOf(x.k); };
      add({ id: 'random', title: V.t('Something different'), items: V.sample([S.movies, S.shows], 24, V.hash(new Date().toDateString() + S.profile.id), ok), track: true });
    },
  };
  order.forEach(function (id) { curId = id; if (!hid.has(id) && builders[id]) { try { builders[id](); } catch (e) { console.error(e); } } else if (!hid.has(id) && V.homeRowBuilder) { try { V.homeRowBuilder(id, add); } catch (e) { console.error(e); } } }); // (rows from lists: homelists.js)
  // "For you" (2.9): real rows, not one row with a chip for each set — the top picks, then up to two "Because you
  // watched…" rows (the most recent first). The rest are on their own page (#/foryou), from "More for you".
  V.forYouSets = recSets;
  var fyRows = function () {
    if (!recSets.length) return [];
    var top = recSets.filter(function (r) { return r.id === 'top'; })[0] || recSets[0];
    var seenK = {};
    // (A title already in a row above isn't repeated in the next.)
    var fresh = function (r) { return r.items.filter(function (it) { return !seenK[it.k]; }); };
    var take = function (items) { items.forEach(function (it) { seenK[it.k] = 1; }); return items; };
    var shown = [{ r: top, items: take(fresh(top)) }];
    // Up to two "Because you watched…" rows — the first two that still have something of their own once the rows above
    // have had theirs: "Because you watched Better Call Saul" was left with the last 2 of its 20, the rest already in
    // Top picks.
    recSets.forEach(function (r) {
      if (shown.length >= 3 || r === top || r.id.indexOf('because:') !== 0) return;
      var items = fresh(r);
      if (items.length >= Math.min(8, r.items.length)) shown.push({ r: r, items: take(items) });
    });
    return shown.map(function (x, i) {
      return V.row({ id: 'foryou', title: i ? x.r.title : V.t('Top picks for {name}', { name: S.profile.name }), items: x.items, track: true, extra: !i && recSets.length > shown.length ? '<a class="row-more" href="#/foryou">' + V.t('More for you') + ' ' + V.icon('next') + '</a>' : '' });
    }).filter(Boolean);
  };
  var expanded = [];
  built.forEach(function (b) {
    if (b.ph === 'foryou') { fyRows().forEach(function (el) { expanded.push({ id: 'foryou', el: el }); }); return; }
    if (b.ph === 'channels') {
      // (Not the channels "Right now" already shows above — the same favourites and recent ones, one row up.)
      var seenCh = {};
      if (V.rightNow && V.rightNow.stripChannels) V.rightNow.stripChannels().forEach(function (c) { seenCh[c.k] = 1; });
      var both = (chanSets.favs || []).concat(chanSets.recentch || []).filter(function (c) { if (seenCh[c.k]) return false; seenCh[c.k] = 1; return true; });
      b.el = V.row({ id: 'channels', title: V.t('Your channels'), items: both, play: true, more: chanSets.favs && chanSets.favs.length ? '#/live?g=__fav' : '#/live' });
    }
    expanded.push(b);
  });
  built = expanded;
  built = built.filter(function (b) { return b.el; });
  // The order: yours, if you set one in Customise. Otherwise the page sorts itself (V.homeOrder): what you're in the
  // middle of and new episodes first, live TV up at the hours you watch it here, rows you use up, rows you never do down.
  var ids = [];
  built.forEach(function (b) { if (ids.indexOf(b.id) < 0) ids.push(b.id); });
  if (!V.homeManual()) {
    var sorted = V.homeOrder(ids);
    built = built.map(function (b, i) { return { b: b, i: i }; }).sort(function (x, y) { return (sorted.indexOf(x.b.id) - sorted.indexOf(y.b.id)) || (x.i - y.i); }).map(function (x) { return x.b; });
  }
  // A page's worth (8 rows); the rest behind "More" — open for the rest of this visit once asked for.
  // (Rows that are still hidden — events and "on later" fill in afterwards, or go away — don't use up a place.)
  var CAP = 8, shownN = 0, cut = built.length;
  built.forEach(function (b, i) { if (!b.el.hidden) shownN++; if (shownN === CAP && cut === built.length) cut = i + 1; });
  var open = !!V.ls.session('home.more') || built.length - cut <= 1;
  built.forEach(function (b, i) { b.el._hid = b.id; if (open || i < cut) rows.appendChild(b.el); });
  if (!open) {
    var rest = built.slice(cut);
    var mb = document.createElement('div');
    mb.className = 'home-more';
    mb.innerHTML = '<button class="btn" data-home="more">' + V.icon('down') + ' ' + rest.length + ' ' + V.t('more rows') + '</button>';
    rows.appendChild(mb);
    V.$('button', mb).onclick = function () {
      V.ls.session('home.more', 1);
      mb.remove();
      rest.forEach(function (b) { rows.appendChild(b.el); });
      var f = null;
      rest.some(function (b) { f = b.el.hidden ? null : V.$('a[href], button:not([disabled]), [tabindex="0"]', b.el); return !!f; });
      if (f && f.focus) f.focus();
    };
  }
  // 2.9: right under what you're in the middle of, "Right now" (who's watching, channels on now, the guide); then My
  // List; then the moods (Surprise me first). Each goes as high as the rows above it allow.
  var after = function (el, ids) {
    // (After the first of those rows there is, in the order asked: My List if it's there, else Right now, and so on.)
    var at = null, kids = Array.prototype.slice.call(rows.children);
    ids.some(function (id) { kids.some(function (c) { if (c._hid === id) at = c; return !!at; }); return !!at; });
    if (at) rows.insertBefore(el, at.nextSibling); else rows.insertBefore(el, rows.firstChild);
  };
  var rnHtml = V.rightNow.strip();
  if (rnHtml) {
    var tmp = document.createElement('div'); tmp.innerHTML = rnHtml;
    var rnEl = tmp.firstChild; rnEl._hid = 'rightnow';
    after(rnEl, ['neweps', 'continue']);
    V.rightNow.mount(rnEl);
  }
  var moodEl = V.$('.moods-row', view);
  if (moodEl) { moodEl._hid = 'moods'; after(moodEl, ['list', 'rightnow', 'neweps', 'continue']); }
  var seenIds = [];
  built.slice(0, open ? built.length : cut).forEach(function (b) { if (!b.el.hidden && seenIds.indexOf(b.id) < 0) seenIds.push(b.id); });
  V.homeSeen(seenIds);
  rows.addEventListener('click', function (e) {
    var sec = e.target.closest('.card, .ol-card') && e.target.closest('section.row, section');
    if (sec && sec._hid) V.homeUsed(sec._hid);
  });
  if (V.homeBare(rows)) {
    rows.innerHTML = S.items.length ? V.empty(V.t('Nothing here yet'), V.t('Start watching something and this page fills up with picks for you.')) : V.empty(V.t('No channels or videos yet'), S.profile.admin ? V.t('Add your playlists in Admin → Lists. Everyone sees them as soon as they’re loaded.') : V.t('The admin hasn’t added any playlists yet.'), S.profile.admin ? '<div class="btn-row empty-acts"><a class="btn primary" href="#/admin/lists?add=1">' + V.t('Add a list') + '</a>' + (S.admin && S.admin.settings && S.admin.settings.setupDone ? '' : ' <a class="btn" href="#/setup">' + V.t('The setup guide') + '</a>') + '</div>' : '');
    if (!S.items.length) firstCatalog(rows);
  }
  if (!S.recs || Date.now() - (S.recsAt || 0) > 5 * 60e3) V.loadRecs();
  if (V.loadHomeLists) V.loadHomeLists();
});

/**
 * Home has nothing to show, and says so. (3.0.10: "Right now" waits on the page, hidden, until there's something for it, and
 * counted as a row: a new server's first page, before any list is added, was blank — no word of what to do, and no "Add a list".)
 */
V.homeBare = function (rows) { return !S.items.length || !rows.children.length; };

/* How this profile uses Home on this device: which rows it picks from, and whether it watches live TV or films and
   series at each time of day. Kept on the device (so a TV and a phone each get their own order); halved every two
   weeks so old habits fade. */
var LIVE_ROWS = { live: 1, ontv: 1, events: 1, onlater: 1, channels: 1 };
var useKey = function () { return 'home.use.' + ((S.profile && S.profile.id) || ''); };
var useGet = function () {
  var u = V.ls.get(useKey(), null) || {};
  u.r = u.r || {}; u.s = u.s || {}; u.h = u.h || {};
  var day = Math.floor(Date.now() / 86400e3);
  if (!u.d) u.d = day;
  if (day - u.d >= 14) { u.d = day; [u.r, u.s].forEach(function (m) { Object.keys(m).forEach(function (k) { m[k] = Math.floor(m[k] / 2); if (!m[k]) delete m[k]; }); }); Object.keys(u.h).forEach(function (k) { u.h[k] = [Math.floor(u.h[k][0] / 2), Math.floor(u.h[k][1] / 2)]; }); }
  return u;
};
var hourBucket = function () { var h = new Date().getHours(); return h < 5 ? 'n' : h < 11 ? 'm' : h < 17 ? 'a' : h < 23 ? 'e' : 'n'; };
V.homeUsed = function (id) { var u = useGet(); u.r[id] = Math.min(999, (u.r[id] || 0) + 1); V.ls.set(useKey(), u); };
/** Rows shown on a visit (counted at most once every ten minutes: the page is drawn several times as things load). */
V.homeSeen = function (ids) {
  var u = useGet();
  if (Date.now() - (u.t || 0) < 600e3) return;
  u.t = Date.now();
  ids.forEach(function (id) { u.s[id] = Math.min(999, (u.s[id] || 0) + 1); });
  V.ls.set(useKey(), u);
};
/** Something was played: live or not, at this time of day. */
V.homePlayed = function (it) {
  if (!it || !S.profile) return;
  var u = useGet(), b = hourBucket(), c = u.h[b] || [0, 0];
  c[it.t === 'live' || it.t === 'radio' || it.t === 'catchup' ? 0 : 1]++;
  u.h[b] = c;
  V.ls.set(useKey(), u);
};
/** Did this profile put the rows in an order of its own (Customise → the arrows)? Saved in the standard order — as
    Customise used to do when only a row was hidden — isn't one. */
V.homeManual = function () {
  var o = (S.data.home && S.data.home.order) || [];
  if (!o.length) return false;
  // (Rows from lists — "xl:…" — are put after Continue by the page that adds them: where they sit isn't your order.)
  var std = V.HOME_ROWS.map(function (r) { return r.id; }).filter(function (id) { return o.indexOf(id) >= 0 && id.indexOf('xl:') !== 0; });
  var mine = o.filter(function (id) { return std.indexOf(id) >= 0; });
  return mine.join('|') !== std.join('|');
};
/** The rows' ids, sorted for now (the order given is the standard one). */
V.homeOrder = function (ids, use, bucket, tv) {
  var u = use || useGet(), c = u.h[bucket || hourBucket()] || [0, 0], n = c[0] + c[1];
  var liveAdj = n >= 5 ? (c[0] / n > 0.6 ? -6 : c[0] / n < 0.25 ? 3 : 0) : (tv === undefined ? V.device.tv : tv) ? -2 : 0;
  var FIRST = { 'continue': -300, neweps: -200, shared: -100 };
  var score = {};
  ids.forEach(function (id, i) {
    if (FIRST[id]) { score[id] = FIRST[id]; return; }
    var clicks = u.r[id] || 0;
    score[id] = i - Math.min(5, 1.5 * Math.log(1 + clicks) / Math.LN2) + ((u.s[id] || 0) >= 15 && !clicks ? 4 : 0) + (LIVE_ROWS[id] ? liveAdj : 0);
  });
  return ids.slice().sort(function (a, b) { return (score[a] - score[b]) || (ids.indexOf(a) - ids.indexOf(b)); });
};

V.loadRecs = function () {
  if (V._recsLoading) return V._recsLoading; // (one request at a time: start-up asks from several places)
  S.recsAt = Date.now();
  var who = S.profile && S.profile.id;
  var mine = V._recsLoading = V.api('/api/recs').then(function (r) {
    if (!S.profile || S.profile.id !== who) return; // (someone else picked their profile meanwhile)
    var changed = JSON.stringify(r.top) !== JSON.stringify((S.recs || {}).top);
    S.recs = r;
    var draw = function () { if (changed && /^(home|foryou)$/.test(document.body.dataset.page)) V.redraw(); };
    // (The banner's film and the first picks, while the rest of a big catalogue is still coming: store.js V.wantItems.)
    if (S.catalogLoading && V.wantItems) return V.wantItems([r.hero].concat((r.top || []).slice(0, 20))).then(draw);
    draw();
  }).catch(function () {}).then(function () { if (V._recsLoading === mine) V._recsLoading = null; });
  return mine;
};

/** A title's full details, kept for a couple of minutes (the home page is re-drawn several times as things load). */
V.details = function (k) {
  var c = V._details || (V._details = {});
  var hit = c[k];
  if (hit && Date.now() - hit.at < 120e3) return hit.p;
  var p = V.api('/api/item/' + encodeURIComponent(k));
  c[k] = { at: Date.now(), p: p };
  p.catch(function () { if (c[k] && c[k].p === p) delete c[k]; });
  return p;
};

// The server writes these rows' titles in English ("Because you watched Heat", "Comedy picks for you"): said here in
// the viewer's language, from what kind of row it is (its id) and the name the title ends with.
V.recTitle = function (r) {
  var t = r.title || '', kind = r.id.slice(0, r.id.indexOf(':'));
  var rest = function (pre) { return t.indexOf(pre) === 0 ? t.slice(pre.length) : ''; }, n;
  if (kind === 'genre') return V.t('{genre} picks for you', { genre: V.t(r.id.slice(6).replace(/(^|[\s\/-])(\S)/g, function (m, a, c) { return a + c.toUpperCase(); })) });
  if (kind === 'mix' && (n = rest('Because you watched ')) && / and more$/.test(n)) return V.t('Because you watched {names} and more', { names: n.slice(0, -9) });
  if ((kind === 'mix' || kind === 'because') && (n = rest('Because you watched '))) return V.t('Because you watched {name}', { name: n });
  if (kind === 'cast' && (n = rest('More with '))) return V.t('More with {name}', { name: n });
  if (kind === 'dir' && (n = rest('Directed by '))) return V.t('Directed by {name}', { name: n });
  return t;
};

/** "More for you" (2.9): every set of picks Home has — top picks, because you watched…, actors you like, genres — as
 *  rows of their own. (Home shows the first three.) */
V.route('foryou', function (view) {
  var sets = V.forYouSets || [];
  // (Opened straight here — the page reloaded, a link: Home hasn't been drawn, so its rows are made here. It said
  // "Nothing picked yet" to someone with a page full of picks.)
  if (!sets.length && S.recs) {
    var known = function (keys) { return (keys || []).map(V.entry).filter(function (x) { return x && !V.inList('hidden', x.k); }); };
    sets = [{ id: 'top', title: V.t('Top picks'), items: known(S.recs.top).slice(0, 30) }].concat((S.recs.rows || []).map(function (r) { return { id: r.id, title: V.recTitle(r), items: known(r.keys) }; })).filter(function (r) { return r.items.length; });
  }
  view.innerHTML = V.pageHead(V.t('For {name}', { name: S.profile.name })) + '<div class="rows"></div>';
  var rows = V.$('.rows', view);
  if (!sets.length) { rows.innerHTML = V.empty(V.t('Nothing picked yet'), V.t('Watch and rate a few things, and picks for you appear here.')); if (!S.recs) V.loadRecs(); return; }
  sets.forEach(function (r) { var el = V.row({ id: r.id, title: r.title, items: r.items, track: true }); if (el) rows.appendChild(el); });
});

V.route('mood', function (view, r) {
  var m = V.MOODS.filter(function (x) { return x.id === r.args[0]; })[0];
  if (!m) return V.router.go('#/home', true);
  view.innerHTML = V.pageHead(m.label) + '<div class="grid-host"></div>';
  V.grid(V.$('.grid-host', view), V.moodItems(m.id), { empty: V.t('Nothing matched this mood yet. Titles need genre information — the admin can turn on TMDB in Admin → Recommendations.') });
});

V.customizeHome = function () {
  var home = S.data.home;
  var order = (home.order && home.order.length ? home.order : []).concat(V.HOME_ROWS.map(function (r) { return r.id; })).filter(function (x, i, a) { return a.indexOf(x) === i && V.HOME_ROWS.some(function (r) { return r.id === x; }); });
  var hidden = new Set(home.hidden || []);
  var pinned = (home.pinned || []).slice();
  var moved = false;
  var render = function (d) {
    V.$('.rows-edit', d).innerHTML = order.map(function (id, i) {
      var r = V.HOME_ROWS.filter(function (x) { return x.id === id; })[0];
      return '<li><label class="check"><input type="checkbox" data-show="' + id + '"' + (hidden.has(id) ? '' : ' checked') + '><span>' + V.esc(r.name) + '</span></label><span class="sp"></span>' +
        '<button class="icon-btn sm" data-up="' + i + '" aria-label="' + V.t('Move up') + '"' + (i ? '' : ' disabled') + '>' + V.icon('up') + '</button><button class="icon-btn sm" data-down="' + i + '" aria-label="' + V.t('Move down') + '"' + (i < order.length - 1 ? '' : ' disabled') + '>' + V.icon('down') + '</button></li>';
    }).join('');
    V.$('.pins', d).innerHTML = pinned.length ? pinned.map(function (p, i) { return '<span class="chip on">' + V.esc(V.smart ? V.smart.label(p.split('|').slice(1).join('|'), p.split('|')[0]) : p.split('|').slice(1).join('|')) + ' <button class="x" data-unpin="' + i + '" aria-label="' + V.t('Unpin') + '">' + V.icon('x') + '</button></span>'; }).join('') : '<span class="dim">' + V.t('No pinned categories yet.') + '</span>';
  };
  var groupOpts = [];
  ['movie', 'show', 'live', 'radio'].forEach(function (t) { V.groupList(t).forEach(function (g) { groupOpts.push('<option value="' + V.esc(t + '|' + g.name) + '">' + V.esc(V.TYPE_NAMES[t] + ' · ' + g.label) + ' (' + g.items.length + ')</option>'); }); });
  V.dialog({
    title: V.t('Customise your home page'), wide: true,
    body: '<p class="dim">' + V.t('Choose which rows you see. Until you move one, the page orders them itself — by the time of day, this device, and the rows you use; move any with the arrows and they stay in your order (Reset goes back). Recommendations share one “For you” row, and favourite and recent channels one “Your channels” row.') + '</p><label class="check"><input type="checkbox" data-show="hero"' + (hidden.has('hero') ? '' : ' checked') + '><span>' + V.t('The big banner at the top (what to resume, or a pick for you)') + '</span></label>' + (V.areaOff('rightnow') ? '' : '<label class="check"><input type="checkbox" data-show="rightnow"' + (hidden.has('rightnow') ? '' : ' checked') + '><span>' + V.t('Right now: who else is watching, new messages, your next reminder and what’s on') + '</span></label>') + '<ul class="rows-edit"></ul>' + (V.homeFootExtra ? '<p>' + V.homeFootExtra() + '</p>' : '') + '<h3>' + V.t('Pinned categories') + '</h3><p class="dim">' + V.t('Pinned categories get their own row.') + '</p><div class="pins chips"></div>' +
      '<div class="inline"><select class="input" data-pick><option value="">' + V.t('Choose a category…') + '</option>' + groupOpts.join('') + '</select><button class="btn" data-pin>' + V.t('Pin') + '</button></div>',
    actions: [{ label: V.t('Reset'), fn: function () { S.data.home = { order: [], hidden: [], pinned: [] }; V.saveHome(); V.router.refresh(); } }, { label: V.t('Save'), primary: true, fn: function () { // (Not moved: the order stays as it was, not emptied — a list row's place after Continue went with it, to the bottom.)
 S.data.home = { order: moved || V.homeManual() ? order : (home.order || []), hidden: Array.from(hidden), pinned: pinned }; V.saveHome(); V.router.refresh(); } }],
    onOpen: function (d) {
      render(d);
      d.addEventListener('click', function (e) {
        var b;
        if ((b = e.target.closest('[data-up]'))) { moved = true; var i = +b.dataset.up; order.splice(i - 1, 0, order.splice(i, 1)[0]); render(d); }
        else if ((b = e.target.closest('[data-down]'))) { moved = true; var j = +b.dataset.down; order.splice(j + 1, 0, order.splice(j, 1)[0]); render(d); }
        else if ((b = e.target.closest('[data-unpin]'))) { pinned.splice(+b.dataset.unpin, 1); render(d); }
        else if (e.target.closest('[data-pin]')) { var v = V.$('[data-pick]', d).value; if (v && pinned.indexOf(v) < 0) { pinned.push(v); hidden.delete('pinned'); } render(d); }
      });
      d.addEventListener('change', function (e) { var id = e.target.dataset.show; if (id) { if (e.target.checked) hidden.delete(id); else hidden.add(id); } });
    },
  });
};

// ---------------------------------------------------------------- on TV now, by kind (from the guide's categories)
V.ON_TV = [
  { id: 'sports', label: V.t('Sports on now'), cat: /sport|football|soccer|basketball|baseball|hockey|tennis|golf|racing|motor|boxing|mma|ufc|wrestling|cricket|rugby|athletic|nfl|nba|nhl|mlb|ncaa|f1\b|formula/i, grp: /sport|espn|ppv|dazn|nfl|nba|nhl|mlb|tsn|bein|fox sports|sky sports|tnt sports|golf|racing|ufc|wwe/i },
  { id: 'movies', label: V.t('Films on TV now'), cat: /^(movie|movies|film|films|feature film|cinema)$|\bmovie\b/i, grp: /movie|cinema|film|hbo|starz|showtime|cinemax|tcm|amc/i, needCat: true },
  { id: 'kids', label: V.t('Kids’ TV on now'), cat: /kids|children|animation|cartoon|preschool|family/i, grp: /kids|cartoon|disney junior|nick jr|nickelodeon|boomerang|baby/i },
  { id: 'news', label: V.t('News on now'), cat: /news|current affairs/i, grp: /news|cnn|msnbc|fox news|bbc news|sky news|cnbc|bloomberg/i },
];
/** Does an event channel's name say it's live, and is it still? (3.0.10: the name is only read again with its list, hours
 *  later: a game over since the afternoon was still marked Live, and in "Sports on now". Its listing, from the same
 *  name, knows when it ends.) */
V.liveEvent = function (c) { return c.es === 'live' && !(c.E && V.epg.any() && !V.epg.nowNext(c).now); };
// All four kinds in one pass over the channels (tens of thousands of them), kept for the minute: the home page is drawn
// several times as things load.
var onTvMemo = null;
var OFF_AIR = /^\s*(sign[\s-]*off|off[\s-]*air|close[\s-]*down|station (is )?closed|end of (transmission|broadcast)|(paid|sponsored) programming|infomercial|teleshopping|programming (will )?resumes?\b|no (programme|program|broadcast|signal))/i;
V.on('epg', function () { onTvMemo = null; });
V.onTvNow = function (kind) {
  if (!V.ON_TV.some(function (x) { return x.id === kind; })) return [];
  var stamp = [Math.floor(Date.now() / 60000), S.catalogStamp, S.live.length, S.data.favs.length, S.data.favs[0], S.data.hidden.length, S.data.hidden[0]].join('|');
  if (!onTvMemo || onTvMemo.stamp !== stamp) onTvMemo = { stamp: stamp, by: onTvAll() };
  return onTvMemo.by[kind].slice();
};
/** The same, each programme once, on the first of its channels, a favourite before others. (3.0.10: one game on thirty
 *  stations of a network was the whole of "Sports on now". "See all" has every channel.) max: the first so many of them
 *  (a row's worth: the names of thousands of programmes were gone through for 30, four times over at every draw of Home). */
V.onTvOnce = function (kind, max) {
  var once = {}, all = V.onTvNow(kind), out = [];
  for (var i = 0; i < all.length && !(max && out.length >= max); i++) {
    var c = all[i], p = V.epg.nowNext(c).now, t = p && !p.ph ? V.norm(p.t) : '', k = t && t + '|' + V.norm(p.st) + '|' + p.s;
    if (k && once[k]) continue;
    if (k) once[k] = 1;
    out.push(c);
  }
  // (Only a final on, on five stations: those, as before, not a row too short to be shown.)
  return out.length < 3 ? out.concat(all.filter(function (c) { return out.indexOf(c) < 0; })) : out;
};
// The channels that can be in them, each with where in its listings it was last found to be. (3.0.10: every one of 33,000
// was looked up in the guide again for each new minute Home was drawn in: half of what drawing it took, half a second on a
// TV. Now only whether what was on is still on; a programme's kinds are worked out when it begins.)
var onTvSet = null;
function onTvChannels() {
  var hid = S.data.hidden, stamp = [V.epg.version ? V.epg.version() : '', S.catalogStamp, S.live.length, hid.length, hid[0], hid[hid.length - 1]].join('|');
  if (onTvSet && onTvSet.stamp === stamp && onTvSet.live === S.live && V.epg.listed) return onTvSet.list;
  var hidden = new Set(hid), out = []; // (a Set: thousands of channels × the hidden list)
  var any = V.epg.any(); // (the guide not here yet: 33,000 channels asked in vain, on every draw of Home until it was)
  for (var i = 0; i < S.live.length; i++) {
    var c = S.live[i];
    if (hidden.has(c.k)) continue;
    // (No guide for it: nothing on, without making up the placeholder blocks to find that out.)
    var has = any && V.epg.has(c), l = has && V.epg.listed ? V.epg.listed(c) : null;
    if (l || (has && !V.epg.listed) || c.es === 'live') out.push({ c: c, l: l, i: 0, p: undefined, hit: null, ask: has && !V.epg.listed });
  }
  onTvSet = { stamp: stamp, live: S.live, list: out, at: 0 };
  return out;
}
function onTvAll() {
  var by = {}, favs = new Set(S.data.favs), t = Date.now(), list = onTvChannels(), ofCats = {}, sorted = {};
  V.ON_TV.forEach(function (k) { sorted[k.id] = [[], [], [], []]; });
  var back = t < onTvSet.at; onTvSet.at = t; // (the clock put back: looked for from the start again)
  for (var i = 0; i < list.length; i++) {
    var x = list[i], c = x.c, now = null, l = x.l;
    if (l) {
      if (back) x.i = 0;
      while (x.i < l.length && l[x.i].e <= t) x.i++;
      if (x.i < l.length && l[x.i].s <= t) now = l[x.i];
    } else if (x.ask) now = V.epg.nowNext(c).now;
    if (now && now.ph) now = null; // (a placeholder block isn't a programme)
    if (x.p !== now) { x.p = now; x.hit = onTvKinds(c, now, ofCats); }
    if (x.hit) for (var h = 0; h < x.hit.length; h++) sorted[x.hit[h]][3 - (favs.has(c.k) ? 2 : 0) - (now ? 1 : 0)].push(c);
  }
  V.ON_TV.forEach(function (k) { var s = sorted[k.id]; by[k.id] = s[0].concat(s[1], s[2], s[3]); }); // (favourites first, then those with a programme)
  return by;
}
/** The kinds (ids of V.ON_TV) a channel is in with this programme on (null: none known), or null. */
function onTvKinds(c, now, ofCats) {
  // (Off the air — "SIGN OFF" on four beIN channels at 2 AM was a third of "Sports on now" — or an advert.)
  if (now && OFF_AIR.test(now.t || '')) return null;
  if (!now && !V.liveEvent(c)) return null; // (nothing on: in none of them)
  var cats = now && now.c ? [].concat(now.c).join(' ') : '', out = null;
  // (A guide's few hundred categories: each looked at once, not for each of ten thousand channels.)
  var gn = cats ? '' : c.g + ' ' + c.n, fit = cats && (ofCats['|' + cats] || (ofCats['|' + cats] = V.ON_TV.map(function (x) { return x.cat.test(cats); })));
  for (var j = 0; j < V.ON_TV.length; j++) {
    var k = V.ON_TV[j], hit = false;
    if (cats) hit = fit[j];
    else if (!k.needCat) hit = k.grp.test(gn) && (k.id !== 'kids' || c.kd || /kids|cartoon|junior|nick/i.test(gn));
    if (hit) (out || (out = [])).push(k.id);
  }
  return out;
}

// ---------------------------------------------------------------- surprise me
V.surprise = function () {
  var recs = S.recs || {};
  var pool = (recs.top || []).slice(0, 40).map(V.entry).filter(function (x) { return x && !V.progressOf(x.k) && S.data.hidden.indexOf(x.k) < 0; });
  if (pool.length < 5) {
    // Up to 300 well-rated titles not started, picked at random from all over the catalogue — not the first 300 in
    // catalogue order, and without copying the (often 100k-entry) lists on each click.
    var mv = S.movies || [], sh = S.shows || [], total = mv.length + sh.length, seen = new Set(), extra = [];
    var at = function (n) { return n < mv.length ? mv[n] : sh[n - mv.length]; };
    var ok = function (x) { return x && x.i && (x.r || 0) >= 6.5 && !V.progressOf(x.k) && !seen.has(x) && !V.inList('hidden', x.k); };
    for (var tries = 0; tries < 3000 && extra.length < 300 && total; tries++) { var x = at(Math.floor(Math.random() * total)); if (ok(x)) { seen.add(x); extra.push(x); } }
    // (Few qualify: go through the rest in order, from a random place, so none of them is missed.)
    if (extra.length < 300 && total) for (var n = 0, from = Math.floor(Math.random() * total); n < total && extra.length < 300; n++) { var y = at((from + n) % total); if (ok(y)) { seen.add(y); extra.push(y); } }
    pool = pool.concat(extra);
  }
  if (!pool.length) return V.toast(V.t('Watch a few things first and this gets better.'));
  var shown = [];
  var pick = function () { var left = pool.filter(function (x) { return shown.indexOf(x) < 0; }); if (!left.length) { shown = []; left = pool; } var it = left[Math.floor(Math.random() * left.length)]; shown.push(it); return it; };
  var it = pick();
  var draw = function (d) {
    var cur = it;
    V.$('.surprise', d).innerHTML = '<div class="sp-art">' + V.art(it.i, it.n, 'art') + '</div><div class="sp-b"><div class="dim">' + V.esc(it.t === 'show' ? V.t('Series') : V.t('Movie')) + '</div><h3>' + V.esc(it.n) + '</h3><div class="dim">' + [it.y, it.r ? '★ ' + it.r : '', it.d ? V.fmtLen(it.d) : '', (it.gn || []).slice(0, 3).join(' · ')].filter(Boolean).map(V.esc).join(' · ') + '</div><p class="sp-plot dim clamp3"></p></div>';
    V.details(it.k).then(function (x) { var p = V.$('.sp-plot', d); if (p && x.plot && it === cur) p.textContent = x.plot; }).catch(function () {});
  };
  V.dialog({
    title: V.t('How about this?'), cls: 'surprise-dlg',
    body: '<div class="surprise"></div>',
    actions: [
      { label: V.t('Another one'), fn: function (d) { it = pick(); draw(d); return false; } },
      { label: V.t('More info'), fn: function () { V.router.go(V.hrefOf(it)); } },
      { label: V.t('Play'), primary: true, fn: function () { V.play(it); } },
    ],
    onOpen: draw,
  });
};

// ---------------------------------------------------------------- pick something for several of us
V.route('together', function (view, r) {
  var chosen = (r.q.get('with') || '').split(',').filter(Boolean);
  var people = ((S.boot && S.boot.profiles) || []).filter(function (p) { return p.id !== S.profile.id; });
  view.innerHTML = V.pageHead(V.t('Pick for several of us')) + '<p class="dim">' + V.t('Choose who’s watching with you. You get things everyone should like — and nobody has seen.') + '</p>' +
    '<div class="together-who">' + people.map(function (p) { var on = chosen.indexOf(p.id) >= 0; return '<button class="who' + (on ? ' on' : '') + '" data-p="' + p.id + '" aria-pressed="' + on + '"><span class="who-av">' + V.avatar(p.avatar, 'lg') + '<span class="who-ok">' + V.icon('check') + '</span></span><span>' + V.esc(p.name) + '</span></button>'; }).join('') + '</div><div class="grid-host"></div>';
  var host = V.$('.grid-host', view);
  var seq = 0;
  var draw = function () {
    var mine = ++seq;
    if (!people.length) { host.innerHTML = V.empty(V.t('Nobody else here yet'), V.t('This needs more than one profile. The admin can add them in Admin → Profiles.'), '', 'users'); return; }
    if (!chosen.length) { host.innerHTML = V.empty(V.t('Who’s with you?'), V.t('Pick the people watching with you.'), '', 'users'); return; }
    host.innerHTML = '<div class="spinner"></div>';
    V.api('/api/recs/group?ids=' + chosen.join(',')).then(function (res) {
      if (mine !== seq) return; // (someone else was picked meanwhile)
      var items = res.keys.map(V.entry).filter(Boolean);
      host.innerHTML = '';
      if (!res.common) host.insertAdjacentHTML('beforeend', '<p class="dim">' + V.t('You don’t have much in common yet, so here’s a mix of each person’s top picks.') + '</p>');
      var g = document.createElement('div');
      host.appendChild(g);
      V.grid(g, items, { empty: V.t('Nothing yet — watch a few things first.') });
    }).catch(function (e) { if (mine === seq) host.innerHTML = V.failed(e); });
  };
  // Picking someone updates the picks in place (focus and scroll stay where they are — easier with a remote).
  V.$$('[data-p]', view).forEach(function (b) {
    b.onclick = function () {
      var i = chosen.indexOf(b.dataset.p);
      if (i >= 0) chosen.splice(i, 1); else chosen.push(b.dataset.p);
      var on = chosen.indexOf(b.dataset.p) >= 0;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
      try { history.replaceState(null, '', '#/together' + (chosen.length ? '?with=' + chosen.join(',') : '')); } catch (e) {}
      draw();
    };
  });
  draw();
});

// ---------------------------------------------------------------- a new profile: what do you like?
V.onboard = function () {
  var pid = S.profile && S.profile.id;
  if (!pid) return;
  // (3.0.10: only on Home, and nothing playing: someone quick had it open over the film or the title's page they'd gone to.
  // Back on Home, it's asked.)
  var elsewhere = function () { return document.body.dataset.page !== 'home' || !!(V.watch && V.watch.it); };
  var later = function () { if (V._onboardWait) return; V._onboardWait = true; var off = V.on('route', function (r) { if (r.name === 'home') setTimeout(function () { if (elsewhere() || !V._onboardWait) return; V._onboardWait = false; off(); if (S.profile && S.profile.id === pid && S.data && !S.data.history.length && !Object.keys(S.data.ratings || {}).length) V.onboard(); }, 1500); }); };
  if (elsewhere()) return later();
  V.api('/api/onboard').then(function (r) {
    if (elsewhere()) return later();
    // (Not of another profile — switched while this was on its way — nor twice: the profile left and opened again
    // quickly started a second ask.)
    if (!S.profile || S.profile.id !== pid || !S.data || S.data.prefs.onboarded || V.$('dialog.onboard-dlg')) return;
    // (No catalogue yet — a new install's admin, before any list is added: asked again next time instead of marked
    // done for good. A catalogue with nothing to suggest is marked done below, so it isn't looked through every start.)
    if (!r.keys.length && !(S.items && S.items.length)) return;
    var items = r.keys.map(V.entry).filter(Boolean);
    if (items.length < 8) { V.setPref('onboarded', true); return; }
    var picked = [];
    V.dialog({
      title: V.t('What do you like?'), wide: true, cls: 'onboard-dlg', dismiss: false,
      // (Its × closes it too: counted as Skip — it came back every time the app was opened.)
      // (Only for the profile it was asked of: left open behind "Switch profile", it would otherwise mark the next one.)
      onClose: function (v) { if (v === null && S.profile && S.profile.id === pid && S.data) V.setPref('onboarded', true); },
      body: '<p class="dim">' + V.t('Pick a few things you’ve enjoyed (3 or more), and your recommendations start from there.') + '</p><div class="onb-grid">' + items.map(function (it) {
        return '<button class="onb" data-k="' + V.esc(it.k) + '" aria-pressed="false">' + V.art(it.i, it.n, 'art') + '<span class="onb-t">' + V.esc(it.n) + '</span><span class="onb-ok">' + V.icon('check') + '</span></button>';
      }).join('') + '</div>',
      actions: [
        { label: V.t('Skip'), fn: function () { if (S.profile && S.profile.id === pid && S.data) V.setPref('onboarded', true); } },
        { label: V.t('Done'), primary: true, fn: function (d) {
          if (picked.length < 3) { V.toast(V.t('Pick at least 3')); return false; }
          return V.api('/api/onboard', { body: { keys: picked } }).then(function () { S.data.prefs.onboarded = true; picked.forEach(function (k) { S.data.ratings[k] = 1; }); V.toast(V.t('Thanks! Your picks are being worked out.')); setTimeout(function () { V.loadRecs(); }, 2500); });
        } },
      ],
      onOpen: function (d) {
        d.addEventListener('click', function (e) {
          var b = e.target.closest('.onb');
          if (!b) return;
          var k = b.dataset.k, i = picked.indexOf(k);
          if (i >= 0) picked.splice(i, 1); else picked.push(k);
          b.setAttribute('aria-pressed', i < 0);
          b.classList.toggle('on', i < 0);
          V.$('.dlg-f .primary', d).textContent = picked.length ? V.t('Done ({count})', { count: picked.length }) : V.t('Done');
        });
      },
    });
  }).catch(function () {});
};
