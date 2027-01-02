/* Home: hero, then rows — continue watching, recommendations, live now, new… in the order the profile chose. */
'use strict';

// (3.2.0: in this order unless someone moves them: what you're in the middle of, what's new in what you follow, something
// for tonight, then the rest. A row there's nothing much for isn't drawn, and nor is a second one of the same thing.)
V.HOME_ROWS = [
  { id: 'continue', name: V.t('Continue watching') },
  { id: 'neweps', name: V.t('New episodes') },
  { id: 'shared', name: V.t('Sent to you') },
  { id: 'events', name: V.t('Events: teams and competitions you follow') },
  { id: 'top', name: V.t('Top picks for you') },
  { id: 'list', name: V.t('My List') },
  { id: 'pinned', name: V.t('Pinned categories') },
  { id: 'sharedlists', name: V.t('Shared lists') },
  { id: 'because', name: V.t('Because you watched…') },
  { id: 'new', name: V.t('New additions') },
  { id: 'ontv', name: V.t('On TV now: sports, films, kids, news') },
  { id: 'live', name: V.t('On now') },
  { id: 'favs', name: V.t('Favourite channels') },
  { id: 'recentch', name: V.t('Recently watched channels') },
  { id: 'onlater', name: V.t('On later today: films and sport') },
  { id: 'household', name: V.t('Popular in your household') },
  { id: 'mix', name: V.t('Recommended by several things you watched') },
  { id: 'people', name: V.t('Actors and directors you like') },
  { id: 'genres', name: V.t('Your favourite genres') },
  { id: 'random', name: V.t('Something different') },
];
/** The order they were in before 3.2.0, which Customise saved when only a row was hidden: not an order anybody chose. */
V.HOME_WAS = ['continue', 'neweps', 'shared', 'list', 'trending', 'holiday', 'top', 'mix', 'because', 'people', 'live', 'ontv', 'events', 'onlater', 'favs', 'household', 'new', 'genres', 'pinned', 'sharedlists', 'recentch', 'random'];
// The first version's: Customise saved it whole when a row was only hidden, and rows added since were put at its end.
V.HOME_FIRST = ['continue', 'shared', 'list', 'top', 'because', 'live', 'favs', 'household', 'new', 'genres', 'pinned', 'sharedlists', 'recentch', 'random'];

// (g: what it takes, by its genres or its category's name; two: this many of them; no: not if it's one of these too.
// 3.2.0: a comedy that's also a horror film isn't "Something funny", and all of them came in no order at all, the ones
// nobody has heard of with the rest.)
V.MOODS = [
  { id: 'funny', label: V.t('Something funny'), g: ['comedy', 'sitcom', 'stand-up', 'comédie', 'comedia'], no: ['horror', 'thriller', 'crime', 'war', 'drama', 'mystery', 'documentary'] },
  { id: 'tense', label: V.t('Edge of my seat'), g: ['thriller', 'action', 'crime', 'mystery', 'suspense'], two: 2, no: ['comedy', 'family', 'kids', 'animation', 'documentary', 'romance', 'reality'] },
  { id: 'feelgood', label: V.t('Feel-good'), g: ['family', 'romance', 'music', 'musical', 'animation', 'comedy'], two: 2, no: ['horror', 'thriller', 'crime', 'war', 'mystery', 'documentary', 'drama'], r: 6.3 },
  { id: 'mind', label: V.t('Mind-bending'), g: ['science fiction', 'sci-fi', 'sci-fi & fantasy', 'fantasy', 'mystery'], and: ['mystery', 'thriller', 'drama'], no: ['comedy', 'family', 'kids', 'animation', 'documentary', 'romance', 'war', 'western'] },
  { id: 'scary', label: V.t('Something scary'), g: ['horror', 'terror'], no: ['comedy', 'family', 'kids', 'documentary', 'animation'] },
  { id: 'learn', label: V.t('Learn something'), g: ['documentary', 'docu'], no: ['music', 'horror', 'reality', 'comedy'] },
  { id: 'kids', label: V.t('For the kids'), g: ['kids', 'family', 'animation', 'children'], kids: true, no: ['horror', 'crime', 'thriller', 'war', 'documentary'] },
  { id: 'epic', label: V.t('Big & epic'), g: ['adventure', 'war', 'western', 'action & adventure', 'history'], long: 6900, no: ['comedy', 'family', 'kids', 'animation', 'documentary', 'horror'] },
];
/**
 * What fits a mood: what people know and like first, in another order every day (V.pickOrder). When a list says too
 * little of its titles for that — no genres but the category's name — everything that could be it.
 */
