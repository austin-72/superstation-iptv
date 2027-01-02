/* A movie's or series' page: what it is and Play, then tabs — episodes (episodes.js) or bookmarks, more like this, cast, reviews, details. */
'use strict';

/**
 * Films or series like one, by what this device knows of them: for when the server's own answer (lib/alike.js) can't be had.
 * What they have in common, and of those the ones people know and like first; one of each name.
 */
V.similar = function (it, n) {
  var mine = {}, sc = Object.create(null), bits = Object.create(null), nG = (it.gn || []).length, lang = (it.lg || [])[0], flags = 0;
  (it.gn || []).forEach(function (g) { mine[String(g).toLowerCase()] = 1; });
  // (What a genre's name says, worked out once for each name, not for every title: 1 one of this title's too; 2, 4, 8 a
  // cartoon, a documentary, a horror film: those are not much like what isn't.)
  var bit = function (g) { var l = String(g).toLowerCase(); return (bits[g] = 16 | (mine[l] ? 1 : 0) | (l === 'animation' ? 2 : l === 'documentary' ? 4 : l === 'horror' ? 8 : 0)); };
  (it.gn || []).forEach(function (g) { flags |= bit(g) & 14; });
  // (Themes and studios say more than genres: "heist", "Pixar". Not the networks and genres among them.)
  (it.sc || []).forEach(function (c) { if (/^(t|st|h):/.test(c)) sc[c] = 1; });
  var pool = it.t === 'show' ? S.shows : S.movies, scored = [], cat = it.g || {}; // ({}: no category is like none)
  for (var i = 0; i < pool.length; i++) {
    var x = pool[i], xg = x.gn, xs = x.sc, same = 0, f = 0, s = 0, j;
    if (xg) { for (j = 0; j < xg.length; j++) { var b = bits[xg[j]] || bit(xg[j]); same += b & 1; f |= b; } if (same) s = 3 * same / Math.sqrt(nG * xg.length); }
    if (s < 0.8 && x.g !== cat || x.k === it.k) continue; // (nothing much in common)
    if (xs) for (j = 0; j < xs.length; j++) if (sc[xs[j]]) s += 0.7;
    if (x.g === cat) s += 0.3;
    if (s < 0.8) continue;
    if (it.y && x.y) s += 0.6 * Math.max(0, 1 - Math.abs(it.y - x.y) / 20);
    if ((x.lg || [])[0] === lang) s += 0.3;
    f = (f & 14) ^ flags;
    if (f) s *= (f & 2 ? 0.6 : 1) * (f & 4 ? 0.5 : 1) * (f & 8 ? 0.7 : 1);
    s *= 0.35 + (x.fm || 0) / 60 + Math.min(10, x.r || 0) / 60;
    scored.push([s, x]);
  }
  scored.sort(function (a, b) { return b[0] - a[0]; });
  var out = [], had = Object.create(null); had[it.n + '|' + it.y] = 1;
  for (i = 0; i < scored.length && out.length < (n || 18); i++) { var y = scored[i][1], id = y.n + '|' + y.y; if (!had[id] && !V.inList('hidden', y.k)) { had[id] = 1; out.push(y); } }
  return out;
};

