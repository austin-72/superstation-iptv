/* My List (2.9: Saved — with shared lists — Queue, Channels, Bookmarks, History — with your week).  */
'use strict';
V.savedDraw = null; // (Saved is on screen: drawn again, where it is, when something goes on the list or comes off it)
var savedT = null; // (once for things that come together: twenty watched films taken off at once)
V.on('data', function (f) {
  if ((f !== 'list' && f !== 'ratings') || !V.savedDraw) return;
  clearTimeout(savedT);
  savedT = setTimeout(function () { if (V.savedDraw && document.body.dataset.page === 'mine') V.savedDraw(); }, 0);
});
// (Shared lists: somebody has made one, or put something on it or taken it off. Nobody listened: it was there once the app was opened again. 3.4.0)
V.on('shared-lists', V.debounce(function () {
  if (!S.profile) return;
  var had = JSON.stringify(V.sharedLists());
  V.loadSharedLists().then(function () { if (JSON.stringify(V.sharedLists()) !== had) V.emit('shared-lists-in'); }).catch(function () {});
}, 1200));
V.on('shared-lists-in', function () {
  var h = location.hash;
  if (h.indexOf('#/mine/shared') === 0 || document.body.dataset.page === 'home') V.redraw(); else if (V.savedDraw && document.body.dataset.page === 'mine') V.savedDraw();
});
V.route('mine', function (view, r) {
  var tab = r.args[0] || 'list';
  if ((tab === 'queue' && V.areaOff('queue')) || (tab === 'week' && V.areaOff('viewing'))) tab = 'list'; // (switched off by the admin)
  if (['list', 'shared', 'queue', 'favs', 'bookmarks', 'history', 'week'].indexOf(tab) < 0) tab = 'list'; // (3.0.10: an address with none of these was an empty page)
  // 2.9: five tabs — Saved, Queue, Channels, Bookmarks, History. Shared lists are in Saved (and their own page from
  // there), and "Your week" is at the top of History (and its own page from there): the old addresses still open them.
  var tabs = [{ v: 'list', l: V.t('Saved'), also: 'shared' }].concat(V.queue && !V.areaOff('queue') ? [{ v: 'queue', l: V.t('Queue') + (V.queue.list().length ? ' (' + V.queue.list().length + ')' : '') }] : [], [{ v: 'favs', l: V.t('Channels') }, { v: 'bookmarks', l: V.t('Bookmarks') }, { v: 'history', l: V.tc('watched', 'History'), also: 'week' }],
    // (3.2.0: what's kept to watch has pages of its own, and they were only in the profile's menu.)
    V.dvr && V.dvr.visible() ? [{ v: 'recordings', l: V.t('Recordings'), href: '#/recordings' }] : [], V.downloads.list().length ? [{ v: 'downloads', l: V.t('Downloads'), href: '#/downloads' }] : []);
  var isOn = function (t) { return t.v === tab || t.also === tab; };
  view.innerHTML = V.pageHead(V.t('My List')) + '<div class="tabs" role="tablist">' + tabs.map(function (t) { return '<a role="tab" class="tab' + (isOn(t) ? ' on' : '') + '" aria-selected="' + isOn(t) + '" href="' + (t.href || '#/mine/' + t.v) + '">' + t.l + '</a>'; }).join('') + '</div><div class="tab-body"></div>';
  var body = V.$('.tab-body', view);
  V.savedDraw = null;
  if (tab === 'list') {
    savedPage(body, r);
  } else if (tab === 'queue' && V.queue && !V.areaOff('queue')) {
    V.queue.render(body);
  } else if (tab === 'favs') {
    var favs = S.data.favs.map(V.entry).filter(Boolean);
    if (!favs.length) body.innerHTML = V.empty(V.t('No favourite channels'), V.t('Use the heart on a channel to add it.'), '<div class="btn-row empty-acts"><a class="btn" href="#/live">' + V.t('Go to Live TV') + '</a></div>', 'heart');
    else { body.innerHTML = '<div class="ch-list" data-list></div>'; var box = V.$('.ch-list', body); box._items = favs; box.innerHTML = favs.map(V.channelRow).join(''); box.onclick = function (e) { var f = e.target.closest('[data-fav]'); if (f) { e.preventDefault(); V.toggle('favs', f.dataset.fav).then(function () { V.router.refresh(); }); return; } var row = e.target.closest('[data-k]'); if (row) { e.preventDefault(); V.play(V.entry(row.dataset.k), { list: favs }); } }; }
  } else if (tab === 'week' && !V.areaOff('viewing')) {
    body.innerHTML = '<div class="spinner"></div>';
    V.api('/api/me/week').then(function (w) {
      var days = w.days.slice(-7), prev = w.days.slice(0, 7);
      var sum = function (a, k) { return a.reduce(function (t, d) { return t + (d[k || 's'] || 0); }, 0); };
      var tot = sum(days), before = sum(prev);
      var max = Math.max.apply(null, days.map(function (d) { return d.s; }).concat([1]));
      var h = function (sec) { return sec >= 3600 ? V.fmtLen(sec).trim() : Math.round(sec / 60) + ' min'; };
      var kinds = [['movie', V.t('Movies')], ['episode', V.t('Series')], ['live', V.t('Live TV')], ['other', V.t('Other')]].filter(function (k) { return sum(days, k[0]) > 0; });
      body.innerHTML = '<section class="card-sec week"><h2>' + (tot ? h(tot) + ' ' + V.t('watched in the last 7 days') : V.t('Nothing watched in the last 7 days')) + '</h2>' +
        (before ? '<p class="dim">' + (Math.abs(tot - before) < 30 ? V.t('About the same as the week before') + '.' : (tot >= before ? h(tot - before) + ' ' + V.t('more') : h(before - tot) + ' ' + V.t('less')) + ' ' + V.t('than the week before.')) + '</p>' : '') +
        '<div class="week-bars" role="img" aria-label="' + V.t('Time watched per day') + '">' + days.map(function (d) {
          // (Built from its parts, not parsed: ES5 browsers read 'YYYY-MM-DDT12:00:00' as UTC — the next day east of UTC+12.)
          var dp = d.day.split('-'), dt = new Date(+dp[0], +dp[1] - 1, +dp[2], 12);
          return '<div class="wb"><span class="wb-v num">' + (d.s ? h(d.s) : '') + '</span><span class="wb-bar"><i style="height:' + Math.round(d.s / max * 100) + '%"></i></span><span class="wb-d">' + dt.toLocaleDateString(V.locale, { weekday: 'short' }) + '</span></div>';
        }).join('') + '</div>' +
        (kinds.length ? '<p>' + kinds.map(function (k) { return '<span class="chip">' + k[1] + ' <small>' + h(sum(days, k[0])) + '</small></span>'; }).join(' ') + '</p>' : '') +
        (w.top.length ? '<h3>' + V.t('Most watched') + '</h3><ol class="week-top">' + w.top.map(function (t) { var it = V.entry(t.k); return '<li>' + (it ? '<a href="' + V.hrefOf(it) + '">' + V.esc(it.n) + '</a>' : V.esc(t.n)) + ' <span class="dim">· ' + h(t.s) + '</span></li>'; }).join('') + '</ol>' : '') + '</section>';
    }).catch(function (e) { body.innerHTML = V.failed(e); });
  } else if (tab === 'bookmarks') {
    var bms = S.data.bookmarks;
    // (An episode is only known once its series has been opened here: after the page was loaded again each was "No longer
    // available". Found by its series, which the bookmark says now; an older one by what's been watched. 3.4.0)
    var hist = null, seriesOf = function (b) {
      var sk = b.sk || (S.data.progress[b.k] || {}).sk;
      if (!sk) { if (!hist) { hist = {}; S.data.history.forEach(function (h) { if (h.sk) hist[h.k] = h.sk; }); } sk = hist[b.k]; }
      var sh = sk ? V.entry(sk) : null;
      return sh && sh.t === 'show' ? sh : null;
    };
    var want = [];
    body.innerHTML = bms.length ? '<ul class="bm-list">' + bms.map(function (b) {
      var it = V.entry(b.k), sh0 = it ? null : seriesOf(b);
      if (sh0 && !sh0._eps && !sh0._bmAsked && want.indexOf(sh0) < 0) want.push(sh0);
      if (!it && sh0 && !sh0._eps) it = { t: 'movie', n: b.n || sh0.n, i: sh0.i }; // (until its episodes are here)
      var show = it && it.t === 'episode' ? V.showOf(it) : null;
      return '<li data-id="' + V.esc(b.id) + '">' + V.art(it ? it.i || (show || {}).i : '', b.n, 'art bm-art') + '<div class="bm-b"><b>' + V.esc(show ? show.n + ' · ' + V.epLabel(it) : (it ? it.n : b.n)) + '</b><span class="dim">' + V.t('at {t} ·', { t: V.fmtDur(b.t) }) + ' ' + V.fmtAgo(b.at) + '</span>' + (b.note ? '<p>' + V.esc(b.note) + '</p>' : '') + '</div>' +
        '<div class="bm-acts">' + (it ? '<button class="btn sm primary" data-bm="play">' + V.icon('play') + ' ' + V.t('Play') + '</button>' : '<span class="dim">' + V.t('No longer available') + '</span>') + '<button class="icon-btn" data-bm="note" aria-label="' + V.t('Edit note') + '">' + V.icon('edit') + '</button><button class="icon-btn" data-bm="share" aria-label="' + V.t('Send to someone') + '">' + V.icon('send') + '</button><button class="icon-btn" data-bm="del" aria-label="' + V.t('Delete') + '">' + V.icon('trash') + '</button></div></li>';
    }).join('') + '</ul>' : V.empty(V.t('No bookmarks yet'), V.t('While watching, press {icon} (or B) to bookmark a moment and add a note.', { icon: V.icon('bookmark', 'tiny') }), '', 'bookmark');
    want = want.slice(0, 12);
    if (want.length) Promise.all(want.map(function (sh) { sh._bmAsked = 1; return V.loadEpisodes(sh).catch(function () {}); })).then(function () { if (body.isConnected && document.body.dataset.page === 'mine') V.redraw(); });
    body.onclick = function (e) {
      var b = e.target.closest('[data-bm]'); if (!b) return;
      var id = b.closest('[data-id]').dataset.id;
      var bm = S.data.bookmarks.filter(function (x) { return x.id === id; })[0];
      if (!bm) { V.router.refresh(); return; } // (deleted on another device since this was drawn: bm.k threw)
      var it = V.entry(bm.k), act = b.dataset.bm, ser = !it && /^(play|share)$/.test(act) ? seriesOf(bm) : null;
      if (ser) { V.entryOf(bm.k, ser.k).then(function (x) { if (!x) V.toast(V.t('That episode isn’t available any more'), { error: true }); else if (act === 'play') V.play(x, { startAt: bm.t }); else V.shareDialog(x, { pos: bm.t }); }); return; }
      if (b.dataset.bm === 'play') V.play(it, { startAt: bm.t });
      else if (b.dataset.bm === 'note') V.prompt(V.t('Note'), { value: bm.note, max: 500 }).then(function (n) { if (n !== null) { V.editBookmark(id, n); V.router.refresh(); } });
      else if (b.dataset.bm === 'share' && it) V.shareDialog(it, { pos: bm.t });
      else if (b.dataset.bm === 'del') { V.removeBookmark(id); V.router.refresh(); }
    };
  } else if (tab === 'shared') {
    body.innerHTML = '<div class="spinner"></div>';
    V.loadSharedLists().then(function (soc) {
      var names = {};
      soc.profiles.forEach(function (p) { names[p.id] = p; });
      body.innerHTML = '<div class="page-tools"><button class="btn" data-new>' + V.icon('plus') + ' ' + V.t('New shared list') + '</button></div>' + (soc.lists.length ? '' : V.empty(V.t('No shared lists'), V.t('Shared lists are watchlists everyone in the household can add to — “Movie night”, “Kids’ favourites”…'), '', 'list'));
      soc.lists.forEach(function (l) {
        var items = l.items.map(function (x) { return V.entry(x.k); }).filter(Boolean);
        var sec = document.createElement('section');
        sec.className = 'shared-list';
        var owner = names[l.owner];
        sec.innerHTML = '<div class="row-h"><h2>' + V.esc(l.name) + '</h2><span class="dim">' + (owner ? V.t('by {name} ·', { name: V.esc(owner.name) }) + ' ' : '') + V.plural(items.length, 'title') + '</span><span class="sp"></span>' + (l.owner === S.profile.id || S.profile.admin ? '<button class="icon-btn" data-l-ren="' + V.esc(l.id) + '" aria-label="' + V.t('Rename') + '">' + V.icon('edit') + '</button><button class="icon-btn" data-l-del="' + V.esc(l.id) + '" aria-label="' + V.t('Delete list') + '">' + V.icon('trash') + '</button>' : '') + '</div><div class="grid-host"></div>';
        body.appendChild(sec);
        if (items.length) V.grid(V.$('.grid-host', sec), items); else V.$('.grid-host', sec).innerHTML = '<p class="dim">' + V.t('Add titles with the “…” menu on any movie or series.') + '</p>';
      });
      body.onclick = function (e) {
        var b;
        if (e.target.closest('[data-new]')) V.prompt(V.t('Name the shared list'), { placeholder: V.t('Movie night'), max: 60 }).then(function (n) { if (n) V.api('/api/lists', { body: { name: n } }).then(function () { V.router.refresh(); }).catch(V.fail); });
        else if ((b = e.target.closest('[data-l-del]'))) V.confirm(V.t('Delete this shared list for everyone?'), { ok: V.t('Delete'), danger: true }).then(function (ok) { if (ok) V.del('/api/lists/' + encodeURIComponent(b.dataset.lDel)).then(function () { V.router.refresh(); }).catch(V.fail); });
        else if ((b = e.target.closest('[data-l-ren]'))) V.prompt(V.t('Rename'), { max: 60, value: ((b.closest('section') && V.$('h2', b.closest('section'))) || {}).textContent || '' }).then(function (n) { if (n) V.put('/api/lists/' + encodeURIComponent(b.dataset.lRen), { name: n }).then(function () { V.router.refresh(); }).catch(V.fail); });
      };
    }).catch(function (e) { body.innerHTML = V.failed(e); });
  } else if (tab === 'history') {
    // Episodes of not-yet-opened Xtream shows are fetched in the background; wait for that first.
    if (S.warming && S.data.history.some(function (h) { return !V.entry(h.k) && h.sk; }) && !S._histWaited) {
      S._histWaited = true;
      body.innerHTML = '<div class="center"><span class="spinner"></span></div>';
      S.warming.then(function () { if (document.body.dataset.page === 'mine') V.router.refresh(); });
      return;
    }
    historyPage(body, r);
  }
});

