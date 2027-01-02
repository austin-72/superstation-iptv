/* Browsing: Movies, Series, Live TV, Radio and a channel's own page. */
'use strict';

// (One collator for every comparison: localeCompare makes one each time, which takes seconds over 100,000 titles on a TV.)
var nameCmp = (function () { try { var c = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true }); return function (x, y) { return c.compare(x, y); }; } catch (e) { return function (x, y) { return String(x).localeCompare(y); }; } })();
V.nameCmp = nameCmp;
// A–Z by a key worked out once per title (plain letters, numbers padded so "2" comes before "10"), the collator only
// for ties: comparing keys is many times quicker than the collator over 50,000 titles.
var NONASCII = /[^\x00-\x7f]/, DIGIT = /\d/;
var azKey = function (n) {
  n = String(n || '');
  var k = NONASCII.test(n) ? V.norm(n) : n.toLowerCase();
  return DIGIT.test(k) ? k.replace(/\d+/g, function (d) { return d.length >= 10 ? d : ('0000000000' + d).slice(-10); }) : k;
};
var azSort = function (items, desc) {
  var keys = new Array(items.length), ix = new Array(items.length);
  for (var i = 0; i < items.length; i++) { keys[i] = azKey(items[i].n); ix[i] = i; }
  ix.sort(function (p, q) { var a = keys[p], b = keys[q], c = a < b ? -1 : a > b ? 1 : nameCmp(items[p].n, items[q].n); return (desc ? -c : c) || p - q; });
  var out = new Array(items.length);
  for (var j = 0; j < ix.length; j++) out[j] = items[ix[j]];
  return out;
};
/**
 * Highest first by a whole number each title carries (when it was added, its year), ties as they were: the number and
 * the title's place packed into one, sorted as plain numbers. Comparing the titles themselves reads that number from
 * them a million and more times, and no two titles are made alike (some have a year, a rating, a picture…), which is
 * slow to read: opening All movies held a TV up for half a second. Null when a value doesn't fit: the usual way.
 */
var numSort = function (items, field) {
  var n = items.length, P = 2097152; // (2^21 places and 2^32 values: 53 bits, what a number holds exactly)
  if (n < 500 || n > P || typeof Float64Array === 'undefined' || !Float64Array.prototype.sort) return null;
  var ks = new Float64Array(n), out = new Array(n);
  for (var i = 0; i < n; i++) {
    var v = field(items[i]);
    if (typeof v !== 'number' || !(v >= 0) || v >= 4294967296) return null;
    ks[i] = (4294967295 - Math.floor(v)) * P + i;
  }
  ks.sort();
  for (var j = 0; j < n; j++) out[j] = items[ks[j] % P];
  return out;
};
/** Highest first by what val gives for each title, asked once; ties as they were. */
var valSort = function (items, val) {
  return numSort(items, val) || items.map(function (x, i) { return { x: x, v: Math.floor(val(x)) || 0, i: i }; }).sort(function (a, b) { return b.v - a.v || a.i - b.i; }).map(function (o) { return o.x; });
};
/**
 * "Suggested": what somebody looking for something to watch would want to see first, 0 to 100. How many people know it
 * (fm, the server's: lib/catalog.js fameOf), how popular it is now, a little for a good rating and for being new; in a
 * genre, titles that are mainly that first (TMDB calls Hacksaw Ridge horror too, in the third place). Last: without a
 * picture, or filmed in a cinema. (Until 3.1.3 it went by TMDB's popularity alone: this week's cinema films, before
 * everything anybody has heard of; and All movies by what the lists had added last.)
 */
V.suggestScore = function (it, of) {
  var s = 25 + (it.fm || 0) + Math.min(18, 3 * Math.log(1 + (it.pp || 0))) + Math.max(-5, Math.min(4, ((it.r || 5.5) - 6.5) * 2));
  var old = it.y ? THIS_YEAR - it.y : 99;
  s += old <= 1 ? 6 : old <= 4 ? 4 : old <= 10 ? 2 : 0;
  if (!it.i) s -= 15;
  if (it.cam || CAM.test(it.n)) s -= 20;
  if (of && it.gn && of.indexOf('g:') === 0) {
    var at = -1, is = genreNames(of);
    for (var i = 0; i < it.gn.length && at < 0; i++) { var g = it.gn[i]; if (is[g] === undefined) is[g] = V.smart.genreIdOf(g) === of; if (is[g]) at = i; }
    s -= at < 0 ? 8 : at > 2 ? 7 : at * 2.5;
  }
  // (At Christmas, films about it before Die Hard, which is one too.)
  if (of && of.indexOf('h:') === 0 && V.smart.searchNames) { var ws = genreNames(of); if (!ws.re) ws.re = new RegExp('\\b(?:' + V.smart.searchNames(of).map(function (w) { return w.replace(/[^a-z0-9 ]/g, ''); }).filter(function (w) { return w.length > 3; }).concat(of === 'h:christmas' ? ['santa', 'grinch', 'holiday'] : []).join('|') + ')', 'i'); if (ws.re.test(it.n)) s += 9; }
  return Math.max(0.01, Math.min(99, s));
};
// (Which of the titles' own genre names mean a category: asked once for each name, not for each of 20,000 titles.)
var gNames = { of: '', src: null, is: {} };
var genreNames = function (of) { var src = S.settings && S.settings.smart; if (gNames.of !== of || gNames.src !== src) gNames = { of: of, src: src, is: {} }; return gNames.is; };
var THIS_YEAR = new Date().getFullYear(), CAM = /\b(?:HD)?(?:CAM|TS)\b/;
// (Added: a day's titles together, the best known first — a list that adds two hundred at once has no order in them. By
// year the same.)
var addedVal = function (x) { return Math.floor((+x.ad || 0) / 86400) * 10000 + V.suggestScore(x) * 100; };
/** A rating (0 to 10) as far as it can be trusted: weighed with how many gave it. A 10 from three people is no better than a 6. */
var trusted = function (x, r) { var n = Math.pow(10, (x.fm || 0) / 10); return (n * r + 500 * 6) / (n + 500); };
var ratedVal = function (x) { return trusted(x, V.starsOf(x) || 5) * 1e6; };
/** A title's rating, of ten. (A provider's series have a whole number — 8, 9, a 10 for one hardly anybody has seen: IMDb's, where it's known.) */
V.starsOf = function (x) { return x.t === 'show' && x.ri && x.r === Math.floor(x.r) ? x.ri / 10 : x.r || 0; };
var starText = function (x) { var r = V.starsOf(x); return r && !(x.fm < 14) ? '★ ' + (Math.round(r * 10) / 10) : ''; }; // (not from a handful of people)
V.sortItems = function (items, sort, of) {
  if (sort === 'az' || sort === 'za') return azSort(items, sort === 'za');
  if (sort === 'best') return valSort(items, function (x) { return V.suggestScore(x, of) * 1000; });
  if (sort === 'new') return valSort(items, addedVal);
  if (sort === 'year') return valSort(items, function (x) { return (x.y || 0) * 10000 + V.suggestScore(x) * 100; });
  if (sort === 'rating') return valSort(items, ratedVal);
  // (3.0.0, with an MDBList key: IMDb's rating, and Rotten Tomatoes' critics — titles without one last.)
  if (sort === 'imdb') return valSort(items, function (x) { return x.ri ? trusted(x, x.ri / 10) * 1e6 : 0; });
  if (sort === 'rt') return valSort(items, function (x) { return x.rtm >= 0 ? trusted(x, x.rtm / 10) * 1e6 : 0; });
  var a = items.slice();
  // (How popular worldwide — TMDB's measure — then rating, then newest.)
  if (sort === 'pop') a.sort(function (x, y) { return (y.pp || 0) - (x.pp || 0) || (y.r || 0) - (x.r || 0) || (y.ad || 0) - (x.ad || 0); });
  else if (sort === 'num') a.sort(function (x, y) { return (x.no || 0) - (y.no || 0); });
  else if (sort === 'genre') a.sort(function (x, y) { var gx = (x.gn && x.gn[0]) || '\uffff', gy = (y.gn && y.gn[0]) || '\uffff'; return nameCmp(gx, gy) || nameCmp(x.n, y.n); });
  return a;
};

// What a Movies / Series page works out from the whole catalogue, kept until the catalogue changes: going back to the
// page, or changing a filter, doesn't sort 50,000 titles again.
var browseMemo = { stamp: -1, m: {} };
V.browseMemo = function (key, fn) {
  if (browseMemo.stamp !== S.catalogStamp) browseMemo = { stamp: S.catalogStamp, m: {} };
  var m = browseMemo.m;
  if (!(key in m)) m[key] = fn();
  return m[key];
};

// Movies and Series: one line of chips (every category in a dialog, the page of rows, everything, the categories used
// most) with a Filter button that opens the rest under it, as on the search page; then rows, or the grid of a category.

/** "For you": what's in progress, My List, recommendations and what hasn't been watched yet — this profile's own. */
var forYouGroups = function (type) {
  var only = function (list) {
    var seen = new Set(), out = [];
    list.forEach(function (x) { if (x && x.t === 'episode') x = V.showOf(x); if (x && x.t === type && !seen.has(x.k) && !V.inList('hidden', x.k)) { seen.add(x.k); out.push(x); } });
    return out;
  };
  return [
    { v: '__cw', l: V.t('Continue watching'), empty: V.t('Nothing started yet.'), items: function () { return only(V.continueWatching().map(function (c) { return c.it; })); } },
    { v: '__list', l: V.t('My List'), empty: V.t('Nothing in My List yet.'), items: function () { return only(V.myListOrdered ? V.myListOrdered() : (S.data.list || []).map(V.entry)); } },
    { v: '__recs', l: V.t('Recommended'), empty: V.t('Recommendations come once something has been watched.'), items: function () {
      var r = S.recs || {}, keys = (r.top || []).slice();
      (r.rows || []).forEach(function (row) { keys = keys.concat(row.keys || []); });
      return only(keys.map(V.entry));
    } },
    { v: '__unw', l: V.t('Not watched yet'), empty: V.t('You’ve started everything here.'), items: function () {
      var d = S.data || {}, prog = d.progress || {}, hist = d.history || [];
      return V.browseMemo('unw|' + type + '|' + Object.keys(prog).length + '|' + hist.length + '|' + (hist[0] ? hist[0].at : 0), function () {
        var seen = V.startedKeys();
        return (type === 'movie' ? S.movies : S.shows).filter(function (x) { return !seen.has(x.k); });
      });
    } },
  ];
};
var LETTERS = '#ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

// By list: for the admin, and for everyone when the admin says so (it shows the lists' names).
V.canPickSource = function () { return !!((S.profile && S.profile.admin) || (S.settings && S.settings.sourceFilter)); };
// (What a list has is long: asked for once for each catalogue, not again at every change of order or genre.)
var sourceMemo = { stamp: null, m: {} };
function librarySources(type, source) {
  var stamp = S.catalogStamp + '|' + (S.profile ? S.profile.id : '');
  if (sourceMemo.stamp !== stamp) sourceMemo = { stamp: stamp, m: {} };
  var m = sourceMemo.m, k = source ? type + '|' + source : '';
  return m[k] || (m[k] = V.api('/api/library-sources' + (source ? '?type=' + type + '&source=' + encodeURIComponent(source) : ''))
    .catch(function (e) { delete m[k]; throw e; }));
}
// A filtered grid carries its source to the title, never to an unrelated recommendation.
V.librarySource = function (it) {
  if (!V.canPickSource()) return '';
  var hash = location.hash || '', i = hash.indexOf('?');
  if (i < 0) return '';
  var path = hash.slice(0, i);
  if (path !== '#/movies' && path !== '#/series' &&
      (!it || path !== '#/title/' + encodeURIComponent(it.sk || it.k))) return '';
  return new URLSearchParams(hash.slice(i + 1)).get('source') || '';
};

function sourceOptions(lists, source) {
  var options = [['', V.t('All sources')]];
  if (lists.some(function (l) { return l.local; })) options.push(['@local', V.t('Local media')]);
  lists.forEach(function (l) { options.push([l.id, l.name]); });
  if (source && !options.some(function (o) { return o[0] === source; })) options.push([source, V.t('Source unavailable')]);
  return options.map(function (o) {
    return '<option value="' + V.esc(o[0]) + '"' + (o[0] === source ? ' selected' : '') + '>' + V.esc(o[1]) + '</option>';
  }).join('');
}

/**
 * The line of chips stays in sight on the way up a long list (a phone, a computer): from the thousandth film, Filter and
 * the categories were at the top of it. On the way down it's gone, and the posters have the room. bar: .lib-bar.
 */