// The page: a big picture with what it is and what to do, then tabs — Episodes (or, for a film, its bookmarks),
// More like this, Cast, Reviews, Details — one shown at a time, so everything is close to the top.
var tabMemo = {}; // (the tab last chosen on each title's page: Back from a title picked in More like this lands on it again)
V.route('title', function (view, r) {
  var it = V.entry(r.args[0]);
  if (!it) { view.innerHTML = V.empty(V.t('Not found'), V.t('It may have been removed from the lists.'), '<div class="btn-row empty-acts"><a class="btn" href="#/search">' + V.t('Search') + '</a><a class="btn" href="#/home">' + V.t('Home') + '</a></div>'); return; }
  if (it.t === 'episode') it = V.showOf(it) || it;
  var isShow = it.t === 'show';
  var source = V.canPickSource() && r.q && r.q.get('source');
  // Keep the filtered episode list (including a whole-season download) out of the shared show cache.
  if (source && isShow) it = Object.assign({}, it, { _eps: [] });
  // (Light catalogue: a film's stream address fetched while its page is read, so Play doesn't wait for it.)
  if (!isShow && it.lz && !it.u && V.fetchAddresses) V.fetchAddresses([it.k]).catch(function () {});
  var p = V.progressOf(it.k);
  var TABS = [[isShow ? 'eps' : 'bm', isShow ? V.t('Episodes') : V.t('Bookmarks')], ['more', V.t('More like this')], ['cast', V.tc('people', 'Cast')], ['reviews', V.t('Reviews')], ['details', V.t('Details')]];
  // 2.9: on a TV — and for a film on every device — no tabs: the parts one under another, each with its heading, so a
  // remote goes straight down them (and a film's page, with no episodes, isn't mostly one tab). A series on a computer
  // or phone keeps its tabs: the episodes are what it's for.
  var stack = !!V.tvMode || !isShow;
  var PNAME = { eps: V.t('Episodes'), bm: V.t('Your bookmarks'), details: V.t('About'), cast: V.t('Cast & crew'), reviews: V.t('Reviews'), more: V.t('More like this') };
  var panel = function (id, html) { return '<section class="tp-panel" data-panel="' + id + '" id="tpp-' + id + '"' + (stack ? ' aria-label="' + PNAME[id] + '"' : ' role="tabpanel" aria-labelledby="tpt-' + id + '"') + ' tabindex="-1" hidden>' + (stack && id !== 'eps' && id !== 'more' ? '<h2 class="tp-ph">' + PNAME[id] + '</h2>' : '') + html + '</section>'; };
  view.innerHTML = '<article data-loading class="title-page tp-a' + (stack ? ' tp-stacked' : '') + (isShow ? ' tp-show' : '') + '">' +
    '<div class="tp-hero' + (it.bd ? '' : ' no-bd') + '" style="--tint:' + V.tint(it.n) + '"><div class="tp-bg">' + (it.bd || it.i ? '<img src="' + V.esc(it.bd || it.i) + '" alt="" referrerpolicy="no-referrer"' + (it.bd ? '' : ' class="blur"') + '>' : '') + '</div>' +
    '<div class="tp-main">' + (it.i ? '<div class="tp-poster">' + V.art(it.i, it.n, 'art') + '</div>' : '') + '<div class="tp-info">' +
    '<div class="tp-kind" hidden></div><h1>' + V.esc(it.n) + '</h1>' +
    (V.newEpsOf(it.k) ? '<div class="tp-new"><span class="badge new">' + V.esc(V.newEpsLabel(it.k)) + '</span></div>' : '') +
    '<div class="tp-meta"></div><div class="tp-ratings" hidden></div><div class="tp-acts" data-land></div><div class="tp-story"><p class="tp-plot"></p><button type="button" class="linkish" data-plot aria-expanded="false" hidden>' + V.t('Read more') + '</button></div><div class="tp-credits dim"></div><div class="tp-social"></div></div></div></div>' +
    '<div class="tabs tp-tabs" role="tablist" aria-label="' + V.t('About {n}', { n: V.esc(it.n) }) + '">' + TABS.map(function (t) {
      return '<button type="button" class="tab" role="tab" id="tpt-' + t[0] + '" data-tab="' + t[0] + '" aria-controls="tpp-' + t[0] + '" aria-selected="false"' + (t[0] === 'bm' || t[0] === 'cast' || t[0] === 'reviews' ? ' hidden' : '') + '>' + t[1] + '<span class="tab-n"></span></button>';
    }).join('') + '</div>' +
    (isShow ? panel('eps', '<div class="tp-eps"></div><section class="tp-bm" hidden></section>')
      : panel('bm', '<section class="tp-bm" hidden></section>')) +
    panel('more', '<section class="tp-col" hidden></section>' + (stack ? '<h2 class="tp-ph">' + PNAME.more + '</h2>' : '') + '<div class="tp-alike"></div>') +
    panel('cast', '<div class="tp-crew"></div><div class="tp-cast-host"></div>') +
    panel('reviews', '<div class="tp-reviews-host"></div>') +
    panel('details', '<p class="tp-full" hidden></p><dl class="facts tp-facts"></dl><div class="tp-links"></div>') +
    '</article>';
  // A poster that doesn't load isn't replaced with initials here — the title is right next to it anyway.
  var pimg = V.$('.tp-poster img', view);
  if (pimg) pimg.addEventListener('error', function () { var pp = V.$('.tp-poster', view); if (pp) pp.hidden = true; });

  // ---- tabs
  var tabsEl = V.$('.tp-tabs', view);
  var tabBtn = function (id) { return V.$('[data-tab="' + id + '"]', tabsEl); };
  var cur = '', wanted = tabMemo[it.k] || '';
  var select = function (id, focus, byUser) {
    var b = tabBtn(id);
    if (!b || b.hidden) return;
    cur = id; tabMemo[it.k] = id;
    if (byUser) wanted = '';
    V.$$('[role=tab]', tabsEl).forEach(function (t) { t.setAttribute('aria-selected', String(t === b)); t.classList.toggle('on', t === b); });
    if (!stack) V.$$('.tp-panel', view).forEach(function (pn) { pn.hidden = pn.dataset.panel !== id; });
    if (focus) b.focus();
    // (A phone: the chosen tab scrolled into the strip's view.)
    if (!stack && tabsEl.scrollWidth > tabsEl.clientWidth) tabsEl.scrollLeft = Math.max(0, b.offsetLeft - tabsEl.offsetLeft - (tabsEl.clientWidth - b.offsetWidth) / 2);
    if (id === 'more') loadAlike();
  };
  /** A tab with something in it shows (with how many, when that helps); one with nothing hides. */
  var showTab = function (id, on, n) {
    var b = tabBtn(id);
    if (!b) return;
    b.hidden = !on;
    V.$('.tab-n', b).textContent = on && n ? ' ' + n : '';
    if (stack) { var pn = V.$('.tp-panel[data-panel="' + id + '"]', view); if (pn) pn.hidden = !on; }
    if (!on && cur === id) select(isShow ? 'eps' : 'details');
    // (The tab chosen last time on this page comes back once it has something in it.)
    if (on && wanted === id && cur !== id) select(id);
  };
  tabsEl.addEventListener('click', function (e) { var b = e.target.closest('[role=tab]'); if (b) select(b.dataset.tab, false, true); });
  tabsEl.addEventListener('keydown', function (e) {
    var dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!dir || V.tvMode) return;
    var list = V.$$('[role=tab]', tabsEl).filter(function (t) { return !t.hidden; }), i = list.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    select(list[(i + dir + list.length) % list.length].dataset.tab, true, true);
  });
  // (With a remote, the tab under the focus is the one shown: no extra press.)
  tabsEl.addEventListener('focusin', function (e) {
    var b = e.target.closest('[role=tab]');
    if (!b || !V.tvMode || b.dataset.tab === cur) return;
    // (Coming down onto the tabs lands on the one showing; moving along them shows each in turn.)
    if (!e.relatedTarget || !tabsEl.contains(e.relatedTarget)) { var on = tabBtn(cur); if (on) { on.focus(); return; } }
    select(b.dataset.tab, false, true);
  });
  view._tpShowTab = showTab;

  // One line under the name: the year, the age rating, how long (a series: how many seasons), the language, what kind.
  // (It was three: "Series · Drama" above the name and the kinds again as buttons under it — a third of the room a
  // phone has before the episodes begin.)
  var meta = function (d) {
    var sn = isShow && it._eps ? V.epl.seasons(it._eps, []).filter(function (x) { return x.s; }).length : 0;
    // (Three kinds at most: the others are with the facts.)
    var kinds = (d.gn || []).slice(0, 3).map(function (g) { var sid = V.smart && V.smart.genreIdOf ? V.smart.genreIdOf(g) : ''; return '<a href="#/' + (isShow ? 'series' : 'movies') + (sid ? '?g=' + encodeURIComponent(sid) : '?genre=' + encodeURIComponent(g)) + '">' + V.esc(V.t(g)) + '</a>'; }).join(', ');
    var bits = [d.y, d.c ? '<span class="cert">' + V.esc(d.c) + '</span>' : '', d.r ? '★ ' + d.r : '', !isShow && d.d ? V.fmtLen(d.d) : '', sn > 1 ? V.plural(sn, 'season') : isShow && d.ne ? V.plural(d.ne, 'episode') : '', (d.lg || []).map(V.langShown).join(', '), d.nt || it.nt ? '<span class="note">' + V.esc(d.nt || it.nt) + '</span>' : ''].filter(Boolean);
    var line = V.$('.tp-meta', view), on = V.tvMode && line.contains(document.activeElement) ? document.activeElement.getAttribute('href') : '';
    line.innerHTML = bits.map(function (b) { return '<span class="hm-i">' + b + '</span>'; }).join('') + (kinds ? '<span class="hm-i tp-genres">' + kinds + '</span>' : '');
    if (on) V.$$('a', line).some(function (a) { if (a.getAttribute('href') === on) a.focus({ preventScroll: true }); return a === document.activeElement; }); // (a remote on a genre as the rest arrives)
  };
  meta(it);

  var epList, loading = true, pressed = false; // (pressed: Play was, before the episodes were here)
  // ---- what to do: Play (saying what it plays, with how far in), then everything else with its name on it
  var trailer = null; // (a YouTube address, once known: the provider's or TMDB's)
  var pill = function (a, icon, label, pressed, extra) { return '<button type="button" class="tp-pill" data-a="' + a + '"' + (pressed !== undefined ? ' aria-pressed="' + pressed + '"' : '') + (extra || '') + '>' + V.icon(icon) + '<span>' + label + '</span></button>'; };
  /** Where you are in a series whose episodes aren't here yet, from the last one played: { label, pct }. */
  var lastSeen = function () {
    var P = S.data.progress, best = null;
    Object.keys(P).forEach(function (k) { if (P[k].sk === it.k && (!best || P[k].at > best.at)) best = P[k]; });
    var m = V.midway(best) && /\bS(\d{1,4})E(\d{1,4})\b/.exec(best.n || '');
    return m ? { label: V.t('Resume {best}', { best: V.epLabel({ s: +m[1], e: +m[2] }) }) + (best.d ? ' · ' + V.fmtLeft(best.d - best.p) : ''), pct: best.d ? best.p / best.d : 0 } : { label: V.t('Play'), pct: 0 };
  };
  var drawnActs = '';
  var drawActs = function (eps) {
    var html = '<div class="tp-primary">', pills = '';
    var bar = function (pct) { return pct > 0 && pct < 1 ? '<span class="tp-bar" aria-hidden="true"><i style="width:' + Math.round(pct * 100) + '%"></i></span>' : ''; };
    if (isShow) {
      var rp = V.resumePoint(it, eps || []);
      if (!source && rp.ep && V.warmPlay) V.warmPlay(rp.ep, false, view, rp.pos || 0);
      var pe = rp.ep ? V.progressOf(rp.ep.k) : null, soFar = !rp.ep && loading ? lastSeen() : null;
      // (It says which episode, and how much of it is left: "Play S1:E1", "Resume S2:E4 · 12 min left".)
      var rpl = rp.label; if (rp.ep && rpl === V.t('Play')) rpl = V.t('Play {ep}', { ep: V.epLabel(rp.ep) });
      if (V.midway(pe) && pe.d) rpl += ' · ' + V.fmtLeft(pe.d - pe.p);
      // (Its episodes not here yet — a provider that takes its time: Play can be pressed all the same, and says as much as
      // is known from what was watched.)
      if (soFar) rpl = soFar.label;
      html += '<button class="btn primary lg tp-play land" data-a="play"' + (rp.ep || soFar ? '' : ' disabled') + (pressed ? ' aria-busy="true"' : '') + '>' + (pressed ? '<span class="spinner sm"></span>' : V.icon('play')) + '<span class="tp-pl"><span>' + V.esc(rpl) + '</span>' + bar(rp.ep ? V.pctOf(rp.ep.k) : soFar ? soFar.pct : 0) + '</span></button>';
      // (On a phone it's under More: the line there has room for five.)
      if (V.shuffleShow && eps && eps.length > 1) pills += pill('shuffle', 'shuffle', V.t('Shuffle'));
    } else {
      var resume = V.midway(p);
      if (!source && V.warmPlay) V.warmPlay(it, false, view);
      html += '<button class="btn primary lg tp-play land" data-a="play">' + V.icon('play') + '<span class="tp-pl"><span>' + (resume ? V.t('Resume') + (p.d ? ' · ' + V.esc(V.fmtLeft(p.d - p.p)) : '') : V.t('Play') + (it.d ? ' · ' + V.esc(V.fmtLen(it.d)) : '')) + '</span>' + bar(resume ? V.pctOf(it.k) : 0) + '</span></button>';
      if (resume) pills += pill('restart', 'restart', V.t('From the start'));
    }
    html += '</div>';
    // (A film on several providers: how good its copies are, and a way to pick one — sources.js.)
    var more = it.a ? it.a.length : it.na || 0; // (na: the light catalogue's count, before the addresses are in)
    var srcs = !isShow && more ? more + 1 : 0;
    // Each with its name: only what's used most; Queue, Send and Watch together are under More.
    var inList = V.inList('list', it.k), rate = V.ratingOf(it.k), onAir = isShow && V.allDayOn ? V.allDayOn(it) : null;
    // (2.9: "Not for me" and Download are under More, first, with Queue, Send and Watch together.)
    html += '<div class="tp-pills">' + pills +
      (trailer ? pill('trailer', 'film', V.t('Trailer')) : '') +
      pill('list', inList ? 'check' : 'plus', inList ? V.t('In My List') : V.t('My List'), inList) +
      pill('up', rate > 0 ? 'thumbupf' : 'thumbup', rate > 0 ? V.t('Liked') : V.t('Like'), rate > 0) +
      (onAir ? pill('allday', 'tv', V.t('On all day'), undefined, ' title="' + V.esc(onAir.n) + '"') : '') + // (a "24/7" channel has it: browse.js. On a phone under More.)
      (isShow && V.bellButton ? V.bellButton(it, true) : '') + // (alerts for new episodes: homelists.js)
      (srcs ? '<button type="button" class="tp-pill tp-src" data-a="sources" aria-haspopup="dialog">' + V.icon('stack') + '<span class="tp-src-t">' + V.t('{srcs} sources', { srcs: srcs }) + '</span></button>' : '') +
      (!V.areaOff('messages') && !S.profile.guest && !(V.kidMode && V.kidMode()) ? pill('share', 'send', V.t('Send')) : '') +
      pill('more', 'dots', V.t('More'), undefined, ' aria-haspopup="menu" title="' + V.t('Not for me, download, queue, watch together…') + '"' + (rate < 0 ? ' data-dot="1"' : '')) + '</div>';
    // (The same as it is — asked for at each thing that arrives: left alone. A slow TV took a good part of the page's time for it.)
    if (html === drawnActs) return;
    drawnActs = html;
    if (V.missingNote) V.missingNote();
    // (Drawn again — the episodes arrived, a rating — the button that had the focus keeps it: on a TV it would be lost.)
    var had = document.activeElement && V.$('.tp-acts', view).contains(document.activeElement) ? document.activeElement.getAttribute('data-a') : null;
    V.$('.tp-acts', view).innerHTML = html;
    if (srcs && V.sourcesSummary) V.sourcesSummary(it, V.$('.tp-src-t', view));
    if (had) { var back = V.$('.tp-acts [data-a="' + had + '"]', view); if (back) back.focus({ preventScroll: true }); } else choosePlay();
  };
  // (3.4.0: what Play would start isn't there at its provider, as the look at it found — said before it's pressed: lib/missing.js.)
  V.missingNote = function () {
    if (!view.isConnected) return;
    var e = isShow ? (V.resumePoint(it, it._eps || S.epsByShow.get(it.k) || []) || {}).ep : it, box = V.$('.tp-gone', view), on = !!(e && V.missing[e.k] && !source);
    if (!on) { if (box) box.parentNode.removeChild(box); return; }
    if (box && box.getAttribute('data-k') === e.k) return;
    if (!box) { box = document.createElement('div'); box.className = 'tp-fitwarn tp-gone'; box.setAttribute('role', 'note'); var at = V.$('.tp-acts', view); at.parentNode.insertBefore(box, at.nextSibling); }
    box.setAttribute('data-k', e.k);
    box.innerHTML = V.icon('info') + '<div><b>' + (isShow ? V.t('{ep} isn’t there right now', { ep: V.epLabel(e) }) : V.t('This film isn’t there right now')) + '</b><span class="small">' +
      (S.profile.kids ? V.t('Pick something else. It may come back.') : V.t('The provider lists it, but its file is missing there. It may come back.')) + '</span></div>';
  };
  // With a remote, Play is chosen as soon as it can be pressed — unless the remote has been used meanwhile, or it's back
  // to something else on this page (ui.js). (3.2.0: a series opened with nothing chosen while its episodes were fetched,
  // and OK did nothing until an arrow had been pressed.)
  var openedAt = Date.now(), came = V.router.isBack;
  var choosePlay = function () {
    var a = document.activeElement, b = V.$('.tp-play', view);
    if (!V.tvMode || (came && Date.now() - openedAt < 450) || !b || b.disabled || !document.documentElement.contains(view) || (V.pressedAt || 0) > openedAt || V.$('dialog[open]') || V.$('.popmenu') || (V.watch && V.watch.it && !V.watch.mini)) return;
    if (!a || a === document.body || !document.documentElement.contains(a)) b.focus({ preventScroll: true });
  };
  setTimeout(choosePlay, 0);
  // (A series you've been watching: its episodes are known here already, store.js warmEpisodes.)
  var known = isShow && !source ? V.episodesOf(it.k) : [];
  drawActs(known);

  epList = null; // (the episode list, once the episodes are here: episodes.js)
  var seasonNow = function () { return epList ? epList.season() : undefined; };
  V.$('.tp-acts', view).addEventListener('click', function (e) {
    var b = e.target.closest('[data-a]');
    if (!b) return;
    var a = b.dataset.a;
    var again = function () { drawActs(it._eps || S.epsByShow.get(it.k)); };
    // (Its episodes are on their way: it starts when they're here, and the button says so meanwhile.)
    if (a === 'play' && isShow && loading && !known.length) { if (!pressed) { pressed = true; drawActs([]); } }
    else if (a === 'play') V.play(it);
    else if (a === 'restart') V.play(it, { startAt: 0 });
    else if (a === 'sources' && V.sourcesDialog) V.sourcesDialog(it);
    else if (a === 'shuffle') V.shuffleShow(it);
    else if (a === 'allday') { var on24 = V.allDayOn(it); if (on24) V.play(on24); }
    // (Not saved — said by V.toggle: it isn't "Removed from My List" as well.)
    else if (a === 'list') { var had = V.inList('list', it.k); V.toggle('list', it.k).then(function (on) { again(); if (on !== had) V.toast(on ? V.t('Added to My List') : V.t('Removed from My List')); }); }
    else if (a === 'up' || a === 'down') { var v = a === 'up' ? 1 : -1; var was = V.ratingOf(it.k); V.rate(it.k, was === v ? 0 : v).then(again); again(); if (was !== v) V.toast(v > 0 ? V.t('Thanks — you’ll see more like this') : V.t('Got it — you’ll see less like this')); }
    else if (a === 'trailer' && trailer) V.playTrailer(trailer, it.n);
    else if (a === 'share') V.shareDialog(it);
    else if (a === 'party') V.party.startDialog(it);
    else if (a === 'dl') { if (isShow) V.downloads.chooseSeries(it, undefined, seasonNow()); else V.downloads.start(it); }
    else if (a === 'more') {
      var r0 = V.ratingOf(it.k), shuf = V.$('.tp-acts [data-a=shuffle]', view), air = V.$('.tp-acts [data-a=allday]', view), onIt = air && !air.offsetParent ? V.allDayOn(it) : null;
      V.itemMenu(b, it, { onPage: true, first: [
        { label: r0 < 0 ? V.t('Not for me (undo)') : V.t('Not for me'), icon: r0 < 0 ? 'thumbdownf' : 'thumbdown', checked: r0 < 0, fn: function () { V.rate(it.k, r0 < 0 ? 0 : -1).then(again); again(); if (r0 >= 0) V.toast(V.t('Got it — you’ll see less like this')); } },
        (S.settings.allowDownloads || S.profile.admin) && !V.device.tv ? { label: isShow ? V.t('Download episodes…') : V.t('Download'), icon: 'download', fn: function () { if (isShow) V.downloads.chooseSeries(it, undefined, seasonNow()); else V.downloads.start(it); } } : null,
        shuf && !shuf.offsetParent ? { label: V.t('Shuffle'), icon: 'shuffle', fn: function () { V.shuffleShow(it); } } : null,
        onIt ? { label: V.t('On all day: {n}', { n: onIt.n }), icon: 'tv', fn: function () { V.play(onIt); } } : null,
      ] });
    }
    else if (a === 'bell' && V.toggleBell) V.toggleBell(it, b);
    else if (a === 'queue') V.queue.menu(b, it);
  });

  // ---- Details: the basics here, TMDB's facts added by titlemore.js (view._tpFacts)
  var baseFacts = [], baseExtra = [], nextFact = [];
  var drawFacts = function () {
    var rows = nextFact.concat(baseFacts, baseExtra, view._tpFacts || []);
    V.$('.tp-facts', view).innerHTML = rows.map(function (x) { return '<div><dt>' + x[0] + '</dt><dd>' + x[1] + '</dd></div>'; }).join('');
  };
  view._tpDrawFacts = drawFacts;
  var factsOf = function (d) {
    var out = [];
    // (Its length, language and age rating are said at the top.)
    if ((d.gn || []).length > 3) out.push([V.t('Genres'), V.esc(d.gn.map(function (g) { return V.t(g); }).join(', '))]);
    if (isShow && d.ne) out.push([V.t('Here'), V.esc(V.plural(d.ne, 'episode'))]);
    if (it.g) out.push([V.t('In your lists under'), V.esc(it.g)]);
    if (it.ad) { try { out.push([V.t('Added'), V.esc(new Date(it.ad * 1000).toLocaleDateString(V.locale, { day: 'numeric', month: 'short', year: 'numeric' }))]); } catch (e) {} }
    return out;
  };
  baseFacts = factsOf(it); drawFacts();

  // Full details from the server (plot, cast, trailer, episodes; TMDB when enabled).
  // (Both asked for together — TMDB's part used to wait for this one.)
  var moreP = S.settings.tmdb && V.titleMoreData && (it.t === 'movie' || it.t === 'show') ? V.titleMoreData(it.k) : null;
  if (moreP) moreP.catch(function () {});
  // 3.0.0: what IMDb, Rotten Tomatoes, Metacritic, Letterboxd… say (MDBList, with its key), under the year and genres.
  if (S.settings.mdblist && (it.t === 'movie' || it.t === 'show') && V.titleRatingsHtml) {
    V.api('/api/title/' + encodeURIComponent(it.k) + '/ratings').then(function (r) {
      var el = V.$('.tp-ratings', view);
      var html = el && r && r.ratings && r.ratings.length ? V.titleRatingsHtml(r.ratings) : '';
      if (!el || !html) return;
      el.innerHTML = html;
      el.hidden = false;
    }).catch(function () {});
  }
  // What it is and what to do (over the picture) shows once the story, credits and tagline are here, in one go. (At most
  // 0.35 s: then as it comes, each under the last, so nothing above it moves. It was 1.5 s, with no Play to press, when a
  // provider took its time.)
  // (On a TV the names under the story are only read: they lead to their pages from the cast, further down, and as links
  // here they were one more thing between Play and what's under it.)
  view._tpCredits = function () { if (V.tvMode) V.$$('.tp-credits a', view).forEach(function (a) { a.removeAttribute('href'); }); };
  // The story, a few lines of it, and the rest on a press. (A TV: all of it under About — one more thing to go past on the
  // way from Play to the episodes, otherwise.)
  // (soon: once everything that came with it is on the page, so that a slow TV works out where things are once.)
  var soon = function (f) { Promise.resolve().then(function () { if (document.documentElement.contains(view)) f(); }); };
  var fitPlot = function () {
    var pl = V.$('.tp-plot', view), b = V.$('[data-plot]', view), full = V.$('.tp-full', view);
    if (!pl || !b || pl.classList.contains('open')) return;
    var cut = pl.scrollHeight > pl.clientHeight + 3;
    b.hidden = !cut || !!V.tvMode;
    if (V.tvMode && full) { full.hidden = !cut; full.textContent = cut ? pl.textContent : ''; }
    b.onclick = function () { var open = pl.classList.toggle('open'); b.textContent = open ? V.t('Show less') : V.t('Read more'); b.setAttribute('aria-expanded', String(open)); };
  };
  var info = V.$('.tp-info', view), revealed = false;
  var reveal = function () { if (revealed) return; revealed = true; clearTimeout(revealT); if (info) info.classList.remove('tp-wait'); };
  var revealT = setTimeout(reveal, 350);
  if (info) info.classList.add('tp-wait');
  // Episodes that aren't here in a moment: the ones known already don't wait for the rest (a slow provider takes seconds);
  // with none, shapes where the seasons and episodes will be, so that what's under them doesn't jump down.
  var earlyT = !isShow ? 0 : setTimeout(function () {
    var host = V.$('.tp-eps', view);
    if (!host || !loading || epList) return;
    if (known.length) { drawEpisodes(known, []); drawActs(known); return; }
    var h = '';
    for (var i = 0; i < (V.tvMode ? 5 : 4); i++) h += '<div class="ep"><span class="ep-art sk"></span><div class="ep-body"><span class="sk sk-l" style="width:62%"></span><span class="sk sk-l" style="width:30%"></span></div></div>';
    host.innerHTML = '<div class="eps-sk" aria-hidden="true"><div class="eps-h"><span class="sk sk-chip"></span><span class="sk sk-chip"></span><span class="sk sk-chip"></span></div><div class="eps' + (V.tvMode ? ' eps-row' : '') + '">' + h + '</div></div><span class="sr-only" role="status">' + V.t('Loading') + '</span>';
  }, known.length ? 600 : 200);
  (source ? V.api('/api/item/' + encodeURIComponent(it.k) + '?source=' + encodeURIComponent(source)) :
    V.itemData ? V.itemData(it.k, true) : V.api('/api/item/' + encodeURIComponent(it.k))).then(function (d) {
    clearTimeout(earlyT);
    var art = V.$('.title-page', view); if (art) art.removeAttribute('data-loading');
    loading = false;
    if (source) {
      var badge = V.$('.tp-kind', view);
      badge.hidden = false;
      badge.insertAdjacentHTML('beforeend', '<a class="chip on" href="#/title/' + encodeURIComponent(it.k) + '" aria-label="' +
        V.t('Remove filter: {c}', { c: V.esc(d.libraryName || V.t('Local media')) }) + '">' + V.esc(d.libraryName || V.t('Local media')) + V.icon('x') + '</a>');
    }
    Object.keys(d).forEach(function (k) { if (d[k] && !it[k] && ['bd', 'gn', 'c', 'y', 'r', 'd'].indexOf(k) >= 0) it[k] = d[k]; });
    meta(d);
    if (d.bd) { var img = V.$('.tp-bg img', view); if (img) { img.src = d.bd; img.classList.remove('blur'); } else V.$('.tp-bg', view).innerHTML = '<img src="' + V.esc(d.bd) + '" alt="" referrerpolicy="no-referrer">'; V.$('.tp-hero', view).classList.remove('no-bd'); }
    V.$('.tp-plot', view).textContent = d.plot || '';
    soon(fitPlot);
    baseFacts = factsOf(Object.assign({}, it, d)); drawFacts();
    var people = function (s, max) { return String(s).split(',').map(function (x) { return x.trim(); }).filter(Boolean).slice(0, max || 99).map(function (x) { return '<a href="#/search?q=' + encodeURIComponent(x) + '">' + V.esc(x) + '</a>'; }).join(', '); };
    // One short line under the story (all of them are on the Cast tab): who made it, who's in it.
    V.$('.tp-credits', view).innerHTML = [d.dir ? '<span class="tp-made">' + (isShow ? V.t('Created by') + ' ' : V.t('Directed by') + ' ') + people(d.dir, 2) + '</span>' : '', d.cast ? '<span class="tp-star">' + V.t('Starring') + ' ' + people(d.cast, 3) + '</span>' : ''].filter(Boolean).join('<span class="dot-sep"></span>');
    view._tpCredits();
    // The Cast tab, from the provider's names until TMDB's (with faces) come.
    if (d.cast || d.dir) {
      V.$('.tp-crew', view).innerHTML = d.dir ? '<p><b>' + (isShow ? V.t('Created by') : V.t('Director')) + ':</b> ' + people(d.dir) + '</p>' : '';
      V.$('.tp-cast-host', view).innerHTML = d.cast ? '<p class="tp-cast-plain">' + people(d.cast) + '</p>' : '';
      showTab('cast', true);
    }
    var links = V.$('.tp-links', view);
    if (S.settings.tmdb && !S.profile.kids) links.innerHTML = '<button class="linkish" data-fix>' + (d.fixed ? V.t('Details corrected by your household · change') : V.t('Wrong poster or details?')) + '</button>';
    var fx = V.$('[data-fix]', view);
    if (fx) fx.onclick = function () { V.fixDetails(it, d); };
    // Do its copies (and the provider's cast) fit these TMDB details? Said on the page when they may be another's.
    if (S.settings.tmdb && (it.t === 'movie' || it.t === 'show')) V.titleFit(view, it, d, function (rows) { baseExtra = rows; drawFacts(); });
    if (d.tr && V.ytId(d.tr)) { trailer = d.tr; drawActs(it._eps || S.epsByShow.get(it.k)); }
    // No trailer from the provider: TMDB's, when there's one.
    else if (S.settings.tmdb && !V.areaOff('trailers') && (it.t === 'movie' || it.t === 'show')) V.api('/api/trailers?k=' + encodeURIComponent(it.k)).then(function (t) {
      var x = t && t[it.k];
      if (!x || !x.v || trailer || !V.$('.tp-acts', view)) return;
      trailer = x.v; drawActs(it._eps || S.epsByShow.get(it.k));
    }).catch(function () {});
    // Its logo, the cast with faces, who made it, facts, release dates, what viewers wrote (TMDB): titlemore.js.
    if (V.titleMore) V.titleMore(view, it, d);
    if (d.col) V.drawCollection(V.$('.tp-col', view), it, function () { showTab('more', true); });
    // The household: who sent it here and what they said, who has seen it, who liked it. (social.js)
    if (V.titleSocial) V.titleSocial(V.$('.tp-social', view), d);
    if (isShow) {
      var eps = (d.episodes || []).map(function (e) {
        var ex = V.entry(e.k);
        if (!ex) { S.extra.set(e.k, e); ex = e; }
        if (e.plot && !ex.plot) ex.plot = e.plot;
        // (Each episode's own title, picture and air date from TMDB, when the provider's were missing or plain.)
        if (e.tm && ex !== e) { if (e.et) ex.et = e.et; if (e.i) ex.i = e.i; if (e.air) ex.air = e.air; if (e.d && !ex.d) ex.d = e.d; }
        return ex;
      });
      it._eps = eps;
      if (!eps.length && d.epsError) {
        V.$('.tp-eps', view).innerHTML = '<p class="dim">' + V.esc(V.tm(d.epsError)) + '</p><button class="btn" data-eps-retry>' + V.icon('refresh') + ' ' + V.t('Try again') + '</button>';
        V.$('[data-eps-retry]', view).onclick = function () { V.router.refresh(); };
      } else drawEpisodes(eps, d.upcoming || []);
      meta(d); // (how many seasons, now they're known)
      // What's coming: the next episode's date (TMDB). Under the name when that's what you're waiting for — you're in the
      // last season, or have seen all there is — and with the facts otherwise.
      var rp0 = V.resumePoint(it, eps), lastS = eps.length ? eps[eps.length - 1].s : 0;
      var near = rp0.done || (rp0.ep && rp0.ep.s === lastS);
      var nx = d.next && d.next.air ? V.esc(V.epLabel({ t: 'episode', s: d.next.s, e: d.next.e })) + (d.next.et && !/^Episode \d+$/i.test(d.next.et) ? ' “' + V.esc(d.next.et) + '”' : '') : '';
      if (nx && near) V.$('.tp-meta', view).insertAdjacentHTML('beforeend', '<div class="tp-next">' + V.icon('clock', 'tiny') + ' ' + V.t('Next episode {eplabel}{x} —', { eplabel: nx, x: '' }) + ' ' + V.esc(V.airsOn(d.next.air)) + '</div>');
      else if (d.ended && rp0.done) V.$('.tp-meta', view).insertAdjacentHTML('beforeend', '<div class="tp-next dim">' + V.t('Series ended') + '</div>');
      if (nx) { nextFact = [[V.t('Next episode'), nx + ' · ' + V.esc(V.airsOn(d.next.air))]]; drawFacts(); }
      var start = pressed; pressed = false;
      drawActs(eps);
      if (start && document.documentElement.contains(view) && V.$('.title-page', view) === art) V.play(it);
      drawBookmarks(); // (episode bookmarks, now the episodes are known)
    }
    // (TMDB's tagline and logo: a moment's grace for them to come too.)
    if (moreP && !revealed) Promise.race([moreP.then(function () { return view._tpLogo; }), new Promise(function (ok) { setTimeout(ok, 450); })]).then(reveal, reveal);
    else reveal();
  }).catch(function (e) {
    clearTimeout(earlyT);
    var art = V.$('.title-page', view); if (art) art.removeAttribute('data-loading');
    loading = false;
    if (pressed) { pressed = false; drawActs([]); }
    reveal();
    // (3.4.0: behind the parental PIN: a button for it. "Try again" only said so again.)
    var shut = e && e.status === 423 && !S.profile.kids, pinBtn = '<button class="btn sm" data-unlock>' + V.icon('unlock') + ' ' + V.t('Enter the PIN') + '</button>';
    var openUp = function () { V.parental.unlock(it).then(function (ok) { if (ok) V.router.refresh(); }); };
    // (3.0.10: a film's page opened with the server away said nothing, and stayed without its story, cast and trailer.)
    if (!isShow) {
      var pl = V.$('.tp-plot', view);
      if (!pl || (e && e.status === 404)) return;
      pl.innerHTML = '<span class="dim">' + V.esc(V.tm(e.message)) + '</span> ' + (shut ? pinBtn : '<button class="btn sm" data-again>' + V.t('Try again') + '</button>');
      if (shut) V.$('[data-unlock]', pl).onclick = openUp; else V.$('[data-again]', pl).onclick = V.router.refresh;
      return;
    }
    if (epList) return; // (the ones known are there)
    if (shut) { V.$('.tp-eps', view).innerHTML = '<p class="dim">' + V.esc(V.tm(e.message)) + '</p>' + pinBtn; V.$('[data-unlock]', view).onclick = openUp; return; }
    V.$('.tp-eps', view).innerHTML = '<p class="err">' + V.esc(V.tm(e.message)) + '</p><button class="btn" data-eps-retry>' + V.icon('refresh') + ' ' + V.t('Try again') + '</button>';
    V.$('[data-eps-retry]', view).onclick = function () { V.router.refresh(); };
  });

  function drawEpisodes(eps, coming) {
    var host = V.$('.tp-eps', view);
    if (!eps.length) { host.innerHTML = '<p class="dim">' + V.t('No episodes found.') + '</p>'; return; }
    if (epList && epList.update(eps, coming)) return;
    epList = V.episodeList(host, { it: it, eps: eps, coming: coming, resume: function (l) { return V.resumePoint(it, l); }, changed: function (l) { drawActs(l); }, order: function () { return view._tpOrder !== undefined && !S.profile.kids; } });
  }

  // Bookmarks for this title: under the episodes for a series, in their place (their own tab) for a film. Drawn
  // again once a series' episodes are known: theirs are found by the episode.
  function drawBookmarks() {
    var bs = V.$('.tp-bm', view);
    if (!bs) return;
    var bms = S.data.bookmarks.filter(function (b) {
      var x = V.entry(b.k);
      return b.k === it.k || (x && x.sk === it.k && (!source || (it._eps || []).some(function (e) { return e.k === b.k; })));
    });
    if (!bms.length) { bs.hidden = true; if (!isShow) showTab('bm', false); return; }
    bs.hidden = false;
    // In order (by episode, then time); bookmarks with nothing to say but the time sit side by side.
    bms = bms.slice().sort(function (a, b) { var xa = V.entry(a.k) || {}, xb = V.entry(b.k) || {}; return ((xa.s || 0) - (xb.s || 0)) || ((xa.e || 0) - (xb.e || 0)) || (a.t - b.t); });
    // (The same moment saved twice shows once.)
    bms = bms.filter(function (b, i) { return !bms.slice(0, i).some(function (o) { return o.k === b.k && Math.abs(o.t - b.t) < 3 && (o.note || '') === (b.note || ''); }); });
    var bare = bms.every(function (b) { var x = V.entry(b.k); return !b.note && !(x && x.t === 'episode'); });
    bs.innerHTML = '<h2' + (isShow ? '' : ' class="sr-only"') + '>' + V.t('Your bookmarks') + '</h2><ul class="bms' + (bare ? ' bare' : '') + '">' + bms.map(function (b) { var x = V.entry(b.k); return '<li><button class="btn sm" data-bm="' + b.id + '">' + V.icon('play') + ' ' + V.fmtDur(b.t) + '</button><span>' + (x && x.t === 'episode' ? '<b>' + V.esc(V.epLabel(x)) + '</b> ' : '') + V.esc(b.note || '') + '</span></li>'; }).join('') + '</ul>';
    bs.onclick = function (e) { var b = e.target.closest('[data-bm]'); if (!b) return; var bm = bms.filter(function (x) { return x.id === b.dataset.bm; })[0]; V.play(V.entry(bm.k), { startAt: bm.t }); };
    if (!isShow) showTab('bm', true, bms.length);
  }
  drawBookmarks();

  // ---- More like this: everything here that's alike (TMDB's picks, then by genre, makers, cast…: lib/alike.js),
  // and under it "More": what's like those, and so on — each press goes one step further out.
  var alike = null;
  function loadAlike() {
    if (alike) return;
    var host = V.$('.tp-alike', view);
    alike = { shown: [it.k], last: [] };
    host.innerHTML = '<div class="spinner"></div>';
    var here = function () { return document.documentElement.contains(host); };
    var take = function (keys) {
      var items = keys.map(V.entry).filter(function (x) { return x && (x.t === 'movie' || x.t === 'show') && !V.inList('hidden', x.k) && alike.shown.indexOf(x.k) < 0; });
      items.forEach(function (x) { alike.shown.push(x.k); });
      if (items.length) alike.last = items.map(function (x) { return x.k; });
      return items;
    };
    // (The server's answer, topped up with the same kind of guess made here when it has only a few.)
    var ask = function (body, fallback) {
      return V.api('/api/alike', { body: body }).then(function (r) {
        var keys = (r && r.keys) || [];
        return keys.length >= 24 ? keys : keys.concat(fallback().filter(function (k) { return keys.indexOf(k) < 0; }));
      }).catch(function () { return fallback(); });
    };
    // (Made here: by genres and category.)
    var localOf = function (seeds) {
      var out = [];
      seeds.forEach(function (k) { var x = V.entry(k); if (x) V.similar(x, 40).forEach(function (y) { if (out.indexOf(y.k) < 0) out.push(y.k); }); });
      return out;
    };
    ask({ k: it.k }, function () { return localOf([it.k]); }).then(function (keys) {
      if (!here()) return;
      var items = take(keys);
      // (Every part under the other: one with nothing in it isn't there at all.)
      if (!items.length && stack) { host.innerHTML = ''; V.$('.tp-panel[data-panel=more] > .tp-ph', view).hidden = true; if (V.$('.tp-col', view).hidden) showTab('more', false); return; }
      if (!items.length) { host.innerHTML = '<p class="dim">' + V.t('Nothing in your lists is much like this.') + '</p>'; return; }
      host.innerHTML = '<div class="grid poster tp-alike-grid" data-list></div><div class="tp-alike-more"><button class="btn" data-alike-more>' + V.icon('plus') + ' ' + V.t('More') + '</button><span class="dim small">' + V.t('Like the ones above') + '</span></div>';
      var g = V.$('.tp-alike-grid', host);
      // (Every part shown at once — a film's page, and any on a TV: two whole lines first, three on a phone, the rest
      // under More. The server's 80 made a wall of posters above the cast and the details; sixteen, whatever the
      // width, left two on a line of their own — and were eight lines on a phone.)
      var cols = 0;
      try { cols = String(getComputedStyle(g).gridTemplateColumns || '').split(' ').filter(function (x) { return parseFloat(x) > 0; }).length; } catch (e) {}
      var some = cols > 1 ? cols * (cols > 3 ? 2 : 3) : 14;
      var queue = stack && items.length > some ? items.splice(some) : [];
      g._items = items;
      g.innerHTML = items.map(function (x) { return V.card(x); }).join('');
      var btn = V.$('[data-alike-more]', host);
      btn.onclick = function () {
        if (btn.disabled) return;
        var hadFocus = document.activeElement === btn;
        if (queue.length) {
          var next = queue.splice(0, some), at = g.children.length;
          g.insertAdjacentHTML('beforeend', next.map(function (x) { return V.card(x); }).join(''));
          g._items = g._items.concat(next);
          if (hadFocus && g.children[at]) g.children[at].focus();
          return;
        }
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner sm"></span> ' + V.t('Finding more');
        ask({ keys: alike.last.slice(0, 24), skip: alike.shown }, function () { return localOf(alike.last.slice(0, 12)); }).then(function (more) {
          if (!here()) return;
          var add = take(more);
          if (!add.length) { V.$('.tp-alike-more', host).innerHTML = '<p class="dim">' + V.t('That’s everything alike.') + '</p>'; return; }
          var first = g.children.length;
          g.insertAdjacentHTML('beforeend', add.map(function (x) { return V.card(x); }).join(''));
          g._items = g._items.concat(add);
          btn.disabled = false;
          btn.innerHTML = V.icon('plus') + ' ' + V.t('More');
          if (hadFocus && g.children[first]) g.children[first].focus();
        });
      };
    });
  }

  // The first tab: the one chosen last time on this page, else Episodes (a series), Bookmarks (a film with some),
  // else Details.
  var first = isShow ? 'eps' : !tabBtn('bm').hidden ? 'bm' : 'details';
  select(wanted && tabBtn(wanted) && !tabBtn(wanted).hidden ? wanted : first);
  // (Stacked: every part that has something in it shows, More like this straight away.)
  if (stack) {
    tabsEl.hidden = true;
    V.$$('.tp-panel', view).forEach(function (pn) { var b = tabBtn(pn.dataset.panel); pn.hidden = !b || b.hidden; });
    loadAlike();
  }
  // (Until the remembered tab has something in it — the cast and reviews come a moment later — it isn't forgotten.)
  if (wanted && cur !== wanted) tabMemo[it.k] = wanted;
});

