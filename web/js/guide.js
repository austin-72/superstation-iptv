/* TV guide grid: channels down the side, time across. Only the rows on screen are drawn. */
'use strict';
V.route('guide', function (view, r) {
  // (Pixels per minute. A phone, 3.2.0: 3.5, not 4, and names on two lines: an hour and a quarter where there was one.)
  var phone = window.innerWidth <= 760, PX = phone ? 3.5 : 6;
  // (3.4.0: higher rows and wider hours where the letters are larger: a TV with Text size at Large, or a big one. The rows kept
  // their 64 pixels, and the times and the lower half of the names were cut off.)
  var big = Math.max(1, (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 24);
  var ROW = Math.round(64 * big);
  PX = Math.round(PX * big * 10) / 10;
  var dayOff = parseInt(r.q.get('d') || '0', 10) || 0;
  var g = r.q.get('g') || V.startGroup('guide', V.ls.get('guidegroup')) || '';
  var colours = V.pref('guideColours') !== false;
  var onlyEpg = V.ls.get('guideOnlyEpg', true);
  var maxPast = Math.max(0, Math.min(7, S.live.reduce(function (m, c) { return c.cu ? Math.max(m, (c.cu.days || 7)) : m; }, 0)));
  var day0 = new Date(); day0.setHours(0, 0, 0, 0);
  // (Midnight to midnight of that day by the calendar: a day the clocks change is 23 or 25 hours long.)
  var start = new Date(day0.getFullYear(), day0.getMonth(), day0.getDate() + dayOff).getTime();
  var end = new Date(day0.getFullYear(), day0.getMonth(), day0.getDate() + dayOff + 1).getTime();
  // Only channels in your languages (Settings → Languages): ones whose language couldn't be worked out stay out
  // of the guide (they're still on the Live TV page). Favourites always show.
  var want = (S.profile && S.profile.langs && S.profile.langs.length ? S.profile.langs : (S.settings.defaultLangs || []));
  // (Asked of each of 33,000 channels: its languages first, and whether it's a favourite only of those that need it.)
  var langOk = function (c) { if (!want.length) return true; for (var i = 0, l = c.lg || []; i < l.length; i++) if (want.indexOf(l[i]) >= 0) return true; return V.inList('favs', c.k); };
  var mine = g === '__fav' || g.indexOf('__my:') === 0;
  // (3.2.0: your favourites, then the channels people know, those with something on first: chanlists.js V.chanOrder. It
  // began at the lists' number 1, a French one. By number: chosen on Live TV, or in Options here.)
  var suggested = !mine && !!V.chanOrder && !V.chanSort(), pool = g ? V.channelsFor(g, 'live') : S.live;
  if (V.chanOrder && !mine) pool = V.chanOrder(pool, { g: g, mine: !g });
  var chans = pool.filter(function (c) { return (!onlyEpg || c.E) && (mine || langOk(c)); });
  // (3.4.0: none in your languages, and some whose language nobody knows: those, as on Live TV. The page said "None of these
  // channels have TV listings", and what it told to turn off brought none either.)
  if (!chans.length && !mine) chans = pool.filter(function (c) { return !onlyEpg || c.E; });
  // ?kind=sport (Home's "Sports on now" → See all): only the channels with that on now, in that row's order.
  var kind = r.q.get('kind') || '';
  var kindDef = kind && V.ON_TV ? V.ON_TV.filter(function (x) { return x.id === kind; })[0] : null;
  if (kindDef && V.onTvNow) chans = V.onTvNow(kind).filter(function (c) { return !onlyEpg || c.E; });
  if (suggested && !kindDef && V.epg.any && V.epg.any()) {
    var on1 = [], off1 = [];
    chans.forEach(function (c) { (V.epg.listed(c) || V.inList('favs', c.k) ? on1 : off1).push(c); });
    chans = on1.concat(off1);
  }
  var dayOpts = [];
  for (var d = -maxPast; d <= 7; d++) dayOpts.push('<option value="' + d + '"' + (d === dayOff ? ' selected' : '') + '>' + V.fmtDay(new Date(day0.getFullYear(), day0.getMonth(), day0.getDate() + d, 12).getTime()) + '</option>');
  view.innerHTML = V.pageHead(V.t('TV guide'), '<div class="page-tools">' +
    '<select class="input" data-day aria-label="' + V.t('Day') + '">' + dayOpts.join('') + '</select>' +
    '<select class="input" data-grp aria-label="' + V.t('Group') + '">' + V.groupOptions(V.channelGroups('live', { recent: false, empty: true }).map(function (x) { return x.head ? x : { v: x.v, l: x.l, kind: x.kind }; }), g) + '</select>' +
    // (2.9: one line — day, group, Now, search, and Options for the rest: only channels with listings, the genre
    // colours, On later.)
    '<button class="btn" data-now>' + V.icon('clock') + ' ' + V.t('Now') + '</button>' +
    '<button class="btn g-eve" data-eve>' + V.t('Evening') + '</button>' +
    '<form class="inline g-sf" data-sf><input class="input" type="search" placeholder="' + V.t('Search listings') + '" aria-label="' + V.t('Search listings') + '" data-sq><button class="btn" aria-label="' + V.t('Search') + '">' + V.icon('search') + '</button></form>' +
    '<button class="btn" data-gopts aria-haspopup="menu" aria-label="' + V.t('Options') + '">' + V.icon('sliders') + '<span class="g-opt-l"> ' + V.t('Options') + '</span></button></div>') + hoursHtml() + (V.tvMode ? '<div class="g-info" aria-live="off"></div>' : colours && !phone ? V.guideLegend(colours) : '') +
    (kindDef ? '<p class="g-kind dim">' + V.esc(kindDef.label) + ' ' + V.t('· <a href="#/guide">Every channel</a>') + '</p>' : '') +
    '<div class="guide" tabindex="-1"><div class="g-corner"><span class="truncate">' + V.esc(V.fmtDay(start + 3600e3)) + '</span><span class="g-steps"><button class="icon-btn sm" data-step="-1" aria-label="' + V.t('Earlier') + '" title="' + V.t('Earlier') + '">' + V.icon('back') + '</button><button class="icon-btn sm" data-step="1" aria-label="' + V.t('Later') + '" title="' + V.t('Later') + '">' + V.icon('next') + '</button></span></div><div class="g-times"></div><div class="g-chans"></div><div class="g-body"><div class="g-canvas"></div><div class="g-nowline"></div></div></div>';
  /** A phone: the hours of that day to go to with a tap, beside Now ("what's on at eight?"). */
  function hoursHtml() {
    if (!phone) return '';
    var h0 = dayOff ? -1 : new Date().getHours(), H = (dayOff ? [8] : []).concat([12, 15, 18, 20, 22]).filter(function (h) { return h > h0; });
    return '<div class="chips g-hours" role="group" aria-label="' + V.t('Go to a time') + '"><button class="chip" data-hour="now">' + V.icon('clock') + ' ' + V.t('Now') + '</button>' + H.map(function (h) { return '<button class="chip" data-hour="' + h + '">' + V.fmtClock(new Date(start).setHours(h)).replace(/:00(?=\s?[AP])/i, '') + '</button>'; }).join('') + '</div>';
  }
  if (!chans.length) { V.$('.guide', view).outerHTML = V.empty(V.t('No guide listings'), S.live.length ? V.t('None of these channels have TV listings. Turn off “Only channels with listings” in Options to see them anyway.') : V.t('There are no live channels.')); bindTools(); return; }
  var body = V.$('.g-body', view), canvas = V.$('.g-canvas', view), times = V.$('.g-times', view), side = V.$('.g-chans', view), nowline = V.$('.g-nowline', view);
  var width = (end - start) / 60000 * PX;
  canvas.style.width = width + 'px';
  if (ROW !== 64) V.$('.guide', view).style.setProperty('--gr', ROW + 'px');
  canvas.style.height = chans.length * ROW + 'px';
  // (The channel column keeps the grid's height and scrolls with the programmes: its rows are placed absolutely.)
  var th = '';
  for (var t = start; t < end; t += 1800e3) th += '<span style="left:' + (t - start) / 60000 * PX + 'px">' + V.fmtClock(t) + '</span>';
  times.innerHTML = '<div style="width:' + width + 'px">' + th + '</div>';
  // Rows drawn (index → a token, so listings that arrive after their row was let go aren't drawn twice).
  var drawn = new Map(), tok = 0;
  // Which rows' listings have been asked for (row → that token), and how many questions are under way: two at most, and
  // the next is about the rows on screen by then (3.0.10). The scroll bar dragged down the channels asked for every
  // stretch it went past: on a slow connection those answers all came first, and the place it stopped at stood empty.
  var asked = {}, busy = 0;
  // Each row's programmes, as drawn. (Looked for through everything drawn instead — up to 400 rows, ten thousand and
  // more buttons — for each of the ten rows on screen, at every step of a scroll.)
  var byRow = {};
  // Each drawn row's listings and which of them are drawn (3.0.10): those about what's on screen, a screen's width either
  // side, the rest as the grid is moved sideways. (The whole day of every row was some 40 buttons a row, nine in ten of
  // them out of sight, and each step of a scroll had the browser go over thousands: half a second a step on a computer.)
  var rows = {};
  var progsOf = function (i) { return byRow[i] || []; };
  var px = function (ms) { return (ms - start) / 60000 * PX; };
  /** Row i's programmes that are to be drawn now and aren't yet. */
  function progsHtml(i) {
    var st = rows[i], list = st.list, c = chans[i], html = '', now = Date.now(), n = list.length;
    var w = body.clientWidth || 800, x0 = body.scrollLeft, x1 = x0 + w;
    // (Already drawn to a whole programme well past each edge of the screen: nothing to do.)
    if (st.b > st.a && (st.a === 0 || px(list[st.a].e) < x0 - w / 3) && (st.b === n || px(list[st.b - 1].s) > x1 + w / 3)) return '';
    x0 -= w; x1 += w;
    // (And one more each side, for the arrow keys: the next programme may be hours away.)
    var a = 0, b = n;
    while (a < n - 1 && px(list[a].e) <= x0) a++;
    while (b > a + 1 && px(list[b - 1].s) >= x1) b--;
    a = Math.max(0, a - 1); b = Math.min(n, b + 1);
    if (st.b > st.a) { a = Math.min(a, st.a); b = Math.max(b, st.b); }
    for (var j = a; j < b; j++) {
      if (j >= st.a && j < st.b) continue;
      var p = list[j], l = Math.max(0, px(p.s)), rr = Math.min(width, px(p.e));
      if (rr - l < 2) continue;
      var cls = (p.e <= now ? (!p.ph && V.catchup.canPlay(c, p) ? 'past arch' : 'past') : p.s <= now ? 'now' : '') + (V.dvr && V.dvr.gridMark(c, p) ? ' rec' : '') + (p.ph ? ' ph' : colours ? ' k-' + (V.progKind(p, c) || 'none') : '');
      var rem = V.hasReminder(c, p);
      html += '<button class="gp ' + cls + '" data-r="' + i + '" style="top:' + i * ROW + 'px;left:' + l + 'px;width:' + (rr - l - 2) + 'px" data-k="' + V.esc(c.k) + '" data-s="' + p.s + '" data-e="' + p.e + '" title="' + V.esc(p.t + ' · ' + V.fmtClock(p.s) + '–' + V.fmtClock(p.e)) + '"><b class="truncate">' + (rem ? V.icon('bellf', 'tiny') : '') + V.esc(p.t) + '</b><small class="truncate">' + V.fmtClock(p.s) + (p.st ? ' · ' + V.esc(p.st) : '') + '</small></button>';
    }
    st.a = a; st.b = b;
    return html;
  }
  function put(html) {
    var el = canvas.lastElementChild;
    canvas.insertAdjacentHTML('beforeend', html);
    for (el = el ? el.nextElementSibling : canvas.firstElementChild; el; el = el.nextElementSibling) if (el.hasAttribute('data-s')) { var er = el.getAttribute('data-r'); (byRow[er] || (byRow[er] = [])).push(el); }
  }
  /** Rows let go. (Their programmes too: the arrow keys went on finding ones taken off the page, and stood still.) */
  function drop(i) { drawn.delete(i); delete byRow[i]; delete rows[i]; delete asked[i]; }
  var topWas = null;
  function draw() {
    var top = body.scrollTop, h = body.clientHeight;
    var a = Math.max(0, Math.floor(top / ROW) - 4), b = Math.min(chans.length, Math.ceil((top + h) / ROW) + 4);
    var need = [], wider = '';
    for (var i = a; i < b; i++) { if (!drawn.has(i)) need.push(i); if (rows[i]) wider += progsHtml(i); }
    if (wider) { put(wider); queueShift(); }
    if (need.length) side.insertAdjacentHTML('beforeend', need.map(function (i) { var c = chans[i]; return '<button class="g-ch" data-r="' + i + '" style="top:' + i * ROW + 'px" data-k="' + V.esc(c.k) + '" title="' + V.esc(c.n) + '" aria-label="' + V.esc(c.n + (V.isDown && V.isDown(c.k) ? ' ' + V.t('(may be down)') : '')) + '"><span class="num">' + (c.no || '') + '</span>' + V.art(c.i, c.n, 'art sm') + '<span class="dn-row g-ch-t"><span class="truncate">' + V.esc(c.n) + '</span>' + (V.downMark ? V.downMark(c) : '') + '</span></button>'; }).join(''));
    if (need.length) side.scrollTop = body.scrollTop; // (rows drawn just now: the column can scroll that far now)
    need.forEach(function (i) { drawn.set(i, 1); });
    need = [];
    for (var j = a; j < b; j++) if (!asked[j]) need.push(j);
    if (!need.length || busy >= 2) return;
    // (3.2.0: and the eight after them, the way one is going. An arrow held down asked the server for one row at a time, forty
    // questions for forty channels, and the grid was laid out anew for each answer.)
    var way = topWas === null || top === topWas ? 0 : top > topWas ? 1 : -1;
    topWas = top;
    for (var m = 0; way && m < 8; m++) { var x = way > 0 ? b + m : a - 1 - m; if (x >= 0 && x < chans.length && !asked[x]) need.push(x); }
    var mine = ++tok;
    need.forEach(function (i) { asked[i] = mine; });
    var keys = need.map(function (i) { return chans[i].k; });
    busy++;
    var back = false, free = function () { if (!back) { back = true; busy--; } };
    setTimeout(function () { if (!back && body.clientHeight) { free(); draw(); } }, 8000); // (one that hangs doesn't hold the others up)
    // (3.4.0: longer than a moment, and it says so. An empty grid looked like a day without programmes.)
    var late = false;
    setTimeout(function () {
      if (answered || !document.documentElement.contains(body)) return;
      var w = need.filter(function (i) { return asked[i] === mine; });
      if (!w.length) return;
      late = true;
      put(w.map(function (i) { return '<div class="gp none" data-w="' + mine + '" data-r="' + i + '" style="top:' + i * ROW + 'px;left:0;width:' + width + 'px"><span class="gp-stick">' + V.t('Loading…') + '</span></div>'; }).join(''));
    }, 900);
    var answered = false;
    V.epg.range(keys, start, end).then(function (res) {
      answered = true;
      if (late) V.$$('[data-w="' + mine + '"]', canvas).forEach(function (el) { el.parentNode.removeChild(el); });
      free();
      var html = '';
      need.forEach(function (i) {
        if (asked[i] !== mine) return;
        var c = chans[i];
        var list = res[c.k] || [];
        if (!list.length && res.failed) html += '<div class="gp none" data-r="' + i + '" style="top:' + i * ROW + 'px;left:0;width:' + width + 'px"><span class="gp-stick">' + V.t('Loading…') + '</span></div>';
        else if (!list.length) html += (V.parental && !V.parental.open(c) ? '<div class="gp none" data-r="' + i + '" style="top:' + i * ROW + 'px;left:0;width:' + width + 'px"><span class="gp-stick">' + V.icon('lock') + ' ' + V.t('Locked') + '</span></div>' : '<div class="gp none why" role="button" tabindex="0" data-r="' + i + '" data-k="' + V.esc(c.k) + '" style="top:' + i * ROW + 'px;left:0;width:' + width + 'px"><span class="gp-stick">' + V.t('No listings · why?') + '</span></div>');
        if (list.length) { rows[i] = { list: list, a: 0, b: 0 }; html += progsHtml(i); }
        // The listings stop part-way through the day: say so in the empty space rather than leave it blank.
        var last = list.length ? list[list.length - 1].e : 0;
        if (last && last < end - 30 * 60e3 && !res.failed) { var ll = Math.max(0, px(last)); html += '<div class="gp none" data-r="' + i + '" style="top:' + i * ROW + 'px;left:' + ll + 'px;width:' + (width - ll) + 'px"><span class="gp-stick">' + (last > start ? V.t('No listings after {last}', { last: V.fmtClock(last) }) : V.t('No listings')) + '</span></div>'; }
      });
      put(html);
      prune();
      queueShift();
      if (wantNow) focusNow();
      if (wantRow !== null) goRow(wantRow);
      if (refocus) {
        var again = V.$$('.gp[data-s="' + refocus[1] + '"]', canvas).filter(function (x) { return x.getAttribute('data-k') === refocus[0]; })[0], ae2 = document.activeElement;
        // (3.2.0: also from where the page put it meanwhile — the Options button — as long as nobody has pressed anything.)
        var free2 = !ae2 || ae2 === document.body || ae2.id === 'view' || (V.tvMode && !((V.pressedAt || 0) > drawnAt) && view.contains(ae2));
        if (again || !free2) refocus = null;
        if (again && free2) again.focus({ preventScroll: true });
      }
      if (res.failed) later(need, mine); else fails = 0;
      if (body.clientHeight) draw(); // (for rows come on screen meanwhile; none once the page has been left)
    });
  }
  // (3.0.9: the server restarting, a proxy's error page or a dropped connection: those rows are asked for again in a few
  // seconds. They said "No listings" until the page was opened again.)
  var fails = 0;
  function later(list, mine) {
    setTimeout(function () {
      if (!document.documentElement.contains(body)) return;
      var ae = document.activeElement, at = ae && ae.getAttribute && body.contains(ae) ? [ae.getAttribute('data-r'), ae.getAttribute('data-s')] : null;
      list = list.filter(function (i) { return asked[i] === mine; });
      if (!list.length) return;
      list.forEach(function (i) { drop(i); V.$$('[data-r="' + i + '"]', side).concat(V.$$('[data-r="' + i + '"]', canvas)).forEach(function (el) { el.parentNode.removeChild(el); }); });
      draw();
      if (at) setTimeout(function () { var el = !canvas.contains(document.activeElement) && V.$('.gp[data-r="' + at[0] + '"]' + (at[1] ? '[data-s="' + at[1] + '"]' : ''), canvas); if (el) el.focus({ preventScroll: true }); }, 400);
    }, Math.min(30000, 4000 * ++fails));
  }
  // Rows far from what's on screen are let go: scrolling through thousands of channels kept every row drawn (50,000
  // buttons by the end), and each scroll got slower, on TVs most of all. They're drawn again when they come back.
  function prune() {
    // (3.0.10: from 80 rows, not 400, with 20 either side: twenty screens' worth is what each step then went over. The
    // listings are kept, so a row that comes back is drawn at once.)
    if (drawn.size < 80) return;
    var lo = Math.floor(body.scrollTop / ROW) - 20, hi = Math.ceil((body.scrollTop + body.clientHeight) / ROW) + 20;
    var ae = document.activeElement, keep = ae && ae.getAttribute && ae.getAttribute('data-r'); // (the focused row stays)
    var far = function (r) { return (r < lo || r > hi) && String(r) !== keep; };
    [side, canvas].forEach(function (box) {
      V.$$('[data-r]', box).forEach(function (el) { if (far(+el.getAttribute('data-r'))) el.parentNode.removeChild(el); });
    });
    drawn.forEach(function (t, i) { if (far(i)) drop(i); });
    Object.keys(asked).forEach(function (i) { if (far(+i)) drop(+i); }); // (those asked for ahead and never come to)
  }
  var placeNow = function () {
    var n = Date.now(); nowline.hidden = n < start || n > end; nowline.style.left = px(n) + 'px'; nowline.style.height = chans.length * ROW + 'px';
    // With the guide left open, what's "on now" moves on: a programme that has ended stops being marked as on, and
    // the next one is marked instead (they were only worked out when the row was drawn).
    if (n < start || n > end + 6 * 3600e3) return;
    V.$$('.gp[data-e]:not(.past)', canvas).forEach(function (el) {
      var ps = +el.getAttribute('data-s'), pe = +el.getAttribute('data-e');
      if (pe <= n) { el.classList.remove('now'); el.classList.add('past'); var c = V.entry(el.getAttribute('data-k')); if (c && !el.classList.contains('ph') && V.catchup.canPlay(c, { s: ps, e: pe }, n)) el.classList.add('arch'); }
      else if (ps <= n) el.classList.add('now');
    });
  };
  placeNow();
  // A programme that began before the visible part of the guide: its title and time move along to the left edge, so
  // "World Today" doesn't read "rld Today". (Padding on just the rows on screen, once a frame: older TV browsers
  // don't keep position: sticky inside a box scrolled sideways.)
  // (3.2.0: only those that change. Up and down, every title on the screen was put back and moved along again, by as much
  // as before, and the browser worked all of them out anew at each step.)
  var shifted = [], shiftQueued = false, pad0 = null, turn = 0;
  function shiftTitles() {
    shiftQueued = false;
    var x = body.scrollLeft, a = Math.floor(body.scrollTop / ROW), b = Math.min(chans.length, Math.ceil((body.scrollTop + body.clientHeight) / ROW)), was = shifted;
    shifted = []; turn++;
    if (x > 0) for (var i = a; i < b; i++) progsOf(i).forEach(function (el) {
      var l = parseFloat(el.style.left), w = parseFloat(el.style.width);
      if (l >= x || l + w <= x) return;
      if (pad0 === null) pad0 = parseFloat(getComputedStyle(el).paddingLeft) || 0;
      // (Never more than the block is wide: the text just gets cut short with "…" when only a sliver shows.)
      var pad = pad0 + Math.max(0, Math.min(x - l, w - pad0 * 2 - 8));
      if (el._pad !== pad) { el._pad = pad; el.style.paddingLeft = pad + 'px'; }
      // (Too thin a sliver to read anything in: blank, rather than a stray letter.)
      if (el._thin !== l + w - x < 32) { el._thin = l + w - x < 32; if (el._thin) el.classList.add('gp-sliver'); else el.classList.remove('gp-sliver'); }
      el._turn = turn;
      shifted.push(el);
    });
    was.forEach(function (el) { if (el._turn !== turn) { el._pad = null; el._thin = false; el.style.paddingLeft = ''; el.classList.remove('gp-sliver'); } });
  }
  function queueShift() {
    if (shiftQueued) return;
    shiftQueued = true;
    (window.requestAnimationFrame || function (f) { return setTimeout(f, 16); })(shiftTitles);
  }
  var tdraw = V.throttle(draw, 80);
  body.addEventListener('scroll', function () { times.scrollLeft = body.scrollLeft; side.scrollTop = body.scrollTop; queueShift(); tdraw(); }, { passive: true });
  // From the start of the current half hour, so what's on now shows with its title (and the now line just after).
  var toNow = function () { goTime(Math.floor(Date.now() / 1800e3) * 1800e3); };
  var scrollNow = function () { body.scrollLeft = Math.max(0, px(Math.floor(Date.now() / 1800e3) * 1800e3) - 16); };
  var was = V._guideAt && V._guideAt.hash === r.hash && (Date.now() - V._guideAt.at < 1000 || (V.router.isBack && V.tvMode)) ? V._guideAt : null; // (3.2.0: Back from a channel's page, too)
  V._guideAt = null;
  // (3.0.10: another day of the same channels: at the channel it was at, not the first again.)
  var to = V._guideTo && V._guideTo.g === g + '|' + kind ? V._guideTo : null;
  V._guideTo = null;
  // Moving up and down keeps to the time one is at (3.2.0): from what's on now to what's on now, channel after channel. It
  // went to whichever programme had its middle nearest, and drifted off by hours past a few long films.
  var at = null, wantRow = null;
  /** The remote on row i, on the programme at the time it's at (once its listings are here). */
  function goRow(i) {
    i = Math.max(0, Math.min(chans.length - 1, i));
    var l = progsOf(i), x = at === null ? body.scrollLeft + 40 : px(at), best = null, bd = Infinity;
    l.forEach(function (el) { var d = away(el, x); if (d < bd) { bd = d; best = el; } });
    best = best || (asked[i] && V.$('.gp.why[data-r="' + i + '"]', canvas));
    if (!best) { wantRow = i; return; }
    wantRow = null;
    best.focus({ preventScroll: true });
    inSight(best);
  }
  /** A programme gone to by Up or Down of which next to nothing shows — it ends just past the channels' names, or begins at the right edge — brought in. */
  function inSight(el) {
    var l = parseFloat(el.style.left), r = l + parseFloat(el.style.width), x = body.scrollLeft, w = body.clientWidth, least = Math.min(r - l, 70);
    if (r - x < least) body.scrollLeft = Math.max(0, l - 16); else if (x + w - l < least) body.scrollLeft = Math.max(0, Math.min(l - 16, r - w + 16));
  }
  /** How far programme el is from the place x on the time line (0: x is in it). */
  function away(el, x) { var l = parseFloat(el.style.left), r = l + parseFloat(el.style.width) + 2; return x >= l && x < r ? 0 : Math.min(Math.abs(l - x), Math.abs(r - x)); }
  /** Now, the evening, an hour: there, and on a TV the remote on what's on then on the first channel shown. */
  var goTime = function (ms) {
    body.scrollLeft = Math.max(0, px(ms) - (ms % 3600e3 ? 16 : 0));
    if (!V.tvMode) return;
    at = Math.max(ms + 60e3, Math.min(Date.now(), ms + 1800e3)); // (a minute into it: not what ends then)
    draw();
    goRow(Math.ceil(body.scrollTop / ROW));
  };
  var evening = function () { goTime(new Date(start).setHours(19)); };
  if (to) body.scrollTop = to.y;
  if (was) { body.scrollLeft = was.x; body.scrollTop = was.y; } else if (to && to.x) body.scrollLeft = to.x === 'end' ? width : 0; else if (dayOff === 0) scrollNow(); else body.scrollLeft = px(new Date(day0.getFullYear(), day0.getMonth(), day0.getDate() + dayOff, 18).getTime()); // (six in the evening by the clock: a day the clocks change isn't 24 hours)
  draw();
  setTimeout(draw, 50);
  // With a remote: start on what's on now on the first channel, not on the buttons above the guide.
  // (Once the programmes have arrived, and only if nothing else has been picked yet.)
  var wantNow = V.tvMode && dayOff === 0 && !was && !(to && to.f);
  if (to && to.f) setTimeout(function () { var el = V.$(to.f, view); if (el && (!document.activeElement || document.activeElement === document.body || document.activeElement.id === 'view')) el.focus({ preventScroll: true }); }, 0);
  var refocus = was && was.f, lastOn = null, drawnAt = Date.now();
  function focusNow() {
    var a = document.activeElement;
    // (3.2.0: nor from the bar's own Guide, just pressed: the remote was left on the Now button above the guide.)
    if (a && a !== document.body && !(a.closest && (a.closest('.page-tools, .page-head') || (a.closest('#topbar') && a.getAttribute('data-nav') === 'guide')))) { wantNow = false; return; }
    var cur = V.$('.gp.now', canvas);
    if (cur) { wantNow = false; cur.focus({ preventScroll: true }); if (V.tvMode && infoEl) tell(cur); }
  }
  if (wantNow) setTimeout(function () { if (wantNow) focusNow(); }, 120);
  // (Left open past midnight, or found the next day on a TV or a computer that slept: today's again, at now. It stayed the day
  // before's grid, without a line for now, and "Now" went to the end of it. 3.4.0)
  var dayOver = function () {
    if (dayOff !== 0 || new Date().setHours(0, 0, 0, 0) === day0.getTime() || V.pageBusy()) return false;
    V._guideTo = { g: g + '|' + kind, y: body.scrollTop };
    V._guideAt = 0;
    V.router.refresh();
    return true;
  };
  var tick = setInterval(function () { if (!dayOver()) placeNow(); }, 30000);
  // (Drawn again where it was — a new catalogue or fresh listings came — rather than thrown back to the first channel.)
  V.pageCleanup = function () {
    clearInterval(tick);
    var ae = document.activeElement, f = ae && canvas.contains(ae) && ae.getAttribute('data-s') ? [ae.getAttribute('data-k'), ae.getAttribute('data-s')] : V.tvMode ? lastOn : null; // (lastOn: left from its details, or its menu)
    V._guideAt = V._guideAt === 0 ? null : { hash: r.hash, x: body.scrollLeft, y: body.scrollTop, f: f, at: Date.now() };
  };
  // Earlier and later, nearly a screen at a time, and on into the day before or after (3.0.10: with a mouse, this evening
  // was a scroll bar at the foot of the grid away, and past midnight only the list of days).
  V.$('.g-steps', view).onclick = function (e) {
    var b = e.target.closest('[data-step]'), by = b && +b.getAttribute('data-step');
    if (!b) return;
    var x = body.scrollLeft, most = body.scrollWidth - body.clientWidth;
    if (by > 0 ? x < most - 2 : x > 2) { body.scrollLeft = Math.max(0, Math.min(most, Math.round((x + by * Math.max(60 * PX, body.clientWidth - 45 * PX)) / (30 * PX)) * 30 * PX)); return; }
    var nd = dayOff + by;
    if (nd < -maxPast || nd > 7) return;
    goDay(nd, by > 0 ? 'start' : 'end', '[data-step="' + by + '"]');
  };
  function goDay(nd, x, f) {
    V._guideTo = { g: g + '|' + kind, y: body.scrollTop, x: x, f: f };
    var q = new URLSearchParams(r.q);
    if (nd) q.set('d', nd); else q.delete('d');
    V.router.go('#/guide' + (q.toString() ? '?' + q : ''), true);
  }
  side.addEventListener('click', function (e) { var b = e.target.closest('[data-k]'); if (b) V.play(V.entry(b.dataset.k), { list: chans }); });
  canvas.addEventListener('click', function (e) {
    // A row with no listings (or made-up blocks): say why, rather than leave it looking broken.
    var none = e.target.closest('.gp.none[data-k], .gp.ph[data-k]'); // (.ph: the made-up hour blocks of a channel without a guide)
    if (none) { V.guideWhy(V.entry(none.dataset.k)); return; }
    var b = e.target.closest('.gp[data-s]');
    if (!b) return;
    var c = V.entry(b.dataset.k);
    if (!c) return; // (gone in a catalogue reload since the guide was drawn)
    V.epg.range([c.k], start, end).then(function (res) { var p = (res[c.k] || []).filter(function (x) { return String(x.s) === b.dataset.s; })[0]; if (p) V.programmeDialog(c, p, chans); });
  });
  // (OK held on a TV, or the right button of a mouse: a programme's options; a channel's, on its name.)
  var options = function (e) {
    var ch = e.target.closest('.g-ch'), b = e.target.closest('.gp[data-s]'), c = V.entry(((ch || b) && (ch || b).getAttribute('data-k')) || ''), s0 = b && b.getAttribute('data-s');
    if (!c) return;
    e.preventDefault();
    var p = b && (rows[b.getAttribute('data-r')] || { list: [] }).list.filter(function (x) { return String(x.s) === s0; })[0];
    if (p && !p.ph) V.programmeMenu(b, c, p, chans); else V.itemMenu(ch || b, c);
  };
  canvas.addEventListener('contextmenu', options); side.addEventListener('contextmenu', options);
  // The one with the focus: the time one is at — now, when it's on now; its beginning, or what shows of it — and on a TV
  // all about it above the grid, where its name isn't cut to "Dar…".
  var infoEl = V.$('.g-info', view), infoT = null, held = false;
  var tell = function (el) {
    var i = el.getAttribute('data-r'), s0 = el.getAttribute('data-s'), c = chans[i], p = rows[i] && s0 && rows[i].list.filter(function (x) { return String(x.s) === s0; })[0];
    if (!c) return;
    var it = p && p.m && V.entry(p.m), now = Date.now();
    infoEl.innerHTML = (it ? V.art(it.i, it.n, 'art g-poster') : V.art(c.i, c.n, 'art g-logo')) + '<div class="g-ib"><b class="g-it truncate">' + V.esc(p ? p.t : c.n) + '</b><div class="g-is truncate"><span>' + V.esc(c.n) + '</span>' + (p ? ' · <span class="num">' + V.fmtClock(p.s) + '–' + V.fmtClock(p.e) + '</span>' + (p.s <= now && p.e > now ? ' · ' + V.esc(V.fmtLeft((p.e - now) / 1000)) : '') + (it ? ' · ' + (it.y || '') + (it.r ? ' · ★ ' + it.r : '') : '') + (V.hasReminder(c, p) ? ' · ' + V.icon('bellf', 'tiny') : '') + (V.dvr && V.dvr.can(c) && p.e > now ? ' · ' + V.dvr.gridNote(c, p) : '') : '') + '</div><div class="g-id clamp2">' + V.esc((p && (p.st ? p.st + '. ' : '') + (p.d || '')) || (p ? '' : V.t('No listings'))) + '</div></div>';
  };
  canvas.addEventListener('focusin', function (e) {
    var el = e.target.closest('.gp');
    if (!el) return;
    var s0 = +el.getAttribute('data-s'), e0 = +el.getAttribute('data-e'), n = Date.now();
    if (s0) lastOn = [el.getAttribute('data-k'), el.getAttribute('data-s')];
    if (s0) at = s0 <= n && e0 > n ? n : Math.min(e0 - 60e3, Math.max(s0, start + body.scrollLeft / PX * 60000) + 60e3);
    if (infoEl && V.tvMode) { clearTimeout(infoT); infoT = setTimeout(function () { tell(el); }, held ? 260 : 70); } // (an arrow held down: about the one it stops at, not each on the way)
  });
  // Arrow keys move between programmes on TVs / keyboards.
  canvas.addEventListener('keydown', function (e) {
    var cur = e.target.closest('.gp');
    held = !!e.repeat;
    if (cur && cur.classList.contains('why') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); V.guideWhy(V.entry(cur.dataset.k)); return; }
    // A screenful of channels at a time: the remote's channel keys (as V.keys knows them), Page Up and Page Down.
    var page = cur && ({ PageDown: 1, PageUp: -1, ChannelDown: 1, ChannelUp: -1 }[e.key] || { 427: -1, 428: 1 }[e.keyCode]);
    if (page) {
      e.preventDefault(); e.stopPropagation();
      var many = Math.max(1, Math.floor(body.clientHeight / ROW) - 1);
      body.scrollTop += page * many * ROW;
      draw();
      goRow(parseInt(cur.dataset.r, 10) + page * many);
      return;
    }
    if (!cur || ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(e.key) < 0) return;
    e.preventDefault(); e.stopPropagation();
    // No programmes in any row drawn that way: on to the next row's "why?", so the guide moves on and the rows after it
    // are drawn. (3.0.10: a dozen channels without listings in a row — most of them, three days from now — and Down
    // stood still for good; Up went to the buttons.)
    var toBare = function (r1) {
      var dir = e.key === 'ArrowDown' ? 1 : -1, el = null;
      for (var j = 1; j <= 8 && !el; j++) el = V.$('.gp.why[data-r="' + (r1 + dir * j) + '"]', canvas);
      if (!el) return false;
      var y = parseFloat(el.style.top);
      el.focus({ preventScroll: true });
      if (y < body.scrollTop) body.scrollTop = y; else if (y + ROW > body.scrollTop + body.clientHeight) body.scrollTop = y + ROW - body.clientHeight;
      setTimeout(draw, 60);
      return true;
    };
    if (cur.classList.contains('none')) {
      // (A row with no listings, reached by its "why?": Up and Down go on to the nearest row that has programmes.)
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      var y0 = parseFloat(cur.style.top), pick = null, pd = Infinity;
      V.$$('.gp[data-s]', canvas).forEach(function (x) { var y = parseFloat(x.style.top), dy = e.key === 'ArrowDown' ? y - y0 : y0 - y; if (dy > 0 && (dy < pd || (dy === pd && x.classList.contains('now')))) { pd = dy; pick = x; } });
      if (pick) pick.focus(); else toBare(parseInt(cur.dataset.r, 10));
      return;
    }
    var top = parseFloat(cur.style.top), left = parseFloat(cur.style.left), w = parseFloat(cur.style.width);
    // Up/Down: the nearest row that has programmes to move to (a channel without listings is passed over).
    // (Only this row's programmes, or the next row's that has any — not every programme drawn so far.)
    var r0 = parseInt(cur.dataset.r, 10), all = [], rowTop = null;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      for (var step = 1; step <= 60 && !all.length; step++) { all = progsOf(r0 + (e.key === 'ArrowDown' ? step : -step)); }
      if (all.length) rowTop = parseFloat(all[0].style.top);
    } else all = progsOf(r0);
    var best = null, bd = Infinity, up = rowTop !== null, x0 = at !== null ? px(at) : left + w / 2;
    wantRow = null;
    all.forEach(function (x) {
      var t2 = parseFloat(x.style.top), l2 = parseFloat(x.style.left);
      var ok = e.key === 'ArrowRight' ? t2 === top && l2 > left : e.key === 'ArrowLeft' ? t2 === top && l2 < left : rowTop !== null && t2 === rowTop;
      if (!ok) return;
      var dd = e.key === 'ArrowRight' ? l2 - left : e.key === 'ArrowLeft' ? left - l2 : away(x, x0);
      if (dd < bd) { bd = dd; best = x; }
    });
    if (best) {
      var keep = at;
      if (up) best.focus({ preventScroll: true }); else best.focus();
      if (up) at = keep;
      // (Up and down: only up and down. A programme that began hours ago took the grid back to its beginning.)
      if (up) { inSight(best); var by = parseFloat(best.style.top); if (by < body.scrollTop) body.scrollTop = by; else if (by + ROW > body.scrollTop + body.clientHeight) body.scrollTop = by + ROW - body.clientHeight; } else best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      setTimeout(draw, 60);
    }
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && toBare(r0)) return;
    // At the edge of the guide (top row, first programme): on to the buttons above or the channel list.
    else if ((e.key === 'ArrowUp' || e.key === 'ArrowLeft') && V.tvMove) {
      // (A TV: Up from the first channel is to Now, with Evening beside it.)
      if (e.key === 'ArrowUp' && V.tvMode) { var nb = V.$('[data-now]', view); if (nb) { nb.focus(); return; } }
      if (e.key === 'ArrowLeft') { var ch = V.$('.g-ch[style*="top:' + top + 'px"]', side); if (ch) { ch.focus({ preventScroll: true }); return; } }
      V.tvMove(e.key === 'ArrowUp' ? 'up' : 'left', cur);
    }
  });
  function bindTools() {
    var go = function (k, v) { var q = new URLSearchParams(r.q); if (v) q.set(k, v); else q.delete(k); V.router.go('#/guide' + (q.toString() ? '?' + q : ''), true); };
    V.$('[data-day]', view).onchange = function (e) { if (typeof goDay === 'function' && chans.length) goDay(+e.target.value, '', '[data-day]'); else go('d', e.target.value === '0' ? '' : e.target.value); };
    V.$('[data-grp]', view).onchange = function (e) { V.ls.set('guidegroup', e.target.value); go('g', e.target.value); };
    V.$('[data-gopts]', view).onclick = function (e) {
      V.menu(e.currentTarget, [
        phone || (window.innerHeight <= 520 && !V.tvMode) ? { label: V.t('Search listings'), icon: 'search', fn: function () { V.prompt(V.t('Search listings'), { ok: V.t('Search') }).then(function (q) { q = (q || '').trim(); if (q) V.programmeSearch(q); }); } } : null,
        { label: V.t('Only channels with listings'), checked: onlyEpg, fn: function () { V.ls.set('guideOnlyEpg', !onlyEpg); V.router.refresh(); } },
        { label: V.t('Colours for sport, films, news…'), checked: colours, fn: function () { V.setPref('guideColours', !colours); V.router.refresh(); } },
        V.chanOrder ? { label: V.t('Channels by number'), checked: V.chanSort() === 'num', fn: function () { V.setPref('chanSort', V.chanSort() === 'num' ? '' : 'num'); V.router.refresh(); } } : null,
        { sep: true },
        !phone && evening && !(V.$('[data-eve]', view) || {}).offsetWidth ? { label: V.t('Evening'), icon: 'clock', fn: evening } : null, // (a phone, where the button has no room; 3.0.10: only there, it was here beside its own button)
        { label: V.t('On later: films and sport'), icon: 'bell', fn: function () { V.router.go('#/onlater'); } },
      ]);
    };
    V.$('[data-now]', view).onclick = function () { if (dayOff) { if (chans.length) goDay(0, '', '[data-now]'); else go('d', ''); } else if (typeof end === 'number' && Date.now() >= end) { V._guideAt = 0; V.router.refresh(); } /* (left open past midnight: today's guide, not the end of yesterday's) */ else if (typeof toNow === 'function') toNow(); }; // (the empty guide has none)
    V.$('[data-eve]', view).onclick = function () { if (evening) evening(); };
    var hrs = V.$('.g-hours', view);
    if (hrs) hrs.onclick = function (e) { var b = e.target.closest('[data-hour]'), h = b && b.getAttribute('data-hour'); if (!b) return; if (h === 'now') V.$('[data-now]', view).onclick(); else if (typeof goTime === 'function') goTime(new Date(start).setHours(+h)); };
    var lc = V.$('[data-colours]', view);
    if (lc) lc.onchange = function () { V.setPref('guideColours', lc.checked); V.router.refresh(); };
    V.$('[data-sf]', view).onsubmit = function (e) { e.preventDefault(); var q = V.$('[data-sq]', view).value.trim(); if (q) V.programmeSearch(q); };
  }
  bindTools();
  // (And Down from the buttons is back to the grid, at the time it was at — not to the names of the channels.)
  if (V.tvMode && chans.length) V.$('.page-tools', view).addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowDown') return;
    e.preventDefault(); e.stopPropagation();
    goRow(Math.ceil(body.scrollTop / ROW));
  });
});