V.barOnWayUp = function (bar) {
  if (!bar || V.tvMode || !window.addEventListener) return;
  var y0 = window.scrollY;
  var look = V.throttle(function () {
    if (!document.contains(bar)) { window.removeEventListener('scroll', look); return; }
    var y = window.scrollY, d = y - y0;
    if (Math.abs(d) < 8) return;
    y0 = y;
    // (Not after a jump to a letter: it would be over what was jumped to.)
    bar.classList.toggle('stick', d < 0 && y > 200 && Date.now() - (V.barOnWayUp.not || 0) > 1600);
  }, 90);
  window.addEventListener('scroll', look, { passive: true });
};
/** The Filter panel's parts, here and in My List: a choice (with how many, faint when none), and a line of them under its name. */
V.filterChip = function (f, v, l, on, n) { return '<button type="button" class="chip' + (on ? ' on' : '') + (n === 0 && !on ? ' none' : '') + '" aria-pressed="' + !!on + '" data-f="' + f + '" data-v="' + V.esc(v) + '">' + V.esc(l) + (n !== undefined ? ' <span class="dim">' + n.toLocaleString(V.locale) + '</span>' : '') + '</button>'; };
V.filterLine = function (id, name, html) { return html ? '<div class="chips" data-line="' + id + '" role="group" aria-label="' + name + '"><span class="sr-cats-h">' + name + '</span>' + html + '</div>' : ''; };
/** Titles this profile has started or seen: films, and series with any episode. */
V.startedKeys = function () {
  var d = S.data || {}, prog = d.progress || {}, seen = new Set(), k;
  for (k in prog) { seen.add(k); if (prog[k].sk) seen.add(prog[k].sk); }
  (d.history || []).forEach(function (h) { seen.add(h.k); if (h.sk) seen.add(h.sk); });
  return seen;
};
/** A film in two copies that weren't taken for one ("Harbour" and "Harbour - 2024 CAM"): the first. (Only as far as anybody
    looks; and not from A to Z, which has everything there is.) */
var oneOfEach = function (list, sort) {
  return sort === 'az' || sort === 'za' || sort === 'genre' ? list : onceEach(list.slice(0, 600)).concat(list.slice(600));
};
/** Each once: by its name (V.search.once), and by all that's known of it — "House" and "Dr House" from two lists, of the same
    year, rated the same by as many everywhere. Of those the one in the app's language, in the first one's place. */
var onceEach = function (list) {
  var at = {}, out = [], mine = function (x) { return (x.lg || []).indexOf(V.lang || 'en') >= 0; };
  (V.search && V.search.once ? V.search.once(list) : list).forEach(function (x) {
    // (Enough of it known to be sure: with no critics' rating, one that's popular now, whose number hardly another has; and
    // of films, as long as each other.)
    var k = x.fm >= 28 && x.ri && (x.rtm >= 0 || x.pp >= 40) ? [x.t, x.y, x.fm, x.pp, x.ri, x.rtm].join('|') : '', w = k && at[k] !== undefined ? out[at[k]] : null;
    if (!w || (w.d && x.d && Math.abs(w.d - x.d) > 300)) { if (k) at[k] = out.length; out.push(x); } else if (mine(x) && !mine(w)) out[at[k]] = x;
  });
  return out;
};
/** What a card says under its name when the order goes by something else than the year: the rating, when it came. (A series:
    its rating, where every card on the Series page said "Series".) */
var subFor = function (sort, type) {
  if (type === 'show' && sort !== 'new' && sort !== 'imdb' && sort !== 'rt') return function (x) { return { sub: [x.y, starText(x), x.ne ? V.plural(x.ne, 'episode') : ''].filter(Boolean).slice(0, 2).join(' · ') || undefined }; };
  var f = sort === 'rating' ? starText : sort === 'imdb' ? function (x) { return x.ri ? 'IMDb ' + x.ri / 10 : ''; } : sort === 'rt' ? function (x) { return x.rtm >= 0 ? 'RT ' + x.rtm + '%' : ''; } : sort === 'new' ? function (x) { return x.ad ? V.fmtAgo(x.ad * 1000) : ''; } : null;
  return f ? function (x) { var a = f(x); return a ? { sub: (sort === 'new' ? [x.y, a] : [a, x.y]).filter(Boolean).join(' · ') } : {}; } : undefined;
};
/** The genres and services this profile watches most (for their size: everybody has seen some drama), then the biggest. */
function tasteOf(type, groups) {
  var d = S.data || {}, prog = d.progress || {}, done = {}, n = {}, smart = V.smart && V.smart.on();
  var add = function (k, w) {
    var it = k && V.entry(k);
    if (it && it.t === 'episode') it = V.showOf(it);
    if (!it || done[it.k] || (it.t !== 'movie' && it.t !== 'show')) return;
    done[it.k] = 1;
    (smart ? it.sc || [] : [it.g]).forEach(function (id) { n[id] = (n[id] || 0) + (it.t === type ? w : w / 2); });
  };
  (d.history || []).slice(0, 300).forEach(function (h) { add(h.sk || h.k, 1); });
  Object.keys(prog).forEach(function (k) { add(prog[k].sk || k, 1); });
  (d.list || []).forEach(function (k) { add(k, 0.7); });
  var pick = function (kind) {
    return groups.filter(function (x) { return (x.kind || 'prov') === kind && x.items.length >= 12 && x.name !== 'g:other' && x.name !== 'g:adult'; })
      .map(function (x) { return { x: x, s: (n[x.name] || 0) / Math.sqrt(x.items.length + 150) + x.items.length / 1e6 }; })
      .sort(function (a, b) { return b.s - a.s; }).map(function (o) { return o.x; });
  };
  return { genre: pick(smart ? 'genre' : 'prov'), net: smart ? pick('net') : [] };
}
/**
 * Every category at once, by kind, as chips that wrap: a hundred and more fit a screen or two, and nothing has to be opened
 * first. (Until 3.1.3 a column down the side, most kinds folded.) A few letters find one.
 */
function categoriesDialog(title, mine, groups, g, hrefG, kindName) {
  var count = function (n) { return n ? ' <span class="dim">' + n.toLocaleString(V.locale) + '</span>' : ''; };
  var chip = function (v, l, n) { return '<a class="chip' + (v === g ? ' on' : '') + '" href="' + hrefG(v) + '"' + (v === g ? ' aria-current="page"' : '') + '>' + V.esc(l) + count(n) + '</a>'; };
  var kinds = [], by = {}, BIG = 60;
  groups.forEach(function (x) { var k = x.kind || 'prov'; if (!by[k]) { by[k] = []; kinds.push(k); } by[k].push(x); });
  // (What's popular, then genres and services: what's looked for most. The rest as the admin has them.)
  var first = ['top', 'genre', 'net'];
  kinds = first.filter(function (k) { return by[k]; }).concat(kinds.filter(function (k) { return first.indexOf(k) < 0; }));
  var own = mine.map(function (x) { return { v: x.v, l: x.l, n: x.v === '__recs' && !S.recs ? 0 : x.items().length }; }).filter(function (x) { return x.n || x.v === g; });
  var sec = function (name, html) { return '<section class="lc-k"><h3>' + V.esc(name) + '</h3><div class="chips">' + html + '</div></section>'; };
  var kindHtml = function (k, whole) {
    var list = by[k];
    if (!whole && list.length > BIG + 10) { var big = list.slice().sort(function (a, b) { return b.items.length - a.items.length; }).slice(0, BIG); list = list.filter(function (x) { return big.indexOf(x) >= 0 || x.name === g; }); }
    return sec(kindName(k), list.map(function (x) { return chip(x.name, x.label, x.items.length); }).join('') + (list.length < by[k].length ? '<button type="button" class="chip" data-lc-all="' + V.esc(k) + '">' + V.t('All {count}', { count: by[k].length }) + '</button>' : ''));
  };
  var body = (own.length ? sec(V.t('For you'), own.map(function (x) { return chip(x.v, x.l, x.n); }).join('')) : '') + kinds.map(function (k) { return kindHtml(k); }).join('');
  V.dialog({ title: title, wide: true, cls: 'lib-cats', body: '<label class="lib-find">' + V.icon('search') + '<input type="search" class="input" data-cat-find placeholder="' + V.t('Find a category') + '" aria-label="' + V.t('Find a category') + '" autocomplete="off"></label><div class="lc-found" role="status"></div><div class="lc-all">' + body.replace('aria-current="page"', 'aria-current="page" autofocus') + '</div>',
    onOpen: function (d, finish) {
      var inp = V.$('[data-cat-find]', d), found = V.$('.lc-found', d), rest = V.$('.lc-all', d);
      // (The one chosen has the focus; or the first: in the box, a phone's keyboard would cover them.)
      if (!V.$('[autofocus]', d)) { var c1 = V.$('.lc-all .chip', d); if (c1) c1.setAttribute('autofocus', ''); }
      d.addEventListener('click', function (e) {
        var a = e.target.closest('[data-lc-all]');
        if (a) {
          var box = a.closest('.lc-k'), tmp = document.createElement('div');
          tmp.innerHTML = kindHtml(a.getAttribute('data-lc-all'), true);
          var was = V.$$('.chip', box).length - 1, now = tmp.firstChild;
          box.parentNode.replaceChild(now, box);
          var f = V.$$('.chip', now)[Math.min(was, V.$$('.chip', now).length - 1)]; if (f) f.focus();
        } else if (e.target.closest('a.chip')) finish(null);
      });
      var look = function () {
        var q = V.norm(inp.value).trim();
        rest.hidden = !!q;
        if (!q) { found.innerHTML = ''; return; }
        // (Those that start with it first, then the biggest.)
        var hits = own.map(function (x) { return { name: x.v, label: x.l, items: { length: x.n } }; }).concat(groups).map(function (x) { var i = (' ' + V.norm(x.label)).indexOf(' ' + q); return { x: x, s: i === 0 ? 2 : i > 0 ? 1 : V.norm(x.label).indexOf(q) >= 0 ? 0 : -1 }; }).filter(function (o) { return o.s >= 0; });
        hits.sort(function (a, b) { return b.s - a.s || b.x.items.length - a.x.items.length; });
        found.innerHTML = hits.length ? '<div class="chips">' + hits.slice(0, 80).map(function (o) { return chip(o.x.name, o.x.label, o.x.items.length); }).join('') + '</div>' : '<p class="dim">' + V.t('No category with that name.') + '</p>';
      };
      inp.addEventListener('input', V.debounce(look, 80));
      inp.addEventListener('keydown', function (e) { if (e.key !== 'Enter') return; e.preventDefault(); look(); var a = V.$('.lc-found a.chip', d); if (a) a.click(); });
    } });
}
/**
 * Letters to jump to (A–Z): the first title under each; letters with none can't be picked. A letter with a great many —
 * two thousand films under R — then offers its second letters in the same place (Ra, Re, Ri…), and T its "The": a letter
 * alone was still hundreds of lines of posters away from most of what's under it. A finger can run along them.
 */