// ---------------------------------------------------------------- new episodes
V.newEpsOf = function (sk) { var n = S.data && S.data.newEps && S.data.newEps[sk]; return n && n.n ? n : null; };
V.newEpsLabel = function (sk) { var n = V.newEpsOf(sk); return !n ? '' : n.n > 1 ? V.t('{n} new episodes', { n: n.n }) : V.t('New episode'); };
V.isNewEpisode = function (sk, k) { var n = V.newEpsOf(sk); return !!(n && n.eps && n.eps.indexOf(k) >= 0); };

// ---------------------------------------------------------------- film series ("Part of the X Collection")
V.drawCollection = function (box, it, drawn) {
  V.api('/api/collection/' + encodeURIComponent(it.k)).then(function (c) {
    if (!c || !c.parts || c.parts.length < 2) return;
    box.hidden = false;
    if (drawn) drawn();
    var next = null;
    c.parts.forEach(function (p) { var x = p.k && V.entry(p.k); if (!next && x && V.pctOf(x.k) < 1) next = x; });
    box.innerHTML = '<div class="col-h"><h2>' + V.esc(c.name) + '</h2><span class="dim">' + V.t('{have} of {count} here', { have: c.have, count: c.parts.length }) + '</span><span class="sp"></span>' +
      (next ? '<button class="btn" data-col-next>' + V.icon('play') + ' ' + (V.progressOf(next.k) ? V.t('Continue the series') : V.t('Watch in order')) + '</button>' : '') + '</div>' +
      '<ol class="col-parts">' + c.parts.map(function (p, i) {
        var x = p.k && V.entry(p.k);
        var cur = x && x.k === it.k;
        var pct = x ? V.pctOf(x.k) : 0;
        var body = '<span class="cp-art" style="--tint:' + V.tint(p.title) + '">' + (p.poster || (x && x.i) ? '<img src="' + V.esc((x && x.i) || p.poster) + '" alt="" loading="lazy" referrerpolicy="no-referrer" data-rm>' : '') + (pct >= 1 ? '<span class="cp-done">' + V.icon('check') + '</span>' : '') + (pct > 0 && pct < 1 ? '<span class="bar"><i style="width:' + pct * 100 + '%"></i></span>' : '') + '</span>' +
          '<span class="cp-n num">' + (i + 1) + '</span><span class="cp-t">' + V.esc(p.title) + '</span><span class="dim small">' + (p.year || (p.released ? '' : V.t('Coming soon'))) + (x ? '' : (p.released ? ' ' + V.t('· not in your lists') : '')) + '</span>';
        return '<li class="' + (x ? 'have' : 'missing') + (cur ? ' cur' : '') + '">' + (x ? '<a href="' + V.hrefOf(x) + '">' + body + '</a>' : '<div>' + body + '</div>') + '</li>';
      }).join('') + '</ol>';
    var nb = V.$('[data-col-next]', box);
    if (nb) nb.onclick = function () { V.play(next); };
  }).catch(function () {});
};