/** "Why are there no listings for this channel?" — asked of the server, answered in a small dialog with Watch. */
V.guideWhy = function (c) {
  if (!c) return;
  V.api('/api/epg/why/' + encodeURIComponent(c.k)).then(function (w) {
    V.dialog({
      title: V.t('No listings for {n}', { n: c.n }),
      body: '<p>' + V.esc(V.tm(w.text)) + (w.until ? ' ' + V.t('They run until {esc}.', { esc: V.esc(V.fmtDay(w.until) + ', ' + V.fmtClock(w.until)) }) : '') + '</p><p class="dim">' + V.esc(V.tm(w.fix) || '') + '</p>',
      actions: [{ label: V.t('Watch the channel'), primary: true, fn: function () { V.play(c); } }, { label: V.t('Close') }]
    });
  }).catch(V.fail);
};

V.programmeDialog = function (c, p, list) {
  var now = Date.now();
  var live = p.s <= now && p.e > now, past = p.e <= now;
  var cu = past && V.catchup.canPlay(c, p);
  var acts = [];
  if (live) { acts.push({ label: V.t('Watch live'), primary: true, fn: function () { V.play(c, { list: list }); } }); if (V.catchup.available(c)) acts.push({ label: V.t('From the start'), fn: function () { V.playCatchup(c, p, 0); } }); }
  else if (cu) acts.push({ label: V.t('Play'), primary: true, fn: function () { V.playCatchup(c, p, 0); } });
  else if (!past) acts.push({ label: V.hasReminder(c, p) ? V.t('Cancel reminder') : V.t('Remind me'), primary: true, fn: function () { V.toggleReminder(c, p); } });
  // (3.2.0: the film it is, when it's one of yours: from its beginning, without the adverts. What it is comes with it.)
  var film = p.m && V.entry(p.m);
  if (film) acts.push({ label: V.t('Watch it from Movies'), fn: function () { V.router.go(V.hrefOf(film)); } });
  acts.push({ label: V.t('Channel page'), fn: function () { V.router.go('#/channel/' + encodeURIComponent(c.k)); } });
  if (V.isSportProg && !V.areaOff('follow') && V.isSportProg(c, p)) acts.splice(acts.length - 1, 0, { label: V.t('Follow…'), fn: function () { setTimeout(function () { V.followDialog(p); }, 0); } });
  if (V.dvr) V.dvr.progActions(c, p, acts); // Record, Record every episode (dvr.js)
  if (film) acts = acts.filter(function (a) { return a.label !== V.t('Record every episode'); });
  V.dialog({
    title: p.tt || p.t,
    body: (film ? V.art(film.i, film.n, 'art pd-poster') : '') + '<p class="dim">' + V.esc(c.n) + ' · ' + V.fmtDay(p.s) + ' ' + V.fmtClock(p.s) + '–' + V.fmtClock(p.e) + (p.ep ? ' · ' + V.esc(p.ep) : '') + '</p>' + (film ? '<p class="dim">' + V.esc([film.y, film.r ? '★ ' + film.r : '', (film.gn || []).slice(0, 3).map(function (g) { return V.t(g); }).join(', ')].filter(Boolean).join(' · ')) + '</p>' : '') + (p.st ? '<p><b>' + V.esc(p.st) + '</b></p>' : '') + (p.ic ? '<img class="prog-img" src="' + V.esc(p.ic) + '" alt="" referrerpolicy="no-referrer">' : '') + (p.d ? '<p>' + V.esc(p.d) + '</p>' : '') + (p.c ? '<p class="dim">' + p.c.map(V.esc).join(' · ') + '</p>' : ''),
    actions: acts,
  });
};