function letters(el, grid, items, desc) {
  if (!el) return;
  // (Found by halves, by the keys the list is sorted by: asking all of 50,000 names for their first letter took half a
  // second on a TV each time the page was drawn. A name that starts with a sign, like '"Weird Al" Yankovic', is with the
  // numbers at the top, where it's sorted; one in another alphabet after Z, under # if there are no others.)
  var MANY = 150, firstAt = {}, len = items.length;
  var from = function (key) { // (the first at or after a key; from Z to A, the first before it)
    var lo = 0, hi = len;
    while (lo < hi) { var m = (lo + hi) >> 1, k = azKey(items[m].n); if (desc ? k >= key : k < key) lo = m + 1; else hi = m; }
    return lo;
  };
  LETTERS.forEach(function (c, i) {
    if (!i) return;
    var x = from(c.toLowerCase()), y = from(String.fromCharCode(97 + i)), a = desc ? y : x, b = desc ? x : y;
    if (b > a) firstAt[c] = a;
  });
  var a0 = from('a'), z0 = from('{');
  if (desc ? a0 < len : a0) firstAt['#'] = desc ? a0 : 0; else if (desc ? z0 : z0 < len) firstAt['#'] = desc ? 0 : z0;
  var at = '', subAt = null, cur = '';
  var btn = function (v, l, name) { return '<button type="button" data-az="' + V.esc(v) + '" aria-label="' + V.esc(name || l) + '">' + V.esc(l) + '</button>'; };
  var draw = function () {
    if (!at) el.innerHTML = (desc ? LETTERS.slice().reverse() : LETTERS).map(function (c) { return firstAt[c] === undefined ? '<span class="lib-az-x" aria-hidden="true">' + c + '</span>' : btn(c, c, c === '#' ? V.t('Numbers and symbols') : c); }).join('');
    else el.innerHTML = '<button type="button" class="lib-az-b" data-az-up aria-label="' + V.t('Back to all letters') + '">' + V.icon('back') + '</button>' + Object.keys(subAt).map(function (p) { return btn(p, p === 'the ' ? 'The' : p.length > 4 ? p.charAt(4).toUpperCase() : p.charAt(0).toUpperCase() + p.slice(1), p); }).join('');
    el.classList.toggle('sub', !!at);
  };
  /** What comes after a letter, and after "The": where each begins. */
  var under = function (p) {
    var a = p.length === 1 ? firstAt[p] : subAt[p], out = {}, one = p === 'the ', n = 0;
    for (var i = a; i < items.length; i++) {
      var k = azKey(items[i].n);
      if (one ? k.indexOf(p) !== 0 : k.charAt(0) !== p.toLowerCase()) break;
      n++;
      var s = one ? k.slice(0, 5) : k.indexOf('the ') === 0 ? 'the ' : k.slice(0, 2);
      if (!/[a-z0-9]$/.test(s) && s !== 'the ') s = one ? '' : s.charAt(0) + '…';
      if (s && out[s] === undefined) out[s] = i;
    }
    return n > MANY && Object.keys(out).length > 2 ? out : null;
  };
  var jump = function (i, focus) {
    V.barOnWayUp.not = Date.now();
    var there = grid._at(i);
    grid._around(i);
    var card = grid._at(i);
    // (Far away, it's gone to at once: a smooth scroll over tens of thousands of films drew them all on the way.)
    if (card) { card.scrollIntoView({ block: 'start', behavior: !there || !focus || V.reduceMotion && V.reduceMotion() ? 'auto' : 'smooth' }); if (focus) card.focus({ preventScroll: true }); }
  };
  var pick = function (v) {
    var i = at ? subAt[v] : firstAt[v];
    if (i === undefined) return;
    var more = v === '#' || (at && v !== 'the ') ? null : under(v);
    if (!more || !V.tvMode) jump(i, !more); // (a TV: the letters are above the posters, not beside them wherever the page is: they stay in sight)
    if (!more) { if (at) { at = ''; draw(); } return; }
    at = v; subAt = more; draw();
    var f = V.$$('[data-az]', el)[0]; if (f) f.focus({ preventScroll: true });
  };
  draw();
  el.onclick = function (e) {
    if (e.target.closest('[data-az-up]')) { var was = at.charAt(0).toUpperCase(); at = ''; draw(); var f = V.$('[data-az="' + was + '"]', el); if (f) f.focus({ preventScroll: true }); return; }
    var b = e.target.closest('[data-az]');
    if (b) pick(b.getAttribute('data-az'));
  };
  // A finger along the letters: the list goes along, with the letter shown large beside it.
  var big = null, last = '', top0 = 0;
  // (By where in the column the finger is, from where the column was: it moves up the screen with the page's first jump.)
  var over = function (e) {
    var t = e.touches[0], box = el.getBoundingClientRect(), hit = t && document.elementFromPoint(box.left + el.offsetWidth / 2, box.top + t.clientY - top0), b = hit && hit.closest && hit.closest('[data-az]');
    if (!b || !el.contains(b)) return;
    var v = b.getAttribute('data-az');
    if (v === last) return;
    last = v;
    if (!big) { big = document.createElement('b'); big.className = 'lib-az-big'; big.setAttribute('aria-hidden', 'true'); document.body.appendChild(big); }
    big.textContent = b.textContent;
    if (e.type === 'touchmove') jump(at ? subAt[v] : firstAt[v]);
  };
  el.addEventListener('touchstart', function (e) { if (e.target.closest('[data-az-up]')) return; last = ''; top0 = el.getBoundingClientRect().top; e.preventDefault(); over(e); }, { passive: false });
  el.addEventListener('touchmove', function (e) { e.preventDefault(); over(e); }, { passive: false });
  var end = function (e) { if (big) { big.parentNode.removeChild(big); big = null; } if (last && e.type === 'touchend') { e.preventDefault(); pick(last); } last = ''; };
  el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
  // The letter it's at now, marked as the page is scrolled.
  var mark = V.throttle(function () {
    if (!document.contains(el)) { window.removeEventListener('scroll', mark); return; }
    var f = !at && grid._first && grid._first(), c = '';
    if (f) LETTERS.forEach(function (x) { if (firstAt[x] <= f.i + 2 && (!c || firstAt[x] >= firstAt[c])) c = x; });
    if (c === cur) return;
    cur = c;
    V.$$('.now', el).forEach(function (b) { b.classList.remove('now'); });
    var b = c && V.$('[data-az="' + c + '"]', el); if (b) b.classList.add('now');
  }, 200);
  window.addEventListener('scroll', mark, { passive: true });
}