/**
 * Saved (3.2.0: one line of chips, then the posters. It was two rows to scroll sideways, a heading, chips and a drop-down
 * list first — the first row with the same titles as the grid under it — and the household's lists under everything saved.)
 * Films and series alone, or what's not watched, what has new episodes, what's been seen; the order and a genre under
 * Filter; and Edit, which takes titles off with one press each.
 */
function savedPage(body, r) {
  var kind = r.q.get('k') || '', genre = r.q.get('genre') || '', st = { open: false, edit: false };
  var ORDERS = [['played', V.t('Recently played')], ['added', V.t('Recently added')], ['az', 'A–Z'], ['rating', V.t('Best rated')], ['year', V.t('Release year')]];
  var smart = V.smart && V.smart.on();
  var hash = function () { var q = []; if (kind) q.push('k=' + kind); if (genre) q.push('genre=' + encodeURIComponent(genre)); return '#/mine/list' + (q.length ? '?' + q.join('&') : ''); };
  var place = function () { history.replaceState(null, '', hash()); V.router.current = location.hash; V.router.stack[Math.max(0, V.router.stack.length - 1)] = V.router.current; };
  V.pageCleanup = function () { V.savedDraw = null; };
  var draw = V.savedDraw = function (focus) {
    if (!document.contains(body)) return;
    // Recently played first, then recently added (or liked) — or as chosen here (kept on this device).
    var lo = V.ls.get('myListOrder', '') || ((S.settings.smart || {}).listOrder || 'played');
    var base = V.myListOrdered ? V.myListOrdered(/^(played|added|az)$/.test(lo) ? lo : 'added').filter(Boolean) : S.data.list.map(V.entry).filter(Boolean);
    if (lo === 'rating' || lo === 'year') base = V.sortItems(base, lo);
    var prog = S.data.progress || {}, ne = S.data.newEps || {}, seen = V.startedKeys();
    // (Where each one is: the episode that's next, or how much of the film is left.)
    var where = {};
    V.continueWatching().forEach(function (c) { var it = c.it, sh = it && it.t === 'episode' ? V.showOf(it) : null, p = it && prog[it.k]; if (sh && !where[sh.k]) where[sh.k] = c.next ? V.t('Next: {ep}', { ep: V.epLabel(it) }) : V.epLabel(it) + (p && p.d ? ' · ' + V.fmtLeft(p.d - p.p) : ''); else if (it && p && p.d) where[it.k] = V.fmtLeft(p.d - p.p); });
    var KINDS = [['', V.t('All'), function () { return true; }], ['movie', V.t('Movies'), function (x) { return x.t === 'movie'; }], ['show', V.t('Series'), function (x) { return x.t === 'show'; }],
      ['new', V.t('New episodes'), function (x) { return x.t === 'show' && !!ne[x.k]; }], ['nw', V.t('Not watched yet'), function (x) { return !seen.has(x.k); }], ['done', V.t('Watched'), function (x) { return !!(prog[x.k] && prog[x.k].w); }]];
    KINDS.forEach(function (o) { o.n = base.filter(o[2]).length; });
    var cur = KINDS.filter(function (o) { return o[0] === kind && (o.n || !kind); })[0] || KINDS[0];
    kind = cur[0];
    var items = base.filter(cur[2]), gn = {}, of = function (x) { return (smart ? (x.sc || []).filter(function (c) { return c.indexOf('g:') === 0; }) : x.gn) || []; };
    items.forEach(function (x) { of(x).forEach(function (g) { gn[g] = (gn[g] || 0) + 1; }); });
    if (genre && !gn[genre]) genre = '';
    var shown = genre ? items.filter(function (x) { return of(x).indexOf(genre) >= 0; }) : items;
    var gName = function (g) { return smart ? V.smart.label(g, 'movie') : V.t(g); };
    // (Drawn again: the lines of chips stay as far along as they were, and the page where it was.)
    var y = window.scrollY, lines = {}, ae = document.activeElement, at = ae && body.contains(ae) && ae.closest('.card') ? Array.prototype.indexOf.call(ae.parentNode.children, ae.closest('.card')) : -1;
    V.$$('[data-line]', body).forEach(function (l) { lines[l.getAttribute('data-line')] = l.scrollLeft; });
    var shared = V.sharedLists ? V.sharedLists() : [], sharedOk = !(S.profile && S.profile.guest && !shared.length);
    body.innerHTML = '<div class="sr-bar lib-bar"><div class="chips lib-chips" data-line="kind" role="group" aria-label="' + V.t('Show') + '">' + KINDS.filter(function (o) { return o.n || !o[0]; }).map(function (o) { return V.filterChip('k', o[0], o[1], o[0] === kind, o.n); }).join('') +
      (sharedOk ? '<a class="chip" href="#/mine/shared">' + V.icon('users', 'tiny') + ' ' + V.t('Shared lists') + (shared.length ? ' <span class="dim">' + shared.length + '</span>' : '') + '</a>' : '') +
      (V.areaOff('wishlist') || (S.profile && S.profile.guest) ? '' : '<a class="chip" href="#/wishlist">' + V.icon('star', 'tiny') + ' ' + V.t('Wishlist') + '</a>') + '</div>' +
      (base.length ? '<button type="button" class="chip' + (st.edit ? ' on' : '') + ' mine-ed" data-edit aria-pressed="' + st.edit + '" aria-label="' + (st.edit ? V.t('Done') : V.t('Remove titles')) + '">' + V.icon(st.edit ? 'check' : 'edit', 'tiny') + '<span class="lib-fs">' + (st.edit ? V.t('Done') : V.t('Edit')) + '</span></button>' +
      '<button type="button" class="chip sr-f" data-addf aria-expanded="' + st.open + '">' + V.icon('sliders', 'tiny') + ' <span>' + V.t('Filter') + '<span class="lib-fs"> ' + V.t('& sort') + '</span></span></button>' : '') + '</div>' +
      (st.open ? '<div class="sr-filters lib-f">' + V.filterLine('sort', V.t('Sort'), ORDERS.map(function (o) { return V.filterChip('lo', o[0], o[1], o[0] === lo); }).join('')) +
        V.filterLine('genre', V.t('Genre'), Object.keys(gn).filter(function (g) { return !smart || V.smart.def(g); }).sort(function (a, b) { return gn[b] - gn[a]; }).map(function (g) { return V.filterChip('genre', g, gName(g), g === genre, gn[g]); }).join('')) + '</div>'
        : genre ? '<div class="chips lib-on"><button type="button" class="chip on" data-f="genre" data-v="' + V.esc(genre) + '" aria-label="' + V.t('Remove filter: {c}', { c: V.esc(gName(genre)) }) + '">' + V.esc(gName(genre)) + V.icon('x') + '</button></div>' : '') +
      (st.edit ? '<p class="dim mine-edh" role="status">' + V.t('Press a title to take it off your list.') + (kind === 'done' && shown.length > 1 ? ' <button type="button" class="btn sm" data-rm-all>' + V.t('Remove all {n}', { n: shown.length }) + '</button>' : '') + '</p>' : '') +
      '<div class="grid-host' + (st.edit ? ' mine-edit' : '') + '"></div><div class="mine-shared"></div>';
    Object.keys(lines).forEach(function (k) { var l = V.$('[data-line="' + k + '"]', body); if (l) l.scrollLeft = lines[k]; });
    var strip = V.$('.lib-chips', body), curC = V.$('.on', strip);
    if (curC && (curC.offsetLeft - strip.offsetLeft < strip.scrollLeft || curC.offsetLeft + curC.offsetWidth > strip.offsetLeft + strip.scrollLeft + strip.clientWidth - 24)) strip.scrollLeft = Math.max(0, curC.offsetLeft - strip.offsetLeft - Math.max(2, Math.min(34, (strip.clientWidth - curC.offsetWidth) / 2))); // (the one chosen in sight)
    var all = V.$('[data-rm-all]', body);
    if (all) all.onclick = function () { V.confirm(V.t('Take the {n} movies you’ve watched off your list?', { n: shown.length }), { ok: V.t('Remove') }).then(function (ok) { if (ok) removeAll(shown.slice()); }); };
    var grid = V.grid(V.$('.grid-host', body), shown, { cardOpts: function (x) { return where[x.k] ? { sub: where[x.k] } : lo === 'rating' && x.r ? { sub: '★ ' + (Math.round(V.starsOf(x) * 10) / 10) + (x.y ? ' · ' + x.y : '') } : {}; }, empty: '<h2>' + V.t('Your list is empty') + '</h2><p>' + V.t('Use {icon} on any movie or series to save it here.', { icon: V.icon('plus', 'tiny') }) + '</p><div class="btn-row empty-acts"><a class="btn" href="#/movies">' + V.t('Browse movies') + '</a><a class="btn" href="#/series">' + V.t('Browse series') + '</a></div>' });
    if (y) { if (grid && grid._upTo) for (var i = 0; i < 40 && document.documentElement.scrollHeight < y + window.innerHeight && grid.children.length < shown.length; i++) grid._upTo(grid.children.length + 30); window.scrollTo(0, y); }
    V.barOnWayUp(V.$('.lib-bar', body));
    // (The remote stays where it was: on the button pressed, or on the poster that took a removed one's place.)
    var f = focus ? V.$(focus, body) : at >= 0 && grid ? grid.children[Math.min(at, grid.children.length - 1)] || V.$('.lib-bar .chip', body) : null;
    if (f) f.focus({ preventScroll: true });
    V.panelBack(st.edit || st.open ? shut : null);
    if (base.length < 12 && shared.length) drawShared(V.$('.mine-shared', body), shared);
  };
  var shut = function () { var ed = st.edit; st.edit = st.open = false; draw(ed ? '[data-edit]' : '[data-addf]'); };
  // Shared lists: under yours while that's short; otherwise at their chip.
  var drawShared = function (box, ls) {
    box.innerHTML = '<div class="row-h"><h2>' + V.t('Shared lists') + '</h2><a class="row-more" href="#/mine/shared">' + V.t('Manage') + ' ' + V.icon('next') + '</a></div>';
    ls.forEach(function (l) { var el = V.row({ id: 'shared:' + l.id, title: l.name, items: l.items.map(function (x) { return V.entry(x.k); }).filter(Boolean) }); if (el) box.appendChild(el); });
    if (!V.$('section', box)) box.innerHTML = ''; // (none with anything this profile can see)
  };
  /** Off the list with one press, and back with another. (One that's here for its thumbs up loses that too, or it would still be here.) */
  var removeAll = function (its) {
    var d = S.data, liking = (S.settings.smart || {}).liked !== false;
    var was = its.map(function (it) { return { k: it.k, on: V.inList('list', it.k), r: liking && V.ratingOf(it.k) > 0 ? V.ratingOf(it.k) : 0 }; });
    Promise.all(was.map(function (w) { return Promise.all([w.on ? V.toggle('list', w.k, false) : false, w.r ? V.rate(w.k, 0) : 0]); })).then(function (x) {
      if (x[0][0]) return; // (not saved: it's on the list again, and said so)
      V.toast(its.length > 1 ? V.t('{n} removed', { n: its.length }) : V.t('Removed “{n}”', { n: its[0].n }), { action: { label: V.t('Undo'), fn: function () { if (S.data === d) was.forEach(function (w) { if (w.on) V.toggle('list', w.k, true); if (w.r) V.rate(w.k, w.r); }); } } });
    });
  };
  body.addEventListener('click', function (e) {
    var card = st.edit && e.target.closest('.mine-edit .card');
    if (card) { e.preventDefault(); e.stopPropagation(); card.focus({ preventScroll: true }); var it = V.entry(card.getAttribute('data-k')); if (it) removeAll([it]); return; }
    if (e.target.closest('[data-edit]')) { st.edit = !st.edit; st.open = false; draw('[data-edit]'); return; }
    if (e.target.closest('[data-addf]')) { st.open = !st.open; if (window.scrollY > 200) window.scrollTo(0, 0); draw('[data-addf]'); return; }
    var b = e.target.closest('[data-f]');
    if (!b) return;
    var f = b.getAttribute('data-f'), v = b.getAttribute('data-v');
    if (f === 'k') kind = v; else if (f === 'genre') genre = genre === v ? '' : v; else V.ls.set('myListOrder', v);
    place(); draw((b.closest('.lib-on') ? '[data-addf]' : '[data-f="' + f + '"][data-v="' + v.replace(/["\\]/g, '\\$&') + '"]'));
  }, true);
  // (Back on a remote, or Escape: Edit and the panel close, and not the page.)
  body.addEventListener('keydown', function (e) {
    if (!(e.key === 'Escape' || e.key === 'Esc' || e.key === 'GoBack' || e.key === 'BrowserBack' || e.keyCode === 10009 || e.keyCode === 461)) return;
    if (st.edit) { st.edit = false; draw('[data-edit]'); window.scrollTo(0, 0); } else if (st.open && e.target.closest('.lib-f')) { st.open = false; draw('[data-addf]'); } else return;
    e.preventDefault(); e.stopPropagation();
  });
  draw();
  if (V.loadSharedLists) { var had = JSON.stringify(V.sharedLists()); V.loadSharedLists().then(function () { if (JSON.stringify(V.sharedLists()) !== had && V.savedDraw === draw) draw(); }).catch(function () {}); }
}

/**
 * History (3.2.0): by day, a series' episodes of that day on one line, and what's on it opened with a press. It was a line for
 * every episode, under a tick box and a red button to clear it all, which filled the first screen of a phone.
 */
function historyPage(body, r) {
  var kind = r.q.get('k') || '', openG = {}, prog, groups;
  // Everything you've watched or started, newest first: history plus anything with a saved place.
  var collect = function () {
    prog = S.data.progress;
    var seenK = {}, hist = [];
    S.data.history.forEach(function (h) { if (!seenK[h.k]) { seenK[h.k] = 1; hist.push({ k: h.k, sk: h.sk, n: h.n, at: Math.max(h.at, (prog[h.k] || {}).at || 0), s: h.s }); } });
    Object.keys(prog).forEach(function (k) { if (!seenK[k]) { seenK[k] = 1; hist.push({ k: k, sk: prog[k].sk, n: prog[k].n, at: prog[k].at, s: 0 }); } });
    hist = hist.filter(function (h) { return V.entry(h.k) || (h.sk && S.byKey.get(h.sk)); }).sort(function (a, b) { return b.at - a.at; }).slice(0, 400);
    var by = {}, out = [];
    hist.forEach(function (h) {
      var it = V.entry(h.k), d = new Date(h.at), day = d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(), sk = it && it.t === 'episode' ? it.sk : !it ? h.sk : '';
      var id = day + '|' + (sk || h.k), g = by[id];
      if (!g) { g = by[id] = { id: id, day: day, at: h.at, t: sk ? 'show' : it.t, sk: sk, list: [] }; out.push(g); }
      g.list.push(h);
    });
    return out;
  };
  var pctOf = function (h) { var p = prog[h.k]; return !p ? 0 : p.w ? 1 : p.d ? Math.min(1, p.p / p.d) : 0; };
  var stateOf = function (h) { var p = prog[h.k], c = pctOf(h); return c === 1 && p.w ? V.t('Finished') : p && p.d ? V.fmtLeft(Math.max(0, p.d - p.p)) : ''; };
  var dayName = function (at) {
    var d = new Date(at), t = new Date(), days = Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400e3);
    return days <= 0 ? V.t('Today') : days === 1 ? V.t('Yesterday') : d.toLocaleDateString(V.locale, days < 7 ? { weekday: 'long' } : d.getFullYear() === t.getFullYear() ? { weekday: 'short', day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' });
  };
  var line = function (g, h, one) {
    var it = V.entry(h.k), sh = g.sk ? S.byKey.get(g.sk) || (it && V.showOf(it)) : null, c = pctOf(h), top = !one, n = g.list.length;
    var href = V.esc(V.hrefOf(sh || it)), name = sh ? sh.n : it.n, ep = it && it.t === 'episode' ? V.epLabel(it) + (it.et ? ' · ' + it.et : '') : '';
    var bits = [ep || (it ? V.TYPE_NAMES[it.t] : h.n || ''), stateOf(h), top ? V.fmtClock(h.at) : ''].filter(Boolean);
    return '<li data-g="' + V.esc(g.id) + '" data-h1="' + V.esc(h.k) + '"' + (one ? ' class="hist-one"' : '') + '>' + (one ? '' : V.tvMode ? V.art((it && it.i) || (sh || {}).i, name, 'art hist-art') : '<a class="hist-art" href="' + href + '" tabindex="-1" aria-hidden="true">' + V.art((it && it.i) || (sh || {}).i, name, 'art') + '</a>') +
      '<div class="hist-b">' + (one ? '<b>' + V.esc(ep || name) + '</b>' : '<b><a href="' + href + '">' + V.esc(name) + '</a></b>') + '<span class="dim">' + V.esc((one ? bits.slice(1) : bits).join(' · ')) + '</span>' +
      (c > 0 && c < 1 ? '<span class="bar"><i style="width:' + Math.round(c * 100) + '%"></i></span>' : '') +
      (top && n > 1 ? '<button type="button" class="linkish hist-more" data-h="more" aria-expanded="' + !!openG[g.id] + '">' + V.plural(n, 'episode') + ' ' + V.icon('next') + '</button>' : '') + '</div>' +
      '<button class="btn sm" data-h="play" aria-label="' + (c > 0 && c < 1 ? V.t('Resume') : V.t('Play')) + ' — ' + V.esc(name + (ep ? ' ' + ep : '')) + '">' + V.icon('play') + (c > 0 && c < 1 ? ' ' + V.t('Resume') : '') + '</button><button class="icon-btn" data-h="del" aria-label="' + V.t('Remove from history') + ' — ' + V.esc(name + (one && ep ? ' ' + ep : '')) + '">' + V.icon('x') + '</button></li>' +
      (top && n > 1 && openG[g.id] ? g.list.map(function (x) { return line(g, x, true); }).join('') : '');
  };
  var draw = function (focus) {
    if (!document.contains(body)) return;
    groups = collect();
    var n = { movie: 0, show: 0 }, paused = !!S.data.prefs.historyPaused, day = '';
    groups.forEach(function (g) { n[g.t] = (n[g.t] || 0) + 1; });
    var KINDS = [['', V.t('All')], ['movie', V.t('Movies')], ['show', V.t('Series')], ['live', V.t('Live TV')]].filter(function (o) { return !o[0] || n[o[0]]; });
    if (kind && !n[kind]) kind = '';
    var list = groups.filter(function (g) { return !kind || g.t === kind; }), wk = V.$('[data-wk]', body), wkT = wk ? wk.textContent : '', y = window.scrollY;
    body.innerHTML = '<div class="sr-bar lib-bar"><div class="chips lib-chips" role="group" aria-label="' + V.t('Show') + '">' + KINDS.map(function (o) { return V.filterChip('k', o[0], o[1], kind === o[0]); }).join('') +
      (V.areaOff('viewing') ? '' : '<a class="chip" href="#/mine/week">' + V.icon('chart', 'tiny') + ' ' + V.t('Your week') + '<span class="dim" data-wk>' + V.esc(wkT) + '</span></a>') + '</div>' +
      '<button type="button" class="chip" data-h="opts" aria-haspopup="menu" aria-label="' + V.t('Options') + '">' + V.icon('dots', 'tiny') + '</button></div>' +
      (paused ? '<p class="note">' + V.icon('info') + ' <span>' + V.t('History is paused: nothing new is remembered or used for recommendations.') + ' <button type="button" class="linkish" data-h="resume">' + V.t('Turn it on') + '</button></span></p>' : '') +
      (list.length ? list.map(function (g) {
        var h = g.day !== day ? (day ? '</ul>' : '') + '<h2 class="hist-day">' + V.esc(dayName(g.at)) + '</h2><ul class="hist">' : '';
        day = g.day;
        return h + line(g, g.list[0]);
      }).join('') + '</ul>' : V.empty(V.t('Nothing watched yet'), V.t('Things you watch (or start) show up here.'), '', 'clock'));
    if (y) window.scrollTo(0, y);
    var f = focus !== undefined && (typeof focus === 'number' ? V.$$('[data-h=del]', body)[Math.min(focus, V.$$('[data-h=del]', body).length - 1)] || V.$('.lib-bar .chip', body) : V.$(focus, body));
    if (f) f.focus({ preventScroll: true });
  };
  body.addEventListener('click', function (e) {
    var k = e.target.closest('[data-f=k]');
    if (k) { kind = k.getAttribute('data-v'); history.replaceState(null, '', '#/mine/history' + (kind ? '?k=' + kind : '')); V.router.current = location.hash; draw('[data-f=k][data-v="' + kind + '"]'); return; }
    var b = e.target.closest('[data-h]'); if (!b) return;
    var a = b.getAttribute('data-h'), li = b.closest('[data-g]'), g = li && groups.filter(function (x) { return x.id === li.getAttribute('data-g'); })[0];
    if (a === 'resume') { V.setPref('historyPaused', false); V.toast(V.t('History on')); draw('[data-h=opts]'); return; }
    if (a === 'opts') {
      var paused = !!S.data.prefs.historyPaused;
      V.menu(b, [{ label: V.t('Pause watch history'), hint: V.t('Nothing new is remembered or used for recommendations'), checked: paused, fn: function () { V.setPref('historyPaused', !paused); V.toast(!paused ? V.t('History paused') : V.t('History on')); draw('[data-h=opts]'); } },
        { label: V.t('Clear all history'), icon: 'trash', danger: true, fn: function () {
          V.confirm(V.t('Clear your whole watch history, progress and searches? Recommendations start over.'), { ok: V.t('Clear'), danger: true }).then(function (ok) { if (!ok) return; V.del('/api/history').then(function () { S.data.history = []; S.data.progress = {}; S.data.searches = []; V.router.refresh(); }).catch(V.fail); }); // (not cleared: say so)
        } }]);
      return;
    }
    if (!g) return;
    var h = g.list.filter(function (x) { return x.k === li.getAttribute('data-h1'); })[0], one = li.className === 'hist-one';
    if (a === 'more') { openG[g.id] = !openG[g.id]; draw('[data-g="' + g.id.replace(/["\\]/g, '\\$&') + '"] [data-h=more]'); return; }
    if (a === 'play') { var e2 = V.entry(h.k); if (e2) V.play(e2); else if (h.sk && S.byKey.get(h.sk)) V.router.go(V.hrefOf(S.byKey.get(h.sk))); return; }
    var at = V.$$('[data-h=del]', body).indexOf(b), gone = one ? [h] : g.list;
    b.disabled = true;
    Promise.all(gone.map(function (x) { return V.del('/api/history?k=' + encodeURIComponent(x.k)); })).then(function () {
      gone.forEach(function (x) { S.data.history = S.data.history.filter(function (y) { return y.k !== x.k && y.sk !== x.k; }); delete S.data.progress[x.k]; Object.keys(S.data.progress).forEach(function (p) { if (S.data.progress[p] && S.data.progress[p].sk === x.k) delete S.data.progress[p]; }); });
      draw(at);
    }).catch(function (er) { b.disabled = false; V.fail(er); });
  });
  draw();
  if (V.$('[data-wk]', body)) V.api('/api/me/week').then(function (w) { var t = (w.days || []).slice(-7).reduce(function (s, d) { return s + (d.s || 0); }, 0), el = V.$('[data-wk]', body); if (el && t) el.textContent = ' ' + V.fmtLen(t).trim(); }).catch(function () {});
}