/**
 * A programme's options (OK held on it on a TV, the right button of a mouse): what one does with it — a reminder, record
 * it, from the start — without its page of details first, then its channel's.
 */
V.programmeMenu = function (anchor, c, p, list) {
  var now = Date.now(), live = p.s <= now && p.e > now, past = p.e <= now, film = p.m && V.entry(p.m), first = [], acts = [];
  if (live) { first.push({ label: V.t('Watch live'), icon: 'play', fn: function () { V.play(c, { list: list }); } }); if (V.catchup.available(c)) first.push({ label: V.t('From the start'), icon: 'restart', fn: function () { V.playCatchup(c, p, 0); } }); }
  else if (past) { if (V.catchup.canPlay(c, p)) first.push({ label: V.t('Play'), icon: 'play', fn: function () { V.playCatchup(c, p, 0); } }); }
  else first.push({ label: V.hasReminder(c, p) ? V.t('Cancel reminder') : V.t('Remind me'), icon: V.hasReminder(c, p) ? 'bellf' : 'bell', fn: function () { V.toggleReminder(c, p); } });
  if (film) first.push({ label: V.t('Watch it from Movies'), icon: 'film', fn: function () { V.router.go(V.hrefOf(film)); } });
  if (V.dvr) V.dvr.progActions(c, p, acts);
  acts.forEach(function (a) { first.push({ label: a.label, icon: 'rec', fn: a.fn }); });
  if (!first.length) return V.itemMenu(anchor, c);
  V.itemMenu(anchor, c, { title: (p.tt || p.t) + ' · ' + c.n, first: first, noPlay: true });
};