// ---------------------------------------------------------------- do the details fit what's here?
/**
 * The server measures a title's copies against its TMDB details (/api/title/:k/fit): each copy's length against TMDB's
 * running time, the provider's cast against TMDB's, the name and year. When they don't fit, the page says its details
 * may be another film's or series' — with a way to pick the right one. The Details tab lists how long the copies run.
 * facts(rows): rows for the Details tab.
 */
V.titleFit = function (view, it, d, facts) {
  V.api('/api/title/' + encodeURIComponent(it.k) + '/fit').then(function (r) {
    if (!r || !view.isConnected) return;
    var known = (r.copies || []).filter(function (c) { return c.len > 0; });
    if (known.length && r.tmdb && r.tmdb.d && facts) {
      var ok = known.filter(function (c) { return c.cls === 'match'; }).length;
      var lens = known.map(function (c) { return V.fmtLen(c.len); }).filter(function (x, i, a) { return a.indexOf(x) === i; }).slice(0, 4);
      facts([[V.t('Copies'), V.esc(known.length === 1 ? V.t('Runs {lens}', { lens: lens[0] }) : V.plural(known.length, 'copy', 'copies') + ' · ' + lens.join(', ')) +
        '<span class="dim small"> ' + V.t('· {x} TMDB’s', { x: (ok === known.length ? (known.length === 1 ? V.t('the same as') : V.t('all the same as')) : ok ? V.t('{ok} the same as', { ok: ok }) : V.t('none the same as')) }) + ' ' + V.esc(V.fmtLen(r.tmdb.d)) +
        (ok && ok < known.length ? ' ' + V.t('(those play first)') : '') + '</span>']]);
    }
    if (r.level !== 'warn' || V.$('.tp-fitwarn', view)) return;
    var box = document.createElement('div');
    box.className = 'tp-fitwarn';
    box.setAttribute('role', 'note');
    box.innerHTML = V.icon('info') + '<div><b>' + (it.t === 'show' ? V.t('These details may not be for this series') : V.t('These details may not be for this film')) + '</b>' +
      '<span class="small">' + (r.reasons || []).map(function (x) { return V.esc(V.tm(x)); }).join(' ') + '</span>' +
      (S.profile.kids ? '' : '<button class="linkish" data-fitfix>' + V.t('Find the right one') + '</button>') + '</div>';
    var after = V.$('.tp-credits', view);
    if (!after) return;
    after.parentNode.insertBefore(box, after.nextSibling);
    var b = V.$('[data-fitfix]', box);
    if (b) b.onclick = function () { V.fixDetails(it, d); };
  }).catch(function () {});
};