V.moodItems = function (id) {
  var m = V.MOODS.filter(function (x) { return x.id === id; })[0];
  if (!m) return [];
  // (Whether a genre or category name fits is worked out once per name, not once per title: there are a few hundred
  // names and a hundred thousand titles.)
  var fit = Object.create(null);
  var kind = function (name) { // 1: it takes this; 2: not with this; 4: with this as well
    var v = fit[name];
    if (v === undefined) {
      var g = String(name).toLowerCase(), has = function (l) { return !!l && l.some(function (w) { return g.indexOf(w) >= 0; }); };
      v = fit[name] = (has(m.g) ? 1 : 0) | (has(m.no) ? 2 : 0) | (has(m.and) ? 4 : 0);
    }
    return v;
  };
  // (Lists have "Kids" categories with every cartoon there is in them, Death Note too: by the age it's rated for, when that's known.)
  var forKids = function (it) { return (it.c ? /^(G|PG|U|TP|ALL|0|6|7|TV-(Y|Y7|G|PG).*)$/.test(it.c) : it.kd) && !(it.sc && it.sc.indexOf('g:anime') >= 0); };
  var any = [], best = [];
  [S.movies, S.shows].forEach(function (list) {
    for (var i = 0; i < list.length; i++) {
      var it = list[i], gn = it.gn, n = 0, not = false, and = !m.and, all = kind(it.g) & 1;
      if (gn) for (var j = 0; j < gn.length; j++) { var k = kind(gn[j]); if (k & 1) n++; if (k & 2) not = true; if (k & 4) and = true; }
      if (!all && !n) continue;
      any.push(it);
      if (n && n >= Math.min(m.two || 1, gn.length) && !not && and && !(m.r && it.r && it.r < m.r) && !(m.long && it.t === 'movie' && it.d && it.d < m.long) && !(m.kids && !forKids(it)) && !((m.id === 'feelgood' || m.id === 'funny') && it.sc && it.sc.indexOf('g:anime') >= 0)) best.push(it);
    }
  });
  var hid = new Set(S.data.hidden || []), shown = function (x) { return !hid.has(x.k); };
  return V.pickOrder((best.length >= 24 ? best : any).filter(shown), V.hash(id + new Date().toDateString()));
};
/** What people know and like first, and a throw of the dice (the same for the same seed) so that it isn't the same every day; what's been watched last. */
V.pickOrder = function (items, seed) {
  var s = parseInt(String(seed || Math.random()).replace(/\D/g, '').slice(0, 9) || '7', 10) || 7, n = items.length, P = 2097152;
  var prog = (S.data && S.data.progress) || {}, ks = new Float64Array(n), out = new Array(n);
  for (var i = 0; i < n; i++) {
    var it = items[i], fm = it.fm || 0, p = prog[it.k];
    s = (s * 9301 + 49297) % 233280;
    var v = Math.min(45, fm) / 45 + ((it.r || 5.5) - 5.5) / 6 * Math.min(1, fm / 30) + 0.7 * (s / 233280) - (it.i ? 0 : 0.5) - (it.cam ? 0.5 : 0) - (p && V.pctOf(it.k) >= 0.9 ? 3 : 0);
    ks[i] = Math.round((8 - v) * 1e6) * P + i; // (what it comes to and its place in one number: sorted as plain numbers, many times quicker on a TV)
  }
  if (ks.sort) ks.sort(); else ks = Array.prototype.slice.call(ks).sort(function (a, b) { return a - b; });
  for (var j = 0; j < n; j++) out[j] = items[ks[j] % P];
  return out;
};
/** Whether a title is one of those people know and like, for picking at random. (In a catalogue that says neither, every one is.) */
V.wellLiked = function () {
  var most = V.browseMemo('wellliked', function () {
    var n = 0;
    [S.movies, S.shows].forEach(function (l) { for (var i = 0; i < l.length && n < 400; i++) if ((l[i].fm || 0) >= 28 && (l[i].r || 0) >= 6.4) n++; });
    return n >= 400;
  });
  return function (it) { return !most || ((it.fm || 0) >= 28 && (it.r || 0) >= 6.4); };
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
/** The rows' ids in order: yours, if you've moved any in Customise; otherwise the standard one, with the rows made from
 *  lists ("xl:…", homelists.js) where they were put: after the one they followed, or on top. */
V.homeIds = function () {
  var saved = (S.data.home && S.data.home.order) || [], std = V.HOME_ROWS.map(function (r) { return r.id; });
  if (V.homeManual()) return saved.concat(std).filter(function (x, i, a) { return a.indexOf(x) === i; });
  var xl = function (id) { return id.indexOf('xl:') === 0; };
  var out = std.filter(function (id) { return !xl(id) || saved.indexOf(id) < 0; });
  saved.forEach(function (id, i) {
    if (!xl(id) || out.indexOf(id) >= 0) return;
    var at = i ? out.indexOf(saved[i - 1]) : -1;
    if (i && at < 0) at = out.indexOf('continue');
    out.splice(at + 1, 0, id);
  });
  return out;
};
/**
 * The rows that will be on the page, from all there could be (b: { id, o: what V.row takes } or { id, el }).
 * What the rows above it show at first isn't shown again in a row of suggestions; one left with a handful isn't worth its
 * place on a full page.
 */
var SUGGESTS = { foryou: 1, because: 1, because2: 1, 'new': 1, holiday: 1, holiday2: 1, household: 1, random: 1 };
var FIRST_SEEN = 8, THIN = 5;
var keyOf = function (x) { var it = x.it || x; return it.sk || it.k; };
V.homeFresh = function (b, seen) {
  var items = b.o.items;
  if (SUGGESTS[b.id]) {
    var left = items.filter(function (x) { return !seen[keyOf(x)]; });
    if (left.length >= Math.min(FIRST_SEEN, items.length)) items = left; // (a small library: the same ones again, rather than no row)
  }
  items.slice(0, FIRST_SEEN).forEach(function (x) { seen[keyOf(x)] = 1; });
  return items;
};

V.route('home', function (view) {
  var recs = S.recs || { top: [], rows: [], household: [] };
  var hid = new Set(S.data.home.hidden || []);
  var hiddenSet = new Set(S.data.hidden);
  var notHidden = function (it) { return it && !hiddenSet.has(it.k); };
  var keysToItems = function (keys) { return (keys || []).map(V.entry).filter(notHidden); };
  var hasVod = S.movies.length + S.shows.length > 0;
  var manual = V.homeManual();

  // Hero
  // What you're in the middle of leads (watched in the last two weeks): its picture, how much is left, one Resume
  // button. The film picked for you is for when there's nothing to resume.
  var cw = V.continueWatching(true), cw0 = cw[0];
  var resumeIt = cw0 && cw0.it && (cw0.it.t === 'movie' || cw0.it.t === 'episode' || cw0.wait) && Date.now() - (cw0.at || 0) < 14 * 86400e3 ? cw0.it : null;
  var resumeNext = !!(resumeIt && cw0.next);
  // (The pick for you is from recs fetched up to five minutes ago: not a title hidden since — "Not interested".)
  var heroRec = V.entry(recs.hero);
  if (!notHidden(heroRec)) heroRec = null;
  var heroIt = resumeIt || heroRec || (cw0 || {}).it;
  if (heroIt && heroIt.t === 'episode') heroIt = V.showOf(heroIt) || heroIt;
  if (resumeIt && !(heroIt.t === 'movie' || heroIt.t === 'show')) { resumeIt = null; heroIt = heroRec; }

  var resumePct = !resumeIt ? 0 : cw0.wait ? cw0.wait.p / (cw0.wait.d || 1) : V.pctOf(resumeIt.k);
  var resumeMeta = function () {
    if (cw0.wait) return [V.cwOpts(cw0).sub];
    var pr = V.progressOf(resumeIt.k), left = pr && pr.d && (!pr.w || V.midway(pr)) ? Math.max(1, Math.round((pr.d - pr.p) / 60)) : 0;
    return [resumeIt.t === 'episode' ? V.epLabel(resumeIt) + (resumeIt.et ? ' · ' + resumeIt.et : '') : heroIt.y, resumeNext ? V.t('Next episode') : left ? V.t('{left} min left', { left: left }) : ''].filter(Boolean);
  };
  // (What the banner shows isn't shown again in the Continue watching row right under it: inBanner. Everything else
  // you're in the middle of is in that one row — 2.9: no "Also in progress" in the banner.)
  var inBanner = {};
  // (Nothing to go by yet: one of the best known, the same one all day. 3.2.0: it was any title among the first 200 in the
  // lists, and another one each time the page was drawn, three or four times over as the app starts.)
  if (!heroIt && hasVod) {
    var pool = V.browseMemo('home.known', function () { return V.topN([S.movies, S.shows], 60, function (x) { return x.i ? 1 + (x.fm || x.pp || 0) : 0; }); }).filter(notHidden);
    heroIt = pool[parseInt(V.hash(new Date().toDateString() + S.profile.id).replace(/\D/g, '').slice(0, 9) || '7', 10) % (pool.length || 1)];
  }
  var html = '';
  if ((S.data.home.hidden || []).indexOf('hero') >= 0) { heroIt = null; resumeIt = null; } // (Customise → "The big banner at the top": off)
  if (heroIt && (heroIt.t === 'movie' || heroIt.t === 'show')) {
    if (resumeIt) inBanner[resumeIt.k] = 1;
    html += '<section class="hero' + (resumeIt ? ' hero-res' : '') + '" style="--tint:' + V.tint(heroIt.n) + '"><div class="hero-bg">' + (heroIt.bd || heroIt.i ? '<img src="' + V.esc(heroIt.bd || heroIt.i) + '" alt="" referrerpolicy="no-referrer"' + (heroIt.bd ? '' : ' class="blur"') + '>' : '') + '</div>' +
      '<div class="hero-body"><div class="hero-kicker">' + (resumeIt ? V.t('Continue watching') : V.esc(heroIt.t === 'show' ? V.t('Series') : V.t('Movie')) + (recs.hero === heroIt.k ? ' ' + V.t('· Picked for you') : '')) + '</div><h2 class="hero-t">' + V.esc(heroIt.n) + '</h2>' +
      '<div class="hero-meta">' + (resumeIt ? resumeMeta() : [heroIt.y, heroIt.c, heroIt.r ? '★ ' + heroIt.r : '', (heroIt.gn || []).slice(0, 3).map(function (g) { return V.t(g); }).join(' · ')].filter(Boolean)).map(function (x) { return '<span class="hm-i">' + V.esc(x) + '</span>'; }).join('') + '</div>' +
      (resumeIt && !resumeNext && resumePct > 0 ? '<div class="hero-prog" role="presentation"><i style="width:' + Math.round(resumePct * 100) + '%"></i></div>' : '') +
      '<p class="hero-plot" hidden></p>' +
      '<div class="hero-acts"><button class="btn primary lg" data-hero="play">' + V.icon('play') + (resumeIt ? (resumeNext ? ' ' + V.t('Play') + ' ' : ' ' + V.t('Resume') + ' ') + V.esc(cw0.wait ? (resumeNext ? '' : V.epFrom(cw0.wait.n)) : resumeIt.t === 'episode' ? V.epLabel(resumeIt) : '') : ' ' + V.t('Play')) + '</button><a class="btn lg hero-more" href="' + V.hrefOf(heroIt) + '" aria-label="' + V.t('More info') + '">' + V.icon('info') + '<span> ' + V.t('More info') + '</span></a>' +
      // (What you're in the middle of: its options, as on the cards under it — taking it out of here, My List and the rest.)
      (resumeIt ? '<button class="icon-btn lg" data-hero="more" aria-haspopup="menu" aria-label="' + V.t('Options for {name}', { name: V.esc(heroIt.n) }) + '">' + V.icon('dots') + '</button>' :
        '<button class="icon-btn lg" data-hero="list" aria-label="' + V.t('My List') + '">' + V.icon(V.inList('list', heroIt.k) ? 'check' : 'plus') + '</button>') + '</div></div>' +
      '</section>';
  }
  if (hasVod && !V.areaOff('moods') && !hid.has('moods')) html += '<section class="row moods-row" aria-label="' + V.t('Moods') + '"><div class="row-h"><h2>' + V.t('In the mood for…') + '</h2></div><div class="moods"><button class="chip accent" data-home="surprise">' + V.icon('sparkle') + ' ' + V.t('Surprise me') + '</button>' + (S.boot && S.boot.profiles && S.boot.profiles.length > 1 ? '<a class="chip" href="#/together">' + V.icon('party') + ' ' + V.t('Pick for several of us') + '</a>' : '') + V.MOODS.filter(function (m) { return !(S.profile && S.profile.kids && (m.id === 'scary' || m.id === 'kids')); }).map(function (m) { return '<a class="chip" href="#/mood/' + m.id + '">' + V.esc(m.label) + '</a>'; }).join('') /* (a kids' profile: no "Something scary", and everything is for kids already) */ + '</div></section>';
  html += '<div class="rows"></div><div class="home-foot"><button class="btn ghost" data-home="customize">' + V.icon('sliders') + ' ' + V.t('Customise this page') + '</button>' + (V.homeFootExtra ? V.homeFootExtra() : '') + '</div>';
  view.innerHTML = '<h1 class="sr-only">' + V.t('Home') + '</h1>' + html;
  if (heroIt) {
    // (3.0.0: its trailer plays behind the words a few seconds later — web/js/ambient.js.)
    if (V.heroTrailer) V.heroTrailer(view, heroIt);
    V.$('[data-hero=play]', view) && (V.$('[data-hero=play]', view).onclick = function () { V.play(resumeIt || heroIt); });
    var mb0 = V.$('[data-hero=more]', view);
    if (mb0) mb0.onclick = function () { V.itemMenu(mb0, resumeIt, { cw: true }); };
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
  // What could be on the page first, as what V.row takes; then in order; then cut to a page's worth; and only those are
  // drawn (3.2.0: every row was, the ones behind "more rows" too: a third of the work, on every draw).
  var built = [], curId = '';
  var add = function (o, id) { if (o && o.items && o.items.length) built.push({ id: id || curId, o: o }); };
  var push = function (el) { if (el) built.push({ id: curId, el: el }); };
  // (On a TV a row's name isn't one more stop between two rows: "See all" is the last thing in the row.)
  var tail = function (href, shape, label) { return V.tvMode && href ? V.rowTail(href, shape, label) : ''; };
  // (The two rows that fill in by themselves have a name that's a link: the same for them, when they have.)
  var tailLater = function (sec) {
    if (!sec || !V.tvMode || !window.MutationObserver) return sec;
    new MutationObserver(function () {
      var a = V.$('.row-h h2 a', sec), box = V.$('.row-scroll', sec);
      if (a) { sec._more = a.getAttribute('href'); a.parentNode.textContent = a.textContent.trim(); }
      if (box && sec._more && !V.$('.ol-all', box)) box.insertAdjacentHTML('beforeend', '<a class="ol-all" href="' + V.esc(sec._more) + '">' + V.icon('next') + '<b>' + V.t('See all') + '</b></a>');
    }).observe(sec, { childList: true, subtree: true });
    return sec;
  };
  var draw = function (b, seen) {
    if (b.el) return b.el;
    var o = Object.assign({}, b.o);
    o.items = V.homeFresh(b, seen);
    if (V.tvMode && o.more) { o.tail = tail(o.more, o.items[0] && /^(live|radio)$/.test((o.items[0].it || o.items[0]).t) ? 'channel' : 'poster'); if (o.tail) o.more = ''; }
    return V.row(o);
  };
  // The recommendation rows: the top picks and up to two "Because you watched…" (2.9); the rest are on their own page
  // (#/foryou), from "More for you". The two channel rows are one, "Your channels".
  var recSets = [], chanSets = {};
  var recTitle = V.recTitle;
  var rec = function (o) { if (o.items && o.items.length) { if (!recSets.length) built.push({ id: 'foryou', ph: 'foryou' }); recSets.push(o); } };
  var chan = function (which, items) { if (!chanSets.favs && !chanSets.recentch) built.push({ id: 'channels', ph: 'channels' }); chanSets[which] = items; };
  // (The channels "Right now" shows aren't shown again in a row under it.)
  var inStrip = {}, strip = V.rightNow && V.rightNow.stripChannels ? V.rightNow.stripChannels() : [];
  strip.forEach(function (c) { inStrip[c.k] = 1; });
  var going = {}; // (what you're in the middle of: it's in that row, not at the front of My List under it as well)
  cw.forEach(function (c) { going[c.it.sk || c.it.k] = 1; });
  // Series with new episodes that aren't in Continue watching (they've come since: V.cwFresh). One, two or three of them are
  // cards there too, not a row with a hole beside them; in an order of your own, the row is where you put it.
  var fresh = V.cwFresh(cw), ne = S.data.newEps || {}, has = {};
  fresh.forEach(function (c) { if (c.fresh) has[c.it.sk] = 1; });
  var newShows = Object.keys(ne).filter(function (k) { return !has[k]; }).sort(function (a, b) { return ne[b].at - ne[a].at; }).map(V.entry).filter(function (x) { return notHidden(x) && x.t === 'show'; });
  var newInCw = !manual && !hid.has('neweps') && !hid.has('continue') && newShows.length < 4 && fresh.length > (heroIt && resumeIt ? 1 : 0);
  // (One you're further back in keeps the card it has: the episode you're at.)
  if (newInCw) fresh = fresh.concat(newShows.filter(function (x) { return !going[x.k]; }).map(function (x) { return { it: x, news: true, at: ne[x.k].at }; })).sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
  var builders = {
    continue: function () {
      // (Light catalogue: these are the likeliest to be played next — their stream addresses fetched now, not after Play.)
      var need = cw.map(function (c) { return c.it; }).filter(function (x) { return x && x.lz && !x.u; }).slice(0, 40).map(function (x) { return x.k; });
      if (need.length && V.fetchAddresses) V.fetchAddresses(need).catch(function () {});
      // (A press on the card opens its page, with Resume: ui.js V.cardClick. Its round button starts it here and now.)
      add({ id: 'continue', cls: 'cw-row', title: V.t('Continue watching for {name}', { name: S.profile.name }), items: fresh.filter(function (c) { return !(c.it && inBanner[c.it.k]); }).map(function (c) { return { it: c.it, next: c.next, opts: V.cwOpts(c) }; }), cardOpts: { shape: 'wide', showName: true }, wrap: V.tvMode ? null : V.cwWrap, tail: V.tvMode ? V.cwTail() : '' });
    },
    list: function () {
      var mine = V.myListOrdered ? V.myListOrdered().filter(notHidden) : keysToItems(S.data.list), rest = mine.filter(function (x) { return !going[x.k]; });
      // (Films seen already last: it's what's still to watch that's looked for here. The page itself has them in its own order.)
      var seen = function (x) { var p = V.progressOf(x.k); return !!(p && p.w); };
      rest = rest.filter(function (x) { return !seen(x); }).concat(rest.filter(seen));
      add({ id: 'list', title: V.t('My List'), items: rest.length ? rest : mine, more: '#/mine' });
    },
    neweps: function () {
      if (!newInCw) add({ id: 'neweps', title: V.t('New episodes'), items: newShows });
    },
    ontv: function () {
      if (!S.live.length) return;
      V.ON_TV.forEach(function (kind) {
        if (hid.has('ontv:' + kind.id)) return;
        var items = V.onTvBest(kind.id, 30);
        // (Sports and films first; children's TV and the news further down, unless the rows are in your own order.)
        if (items.length >= 3) add({ id: 'ontv:' + kind.id, title: kind.label, items: items, play: true, more: '#/guide?kind=' + kind.id }, manual || kind.id === 'sports' || kind.id === 'movies' ? 'ontv' : 'ontv2'); // (only those channels: guide.js)
      });
    },
    onlater: function () { push(tailLater(V.onLaterRow && V.onLaterRow())); },
    events: function () { push(tailLater(V.eventsRow && !V.areaOff('follow') && V.eventsRow())); },
    shared: function () {
      // (3.2.0: kept — social.js. It was only what had come since the page was opened, so mostly there was no row.)
      if (V.areaOff('messages') || !V.sentToMe) return;
      add({ id: 'shared', title: V.t('Sent to you'), items: V.sentToMe().filter(function (x) { return notHidden(x.it) && !going[x.it.k]; }).slice(0, 20), more: '#/messages' });
    },
    top: function () {
      // (The picks are still on their way: their row's place is kept, and what's under it isn't pushed down when they come.)
      if (!S.recs && hasVod) { built.push({ id: 'foryou', el: V.rowWait(V.t('Top picks for {name}', { name: S.profile.name })) }); return; }
      rec({ id: 'top', title: V.t('Top picks for {name}', { name: S.profile.name }), items: keysToItems(recs.top).slice(0, 30) });
    },
    mix: function () { (recs.rows || []).filter(function (r) { return r.id.indexOf('mix:') === 0; }).forEach(function (r) { rec({ id: r.id, title: recTitle(r), items: keysToItems(r.keys) }); }); },
    people: function () { (recs.rows || []).filter(function (r) { return r.id.indexOf('cast:') === 0 || r.id.indexOf('dir:') === 0; }).forEach(function (r) { rec({ id: r.id, title: recTitle(r), items: keysToItems(r.keys) }); }); },
    because: function () { (recs.rows || []).filter(function (r) { return r.id.indexOf('because:') === 0; }).forEach(function (r) { rec({ id: r.id, title: recTitle(r), items: keysToItems(r.keys) }); }); },
    genres: function () { (recs.rows || []).filter(function (r) { return r.id.indexOf('genre:') === 0; }).forEach(function (r) { rec({ id: r.id, title: recTitle(r), items: keysToItems(r.keys) }); }); },
    live: function () {
      // (3.2.0: not under "Right now", which has your channels and what's on: this row was the rest of the same ones, and
      // "Your channels" those once more. It's here when Right now is switched off, and for whoever put it in its place.)
      if (strip.length && !manual && hasVod) return; // (channels are all there is here: the rest of them, then)
      var favs = keysToItems(S.data.favs).filter(function (x) { return x.t === 'live'; });
      var recent = V.recentChannels().filter(function (x) { return x.t === 'live'; });
      var seen = new Set(), items = [];
      favs.concat(recent).forEach(function (c) { if (!seen.has(c.k)) { seen.add(c.k); items.push(c); } });
      // (The first 40 with something on: not a look at every channel.)
      if (items.length < 12) for (var i = 0, got = 0; got < 40 && i < S.live.length; i++) { var c = S.live[i], np = V.epg.has(c) ? V.epg.nowNext(c).now : null; /* (a made-up block of a channel without a guide isn't something on) */ if (np && !np.ph) { got++; if (!seen.has(c.k)) { seen.add(c.k); items.push(c); } } }
      if (!items.length) items = S.live.slice(0, 30);
      items = items.filter(function (c) { return !inStrip[c.k]; }).slice(0, 40);
      items.forEach(function (c) { inStrip[c.k] = 1; });
      add({ id: 'live', title: V.t('On now'), items: items, more: '#/live', play: true });
    },
    favs: function () { chan('favs', keysToItems(S.data.favs).filter(function (x) { return x.t === 'live' || x.t === 'radio'; })); },
    recentch: function () { chan('recentch', V.recentChannels().slice(0, 30)); },
    household: function () {
      // (Films and series the others watch: not channels, whose logos stood among the posters, nor what you've had on yourself.)
      var had = {}, pr = S.data.progress || {};
      Object.keys(pr).forEach(function (k) { had[pr[k].sk || k] = 1; });
      add({ id: 'household', title: V.t('Popular in your household'), items: keysToItems(recs.household).filter(function (x) { return (x.t === 'movie' || x.t === 'show') && !had[x.k]; }), numbered: true });
    },
    new: function () { add({ id: 'new', title: V.t('New additions'), items: V.homeNew().filter(notHidden).slice(0, 40), more: '#/movies?sort=new' }); },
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
      // (3.2.0: not what the picks above show, and only what people know and like: of all 73,000 nearly every one was something nobody had heard of.)
      var liked = V.wellLiked(), picked = new Set(recs.top || []);
      var ok = function (x) { return x && x.i && liked(x) && !picked.has(x.k) && notHidden(x) && !V.progressOf(x.k); };
      add({ id: 'random', title: V.t('Something different'), items: V.sample([S.movies, S.shows], 24, V.hash(new Date().toDateString() + S.profile.id), ok), track: true });
    },
  };
  V.homeIds().forEach(function (id) { curId = id; if (!hid.has(id) && builders[id]) { try { builders[id](); } catch (e) { console.error(e); } } else if (!hid.has(id) && V.homeRowBuilder) { try { V.homeRowBuilder(id, add); } catch (e) { console.error(e); } } }); // (rows from lists: homelists.js)
  V.forYouSets = recSets;
  var fyRows = function () {
    if (!recSets.length) return [];
    var top = recSets.filter(function (r) { return r.id === 'top'; })[0] || recSets[0];
    // The top picks, and up to two "Because you watched…" rows — the most recent first, of those with a row's worth of their
    // own. No title twice. (3.2.0: the first dozen are the top picks', then the "Because…" rows have theirs, and what's left
    // goes on in Top picks. All thirty went first before, and as they're picked from the same films there was hardly ever
    // a "Because you watched…".)
    var seenK = {}, shown = [{ r: top }];
    var own = function (items) { return items.filter(function (it) { return !seenK[it.k]; }); };
    var take = function (items) { items.forEach(function (it) { seenK[it.k] = 1; }); return items; };
    var head = take(top.items.slice(0, 12));
    var more = function (max, ok) {
      recSets.forEach(function (r) {
        if (shown.length >= max || r === top || !ok(r.id)) return;
        var items = own(r.items);
        // (Those already in a row above come after its own.)
        if (items.length >= Math.min(7, r.items.length)) shown.push({ r: r, items: take(items).concat(r.items.filter(function (it) { return items.indexOf(it) < 0; })) });
      });
    };
    more(3, function (id) { return id.indexOf('because:') === 0; });
    // (None of those has enough of its own: an actor, a director or a genre they like, then.)
    if (shown.length < 2) more(2, function (id) { return /^(cast|dir|genre):/.test(id); });
    shown[0].items = head.concat(own(top.items));
    // (3.2.0: the "Because…" rows have a place of their own, with something else between them, not all in one block.)
    var others = recSets.length > shown.length;
    return shown.map(function (x, i) {
      return { id: manual || !i ? 'foryou' : i === 1 ? 'because' : 'because2', o: { id: 'foryou', title: x.r.title, items: x.items, track: true, extra: !i && others && !V.tvMode ? '<a class="row-more" href="#/foryou">' + V.t('More for you') + ' ' + V.icon('next') + '</a>' : '', tail: !i && others ? tail('#/foryou', 'poster', V.t('More for you')) : '' } };
    });
  };
  var expanded = [];
  built.forEach(function (b) {
    if (b.ph === 'foryou') { fyRows().forEach(function (x) { expanded.push(x); }); return; }
    if (b.ph === 'channels') {
      // (Not the channels "Right now" already shows above — the same favourites and recent ones, one row up.)
      var both = (chanSets.favs || []).concat(chanSets.recentch || []).filter(function (c) { if (inStrip[c.k]) return false; inStrip[c.k] = 1; return true; });
      if (both.length) expanded.push({ id: 'channels', o: { id: 'channels', title: V.t('Your channels'), items: both, play: true, more: chanSets.favs && chanSets.favs.length ? '#/live?g=__fav' : '#/live' } });
      return;
    }
    expanded.push(b);
  });
  built = expanded;
  // (A row of suggestions with three things in it, on a page that has plenty: "Hanukkah picks", three films.)
  if (built.length > 8) built = built.filter(function (b) { return !(b.o && SUGGESTS[b.id] && b.o.items.length < THIN); });
  // The order: yours, if you set one in Customise. Otherwise the page sorts itself (V.homeOrder): what you're in the
  // middle of and new episodes first, live TV up at the hours you watch it here, rows you use up, rows you never do down.
  if (!manual) {
    var ids = [], place = V.homeIds();
    built.forEach(function (b) { if (ids.indexOf(b.id) < 0) ids.push(b.id); });
    // (Those that aren't rows of Customise by themselves: where they go in the standard order.)
    var LIKE = { foryou: 'top', because2: 'mix', channels: 'favs', ontv2: 'genres', holiday2: 'random' };
    var std = function (id) { var i = place.indexOf(LIKE[id] || id); return i < 0 ? 999 : i; };
    ids = ids.map(function (id, i) { return { id: id, at: std(id), i: i }; }).sort(function (a, b) { return (a.at - b.at) || (a.i - b.i); }).map(function (x) { return x.id; });
    var sorted = V.homeOrder(ids);
    built = built.map(function (b, i) { return { b: b, i: i }; }).sort(function (x, y) { return (sorted.indexOf(x.b.id) - sorted.indexOf(y.b.id)) || (x.i - y.i); }).map(function (x) { return x.b; });
  }
  // A page's worth (8 rows); the rest behind "More" — open for the rest of this visit once asked for.
  // (Rows that are still hidden — events and "on later" fill in afterwards, or go away — don't use up a place.)
  var CAP = 8, shownN = 0, cut = built.length;
  built.forEach(function (b, i) { if (!(b.el && b.el.hidden)) shownN++; if (shownN === CAP && cut === built.length) cut = i + 1; });
  var open = !!V.ls.session('home.more') || built.length - cut <= 1;
  var seenAbove = {};
  if (heroIt) seenAbove[heroIt.k] = 1;
  var put = function (b) { var el = draw(b, seenAbove); if (!el) return null; el._hid = b.id; rows.appendChild(el); return el; };
  built.forEach(function (b, i) { if (open || i < cut) put(b); });
  if (!open) {
    var rest = built.slice(cut);
    var mb = document.createElement('div');
    mb.className = 'home-more';
    mb.innerHTML = '<button class="btn" data-home="more">' + V.icon('down') + ' ' + rest.length + ' ' + V.t('more rows') + '</button>';
    rows.appendChild(mb);
    V.$('button', mb).onclick = function () {
      V.ls.session('home.more', 1);
      mb.remove();
      var f = null;
      rest.forEach(function (b) { var el = put(b); if (el && !f && !el.hidden) f = V.$('.card, .ol-card', el) || V.$('a[href], button:not([disabled]), [tabindex="0"]', el); });
      V.homeRowMenus(rows);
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
    // (Who hardly ever has a channel on here, or has none of their own yet: under the films picked for them, not between
    // those and Continue watching. Who watches little else: at the top.)
    var share = V.homeLiveShare();
    if (!manual && share !== null && share >= 0.75) rows.insertBefore(rnEl, rows.firstChild);
    else after(rnEl, !manual && ((share !== null && share < 0.1) || !V.rightNow.mine()) ? ['list', 'foryou', 'neweps', 'continue'] : ['neweps', 'continue']);
    V.rightNow.mount(rnEl);
  }
  var moodEl = V.$('.moods-row', view);
  if (moodEl) { moodEl._hid = 'moods'; after(moodEl, manual ? ['list', 'rightnow', 'neweps', 'continue'] : ['list', 'foryou', 'rightnow', 'neweps', 'continue']); }
  var seenIds = [];
  built.slice(0, open ? built.length : cut).forEach(function (b) { if (!(b.el && b.el.hidden) && seenIds.indexOf(b.id) < 0) seenIds.push(b.id); });
  V.homeSeen(seenIds);
  rows.addEventListener('click', function (e) {
    var sec = e.target.closest('.card, .ol-card, .cw-play') && e.target.closest('section.row, section');
    if (sec && sec._hid) V.homeUsed(sec._hid);
  });
  V.cwMount(rows);
  V.homeRowMenus(rows);
  if (V.homeBare(rows)) {
    rows.innerHTML = S.items.length ? V.empty(V.t('Nothing here yet'), V.t('Start watching something and this page fills up with picks for you.')) : V.empty(V.t('No channels or videos yet'), S.profile.admin ? V.t('Add your playlists in Admin → Lists. Everyone sees them as soon as they’re loaded.') : V.t('The admin hasn’t added any playlists yet.'), S.profile.admin ? '<div class="btn-row empty-acts"><a class="btn primary" href="#/admin/lists?add=1">' + V.t('Add a list') + '</a>' + (S.admin && S.admin.settings && S.admin.settings.setupDone ? '' : ' <a class="btn" href="#/setup">' + V.t('The setup guide') + '</a>') + '</div>' : '');
    if (!S.items.length) firstCatalog(rows);
  }
  if (!S.recs || Date.now() - (S.recsAt || 0) > 5 * 60e3) V.loadRecs();
  if (V.loadHomeLists) V.loadHomeLists();
});

/** A row that's on its way, as empty cards (gone again after ten seconds: the server didn't answer). */
V.rowWait = function (title) {
  var sec = document.createElement('section'), h = '';
  sec.className = 'row row-wait';
  sec.setAttribute('aria-hidden', 'true');
  for (var i = 0; i < 9; i++) h += '<span class="card poster"><span class="card-art"></span><span class="card-meta"><span class="card-t">\u00a0</span><span class="card-s">\u00a0</span></span></span>';
  sec.innerHTML = '<div class="row-h"><h2>' + V.esc(title) + '</h2></div><div class="row-wrap"><div class="row-scroll">' + h + '</div></div>';
  setTimeout(function () { if (!S.recs && sec.parentNode) sec.parentNode.removeChild(sec); }, 10000);
  return sec;
};

/**
 * New additions: of what has come in the three weeks up to the newest, the best known first, so that the top of the row isn't
 * whatever a provider put in last night; and what's new in the cinema or on television before an old film put in again.
 * (Kept until the catalogue changes: a look at all 73,000 titles, on every draw of Home. "See all" is by date.)
 */
V.homeNew = function () {
  return V.browseMemo('home.new', function () {
    var lists = [S.movies, S.shows], newest = 0, y = new Date().getFullYear(), langs = (S.settings || {}).defaultLangs || [];
    lists.forEach(function (l) { for (var i = 0; i < l.length; i++) if (l[i].ad > newest) newest = l[i].ad; });
    if (!newest) return [];
    var from = newest - 21 * 86400;
    var out = V.topN(lists, 60, function (x) {
      if (!(x.ad >= from)) return 0;
      var known = x.fm || 0, late = !x.y || x.y < y - 2 ? 0 : x.y >= y ? 22 : x.y === y - 1 ? 16 : 8;
      var ours = !langs.length || !x.lg || !x.lg.length || x.lg.some(function (l) { return langs.indexOf(l) >= 0; });
      // (This year's, but hardly anybody has heard of it: not before last year's hit.)
      return 100 + known + late * Math.min(1, known / 25) - (ours ? 0 : 15) - (x.i ? 0 : 60) - (x.cam || /\b(HD)?CAM\b/.test(x.n) ? 40 : 0);
    });
    return out.length < 12 ? V.topN(lists, 40, function (x) { return x.ad || 0; }) : out;
  });
};

// ---------------------------------------------------------------- Continue watching: its cards
/** A series you'd seen all of, with a new episode in: as recent as that episode, not as the last evening you watched it —
 *  when it was the thirtieth card along, and in a row of its own besides. */
V.cwFresh = function (cw) {
  var ne = (S.data || {}).newEps || {};
  cw.forEach(function (c) { var n = c.next && c.it.sk && ne[c.it.sk]; if (n && (n.eps || []).indexOf(c.it.k) >= 0) { // (the next one to see is the new one, not one long there)
      c.fresh = true; c.at = Math.max(c.at || 0, n.at || 0); } });
  return cw.map(function (c, i) { return { c: c, i: i }; }).sort(function (a, b) { return ((b.c.at || 0) - (a.c.at || 0)) || (a.i - b.i); }).map(function (x) { return x.c; });
};
/** "S2:E3" from an episode's saved name ("… S02E03 …"), before its series has been read. */
V.epFrom = function (n) { var m = /\bS(\d{1,3})\s?E(\d{1,4})\b/i.exec(n || ''); return m ? 'S' + +m[1] + ':E' + +m[2] : ''; };
/** What a card there says and shows: how much is left, on a wide picture of the film or series (its poster only when there's none). */
V.cwOpts = function (c) {
  var it = c.it, p = c.wait || V.progressOf(it.k), ep = it.t === 'episode', show = ep ? V.showOf(it) || {} : it, o = {};
  if (c.fresh) o.fresh = true; // (that next episode has only just come: said on the card instead of "Next")
  if (c.wait && !c.next) o.progress = p.d ? V.clamp(p.p / p.d, 0, 1) : 0;
  var left = !c.next && p && p.d && (!p.w || V.midway(p)) ? V.fmtLeft(p.d - p.p) : '';
  o.sub = c.news ? V.newEpsLabel(it.k) : c.wait && c.next ? V.t('Next episode') : [ep ? V.epLabel(it) : c.wait ? V.epFrom(p.n) : '', left || (ep ? it.et || '' : it.y)].filter(Boolean).join(' · ');
  var pic = (ep && it.i) || show.bd || '';
  if (pic) o.img = pic.replace('/t/p/w1280/', '/t/p/w780/');
  return o;
};
/** A card with its two buttons: play (from where it was, without its page first) and what else can be done with it.
 *  (Not on a TV, where each would be one more stop for the remote: the card's page has Resume picked already.) */
V.cwWrap = function (html, it) {
  var ep = it.t === 'episode', n = V.esc(ep ? (V.showOf(it) || {}).n || it.n : it.n), p = V.progressOf(it.k);
  return '<div class="cw">' + html + '<button class="cw-play" type="button" data-cw-play="' + V.esc(it.k) + '" aria-label="' + (p && (!p.w || V.midway(p)) ? V.t('Resume') : V.t('Play')) + ' ' + n + (ep ? ' ' + V.esc(V.epLabel(it)) : '') + '">' + V.icon('play') + '</button>' +
    '<button class="cw-more" type="button" data-cw-more="' + V.esc(it.k) + '" aria-haspopup="menu" aria-label="' + V.t('Options for {name}', { name: n }) + '">' + V.icon('dots') + '</button></div>';
};
/** On a TV, last in the row: taking things out of it. (Few remotes have a menu key.) */
V.cwTail = function () { return '<button class="card wide tail" type="button" data-cw-edit><div class="card-art"><span class="tail-in">' + V.icon('edit') + '<b>' + V.t('Remove some…') + '</b></span></div></button>'; };
V.cwMount = function (rows) {
  rows.addEventListener('click', function (e) {
    var b, it;
    if ((b = e.target.closest('[data-cw-play]'))) { it = V.entry(b.getAttribute('data-cw-play')); if (it) V.play(it); } else if ((b = e.target.closest('[data-cw-more]'))) { it = V.entry(b.getAttribute('data-cw-more')); if (it) V.itemMenu(b, it); } else if (e.target.closest('[data-cw-edit]')) V.cwEdit();
  });
  V.cwPics(rows);
};
/** The wide pictures the light catalogue (a TV, a console) comes without: asked for by name, a few, and put on the cards there. */
V.cwPics = function (rows) {
  var sc = V.$('.cw-row .row-scroll', rows), items = (sc && sc._items) || [], want = [];
  if (!S.catLite) return;
  var whose = function (x) { return x.it.t === 'episode' ? (x.it.i ? null : V.showOf(x.it)) : x.it; }; // (an episode with a picture of its own keeps it)
  items.forEach(function (x) { var t = whose(x); if (t && !t.bd && !t._nobd && want.indexOf(t) < 0) want.push(t); });
  if (!want.length) return;
  V.api('/api/home/pics?k=' + want.slice(0, 40).map(function (t) { return encodeURIComponent(t.k); }).join(',')).then(function (r) {
    want.forEach(function (t) { if (r && r[t.k]) t.bd = r[t.k]; else t._nobd = 1; });
    // (On the cards that are there, and on those still to be drawn as the row is moved along.)
    items.forEach(function (x) {
      var t = whose(x);
      if (!t || !t.bd) return;
      x.opts.img = t.bd.replace('/t/p/w1280/', '/t/p/w780/');
      V.$$('a.card', sc).forEach(function (a) {
        var img = a.getAttribute('data-k') === x.it.k && V.$('.card-art img', a);
        if (img && img.getAttribute('src') !== x.opts.img) { img.setAttribute('data-alt', img.getAttribute('src')); img.src = x.opts.img; }
      });
    });
  }).catch(function () {});
};
/** A row's own menu — the dots by its name for a mouse, a right click or a long press on the name: away with it, without
 *  looking for it in Customise. */
V.homeRowMenus = function (rows) {
  var HIDES = { foryou: ['top'], because2: ['because'], holiday2: ['holiday'], channels: ['favs', 'recentch'], rightnow: ['rightnow'] };
  var idsOf = function (sec) {
    var id = sec._hid, row = sec.dataset.row || '';
    if (!id || id === 'continue' || id.indexOf('xl:') === 0) return null; // (a list's row has a menu of its own)
    if (/^ontv/.test(id)) return [row];
    return HIDES[id] || [id];
  };
  var open = function (anchor, sec) {
    var ids = idsOf(sec), h = S.data.home, name = (V.$('.row-h h2', sec) || {}).textContent || '';
    if (!ids) return false;
    var pin = sec._hid === 'pinned' ? (sec.dataset.row || '').slice(7) : '';
    var save = function () { V.saveHome(); V.router.refresh(); };
    V.menu(anchor, [
      { header: name.trim() },
      { label: V.t('Hide this row'), icon: 'eyeoff', fn: function () {
        var was = { hidden: (h.hidden || []).slice(), pinned: (h.pinned || []).slice() };
        if (pin) h.pinned = was.pinned.filter(function (p) { return p !== pin; }); else h.hidden = was.hidden.concat(ids.filter(function (x) { return was.hidden.indexOf(x) < 0; }));
        save();
        V.toast(V.t('Hidden. It’s in Customise this page if you want it back.'), { action: { label: V.t('Undo'), fn: function () { h.hidden = was.hidden; h.pinned = was.pinned; save(); } } });
      } },
      { label: V.t('Customise this page'), icon: 'sliders', fn: V.customizeHome },
    ], { align: 'left' });
    return true;
  };
  V.$$('.row', rows).forEach(function (sec) {
    var h = V.$('.row-h', sec), t = h && V.$('h2', h);
    if (!t || V.tvMode || !idsOf(sec) || V.$('.row-dots', h)) return;
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'icon-btn sm row-dots';
    b.setAttribute('aria-label', V.t('Options for {name}', { name: t.textContent.trim() }));
    b.innerHTML = V.icon('dots');
    b.onclick = function () { open(b, sec); };
    h.insertBefore(b, t.nextSibling);
  });
  if (rows._menus) return;
  rows._menus = true;
  var nameOf = function (e) { return e.target.closest('.row-h h2'); };
  rows.addEventListener('contextmenu', function (e) { var t = nameOf(e); if (t && open(t, t.closest('.row'))) e.preventDefault(); });
  var timer = null, held = null;
  var stop = function () { clearTimeout(timer); timer = null; };
  rows.addEventListener('touchstart', function (e) { var t = nameOf(e); held = null; if (t) timer = setTimeout(function () { if (open(t, t.closest('.row'))) held = t; }, 550); }, { passive: true });
  rows.addEventListener('touchmove', stop, { passive: true });
  rows.addEventListener('touchend', stop, { passive: true });
  rows.addEventListener('click', function (e) { if (held && held.contains(e.target)) { held = null; e.preventDefault(); e.stopPropagation(); } }, true);
};
/** What you're in the middle of, as a list to take things out of (and put them back). */
V.cwEdit = function () {
  var cw = V.continueWatching(), out = {};
  if (!cw.length) return;
  V.dialog({
    title: V.t('Remove from Continue Watching'), cls: 'cw-dlg',
    body: '<p class="dim">' + V.t('What you’ve watched stays marked, and it comes back when you watch it again.') + '</p><ul class="cw-edit">' + cw.map(function (c, i) {
      var it = c.it, n = it.t === 'episode' ? (V.showOf(it) || {}).n || it.n : it.n;
      return '<li><span class="cw-e-t"><b>' + V.esc(n) + '</b><small class="dim">' + V.esc(V.cwOpts(c).sub) + '</small></span><button class="btn" type="button" data-i="' + i + '" aria-label="' + V.t('Remove') + ' ' + V.esc(n) + '">' + V.t('Remove') + '</button></li>';
    }).join('') + '</ul>',
    actions: [{ label: V.t('Done'), primary: true }],
    onClose: function () { if (Object.keys(out).length && document.body.dataset.page === 'home') V.router.refresh(); },
    onOpen: function (d) {
      d.addEventListener('click', function (e) {
        var b = e.target.closest('[data-i]');
        if (!b) return;
        var i = b.getAttribute('data-i'), it = cw[+i].it;
        if (out[i]) { delete out[i]; V.leaveContinue(it, true); } else { out[i] = 1; V.leaveContinue(it); }
        b.textContent = out[i] ? V.t('Put back') : V.t('Remove');
        b.closest('li').classList.toggle('gone', !!out[i]);
      });
    },
  });
};

/**
 * Home has nothing to show, and says so. (3.0.10: "Right now" waits on the page, hidden, until there's something for it, and
 * counted as a row: a new server's first page, before any list is added, was blank — no word of what to do, and no "Add a list".)
 */
V.homeBare = function (rows) { return !S.items.length || !rows.children.length; };

/* How this profile uses Home on this device: which rows it picks from, and whether it watches live TV or films and
   series at each time of day. Kept on the device (so a TV and a phone each get their own order); halved every two
   weeks so old habits fade. */
var LIVE_ROWS = { live: 1, ontv: 1, ontv2: 1, events: 1, onlater: 1, channels: 1 };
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
  if (o.filter(function (id) { return id.indexOf('xl:') !== 0; }).slice(0, V.HOME_FIRST.length).join('|') === V.HOME_FIRST.join('|')) return false;
  var mine = o.filter(function (id) { return std.indexOf(id) >= 0; }).join('|');
  return mine !== std.join('|') && mine !== V.HOME_WAS.filter(function (id) { return std.indexOf(id) >= 0; }).join('|');
};
/** How much of what's played on this device is channels, 0 to 1 (null: fewer than ten things so far). */
V.homeLiveShare = function (use) {
  var h = (use || useGet()).h, live = 0, vod = 0;
  Object.keys(h).forEach(function (b) { live += h[b][0]; vod += h[b][1]; });
  return live + vod >= 10 ? live / (live + vod) : null;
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
  // (The TV's idle screen asks for one every few seconds, for days: the old ones go. 3.4.0)
  var ks = Object.keys(c);
  if (ks.length > 30) ks.sort(function (a, b) { return c[a].at - c[b].at; }).slice(0, 10).forEach(function (x) { delete c[x]; });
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
  // (What a row above shows at first isn't at the front of the next: it comes further on.)
  var seen = {};
  sets.forEach(function (r) {
    var fresh = r.items.filter(function (x) { return !seen[x.k]; }), items = fresh.concat(r.items.filter(function (x) { return seen[x.k]; }));
    items.slice(0, FIRST_SEEN).forEach(function (x) { seen[x.k] = 1; });
    var el = V.row({ id: r.id, title: r.title, items: items, track: true });
    if (el) rows.appendChild(el);
  });
});

