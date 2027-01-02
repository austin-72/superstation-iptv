/* What's coming up: films and sport (and news, kids) in the next two days, from the TV guide; plus the guide's colours. */
'use strict';
(function () {
  var KINDS = [
    { id: 'sport', label: V.t('Sport'), re: /sport|football|soccer|basketball|baseball|hockey|tennis|golf|racing|motor|boxing|mma|ufc|wrestling|cricket|rugby|athletic|nfl|nba|nhl|mlb|ncaa|f1\b|formula|cycling|darts|snooker|olympic/i },
    { id: 'film', label: V.t('Movies'), re: /^(movie|movies|film|films|feature film|cinema)$|\bmovie\b|\bfilm\b/i },
    { id: 'kids', label: V.t('Kids'), re: /kids|children|animation|cartoon|preschool/i },
    { id: 'news', label: V.t('News'), re: /news|current affairs|business|weather/i },
    { id: 'doc', label: V.t('Documentary'), re: /documentar|nature|history|science|wildlife|educat/i },
    { id: 'music', label: V.t('Music'), re: /music|concert/i },
  ];
  /** A programme's kind, from its guide categories: sport, film, kids, news, doc, music, other (or '' with none). */
  // (3.2.0: most guides say nothing: the server's own reckoning then — kn, lib/tvkinds.js.)
  var LETTER = { s: 'sport', f: 'film', n: 'news', k: 'kids', d: 'doc', m: 'music' };
  V.progKind = function (p) {
    if (!p || !p.c || !p.c.length) return (p && LETTER[p.kn]) || '';
    var cats = [].concat(p.c).join(' | ');
    for (var i = 0; i < KINDS.length; i++) if (KINDS[i].re.test(cats)) return KINDS[i].id;
    return 'other';
  };
  V.guideLegend = function (on) {
    return '<div class="g-legend" aria-label="' + V.t('Colours in the guide') + '">' + (on ? KINDS.map(function (k) { return '<span class="lg-i k-' + k.id + '"><i></i>' + k.label + '</span>'; }).join('') + '<span class="lg-i k-other"><i></i>' + V.t('Other') + '</span>' : '') +
      '<label class="check small"><input type="checkbox" data-colours' + (on ? ' checked' : '') + '><span>' + V.t('Colours') + '</span></label></div>';
  };

  var LABELS = { sport: V.t('Sport'), film: V.t('Movies'), news: V.t('News'), kids: V.t('Kids') };
  var cache = null, asking = null;
  var chipFocus = ''; // (the chip just pressed: it keeps the focus when the page is drawn again)
  // (min: only what people would want to know about: Home's row, Live TV's first page.)
  var load = function (kinds, min) {
    var key = kinds.join(',') + (min ? '&min=' + min : '');
    // (And whose: switching profile doesn't reload the page, and the server's list is made from that profile's channels.)
    var ck = (S.profile && S.profile.id || '') + '|' + key;
    if (cache && cache.key === ck && Date.now() - cache.at < 5 * 60e3) return Promise.resolve(cache.v);
    // (One already on its way is waited for: Home is drawn again as things load, before it's here, and asked each time.)
    if (asking && asking.key === ck) return asking.p;
    var me = asking = { key: ck };
    var over = function () { if (asking === me) asking = null; };
    me.p = V.api('/api/onlater?h=48&kinds=' + encodeURIComponent(kinds.join(',')) + (min ? '&min=' + min : '')).then(function (v) { cache = { key: ck, at: Date.now(), v: v }; over(); return v; }, function (e) { over(); throw e; });
    return me.p;
  };
  // Favourite channels first when the same programme is on several.
  var pick = function (x) {
    if (x.own) return V.entry(x.k); // (a reminder: the channel it was set for)
    var favs = S.data.favs;
    var ks = [x.k].concat(x.ks || []);
    for (var i = 0; i < ks.length; i++) if (favs.indexOf(ks[i]) >= 0 && V.entry(ks[i])) return V.entry(ks[i]);
    for (var j = 0; j < ks.length; j++) if (V.entry(ks[j])) { var c = V.entry(ks[j]); return (V.localFor && V.localFor(c, x)) || c; }
    return null;
  };
  // (By calendar date, not 24-hour steps: a day with a clock change is 23 or 25 hours long.)
  var dayName = function (t) {
    var d = new Date(t).toDateString(), n = new Date();
    if (d === n.toDateString()) return V.t('Today');
    n.setDate(n.getDate() + 1);
    return d === n.toDateString() ? V.t('Tomorrow') : V.fmtDay(t);
  };
  /** A line about a game whose name doesn't say who plays: what its listing says first of it, or ''. */
  V.aboutGame = function (p) {
    if (!p.d || /\s(vs?\.?|@|at|x)\s/i.test(p.gt || p.tt || p.t)) return '';
    return String(p.d).replace(/^\s*re-?air\s*[-:]\s*/i, '').replace(/^from (?=[A-Z])/i, '').split(/(?:[.!?])\s+(?=[A-Z])/)[0];
  };
  V.laterChannel = pick;
  V.laterBest = function () { return load(['sport', 'film'], 35); };
  /** Opens what's told of one: all of it, asked of the guide now (the list has only its time and name). */
  V.openLater = function (c, x, list) {
    var show = function (p) { V.programmeDialog(c, p ? Object.assign({}, p, x, { d: p.d || x.d }) : x, list); };
    if (!V.epg.range) return show(null);
    V.epg.range([c.k], x.s - 60000, x.e).then(function (r) { show((r[c.k] || []).filter(function (p) { return p.s === x.s; })[0]); }, function () { show(null); });
  };
  /** One programme: its time and name, the channel people know best that has it, the film's poster; a bell beside it. */
  var row = function (x) {
    var c = pick(x);
    if (!c) return '';
    var rem = V.hasReminder(c, x), it = x.m && V.entry(x.m), name = it ? it.n : x.tt || (V.liveTidy ? V.liveTidy(x.t) : x.t);
    // ("College Football": where, or who, rather than "College sports" again.)
    var lg = x.kind === 'sport' ? V.aboutGame(x) || (x.lg && x.lg !== 'More sports' ? V.tm(x.lg) : '') : '';
    return '<li class="ol-i' + (it ? ' ol-f' : '') + '"><button class="ol-b" data-k="' + V.esc(c.k) + '" data-s="' + x.s + '">' + (it ? V.art(it.i, it.n, 'art ol-poster') : V.art(c.i, c.n, 'art sm')) +
      '<span class="ol-main"><b class="truncate">' + V.esc(name) + '</b><small class="dim truncate"><span class="ol-t num">' + (x.day && x.day !== V.t('Today') ? V.esc(x.day) + ' ' : '') + V.fmtClock(x.s) + '</span> ' + V.esc(c.n) + (x.also ? ' <span class="ol-also">' + V.t('+{n}', { n: x.also }) + '</span>' : '') + '</small>' +
      '<small class="dim truncate">' + (x.lv ? '<b class="ev-live">' + V.t('Live') + '</b> ' : '') + V.esc(it ? [it.y, it.r ? '★ ' + it.r : '', (it.gn || []).slice(0, 2).map(function (g) { return V.t(g); }).join(', ')].filter(Boolean).join(' · ') : x.st || lg || (x.d ? x.d : '')) + '</small></span></button>' +
      '<button class="icon-btn" data-rem="' + V.esc(c.k) + '" data-s="' + x.s + '" aria-pressed="' + rem + '" aria-label="' + V.t('Remind me about {t}', { t: V.esc(x.t) }) + '">' + V.icon(rem ? 'bellf' : 'bell') + '</button>' + (V.dvr && !V.tvMode ? V.dvr.progButton(c, x) : '') + '</li>';
  };
  var findItem = function (v, k, s) { return v.items.filter(function (x) { return String(x.s) === String(s) && (x.k === k || (x.ks || []).indexOf(k) >= 0 || (pick(x) || {}).k === k); })[0]; };
  // What's left out of the hours until it's asked for: a game shown again, a film nobody has heard of on a channel nobody watches.
  var MANY = 6;
  /**
   * The best of these, each film and game once: those people would be sorry to have missed. Some of each kind, and
   * rather in the evening than at four in the morning.
   */
  function best(items, n) {
    var seen = {}, by = {}, kinds = [], out = [], now = Date.now();
    var val = function (x) { var h = new Date(x.s).getHours(); return x.w + (h >= 17 && h < 23 ? 10 : h < 7 && x.s - now > 2 * 3600000 ? -18 : 0); };
    items.filter(function (x) { return !x.rr && x.w >= 50; }).map(function (x) { return { x: x, v: val(x) }; }).sort(function (a, b) { return b.v - a.v || a.x.s - b.x.s; }).forEach(function (o) {
      var id = o.x.m || o.x.tt || o.x.t;
      if (seen[id]) return;
      seen[id] = 1;
      if (!by[o.x.kind]) { by[o.x.kind] = []; kinds.push(o.x.kind); }
      by[o.x.kind].push(o);
    });
    var each = Math.floor(n / Math.max(1, kinds.length)), rest = [];
    kinds.forEach(function (k) { out = out.concat(by[k].slice(0, each)); rest = rest.concat(by[k].slice(each)); });
    out = out.concat(rest.sort(function (a, b) { return b.v - a.v; }).slice(0, n - out.length));
    return out.map(function (o) { return o.x; }).sort(function (a, b) { return a.s - b.s; });
  }

  V.route('onlater', function (view, r) {
    var kinds = (r.q.get('k') || V.ls.get('onlater.k', S.profile.kids ? 'kids,film' : 'sport,film')).split(',').filter(function (k) { return LABELS[k]; });
    if (!kinds.length) kinds = ['sport', 'film'];
    view.innerHTML = V.pageHead(V.t('On later'), '<div class="page-tools"><a class="btn" href="#/guide">' + V.icon('clock') + ' ' + V.t('TV guide') + '</a><a class="btn" href="#/live">' + V.icon('tv') + ' ' + V.t('Live TV') + '</a></div>') +
      '<div class="chips ol-chips" role="group" aria-label="' + V.t('What to show') + '">' + Object.keys(LABELS).map(function (k) { return '<button class="chip' + (kinds.indexOf(k) >= 0 ? ' on' : '') + '" data-kind="' + k + '" aria-pressed="' + (kinds.indexOf(k) >= 0) + '">' + LABELS[k] + '</button>'; }).join('') +
      (V.eventsSection && !V.areaOff('follow') ? '<a class="chip" href="#/follow">' + V.icon('star') + ' ' + V.t('Teams you follow') + '</a>' : '') + '<span class="ol-jumps"></span></div>' +
      '<section class="ol-events" aria-label="' + V.t('Events') + '"></section><section class="ol-day ol-rems" aria-label="' + V.t('Your reminders') + '"></section><div class="ol-body"><div class="spinner"></div></div>';
    var body = V.$('.ol-body', view);
    if (chipFocus) { var cf = V.$('[data-kind="' + chipFocus + '"]', view); chipFocus = ''; if (cf) setTimeout(function () { cf.focus({ preventScroll: true }); }, 0); }
    var games = V.eventsSection && !V.areaOff('follow') ? V.eventsSection(V.$('.ol-events', view)) : null;
    var data = null, open = {};
    // Your reminders (3.2.0: they were set all over the app and listed nowhere): the next ones, each opened or taken away here.
    var remBox = V.$('.ol-rems', view), rems = [], rung = null;
    var drawRems = function () {
      var now = Date.now();
      if (!document.documentElement.contains(remBox)) return;
      rems = (S.data.reminders || []).filter(function (x) { return x.s > now && V.entry(x.k); }).sort(function (a, b) { return a.s - b.s; }).map(function (x) {
        var known = data && findItem(data, x.k, x.s);
        return Object.assign({ kind: '', day: dayName(x.s) }, known || {}, { k: x.k, s: x.s, e: x.e, t: x.t, ks: [], also: 0, own: 1 });
      });
      remBox.innerHTML = rems.length ? '<h2>' + V.t('Your reminders') + '</h2><ul class="ol-list">' + rems.slice(0, 12).map(row).join('') + '</ul>' : '';
    };
    var offRem = V.on('reminders', function () {
      // (Taken away with its bell here: the bell goes on standing there, not set, until the page is drawn again.)
      if (remBox.contains(document.activeElement)) return;
      // (Set with a bell further down: the first one puts a list on top of the page, and what had just been pressed slid from under the finger.)
      var at = rung && document.documentElement.contains(rung) ? rung.getBoundingClientRect().top : null, y = window.scrollY;
      drawRems();
      if (at !== null && window.scrollY === y) { var by = rung.getBoundingClientRect().top - at; if (Math.abs(by) > 1) window.scrollBy(0, by); }
      rung = null;
    });
    V.pageCleanup = function () { if (typeof offRem === 'function') offRem(); };
    drawRems();
    var hourOf = function (t) { var d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()).getTime(); };
    /** One hour: its best few, and the rest behind a button. */
    var hour = function (h) {
      var list = h.items, all = open[h.t], shown = all ? list : h.top;
      return '<section class="ol-hour" data-h="' + h.t + '"><h3 class="num">' + V.fmtClock(h.t).replace(/:00(?=\s?[AP])/i, '') + '</h3><ul class="ol-list">' + shown.map(row).join('') + '</ul>' +
        (shown.length < list.length ? '<button class="btn sm ghost" data-more="' + h.t + '">' + V.t('{n} more', { n: list.length - shown.length }) + '</button>' : '') + '</section>';
    };
    var hours = {};
    var draw = function (v) {
      data = v;
      var now = Date.now(), items = v.items.filter(function (x) { return x.s > now - 60000 && pick(x); });
      if (!items.length) { body.innerHTML = V.empty(V.t('Nothing found in the next two days'), S.live.length ? V.t('The guide doesn’t list any {map} for your channels yet.', { map: kinds.map(function (k) { return LABELS[k].toLowerCase(); }).join(' ' + V.t('or') + ' ') }) : V.t('There are no live channels.')); return; }
      var days = [];
      items.forEach(function (x) { var d = dayName(x.s); var day = days[days.length - 1]; if (!day || day.name !== d) days.push((day = { name: d, items: [] })); day.items.push(x); });
      hours = {};
      var picks = best(items.filter(function (x) { return x.s < now + 24 * 3600000; }), 9);
      body.innerHTML = (picks.length >= 3 ? '<section class="ol-day ol-best"><h2>' + V.t('Best of the next 24 hours') + '</h2><ul class="ol-list">' + picks.map(row).join('') + '</ul></section>' : '') + days.map(function (day) {
        var hs = [];
        day.items.forEach(function (x) { var t = hourOf(x.s), h = hours[t]; if (!h) { h = hours[t] = { t: t, items: [] }; hs.push(h); } h.items.push(x); });
        hs.forEach(function (h) {
          // (In the order they start; the ones that matter most are the ones shown first.)
          h.top = h.items.filter(function (x) { return !x.rr; }).sort(function (a, b) { return b.w - a.w; }).slice(0, MANY).sort(function (a, b) { return a.s - b.s || b.w - a.w; });
          if (!h.top.length) h.top = h.items.slice(0, 2);
          if (h.items.length <= h.top.length + 1) h.top = h.items;
        });
        return '<section class="ol-day"><h2>' + V.esc(day.name) + '</h2>' + hs.map(hour).join('') + '</section>';
      }).join('');
      // (Two days of hours is a long way down: the evening, and tomorrow's morning and evening, a press away.)
      var d0 = new Date(), at = function (add, h) { return new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + add, h).getTime(); };
      var jumps = [[at(0, 18), V.t('Tonight')], [at(1, 8), V.t('Tomorrow')], [at(1, 18), V.t('Tomorrow evening')]].filter(function (j) { return j[0] > now + 3600000 && Object.keys(hours).some(function (t) { return +t >= j[0] && +t < j[0] + 6 * 3600000; }); });
      V.$('.ol-jumps', view).innerHTML = jumps.map(function (j) { return '<button class="chip" data-jump="' + j[0] + '">' + V.icon('clock') + ' ' + j[1] + '</button>'; }).join('');
    };
    // (A TV: the remote on the first of them, once they're here — unless it has been moved — not on the button that takes sport away.)
    var t0 = Date.now(), kept = !!V.$('.ol-chips .chip:focus', view) || V.router.isBack; // (isBack: back to one further down, or drawn again: ui.js)
    var first = function () {
      if (!V.tvMode || kept || (V.pressedAt || 0) > t0 || r.q.get('k') !== null || !document.documentElement.contains(view)) return;
      var a = document.activeElement, f = V.$('.ol-b', view);
      if (f && (!a || a === document.body || view.contains(a) || (a.closest && a.closest('#topbar')))) setTimeout(function () { if (!((V.pressedAt || 0) > t0) && document.documentElement.contains(f)) { f.focus({ preventScroll: true }); if (window.pageYOffset > 0) V.scrollNow(0); } }, 30);
    };
    load(kinds).then(function (v) {
      draw(v);
      drawRems();
      first();
      // (Your teams' games come above it, sooner or later than the rest: the first of those then. It was the best of the others,
      // a page and a half further down, and the page went there by itself.)
      if (games && games.then) games.then(first);
    }, function (e) { body.innerHTML = V.failed(e); });
    view.addEventListener('click', function (e) {
      var ch = e.target.closest('[data-kind]');
      if (ch) {
        var k = ch.dataset.kind, i = kinds.indexOf(k);
        if (i >= 0 && kinds.length > 1) kinds.splice(i, 1); else if (i < 0) kinds.push(k);
        V.ls.set('onlater.k', kinds.join(','));
        chipFocus = k;
        V.router.go('#/onlater?k=' + kinds.join(','), true);
        return;
      }
      var jb = e.target.closest('[data-jump]');
      if (jb) {
        var to = V.$$('.ol-hour', body).filter(function (x) { return +x.getAttribute('data-h') >= +jb.getAttribute('data-jump'); })[0], tb = to && V.$('.ol-b', to);
        if (!tb) return;
        var bar = V.$('#topbar'), top = bar ? bar.getBoundingClientRect().bottom : 0;
        window.scrollTo(0, to.getBoundingClientRect().top + window.pageYOffset - top - 16);
        tb.focus({ preventScroll: true });
        return;
      }
      var mb = e.target.closest('[data-more]');
      if (mb) {
        var t = mb.getAttribute('data-more'), sec = mb.closest('.ol-hour'), h = hours[t], first = h.items.filter(function (x) { return h.top.indexOf(x) < 0; })[0];
        open[t] = 1;
        var tmp = document.createElement('div'); tmp.innerHTML = hour(h);
        var is = tmp.firstElementChild; sec.parentNode.replaceChild(is, sec);
        var fc = first && pick(first), f = V.$$('.ol-b', is).filter(function (b) { return fc && b.dataset.k === fc.k && b.dataset.s === String(first.s); })[0];
        if (f) f.focus({ preventScroll: true });
        return;
      }
      // (Recorded with one press; all that's told of it goes along, asked of the guide: the list has only its time and name.)
      var pb = e.target.closest('.dvr-pb');
      if (pb) { var pc = V.entry(pb.dataset.rk), px = findItem({ items: rems.concat(data ? data.items : []) }, pb.dataset.rk, pb.dataset.s); if (pc && px) V.epg.range([pc.k], px.s - 60000, px.e).then(function (r) { V.dvr.toggle(pc, Object.assign({}, (r[pc.k] || []).filter(function (p) { return p.s === px.s; })[0] || {}, { s: px.s, e: px.e, t: px.tt || px.t, m: px.m })); }, function () { V.dvr.toggle(pc, px); }); return; }
      var rb = e.target.closest('[data-rem]');
      if (rb) { rung = remBox.contains(rb) ? null : rb; var c = V.entry(rb.dataset.rem), x = (remBox.contains(rb) && findItem({ items: rems }, rb.dataset.rem, rb.dataset.s)) || (data && findItem(data, rb.dataset.rem, rb.dataset.s)); if (c && x) { var on = V.toggleReminder(c, x); V.$$('[data-rem="' + rb.dataset.rem.replace(/"/g, '\\"') + '"][data-s="' + rb.dataset.s + '"]', view).forEach(function (b2) { b2.innerHTML = V.icon(on ? 'bellf' : 'bell'); b2.setAttribute('aria-pressed', on); }); } return; }
      var b = e.target.closest('.ol-b');
      if (b && b.dataset.k) { var c2 = V.entry(b.dataset.k), x2 = (remBox.contains(b) && findItem({ items: rems }, b.dataset.k, b.dataset.s)) || (data && findItem(data, b.dataset.k, b.dataset.s)); if (c2 && x2) V.openLater(c2, x2); }
    });
    // (OK held on a TV, the right button of a mouse: the reminder at once.)
    view.addEventListener('contextmenu', function (e) {
      var b = e.target.closest('.ol-b[data-k]'), c = b && V.entry(b.dataset.k), x = c && ((remBox.contains(b) && findItem({ items: rems }, b.dataset.k, b.dataset.s)) || (data && findItem(data, b.dataset.k, b.dataset.s)));
      if (x) { e.preventDefault(); V.programmeMenu(b, c, x); }
    });
  });

  /** Home page row "On later today": the next films and matches, today and tonight. */
  V.onLaterRow = function () {
    if (!S.live.length) return null;
    var sec = document.createElement('section');
    sec.className = 'row ol-row';
    sec.dataset.row = 'onlater';
    sec.setAttribute('aria-label', V.t('On later today'));
    sec.hidden = true;
    V.laterBest().then(function (v) {
      var end = new Date(); end.setHours(23, 59, 59, 999);
      var until = Math.max(end.getTime(), Date.now() + 6 * 3600e3);
      // (3.2.0: the ones people would want to know about, in the order they start; it was the first thirty to begin.)
      var items = v.items.filter(function (x) { return x.s > Date.now() && x.s < until && !x.rr && pick(x); });
      if (items.length && items[0].w !== undefined) items = items.sort(function (a, b) { return b.w - a.w; }).slice(0, 24).sort(function (a, b) { return a.s - b.s; });
      items = items.slice(0, 30);
      if (items.length < 2) { sec.remove(); return; }
      sec.innerHTML = '<div class="row-h"><h2><a href="#/onlater">' + V.t('On later today') + ' ' + V.icon('next') + '</a></h2></div><div class="row-wrap"><div class="row-scroll ol-cards">' + items.map(function (x) {
        var c = pick(x);
        var lab = x.kind === 'film' ? V.t('Film') : x.lg && x.lg !== 'More sports' ? V.tm(x.lg) : '';
        return '<button class="ol-card k-' + x.kind + '" data-k="' + V.esc(c.k) + '" data-s="' + x.s + '"><span class="ol-when">' + V.esc(dayName(x.s) === V.t('Today') ? '' : dayName(x.s) + ' ') + V.fmtClock(x.s) + '</span><b class="clamp2">' + V.esc(x.tt || x.t) + '</b><span class="ol-ch">' + V.art(c.i, c.n, 'art sm') + '<small class="truncate">' + V.esc(lab) + (lab ? ' · ' : '') + V.esc(c.n) + '</small></span></button>';
      }).join('') + '</div></div>';
      sec.hidden = false;
      // (What has started isn't on later any more: ui.js V.cardsMoveOn. Not the one a remote is on.)
      sec._tick = function () { V.$$('.ol-card', sec).forEach(function (b) { if (+b.getAttribute('data-s') <= Date.now() && b !== document.activeElement) b.parentNode.removeChild(b); }); if (!V.$('.ol-card', sec)) sec.hidden = true; };
      sec.addEventListener('click', function (e) { var b = e.target.closest('.ol-card'); if (!b) return; var c = V.entry(b.dataset.k), x = findItem(v, b.dataset.k, b.dataset.s); if (c && x) V.openLater(c, x); });
      sec.addEventListener('contextmenu', function (e) { var b = e.target.closest('.ol-card'), c = b && V.entry(b.dataset.k), x = c && findItem(v, b.dataset.k, b.dataset.s); if (x) { e.preventDefault(); V.programmeMenu(b, c, x); } });
    }).catch(function () { sec.remove(); });
    return sec;
  };
})();