// ---------------------------------------------------------------- "Wrong poster or details?"
V.fixDetails = function (it, d) {
  var load = function (dlg, q) {
    var list = V.$('.fix-list', dlg);
    list.innerHTML = '<div class="spinner"></div>';
    V.api('/api/item/' + encodeURIComponent(it.k) + '/matches' + (q ? '?q=' + encodeURIComponent(q) : '')).then(function (r) {
      if (!r.options.length) { list.innerHTML = '<p class="dim">' + V.t('Nothing found. Try another title below.') + '</p>'; return; }
      var head = r.copyLen ? '<p class="dim small fix-len">' + V.t('The copies here run {copyLen}.', { copyLen: V.fmtLen(r.copyLen) }) + '</p>' : '';
      list.innerHTML = r.options.map(function (o, i) {
        return '<button class="fix-opt' + (o.current ? ' cur' : '') + '" data-i="' + i + '"><span class="fo-art">' + (o.poster ? '<img src="' + V.esc(o.poster) + '" alt="" loading="lazy" referrerpolicy="no-referrer" data-rm>' : '') + '</span><span class="fo-b"><b>' + V.esc(o.title) + '</b> <span class="dim">' + (o.year || '') + ' · ' + (o.type === 'tv' ? V.t('Series') : V.t('Movie')) + (o.runtime ? ' · ' + V.fmtLen(o.runtime) : '') + (o.current ? ' ' + V.t('· shown now') : '') + '</span>' +
          (o.fits ? '<span class="badge fo-fits">' + V.icon('check') + ' ' + V.t('Same length as the copies here') + '</span>' : '') +
          (o.original && o.original !== o.title ? '<span class="dim small">' + V.esc(o.original) + '</span>' : '') + '<span class="small clamp3">' + V.esc(o.plot || V.t('No description.')) + '</span></span></button>';
      }).join('');
      if (head) list.insertAdjacentHTML('afterbegin', head);
      list.onclick = function (e) {
        var b = e.target.closest('[data-i]');
        if (!b) return;
        var o = r.options[+b.dataset.i];
        save({ id: o.id, type: o.type }, dlg, o.title);
      };
    }).catch(function (e) { list.innerHTML = '<p class="err">' + V.esc(V.tm(e.message)) + '</p>'; });
  };
  var save = function (body, dlg, label) {
    V.api('/api/item/' + encodeURIComponent(it.k) + '/match', { body: body }).then(function (r) {
      Object.assign(it, r.item);
      V.toast(body.none ? V.t('Details removed for everyone') : V.t('Fixed for everyone — now showing “{label}”', { label: label }));
      if (dlg && dlg._finish) dlg._finish();
      // (TMDB's cast, logo and facts kept from before would be the old title's for five minutes.)
      if (V.titleMoreForget) V.titleMoreForget(it.k);
      V.router.refresh();
    }).catch(V.fail);
  };
  V.dialog({
    title: V.t('Which one is “{n}”?', { n: it.n }), wide: true,
    body: '<p class="dim">' + V.t('Pick the right one and everyone in the household gets the correct poster, description, cast and recommendations.') + '</p><div class="fix-list"></div>' +
      '<form class="inline fix-q"><input class="input" placeholder="' + V.t('Search for another title') + '" value="' + V.esc(it.n) + '"><button class="btn">' + V.t('Search') + '</button></form>',
    actions: [{ label: V.t('None of these'), fn: function (dlg) { save({ none: true }, dlg); } }, { label: V.t('Cancel') }],
    onOpen: function (dlg) {
      load(dlg);
      V.$('.fix-q', dlg).onsubmit = function (e) { e.preventDefault(); load(dlg, V.$('.fix-q input', dlg).value.trim()); };
    },
  });
};