V.route('mood', function (view, r) {
  var m = V.MOODS.filter(function (x) { return x.id === r.args[0]; })[0];
  if (!m) return V.router.go('#/home', true);
  var type = r.q.get('t') || '', kids = S.profile && S.profile.kids;
  var to = function (id, t) { return '#/mood/' + id + (t ? '?t=' + t : ''); };
  var chip = function (on, href, label) { return '<a class="chip' + (on ? ' on' : '') + '" href="' + href + '"' + (on ? ' aria-current="true"' : '') + '>' + V.esc(label) + '</a>'; };
  // (The other moods, and films or series: one press, not back to Home and in again.)
  view.innerHTML = V.pageHead(m.label) +
    '<nav class="moods mood-tabs" aria-label="' + V.t('Moods') + '">' + V.MOODS.filter(function (x) { return !(kids && (x.id === 'scary' || x.id === 'kids')); }).map(function (x) { return chip(x === m, to(x.id, type), x.label); }).join('') + '</nav>' +
    (S.movies.length && S.shows.length ? '<div class="chips mood-types">' + [['', V.t('All')], ['movie', V.t('Movies')], ['show', V.t('Series')]].map(function (x) { return chip(type === x[0], to(m.id, x[0]), x[1]); }).join('') + '</div>' : '') +
    '<div class="grid-host"></div>';
  // (From one to the next: over this one, so that Back leaves the page rather than going through them all.)
  view.onclick = function (e) { var a = e.target.closest('.mood-tabs a, .mood-types a'); if (a && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); V.router.go(a.getAttribute('href'), true); } };
  var on = V.$('.mood-tabs .on', view), box = on && on.parentNode;
  if (on) box.scrollLeft = Math.max(0, on.offsetLeft - box.offsetLeft - 60);
  V.grid(V.$('.grid-host', view), V.moodItems(m.id).filter(function (x) { return !type || x.t === type; }), { empty: V.t('Nothing matched this mood yet. Titles need genre information — the admin can turn on TMDB in Admin → Recommendations.') });
});