function vodPage(view, r, type, title, library, keep) {
  var source = V.canPickSource() ? r.q.get('source') || '' : '';
  if (source && !library) {
    var hash = location.hash;
    view.innerHTML = '<div class="spinner"></div>';
    librarySources(type, source).then(function (data) {
      if (hash === location.hash) vodPage(view, r, type, title, data, keep);
    }, function (e) {
      if (hash === location.hash) view.innerHTML = V.empty(V.t('Source unavailable'), V.esc(V.tm(e.message)), '<a class="btn" href="#/' + r.name + '">' + V.t('Clear filters') + '</a>');
    });
    return;
  }
  keep = keep || {}; // (the same page after a press in its Filter panel: what stays open, and what has the focus)
  var keys = library ? new Set(library.keys) : null;
  var matches = function (it) { return keys.has(it.k); };
  var all = type === 'movie' ? S.movies : S.shows;
  var noun = (type === 'movie' ? V.t('Movies') : V.t('Series')).toLowerCase(), noun1 = type === 'movie' ? 'movie' : 'series', nounN = type === 'movie' ? 'movies' : 'series'; // (noun: in the app's language — "All movies", "No series are…")
  var g = r.q.get('g') || '';
  // (With smarter categories a genre is one of their genre categories — "g:comedy" — so a filter, the Genres list and a
  // title's genre all mean the same titles. A plain name from an older link becomes its category. 3.2.0: several, all of
  // which a title has to be: a comedy for the family.)
  var genreIds = (r.q.get('genre') || '').split(',').filter(Boolean).map(function (x) { return x.indexOf('g:') !== 0 && V.smart && V.smart.genreIdOf && V.smart.genreIdOf(x) || x; }).filter(function (x, i, a) { return a.indexOf(x) === i; });
  // (Come to with just a genre — from a title's page: that category, not everything with a filter on.)
  if (!g && !keep.open && genreIds.length === 1 && genreIds[0].indexOf('g:') === 0) { g = genreIds[0]; genreIds = []; r.q.set('g', g); r.q.delete('genre'); }
  var genre = genreIds[0] || '';
  var sort = r.q.get('sort') || (V.ls.get('sort.' + type) || 'default');
  if ((sort === 'imdb' || sort === 'rt') && !S.settings.mdblistLibrary) sort = 'default'; // (a saved IMDb / RT sort, once those aren't offered)
  var smart = V.smart && V.smart.on();
  var groups = V.groupList(type);
  if (keys) groups = groups.map(function (group) {
    return Object.assign({}, group, { items: group.items.filter(matches) });
  }).filter(function (group) { return group.items.length || group.name === g; });
  var mine = forYouGroups(type);
  var mineCur = mine.filter(function (x) { return x.v === g; })[0] || null;
  var chart = g.indexOf('tr:') === 0; // (TMDB's charts: in their own order)
  var curGroup = groups.filter(function (x) { return x.name === g; })[0] || null;
  var hidden = new Set(S.data.hidden);
  var decs = (r.q.get('dec') || '').split(',').filter(Boolean), minR = +(r.q.get('rmin') || 0), maxLen = type === 'movie' ? +(r.q.get('len') || 0) : 0, nw = r.q.get('nw') || '', unseen = nw === '1', newEps = type === 'show' && nw === 'ep';
  // 2.9: the page opens on rows (what you're in the middle of, My List, picks, the biggest categories), each with
  // "See all"; "All movies" (?all=1), a category, a filter or a sort is the grid of every title, as before.
  var filtered = !!(genreIds.length || decs.length || minR || maxLen || unseen || newEps);
  var landing = !source && !g && !filtered && !r.q.get('sort') && !r.q.get('all');
  // (Sorted once, then filtered: the same order as filtering first, as the sorts keep ties in catalogue order.)
  // (Suggested: a chart's own order, and For you's; otherwise what people know and like first: suggestScore.)
  var sortBy = sort === 'default' ? (chart || mineCur ? 'rank' : 'best') : sort;
  var of = g && !mineCur ? g : genre; // (the category it's sorted for: a title that's mainly that first)
  var base = mineCur ? mineCur.items() : g ? V.groupItems(type, g) : genre ? (genre.indexOf('g:') === 0 ? V.groupItems(type, genre) : (S.genres.get(genre) || []).filter(function (x) { return x.t === type; })) : all;
  // (The page of rows shows none of these in order: it's not sorted for that — a third of a second on a TV, for nothing.)
  var sorted = landing ? base : mineCur ? (sortBy === 'rank' ? base : V.sortItems(base, sortBy, of)) : V.browseMemo('sort|' + type + '|' + g + '|' + genre + '|' + sortBy + (chart ? '|' + V.smart.trendAt() : ''), function () {
    return sortBy === 'rank' ? base : oneOfEach(V.sortItems(base, sortBy, of), sortBy);
  });
  if (keys && sortBy !== 'rank') sorted = V.sortItems(base, sortBy, of); // (one source's: every copy it has)
  // (Nothing to leave out, or the page of rows, which has its own: 50,000 titles aren't gone through for it. Its Filter panel's counts: GEN.)
  var inCat = landing || (!keys && !hidden.size) ? sorted : sorted.filter(function (x) { return (!keys || matches(x)) && !hidden.has(x.k); });
  // The filters, each on its own: what's left with all of them, and what there would be without one.
  var yr = new Date().getFullYear(), seen = unseen ? V.startedKeys() : null;
  var TESTS = {
    genre: genreIds.length ? function (x) { for (var i = 0; i < genreIds.length; i++) if (genreIds[i].indexOf('g:') === 0 ? !x.sc || x.sc.indexOf(genreIds[i]) < 0 : (x.gn || []).indexOf(genreIds[i]) < 0) return false; return true; } : null,
    dec: decs.length ? function (x) { return !!x.y && decs.some(function (d) { return d === 'new' ? x.y >= yr - 1 : d === 'l5' ? x.y >= yr - 4 : d === 'old' ? x.y < 1970 : x.y >= +d && x.y < +d + 10; }); } : null,
    // (Not a 10 from three people: fm, how many have rated it, on a scale of tens — 14 is 25 people. lib/catalog.js fameOf.)
    rmin: minR ? function (x) { return V.starsOf(x) >= minR && !(x.fm < 14); } : null,
    len: maxLen ? function (x) { return !!x.d && (maxLen > 0 ? x.d <= maxLen * 60 : x.d >= -maxLen * 60); } : null,
    nw: unseen ? function (x) { return !seen.has(x.k); } : newEps ? function (x) { return !!V.newEpsOf(x.k); } : null,
  };
  var pass = function (list, but) {
    var t = Object.keys(TESTS).filter(function (k) { return TESTS[k] && k !== but; }).map(function (k) { return TESTS[k]; });
    return t.length ? list.filter(function (x) { for (var i = 0; i < t.length; i++) if (!t[i](x)) return false; return true; }) : list;
  };
  var items = pass(inCat);
  // (With no category but a genre, inCat is that genre's: everything there is, for the counts and for what taking it off brings.)
  var whole = g || !genre || landing ? inCat : all.filter(function (x) { return (!keys || matches(x)) && !hidden.has(x.k); });
  if (chart && V.smart) V.smart.loadTrend();
  if (g === '__recs' && !S.recs && V.loadRecs) V.loadRecs().then(function () { if (S.recs && document.body.dataset.page === r.name && new URLSearchParams(location.hash.split('?')[1] || '').get('g') === '__recs') V.router.refresh(); });
  /** Something chosen in the Filter panel: the page drawn again where it is, the panel still open. */
  var setQ = function (set, focus) {
    var q = new URLSearchParams(r.q);
    Object.keys(set).forEach(function (k) { if (set[k]) q.set(k, set[k]); else q.delete(k); });
    // (With nothing left on, it's still the grid: the page of rows would be somewhere else.)
    if (landing || !q.toString()) q.set('all', '1');
    var h = '#/' + r.name + '?' + q, k2 = { open: keep.open, focus: focus, lines: {} };
    V.$$('.lib-f .chips', view).forEach(function (l) { k2.lines[l.getAttribute('data-line')] = l.scrollLeft; });
    // (The address changes without a page of its own: Back goes to the page before, not through every filter tried.)
    history.replaceState(null, '', h);
    V.router.current = location.hash; V.router.stack[Math.max(0, V.router.stack.length - 1)] = V.router.current;
    vodPage(view, V.router.parse(), type, title, 'source' in set ? null : library, k2);
    var cnt = V.$('.lib-count', view); if (cnt && V.announce) V.announce(cnt.textContent);
  };
  var hrefG = function (v) { var q = new URLSearchParams(); if (source) q.set('source', source); if (v) q.set('g', v); var s2 = r.q.get('sort'); if (s2) q.set('sort', s2); return '#/' + r.name + (q.toString() ? '?' + q : ''); };
  var allHref = (function () { var q = new URLSearchParams(); if (source) q.set('source', source); q.set('all', '1'); var s2 = r.q.get('sort'); if (s2) q.set('sort', s2); return '#/' + r.name + '?' + q; })();
  // Categories chosen lately: the first ones in the line of chips.
  var recentKey = 'libRecent.' + type, recent = V.ls.get(recentKey, []) || [];
  if (g && recent[0] !== g) { recent = [g].concat(recent.filter(function (x) { return x !== g; })).slice(0, 6); V.ls.set(recentKey, recent); }

  var kindName = function (k) { return smart ? V.smart.kindName(k) || V.t('More') : V.t('Categories'); };
  var labelOf = function (x) {
    var m = mine.filter(function (y) { return y.v === x; })[0], gg = groups.filter(function (y) { return y.name === x; })[0];
    return m ? m.l : gg ? gg.label : V.smart && V.smart.isId(x) ? V.smart.label(x, type) : x;
  };
  var num = function (n) { return n.toLocaleString(V.locale); };
  var label = g ? labelOf(g) : genreIds.length && !landing ? genreIds.map(labelOf).join(' · ') : V.t('All {noun}', { noun: noun });

  // ---- one line of chips: every category (a press away, wherever you are), Featured, All, then the ones chosen lately
  // and the ones most like what this profile watches. (Until 3.1.3 the list of categories was at the end of the line, off
  // the side of a phone, after Continue watching, My List and Recommended, which are rows on this very page.)
  var chipLink = function (href, l, on, full) { return '<a class="chip lib-c' + (on ? ' on' : '') + '" href="' + href + '"' + (on ? ' aria-current="page"' : '') + (full ? ' aria-label="' + V.esc(full) + '"' : '') + '>' + V.esc(l) + '</a>'; };
  var listed = {}, line = [];
  var addC = function (x) { if (x && !listed[x] && line.length < 14) { listed[x] = 1; line.push(chipLink(hrefG(x), labelOf(x), x === g)); } };
  if (g) addC(g);
  recent.filter(function (x) { return groups.some(function (y) { return y.name === x; }) || mine.some(function (y) { return y.v === x; }); }).slice(0, 4).forEach(addC);
  var taste = tasteOf(type, groups);
  for (var ti = 0; ti < 8; ti++) { if (taste.genre[ti]) addC(taste.genre[ti].name); if (ti % 2 && taste.net[ti >> 1]) addC(taste.net[ti >> 1].name); }
  var bar = '<div class="sr-bar lib-bar"><button type="button" class="chip lib-more" data-cats aria-haspopup="dialog">' + V.icon('grid') + ' ' + V.t('Categories') + '</button>' +
    '<div class="chips lib-chips" role="group" aria-label="' + V.t('{title} categories', { title: V.esc(title) }) + '">' + chipLink('#/' + r.name, V.t('Featured'), landing) + chipLink(allHref, V.t('All'), !landing && !g, V.t('All {noun}', { noun: noun })) + line.join('') + '</div>' +
    '<button type="button" class="chip sr-f" data-addf aria-expanded="' + !!keep.open + '">' + V.icon('sliders', 'tiny') + ' <span>' + V.t('Filter') + '<span class="lib-fs"> ' + V.t('& sort') + '</span></span></button></div>';

  // ---- the filters: a line of choices each, that count at once and are taken off the same way
  var GEN = function () {
    var n = {}, now = {}, out = [];
    var tally = function (list, o) {
      for (var i = 0; i < list.length; i++) { var a = smart ? list[i].sc : list[i].gn; if (a) for (var j = 0; j < a.length; j++) if (!smart || a[j].indexOf('g:') === 0) o[a[j]] = (o[a[j]] || 0) + 1; }
      return o;
    };
    // (A For you category — My List, picks, in progress — changes without the catalogue changing, and can swap one title
    // for another at the same count: its genres are counted afresh each time, from its own titles, not remembered.)
    if (landing && hidden.size) whole = items = all.filter(function (x) { return !hidden.has(x.k); });
    n = mineCur || source ? tally(whole, {}) : V.browseMemo('genres|' + type + '|' + g + '|' + smart + '|' + whole.length, function () { return tally(whole, {}); });
    if (items !== whole) tally(items, now); else now = n;
    if (smart) groups.forEach(function (x) { if (x.kind === 'genre' && n[x.name] && x.name !== g) out.push({ v: x.name, l: x.label, n: n[x.name] }); });
    else Object.keys(n).forEach(function (x) { out.push({ v: x, l: V.t(x), n: n[x] }); });
    // (The most of them first, and they stay where they are: only the numbers change as others are chosen.)
    return out.sort(function (a, b) { return b.n - a.n; }).map(function (x) { x.n = now[x.v] || 0; return x; });
  };
  var DEC = [['new', V.t('Last 2 years')], ['l5', V.t('Last 5 years')], ['2020', '2020s'], ['2010', '2010s'], ['2000', '2000s'], ['1990', '1990s'], ['1980', '1980s'], ['1970', '1970s'], ['old', V.t('Before 1970')]];
  var RAT = [['6', '★ 6+'], ['7', '★ 7+'], ['8', '★ 8+']];
  var LEN = [['90', V.t('Under 1½ hours')], ['100', V.t('Under 1 h 40')], ['120', V.t('Under 2 hours')], ['-150', V.t('Long (2½ h+)')]];
  var SORTS = [['default', chart ? V.t('Chart order') : mineCur ? V.t('Their own order') : V.t('Suggested')], ['new', V.t('Newest here')], ['rating', V.t('Best rated')], ['year', V.t('Release year')], ['az', 'A–Z'], ['za', 'Z–A'], ['pop', V.t('Popular worldwide')], ['genre', V.t('Genre')]].concat(S.settings.mdblistLibrary ? [['imdb', V.t('IMDb rating')], ['rt', 'Rotten Tomatoes']] : []);
  var nameOf = function (list, v) { var o = list.filter(function (x) { return x[0] === String(v || ''); })[0]; return o ? o[1] : v; };
  var fChip = V.filterChip, fLine = V.filterLine;
  var panel = function () {
    return '<div class="sr-filters lib-f">' +
      fLine('sort', V.t('Sort'), SORTS.map(function (o) { return fChip('sort', o[0], o[1], o[0] === sort); }).join('')) +
      fLine('nw', V.t('Show'), fChip('nw', '', V.t('All'), !unseen && !newEps) + fChip('nw', '1', V.t('Not watched yet'), unseen) + (type === 'show' && (newEps || Object.keys((S.data || {}).newEps || {}).length) ? fChip('nw', 'ep', V.t('New episodes'), newEps) : '')) +
      fLine('genre', V.t('Genre'), GEN().map(function (x) { return fChip('genre', x.v, x.l, genreIds.indexOf(x.v) >= 0, x.n); }).join('')) +
      fLine('dec', V.t('Years'), DEC.map(function (o) { return fChip('dec', o[0], o[1], decs.indexOf(o[0]) >= 0); }).join('')) +
      fLine('rmin', V.t('Rating'), RAT.map(function (o) { return fChip('rmin', o[0], o[1], +o[0] === minR); }).join('')) +
      (type === 'movie' ? fLine('len', V.t('Length'), LEN.map(function (o) { return fChip('len', o[0], o[1], +o[0] === maxLen); }).join('')) : '') +
      '<div class="lib-src"' + (library ? '' : ' hidden') + '><span class="sr-cats-h">' + V.t('Source') + '</span><select class="input" data-src aria-label="' + V.t('Source') + '">' + (library ? sourceOptions(library.lists, source) : '') + '</select></div>' +
      (filtered || source ? '<div><button type="button" class="linkish" data-clear-f>' + V.t('Clear filters') + '</button></div>' : '') + '</div>';
  };
  // What's on, with the panel closed: each can be taken off with a press.
  var on = [];
  if (sort !== 'default' && !landing) on.push(['sort', '', nameOf(SORTS, sort)]);
  genreIds.forEach(function (x) { on.push(['genre', x, labelOf(x)]); });
  if (unseen) on.push(['nw', '1', V.t('Not watched yet')]); if (newEps) on.push(['nw', 'ep', V.t('New episodes')]);
  decs.forEach(function (x) { on.push(['dec', x, nameOf(DEC, x)]); });
  if (minR) on.push(['rmin', '' + minR, nameOf(RAT, minR)]);
  if (maxLen) on.push(['len', '' + maxLen, nameOf(LEN, maxLen)]);
  if (source) on.push(['source', source, (library.lists.map(function (l) { return [l.id, l.name]; }).concat([['@local', V.t('Local media')]]).filter(function (l) { return l[0] === source; })[0] || ['', V.t('Source unavailable')])[1]]);
  var onLine = on.length ? '<div class="chips lib-on"' + (keep.open ? ' hidden' : '') + ' role="group" aria-label="' + V.t('Filter') + '">' + on.map(function (c) { return '<button type="button" class="chip on" data-unf="' + c[0] + '" data-v="' + V.esc(c[1]) + '" aria-label="' + V.t('Remove filter: {c}', { c: V.esc(c[2]) }) + '">' + V.esc(c[2]) + V.icon('x') + '</button>'; }).join('') + (on.length > 1 ? '<button type="button" class="linkish" data-clear-f aria-label="' + V.t('Clear filters') + '">' + V.t('Clear') + '</button>' : '') + '</div>' : '';
  var az = !landing && (sortBy === 'az' || sortBy === 'za');
  view.innerHTML = '<div class="lib" data-type="' + type + '"><div class="lib-main">' +
    '<header class="lib-h"><div class="lib-t"><h1>' + V.esc(landing ? title : label) + '</h1><span class="lib-count dim">' + (landing ? V.plural(all.length, noun1, nounN) : items.length < whole.length ? V.t('{count} of {count2}', { count: num(items.length), count2: V.plural(whole.length, noun1, nounN) }) : V.plural(items.length, noun1, nounN)) + '</span></div>' +
    (g && !mineCur ? '<button class="btn sm lib-hb" data-pin-g aria-label="' + V.t('Pin to Home') + '">' + V.icon('pin') + '<span>' + V.t('Pin to Home') + '</span></button>' : '') +
    '<a class="btn sm lib-hb lib-trailers" aria-label="' + V.t('Trailers') + '" href="#/trailers?t=' + (type === 'show' ? 'show' : 'movie') + '">' + V.icon('film') + '<span>' + V.t('Trailers') + '</span></a></header>' + bar +
    (keep.open ? panel() : '') + onLine +
    '<div class="lib-body"><div class="grid-host"></div>' + (az && items.length > 30 ? '<nav class="lib-az" aria-label="' + V.t('Jump to a letter') + '"></nav>' : '') + '</div></div></div>';

  // ---- every category, by kind, all of them in sight: one press, or a few letters
  V.$('[data-cats]', view).onclick = function () { categoriesDialog(title, mine, groups, g, hrefG, kindName); };

  // ---- the Filter panel
  var fbtn = V.$('[data-addf]', view);
  var wirePanel = function () {
    var picker = V.$('[data-src]', view);
    if (!picker) return;
    picker.onchange = function () { setQ({ source: picker.value }, '[data-src]'); };
    if (!library && V.canPickSource()) librarySources().then(function (data) {
      if (!data.lists.length) return;
      picker.innerHTML = sourceOptions(data.lists, '');
      picker.parentNode.hidden = false;
    }).catch(function () {});
  };
  // (Opened and closed on its own: the titles, or the page of rows, stay as they are until something is chosen.)
  var openPanel = function (o) {
    var p = V.$('.lib-f', view), l = V.$('.lib-on', view);
    if (o && window.scrollY > 120 && !V.tvMode) window.scrollTo(0, 0); // (from the line kept in sight far down a list: the panel is at the top)
    keep.open = o;
    if (p) p.parentNode.removeChild(p);
    if (o) { V.$('.lib-bar', view).insertAdjacentHTML('afterend', panel()); wirePanel(); }
    if (l) l.hidden = o;
    fbtn.setAttribute('aria-expanded', String(o));
    fbtn.focus({ preventScroll: true });
    V.panelBack(o ? shutPanel : null);
  };
  var shutPanel = function () { openPanel(false); };
  fbtn.onclick = function () { openPanel(!keep.open); };
  if (keep.open) { wirePanel(); V.panelBack(shutPanel); }
  /** One choice put on, or taken off by pressing it again. */
  var choose = function (f, v, focus) {
    var o = {}, many = f === 'genre' ? genreIds : f === 'dec' ? decs : null;
    if (f === 'sort') { v = v || 'default'; V.ls.set('sort.' + type, v); o.sort = v === 'default' ? '' : v; } // (kept: the order everything is in from now on, on this device)
    else if (many) o[f] = (many.indexOf(v) >= 0 ? many.filter(function (x) { return x !== v; }) : many.concat([v])).join(',');
    else o[f] = String(r.q.get(f) || '') === v ? '' : v;
    setQ(o, focus);
  };
  var main = V.$('.lib-main', view);
  main.onclick = function (e) {
    var b = e.target.closest('[data-f], [data-unf], [data-clear-f], [data-without]');
    if (!b) return;
    var f = b.getAttribute('data-f'), u = b.getAttribute('data-unf'), w = b.getAttribute('data-without');
    if (f) choose(f, b.getAttribute('data-v'), '.lib-f [data-f="' + f + '"][data-v="' + b.getAttribute('data-v').replace(/["\\]/g, '\\$&') + '"]');
    else if (u) { if (u === 'source') setQ({ source: '' }, '.lib-on button, [data-addf]'); else choose(u, b.getAttribute('data-v'), '.lib-on button, [data-addf]'); }
    else if (w) { var o = {}; o[w] = ''; setQ(o, '.lib .card'); }
    else setQ({ genre: '', dec: '', rmin: '', len: '', nw: '', source: '' }, '[data-addf]');
  };
  // (Back on a remote, or Escape: the panel closes, and not the page.)
  main.addEventListener('keydown', function (e) {
    if (!e.target.closest('.lib-f') || e.target.tagName === 'SELECT' && e.key === 'Escape') return;
    if (e.key === 'Escape' || e.key === 'Esc' || e.key === 'GoBack' || e.key === 'BrowserBack' || e.keyCode === 10009 || e.keyCode === 461) { e.preventDefault(); e.stopPropagation(); openPanel(false); }
  });
  Object.keys(keep.lines || {}).forEach(function (k) { var l = V.$('.lib-f [data-line="' + k + '"]', view); if (l) l.scrollLeft = keep.lines[k]; });
  var strip = V.$('.lib-chips', view), cur = strip && V.$('.on', strip);
  if (cur && cur.offsetLeft + cur.offsetWidth > strip.offsetLeft + strip.clientWidth - 24) strip.scrollLeft = cur.offsetLeft - strip.offsetLeft - Math.max(2, Math.min(34, (strip.clientWidth - cur.offsetWidth) / 2)); // (the one chosen in sight)
  if (strip && V.rowDrag) V.rowDrag(strip);
  if (keep.focus) { var fe = V.$$(keep.focus, view)[0]; if (fe) fe.focus({ preventScroll: true }); }
  var pin = V.$('[data-pin-g]', view);
  if (pin) pin.onclick = function () { var id = type + '|' + g; if (S.data.home.pinned.indexOf(id) < 0) { S.data.home.pinned.push(id); V.saveHome(); } V.toast(V.t('Pinned to your home page')); };
  if (!source && !all.length) { V.$('.grid-host', view).innerHTML = V.empty(V.t('No {title} yet', { title: title.toLowerCase() }), V.t('None of the lists have any, or your language settings hide them.'), '<div class="btn-row empty-acts"><a class="btn" href="#/settings">' + V.t('Language settings') + '</a></div>'); return; }
  if (landing) { landingRows(V.$('.grid-host', view), type, noun, mine, groups, hrefG, allHref, hidden, taste); return; }
  // Nothing left: which of the filters to take off, and what there would be then.
  var none = '';
  if (!items.length && filtered) {
    none = '<h2>' + V.t('Nothing matches.') + '</h2><div class="btn-row empty-acts">' + Object.keys(TESTS).map(function (k) {
      var n = TESTS[k] ? pass(k === 'genre' ? whole : inCat, k).length : 0;
      return n ? '<button type="button" class="btn" data-without="' + k + '">' + V.t('Without “{filter}”: {n}', { filter: V.esc(on.filter(function (c) { return c[0] === k; }).map(function (c) { return c[2]; }).join(', ')), n: num(n) }) + '</button>' : '';
    }).join('') + '<button type="button" class="btn" data-clear-f>' + V.t('Clear filters') + '</button></div>';
  }
  var grid = V.grid(V.$('.grid-host', view), items, { empty: none || (mineCur ? mineCur.empty : V.t('Nothing matches.')), cardOpts: subFor(minR && sortBy !== 'imdb' && sortBy !== 'rt' && sortBy !== 'new' ? 'rating' : sortBy, type) });
  V.barOnWayUp(V.$('.lib-bar', view));
  if (az && grid) letters(V.$('.lib-az', view), grid, items, sortBy === 'za');
}
// The 90 best of each row on the page of rows, worked out once for each catalogue: a category's, what's new, the best rated.
var bestOf = function (type, key, list, val, first) {
  return V.browseMemo('top|' + type + '|' + key, function () {
    var l = first ? list.filter(first) : list;
    if (first && l.length < 60) l = list;
    return onceEach(V.topN([l], 90, val));
  });
};
var allOf = function (type) { return type === 'movie' ? S.movies : S.shows; };
var BEST = {
  cat: function (type, x) { return bestOf(type, x.name, x.items, function (y) { return V.suggestScore(y, x.name); }, function (y) { return y.fm >= 27; }); },
  new: function (type) {
    var last = V.browseMemo('last|' + type, function () { var l = 0; allOf(type).forEach(function (x) { if (x.ad > l) l = x.ad; }); return l; });
    return bestOf(type, 'new', allOf(type), function (x) { return x.ad ? Math.max(0.01, V.suggestScore(x) - (last - x.ad) / 86400 * 1.2) : 0; }, function (x) { return x.ad > last - 864e3; });
  },
  rated: function (type) { return bestOf(type, 'rated', allOf(type), ratedVal, function (x) { return x.r >= 7 && x.fm >= 27; }); },
};
var inSeason = function () { return ((V.smart && V.smart.on() && V.smart.season()) || []).slice(0, 2); };
var catsOf = function (taste, by) { return [taste.genre[0], taste.net[0], taste.genre[1], by['v:rel'], taste.genre[2], taste.net[1]]; };
// (3.2.0: got ready in quiet moments once the catalogue is in, a row at a time and nothing within two seconds of a press: the
// first opening of Movies or Series went through every title for each row, up to a fifth of a second on a slow TV.)
var rowsT = 0;
function rowsAhead() {
  clearTimeout(rowsT);
  rowsT = setTimeout(function () {
    if (!S.profile || !S.data || !S.movies || S.movies.length + S.shows.length < 3000 || (V.kidMode && V.kidMode())) return;
    var busy = function () { return S.catalogLoading || Date.now() - (V.pressedAt || 0) < 2000 || (V.watch && V.watch.it && !V.watch.mini); };
    if (busy()) return rowsAhead();
    var stamp = S.catalogStamp, todo = [];
    ['movie', 'show'].forEach(function (type) {
      todo.push(function () {
        var groups = V.groupList(type), by = {}, taste = tasteOf(type, groups);
        groups.forEach(function (x) { by[x.name] = x; });
        inSeason().map(function (h) { return by[h]; }).concat(catsOf(taste, by)).forEach(function (x) { if (x) todo.push(function () { BEST.cat(type, x); }); });
      }, function () { BEST.new(type); }, function () { BEST.rated(type); });
    });
    var step = function () {
      if (stamp !== S.catalogStamp || !todo.length) return; // (another catalogue: 'catalog' has begun this again)
      if (busy()) return rowsAhead();
      todo.shift()();
      V.idle(step);
    };
    V.idle(step);
  }, 3500);
}
if (V.on) V.on('catalog', rowsAhead);
/**
 * Movies and Series open on rows (2.9): what you're in the middle of, picks for you, what's new here, what's popular,
 * then the genres and services this profile watches most — each with "See all" (its full grid). Rows with nothing in them
 * aren't there. (3.2.0: the best known of each first — they were in the catalogue's order, whatever came last — a title in
 * one row only, and nothing already seen. On a phone three whole posters across, not two and a half to scroll sideways.)
 */
function landingRows(host, type, noun, mine, groups, hrefG, allHref, hidden, taste) {
  var out = [], used = {}, late = false, sub = type === 'show' ? subFor('', type) : null, prog = (S.data || {}).progress || {}, all = type === 'movie' ? S.movies : S.shows;
  var phone = !V.tvMode && window.innerWidth <= 760;
  var ok = function (x) { return x && !hidden.has(x.k); };
  var fresh = function (x) { return ok(x) && !used[x.k] && !(prog[x.k] && prog[x.k].w); };
  // lines: how many of three posters on a phone.
  var add = function (id, name, items, more, lines, min) {
    if (items.length < (min || 1) || (out.length >= 12 && !late)) return;
    items.slice(0, phone ? lines * 3 : 9).forEach(function (x) { used[(x.it || x).k] = 1; });
    out.push({ id: id, title: name, items: items, more: more, lines: lines });
  };
  // (Worked out once for each catalogue, the few of them anybody will see: of 50,000 films first those most people know,
  // and all of them only when that's not enough. What this profile has seen is taken out after.)
  var top = function (list) { return list.filter(fresh).slice(0, 40); };
  var by = {}; groups.forEach(function (x) { by[x.name] = x; });
  var cat = function (x) { if (x) todo.push(function () { add(x.name, x.label, top(BEST.cat(type, x)), hrefG(x.name), 1, 6); }); };
  var own = {}, todo = []; mine.forEach(function (x) { own[x.v] = x; });
  todo.push(function () {
    // (Continue watching: which episode, or how much is left.)
    var where = {}; V.continueWatching().forEach(function (c) { var it = c.it, sh = it && it.t === 'episode' ? V.showOf(it) : null, p = it && prog[it.k]; if (sh && !where[sh.k]) where[sh.k] = V.epLabel(it); else if (it && p && p.d) where[it.k] = V.fmtLeft(p.d - p.p); });
    add('cw', own.__cw.l, own.__cw.items().filter(ok).map(function (x) { return where[x.k] ? { it: x, opts: { sub: where[x.k] } } : x; }), hrefG('__cw'), 1);
  });
  var recs = function () { add('recs', own.__recs.l, own.__recs.items().filter(fresh), hrefG('__recs'), 2); };
  if (S.recs) todo.push(recs);
  // (New here: of the last ten days, what people know first — a day counts for a little: a day's fifty unknown films hid
  // the one everybody was waiting for. "See all" has them day by day.)
  todo.push(function () { add('new', V.t('New here'), top(BEST.new(type)), allHref + '&sort=new', 2); });
  inSeason().forEach(function (h) { cat(by[h]); });
  var trend = function () { add('tr:week', V.smart.label('tr:week', type), onceEach(V.groupItems(type, 'tr:week').filter(fresh)).slice(0, 40), hrefG('tr:week'), 1, 6); };
  if (by['tr:week']) todo.push(trend);
  // (What a row above has — what you're in the middle of, mostly — isn't at the front of this one as well, as on Home.)
  todo.push(function () { var l = own.__list.items().filter(ok); add('list', own.__list.l, l.filter(function (x) { return !used[x.k]; }).concat(l.filter(function (x) { return used[x.k]; })), hrefG('__list'), 1); });
  catsOf(taste, by).forEach(cat);
  todo.push(function () { add('top', V.t('Best rated'), top(BEST.rated(type)), allHref + '&sort=rating', 1, 6); });
  host.innerHTML = '<div class="rows lib-rows"></div><div class="lib-allbtn"><a class="btn" href="' + allHref + '">' + V.icon('stack') + ' ' + V.t('All {noun}', { noun: noun }) + '</a></div>';
  var rows = V.$('.rows', host);
  var show = function (o, before) {
    var see = '<a class="row-more" href="' + o.more + '">' + V.t('See all') + ' ' + V.icon('next') + '</a>', el;
    if (phone) {
      el = document.createElement('section');
      el.className = 'sr-grid lib-sec'; el.setAttribute('data-row', 'lib-' + o.id); el.setAttribute('aria-label', o.title);
      el.innerHTML = '<div class="row-h"><h2><a href="' + o.more + '">' + V.esc(o.title) + '</a></h2>' + see + '</div><div class="grid poster" data-list>' + o.items.slice(0, o.lines * 3).map(function (x) { return V.card(x.it || x, x.opts || (sub && sub(x))); }).join('') + '</div>';
    } else el = V.row({ id: 'lib-' + o.id, title: o.title, items: sub ? o.items.map(function (x) { return x.it ? x : { it: x, opts: sub(x) }; }) : o.items, more: o.more, extra: V.tvMode ? '' : see }); // (a TV: it's the last thing in the row)
    if (el) rows.insertBefore(el, before || null);
  };
  // The first three at once, the rest a moment later, one at a time: a TV was held up for seconds by a dozen of them.
  // (All at once when the page is put back where it was, further down.)
  var whole = window.scrollY > 0 || (V.router.scroll || {})['#/' + (type === 'movie' ? 'movies' : 'series')] > 0, i = 0;
  var step = function () {
    if (i && !document.contains(rows)) return;
    while (i < todo.length) {
      var n = out.length;
      todo[i++]();
      if (out.length > n) { show(out[n]); if (out.length >= 3 && !whole) { setTimeout(step, 20); return; } }
    }
    if (!rows.children.length) rows.innerHTML = V.empty(V.t('Nothing here yet'), V.t('No {noun} are in the lists yet.', { noun: noun }));
  };
  step();
  // (Opened first thing, before the picks for this profile are worked out and TMDB's charts are here: they come in below
  // what's on the screen, where nobody's finger is on its way to a poster. The next time they're in their own places.)
  var later = function (make) {
    if (!document.contains(rows)) return;
    var n = out.length, below = null;
    late = true; make(); late = false;
    if (out.length === n) return;
    V.$$('section', rows).some(function (x) { if (x.getBoundingClientRect().top > window.innerHeight) below = x; return !!below; });
    show(out[n], below);
  };
  if (!S.recs && V.loadRecs) V.loadRecs().then(function () { if (S.recs) later(recs); });
  if (!by['tr:week'] && V.smart && V.smart.on() && V.smart.cfg && V.smart.def('tr:week')) V.smart.loadTrend().then(function () { later(trend); });
}
V.route('movies', function (view, r) { vodPage(view, r, 'movie', V.t('Movies')); });
V.route('series', function (view, r) { vodPage(view, r, 'show', V.t('Series')); });

// ---------------------------------------------------------------- Live TV & radio
function channelsPage(view, r, type) {
  var all = type === 'radio' ? S.radio : S.live;
  // (An empty ?g= is "All channels" picked here: with Live TV set to open on Favourites, say, the start group used to
  // win, and All channels couldn't be reached.)
  var g = r.q.has('g') ? r.q.get('g') || '' : (type === 'live' ? V.startGroup('live', V.ls.get('livegroup.' + type)) : V.ls.get('livegroup.' + type)) || '';
  var favs = V.favChannels(type);
  var recent = V.recentChannels().filter(function (c) { return c.t === type; });
  // "For you" (3.2.0: livehome.js): with only a handful of channels, the list of them says as much.
  if (g === '__home' && (type !== 'live' || all.length < 24)) g = '';
  var home = g === '__home';
  var list = home ? [] : g === '__fav' ? favs : g === '__recent' ? recent : g ? V.channelsFor(g, type) : all;
  // In the order chosen (Suggested: yours, then the ones people know; By number; A–Z). Your own lists are in yours.
  var ordered = !home && type === 'live' && g !== '__fav' && g !== '__recent' && g.indexOf('__my:') !== 0;
  if (ordered) list = V.chanOrder(list, { g: g });
  // (Local channels: your city's, once it's chosen.)
  var locals = type === 'live' && g === 'g:local' && V.localAreas && V.localAreas().length > 1, area = locals ? V.localArea() : null;
  if (area) list = V.chanOrder(area.items, { g: g });
  // Pay-per-view channels with nothing on ("No event streaming now") or a finished event: hidden unless asked for.
  // (The admin can have them shown always: Admin → TV guides → Event channels.)
  var hideByAdmin = S.settings.hideEmptyEvents !== false;
  var showEmpty = !hideByAdmin || V.ls.get('showEmptyEvents', false);
  // (Only the ones the toggle would hide are counted: favourites are always shown, so on Favourites — or for a
  // favourite elsewhere — "Show N with nothing on" would offer channels that are already there.)
  var hideable = function (c) { return V.eventEmpty(c) && !V.inList('favs', c.k); };
  var emptyN = hideByAdmin && g !== '__fav' ? list.filter(hideable).length : 0;
  if (!showEmpty && g !== '__fav') list = list.filter(function (c) { return !hideable(c); });
  // (2.9: the guide is in the top bar on every device, so no button for it here; the rest — On later, recordings, your
  // lists, multiview, radio — are one "More" menu.)
  var moreItems = [];
  if (type === 'live') { moreItems.push({ label: V.t('On later'), icon: 'bell', href: '#/onlater' }); if (!V.areaOff('follow')) moreItems.push({ label: V.t('Teams you follow'), icon: 'star', href: '#/follow' }); if (V.dvr && V.dvr.visible()) moreItems.push({ label: V.t('Recordings'), icon: 'rec', href: '#/recordings' }); }
  moreItems.push({ label: V.t('Your lists'), icon: 'list', href: '#/mychannels' });
  if (type === 'live' && V.multiview && all.length > 1) moreItems.push({ label: V.t('Multiview'), icon: 'grid', href: '#/multiview' });
  if (type === 'live' && S.radio.length) moreItems.push({ label: V.t('Radio'), icon: 'radio', href: '#/radio' });
  if (type === 'radio' && S.live.length) { moreItems.push({ label: V.t('Live TV'), icon: 'tv', href: '#/live' }); moreItems.push({ label: V.t('TV guide'), icon: 'clock', href: '#/guide' }); }
  // (3.2.0: of each kind of group the first few — the networks people know best — and the rest behind "All 64". They
  // are all in "All groups" on a phone, and in the search there.)
  var KIND_N = { genre: 12, net: 8, sport: 6, country: 4 };
  // (quick: the ones a phone shows as chips beside "All groups".)
  var quick = { __home: 1, '': 1, __fav: 1, 'g:news': 1, 'g:sports': 1, 'g:movies': 1, 'g:kids': 1 };
  var grpRow = function (x) { return '<button class="grp' + (x.v === g ? ' on' : '') + (quick[x.v] || (type === 'radio' && x.v.indexOf('__') === 0) ? ' quick' : '') + '" data-g="' + V.esc(x.v) + '"' + (x.v === g ? ' aria-current="true"' : '') + '><span class="truncate">' + V.esc(x.l) + '</span><small>' + (typeof x.n === 'number' ? x.n.toLocaleString(V.locale) : '') + '</small></button>'; };
  var groups = V.channelGroups(type, { home: type === 'live' && all.length >= 24 });
  var railHtml = function (whole) {
    var html = '', kind = '', n = 0, left = 0, total = {};
    var open = V.ls.get('liveOpen', {}) || {};
    groups.forEach(function (x) { if (!x.head && x.kind) total[x.kind] = (total[x.kind] || 0) + 1; });
    var close = function () { if (left > 0) html += '<button class="grp grp-all" data-gall="' + V.esc(kind) + '"><span>' + V.t('All {count}', { count: total[kind] }) + '</span></button>'; left = 0; };
    groups.forEach(function (x) {
      if (x.head) { close(); kind = x.kind; n = 0; html += '<div class="grp-h">' + V.esc(x.head) + '</div>'; return; }
      var most = !whole && !open[x.kind] && KIND_N[x.kind];
      n++;
      if (most && total[x.kind] > most + 2 && n > most && x.v !== g) { left++; return; }
      html += grpRow(x);
    });
    close();
    return html;
  };
  var grpHtml = railHtml(true);
  view.innerHTML = V.pageHead(type === 'radio' ? V.t('Radio') : V.t('Live TV'), '<div class="page-tools live-tools"><input class="input" type="search" data-filter placeholder="' + V.t('Find a channel or number') + '" aria-label="' + V.t('Find a channel') + '"><span class="pt-links">' +
    '<button class="btn" data-live-more aria-haspopup="menu" aria-label="' + V.t('More') + '">' + V.icon('dots') + '<span> ' + V.t('More') + '</span></button></span></div>') +
    '<div class="live-layout' + (home ? ' lh-on' : '') + '"><nav class="groups" aria-label="' + V.t('Channel groups') + '">' + railHtml(false) +
    // (A phone: the first few as chips, then every group in a list of its own.)
    '<button class="grp live-catbtn" data-live-cats aria-haspopup="dialog">' + V.icon('stack') + '<span>' + V.t('All groups') + '</span></button>' +
    '</nav><div class="ch-col">' + (home ? '<div class="lh-host"></div>' : (ordered || emptyN ? '<div class="ch-tools">' + (ordered ? '<label class="lib-sort"><span aria-hidden="true">' + V.t('Order') + '</span><select class="input" data-csort aria-label="' + V.t('Order') + '">' + V.CHAN_SORTS.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === V.chanSort() ? ' selected' : '') + '>' + V.esc(o[1]) + '</option>'; }).join('') + '</select></label>' : '') + (locals ? '<button class="btn sm" data-area-pick aria-haspopup="dialog">' + V.esc(area ? area.n : V.t('Choose your city')) + '</button>' : '') + (emptyN ? '<label class="check small ev-toggle"><input type="checkbox" data-empty-ev' + (showEmpty ? ' checked' : '') + '><span>' + V.t('Show {count} with nothing on', { count: V.plural(emptyN, 'event channel') }) + '</span></label>' : '') + '</div>' : '')) + '<div class="ch-list' + (ordered && V.chanSort() !== 'num' ? ' no-nums' : '') + '" data-list' + (home ? ' hidden' : '') + '></div></div>' +
    '<aside class="ch-info" aria-live="polite" hidden></aside></div>';
  V.$('[data-live-more]', view).onclick = function (e) { V.menu(e.currentTarget, moreItems.map(function (m) { return { label: m.label, icon: m.icon, fn: function () { V.router.go(m.href); } }; })); };
  var box = V.$('.ch-list', view);
  var et = V.$('[data-empty-ev]', view);
  var cs = V.$('[data-csort]', view);
  var ap = V.$('[data-area-pick]', view);
  if (ap) ap.onclick = function () { V.chooseArea(function () { V.router.refresh(); }); };
  if (cs) cs.onchange = function () { V.setPref('chanSort', cs.value); V.router.refresh(); };
  if (et) et.onchange = function () { V.ls.set('showEmptyEvents', et.checked); V.router.refresh(); };
  var curIo = null;
  var render = function (items) {
    box._items = items;
    var st = { from: 0, n: 0 };
    box.innerHTML = '';
    var html = function (a, b) { var h = ''; for (; a < b; a++) h += V.channelRow(items[a]); return h; };
    var more = function () {
      var end = Math.min(items.length, st.n + (st.n ? 80 : 40));
      box.insertAdjacentHTML('beforeend', html(st.n, end));
      st.n = end;
    };
    more();
    if (!items.length) box.innerHTML = V.empty(g === '__fav' ? V.t('No favourites yet') : V.t('No channels here'), g === '__fav' ? V.t('Use the heart on a channel to add it.') : g.indexOf('__my:') === 0 ? V.t('Add channels to this list in “Your lists”.') : '', '', g === '__fav' ? 'heart' : '');
    box.onscroll = null;
    var io = new IntersectionObserver(function (es) { if (es[es.length - 1].isIntersecting && st.n < items.length) { more(); io.disconnect(); var last = box.lastElementChild; if (last) io.observe(last); } }, { rootMargin: '800px' });
    if (box.lastElementChild && st.n < items.length) io.observe(box.lastElementChild);
    if (curIo) curIo.disconnect();
    curIo = io;
    // (Drawn down to channel i: Back to the list, or the list drawn again, where it was — V.router.)
    box._upTo = function (i) {
      while (st.n <= i && st.n < items.length) more();
      io.disconnect();
      if (st.n < items.length && box.lastElementChild) io.observe(box.lastElementChild);
    };
    V.farList(box, st, { len: items.length, html: html, more: more });
  };
  if (!home) render(list);
  var front = home ? V.liveHome(V.$('.lh-host', view)) : null;
  var pickG = function (v) { V.ls.set('livegroup.' + type, v); V.router.go('#/' + r.name + '?g=' + encodeURIComponent(v), true); };
  V.$('.groups', view).addEventListener('click', function (e) {
    var b = e.target.closest('[data-g]'), all1 = e.target.closest('[data-gall]');
    if (b) { pickG(b.dataset.g); return; }
    if (!all1) return;
    // (All of that kind, from here on: the rail drawn again in place, the focus on the first that wasn't there.)
    var k = all1.dataset.gall, open = V.ls.get('liveOpen', {}) || {}, nav = e.currentTarget, first = all1.previousElementSibling, at = nav.scrollTop;
    open[k] = 1; V.ls.set('liveOpen', open);
    var tmp = document.createElement('div'), v0 = first && first.dataset.g; tmp.innerHTML = railHtml(false);
    V.$$('.grp:not(.live-catbtn), .grp-h', nav).forEach(function (el) { nav.removeChild(el); });
    var cat = V.$('.live-catbtn', nav);
    while (tmp.firstChild) nav.insertBefore(tmp.firstChild, cat);
    nav.scrollTop = at;
    var f = V.$$('.grp', nav).filter(function (x) { return x.dataset.g === v0; })[0];
    f = f && f.nextElementSibling; if (f) f.focus({ preventScroll: true });
  });
  // (A phone: the chip that's chosen is on the screen, not off to the right.)
  var nav0 = V.$('.groups', view), on0 = V.$('.grp.on', view);
  if (on0 && nav0 && nav0.scrollWidth > nav0.clientWidth + 1) nav0.scrollLeft = Math.max(0, on0.offsetLeft - nav0.offsetLeft - (nav0.clientWidth - on0.offsetWidth) / 2);
  // (A remote: into the groups at the one chosen, not at whichever is on the same line.)
  if (V.tvMode) V.$('.groups', view).addEventListener('focusin', function (e) {
    var nav = e.currentTarget, on = V.$('.grp.on', nav);
    // (A moment later: tv.js looks whether what it chose took the focus, and would try the next.)
    if (on && e.target !== on && e.relatedTarget && !nav.contains(e.relatedTarget)) setTimeout(function () { if (nav.contains(document.activeElement)) on.focus(); }, 0);
  });
  V.$('[data-live-cats]', view).onclick = function () {
    V.dialog({ title: V.t('Channel groups'), cls: 'lib-sheet live-sheet', body: '<label class="lib-find">' + V.icon('search') + '<input type="search" class="input" data-gfind placeholder="' + V.t('Find a group') + '" aria-label="' + V.t('Find a group') + '"></label><div class="lib-list">' + grpHtml + '</div>',
      onOpen: function (d) {
        d.addEventListener('click', function (e) { var b = e.target.closest('[data-g]'); if (b) { d.close(); pickG(b.dataset.g); } });
        var inp = V.$('[data-gfind]', d);
        inp.addEventListener('input', function () { var q = inp.value.trim().toLowerCase(); V.$$('.grp', d).forEach(function (b) { b.hidden = !!q && b.textContent.toLowerCase().indexOf(q) < 0; }); V.$$('.grp-h', d).forEach(function (h) { h.hidden = !!q; }); });
        var on = V.$('.grp.on', d); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'center' });
      } });
  };
  V.$('[data-filter]', view).addEventListener('input', V.debounce(function (e) {
    var q = e.target.value.trim();
    // (Every group is searched, but event channels with nothing on stay hidden here too, as in the list.)
    // (On "For you" the list of what's found stands in its place while something is typed.)
    if (home) { box.hidden = !q; V.$('.lh-host', view).hidden = !!q; }
    if (!home || q) render(q ? V.search.find(q, { types: [type], limit: 500 }).filter(function (c) { return showEmpty || !hideable(c); }) : list);
  }, 150));
  box.addEventListener('click', function (e) {
    var fav = e.target.closest('[data-fav]');
    if (fav) { e.preventDefault(); e.stopPropagation(); V.toggle('favs', fav.dataset.fav).then(function (on) { fav.innerHTML = V.icon(on ? 'heartf' : 'heart'); fav.setAttribute('aria-pressed', on); }); return; }
    var row = e.target.closest('[data-k]');
    if (row) { e.preventDefault(); V.play(V.entry(row.dataset.k), { list: box._items }); }
  });
  // Every half minute: the progress bars move on, and a channel whose programme has changed shows the new one.
  var tick = setInterval(function () {
    V.$$('.chr', box).forEach(function (el) {
      var it = V.entry(el.dataset.k); var nn = V.epg.nowNext(it);
      var ns = nn.now ? nn.now.s : 0;
      if (el._ns !== undefined && el._ns !== ns && it && document.activeElement !== el && !el.contains(document.activeElement)) { var tmp = document.createElement('div'); tmp.innerHTML = V.channelRow(it); var fresh = tmp.firstElementChild; if (fresh) { fresh._ns = ns; var wasLast = el === box.lastElementChild; el.parentNode.replaceChild(fresh, el); if (wasLast && curIo) { curIo.unobserve(el); curIo.observe(fresh); } } return; } // (the last row is the one watched to load more: watch its replacement, or the list stops growing)
      el._ns = ns;
      var b = V.$('.bar i', el); if (b && nn.now) b.style.width = V.clamp((Date.now() - nn.now.s) / (nn.now.e - nn.now.s), 0, 1) * 100 + '%';
      var lf = V.$('.chr-left', el); if (lf && nn.now) lf.textContent = V.fmtLeft((nn.now.e - Date.now()) / 1000);
    });
  }, 30000);
  // On a wide screen (1400 px and up), the channel under the pointer or the remote is told about on the right: what's
  // on, how long is left, what's next, and its buttons. (A moment after it's reached, so moving down a list is calm.)
  var info = V.$('.ch-info', view), infoK = '', infoT = null;
  var showInfo = function (k) {
    if (!info || k === infoK || !window.matchMedia || !matchMedia('(min-width: 1400px)').matches) return;
    infoK = k;
    clearTimeout(infoT);
    infoT = setTimeout(function () { var c = V.entry(k); if (c && info.isConnected) { info.innerHTML = V.channelInfo(c); info.setAttribute('data-k', c.k); info.hidden = false; } }, 180);
  };
  box.addEventListener('focusin', function (e) { var row = e.target.closest('.chr'); if (row) { showInfo(row.dataset.k); box._near(row); } });
  box.addEventListener('mouseover', function (e) { var row = e.target.closest('.chr'); if (row) showInfo(row.dataset.k); });
  if (info) {
    info.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ci]'); if (!b) return;
      var c = V.entry(infoK); if (!c) return;
      if (b.dataset.ci === 'play') V.play(c, { list: box._items });
      else if (b.dataset.ci === 'fav') V.toggle('favs', c.k).then(function (on) { var had = info.contains(document.activeElement); info.innerHTML = V.channelInfo(c); var hb = had && V.$('[data-ci=fav]', info); if (hb) hb.focus({ preventScroll: true }); /* (3.0.10: drawn again, it lost the remote) */ var row = V.$('.chr[data-k="' + c.k.replace(/"/g, '\\"') + '"] [data-fav]', box); if (row) { row.innerHTML = V.icon(on ? 'heartf' : 'heart'); row.setAttribute('aria-pressed', on); } });
    });
    var firstRow = V.$('.chr', box); if (firstRow) showInfo(firstRow.dataset.k);
  }
  V.pageCleanup = function () { clearInterval(tick); clearTimeout(infoT); if (curIo) curIo.disconnect(); if (front) front.stop(); };
  // (A TV: the remote starts on the first of your channels, one press from watching it.)
  var again = V.router.again; // (drawn again while the remote is in the bar: it stays there)
  if (home && V.tvMode) setTimeout(function () { var a = document.activeElement, f = V.$('.lh-c', view); if (f && (!a || a === document.body || a.id === 'view' || (!again && a.closest && a.closest('#topbar')))) f.focus({ preventScroll: true }); }, 0);
}
/** The Live TV page's panel about one channel (wide screens): now, time left, next, and Watch / Favourite / its page. */
V.channelInfo = function (c) {
  var nn = V.epg.nowNext(c), now = nn.now && !nn.now.ph ? nn.now : null, next = nn.next && !nn.next.ph ? nn.next : null;
  var pct = now ? V.clamp((Date.now() - now.s) / (now.e - now.s), 0, 1) : 0, fav = V.inList('favs', c.k);
  return '<div class="ci-head">' + V.art(c.i, c.n, 'art ci-logo') + '<div class="ci-ch"><b>' + V.esc(c.n) + '</b><small class="dim">' + V.esc([c.no ? V.t('Channel {no}', { no: c.no }) : '', c.g].filter(Boolean).join(' · ')) + '</small></div></div>' +
    (now ? '<div class="ci-kick">' + V.t('On now') + '</div><h3 class="ci-t">' + V.esc(now.t) + '</h3><div class="ci-time dim num">' + V.fmtClock(now.s) + '–' + V.fmtClock(now.e) + ' · ' + V.esc(V.fmtLeft((now.e - Date.now()) / 1000)) + '</div><div class="bar ci-bar"><i style="width:' + pct * 100 + '%"></i></div>' + (now.d ? '<p class="ci-d clamp3">' + V.esc(now.d) + '</p>' : '')
      : '<div class="ci-kick">' + V.t('On now') + '</div><p class="dim">' + V.t('No information about what’s on.') + '</p>') +
    (next ? '<div class="ci-next"><span class="chr-nl">' + V.t('Next') + '</span> <span class="num">' + V.fmtClock(next.s) + '</span> ' + V.esc(next.t) + '</div>' : '') +
    '<div class="ci-acts"><button class="btn primary" data-ci="play">' + V.icon('play') + ' ' + (c.t === 'radio' ? V.t('Listen') : V.t('Watch')) + '</button><button class="btn" data-ci="fav" aria-pressed="' + fav + '">' + V.icon(fav ? 'heartf' : 'heart') + (fav ? ' ' + V.t('Favourite') : ' ' + V.t('Add to favourites')) + '</button><a class="btn" href="#/channel/' + encodeURIComponent(c.k) + '">' + V.icon('clock') + ' ' + V.t('Its programmes') + '</a></div>';
};
/** An event channel with nothing on: its name says so, or its event (from its name) is over and nothing follows. */
V.eventEmpty = function (c) {
  if (c.es === 'none' || c.es === 'ended') return true;
  if (!c.evc || !c.E) return false;
  var nn = V.epg.nowNext(c);
  return !nn.now && !nn.next && V.epg.earlier(c).length > 0;
};
/** The series a provider's "24/7" channel shows all day, when its name says so beyond doubt (lib/allday.js) and this profile has it, or null. (3.4.0) */
V.allDay = function (c) { var it = c && c.sr ? V.entry(c.sr) : null; return it && it.t === 'show' ? it : null; };
/** And the other way: the channel a series is on all day, of several the one that would be picked first — none that's locked. */
V.allDayOn = (function () {
  var of = null, by = {};
  return function (it) {
    if (!it || it.t !== 'show' || it.src) return null;
    if (of !== S.live) { of = S.live; by = {}; of.forEach(function (c) { if (c.sr) (by[c.sr] = by[c.sr] || []).push(c); }); }
    var rank = function (c) { return (V.inList('favs', c.k) ? 100 : 0) + (V.chanRank ? V.chanRank(c) : 0) - (S.down && S.down[c.k] ? 200 : 0); };
    return (by[it.k] || []).filter(function (c) { return !c.lk || V.parental.open(c); }).map(function (c) { return { c: c, r: rank(c) }; }).sort(function (a, b) { return b.r - a.r || (a.c.no || 1e9) - (b.c.no || 1e9); }).map(function (x) { return x.c; })[0] || null;
  };
})();
V.allDayLine = function (c) { var it = V.allDay(c); return it ? [it.n + (it.y ? ' (' + it.y + ')' : '')].concat((it.gn || []).slice(0, 2).map(function (g) { return V.tm(g); })).join(' · ') : ''; };
V.channelRow = function (c) {
  var nn = V.epg.nowNext(c);
  var pct = nn.now ? V.clamp((Date.now() - nn.now.s) / (nn.now.e - nn.now.s), 0, 1) : 0;
  var playing = V.watch && V.watch.it && (V.watch.it.k === c.k || V.watch.it.catchupOf === c.k);
  var fav = V.inList('favs', c.k);
  return '<a class="chr' + (playing ? ' on' : '') + '" href="#/channel/' + encodeURIComponent(c.k) + '" data-k="' + V.esc(c.k) + '" aria-label="' + V.esc((c.no ? V.t('Channel {no},', { no: c.no }) + ' ' : '') + c.n + (V.isDown && V.isDown(c.k) ? ' ' + V.t('(may be down)') : '') + (nn.now ? V.t(', now: {t}', { t: nn.now.t }) : '')) + '">' +
    '<span class="chr-no num">' + (c.no || '') + '</span>' + V.art(c.i, c.n, 'art chr-logo') +
    '<span class="chr-main"><span class="dn-row"><span class="chr-name truncate">' + V.esc(c.n) + (c.cu ? ' ' + V.icon('archive', 'tiny') : '') + '</span>' + (V.downMark ? V.downMark(c) : '') + '</span>' +
    (c.lk && !V.parental.open(c) ? '<span class="chr-now dim truncate">' + V.icon('lock', 'tiny') + ' ' + V.t('Locked') + '</span>' : nn.now && nn.now.ph ? '<span class="chr-now dim truncate">' + (V.esc(V.allDayLine(c)) || V.t('No information')) + '</span>' : nn.now ? '<span class="chr-now truncate">' + V.esc(nn.now.t) + '</span><span class="chr-prog"><span class="bar"><i style="width:' + pct * 100 + '%"></i></span><span class="chr-left dim num">' + V.esc(V.fmtLeft((nn.now.e - Date.now()) / 1000)) + '</span></span>' : c.ev ? '<span class="chr-now truncate">' + V.eventLabel(c) + '</span>' : '<span class="chr-now dim truncate">' + V.esc(c.es === 'none' ? V.t('No event right now') : V.allDayLine(c) || c.g) + '</span>') + '</span>' +
    '<span class="chr-next dim truncate">' + (nn.next && !nn.next.ph ? '<span class="chr-nl">' + V.t('Next') + '</span> ' + V.fmtClock(nn.next.s) + ' ' + V.esc(nn.next.t) : '') + '</span>' +
    '<button class="icon-btn" data-fav="' + V.esc(c.k) + '" aria-pressed="' + fav + '" aria-label="' + V.t('Favourite') + '">' + V.icon(fav ? 'heartf' : 'heart') + '</button></a>';
};
/** A pay-per-view channel's event: "LIVE · Chelsea vs. Man Utd", "Ended · …". */
V.eventLabel = function (c) {
  var tag = c.es === 'live' && (!V.liveEvent || V.liveEvent(c)) ? '<b class="ev-live">' + V.t('Live</b> ·') + ' ' : c.es === 'ended' ? '<span class="dim">' + V.t('Ended ·') + '</span> ' : c.es === 'next' ? '<span class="dim">' + V.t('Next ·') + '</span> ' : '';
  return tag + V.esc(c.ev || '');
};
V.route('live', function (view, r) { channelsPage(view, r, 'live'); });
V.route('radio', function (view, r) { channelsPage(view, r, 'radio'); });