V.programmeSearch = function (q) {
  V.epg.search(q).then(function (hits) {
    // (3.2.0: what's on now, what's coming and what can still be watched each under its name, a programme once: Fox News has
    // five copies. A row was half taken up by "Yesterday 10:25 PM" on a phone.)
    var now = Date.now(), seen = {}, parts = [[], [], []];
    hits.forEach(function (h, i) {
      var c = V.entry(h.k), id = c && V.norm(h.t) + '|' + h.s + '|' + (c.fk || V.norm(c.n));
      if (!c || seen[id]) return;
      seen[id] = 1;
      parts[h.s <= now && h.e > now ? 0 : h.s > now ? 1 : 2].push({ h: h, c: c, i: i });
    });
    parts[1].sort(function (a, b) { return a.h.s - b.h.s; });
    var row = function (o) {
      var h = o.h, c = o.c, it = h.m && V.entry(h.m), past = h.e <= now, on = h.s <= now && !past;
      return '<li class="ol-i"><button class="ol-b" data-i="' + o.i + '">' + (it ? V.art(it.i, it.n, 'art ol-poster') : V.art(c.i, c.n, 'art sm')) + '<span class="ol-main"><b class="truncate">' + V.esc(h.t) + '</b><small class="dim truncate"><span class="ol-t num">' + V.esc((on || V.fmtDay(h.s) === V.t('Today') ? '' : V.fmtDay(h.s) + ' ') + V.fmtClock(h.s)) + '</span> ' + V.esc(c.n) + '</small>' +
        (on || past || it || h.st ? '<small class="dim truncate">' + V.esc([on ? V.fmtLeft((h.e - now) / 1000) : past ? (V.catchup.canPlay(c, h) ? V.t('Catch-up') : V.t('Ended')) : '', it ? it.y : h.st].filter(Boolean).join(' · ')) + '</small>' : '') + '</span></button></li>';
    };
    var any = parts[0].length + parts[1].length + parts[2].length;
    V.dialog({
      title: V.t('Listings matching “{q}”', { q: q }), wide: true, cls: 'hits-dlg',
      body: any ? [V.t('On now'), V.t('Coming up'), V.t('Earlier')].map(function (n, i) { return parts[i].length ? '<h3>' + n + '</h3><ul class="ol-list">' + parts[i].map(row).join('') + '</ul>' : ''; }).join('') : '<p>' + V.t('Nothing found in the guide.') + '</p>',
      onOpen: function (d, finish) { d.addEventListener('click', function (e) { var b = e.target.closest('[data-i]'); if (!b) return; var h = hits[+b.dataset.i]; finish(); var c = V.entry(h.k); if (c) V.programmeDialog(c, h); }); },
    });
  }).catch(V.fail);
};