V.customizeHome = function () {
  var home = S.data.home;
  var order = V.homeIds().filter(function (x) { return V.HOME_ROWS.some(function (r) { return r.id === x; }); });
  var hidden = new Set(home.hidden || []);
  var pinned = (home.pinned || []).slice();
  var moved = false;
  var render = function (d) {
    V.$('.rows-edit', d).innerHTML = order.map(function (id, i) {
      var r = V.HOME_ROWS.filter(function (x) { return x.id === id; })[0];
      // (The four on TV now can go one by one.)
      var parts = id === 'ontv' && !hidden.has(id) ? '<div class="rows-sub">' + V.ON_TV.map(function (k) { return '<label class="check"><input type="checkbox" data-show="ontv:' + k.id + '"' + (hidden.has('ontv:' + k.id) ? '' : ' checked') + '><span>' + V.esc(k.label) + '</span></label>'; }).join('') + '</div>' : '';
      return '<li' + (parts ? ' class="has-sub"' : '') + '><label class="check"><input type="checkbox" data-show="' + id + '"' + (hidden.has(id) ? '' : ' checked') + '><span>' + V.esc(r.name) + '</span></label><span class="sp"></span>' +
        '<button class="icon-btn sm" data-up="' + i + '" aria-label="' + V.t('Move up') + '"' + (i ? '' : ' disabled') + '>' + V.icon('up') + '</button><button class="icon-btn sm" data-down="' + i + '" aria-label="' + V.t('Move down') + '"' + (i < order.length - 1 ? '' : ' disabled') + '>' + V.icon('down') + '</button>' + parts + '</li>';
    }).join('');
    V.$('.pins', d).innerHTML = pinned.length ? pinned.map(function (p, i) { return '<span class="chip on">' + V.esc(V.smart ? V.smart.label(p.split('|').slice(1).join('|'), p.split('|')[0]) : p.split('|').slice(1).join('|')) + ' <button class="x" data-unpin="' + i + '" aria-label="' + V.t('Unpin') + '">' + V.icon('x') + '</button></span>'; }).join('') : '<span class="dim">' + V.t('No pinned categories yet.') + '</span>';
  };
  // (Drawn again after each step: the arrow just pressed keeps the focus, on the row that has moved, so it can be pressed on —
  // or the other one when the row is at the end.)
  var follow = function (d, i, way) { var b = V.$('[data-' + way + '="' + i + '"]', d); if (b && b.disabled) b = V.$('[data-' + (way === 'up' ? 'down' : 'up') + '="' + i + '"]', d); if (b) { b.focus({ preventScroll: true }); b.closest('li').scrollIntoView({ block: 'nearest' }); } };
  var groupOpts = [];
  ['movie', 'show', 'live', 'radio'].forEach(function (t) { V.groupList(t).forEach(function (g) { groupOpts.push('<option value="' + V.esc(t + '|' + g.name) + '">' + V.esc(V.TYPE_NAMES[t] + ' · ' + g.label) + ' (' + g.items.length + ')</option>'); }); });
  V.dialog({
    title: V.t('Customise your home page'), wide: true,
    body: '<p class="dim">' + V.t('Untick what you don’t want to see. The page puts the rows in order by itself, by what you use and when, until you move one.') + '</p><label class="check"><input type="checkbox" data-show="hero"' + (hidden.has('hero') ? '' : ' checked') + '><span>' + V.t('The big banner at the top') + '</span></label>' + (V.areaOff('rightnow') ? '' : '<label class="check"><input type="checkbox" data-show="rightnow"' + (hidden.has('rightnow') ? '' : ' checked') + '><span>' + V.t('Right now: who’s watching, messages, reminders and what’s on') + '</span></label>') + (V.areaOff('moods') ? '' : '<label class="check"><input type="checkbox" data-show="moods"' + (hidden.has('moods') ? '' : ' checked') + '><span>' + V.t('In the mood for…') + '</span></label>') + '<ul class="rows-edit"></ul>' + (V.homeFootExtra ? '<p>' + V.homeFootExtra() + '</p>' : '') + '<h3>' + V.t('Pinned categories') + '</h3><p class="dim">' + V.t('Pinned categories get their own row.') + '</p><div class="pins chips"></div>' +
      '<div class="inline"><select class="input" data-pick><option value="">' + V.t('Choose a category…') + '</option>' + groupOpts.join('') + '</select><button class="btn" data-pin>' + V.t('Pin') + '</button></div>',
    actions: [{ label: V.t('Reset'), fn: function () { S.data.home = { order: [], hidden: [], pinned: [] }; V.saveHome(); V.router.refresh(); } }, { label: V.t('Save'), primary: true, fn: function () { // (Not moved: the order stays as it was, not emptied — a list row's place after Continue went with it, to the bottom.)
 S.data.home = { order: moved || V.homeManual() ? order : (home.order || []), hidden: Array.from(hidden), pinned: pinned }; V.saveHome(); V.router.refresh(); } }],
    onOpen: function (d) {
      render(d);
      d.addEventListener('click', function (e) {
        var b;
        if ((b = e.target.closest('[data-up]'))) { moved = true; var i = +b.dataset.up; order.splice(i - 1, 0, order.splice(i, 1)[0]); render(d); follow(d, i - 1, 'up'); }
        else if ((b = e.target.closest('[data-down]'))) { moved = true; var j = +b.dataset.down; order.splice(j + 1, 0, order.splice(j, 1)[0]); render(d); follow(d, j + 1, 'down'); }
        else if ((b = e.target.closest('[data-unpin]'))) { pinned.splice(+b.dataset.unpin, 1); render(d); }
        else if (e.target.closest('[data-pin]')) { var v = V.$('[data-pick]', d).value; if (v && pinned.indexOf(v) < 0) { pinned.push(v); hidden.delete('pinned'); } render(d); }
      });
      d.addEventListener('change', function (e) { var id = e.target.dataset.show; if (!id) return; if (e.target.checked) hidden.delete(id); else hidden.add(id); if (id === 'ontv') { V.ON_TV.forEach(function (k) { hidden.delete('ontv:' + k.id); }); render(d); var again = V.$('[data-show=ontv]', d); if (again) again.focus(); } });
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
var OFF_AIR = /^\s*(sign[\s-]*off|off[\s-]*air|close[\s-]*down|station (is )?closed|end of (transmission|broadcast)|(paid|sponsored) programming|infomercial|teleshopping|programming (will )?resumes?\b|no (programme|program|broadcast|signal)|sendepause|sendeschluss|programmende|uitzendpauze|fin des (programmes|émissions)|fin de (la )?(emisi[oó]n|transmisi[oó]n)|cierre de emisi[oó]n)/i;
V.on('epg', function () { onTvMemo = null; });
V.onTvNow = function (kind) {
  if (!V.ON_TV.some(function (x) { return x.id === kind; })) return [];
  var stamp = [Math.floor(Date.now() / 60000), S.catalogStamp, S.live.length, S.data.favs.length, S.data.favs[0], S.data.hidden.length, S.data.hidden[0]].join('|');
  if (!onTvMemo || onTvMemo.stamp !== stamp) onTvMemo = { stamp: stamp, by: onTvAll() };
  return onTvMemo.by[kind].slice();
};
/** A row of them for Home: the games and films people would want to know about first, where the app knows which those are
 *  (V.liveNow, livehome.js), then the rest. */
V.onTvBest = function (kind, max) {
  var all = V.onTvOnce(kind, max), best = [], was = {};
  try { if (V.liveNow) best = ((V.liveNow() || {})[{ sports: 'games', movies: 'films' }[kind]] || []).slice(0, 12).map(function (x) { return x.c; }); } catch (e) { console.error(e); }
  if (!best.length) return all;
  var out = best.concat(all).filter(function (c) { if (!c || was[c.k] || V.inList('hidden', c.k)) return false; was[c.k] = 1; return true; });
  return out.slice(0, max);
};
/** Nothing but a sign-off, a test card or adverts on (a programme's name). */
V.offAir = function (t) { return OFF_AIR.test(t || ''); };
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
  // (3.2.0: from all the rows of picks, not only the thirty at the top, which Home shows already.)
  var had = {}, keys = (recs.top || []).slice();
  (recs.rows || []).forEach(function (r) { keys = keys.concat((r.keys || []).slice(0, 10)); });
  var pool = keys.filter(function (k) { return !had[k] && (had[k] = 1); }).map(V.entry).filter(function (x) { return x && !V.progressOf(x.k) && S.data.hidden.indexOf(x.k) < 0; });
  if (pool.length < 5) {
    // Up to 300 well-rated titles not started, picked at random from all over the catalogue — not the first 300 in
    // catalogue order, and without copying the (often 100k-entry) lists on each click.
    var mv = S.movies || [], sh = S.shows || [], total = mv.length + sh.length, seen = new Set(), extra = [];
    var at = function (n) { return n < mv.length ? mv[n] : sh[n - mv.length]; };
    var liked = V.wellLiked();
    var ok = function (x) { return x && x.i && (x.r || 0) >= 6.5 && liked(x) && !V.progressOf(x.k) && !seen.has(x) && !V.inList('hidden', x.k); };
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
    V.$('.surprise', d).innerHTML = '<div class="sp-art">' + V.art(it.i, it.n, 'art') + '</div><div class="sp-b"><div class="dim">' + V.esc(it.t === 'show' ? V.t('Series') : V.t('Movie')) + '</div><h3>' + V.esc(it.n) + '</h3><div class="dim">' + [it.y, it.r ? '★ ' + it.r : '', it.d ? V.fmtLen(it.d) : '', (it.gn || []).slice(0, 3).map(function (g) { return V.t(g); }).join(' · ')].filter(Boolean).map(V.esc).join(' · ') + '</div><p class="sp-plot dim clamp3"></p></div>';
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
