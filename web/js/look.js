/* The 2.9 look: the top bar on every device (on a phone, a row of sections under the name that stays when the name row
   slides away on scrolling down), the TV's tip about the phone remote that never takes focus, and Home's lower rows
   drawn only when they're near. Styles: web/css/p28.css. */
'use strict';
(function () {
  // ---------------------------------------------------------------- phone: the name row slides away on scrolling down
  // (Not on Live TV and the guide, whose own lists scroll a lot: the bar stays put there.)
  var lastY = 0;
  var phone = function () { return window.matchMedia && matchMedia('(max-width: 760px)').matches; };
  window.addEventListener('scroll', V.throttle(function () {
    var y = window.scrollY || 0, b = document.body;
    var stay = !phone() || /^(live|guide|radio|channel)$/.test(b.dataset.page || '') || y < 90;
    if (stay) b.classList.remove('hdr-up');
    else if (y > lastY + 6) b.classList.add('hdr-up');
    else if (y < lastY - 6) b.classList.remove('hdr-up');
    lastY = y;
  }, 80), { passive: true });
  V.on('route', function () { document.body.classList.remove('hdr-up'); lastY = 0; });

  // ---------------------------------------------------------------- phone: the chosen section scrolled into view
  V.on('route', function () {
    if (!phone()) return;
    setTimeout(function () {
      var nav = V.$('#topbar .mainnav'), on = nav && V.$('a.on', nav);
      if (!on) { if (nav) nav.scrollLeft = 0; return; } // (none of them: from the start, not cut off where the last page left it)
      var l = on.offsetLeft - 16, r = on.offsetLeft + on.offsetWidth + 16;
      if (l < nav.scrollLeft || r > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = Math.max(0, l - nav.clientWidth / 3);
    }, 30);
  });

  // ---------------------------------------------------------------- strips that go on past the side fade there; at their end they don't
  // (My List, the last of the phone's sections, stayed half see-through with the strip as far as it goes.)
  var FADES = '.mainnav, .tabs, .lib-chips, .groups';
  var ends = function (el) { if (V.tvMode) return; el.classList.toggle('at-end', el.scrollLeft + el.clientWidth >= el.scrollWidth - 4); el.classList.toggle('moved', el.scrollLeft > 4); };
  document.addEventListener('scroll', function (e) { var t = e.target; if (t && t.nodeType === 1 && t !== document.documentElement && t.matches && t.matches(FADES)) ends(t); }, true);
  var all = function () { V.$$(FADES).forEach(ends); };
  V.on('route', function () { setTimeout(all, 60); });
  window.addEventListener('resize', V.debounce(all, 200)); // (a phone turned: what fitted no longer does)

  // ---------------------------------------------------------------- Home: rows further down drawn when they're near
  // (content-visibility, with each row's own height kept so the page doesn't jump. A remote moving into one draws it.)
  V.on('route', function (r) {
    if (!r || r.name !== 'home') return;
    setTimeout(function () {
      // (All of them measured, then all of them set: by turns, the page was laid out anew for each. 3.2.0)
      V.$$('#view .rows > .row').map(function (row, i) { return i < 3 || row.classList.contains('cv') ? null : { row: row, h: row.offsetHeight }; }).forEach(function (x) {
        if (x && x.h > 40) { x.row.style.containIntrinsicSize = 'auto ' + x.h + 'px'; x.row.classList.add('cv'); }
      });
    }, 400);
  });
})();
