/* Your viewing: time watched by week / month / year, what and when, compared with the period before; the household's
   totals for the admin; and a Year in review. Server side: lib/viewing.js and lib/routes-p10.js. */
'use strict';
(function () {
  var DAYS = [V.t('Monday'), V.t('Tuesday'), V.t('Wednesday'), V.t('Thursday'), V.t('Friday'), V.t('Saturday'), V.t('Sunday')];
  var MONTHS = [V.t('January'), V.t('February'), V.t('March'), V.t('April'), V.t('May'), V.t('June'), V.t('July'), V.t('August'), V.t('September'), V.t('October'), V.t('November'), V.t('December')];
  var REVIEW_MIN = 3600; // seconds in a year before it gets a review
  var KINDS = [['l', V.t('Live TV')], ['m', V.t('Movies')], ['e', V.t('Series')], ['o', V.t('Other')]];

  /** 3 h 20 min, 45 min, 120 h */
  var hm = function (s) {
    var m = Math.round((s || 0) / 60);
    if (m < 60) return m + ' min';
    var h = Math.floor(m / 60);
    return h >= 100 || !(m % 60) ? V.num(h) + ' h' : h + ' h ' + (m % 60) + ' min';
  };
  var hoursBig = function (s) { var h = (s || 0) / 3600; return h >= 10 ? V.num(Math.round(h)) : V.num(Math.round(h * 10) / 10); };
  var hourName = function (h) { if (h < 0) return ''; if (V.locale) { var hh = function (x) { return new Date(2000, 0, 1, x % 24).toLocaleTimeString(V.locale, { hour: 'numeric' }); }; return hh(h) + '–' + hh(h + 1); } // (3.0.10: as this device writes the time — 20:00–21:00 where the guide says 20:00, and AM and PM as there.)
    var at = function (x) { return V.fmtClock(new Date(2000, 0, 1, x % 24).getTime()); };
    return (/m\.?$/i.test(at(13)) ? function (s) { return s.replace(/:00/g, ''); } : String)(at(h) + '–' + at(h + 1)); };
  var partOfDay = function (h) { return h < 0 ? '' : h < 5 ? V.t('late at night') : h < 12 ? V.t('in the morning') : h < 17 ? V.t('in the afternoon') : h < 21 ? V.t('in the evening') : V.t('late in the evening'); };
  var dayOf = function (key) { var p = key.split('-'); return new Date(+p[0], +p[1] - 1, +(p[2] || 1)); };
  var shortDay = function (d) { return d.toLocaleDateString(V.locale, { day: 'numeric', month: 'short' }); };

  /** "2 h more than last week" / "about the same". (soFar: this one isn't over, so it's against the last one up to the same day.) */
  // (A sentence about the week, the month or the year: one text for each, so each can be said properly.)
  var per = function (what, w, m, y) { return what === 'week' ? w : what === 'month' ? m : y; };
  var delta = function (now, before, what, unit, soFar) {
    var s = deltaOf(now, before, what, unit);
    return s && soFar ? s + ' ' + V.t('(by the same day)') : s;
  };
  var deltaOf = function (now, before, what, unit) {
    if (!before && !now) return '';
    if (!before) return per(what, V.t('Nothing the week before'), V.t('Nothing the month before'), V.t('Nothing the year before'));
    var d = now - before;
    if (Math.abs(d) < Math.max(unit === 'time' ? 600 : 1, before * 0.05)) return per(what, V.t('About the same as the week before'), V.t('About the same as the month before'), V.t('About the same as the year before'));
    var amount = unit === 'time' ? hm(Math.abs(d)) : V.plural(Math.abs(d), unit);
    return '<span class="' + (d > 0 ? 'vw-up' : 'vw-down') + '">' + V.icon(d > 0 ? 'up' : 'down', 'tiny') + ' ' + amount + (d > 0 ? ' ' + V.t('more') : ' ' + V.t('less')) + '</span> ' + per(what, V.t('than the week before'), V.t('than the month before'), V.t('than the year before'));
  };

  /** Bars for a series of values (one colour: how much). Each bar says its value on hover and to screen readers. */
  var bars = function (vals, labels, o) {
    o = o || {};
    var max = Math.max.apply(null, vals.concat([1]));
    return '<div class="vw-bars' + (o.cls ? ' ' + o.cls : '') + '" role="list" aria-label="' + V.esc(o.label || '') + '">' + vals.map(function (v, i) {
      var tip = (o.full ? o.full[i] : labels[i]) + ': ' + (v ? hm(v) : V.t('nothing'));
      return '<div class="vw-bar' + (o.mark === i ? ' mark' : '') + (i > vals.length / 2 ? ' r' : '') + '" role="listitem" tabindex="' + (o.focus ? '0' : '-1') + '" aria-label="' + V.esc(tip) + '"><span class="vw-tip">' + V.esc(tip) + '</span><i style="height:' + (v ? 'calc((100% - 1.152rem) * ' + Math.max(0.03, Math.round((v / max) * 100) / 100) + ')' : '0') + '"></i><small>' + V.esc(labels[i]) + '</small></div>';
    }).join('') + '</div>';
  };
  var topList = function (title, list, emptyText) {
    list = list.filter(function (x) { return x.s >= 60; }); // (under a minute: a moment's look, not worth a line)
    if (!list.length) return '<section class="card-sec vw-top"><h2>' + title + '</h2><p class="dim">' + emptyText + '</p></section>';
    var max = Math.max.apply(null, list.map(function (x) { return x.s; }).concat([1]));
    return '<section class="card-sec vw-top"><h2>' + title + '</h2><ol>' + list.slice(0, 5).map(function (x) {
      var it = x.here && V.entry(x.k);
      var name = it ? '<a href="' + V.hrefOf(it) + '">' + V.esc(it.n) + '</a>' : V.esc(x.n || V.t('Something no longer here'));
      return '<li><div class="vw-li"><span class="truncate">' + name + '</span><span class="dim num">' + hm(x.s) + '</span></div><div class="vw-meter"><i style="width:' + Math.max(2, Math.round((x.s / max) * 100)) + '%"></i></div></li>';
    }).join('') + '</ol></section>';
  };

  V.route('viewing', function (view, r) {
    var period = ['week', 'month', 'year'].indexOf(r.args[0]) >= 0 ? r.args[0] : 'week';
    var offset = Math.max(0, parseInt(r.q.get('back'), 10) || 0);
    var house = r.q.get('who') === 'house' && S.profile.admin;
    var now = new Date();
    var reviewYear = now.getMonth() === 11 ? now.getFullYear() : now.getFullYear() - 1;
    var href = function (p, b, h) { return '#/viewing/' + p + (b || h ? '?' + [b ? 'back=' + b : '', h ? 'who=house' : ''].filter(Boolean).join('&') : ''); };
    var what = { week: 'week', month: 'month', year: 'year' }[period];
    view.innerHTML = V.pageHead(V.t('Your viewing'), '<span class="vw-review"></span>') +
      '<div class="tabs" role="tablist">' + [['week', V.t('Week')], ['month', V.t('Month')], ['year', V.t('Year')]].map(function (t) { return '<a role="tab" class="tab' + (t[0] === period ? ' on' : '') + '" aria-selected="' + (t[0] === period) + '" href="' + href(t[0], 0, house) + '">' + t[1] + '</a>'; }).join('') + '</div>' +
      '<div class="vw-nav"><a class="icon-btn" href="' + href(period, offset + 1, house) + '" aria-label="' + per(what, V.t('The week before'), V.t('The month before'), V.t('The year before')) + '">' + V.icon('back') + '</a><h2 class="vw-when" aria-live="polite"></h2>' +
      (offset ? '<a class="icon-btn" href="' + href(period, offset - 1, house) + '" aria-label="' + per(what, V.t('The week after'), V.t('The month after'), V.t('The year after')) + '">' + V.icon('next') + '</a>' : '<span class="icon-btn ghost" aria-hidden="true"></span>') +
      (S.profile.admin ? '<span class="sp"></span><div class="chips" role="toolbar" aria-label="' + V.t('Whose viewing') + '"><a class="chip' + (house ? '' : ' on') + '"' + (house ? '' : ' aria-current="true"') + ' href="' + href(period, offset, false) + '">' + V.esc(S.profile.name) + '</a><a class="chip' + (house ? ' on' : '') + '"' + (house ? ' aria-current="true"' : '') + ' href="' + href(period, offset, true) + '">' + V.icon('users', 'tiny') + ' ' + V.t('Household') + '</a></div>' : '') +
      '</div><div class="vw-body"><div class="spinner"></div></div>';
    var body = V.$('.vw-body', view), when = V.$('.vw-when', view), memo = 'reviewYear.' + S.profile.id;
    var toReview = function (best) { var slot = V.$('.vw-review', view); if (best && slot) slot.innerHTML = '<a class="btn" href="#/review/' + best + '">' + V.icon('sparkle') + ' ' + V.t('Your {best} in review', { best: best }) + '</a>'; else if (slot) slot.innerHTML = ''; };
    // (3.4.0: there at once when it was the last time: it came in above the tabs, and everything went down a line.)
    toReview(V.ls.get(memo, 0) === reviewYear ? reviewYear : 0);
    // A year in review only for a year with at least an hour watched (this year from December).
    V.api('/api/viewing/years').then(function (ys) {
      var best = 0;
      Object.keys(ys).forEach(function (y) { y = +y; if (y <= reviewYear && ys[y] >= REVIEW_MIN && y > best) best = y; });
      V.ls.set(memo, best);
      toReview(best);
    }).catch(function () {});
    // (from and to are midnights by the server's clock: half a day in, they're the right dates here too, whatever this
    // device's time zone — and the week's last day stays Sunday when a clock change makes it 23 hours long.)
    var label = function (d) {
      var a = new Date(d.from + 43200e3), z = new Date(d.to - 43200e3);
      if (period === 'year') return String(a.getFullYear());
      if (period === 'month') return MONTHS[a.getMonth()] + ' ' + a.getFullYear();
      return (offset === 0 ? V.t('This week ·') + ' ' : offset === 1 ? V.t('Last week ·') + ' ' : '') + shortDay(a) + ' – ' + shortDay(z);
    };
    // (Said at once, by the calendar here. Empty until the numbers came, what stood beside it went to the next line then. 3.4.0)
    var y0 = now.getFullYear(), m0 = now.getMonth(), d0 = now.getDate() - (now.getDay() + 6) % 7 - 7 * offset;
    when.textContent = label(period === 'year' ? { from: +new Date(y0 - offset, 0, 1), to: +new Date(y0 - offset + 1, 0, 1) } : period === 'month' ? { from: +new Date(y0, m0 - offset, 1), to: +new Date(y0, m0 - offset + 1, 1) } : { from: +new Date(y0, m0, d0), to: +new Date(y0, m0, d0 + 7) });
    if (house) {
      V.api('/api/admin/viewing?period=' + period + '&offset=' + offset).then(function (d) {
        when.textContent = label(d);
        var max = Math.max.apply(null, d.people.map(function (p) { return p.total.s; }).concat([1]));
        body.innerHTML = '<div class="vw-tiles">' + tile(V.t('Household time watched'), hm(d.total.s), delta(d.total.s, d.previous.s, what, 'time', d.soFar)) + tile(V.t('Movies finished'), String(d.total.f || 0), delta(d.total.f, d.previous.f, what, 'movie', d.soFar)) +
          KINDS.slice(0, 3).map(function (k) { return tile(k[1], hm(d.total[k[0]] || 0), ''); }).join('') + '</div>' +
          '<section class="card-sec"><h2>' + V.t('By profile') + '</h2><ol class="vw-people">' + d.people.slice().sort(function (a, b) { return b.total.s - a.total.s; }).map(function (p) {
            return '<li>' + V.avatar(p.avatar, 'sm') + '<div class="grow"><div class="vw-li"><b class="truncate">' + V.esc(p.name) + '</b><span class="dim num">' + hm(p.total.s) + '</span></div><div class="vw-meter"><i style="width:' + Math.max(p.total.s ? 2 : 0, Math.round((p.total.s / max) * 100)) + '%"></i></div>' +
              '<div class="faint small">' + KINDS.slice(0, 3).map(function (k) { return k[1] + ' ' + hm(p.total[k[0]] || 0); }).join(' · ') + (p.total.f ? ' ' + V.tn(p.total.f, '· {count} finished', '· {count} finished', { count: V.plural(p.total.f, 'movie') }) : '') + '</div></div></li>';
          }).join('') + '</ol><p class="dim small">' + V.t('Only totals are shown here: what each person watched stays on their own page.') + '</p></section>';
      }).catch(function (e) { body.innerHTML = V.failed(e); });
      return;
    }
    V.api('/api/viewing?period=' + period + '&offset=' + offset).then(function (d) {
      when.textContent = label(d);
      var t = d.total, p = d.previous;
      if (!t.s && !p.s && offset === 0 && !d.firstDay) { body.innerHTML = V.empty(V.t('Nothing watched yet'), V.t('Watch something and your time, favourites and habits show up here.')); return; }
      var labels, full;
      if (period === 'year') { labels = d.series.map(function (x) { return MONTHS[+x.key.slice(5, 7) - 1].slice(0, 3); }); full = d.series.map(function (x) { return MONTHS[+x.key.slice(5, 7) - 1]; }); }
      else if (period === 'month') { labels = d.series.map(function (x) { var n = +x.key.slice(8, 10); return n === 1 || n % 5 === 0 ? String(n) : ''; }); full = d.series.map(function (x) { return shortDay(dayOf(x.key)); }); }
      else { labels = d.series.map(function (x) { return DAYS[(dayOf(x.key).getDay() + 6) % 7].slice(0, 3); }); full = d.series.map(function (x) { return DAYS[(dayOf(x.key).getDay() + 6) % 7] + ' ' + shortDay(dayOf(x.key)); }); }
      var todayKey = (function () { var n = new Date(); return n.getFullYear() + '-' + ('0' + (n.getMonth() + 1)).slice(-2) + '-' + ('0' + n.getDate()).slice(-2); })();
      var mark = -1;
      d.series.forEach(function (x, i) { if (x.key === todayKey || x.key === todayKey.slice(0, 7)) mark = i; });
      var kinds = KINDS.filter(function (k) { return t[k[0]] >= 60; });
      d.genres = d.genres.filter(function (g) { return g.s >= 60; });
      var sum = t.s || 1;
      body.innerHTML = '<div class="vw-tiles">' +
        tile(V.t('Time watched'), hm(t.s), delta(t.s, p.s, what, 'time', d.soFar)) +
        tile(V.t('Movies finished'), String(t.f || 0), delta(t.f, p.f, what, 'movie', d.soFar)) +
        tile(V.t('Days you watched'), String(t.days), period === 'week' ? V.t('out of 7') : V.t('longest run: {count}', { count: V.plural(t.streak, 'day') })) +
        tile(V.t('Longest streak'), V.plural(d.longest, 'day'), d.current ? V.t('Now: {count} in a row', { count: V.plural(d.current, 'day') }) : V.t('Watch something today to start one')) + '</div>' +
        '<section class="card-sec"><h2>' + (period === 'year' ? V.t('Time watched each month') : V.t('Time watched each day')) + '</h2>' + bars(d.series.map(function (x) { return x.s; }), labels, { full: full, mark: mark, focus: true, label: V.t('Time watched') }) +
        (kinds.length ? '<div class="vw-kinds" aria-label="' + V.t('By type') + '">' + kinds.map(function (k) { return '<div class="vw-kind"><div class="vw-li"><b>' + k[1] + '</b><span class="dim num">' + hm(t[k[0]]) + ' · ' + Math.round((t[k[0]] / sum) * 100) + '%</span></div><div class="vw-meter"><i style="width:' + Math.max(2, Math.round((t[k[0]] / sum) * 100)) + '%"></i></div></div>'; }).join('') + '</div>' : '') + '</section>' +
        // (3.0.10: a week over six weeks ago has its hours only. It said "No series this week", "No films this week" and
        // "Not enough yet" under them.)
        (d.bare ? '<p class="dim">' + V.t('What was watched, and when, is kept day by day for six weeks: this week has only its totals. <a href="{href}">The month</a> has the rest.', { href: href('month', (now.getFullYear() - new Date(d.from + 43200e3).getFullYear()) * 12 + now.getMonth() - new Date(d.from + 43200e3).getMonth(), false) }) + '</p>' :
        '<div class="vw-cols">' +
        topList(V.t('Top series'), d.shows, per(what, V.t('No series this week.'), V.t('No series this month.'), V.t('No series this year.'))) + topList(V.t('Top movies'), d.films, per(what, V.t('No movies this week.'), V.t('No movies this month.'), V.t('No movies this year.'))) + topList(V.t('Top channels'), d.channels, per(what, V.t('No live TV this week.'), V.t('No live TV this month.'), V.t('No live TV this year.'))) +
        '<section class="card-sec vw-top"><h2>' + V.t('Top genres') + '</h2>' + (d.genres.length ? '<div class="chips">' + d.genres.map(function (g) { return '<span class="chip">' + V.esc(V.t(g.g)) + ' <small>' + hm(g.s) + '</small></span>'; }).join('') + '</div>' : '<p class="dim">' + V.t('Genres show up once titles have them (TMDB adds them).') + '</p>') + '</section>' +
        '</div>' +
        '<section class="card-sec"><h2>' + V.t('When you watch') + '</h2>' + (d.bestDay >= 0 ? '<p>' + (d.bestHour >= 0 ? V.t('Mostly on <b>{DAYS}s</b>, {partOfDay} (busiest hour: <b>{hourName}</b>).', { DAYS: DAYS[d.bestDay], partOfDay: partOfDay(d.bestHour), hourName: hourName(d.bestHour) }) : V.t('Mostly on <b>{DAYS}s</b>.', { DAYS: DAYS[d.bestDay] })) + '</p>' : '<p class="dim">' + V.t('Not enough yet.') + '</p>') +
        '<div class="vw-when2"><div><h3 class="small dim">' + V.t('By day of the week') + '</h3>' + bars(d.week, DAYS.map(function (x) { return x.slice(0, 2); }), { full: DAYS, mark: d.bestDay, cls: 'sm', label: V.t('By day of the week') }) + '</div>' +
        '<div><h3 class="small dim">' + V.t('By hour') + '</h3>' + bars(d.hours, d.hours.map(function (x, i) { return i % 6 ? '' : String(i); }), { full: d.hours.map(function (x, i) { return hourName(i); }), mark: d.bestHour, cls: 'sm hours', label: V.t('By hour of the day') }) + '</div></div></section>') +
        '<p class="dim small center">' + V.t('Counted from what this profile plays here{x}. Paused history isn’t counted.', { x: (d.firstDay ? V.t(', since {dayOf}', { dayOf: dayOf(d.firstDay).toLocaleDateString(V.locale, { day: 'numeric', month: 'long', year: 'numeric' }) }) : '') }) + '</p>';
    }).catch(function (e) { body.innerHTML = V.failed(e); });
  });
  function tile(name, value, note) { return '<div class="vw-tile"><div class="dim small">' + V.esc(name) + '</div><div class="vw-big num">' + V.esc(value) + '</div>' + (note ? '<div class="small vw-note">' + note + '</div>' : '') + '</div>'; }

  // ------------------------------------------------------------ year in review
  V.route('review', function (view, r) {
    var now = new Date();
    var year = parseInt(r.args[0], 10) || (now.getMonth() === 11 ? now.getFullYear() : now.getFullYear() - 1);
    view.innerHTML = '<div class="yr-page"><div class="spinner"></div></div>';
    var box = V.$('.yr-page', view);
    V.api('/api/viewing/review?year=' + year).then(function (d) {
      var t = d.total;
      var head = '<header class="page-h"><h1>' + V.t('Your {year} in review', { year: year }) + '</h1><a class="btn" href="#/viewing/year?back=' + (now.getFullYear() - year) + '">' + V.icon('chart') + ' ' + V.t('All the numbers') + '</a></header>';
      if (t.s < REVIEW_MIN) { box.innerHTML = '<header class="page-h"><h1>' + V.t('Your {year} in review', { year: year }) + '</h1></header>' + V.empty(V.t('Not enough to look back on'), t.s ? V.t('There’s less than an hour of viewing recorded for {year} on this profile — a year in review needs a bit more.', { year: year }) : V.t('There’s no viewing recorded for {year} on this profile.', { year: year }), '<div class="btn-row empty-acts"><a class="btn primary" href="#/viewing">' + V.t('Your viewing') + '</a><a class="btn" href="#/home">' + V.t('Home') + '</a></div>'); return; }
      var first = function (l) { return l && l[0]; };
      var poster = function (x) { var it = x && x.here && V.entry(x.k); return it ? V.art(it.i, it.n, 'art yr-poster') : ''; };
      var rest = function (l) { return l.length > 1 ? '<ol start="2" class="yr-rest">' + l.slice(1).map(function (x, i) { return '<li><span class="yr-n" aria-hidden="true">' + (i + 2) + '.</span><span class="truncate">' + V.esc(x.n) + '</span><span class="num">' + hm(x.s) + '</span></li>'; }).join('') + '</ol>' : ''; };
      var cards = [];
      cards.push('<section class="yr-card yr-c1" tabindex="0" aria-label="' + V.t('Your year') + '"><div class="yr-k">' + V.esc(d.name) + V.t(', your {year}', { year: year }) + '</div><div class="yr-huge num">' + hoursBig(t.s) + '</div><div class="yr-unit">' + V.t('hours watched') + '</div>' +
        '<p class="yr-p">' + V.t('That’s {count} with something on{x}.', { count: V.plural(t.days, 'day'), x: (t.f ? V.tn(t.f, ', and {count} watched to the end', ', and {count} watched to the end', { count: V.plural(t.f, 'movie') }) : '') }) + '</p></section>');
      var s1 = first(d.shows);
      if (s1) cards.push('<section class="yr-card yr-c2" tabindex="0" aria-label="' + V.t('Your top series') + '"><div class="yr-k">' + V.t('Your series of the year') + '</div>' + poster(s1) + '<div class="yr-name">' + V.esc(s1.n) + '</div><div class="yr-p">' + hm(s1.s) + '</div>' + rest(d.shows) + '</section>');
      var f1 = first(d.films);
      if (f1) cards.push('<section class="yr-card yr-c3" tabindex="0" aria-label="' + V.t('Your top movies') + '"><div class="yr-k">' + V.t('Movies you spent the most time with') + '</div>' + poster(f1) + '<div class="yr-name">' + V.esc(f1.n) + '</div>' + rest(d.films) + (t.f ? '<div class="yr-p">' + V.tn(t.f, '{count} finished in all', '{count} finished in all', { count: V.plural(t.f, 'movie') }) + '</div>' : '') + '</section>');
      var c1 = first(d.channels);
      if (c1) cards.push('<section class="yr-card yr-c4" tabindex="0" aria-label="' + V.t('Your top channels') + '"><div class="yr-k">' + V.t('Your channel') + '</div><div class="yr-name">' + V.esc(c1.n) + '</div><div class="yr-p">' + hm(c1.s) + ' ' + V.t('of live TV there') + '</div>' + rest(d.channels) + '</section>');
      if (d.genres.length) cards.push('<section class="yr-card yr-c5" tabindex="0" aria-label="' + V.t('Your top genres') + '"><div class="yr-k">' + V.t('What you were in the mood for') + '</div><div class="yr-genres">' + d.genres.map(function (g, i) { return '<span class="yr-g g' + i + '">' + V.esc(V.t(g.g)) + '</span>'; }).join('') + '</div></section>');
      cards.push('<section class="yr-card yr-c6" tabindex="0" aria-label="' + V.t('Your rhythm') + '"><div class="yr-k">' + V.t('Your rhythm') + '</div>' +
        (d.bestMonth >= 0 ? '<div class="yr-row"><span>' + V.t('Busiest month') + '</span><b>' + MONTHS[d.bestMonth] + '</b></div>' : '') +
        (d.bestDay >= 0 ? '<div class="yr-row"><span>' + V.t('Favourite day') + '</span><b>' + DAYS[d.bestDay] + '</b></div>' : '') +
        (d.bestHour >= 0 ? '<div class="yr-row"><span>' + V.t('Favourite time') + '</span><b>' + hourName(d.bestHour) + '</b></div>' : '') +
        '<div class="yr-row"><span>' + V.t('Longest streak') + '</span><b>' + V.plural(t.streak, 'day') + '</b></div>' +
        bars(d.months, MONTHS.map(function (m) { return m.charAt(0); }), { full: MONTHS, mark: d.bestMonth, cls: 'yr-bars', label: V.t('Time watched each month') }) + '</section>');
      box.innerHTML = head + '<div class="yr-cards">' + cards.join('') + '</div>';
    }).catch(function (e) {
      box.innerHTML = '<header class="page-h"><h1>' + V.t('Year in review') + '</h1></header>' + V.empty(e && e.status === 400 ? V.t('Not yet') : V.t('Can’t show it just now'), V.esc(V.tm(e.message)), '<div class="btn-row empty-acts">' + (e && e.status === 400 ? '' : '<button class="btn primary" data-again>' + V.t('Try again') + '</button>') + '<a class="btn" href="#/review/' + (now.getFullYear() - 1) + '">' + V.t('Your') + ' ' + (now.getFullYear() - 1) + '</a><a class="btn" href="#/viewing">' + V.t('Your viewing') + '</a></div>');
      var ag = V.$('[data-again]', box); if (ag) ag.onclick = V.router.refresh;
    });
  });
})();