/** "2008-02-10" → "10 Feb 2008" (an episode's first showing, from TMDB). */
/** "Airs tomorrow", "Airs Thu 12 Nov", "Airs 3 Feb 2027" (short: without "Airs"), from TMDB's "2026-11-12". */
V.airsOn = function (d, short) {
  var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(d || '');
  if (!m) return '';
  var day = new Date(+m[1], +m[2] - 1, +m[3]), now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var n = Math.round((day - today) / 86400e3), txt;
  try {
    if (n === 0) txt = V.t('today'); else if (n === 1) txt = V.t('tomorrow');
    else if (n > 1 && n < 7) txt = day.toLocaleDateString(V.locale, { weekday: 'long' });
    else txt = day.toLocaleDateString(V.locale, n > 0 && n < 300 ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
  } catch (e) { txt = d; }
  return short ? txt.charAt(0).toUpperCase() + txt.slice(1) : V.t('Airs {txt}', { txt: txt });
};
var airF = null, airL = '';
V.epAirDate = function (d) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ''));
  if (!m) return '';
  // (One formatter kept: a season has 25 of these, and each looked up its language and options again.)
  try { if (!airF || airL !== V.locale) { airF = new Intl.DateTimeFormat(V.locale, { day: 'numeric', month: 'short', year: 'numeric' }); airL = V.locale; } return airF.format(new Date(+m[1], +m[2] - 1, +m[3])); } catch (e) { return d; }
};

