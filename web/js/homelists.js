/* Home rows from TMDB lists ("x of y here", See the whole list), the Wishlist, alerts in Messages →
   New for you, and the bell on series pages. Server side: lib/routes-p10.js. */
'use strict';
(function () {
  var HL = V.homeLists = { rows: [], avail: null, at: 0, pid: null, loading: null };
  var FOLLOW = { follow: [], mute: [], at: 0, pid: null };

  // ------------------------------------------------------------ loading the rows
  V.loadHomeLists = function (force) {
    if (!S.profile) return Promise.resolve();
    // (Another profile: its rows are asked for now — waiting on the last profile's answer, still on its way, left this
    // one's Home without them until the next page drawn after it.)
    if (HL.pid !== S.profile.id) { HL.rows = []; HL.at = 0; HL.pid = S.profile.id; HL.loading = null; syncDefs(); }
    if (!force && HL.loading) return HL.loading;
    if (!force && Date.now() - HL.at < 5 * 60e3) return Promise.resolve();
    var who = S.profile.id;
    HL.at = Date.now();
    var mine = HL.loading = V.api('/api/homelists').then(function (r) {
      if (!S.profile || S.profile.id !== who) return;
      var before = JSON.stringify(HL.rows);
      HL.fails = 0;
      HL.rows = r.rows || [];
      HL.avail = r.available || null;
      syncDefs();
      // A list still being fetched for the first time: look again shortly.
      // (One look at a time: each forced load that came meanwhile — a reconnect, a new catalogue — used to start a chain of its own.)
      if (HL.rows.some(function (x) { return x.loading; }) && !HL.again) HL.again = setTimeout(function () { HL.again = null; V.loadHomeLists(true); }, 6000);
      if (before !== JSON.stringify(HL.rows) && document.body.dataset.page === 'home') V.redraw();
    }).catch(function () {
      // (3.4.0: asked for again. One answer that didn't come, and Home was without these rows until something else had them loaded.)
      if (HL.loading !== mine) return;
      HL.at = 0; HL.fails = (HL.fails || 0) + 1;
      if (!HL.again && HL.fails < 6) HL.again = setTimeout(function () { HL.again = null; V.loadHomeLists(true); }, 3000 * HL.fails);
    }).then(function () { if (HL.loading === mine) HL.loading = null; });
    return mine;
  };
  /** The rows join the others in "Customise this page" (show / hide / order). */
  function syncDefs() {
    V.HOME_ROWS = V.HOME_ROWS.filter(function (r) { return r.id.indexOf('xl:') !== 0; });
    HL.rows.forEach(function (r) { V.HOME_ROWS.push({ id: r.id, name: r.name + ' · ' + V.t('list') }); });
  }
  var rowOf = function (id) { return HL.rows.filter(function (r) { return r.id === id; })[0] || null; };

  /** home.js asks for rows it doesn't know: these are ours. */
  V.homeRowBuilder = function (id, add) {
    if (id.indexOf('xl:') !== 0) return;
    var r = rowOf(id);
    if (!r) return;
    var hidden = new Set(S.data.hidden);
    var items = r.keys.map(V.entry).filter(function (it) { return it && !hidden.has(it.k); });
    add({ id: id, title: r.name, items: items, more: '#/homelist/' + encodeURIComponent(id), track: true, cls: 'hl-row',
      extra: '<span class="hl-count dim small">' + V.esc(hereText(r)) + '</span><button class="icon-btn sm hl-menu" data-hl-menu="' + V.esc(id) + '" aria-label="' + V.t('Options for {name}', { name: V.esc(r.name) }) + '">' + V.icon('dots') + '</button>' });
  };
  function hereText(r) { return r.total ? V.t('{here} of {total} here', { here: r.here, total: r.total }) : r.err ? V.t('Couldn’t load the list') : V.t('Loading…'); }

  V.homeFootExtra = function () { return '<button class="btn ghost" data-hl-add>' + V.icon('plus') + ' ' + V.t('Add a row from a list') + '</button>'; };

  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-hl-menu]');
    if (b) { e.preventDefault(); rowMenu(b, b.getAttribute('data-hl-menu')); return; }
    if (e.target.closest('[data-hl-add]')) { e.preventDefault(); V.addListRow(); }
  });

  function homeOrder() {
    return V.homeIds();
  }
  function rowMenu(btn, id) {
    var r = rowOf(id);
    if (!r) return;
    V.menu(btn, [
      { header: r.name },
      { label: V.t('See the whole list'), icon: 'list', fn: function () { V.router.go('#/homelist/' + encodeURIComponent(id)); } },
      { label: V.t('Move to the top'), icon: 'up', fn: function () { var o = homeOrder().filter(function (x) { return x !== id; }); o.unshift(id); S.data.home.order = o; V.saveHome(); V.router.refresh(); } },
      { label: V.t('Rename…'), icon: 'edit', fn: function () { V.prompt(V.t('Name this row'), { value: r.name, max: 80 }).then(function (n) { if (!n) return; V.put('/api/homelists/rows/' + encodeURIComponent(id), { name: n }).then(function () { V.loadHomeLists(true); }).catch(V.fail); }); } },
      { label: V.t('Hide this row'), icon: 'eyeoff', hint: V.t('Show it again in Customise this page'), fn: function () { var h = S.data.home; h.hidden = h.hidden || []; if (h.hidden.indexOf(id) < 0) h.hidden.push(id); V.saveHome(); V.router.refresh(); } }, // (hidden may be missing, as everywhere else that reads it guards)
      { sep: true },
      { label: V.t('Remove this row'), icon: 'trash', danger: true, fn: function () { removeRow(id); } },
    ], { align: 'left' });
  }
  function removeRow(id) {
    V.del('/api/homelists/rows/' + encodeURIComponent(id)).then(function () {
      HL.rows = HL.rows.filter(function (x) { return x.id !== id; });
      syncDefs();
      var h = S.data.home;
      h.order = (h.order || []).filter(function (x) { return x !== id; });
      h.hidden = (h.hidden || []).filter(function (x) { return x !== id; });
      V.saveHome();
      V.toast(V.t('Row removed'));
      if (document.body.dataset.page === 'home') V.router.refresh(); else if (/^#\/homelist\//.test(location.hash)) V.router.go('#/home'); // (its own page is gone)
    }).catch(V.fail);
  }

  // ------------------------------------------------------------ adding a row
  V.addListRow = function () {
    var av = HL.avail || {};
    // 3.0.2: MDBList's own lists, one press each (with an MDBList key): what's trending, popular, most watched…
    var OFFICIAL = [['trending', V.t('Trending')], ['popular', V.t('Popular')], ['most-watched-week', V.t('Most watched this week')], ['most-watched', V.t('Most watched')], ['anticipated', V.t('Most anticipated')], ['justwatch-streaming-charts', V.t('Top on streaming')], ['moviemeter', V.t('IMDb’s most popular')]];
    var ready = av.mdblist ? '<div class="hl-ready"><h3>' + V.t('Ready-made rows') + '</h3><p class="dim small">' + V.t('From MDBList, kept up to date every day. A row shows the ones that are here.') + '</p>' +
      '<div class="hl-ready-g">' + OFFICIAL.map(function (o) { return '<div class="hl-ready-r"><span>' + V.esc(o[1]) + '</span><button class="btn sm" data-hl-off="' + o[0] + ':movie">' + V.t('Movies') + '</button><button class="btn sm" data-hl-off="' + o[0] + ':show">' + V.t('Series') + '</button></div>'; }).join('') + '</div></div>' : '';
    var body = '<p class="dim">' + V.t('A row on your home page with the titles from a list that are here. It’s checked again every day.') + '</p>' + ready +
      '<label class="field"><span>' + V.t('Paste a list link') + '</span><div class="inline"><input class="input" data-hl-text placeholder="' + V.t('themoviedb.org/list/… , /collection/… or /keyword/…') + (av.mdblist ? ' ' + V.t(', mdblist.com/lists/…') : '') + '" autocomplete="off"><button class="btn primary" data-hl-go>' + V.t('Add') + '</button></div>' +
      '<small class="dim">' + V.t('A TMDB list (people share lists of Oscar winners, a director’s films…), a collection (every film of a series) or a keyword (“christmas”, “time travel”…){x}.', { x: (av.mdblist ? V.t('; or an MDBList list (mdblist.com has thousands: what’s trending this week, award winners, lists that follow Trakt’s and IMDb’s…)') : '') }) + '</small></label>' +
      // …or made by choosing: a genre, years, a rating, a language, a streaming service (TMDB's "discover").
      (av.tmdb ? '<details class="hl-build"><summary>' + V.t('Or make a row by choosing') + '</summary><div class="hl-build-b"><div class="spinner"></div></div></details>' : '') +
      '<p class="hl-msg err" role="alert" hidden></p>' +
      (av.tmdb ? '' : '<p class="note" data-need="tmdb">' + V.icon('info') + ' <span>' + V.t('TMDB lists aren’t available: they need a TMDB key.') + ' ' + (S.profile.admin ? V.t('Add a free one in <a href="#/admin/recs">Admin → Recommendations</a>.') : V.t('The admin can add a free one in Admin → Recommendations.')) + '</span></p>');
    V.dialog({
      title: V.t('Add a row'), wide: true, body: body,
      onOpen: function (d, finish) {
        var msg = V.$('.hl-msg', d), input = V.$('[data-hl-text]', d);
        var busy = false;
        var go = function (payload, btn) {
          if (busy) return;
          busy = true; msg.hidden = true;
          if (btn) btn.disabled = true;
          var note = V.toast(V.t('Fetching the list…'), { ms: 20000 });
          V.api('/api/homelists/rows', { body: payload }).then(function (res) {
            note();
            var id = res.row.id;
            var o = homeOrder().filter(function (x) { return x !== id; });
            var at = o.indexOf('continue');
            o.splice(at >= 0 ? at + 1 : 0, 0, id);
            S.data.home.order = o;
            S.data.home.hidden = (S.data.home.hidden || []).filter(function (x) { return x !== id; });
            V.saveHome();
            HL.rows = res.rows; syncDefs(); HL.at = Date.now();
            var r = rowOf(id);
            V.toast(res.existed ? V.t('That list is already on your home page.') : V.t('Added “{name}”', { name: res.row.name }) + (r ? ' — ' + hereText(r) : ''));
            finish(true);
            if (document.body.dataset.page === 'home') V.router.refresh(); else V.router.go('#/home');
          }).catch(function (e) {
            note();
            // TMDB isn't set up and the dialog already says so: point at that note rather than repeat it.
            var need = /TMDB key/.test(e.message) ? 'tmdb' : '';
            var shown = need && V.$('[data-need=' + need + ']', d);
            V.$$('[data-need]', d).forEach(function (x) { x.classList.remove('warn'); x.removeAttribute('role'); });
            if (shown) { msg.hidden = true; shown.classList.add('warn'); shown.setAttribute('role', 'alert'); V.announce(shown.textContent); return; }
            msg.textContent = V.tm(e.message); msg.hidden = false;
          }).then(function () { busy = false; if (btn) btn.disabled = false; });
        };
        V.$$('[data-hl-off]', d).forEach(function (b) { b.onclick = function () { go({ kind: 'mdblist-official', ref: b.getAttribute('data-hl-off') }, b); }; });
        V.$('[data-hl-go]', d).onclick = function (e) { var t = input.value.trim(); if (!t) { input.focus(); return; } go({ text: t }, e.currentTarget); };
        // The builder: its lists (genres, services) are fetched when it is first opened.
        var det = V.$('.hl-build', d), opts = null;
        var drawBuilder = function () {
          var box = V.$('.hl-build-b', d), keep = {};
          V.$$('[data-b]', box).forEach(function (el) { keep[el.getAttribute('data-b')] = el.value; });
          var type = keep.type === 'tv' ? 'tv' : 'movie';
          var sel = function (k, list, label) { return '<label class="field"><span>' + label + '</span><select class="input" data-b="' + k + '">' + list.map(function (o) { return '<option value="' + V.esc(o[0]) + '"' + (String(keep[k] || '') === String(o[0]) ? ' selected' : '') + '>' + V.esc(o[1]) + '</option>'; }).join('') + '</select></label>'; };
          var year = new Date().getFullYear(), years = [['', V.t('Any')]];
          for (var y = year; y >= 1930; y -= (y > 2000 ? 1 : 5)) years.push([String(y), String(y)]);
          var langs = [['', V.t('Any')]].concat(['en', 'es', 'fr', 'de', 'it', 'pt', 'ja', 'ko', 'zh', 'hi', 'ar', 'tr', 'ru', 'sv', 'da', 'no', 'nl', 'pl'].map(function (c) { return [c, V.langName(c) || c]; }));
          box.innerHTML = '<div class="hl-build-g">' +
            sel('type', [['movie', V.t('Movies')], ['tv', V.t('Series')]], V.t('What')) +
            sel('genre', [['', V.t('Any')]].concat(opts.genres[type].map(function (g) { return [g.id, g.name]; })), V.t('Genre')) +
            sel('genre2', [['', '—']].concat(opts.genres[type].map(function (g) { return [g.id, g.name]; })), V.t('And also')) +
            sel('from', years, V.t('From year')) + sel('to', years, V.t('To year')) +
            sel('stars', [['', V.t('Any')], ['6', V.t('6 and up')], ['7', V.t('7 and up')], ['7.5', V.t('7.5 and up')], ['8', V.t('8 and up')]], V.t('Rated (of 10)')) +
            sel('lang', langs, V.t('Made in')) +
            sel('service', [['', V.t('Any')]].concat(opts.services.map(function (x) { return [x.id, x.name]; })), V.t('Streaming on ({region})', { region: V.esc(opts.region) })) +
            sel('sort', [['popular', V.t('Most popular first')], ['rated', V.t('Best rated first')], ['newest', V.t('Newest first')]], V.t('Order')) +
            '</div><div class="btn-row"><button class="btn primary" data-hl-build>' + V.t('Add this row') + '</button></div>';
          V.$('[data-b=type]', box).onchange = drawBuilder;
          V.$('[data-hl-build]', box).onclick = function (e) {
            var v = function (k) { var el = V.$('[data-b=' + k + ']', box); return el ? el.value : ''; };
            var c = { type: v('type'), genres: [v('genre'), v('genre2')].filter(Boolean).map(Number), from: v('from'), to: v('to'), stars: v('stars'), lang: v('lang'), service: v('service'), sort: v('sort') };
            if (!c.genres.length && !c.from && !c.to && !c.stars && !c.lang && !c.service) { msg.textContent = V.t('Choose at least one thing for the row: a genre, years, a rating, a language or a service.'); msg.hidden = false; return; }
            go({ kind: 'tmdb-discover', ref: JSON.stringify(c) }, e.currentTarget);
          };
        };
        if (det) det.addEventListener('toggle', function () {
          if (!det.open || opts) return;
          V.api('/api/homelists/options').then(function (o) { opts = o; drawBuilder(); }).catch(function (er) { V.$('.hl-build-b', d).innerHTML = '<p class="err">' + V.esc(V.tm(er.message)) + '</p>'; });
        });
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); V.$('[data-hl-go]', d).click(); } });
        d.addEventListener('click', function (e) {
          if (e.target.closest('a[href^="#/"]')) finish(null);
        });
      },
    });
  };

  // ------------------------------------------------------------ the whole list
  V.route('homelist', function (view, r) {
    var id = r.args[0] || '';
    var show = r.q.get('show') || 'all';
    view.innerHTML = '<div class="hl-page"><div class="spinner"></div></div>';
    var box = V.$('.hl-page', view);
    var wishes = [];
    Promise.all([V.api('/api/homelists/rows/' + encodeURIComponent(id)), V.api('/api/wishlist').catch(function () { return { list: [] }; })]).then(function (res) {
      var L = res[0];
      wishes = res[1].list || [];
      draw(L);
    }).catch(function (e) { box.innerHTML = V.empty(e && e.status === 404 ? V.t('Not found') : V.t('Couldn’t load the list'), V.esc(V.tm(e.message)), '<div class="btn-row empty-acts">' + (e && e.status === 404 ? '' : '<button class="btn primary" data-again>' + V.t('Try again') + '</button>') + '<a class="btn" href="#/home">' + V.t('Home') + '</a></div>'); var ag = V.$('[data-again]', box); if (ag) ag.onclick = V.router.refresh; });

    function wishFor(x) { return wishes.filter(function (w) { return w.t === x.t && (x.tmdb && w.tmdb ? w.tmdb === x.tmdb : w.n.toLowerCase() === x.n.toLowerCase()); })[0] || null; }
    function draw(L) {
      var hidden = new Set(S.data.hidden);
      var items = L.items.map(function (x, i) { x.rank = i + 1; x.it = x.k ? V.entry(x.k) : null; return x; })
        // (Hidden by this profile, here since or before: left out. See lib/homelists.js fullView.)
        .filter(function (x) { return !x.hid && !(x.it && hidden.has(x.k)); });
      var total = Math.max(items.length, L.total - (L.items.length - items.length));
      var here = items.filter(function (x) { return x.it; }), missing = items.filter(function (x) { return !x.it; });
      var list = show === 'here' ? here : show === 'missing' ? missing : items;
      var src = { 'tmdb-list': V.t('TMDB list'), 'tmdb-collection': V.t('TMDB collection'), 'tmdb-keyword': V.t('TMDB keyword'), 'tmdb-discover': V.t('Made by choosing, from TMDB'), mdblist: V.t('MDBList list'), 'mdblist-official': V.t('From MDBList') }[L.kind] || V.t('List');
      box.innerHTML = V.pageHead(L.name, '<button class="btn" data-hl="refresh" aria-label="' + V.t('Check again') + '">' + V.icon('refresh') + ' <span class="hl-w">' + V.t('Check again') + '</span></button><button class="icon-btn" data-hl-menu="' + V.esc(L.id) + '" aria-label="' + V.t('Row options') + '">' + V.icon('dots') + '</button>') +
        '<p class="hl-sum"><b>' + here.length + ' ' + V.t('of {total} here', { total: total }) + '</b> <span class="dim">· ' + V.esc(src) + (L.listName && L.listName !== L.name ? ': ' + V.esc(L.listName) : '') + (L.at ? ' ' + V.t('· checked {at}', { at: V.fmtAgo(L.at) }) : '') + '</span></p>' +
        (L.err ? '<p class="note warn">' + V.icon('info') + ' ' + V.t('The last check failed: {err}', { err: V.esc(V.tm(L.err)) }) + '</p>' : '') +
        V.chips([{ v: 'all', l: V.t('Everything'), n: items.length }, { v: 'here', l: V.t('Here'), n: here.length }, { v: 'missing', l: V.t('Not here'), n: missing.length }], show, 'show') +
        (missing.length && show !== 'here' ? '<p class="dim small" data-area="wishlist">' + V.t('Titles that aren’t here can go on your <a href="#/wishlist">wishlist</a>: you’ll get an alert when one arrives.') + '</p>' : '') +
        '<div class="grid poster hl-grid" data-list></div>';
      var g = V.$('.hl-grid', box);
      g._items = here.map(function (x) { return x.it; });
      g.innerHTML = list.length ? list.map(function (x, i) { return x.it ? V.card(x.it, { rank: x.rank }) : missCard(x, i); }).join('') : '<div class="empty">' + (show === 'here' ? V.t('None of these are here yet.') : show === 'missing' ? V.t('Everything on this list is here.') : V.t('This list is empty')) + '</div>';
      box.onclick = function (e) {
        var c = e.target.closest('[data-show]');
        if (c) { show = c.getAttribute('data-show'); try { history.replaceState(null, '', '#/homelist/' + encodeURIComponent(id) + (show === 'all' ? '' : '?show=' + show)); } catch (x) {} draw(L); var f = V.$('[data-show="' + show + '"]', box); if (f) f.focus(); return; }
        if (e.target.closest('[data-hl=refresh]')) {
          var b = e.target.closest('[data-hl=refresh]'); b.disabled = true;
          V.api('/api/homelists/rows/' + encodeURIComponent(id) + '/refresh', { method: 'POST' }).then(function (L2) { V.toast(V.t('Checked')); V.loadHomeLists(true); draw(L2); }).catch(function (er) { b.disabled = false; V.fail(er); });
          return;
        }
        var m = e.target.closest('[data-miss]');
        if (m) {
          var x = list[+m.getAttribute('data-miss')];
          var w = wishFor(x);
          // (Off until the answer: a second press would add it twice, or remove it twice.)
          if (m.disabled || V.areaOff('wishlist')) return;
          m.disabled = true;
          var undo = function (er) { m.disabled = false; V.fail(er); };
          if (w) V.del('/api/wishlist/' + w.id).then(function () { wishes = wishes.filter(function (y) { return y !== w; }); V.toast(V.t('Removed from your wishlist')); redrawMiss(m, x); }).catch(undo);
          else V.api('/api/wishlist', { body: { t: x.t, n: x.n, y: x.y, tmdb: x.tmdb, p: x.p } }).then(function (res2) {
            if (res2.here) { V.toast(V.t('It’s here!')); V.router.go(V.hrefOf(V.entry(res2.here) || { t: x.t, k: res2.here })); return; }
            wishes.push(res2.item); V.toast(V.t('On your wishlist — you’ll get an alert when it arrives')); redrawMiss(m, x);
          }).catch(undo);
        }
      };
      function redrawMiss(el, x) { var i = el.getAttribute('data-miss'); el.outerHTML = missCard(x, i); var n = V.$('[data-miss="' + i + '"]', box); if (n) n.focus(); }
      // (i is the card's place in list, passed in: looking it up with list.indexOf for each card was quadratic on a long list.)
      function missCard(x, i) {
        var w = wishFor(x);
        var label = x.n + (x.y ? ' (' + x.y + ')' : '') + V.t(', not here.') + ' ' + (V.areaOff('wishlist') ? '' : w ? V.t('On your wishlist — press to remove') : V.t('Press to add to your wishlist'));
        return '<button class="card poster hl-miss' + (w ? ' wished' : '') + '" data-miss="' + i + '" aria-label="' + V.esc(label) + '" aria-pressed="' + !!w + '">' +
          '<div class="card-art" style="--tint:' + V.tint(x.n) + '"><span class="rank">' + x.rank + '</span>' + (x.p ? '<img src="' + V.esc(x.p) + '" alt="" loading="lazy" referrerpolicy="no-referrer" data-fallback="' + V.esc(V.initials(x.n)) + '" data-title="' + V.esc(x.n) + '">' : '<span class="card-tt big">' + V.esc(x.n) + '</span>') +
          '<span class="badges"><span class="badge">' + V.t('Not here') + '</span></span><span class="hl-wish">' + V.icon(w ? 'check' : 'plus') + '<span>' + (w ? V.t('Wishlist') : V.t('Wishlist')) + '</span></span></div>' +
          '<div class="card-meta"><div class="card-t truncate">' + V.esc(x.n) + '</div><div class="card-s truncate">' + V.esc([x.y, x.t === 'show' ? V.t('Series') : V.t('Movie')].filter(Boolean).join(' · ')) + '</div></div></button>';
      }
    }
  });

  // ------------------------------------------------------------ the wishlist
  V.route('wishlist', function (view) {
    var tmdbOn = !!S.settings.tmdb;
    var listsOn = tmdbOn; // (list rows need TMDB)
    view.innerHTML = V.pageHead(V.t('Wishlist')) + '<p class="dim">' + V.t('Movies and series that aren’t here yet. When one arrives you get an alert{x}.', { x: (S.data.prefs.wishlistAlerts === false ? ' ' + V.t('(they’re off in <a href="#/settings">Settings</a>)') : '') }) + '</p>' +
      (tmdbOn ? '<form class="wl-search" role="search"><input class="input" type="search" data-wq placeholder="' + V.t('Search for any movie or series') + '" aria-label="' + V.t('Search for any movie or series') + '" autocomplete="off"><button class="btn primary">' + V.icon('search') + ' ' + V.t('Search') + '</button></form><div class="wl-results" aria-live="polite"></div>'
        : '<p class="note">' + V.icon('info') + ' <span>' + V.t('Searching for any movie or series needs a free TMDB key.') + ' ' + (S.profile.admin ? V.t('Add one in <a href="#/admin/recs">Admin → Recommendations</a>.') : V.t('The admin can add one in Admin → Recommendations.')) + (listsOn ? ' ' + V.t('Until then, you can add titles that aren’t here from a list row’s “See the whole list” on Home.') : '') + '</span></p>') +
      '<h2 class="wl-h">' + V.t('On your wishlist') + '</h2><div class="wl-list"><div class="spinner"></div></div>' +
      '<div class="wl-import"><button class="btn sm" data-wl-import>' + V.icon('download') + ' ' + V.t('Import a watchlist…') + '</button><input type="file" accept=".csv,text/csv,text/plain" data-wl-file hidden aria-hidden="true" tabindex="-1"><span class="dim small">' + V.t('A file exported from Letterboxd (watchlist.csv) or IMDb (a list’s Export), or any CSV with a Title column.') + '</span></div>';
    var listBox = V.$('.wl-list', view), resBox = V.$('.wl-results', view);
    var wishes = [], results = [];
    // Import: the file is read here and its text sent — titles already here aren't added, nor ones already wished.
    var impBtn = V.$('[data-wl-import]', view), impFile = V.$('[data-wl-file]', view);
    impBtn.onclick = function () { impFile.value = ''; impFile.click(); };
    impFile.onchange = function () {
      var f = impFile.files && impFile.files[0];
      if (!f) return;
      if (f.size > 2e6) return V.toast(V.t('That file is too big for a watchlist (2 MB at most).'), { error: true });
      var rd = new FileReader(), again = false;
      rd.onerror = function () { V.toast(V.t('Couldn’t read that file.'), { error: true }); };
      rd.onload = function () {
        // (Saved by an older spreadsheet, not as UTF-8: every accent is a question mark, and no such title is ever found.)
        if (!again && String(rd.result || '').indexOf('\ufffd') >= 0) { again = true; rd.readAsText(f, 'windows-1252'); return; }
        impBtn.disabled = true;
        V.api('/api/wishlist/import', { body: { csv: String(rd.result || '') } }).then(function (r) {
          wishes = r.list; drawList();
          // (Their posters are being looked up: shown as they come, while this page is open.)
          if (r.looking) [4000, 12000, 30000].forEach(function (ms) { setTimeout(function () { if (document.contains(listBox) && !listBox.contains(document.activeElement)) load(); }, ms); });
          var from = { letterboxd: 'Letterboxd', imdb: 'IMDb', csv: V.t('the file') }[r.format] || V.t('the file');
          var parts = [V.tn(r.added, '{count} added from {from}', '{count} added from {from}', { count: V.plural(r.added, 'title'), from: from })];
          if (r.here) parts.push(V.t('{here} already here', { here: r.here }));
          if (r.already) parts.push(V.t('{already} already on your wishlist', { already: r.already }));
          if (r.skipped) parts.push(V.t('{skipped} left out (episodes or lines with no title)', { skipped: r.skipped }));
          if (r.full) parts.push(V.t('{full} didn’t fit: the wishlist is full', { full: r.full }));
          V.toast(parts.join(' · '), { ms: 9000, error: !!r.full && !r.added });
        }).catch(V.fail).then(function () { impBtn.disabled = false; impBtn.focus(); });
      };
      rd.readAsText(f);
    };
    var load = function () { return V.api('/api/wishlist').then(function (r) { wishes = r.list; drawList(); }).catch(function (e) { listBox.innerHTML = V.failed(e); }); };
    // (3.2.0: posters, as what search doesn't find here is shown: it was a line for each, with its buttons under it.)
    var poster = function (x, attr, state, sub, label) {
      var pic = x.p || (x.k && (V.entry(x.k) || {}).i); // (without one: its name, as on any other card)
      return '<button type="button" class="card poster sr-mi' + (state === 'here' ? ' here' : '') + '" ' + attr + ' aria-pressed="' + (state !== 'no') + '" aria-label="' + V.esc(x.n + (x.y ? ' (' + x.y + ')' : '') + ' — ' + label) + '"><div class="card-art"' + (pic ? '' : ' style="--tint:' + V.tint(x.n) + '"') + '>' + (pic ? V.art(pic, x.n, 'art') : '<span class="card-tt big">' + V.esc(x.n) + '</span>') +
        '<span class="sr-mw">' + V.icon(state === 'here' ? 'play' : state === 'on' ? 'check' : 'bell') + '</span></div><div class="card-meta"><div class="card-t">' + V.esc(x.n) + '</div><div class="card-s truncate">' + V.esc(sub) + '</div></div></button>';
    };
    var what = function (x) { return [x.y || '', x.t === 'show' ? V.t('Series') : V.t('Movie')].filter(Boolean).join(' · '); };
    var hereOf = function (x) { return x.k && V.entry(x.k); };
    function drawList() {
      if (!wishes.length) {
        listBox.innerHTML = '<p class="dim">' + (tmdbOn ? V.t('Nothing yet. Search above, or add titles that aren’t here from a list row’s “See the whole list” on Home.')
          : listsOn ? V.t('Nothing yet. Add a row from a list at the bottom of Home, then open its “See the whole list” to add the titles that aren’t here.')
          : V.t('Nothing yet.')) + '</p>';
        return;
      }
      // (What has arrived first.)
      var order = wishes.map(function (w, i) { return { w: w, i: i, here: hereOf(w) ? 1 : 0 }; }).sort(function (a, b) { return b.here - a.here || (a.here ? (b.w.gotAt || 0) - (a.w.gotAt || 0) : 0) || a.i - b.i; });
      listBox.innerHTML = '<div class="grid poster">' + order.map(function (o) { return poster(o.w, 'data-w="' + o.i + '"', o.here ? 'here' : 'on', o.here ? o.w.gotAt ? V.t('Arrived {gotAt}', { gotAt: V.fmtAgo(o.w.gotAt) }) : V.t('It’s here') : what(o.w), o.here ? V.t('It’s here') : V.t('Waiting')); }).join('') + '</div>';
    }
    function drawResults(q) {
      if (!results.length) { resBox.innerHTML = '<p class="dim">' + V.t('Nothing found for “{q}”.', { q: V.esc(q) }) + '</p>'; return; }
      resBox.innerHTML = '<h2 class="sr-only">' + V.t('Results') + '</h2><p class="dim small">' + V.t('Press one to be told when it arrives.') + '</p><div class="grid poster">' + results.map(function (x, i) {
        var it = hereOf(x), on = wishOf(x);
        return poster(x, 'data-wr="' + i + '"', it ? 'here' : on ? 'on' : 'no', it ? V.t('It’s here') : on ? V.t('On your wishlist') : what(x), it ? V.t('It’s here') : on ? V.t('On your wishlist') : V.t('Add to wishlist'));
      }).join('') + '</div>';
    }
    var wishOf = function (x) { return wishes.filter(function (w) { return w.id === x.wish || (w.tmdb && w.tmdb === x.tmdb); })[0] || null; };
    var form = V.$('.wl-search', view);
    // (As it's typed, a moment after the last letter; the button, or Enter, at once.)
    var input = V.$('[data-wq]', view), asked = '', ask = function () {
      var q = input.value.trim();
      if (q === asked) return;
      asked = q;
      if (q.length < 2) { results = []; resBox.innerHTML = ''; return; }
      if (!resBox.innerHTML) resBox.innerHTML = '<div class="spinner"></div>';
      V.api('/api/wishlist/search?q=' + encodeURIComponent(q)).then(function (r) { if (asked === q) { results = r.results; drawResults(q); } }).catch(function (er) { if (asked === q) { asked = ''; resBox.innerHTML = '<p class="err">' + V.esc(V.tm(er.message)) + '</p>'; } });
    };
    if (form) { form.onsubmit = function (e) { e.preventDefault(); ask(); }; input.addEventListener('input', V.debounce(ask, 450)); }
    var removeWish = function (w, again) {
      V.del('/api/wishlist/' + w.id).then(function () { wishes = wishes.filter(function (y) { return y !== w; }); drawList(); if (results.length) drawResults(asked); V.toast(V.t('Removed from your wishlist')); var f = again() || V.$('.wl-list button', view) || (V.device && V.device.touch ? null : input); /* (not a phone's keyboard, over the list) */ if (f) f.focus(); }).catch(V.fail);
    };
    view.addEventListener('click', function (e) {
      var b = e.target.closest('[data-wr]'), d = e.target.closest('[data-w]');
      if (b) {
        var i = +b.getAttribute('data-wr'), x = results[i], back = function () { return V.$('[data-wr="' + i + '"]', resBox); };
        if (hereOf(x)) { V.router.go(V.hrefOf(hereOf(x))); return; }
        if (b.disabled) return;
        b.disabled = true; // (until the answer: a second press would add it twice, or remove it twice)
        if (wishOf(x)) { removeWish(wishOf(x), back); return; }
        V.api('/api/wishlist', { body: x }).then(function (r) {
          if (r.here) { x.k = r.here; V.toast(V.t('It’s already here')); } else { wishes.unshift(r.item); x.wish = r.item.id; V.toast(V.t('On your wishlist — you’ll get an alert when it arrives')); drawList(); }
          drawResults(asked);
          var nb = back(); if (nb) nb.focus();
        }).catch(function (er) { b.disabled = false; V.fail(er); });
      } else if (d) {
        var w = wishes[+d.getAttribute('data-w')], it = hereOf(w);
        V.menu(d, [{ header: w.n }, it ? { label: V.t('Open'), icon: 'play', fn: function () { V.router.go(V.hrefOf(it)); } } : null,
          { label: V.t('Remove from your wishlist'), icon: 'trash', fn: function () { removeWish(w, function () { return null; }); } }]);
      }
    });
    load();
  });

  // ------------------------------------------------------------ alerts: Messages → New for you
  S.alertsUnread = 0;
  var setUnread = function (n) { S.alertsUnread = n || 0; V.updateUnread(); };
  var countAlerts = V.debounce(function () { if (S.profile) V.api('/api/alerts').then(function (r) { setUnread(r.unread); V.emit('alerts', r); }).catch(function () {}); }, 1500);
  V.on('rt:alerts', function (d) { if (S.data && d.newEps) S.data.newEps = d.newEps; setUnread(d.unread); });
  // Alerts that came while no device was open: shown once, next time the app opens.
  var takeUnseen = function () {
    V.api('/api/alerts/unseen').then(function (r) {
      setUnread(r.unread);
      var l = r.list || [];
      if (!l.length) return;
      var open = function () { V.router.go('#/messages/alerts'); };
      var nt = V.noteText(l[0]); // (in the app's language, as in New for you)
      if (l.length === 1) V.toast(nt.title + (nt.body ? ' — ' + nt.body : ''), { action: { label: V.t('Open'), fn: l[0].k && V.entry(l[0].k) ? function () { V.router.go(V.hrefOf(V.entry(l[0].k))); } : open }, ms: 10000 });
      else V.toast(V.t('{count} new things for you: {map}', { count: l.length, map: l.slice(0, 3).map(function (a) { return V.noteText(a).title; }).join(' · ') }), { action: { label: V.t('See all'), fn: open }, ms: 12000 });
    }).catch(function () {});
  };
  var lastPid = null;
  V.on('rt:connected', function () {
    if (!S.profile) return;
    var fresh = lastPid !== S.profile.id;
    lastPid = S.profile.id;
    if (fresh) { takeUnseen(); FOLLOW.at = 0; }
    // (3.2.0: not what has just been asked for as the app started: these were fetched three times at every start.)
    V.loadHomeLists(fresh && Date.now() - HL.at > 10e3);
  });
  var listsFor = '';
  V.on('catalog', function () { if (!S.profile) return; var v = S.profile.id + '|' + S.catalogVersion; if (v === listsFor) return; listsFor = v; V.loadHomeLists(true); }); // (the rest of the same one: the server's answer is the same)
  // (Somebody there — a press within the last minutes, or something playing —, or a notification of the device's own: told.
  // Else it's said again at the next press here, or when the app is next opened, unless another device has said it by then.)
  var missed = false;
  var someone = function () {
    if (document.hidden) { try { return !!window.Notification && Notification.permission === 'granted'; } catch (e) { return false; } }
    var v = V.watch.it && V.player && V.player.video;
    return Date.now() - V.watch.lastTouch < 3 * 60e3 || !!(v && !v.paused);
  };
  // (A film or a channel fills the screen: said once it's over or made small, not across the picture for nine seconds with a
  // button that took the remote, as a message isn't either. 3.4.0)
  var filmOn = function () { return !document.hidden && V.watch.it && !V.watch.mini && !V.watch.dock; };
  (function (orig) { V.notify = function (d) { if (d && (d.kind === 'episode' || d.kind === 'wish') && filmOn()) { missed = true; countAlerts(); return; } orig(d); countAlerts(); if (d && (d.kind === 'episode' || d.kind === 'wish')) { if (someone()) V.api('/api/alerts/seen', { method: 'POST' }).catch(function () {}); else missed = true; } }; })(V.notify);
  var back = function () { if (!missed || document.hidden || !S.profile || filmOn()) return; missed = false; setTimeout(takeUnseen, 900); };
  ['pointerdown', 'keydown'].forEach(function (n) { document.addEventListener(n, back, true); });
  document.addEventListener('visibilitychange', back);
  ['stopped', 'dock', 'route'].forEach(function (n) { V.on(n, function () { setTimeout(function () { if (Date.now() - V.watch.lastTouch < 3 * 60e3) back(); }, 600); }); }); // (stopped by somebody, not by the sleep timer)

  V.alertsPreview = function () { return S.alertsUnread ? V.plural(S.alertsUnread, 'new alert') : V.areaOff('wishlist') ? V.t('New episodes') : V.t('New episodes and wishlist arrivals'); };
  V.alertsThread = function (thread, done) {
    thread.innerHTML = '<header class="th-h"><a class="icon-btn back-btn" href="#/messages" aria-label="' + V.t('Back') + '">' + V.icon('back') + '</a><span class="avatar sm all">' + V.icon('bell') + '</span><h2>' + (V.areaOff('messages') ? V.t('New for you') : V.tc('messages', 'Updates')) + '</h2><span class="sp"></span><a class="btn sm" href="#/wishlist">' + V.t('Wishlist') + '</a></header><div class="msgs al-list" role="list"><div class="spinner"></div></div>';
    var box = V.$('.al-list', thread);
    var list = [];
    var draw = function () {
      box.innerHTML = list.length ? list.map(function (a) {
        var it = a.k && V.entry(a.k);
        return '<div class="al' + (a.read ? '' : ' unread') + '" role="listitem">' + V.art(a.i || (it && it.i), a.title, 'art al-art') + '<div class="grow"><b>' + V.esc(V.noteText(a).title) + '</b>' + (a.body ? '<div class="dim small">' + V.esc(V.noteText(a).body) + '</div>' : '') + '<div class="faint small">' + V.fmtAgo(a.at) + '</div></div>' +
          '<div class="al-acts">' + (it ? '<a class="btn sm primary" href="' + V.hrefOf(it) + '">' + V.t('Open') + '</a>' : '') + '<button class="icon-btn sm" data-al-del="' + a.id + '" aria-label="' + V.t('Delete this alert') + '">' + V.icon('x') + '</button></div></div>';
      }).join('') : '<p class="dim center">' + V.t('No alerts yet. You get one when a new episode of a series you watch arrives{x}.', { x: (V.areaOff('wishlist') ? '' : V.t(', or something on your <a href="#/wishlist">wishlist</a>')) }) + '</p>';
    };
    V.api('/api/alerts').then(function (r) {
      list = r.list; draw();
      if (r.unread) V.api('/api/alerts/read', { body: { all: true } }).then(function (x) { setUnread(x.unread); if (done) done(); }).catch(function () {});
    }).catch(function (e) { box.innerHTML = '<p class="err">' + V.esc(V.tm(e.message)) + '</p>'; });
    box.addEventListener('click', function (e) {
      var b = e.target.closest('[data-al-del]');
      if (b) V.del('/api/alerts/' + b.getAttribute('data-al-del')).then(function (r) { list = list.filter(function (a) { return a.id !== b.getAttribute('data-al-del'); }); draw(); setUnread(r.unread); }).catch(V.fail);
    });
  };

  // ------------------------------------------------------------ the bell on series pages
  var loadFollow = function () {
    if (FOLLOW.pid === S.profile.id && Date.now() - FOLLOW.at < 10 * 60e3) return Promise.resolve(FOLLOW);
    return V.api('/api/series-follow').then(function (r) { FOLLOW.follow = r.follow; FOLLOW.mute = r.mute; FOLLOW.at = Date.now(); FOLLOW.pid = S.profile.id; return FOLLOW; });
  };
  /** Followed without asking: in My List, or watched in the last 4 months (the server checks those anyway). */
  var autoFollow = function (sk) {
    if (V.inList('list', sk)) return true;
    var since = Date.now() - 120 * 86400e3;
    if (S.data.history.some(function (h) { return h.sk === sk && h.at > since; })) return true;
    var p = S.data.progress;
    return Object.keys(p).some(function (k) { return p[k].sk === sk && p[k].at > since; });
  };
  var stateOf = function (sk) {
    var muted = FOLLOW.mute.indexOf(sk) >= 0, explicit = FOLLOW.follow.indexOf(sk) >= 0;
    return { on: !muted && (explicit || autoFollow(sk)), explicit: explicit, muted: muted, auto: autoFollow(sk) };
  };
  var bellLabel = function (on) { return on ? V.t('Alerts for new episodes are on') : V.t('Get an alert for new episodes'); };
  V.bellButton = function (it, pill) {
    if (it.t !== 'show') return '';
    var st = FOLLOW.pid === S.profile.id ? stateOf(it.k) : { on: autoFollow(it.k) };
    if (FOLLOW.pid !== S.profile.id || Date.now() - FOLLOW.at > 10 * 60e3) loadFollow().then(function () { var b = V.$('[data-a=bell]'); if (b) paint(b, stateOf(it.k).on); }).catch(function () {});
    // (pill: with its name beside it — a title's page.)
    if (pill) return '<button type="button" class="tp-pill" data-a="bell" aria-pressed="' + st.on + '" title="' + bellLabel(st.on) + '">' + V.icon(st.on ? 'bellf' : 'bell') + '<span>' + (st.on ? V.t('Alerts on') : V.t('Alerts')) + '</span></button>';
    return '<button class="icon-btn lg" data-a="bell" aria-pressed="' + st.on + '" title="' + bellLabel(st.on) + '" aria-label="' + bellLabel(st.on) + '">' + V.icon(st.on ? 'bellf' : 'bell') + '</button>';
  };
  function paint(b, on) {
    b.setAttribute('aria-pressed', String(on)); b.title = bellLabel(on);
    if (b.classList.contains('tp-pill')) { b.innerHTML = V.icon(on ? 'bellf' : 'bell') + '<span>' + (on ? V.t('Alerts on') : V.t('Alerts')) + '</span>'; return; }
    b.innerHTML = V.icon(on ? 'bellf' : 'bell'); b.setAttribute('aria-label', bellLabel(on));
  }
  V.toggleBell = function (it, b) {
    loadFollow().then(function () {
      var st = stateOf(it.k);
      // On → off: forget an explicit follow, or mute one that's followed because you watch it. Off → on: the reverse.
      var want = st.on ? (st.auto ? false : null) : (st.auto ? null : true);
      return V.put('/api/series-follow/' + encodeURIComponent(it.k), { on: want }).then(function () {
        FOLLOW.follow = FOLLOW.follow.filter(function (x) { return x !== it.k; });
        FOLLOW.mute = FOLLOW.mute.filter(function (x) { return x !== it.k; });
        if (want === true) FOLLOW.follow.push(it.k);
        if (want === false) FOLLOW.mute.push(it.k);
        var on = stateOf(it.k).on;
        paint(b, on);
        V.toast(on ? (S.data.prefs.newEpisodeAlerts === false ? V.t('Following — but new-episode alerts are off in Settings') : V.t('You’ll get an alert when a new episode arrives')) : V.t('No alerts for this series'));
      });
    }).catch(V.fail);
  };
})();