// ---------------------------------------------------------------- one channel
V.route('channel', function (view, r) {
  var c = V.entry(r.args[0]);
  if (!c || V._pastOf !== c.k) V._pastOf = ''; // (the earlier ones stay open for this channel: back from one of them)
  if (!c) { view.innerHTML = V.empty(V.t('Channel not found'), V.t('It may have been removed from the lists.'), '<div class="btn-row empty-acts"><a class="btn" href="#/live">' + V.t('All channels') + '</a></div>'); return; }
  var fav = V.inList('favs', c.k);
  var nn = V.epg.nowNext(c);
  var canCU = V.catchup.available(c);
  view.innerHTML = '<div class="ch-page"><header class="ch-head">' + V.art(c.i, c.n, 'art ch-big') + '<div><div class="dim">' + V.esc(V.catLabel ? V.catLabel(c) : c.g) + (c.no ? ' ' + V.t('· Channel {no}', { no: c.no }) : '') + (canCU ? ' ' + V.tn((c.cu && c.cu.days) || 7, '· {icon} Catch-up {x} day', '· {icon} Catch-up {x} days', { icon: V.icon('archive', 'tiny'), x: ((c.cu && c.cu.days) || 7) }) : '') + '</div><h1>' + V.esc(c.n) + '</h1>' + (V.isDown && V.isDown(c.k) ? '<p class="dn-note"><span class="dn-badge">' + V.icon('pulse', 'tiny') + ' ' + V.t('May be down') + '</span> ' + V.t('It hasn’t played the last few times anyone tried.') + '</p>' : '') +
    (nn.now && !nn.now.ph ? '<p><b>' + V.t('Now:') + '</b> ' + V.esc(nn.now.t) + ' <span class="dim">' + V.fmtClock(nn.now.s) + '–' + V.fmtClock(nn.now.e) + '</span></p>' : '') +
    '<div class="acts"><button class="btn primary lg" data-a="play">' + V.icon('play') + ' ' + V.t('Watch') + '</button>' + (canCU && nn.now ? '<button class="btn lg" data-a="start">' + V.icon('restart') + ' ' + V.t('Start over') + '</button>' : '') +
    '<button class="icon-btn lg" data-a="fav" aria-pressed="' + fav + '" aria-label="' + V.t('Favourite') + '">' + V.icon(fav ? 'heartf' : 'heart') + '</button><button class="icon-btn lg" data-a="mylist" aria-label="' + V.t('Add to one of your lists') + '">' + V.icon('list') + '</button>' + (V.areaOff('messages') ? '' : '<button class="icon-btn lg" data-a="share" aria-label="' + V.t('Send to someone') + '">' + V.icon('send') + '</button>') + (V.canParty() ? '<button class="icon-btn lg" data-a="party" aria-label="' + V.t('Watch together') + '">' + V.icon('party') + '</button>' : '') + '</div></div></header>' +
    '<div class="ch-sr"></div><div class="sched"><div class="spinner"></div></div></div>';
  var shown = V.allDay(c);
  if (shown) {
    var srBox = V.$('.ch-sr', view), line = [shown.y || '', (shown.gn || []).slice(0, 3).map(function (g) { return V.tm(g); }).join(', '), shown.r ? '★ ' + shown.r : ''].filter(Boolean).join(' · ');
    srBox.innerHTML = (V.tvMode ? '<span class="ch-sr-p">' : '<a class="ch-sr-p" href="' + V.hrefOf(shown) + '" tabindex="-1" aria-hidden="true">') + V.art(shown.i, shown.n, 'art') + (V.tvMode ? '</span>' : '</a>') + '<div><h2>' + V.t('{n}, all day', { n: V.esc(shown.n) }) + '</h2>' + (line ? '<p class="dim">' + V.esc(line) + '</p>' : '') + '<p data-plot></p><p class="dim small">' + V.t('This channel shows one episode after another. To choose one, or start at the beginning, open the series.') + '</p><a class="btn" href="' + V.hrefOf(shown) + '">' + V.icon('info') + ' ' + V.t('Open the series') + '</a></div>';
    V.api('/api/item/' + encodeURIComponent(shown.k)).then(function (d) { var p = V.$('[data-plot]', srBox); if (p && d) p.textContent = (d.item || d).plot || ''; }, function () {});
  }
  var acts = function (e) {
    var b = e.target.closest('[data-a]');
    if (!b) return;
    var a = b.dataset.a;
    if (a === 'play') V.play(c);
    else if (a === 'start') V.playCatchup(c, nn.now, 0);
    else if (a === 'fav') V.toggle('favs', c.k).then(function (on) { b.innerHTML = V.icon(on ? 'heartf' : 'heart'); b.setAttribute('aria-pressed', on); });
    else if (a === 'share') V.shareDialog(c);
    else if (a === 'mylist') V.addToChannelList(c, b);
    else if (a === 'party') V.party.startDialog(c);
  };
  view.addEventListener('click', acts);
  var sched = V.$('.sched', view);
  sched.addEventListener('click', function (e) { if (e.target.closest('[data-why]') && V.guideWhy) V.guideWhy(c); });
  if (!c.E && shown) { sched.innerHTML = ''; return; }
  if (!c.E) { sched.innerHTML = '<p class="dim">' + (c.es === 'none' ? V.t('No event right now.') : c.ev ? V.eventLabel(c) + ' ' + V.t('· the channel’s name doesn’t say when it starts.') : V.t('No guide information for this channel.') + ' <button class="link" data-why>' + V.t('Why?') + '</button>') + '</p>'; return; }
  var now = Date.now();
  var from = now - (canCU ? Math.min(7, (c.cu && c.cu.days) || 7) : 0.25) * 86400e3;
  var schedule = function () { V.epg.range([c.k], from, now + 3 * 86400e3).then(function (res) {
    var list = res[c.k] || [];
    // (Couldn't be had just now: say that, and try again — not "No guide information for this channel".)
    if (res.failed && !list.length) {
      sched.innerHTML = '<p class="dim">' + V.t('Can’t reach the server.') + ' <button class="btn sm" data-again>' + V.t('Try again') + '</button></p>';
      V.$('[data-again]', sched).onclick = function () { sched.innerHTML = '<div class="spinner"></div>'; schedule(); };
      return;
    }
    // (3.2.0: from what's on now. The week before it, for catch-up, is behind a button: the page opened in the middle of a
    // long list, with the channel's name and what the page is about off the screen above it.)
    var past = list.filter(function (p) { return p.e <= now; }), all = !past.length || V._pastOf === c.k;
    var days = {};
    (all ? list : list.slice(past.length)).forEach(function (p) { var d = V.fmtDay(p.s); (days[d] = days[d] || []).push(p); });
    sched.innerHTML = (all ? '' : '<button class="btn sm" data-past>' + V.icon(canCU ? 'archive' : 'clock') + ' ' + (canCU ? V.t('Earlier: catch-up') : V.t('Earlier today')) + '</button>') + Object.keys(days).map(function (d) {
      return '<h2>' + V.esc(d) + '</h2><ul class="progs">' + days[d].map(function (p) {
        var live = p.s <= now && p.e > now, past = p.e <= now;
        var cu = past && V.catchup.canPlay(c, p);
        var rem = V.hasReminder(c, p);
        return '<li class="prog' + (live ? ' now' : '') + (past ? ' past' : '') + '"><span class="pt num">' + V.fmtClock(p.s) + '</span><span class="pb"><b>' + V.esc(p.t) + '</b>' + (p.st ? ' <span class="dim">· ' + V.esc(p.st) + '</span>' : '') + (p.ep ? ' <span class="dim">' + V.esc(p.ep) + '</span>' : '') + (p.d ? '<small class="dim clamp2">' + V.esc(p.d) + '</small>' : '') + '</span>' +
          (live ? '<button class="btn sm primary" data-p="live">' + V.icon('play') + ' ' + V.t('Watch') + '</button>' : cu ? '<button class="btn sm" data-p="cu" data-s="' + p.s + '">' + V.icon('play') + ' ' + V.t('Play') + '</button>' : !past ? '<button class="icon-btn" data-p="rem" data-s="' + p.s + '" aria-pressed="' + rem + '" aria-label="' + V.t('Remind me') + '">' + V.icon(rem ? 'bellf' : 'bell') + '</button>' : '') + (V.dvr ? V.dvr.progButton(c, p) : '') + '</li>';
      }).join('') + '</ul>';
    }).join('') || '<p class="dim">' + V.t('No guide information for this channel.') + ' <button class="link" data-why>' + V.t('Why?') + '</button></p>';
    var cur = V.$('.prog.now', sched);
    if (cur && all && past.length) setTimeout(function () {
      cur.scrollIntoView({ block: 'center' });
      // (A TV: the remote goes along, from Watch at the top to the same Watch beside what's on. It stayed on the one
      // above, off the screen, and the first press jumped into the top bar. 3.0.10)
      var a = document.activeElement, w = V.tvMode && V.$('[data-p=live]', cur);
      if (w && (!a || a === document.body || a.closest('.ch-head'))) w.focus({ preventScroll: true });
    }, 50);
    sched.onclick = function (e) {
      if (e.target.closest('[data-past]')) { V._pastOf = c.k; schedule(); return; }
      var b = e.target.closest('[data-p]');
      if (!b) return;
      var p = list.filter(function (x) { return String(x.s) === b.dataset.s; })[0];
      if (b.dataset.p === 'live') V.play(c);
      else if (b.dataset.p === 'cu') V.playCatchup(c, p, 0);
      else if (b.dataset.p === 'rem') { var on = V.toggleReminder(c, p); b.innerHTML = V.icon(on ? 'bellf' : 'bell'); b.setAttribute('aria-pressed', on); }
      else if (b.dataset.p === 'dvr') V.dvr.progClick(c, p, b);
    };
  }); };
  schedule();
});

