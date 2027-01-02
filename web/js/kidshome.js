/* A child's side of the app (3.2.0): on a kids profile Home begins with what they were watching, as big pictures that
   play at the first press, then the shows they watch most, and a few rows to choose from; Movies, Series and Live TV are
   one wall of big pictures each, the best known first. No banner, no moods, nothing to set (family.js: the menu). Settings → Look → "Simple pages for children" (off: the same
   pages as everyone). What a child may see is decided on the server (lib/catalog.js, lib/forkids.js), not here. */
'use strict';
(function () {
  /** Is this a child's profile, with the simple pages? (By itself: up to the age limit "Kids". A teenager's has the usual ones.) */
  V.kidMode = function () {
    var on = S.data && S.data.prefs ? S.data.prefs.kidSimple : false;
    return !!(S.profile && S.profile.kids) && (on === true || (on !== false && !S.profile.teen));
  };

  /**
   * The player's settings on a child's simple pages: all but what marks the intro for the whole household, and what plays on
   * in another app, where nobody counts the time.
   */
  V.kidMenu = function (main) {
    if (!V.kidMode()) return main;
    var not = [V.t('Mark intro / credits'), V.t('Open in another app')];
    return main.filter(function (x) { return not.indexOf(x.label) < 0; });
  };

  // For children first, and of those the best known: with what TMDB calls "Kids" before what the whole family likes.
  var known = function (x) {
    var g = x.gn || [], kid = g.indexOf('Kids') >= 0, fam = g.indexOf('Family') >= 0, drawn = g.indexOf('Animation') >= 0;
    return (x.kd ? 100 : 0) + (x.fm || 0) + (x.i ? 5 : -30) + (kid && drawn ? 9 : kid || (fam && drawn) ? 6 : fam ? 2 : 0) - (g.indexOf('Drama') >= 0 ? 4 : 0);
  };
  var hiddenOf = function () { var h = {}; (S.data.hidden || []).forEach(function (k) { h[k] = 1; }); return h; };

  // ------------------------------------------------------------ channels: once each, with a picture where there is one
  // (Cartoon channels are other channels at night: "Cartoon Network" has comedies for grown-ups on from the evening. The
  // server marks those programmes, x: lib/forkids.js. The channel isn't shown meanwhile, and a child still watching when
  // one begins — at five in the afternoon in some places — is told.)
  var bare = function (n) { return String(n || '').replace(/^\s*24\s*\/\s*7\s*[:|-]?\s*/i, '').replace(/[\s_]*[\[(]?\b(?:HD|FHD|UHD|4K|SD|RAW)\b[\])]?\s*$/i, '').trim(); };
  var nice = function (n) { return n === n.toUpperCase() && n.length > 4 ? n.toLowerCase().replace(/(^|[\s&\-(\/])([a-zà-ÿ])/g, function (m, a, b) { return a + b.toUpperCase(); }).replace(/\b(Tv|Bbc|Cbbc|Hbo|Pbs|Rte|Ytv|Uk|Usa|Xd|Jr)\b/g, function (m) { return m === 'Jr' ? 'Jr.' : m.toUpperCase(); }) : n; };
  var channels = function () {
    return V.browseMemo('kid.live', function () {
      var pics = {}, seen = {}, out = [];
      S.shows.forEach(function (x) { if (x.kd && x.i) { var n = V.norm(x.n); if (!pics[n] || (x.fm || 0) > (pics[n].fm || 0)) pics[n] = x; } });
      S.live.forEach(function (c) {
        if (c.ev || c.evc) return;
        // (The same channel from several providers, or for another coast: once, the one with a guide.)
        var name = bare(c.n).replace(/[\s(\[]+(?:east|west|national|usa|uk|\+1)[)\]]*$/i, ''), n = V.norm(name).replace(/^bbc \d /, '').replace(/\bjunior\b/, 'jr').replace(/ channel$/, ''), had = seen[n];
        if (had) { if (!had.c.E && c.E) had.c = c; if (name.length < had.name.length) had.name = nice(name); return; }
        seen[n] = { c: c, name: nice(name), show: pics[n] || pics[n.replace(/^the /, '')] || null, pics: pics };
        out.push(seen[n]);
      });
      return out;
    }).filter(function (x) { return !(x.c.lk && V.parental && !V.parental.open(x.c)); }).map(function (x) {
      var now = V.epg.nowNext(x.c).now;
      if (now && now.ph) now = null;
      return { x: x, now: now, late: !!(now && now.x) };
    }).filter(function (o) { return !o.late; });
  };
  /** A channel's tile: the poster of what's on, or of the series it shows all day; its own picture when there's neither. */
  var channelTile = function (o) {
    var c = o.x.c, show = (o.now && o.x.pics[V.norm(o.now.t.replace(/[:\-–].*$/, ''))]) || (o.now && o.x.pics[V.norm(o.now.t)]) || (o.now ? null : o.x.show), left = o.now ? V.clamp((Date.now() - o.now.s) / (o.now.e - o.now.s), 0.01, 0.99) : 0;
    // (With a poster it's drawn as a title is; pressed, it's the channel: V.cardClick goes by the key.)
    var name = show && o.now ? o.now.t : o.x.name, sub = show && o.now ? o.x.name : o.now ? o.now.t : '';
    return { it: Object.assign({}, c, show ? { t: 'movie', i: show.i, i2: show.i2 } : null, { n: name, no: 0, ad: 0, cu: 0 }), opts: { shape: 'poster', noLive: true, progress: left, sub: sub, label: name + (sub ? ', ' + sub : '') }, play: true };
  };
  /** What's on moves on while the page is open. */
  var keepOn = function (box, tiles) {
    var t = setInterval(function () {
      if (!box.isConnected) return clearInterval(t);
      if (document.hidden) return;
      var by = {};
      tiles().forEach(function (o) { by[o.x.c.k] = o; });
      V.$$('a.card', box).forEach(function (a) {
        var o = by[a.getAttribute('data-k')];
        if (!o) { if (document.activeElement !== a) a.hidden = true; return; } // (something for grown-ups has begun there: until it's over)
        a.hidden = false;
        var x = channelTile(o), d = document.createElement('div');
        d.innerHTML = V.card(x.it, x.opts);
        if (V.$('.card-t', d).textContent !== V.$('.card-t', a).textContent) { a.innerHTML = d.firstChild.innerHTML; a.setAttribute('aria-label', d.firstChild.getAttribute('aria-label')); a.setAttribute('href', d.firstChild.getAttribute('href')); }
        else { var i = V.$('.bar i', a), j = V.$('.bar i', d); if (i && j) i.style.width = j.style.width; }
      });
    }, 60e3);
  };
  var favs = function () { var f = {}; (S.data.favs || []).forEach(function (k, i) { f[k] = 60 - Math.min(40, i); }); V.recentChannels().slice(0, 12).forEach(function (c, i) { f[c.k] = Math.max(f[c.k] || 0, 40 - i); }); return f; };
  var channelsInOrder = function () {
    var f = favs();
    return channels().map(function (o, i) { return { o: o, s: (f[o.x.c.k] || 0) + (o.now ? 20 : 0) + (o.x.c.kd ? 10 : 0) - i / 1e4 }; }).sort(function (a, b) { return b.s - a.s; }).map(function (x) { return x.o; });
  };

  var forGrown = function (it) {
    if (!it || !S.profile || !S.profile.kids) return false;
    if (it.t === 'catchup') return !!(it.prog && it.prog.x);
    var now = it.t === 'live' && V.epg.nowNext(V.entry(it.k) || it).now;
    return !!(now && now.x);
  };
  var play = V.play;
  V.play = function (it) {
    if (forGrown(it)) { overNow(it.t === 'catchup'); return; }
    return play.apply(this, arguments);
  };
  var overNow = function (was) {
    if (V.$('dialog.kid-over')) return;
    V.dialog({ cls: 'st-end kid-end kid-over', body: '<div class="st-end-b"><div class="st-moon">' + V.icon('moon') + '</div><h2>' + (was ? V.t('That’s for grown-ups') : V.t('That’s for grown-ups now')) + '</h2>' + (was ? '' : '<p>' + V.t('This channel is for children again later.') + '</p>') + '<div class="btn-row center"><button class="btn primary" data-ok>' + V.t('OK') + '</button></div></div>',
      onOpen: function (d, finish) { V.$('[data-ok]', d).onclick = function () { finish(); }; } });
  };
  setInterval(function () {
    var it = V.watch && V.watch.it;
    if (!it || it.t !== 'live' || !forGrown(it)) return;
    V.closePlayer();
    overNow();
  }, 30e3);

  // ------------------------------------------------------------ what they watch
  /** What's being watched, as the series' own picture (always the same one, for who can't read yet), playing on at a press. */
  var goingOn = function () {
    var need = [], out = V.continueWatching().slice(0, 14).map(function (c) {
      var show = c.it.t === 'episode' ? V.showOf(c.it) : null;
      if (c.it.lz && !c.it.u) need.push(c.it.k);
      var pic = show || c.it;
      return { it: Object.assign({}, c.it, { i: pic.i || c.it.i, i2: pic.i2 }), opts: { shape: 'poster', showName: true, sub: c.it.t === 'episode' ? V.epLabel(c.it) : '', progress: c.next ? 0 : undefined }, play: true, sk: show ? show.k : c.it.k };
    });
    if (need.length && V.fetchAddresses) V.fetchAddresses(need).catch(function () {}); // (a TV's catalogue has none: there by the time it's pressed)
    return out;
  };
  /** The series and films watched most in the last two months, but not those above. */
  var most = function (not) {
    var sc = {}, now = Date.now(), hid = hiddenOf();
    (S.data.history || []).forEach(function (h) {
      var it = V.entry(h.sk || h.k), k = h.sk || h.k;
      if (!it || (it.t !== 'show' && it.t !== 'movie') || not[k] || hid[k] || now - h.at > 60 * 86400e3) return;
      sc[k] = (sc[k] || 0) + Math.min(1500, h.s || 0) * (now - h.at < 14 * 86400e3 ? 2 : 1) + 60;
    });
    return Object.keys(sc).sort(function (a, b) { return sc[b] - sc[a]; }).slice(0, 14).map(V.entry);
  };
  /** Some of the best known not begun yet: others each day, the same all day. */
  var pick = function (list, id, n, not) {
    var hid = hiddenOf(), best = V.browseMemo('kid.best.' + id, function () { return V.topN(list, 160, function (x) { return x.kd && x.i ? known(x) : 0; }); });
    var begun = {};
    Object.keys(S.data.progress || {}).forEach(function (k) { begun[k] = 1; var s = S.data.progress[k].sk; if (s) begun[s] = 1; });
    var pics = {};
    var ok = best.filter(function (x) { if (hid[x.k] || begun[x.k] || not[x.k] || pics[x.i]) return false; pics[x.i] = 1; return true; }); // (one picture once: a series' parts are often a series each)
    // (Half from the 24 everybody knows, the rest from further down.)
    var seed = V.hash(id + S.profile.id + new Date().toDateString()), a = V.shuffle(ok.slice(0, 24), seed).slice(0, Math.ceil(n / 2)), b = V.shuffle(ok.slice(24), seed).slice(0, n - a.length);
    return a.concat(b);
  };

  // ------------------------------------------------------------ Home
  var home = function (view) {
    var hid = {}, rows = document.createElement('div'), used = {}, pinned = [];
    (S.data.home.hidden || []).forEach(function (x) { hid[x] = 1; });
    var isHid = hiddenOf(), free = function (it) { return it && !isHid[it.k]; };
    var add = function (o) { if (o.items) o.items.forEach(function (x) { var i = x.it || x; used[x.sk || i.sk || i.k] = 1; }); var el = V.row(o); if (el) rows.appendChild(el); return el; };
    rows.className = 'rows';
    view.classList.add('kid-page');
    view.innerHTML = '<h1 class="sr-only">' + V.t('Home') + '</h1>';
    view.appendChild(rows);
    var on = goingOn();
    if (!hid['continue']) add({ id: 'continue', title: V.t('Keep watching'), items: on, cls: 'kid-first' });
    var often = most(used);
    if (often.length >= 3) add({ id: 'kid-most', title: V.t('Watch again'), items: often, cardOpts: { sub: '' } });
    if (!hid.list) add({ id: 'list', title: V.t('My List'), items: (V.myListOrdered ? V.myListOrdered() : (S.data.list || []).map(V.entry)).filter(free).slice(0, 40), more: '#/mine', cardOpts: { sub: '' } });
    add({ id: 'kid-series', title: V.t('Series'), items: pick([S.shows], 'show', 24, used), more: '#/series', cardOpts: { sub: '' } });
    var chans = S.live.length && !hid.ontv ? channelsInOrder().filter(function (o, i) { return o.now || i < 8; }).slice(0, 16) : [];
    var tvRow = chans.length ? add({ id: 'kid-tv', title: V.t('On TV now'), items: chans.map(channelTile), more: '#/live', play: true, cls: 'kid-tv' }) : null;
    if (tvRow) { V.$('.row-scroll', tvRow)._items = chans.map(function (o) { return o.x.c; }); keepOn(tvRow, channels); }
    add({ id: 'kid-movies', title: V.t('Movies'), items: pick([S.movies], 'movie', 24, used), more: '#/movies', cardOpts: { sub: '' } });
    // (Rows a parent put there: a pinned category, a list.)
    (S.data.home.pinned || []).forEach(function (p) {
      var parts = p.split('|'), g = parts.slice(1).join('|'), m = (V.groupItems(parts[0], g) || []).filter(free).slice(0, 40);
      if (m.length) add({ id: 'pinned:' + p, title: V.smart ? V.smart.label(g, parts[0]) : g, items: m, play: parts[0] === 'live' || parts[0] === 'radio' });
    });
    if (V.homeRowBuilder) V.HOME_ROWS.forEach(function (r) { if (r.id.indexOf('xl:') === 0 && !hid[r.id]) V.homeRowBuilder(r.id, function (o) { add(Object.assign({}, o, { extra: '' })); }); });
    if (!rows.children.length) {
      rows.innerHTML = V.empty(S.items.length ? V.t('Nothing here yet') : V.t('Getting the channels and films ready…'), S.items.length ? V.t('Ask a grown-up to have a look.') : '', S.items.length ? '' : '<div class="spinner"></div>');
      if (!S.items.length) V.api('/api/catalog/state').then(function (st) { if (rows.isConnected && !S.items.length) setTimeout(function () { if (rows.isConnected && !S.items.length && st.total) V.emit('catalog-stale', {}); }, 5000); }).catch(function () {});
      return;
    }
    // (Drawn again as the episodes come in, the first picture may be another one now: the remote stays on the first, not nowhere.)
    if (V.tvMode) setTimeout(function () { if (rows.isConnected && (!document.activeElement || document.activeElement === document.body) && !V.$('dialog[open]') && !V.$('.popmenu') && !(V.watch && V.watch.it)) V.kidFocus(); }, 0);
    if (S.movies.length + S.shows.length > 20) {
      var f = document.createElement('div');
      f.className = 'kid-foot';
      f.innerHTML = '<button class="btn lg" data-home="surprise">' + V.icon('sparkle') + ' ' + V.t('Surprise me') + '</button>';
      V.$('button', f).onclick = surprise;
      view.appendChild(f);
    }
  };
  /** One of the best known, playing — not a question about which. */
  var surprise = function () {
    var l = pick([S.shows, S.movies], 'any' + Math.floor(Date.now() / 1000), 12, {});
    var it = l[Math.floor(Math.random() * l.length)];
    if (it) V.router.go(V.hrefOf(it));
  };

  // ------------------------------------------------------------ Movies, Series, Live TV: a wall of pictures
  var KINDS = [['', V.t('All')], ['Animation', V.t('Cartoons')], ['Adventure', V.t('Adventure')], ['Comedy', V.t('Funny')], ['Music', V.t('Music')], ['Documentary', V.t('Real life')]];
  var wall = function (view, r, list, title, id) {
    var g = r.q.get('kind') || '', hid = hiddenOf();
    var all = V.browseMemo('kid.wall.' + id, function () { 
      var pics = {};
      return list.map(function (x, i) { return { x: x, s: known(x) - i / 1e6 }; }).sort(function (a, b) { return b.s - a.s; }).map(function (o) { if (o.x.i && pics[o.x.i]) o.s -= 45; pics[o.x.i] = 1; return o; }) // (the same picture again: further down)
        .sort(function (a, b) { return b.s - a.s; }).map(function (o) { return o.x; });
    });
    var of = function (kind) { return all.filter(function (x) { return !hid[x.k] && (!kind || (x.gn || []).indexOf(kind) >= 0); }); };
    view.classList.add('kid-page');
    var kinds = KINDS.filter(function (k) { return !k[0] || (function () { for (var i = 0, n = 0; i < all.length; i++) if ((all[i].gn || []).indexOf(k[0]) >= 0 && ++n >= 12) return true; return false; })(); });
    view.innerHTML = V.pageHead(title) + (kinds.length > 2 ? '<div class="chips kid-kinds" role="group" aria-label="' + V.t('Kinds') + '">' + kinds.map(function (k) { return '<button type="button" class="chip' + (k[0] === g ? ' on' : '') + '" data-kind="' + k[0] + '" aria-pressed="' + (k[0] === g) + '">' + V.esc(k[1]) + '</button>'; }).join('') + '</div>' : '') + '<div class="kid-wall"></div>';
    var box = V.$('.kid-wall', view);
    var draw = function () { V.grid(box, of(g), { batch: 36, cardOpts: { sub: '' }, empty: '<h2>' + V.t('Nothing here yet') + '</h2>' }); };
    draw();
    view.addEventListener('click', function (e) {
      var b = e.target.closest('[data-kind]');
      if (!b) return;
      g = b.getAttribute('data-kind');
      V.$$('[data-kind]', view).forEach(function (x) { var is = x === b; x.classList.toggle('on', is); x.setAttribute('aria-pressed', String(is)); });
      try { history.replaceState(null, '', '#/' + id + (g ? '?kind=' + g : '')); V.router.current = location.hash; V.router.stack[V.router.stack.length - 1] = location.hash; } catch (e2) {}
      draw();
    });
  };
  var tv = function (view) {
    view.classList.add('kid-page');
    view.innerHTML = V.pageHead(V.t('Live TV')) + '<div class="kid-wall"></div>';
    var all = channelsInOrder(), opts = {};
    var g = V.grid(V.$('.kid-wall', view), all.map(function (o) { var t = channelTile(o); opts[t.it.k] = t.opts; return t.it; }), { batch: 24, cardOpts: function (it) { return opts[it.k]; }, empty: '<h2>' + V.t('Nothing here yet') + '</h2>' });
    g.classList.add('kid-tv');
    g._items = all.map(function (o) { return o.x.c; }); // (channel up and down goes through these)
    keepOn(g, channels);
  };

  /** My List: what they saved, then what they watched, as pictures. (Its tabs — queue, bookmarks — with the simple pages off.) */
  var mine = function (view) {
    var hid = hiddenOf(), seen = {}, saved = (V.myListOrdered ? V.myListOrdered() : (S.data.list || []).map(V.entry)).filter(function (x) { return x && !hid[x.k]; }), was = [];
    (S.data.history || []).forEach(function (h) { var it = V.entry(h.sk || h.k); if (it && (it.t === 'show' || it.t === 'movie') && !seen[it.k] && !hid[it.k] && was.length < 120) { seen[it.k] = 1; was.push(it); } });
    view.classList.add('kid-page');
    view.innerHTML = V.pageHead(V.t('My List')) + '<div class="kid-wall" data-w="0"></div>' + (was.length ? '<h2 class="kid-h">' + V.t('Watch again') + '</h2><div class="kid-wall" data-w="1"></div>' : '');
    V.grid(V.$('[data-w="0"]', view), saved, { batch: 36, cardOpts: { sub: '' }, empty: '<h2>' + V.t('Nothing here yet') + '</h2><p>' + V.t('Press + My List on something you like.') + '</p>' });
    if (was.length) V.grid(V.$('[data-w="1"]', view), was, { batch: 36, cardOpts: { sub: '' } });
  };
  /** Search before anything is typed: pictures, not words. */
  V.kidStart = function (box) {
    var used = {}, l = most(used).slice(0, 6);
    l.forEach(function (x) { used[x.k] = 1; });
    box.innerHTML = '<div class="kid-page"><h2 class="kid-h">' + V.t('Is it one of these?') + '</h2><div class="kid-wall"></div></div>';
    V.grid(V.$('.kid-wall', box), l.concat(pick([S.shows], 'show', 12, used), pick([S.movies], 'movie', 12, used)), { cardOpts: { sub: '' } });
  };

  /** Only the plain page: one with a category, a sort or a search in its address is the one everybody has. */
  var plain = function (r) { return V.kidMode() && !r.args.length && /^[^?]*(\?(kind=[^&]*)?)?$/.test(r.hash); };
  var over = function (name, fn) {
    var orig = V.routes[name];
    V.routes[name] = function (view, r) { if (plain(r)) return fn(view, r); return orig.apply(this, arguments); };
  };
  over('home', home);
  over('movies', function (view, r) { wall(view, r, S.movies, V.t('Movies'), 'movies'); });
  over('series', function (view, r) { wall(view, r, S.shows, V.t('Series'), 'series'); });
  over('live', tv);
  // (After home.js and browse.js; My List's own page comes later in the order: when it's asked for.)
  V.on('me', function () { if (!V._kidMine && V.routes.mine) { V._kidMine = 1; over('mine', mine); } });

  /** Where a remote starts on a child's Home, and where Back brings it: the first picture (it plays at the next press). */
  V.kidFocus = function () {
    if (!V.kidMode() || document.body.dataset.page !== 'home') return false;
    var a = V.$('#view .row a.card');
    if (!a) return false;
    window.scrollTo(0, 0);
    a.focus({ preventScroll: true });
    return true;
  };

  // (On a TV a title's page began with nothing chosen: OK did nothing until an arrow was pressed. Play, once it can be.)
  V.on('route', function (r) {
    if (!V.tvMode || !V.kidMode() || !r || r.name !== 'title') return;
    var n = 0, look = function () {
      var b = V.$('#view .tp-play'), at = document.activeElement;
      if (location.hash !== r.hash || (at && at !== document.body) || V.$('dialog[open]') || (V.watch && V.watch.it)) return;
      if (b && !b.disabled) b.focus({ preventScroll: true }); else if (++n < 24) setTimeout(look, 250);
    };
    setTimeout(look, 0);
  });

  // (Back on a child's TV stops what's playing — where they were is kept. It went on in a small window in the corner, with
  // its sound, and the window's cross is a long way for a remote.)
  var small = V.setMini;
  V.setMini = function (on) {
    small.apply(this, arguments);
    if (on && V.tvMode && V.kidMode()) setTimeout(function () { if (V.watch.it && V.watch.mini) { V.watch.mini = false; V.$('#player-layer').classList.remove('mini'); V.closePlayer(); } }, 0);
  };

  // ------------------------------------------------------------ search: by who's in it
  // (A child asks for Elsa, not for "Frozen", and writes it as it sounds.)
  var WHO = {
    'Frozen': 'elsa,anna,olaf,elsa and anna,let it go', 'Bluey': 'bluie,blooie,bluee,blue dog,bingo,bandit', 'PAW Patrol': 'marshall,rubble,skye,zuma,ryder,everest,pups,puppy patrol,paw patrole,paw petrol', 'Cars': 'lightning mcqueen,mcqueen,lightning,mater,tow mater', 'Toy Story': 'woody,buzz,buzz lightyear,forky,jessie and woody',
    'The Lion King': 'simba,mufasa,hakuna matata,timon,pumbaa,nala', 'Finding Nemo': 'nemo,clown fish', 'Finding Dory': 'dory', 'Monsters, Inc.': 'sully,sulley,mike wazowski', 'The Incredibles': 'jack jack,mr incredible', 'Despicable Me': 'gru,minion,minnions', 'Shrek': 'donkey,fiona,ogre', 'Kung Fu Panda': 'po,panda', 'How to Train Your Dragon': 'toothless,hiccup,night fury',
    'SpongeBob SquarePants': 'patrick,patrick star,squidward,mr krabs,sponge', 'Mickey Mouse': 'miky mouse,micky mouse,mickey,micky,mikey mouse,minnie,minnie mouse,goofy,pluto', 'Donald Duck': 'donald', 'Peppa Pig': 'george pig,daddy pig,peppa,pepa,piggy', 'Miraculous': 'cat noir,marinette,adrien', 'Pokémon': 'pikachu,ash,charizard,pokemans,pikatchu', 'Sonic': 'tails,knuckles,hedgehog', 'The Super Mario Bros. Movie': 'luigi,bowser,peach,yoshi,toad',
    'Moana': 'maui,te fiti', 'Tangled': 'rapunzel', 'Lilo & Stitch': 'stitch,stich', 'Winnie the Pooh': 'pooh,tigger,piglet,eeyore', 'Ben 10': 'ben ten', 'Teenage Mutant Ninja Turtles': 'turtles,ninja turtles,leonardo,donatello,raphael,michelangelo', 'Spider-Man': 'spidey,spider man,peter parker,miles morales', 'The Smurfs': 'smurf,smurfette,gargamel', 'My Little Pony': 'pony,ponies,twilight sparkle,rainbow dash,pinkie pie',
    'Thomas & Friends': 'thomas,thomas train,thomas the train,trains', 'Dora the Explorer': 'dora,swiper', 'Cocomelon': 'coco melon,jj,cocomellon', 'Encanto': 'mirabel,bruno,we dont talk about bruno', 'Trolls': 'poppy,branch', 'Ice Age': 'scrat,sid', 'Madagascar': 'alex the lion,penguins', 'Zootopia': 'judy hopps,nick wilde', 'Wreck-It Ralph': 'vanellope,ralph', 'Scooby-Doo': 'shaggy,scooby,scooby snack', 'Tom and Jerry': 'jerry,tom,tom and gery', 'Looney Tunes': 'bugs bunny,daffy duck,tweety,sylvester,road runner', 'The Little Mermaid': 'ariel,mermaid', 'Beauty and the Beast': 'belle', 'Aladdin': 'jasmine,genie', 'Harry Potter': 'hogwarts,hermione,dumbledore', 'Ninjago': 'lego ninja,kai,lloyd', 'Gabby\'s Dollhouse': 'gabby,gabbys,pandy', 'Power Rangers': 'rangers', 'The Lego Movie': 'emmet',
  };
  var who = null;
  var titleOf = function (q) {
    var n = V.norm(q);
    if (n.length < 2) return '';
    if (!who) { who = {}; Object.keys(WHO).forEach(function (t) { WHO[t].split(',').forEach(function (w) { who[V.norm(w)] = t; }); }); }
    if (Object.prototype.hasOwnProperty.call(who, n)) return who[n];
    return '';
  };
  var find = V.search.find;
  V.search.find = function (q, o) {
    var out = find.apply(this, arguments), t = V.kidMode() ? titleOf(q) : '';
    if (!t) return out;
    // (First those of that name, then what the word itself finds.)
    var f = find.call(this, t, o), first = f.slice(0, 12), seen = {}, rest = [], sc = (f.scores || []).slice(0, 12).map(function (s) { return s + 12; });
    first.forEach(function (x) { seen[x.k] = 1; });
    out.forEach(function (x, i) { if (!seen[x.k]) { rest.push(x); sc.push((out.scores || [])[i] || 0); } });
    var all = first.concat(rest);
    all.scores = sc; all.partial = out.partial || f.partial; // (how well each fits: searchpage.js puts them in order by it)
    return all;
  };
  V.kidWho = titleOf;
})();