/**
 * 3.0.0: a title's ratings from other places (server.js /api/title/:k/ratings, from MDBList) as small badges:
 * IMDb 7.8 (412K), Rotten Tomatoes 92% (fresh or rotten), Audience 88%, Metacritic 74, Letterboxd 3.9. A badge opens
 * that site's page for the title when MDBList gave its address — not on a kids profile, nor on a TV (no way back).
 */
V.titleRatingsHtml = function (list) {
  var SHORT = { imdb: 'IMDb', tomatoes: 'RT', popcorn: V.t('Audience'), metacritic: 'Metacritic', letterboxd: 'Letterboxd', trakt: 'Trakt', rogerebert: 'Ebert', myanimelist: 'MAL' };
  var votes = function (n) { return !n ? '' : n >= 1e6 ? (Math.round(n / 1e5) / 10) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n); };
  var links = !(S.profile && S.profile.kids) && !V.tvMode;
  return list.map(function (r) {
    var v = r.src === 'imdb' || r.src === 'letterboxd' || r.src === 'rogerebert' || r.src === 'myanimelist' ? String(r.value) : r.src === 'metacritic' ? String(r.value) : r.value + '%';
    var cls = r.src + (r.src === 'tomatoes' ? (r.value >= 60 ? ' fresh' : ' rotten') : r.src === 'metacritic' ? (r.value >= 61 ? '' : r.value >= 40 ? ' mixed' : ' bad') : '');
    var title = r.label + ': ' + v + (r.src === 'imdb' || r.src === 'letterboxd' || r.src === 'rogerebert' ? ' ' + V.t('out of') + ' ' + (r.src === 'imdb' ? 10 : r.src === 'rogerebert' ? 4 : 5) : r.src === 'metacritic' ? ' ' + V.t('out of 100') : '') + (r.votes ? ' ' + V.t('({n} ratings)', { n: r.votes.toLocaleString(V.locale) }) : '');
    var inner = '<span class="rt-src">' + V.esc(SHORT[r.src] || r.label) + '</span>' + V.esc(v) + (r.src === 'imdb' && r.votes ? ' <span class="rt-votes">' + votes(r.votes) + '</span>' : '');
    return links && r.url ? '<a class="rt-chip ' + cls + '" href="' + V.esc(r.url) + '" target="_blank" rel="noopener noreferrer" title="' + V.esc(title) + '">' + inner + '</a>' : '<span class="rt-chip ' + cls + '" title="' + V.esc(title) + '">' + inner + '</span>';
  }).join('');
};
