/* Your own channel lists: favourites in your order, groups you make ("Sports", "Kids"…), and which group Live TV and
   the guide open on. Kept with the profile's settings, so they follow you to every device. */
'use strict';
(function () {
  var MAX_LISTS = 30, MAX_CH = 500;
  V.myLists = function () { var l = V.pref('chanLists'); return Array.isArray(l) ? l : []; };
  var save = function (lists) { V.setPref('chanLists', lists); };
  var types = function (type) { return type === 'radio' ? ['radio'] : type === 'any' ? ['live', 'radio'] : ['live']; };
  var ofType = function (type) { var ts = types(type); return function (c) { return c && ts.indexOf(c.t) >= 0; }; };

  /** Favourite channels in your order (ones you haven't placed yet go after, newest first). */
  V.favChannels = function (type) {
    var order = V.pref('favOrder') || [];
    var pos = {};
    order.forEach(function (k, i) { pos[k] = i; });
    // (Ties go by their place in favs: older TV browsers' sort isn't stable past 10 items, and scrambled the unplaced ones.)
    return S.data.favs.map(V.entry).filter(ofType(type)).map(function (c, i) { return { c: c, i: i }; }).sort(function (a, b) {
      var x = pos[a.c.k], y = pos[b.c.k];
      if (x === undefined && y === undefined) return a.i - b.i;
      if (x === undefined) return 1;
      if (y === undefined) return -1;
      return x - y || a.i - b.i;
    }).map(function (o) { return o.c; });
  };
  V.myListItems = function (id, type) {
    var l = V.myLists().filter(function (x) { return x.id === id; })[0];
    return l ? l.keys.map(V.entry).filter(ofType(type || 'any')) : [];
  };

  // ------------------------------------------------------------ which channels come first (3.2.0)
  // Lists number their channels by country and package: number 1 of 33,000 is a French one, and a station is there twenty
  // times. Suggested: the ones the admin numbered, then those people here know (fm, fk: the server's,
  // lib/chanfame.js), each station once, its other copies after everything else. By number is one of the choices.
  var NUMBERED = /[|:#]\s*(?:event\s*)?\d{1,3}\s*$|\bevents?\s*\d{1,3}\s*$/i;
  var chCmp = function (a, b) { return (a.so || a.no || 0) - (b.so || b.no || 0); };
  var LESS = { 'g:247': 8, 'g:adult': 60, 'g:shopping': 10, 'g:faith': 6 };
  // (A child's profile: the channels made for children before others a list calls that.)
  var FOR_KIDS = /^(disney|nick|teennick|cartoonnetwork|pbskids|boomerang|babytv|universalkids|uk:(cbbc|cbeebies|disney|nick|cartoon|boomerang)|ca:(ytv|treehouse|teletoon|family))/;
  var scMemo = { home: '', m: new Map() };
  /** What a channel's categories add or take away (channels with the same ones share the list: store.js). */
  function scScore(sc) {
    var home = (S.settings && S.settings.smart && S.settings.smart.region) || '';
    if (scMemo.home !== home || scMemo.m.size > 4000) scMemo = { home: home, m: new Map() };
    var v = scMemo.m.get(sc);
    if (v === undefined) {
      v = 0;
      for (var i = 0; i < sc.length; i++) { if (LESS[sc[i]]) v -= LESS[sc[i]]; if (sc[i] === 'c:' + home) v += 6; }
      scMemo.m.set(sc, v);
    }
    return v;
  }
  /** How high a channel comes: well known (0–50), with something in the guide now, from here; empty event channels last. */
  V.chanRank = function (c) {
    var s = c.fm || 0;
    if (c.E && (!V.epg.any() || !V.epg.listed || V.epg.listed(c))) s += 10;
    if (c.sc) s += scScore(c.sc);
    s += Math.min(3, (c.a ? c.a.length : c.na || 0) * 0.5);
    if (c.evc) s -= c.es === 'live' ? 4 : c.es === 'none' || c.es === 'ended' || !c.ev ? 30 : 12;
    else if (!c.fm && NUMBERED.test(c.n)) s -= 18;
    if (c.fk && S.profile && S.profile.kids && FOR_KIDS.test(c.fk)) s += 25;
    if (S.down && S.down[c.k]) s -= 9; // (V.isDown)
    if (c.fk && V.isLocal && V.isLocal(c)) s += 26; // (your city's NBC before the network's own feed, and other cities': livehome.js)
    if (c.fk && V.inList('favs', c.k)) s += 3; // (of a station's copies, the one that's a favourite)
    return s;
  };
  // In a group, the channels that are about it before those a list has put there too (CBS among the news, Channel 4 under
  // soccer), and another country's own stations before the American ones it has as well.
  var ABOUT = { 'g:news': /news|cnn|cnbc|msnbc|ms now|hln|bloomberg|c-?span|weather|jazeera|france ?24|\bdw\b/i, 's': /sport|espn|nfl|nba|mlb|nhl|golf|tennis|\bfs ?[12]\b|tsn|dazn|bein|racing|network|fight|wwe|ufc|\bf1\b|cricket|league|soccer|football|darts|rugby/i };
  function fits(g) {
    var re = ABOUT[g] || (g === 'g:sports' || g.indexOf('s:') === 0 ? ABOUT.s : null), land = g.indexOf('c:') === 0 && 'c:' + ((S.settings && S.settings.smart && S.settings.smart.region) || '') !== g ? g.slice(2).toLowerCase() + ':' : '';
    if (re) return function (c) { return re.test(c.n) ? 0 : -25; };
    if (g === 'g:247') return function (c) { var it = V.allDay && V.allDay(c); return it ? 12 + (it.fm || 0) * 0.6 : 0; }; // (the series people know first: "Paramount" and "24" were. 3.4.0)
    if (g === 'g:kids') return function (c) { return c.fk && FOR_KIDS.test(c.fk) ? 25 : 0; };
    if (land) return function (c) { return c.fk && c.fk.indexOf(land) === 0 ? 30 : 0; };
    return null;
  }
  V.CHAN_SORTS = [['', V.t('Suggested')], ['num', V.t('By number')], ['az', 'A–Z']];
  V.chanSort = function () { var v = V.pref('chanSort'); return v === 'num' || v === 'az' ? v : ''; };
  var rankMemo = {}; // (how high each of every channel comes: worked out once for both of those below)
  var azMemo = {};
  var orderMemo = [{}, {}]; // (of every channel: as in Live TV, and with your favourites first as in the guide)
  /** A list of channels in the order chosen. o.g: the group it is ('' all of them); o.sort: this order, not the one chosen; o.mine: favourites first (the guide). */
  V.chanOrder = function (list, o) {
    o = o || {};
    var sort = o.sort !== undefined ? o.sort : V.chanSort();
    if (sort === 'num') return list; // (S.live and the groups are by number, or as the admin placed them: store.js)
    if (sort === 'az') {
      if (list !== S.live) return V.sortItems(list, 'az');
      // (All of them, kept: Channel up and down ask at every press, and go on from where the last one got to only in the same list.)
      if (azMemo.of !== list || azMemo.n !== list.length || azMemo.stamp !== S.catalogStamp) azMemo = { of: list, n: list.length, stamp: S.catalogStamp, list: V.sortItems(list, 'az') };
      return azMemo.list;
    }
    var all = list === S.live, favs = S.data.favs || [];
    var stamp = all ? [S.catalogStamp, V.epg.any() ? 1 : 0, V.pref('localArea') || '', favs.join(), (V.pref('favOrder') || []).join()].join('|') : '';
    var had = orderMemo[o.mine ? 1 : 0];
    if (all && had.stamp === stamp && had.of === list) return had.list;
    var is = null, first = [], placed = [], seen = {}, out = [], copies = [], n = list.length, i, c;
    var mine = o.mine ? V.favChannels('any') : [];
    if (mine.length) {
      var here = null;
      is = {};
      if (!all) { here = {}; list.forEach(function (x) { here[x.k] = 1; }); }
      mine.forEach(function (x) { if (all ? x.t === 'live' : here[x.k]) { is[x.k] = 1; first.push(x); if (x.fk) seen[x.fk] = 1; } });
    }
    // (Each one's rank and its place packed into one number, and those sorted: 33,000 channels on a TV. As V.sortItems does.)
    var P = 2097152, big = typeof Float64Array !== 'undefined' && Float64Array.prototype.sort, ks = big ? new Float64Array(n) : [], m = 0, fit = o.g ? fits(o.g) : null;
    var ranks = null;
    if (all) {
      if (rankMemo.stamp !== stamp || rankMemo.of !== list) { ranks = new Array(n); for (i = 0; i < n; i++) ranks[i] = V.chanRank(list[i]); rankMemo = { stamp: stamp, of: list, r: ranks }; }
      ranks = rankMemo.r;
    }
    for (i = 0; i < n; i++) {
      c = list[i];
      if (is && is[c.k]) continue;
      if (c.mno || (o.g && c.so)) { placed.push(c); if (c.fk) seen[c.fk] = 1; continue; }
      ks[m++] = Math.round((400 - (ranks ? ranks[i] : V.chanRank(c)) - (fit ? fit(c) : 0)) * 4) * P + i;
    }
    if (big) { if (m < n) ks = ks.subarray(0, m); ks.sort(); } else ks.sort(function (x, y) { return x - y; });
    placed.sort(chCmp);
    for (i = 0; i < m; i++) {
      c = list[ks[i] % P];
      if (c.fk) { if (seen[c.fk]) { copies.push(c); continue; } seen[c.fk] = 1; }
      out.push(c);
    }
    out = first.concat(placed, out, copies);
    if (all) orderMemo[o.mine ? 1 : 0] = { stamp: stamp, of: list, list: out };
    return out;
  };

  // (For who has channels of their own: the order worked out in a quiet moment after the lists and the guide have come, not as
  // the guide or Live TV is opened — on a TV half a second of it, with 33,000 channels.)
  var aheadT = 0, ahead = function () {
    clearTimeout(aheadT);
    aheadT = setTimeout(function () {
      if (!S.profile || !S.data || !S.live || S.live.length < 3000 || V.chanSort() || (V.kidMode && V.kidMode())) return;
      if (S.catalogLoading || Date.now() - (V.pressedAt || 0) < 2000 || (V.watch && V.watch.it && !V.watch.mini)) return ahead();
      if (!V.favChannels('live').length && !V.recentChannels().length) return;
      V.idle(function () { V.chanOrder(S.live, { mine: true }); V.idle(function () { V.chanOrder(S.live); }); });
    }, 2500);
  };
  V.on('epg', ahead); V.on('catalog', ahead);

  /** Every group a channel list can show: All, Favourites, Recently watched, your lists, then the categories. */
  V.channelGroups = function (type, o) {
    o = o || {};
    var all = type === 'radio' ? S.radio : S.live;
    var out = o.home ? [{ v: '__home', l: V.t('For you'), n: '' }] : [];
    out.push({ v: '', l: type === 'radio' ? V.t('All stations') : V.t('All channels'), n: all.length }, { v: '__fav', l: V.t('Favourites'), n: V.favChannels(type).length });
    if (o.recent !== false) out.push({ v: '__recent', l: type === 'radio' ? V.t('Recently listened to') : V.t('Recently watched'), n: V.recentChannels().filter(function (c) { return c.t === type; }).length });
    V.myLists().forEach(function (l) { var n = V.myListItems(l.id, type).length; if (n || o.empty) out.push({ v: '__my:' + l.id, l: l.name, n: n, my: true }); });
    // (Smarter categories: under a heading for each kind — networks, genres, sports… — in their order.)
    if (o.cats !== false) {
      var kind = null, smart = V.smart && V.smart.on();
      (smart && type === 'live' ? liveGroups() : V.groupList(type)).forEach(function (x) {
        if (smart && x.kind !== kind) { kind = x.kind; out.push({ head: V.smart.kindName(kind), kind: kind }); }
        out.push({ v: x.name, l: x.label, n: x.items.length, kind: smart ? x.kind : '' });
      });
    }
    return out;
  };
  // Live TV's categories in the order they're looked for: what kind of channel first (News, Sports, Movies…), then the
  // networks people here know, sports, countries with their own first. (3.2.0: seventy networks A–Z, Astro and beIN among
  // the first, came before News.) Kept until the catalogue changes.
  var KIND_FIRST = { genre: 0, own: 1, net: 2, sport: 3, country: 4, event: 5, hol: 6 };
  var GENRE_FIRST = ['news', 'sports', 'movies', 'entertainment', 'kids', 'local', 'documentary', 'lifestyle', 'comedy', 'reality', 'music', 'crime', 'drama', 'classic', 'scifi', 'history', 'weather'];
  var GENRE_LAST = ['shopping', 'faith', 'uhd', '247', 'other', 'adult'];
  var liveMemo = { stamp: '', list: null };
  function liveGroups() {
    var home = 'c:' + ((S.settings && S.settings.smart && S.settings.smart.region) || ''), stamp = S.catalogStamp + '|' + S.live.length + '|' + home;
    var list = V.groupList('live');
    if (liveMemo.stamp === stamp && liveMemo.n === list.length) return liveMemo.list;
    var place = function (x) {
      if (x.kind === 'genre') { var id = x.name.slice(2), a = GENRE_FIRST.indexOf(id), z = GENRE_LAST.indexOf(id); return a >= 0 ? a : z >= 0 ? 900 + z : 100; }
      if (x.kind === 'net') { var best = 0; x.items.forEach(function (c) { if (c.fm > best) best = c.fm; }); return 100 - best; }
      if (x.kind === 'country') return x.name === home ? 0 : 1;
      if (x.kind === 'sport') return -x.items.length;
      return 0;
    };
    var rows = list.map(function (x, i) { var k = KIND_FIRST[x.kind]; return { x: x, k: k === undefined ? 7 : k, p: place(x), i: i }; });
    rows.sort(function (a, b) { return a.k - b.k || a.p - b.p || (a.x.kind === 'net' || a.x.kind === 'genre' ? b.x.items.length - a.x.items.length : 0) || a.i - b.i; });
    liveMemo = { stamp: stamp, n: list.length, list: rows.map(function (r) { return r.x; }) };
    return liveMemo.list;
  }
  /** The channels in one of those groups. */
  V.channelsFor = function (g, type) {
    var all = type === 'radio' ? S.radio : S.live;
    if (!g) return all;
    if (g === '__fav') return V.favChannels(type);
    if (g === '__recent') return V.recentChannels().filter(function (c) { return c.t === type; });
    if (g.indexOf('__my:') === 0) return V.myListItems(g.slice(5), type);
    return all.filter(function (c) { return V.inGroup(c, g); });
  };
  /** The same, in the order Live TV has them (the one chosen there; your favourites and your own lists in yours) and without
   *  the event channels with nothing on: what the player's list and Channel up and down go through. (3.2.0) */
  V.channelsShown = function (g, type) {
    var list = V.channelsFor(g, type), own = g === '__fav' || g === '__recent' || String(g).indexOf('__my:') === 0;
    if (type === 'radio' || own || !list.length) return list;
    list = V.chanOrder(list, { g: g });
    if (!g || S.settings.hideEmptyEvents === false || V.ls.get('showEmptyEvents', false)) return list; // (of every channel, those are last)
    return list.filter(function (x) { return !V.eventEmpty(x) || V.inList('favs', x.k); });
  };
  /** Which group Live TV / the guide opens on: your choice (Settings in "My channel lists"), else the last one used. */
  V.startGroup = function (where, remembered) {
    var p = V.pref(where === 'guide' ? 'guideStart' : 'liveStart');
    if (p && p !== '__last') {
      // (Not "Recently watched" for the guide: its group menu doesn't have it, so it showed those channels under "All".)
      var ok = p === '__fav' || (p === '__home' && where !== 'guide') || (p === '__recent' && where !== 'guide') || (p.indexOf('__my:') === 0 ? V.myLists().some(function (l) { return '__my:' + l.id === p; }) : V.groupItems('live', p).length > 0);
      if (ok) return p;
    }
    if (p === '') return ''; // ("All channels", chosen in Settings: not the last group used)
    // (A provider's category from before smarter categories were turned on: not one of the choices now.)
    if (remembered && V.smart && V.smart.on() && !(V.smart.cfg().keep) && remembered.indexOf('__') !== 0 && !V.smart.isId(remembered)) return '';
    // (A list of yours deleted since, here or on another device: not an empty page with no group chosen.)
    if (remembered && remembered.indexOf('__my:') === 0 && !V.myLists().some(function (l) { return '__my:' + l.id === remembered; })) return '';
    return remembered || '';
  };

  /** "Add to a list" menu for one channel. */
  V.addToChannelList = function (c, anchor) {
    var lists = V.myLists();
    var items = lists.map(function (l) {
      var on = l.keys.indexOf(c.k) >= 0;
      return { label: l.name, checked: on, fn: function () { V.setInChannelList(l.id, c.k, !on); V.toast(on ? V.t('Removed from {name}', { name: l.name }) : V.t('Added to {name}', { name: l.name })); } };
    });
    if (items.length) items.push({ sep: true });
    items.push({ label: V.t('New list…'), icon: 'plus', fn: function () { V.newChannelList([c.k]); } });
    items.push({ label: V.t('Edit your lists'), icon: 'edit', fn: function () { V.router.go('#/mychannels'); } });
    V.menu(anchor, items);
  };
  V.setInChannelList = function (id, k, on) {
    var lists = V.myLists().map(function (l) { return { id: l.id, name: l.name, keys: l.keys.slice() }; });
    var l = lists.filter(function (x) { return x.id === id; })[0];
    if (!l) return;
    var i = l.keys.indexOf(k);
    if (on && i < 0 && l.keys.length < MAX_CH) l.keys.push(k);
    if (!on && i >= 0) l.keys.splice(i, 1);
    save(lists);
  };
  V.newChannelList = function (keys) {
    return V.prompt(V.t('Name your list'), { placeholder: V.t('Sports, Kids, Late night…'), max: 40, ok: V.t('Create') }).then(function (name) {
      name = (name || '').trim();
      if (!name) return null;
      var lists = V.myLists().slice();
      if (lists.length >= MAX_LISTS) { V.toast(V.t('That’s the most lists you can have ({MAX_LISTS}).', { MAX_LISTS: MAX_LISTS }), { error: true }); return null; }
      var l = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: name, keys: (keys || []).slice(0, MAX_CH) };
      lists.push(l);
      save(lists);
      V.toast(V.t('Made “{name}”', { name: name }));
      return l;
    });
  };

  // ------------------------------------------------------------ the page to arrange them (#/mychannels)
  V.route('mychannels', function (view) {
    var sel = V.ls.get('mych.sel', '__fav');
    var lists = V.myLists();
    if (sel !== '__fav' && !lists.some(function (l) { return '__my:' + l.id === sel; })) sel = '__fav';
    var startOpts = function (pref) {
      var cur = V.pref(pref); if (cur == null) cur = '__last'; // ('' is "All channels")
      var opts = (pref === 'liveStart' ? [['__home', V.t('For you: yours, and what’s on now')]] : []).concat([['__last', V.t('Where I was last time')], ['', V.t('All channels')], ['__fav', V.t('Favourites')]]).concat(pref === 'guideStart' ? [] : [['__recent', V.t('Recently watched')]]).concat(lists.map(function (l) { return ['__my:' + l.id, l.name]; })).concat(V.groupList('live').map(function (g) { return [g.name, g.label]; }));
      return opts.map(function (o) { return '<option value="' + V.esc(o[0]) + '"' + (o[0] === cur ? ' selected' : '') + '>' + V.esc(o[1]) + '</option>'; }).join('');
    };
    var keysOf = function () { if (sel === '__fav') return V.favChannels('any').map(function (c) { return c.k; }); var l = lists.filter(function (x) { return '__my:' + x.id === sel; })[0]; return l ? l.keys.slice() : []; };
    var draw = function () {
      lists = V.myLists();
      var keys = keysOf();
      var cur = lists.filter(function (x) { return '__my:' + x.id === sel; })[0];
      view.innerHTML = V.pageHead(V.t('Your channel lists'), '<div class="page-tools"><a class="btn" href="#/live">' + V.icon('tv') + ' ' + V.t('Live TV') + '</a></div>') +
        '<p class="dim">' + V.t('Put your favourites in your own order and make lists of your own. They show up in Live TV, the guide, the channel list while you watch and the phone remote.') + '</p>' +
        '<div class="mych">' +
        '<nav class="groups mych-lists" aria-label="' + V.t('Your lists') + '">' +
        '<button class="grp' + (sel === '__fav' ? ' on' : '') + '" data-sel="__fav"><span class="truncate">' + V.icon('heartf', 'tiny') + ' ' + V.t('Favourites') + '</span><small>' + V.favChannels('any').length + '</small></button>' +
        lists.map(function (l) { return '<button class="grp' + (sel === '__my:' + l.id ? ' on' : '') + '" data-sel="__my:' + V.esc(l.id) + '"><span class="truncate">' + V.esc(l.name) + '</span><small>' + l.keys.length + '</small></button>'; }).join('') +
        '<button class="btn block" data-new>' + V.icon('plus') + ' ' + V.t('New list') + '</button></nav>' +
        '<section class="mych-body">' +
        '<div class="mych-head"><h2>' + V.esc(cur ? cur.name : V.t('Favourites')) + '</h2>' + (cur ? '<button class="btn sm" data-rename>' + V.icon('edit') + ' ' + V.t('Rename') + '</button><button class="btn sm danger" data-delete>' + V.icon('trash') + ' ' + V.t('Delete list') + '</button>' : '') + '</div>' +
        '<form class="inline mych-add" data-addf><input class="input" type="search" data-q placeholder="' + V.t('Add channels: name or number') + '" aria-label="' + V.t('Find a channel to add') + '"></form><div class="mych-found"></div>' +
        (keys.length ? '<ol class="mych-ch" data-ol>' + keys.map(function (k, i) {
          var c = V.entry(k);
          if (!c) return '';
          return '<li draggable="true" data-k="' + V.esc(k) + '"><span class="num">' + (c.no || '') + '</span>' + V.art(c.i, c.n, 'art sm') + '<span class="truncate">' + V.esc(c.n) + '</span><span class="sp"></span>' +
            '<button class="icon-btn" data-up aria-label="' + V.t('Move {n} up', { n: V.esc(c.n) }) + '"' + (i === 0 ? ' disabled' : '') + '>' + V.icon('back', 'chev-up') + '</button><button class="icon-btn" data-down aria-label="' + V.t('Move {n} down', { n: V.esc(c.n) }) + '"' + (i === keys.length - 1 ? ' disabled' : '') + '>' + V.icon('back', 'chev-down') + '</button><button class="icon-btn" data-rm aria-label="' + V.t('Remove {n}', { n: V.esc(c.n) }) + '">' + V.icon('x') + '</button></li>';
        }).join('') + '</ol>' : V.empty(cur ? V.t('This list is empty') : V.t('No favourites yet'), V.t('Find channels above to add them.'))) +
        '<div class="grid2 mych-start"><label class="field"><span>' + V.t('Live TV opens on') + '</span><select class="input" data-start="liveStart">' + startOpts('liveStart') + '</select></label><label class="field"><span>' + V.t('The TV guide opens on') + '</span><select class="input" data-start="guideStart">' + startOpts('guideStart') + '</select></label></div>' +
        '</section></div>';
    };
    var setKeys = function (keys) {
      if (sel === '__fav') {
        // Favourites: the order is a setting; adding or removing is the heart.
        // (3.4.0: one that isn't in the catalogue just now — its list couldn't be had — keeps its place, after the one it followed.)
        var old = V.pref('favOrder') || [], all2 = keys.slice();
        old.forEach(function (k, i) { if (all2.indexOf(k) < 0 && !V.entry(k) && S.data.favs.indexOf(k) >= 0) all2.splice(i ? all2.indexOf(old[i - 1]) + 1 : 0, 0, k); });
        V.setPref('favOrder', all2);
        return;
      }
      var all = V.myLists().map(function (l) { return { id: l.id, name: l.name, keys: '__my:' + l.id === sel ? keys.slice(0, MAX_CH) : l.keys }; });
      save(all);
    };
    var row = function (k) { return V.$('[data-k="' + (window.CSS && CSS.escape ? CSS.escape(k) : k) + '"]', view); };
    var move = function (k, d) { var keys = keysOf(); var i = keys.indexOf(k), j = i + d; while (keys[j] && !V.entry(keys[j])) j += d; /* (past one that isn't shown) */ if (i < 0 || j < 0 || j >= keys.length) return; keys.splice(j, 0, keys.splice(i, 1)[0]); setKeys(keys); draw(); var li = row(k), b = li && V.$('[data-' + (d < 0 ? 'up' : 'down') + ']', li); if (b && !b.disabled) b.focus(); else { b = li && V.$('[data-' + (d < 0 ? 'down' : 'up') + ']', li); if (b) b.focus(); } };
    // Channels matching the search box (not ones already in the list).
    var find = function () {
      var qi = V.$('[data-q]', view), box = V.$('.mych-found', view);
      if (!qi || !box) return;
      var q = qi.value.trim(), have = keysOf();
      var found = q ? V.search.find(q, { types: ['live', 'radio'], limit: 12 }).filter(function (c) { return have.indexOf(c.k) < 0; }) : [];
      box.innerHTML = found.map(function (c) { return '<button class="side-ch mych-hit" data-add="' + V.esc(c.k) + '"><span class="num">' + (c.no || '') + '</span>' + V.art(c.i, c.n, 'art sm') + '<span class="truncate">' + V.esc(c.n) + '</span>' + V.icon('plus') + '</button>'; }).join('') +
        (q && !found.length ? '<p class="dim small">' + V.t('No channels match “{q}”{x}.', { q: V.esc(q), x: (have.length ? ' ' + V.t('(or they’re already in the list)') : '') }) + '</p>' : '');
    };
    /** Draws it again after adding a channel: the search stays as it was, so several can be added in a row. */
    var redrawKeepSearch = function () {
      var qi = V.$('[data-q]', view), q = qi ? qi.value : '';
      draw();
      qi = V.$('[data-q]', view);
      if (!qi) return;
      qi.value = q; find();
      var next = V.$('.mych-hit', view);
      (next || qi).focus();
    };
    /** Shows one list, with the focus on its name on the left. */
    var pick = function (v) {
      sel = v; V.ls.set('mych.sel', sel); draw();
      var f = V.$('[data-sel="' + (window.CSS && CSS.escape ? CSS.escape(sel) : sel) + '"]', view); if (f) f.focus();
    };
    draw();
    view.addEventListener('click', function (e) {
      var b;
      if ((b = e.target.closest('[data-sel]'))) { pick(b.dataset.sel); return; }
      if (e.target.closest('[data-new]')) return V.newChannelList([]).then(function (l) { if (l) pick('__my:' + l.id); });
      if (e.target.closest('[data-rename]')) { var cur = V.myLists().filter(function (x) { return '__my:' + x.id === sel; })[0]; if (!cur) return; return V.prompt(V.t('Rename the list'), { value: cur.name, max: 40, ok: V.t('Rename') }).then(function (n) { n = (n || '').trim(); if (!n) return; save(V.myLists().map(function (l) { return { id: l.id, name: '__my:' + l.id === sel ? n : l.name, keys: l.keys }; })); pick(sel); }); }
      if (e.target.closest('[data-delete]')) return V.confirm(V.t('Delete this list? The channels stay where they are.'), { ok: V.t('Delete'), danger: true }).then(function (ok) { if (!ok) return; save(V.myLists().filter(function (l) { return '__my:' + l.id !== sel; })); ['liveStart', 'guideStart'].forEach(function (p) { if (V.pref(p) === sel) V.setPref(p, '__last'); }); pick('__fav'); V.toast(V.t('List deleted')); });
      var li = e.target.closest('[data-k]');
      if (li && e.target.closest('[data-up]')) return move(li.dataset.k, -1);
      if (li && e.target.closest('[data-down]')) return move(li.dataset.k, 1);
      if (li && e.target.closest('[data-rm]')) {
        // The focus goes on to the next channel's ×, so a remote can keep going.
        var k0 = li.dataset.k, sib = li.nextElementSibling || li.previousElementSibling, sk = sib && sib.dataset.k;
        var after = function () { draw(); var n = sk && row(sk); var f = (n && V.$('[data-rm]', n)) || V.$('[data-q]', view); if (f) f.focus(); };
        if (sel === '__fav') V.toggle('favs', k0, false).then(after); else { setKeys(keysOf().filter(function (k) { return k !== k0; })); after(); }
        return;
      }
      if ((b = e.target.closest('[data-add]'))) {
        if (b.disabled) return;
        b.disabled = true; // (not added twice by a double click)
        var k = b.dataset.add;
        if (sel === '__fav') V.toggle('favs', k, true).then(function () { var o = keysOf().filter(function (x) { return x !== k; }); o.push(k); V.setPref('favOrder', o); redrawKeepSearch(); }, function () { b.disabled = false; });
        else { var keys = keysOf(); if (keys.indexOf(k) < 0) keys.push(k); setKeys(keys); redrawKeepSearch(); }
      }
    });
    view.addEventListener('change', function (e) { var s = e.target.closest('[data-start]'); if (s) { V.setPref(s.dataset.start, s.value); V.toast(V.t('Saved')); } });
    view.addEventListener('submit', function (e) { e.preventDefault(); find(); var h = V.$('.mych-hit', view); if (h) h.focus(); }); // (Enter: to the first match)
    view.addEventListener('input', V.debounce(function (e) { if (e.target.hasAttribute('data-q')) find(); }, 150));
    // Desktop: drag a channel to a new place.
    var dragK = null;
    view.addEventListener('dragstart', function (e) { var li = e.target.closest('[data-k]'); if (!li) return; dragK = li.dataset.k; li.classList.add('dragging'); try { e.dataTransfer.setData('text/plain', dragK); e.dataTransfer.effectAllowed = 'move'; } catch (x) {} });
    view.addEventListener('dragover', function (e) { if (dragK && e.target.closest('[data-ol] [data-k]')) e.preventDefault(); });
    view.addEventListener('drop', function (e) {
      var li = e.target.closest('[data-ol] [data-k]');
      if (!dragK || !li) return;
      e.preventDefault();
      if (li.dataset.k === dragK) { dragK = null; return; } // (dropped on itself: it stays put)
      var keys = keysOf().filter(function (k) { return k !== dragK; });
      var r = li.getBoundingClientRect();
      var at = keys.indexOf(li.dataset.k) + (e.clientY > r.top + r.height / 2 ? 1 : 0);
      keys.splice(at < 0 ? keys.length : at, 0, dragK);
      dragK = null;
      setKeys(keys);
      draw();
    });
    view.addEventListener('dragend', function () { dragK = null; V.$$('.dragging', view).forEach(function (x) { x.classList.remove('dragging'); }); });
  });
})();