// ---------------------------------------------------------------- reminders
V.hasReminder = function (c, p) { return S.data.reminders.some(function (r) { return r.k === c.k && r.s === p.s; }); };
/** The bell on this programme's tile in the guide: shown, or not. */
function remBells(c, p, show) {
  V.$$('.gp[data-s="' + p.s + '"]').forEach(function (el) {
    if (el.dataset.k !== c.k) return;
    var b = V.$('b', el), bell = b && V.$('.tiny', b);
    if (!show && bell) bell.parentNode.removeChild(bell);
    else if (show && b && !bell) b.insertAdjacentHTML('afterbegin', V.icon('bellf', 'tiny'));
  });
}
V.toggleReminder = function (c, p) {
  var on = V.hasReminder(c, p);
  if (on) S.data.reminders = S.data.reminders.filter(function (r) { return !(r.k === c.k && r.s === p.s); });
  else {
    S.data.reminders.push({ k: c.k, s: p.s, e: p.e || p.s + 3600e3, t: p.t }); // (no end: as lib/userdata.js keeps it — else dropped below at once)
    if (window.Notification && Notification.permission === 'default') { try { var np = Notification.requestPermission(function () {}); if (np && np.catch) np.catch(function () {}); } catch (e0) {} } // (older browsers: a callback, no promise)
    V.toast(V.t('I’ll remind you when “{t}” starts', { t: p.t }));
  }
  V.api('/api/reminders', { body: on ? { remove: { k: c.k, s: p.s } } : { add: { k: c.k, s: p.s, e: p.e, t: p.t } } }).catch(function (e) {
    // (Not saved: as it was — it said "I’ll remind you" and showed the bell, and was gone at the next reload.)
    V.fail(e);
    if (!S.data) return;
    var is = V.hasReminder(c, p);
    if (on && !is) S.data.reminders.push({ k: c.k, s: p.s, e: p.e || p.s + 3600e3, t: p.t });
    else if (!on && is) S.data.reminders = S.data.reminders.filter(function (r) { return !(r.k === c.k && r.s === p.s); });
    else return;
    remBells(c, p, on);
    V.emit('reminders');
  });
  // (The guide's tile for it shows the bell — or not — straight away, wherever the reminder was set from.)
  remBells(c, p, !on);
  V.emit('reminders');
  return !on;
};
V.checkReminders = function () {
  if (!S.data) return;
  var now = Date.now();
  // Which reminders this device has already shown, kept on the device (3.0.2: it was kept only until the page
  // reloaded — and phones reload often: Android drops a page in the background, the app reloads when the server
  // answers again or a new version is out — so every reminder for a programme still on came back each time, and one
  // set to switch channel switched again). Per profile. Not on the reminder itself: the reminders are replaced
  // whenever another device of this profile changes anything.
  var key = 'remFired.' + ((S.profile && S.profile.id) || '');
  var fired = V._remFired && V._remFired.key === key ? V._remFired.m : null;
  if (!fired) { fired = V.ls.get(key, {}) || {}; V._remFired = { key: key, m: fired }; }
  // Due: starting within the minute, or started in the last 10 minutes (the app opened a little late) — not one that
  // began long ago: the guide shows what's on.
  var due = S.data.reminders.filter(function (r) { return r.s - now < 60e3 && now - r.s < 10 * 60e3 && !r.done && !fired[r.k + '|' + r.s]; });
  var shown = [];
  due.forEach(function (r) {
    r.done = true;
    fired[r.k + '|' + r.s] = r.e || r.s + 3 * 3600e3;
    var c = V.entry(r.k), on = V.watch && V.watch.it;
    if (c && on && on.k === r.k && on.t !== 'catchup' && !V.watch.mini) return; // (it's what they're watching: "… is starting on Channel 4 — Watch". 3.4.0)
    if (c) shown.push({ r: r, c: c });
  });
  var changed = due.length > 0;
  Object.keys(fired).forEach(function (fk) { if (!(fired[fk] > now - 3600e3)) { delete fired[fk]; changed = true; } });
  if (changed) V.ls.set(key, fired);
  if (shown.length) {
    var msgOf = function (x) { return V.t('“{t}” is starting on {n}', { t: x.r.t, n: x.c.n }); };
    // One set to switch channel (the first, if several): it does, with its countdown; the others are told.
    var sw = !document.hidden && V.reminderSwitch ? shown.filter(function (x) { return x.r.sw || V.pref('reminderAction') === 'switch'; })[0] : null;
    if (sw) V.reminderSwitch(sw.c, sw.r);
    var rest = shown.filter(function (x) { return x !== sw; });
    // Several at once: one message, not a stack of them over the page.
    if (rest.length === 1) V.toast(msgOf(rest[0]), { action: { label: V.t('Watch'), fn: function () { V.play(rest[0].c); } }, ms: 20000 });
    else if (rest.length > 1) V.toast(msgOf(rest[0]) + V.tn(rest.length - 1, ', and {n} more you asked about', ', and {n} more you asked about'), { action: { label: V.t('TV guide'), fn: function () { V.router.go('#/guide'); } }, ms: 20000 });
    shown.forEach(function (x) { V.systemNote(msgOf(x), { tag: 'reminder:' + x.r.k + '|' + x.r.s }, '#/channel/' + encodeURIComponent(x.r.k)); });
  }
  var keep = S.data.reminders.filter(function (r) { return r.e > now; });
  // Finished ones just drop off here; the server tidies its own copy (never send a whole list from an old copy).
  if (keep.length !== S.data.reminders.length) S.data.reminders = keep;
};
