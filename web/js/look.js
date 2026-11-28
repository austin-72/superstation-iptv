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
      if (!on) return;
      var l = on.offsetLeft - 16, r = on.offsetLeft + on.offsetWidth + 16;
      if (l < nav.scrollLeft || r > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = Math.max(0, l - nav.clientWidth / 3);
    }, 30);
  });

  // ---------------------------------------------------------------- Home: rows further down drawn when they're near
  // (content-visibility, with each row's own height kept so the page doesn't jump. A remote moving into one draws it.)
  V.on('route', function (r) {
    if (!r || r.name !== 'home') return;
    setTimeout(function () {
      V.$$('#view .rows > .row').forEach(function (row, i) {
        if (i < 3 || row.classList.contains('cv')) return;
        var h = row.offsetHeight;
        if (h > 40) { row.style.containIntrinsicSize = 'auto ' + h + 'px'; row.classList.add('cv'); }
      });
    }, 400);
  });
})();
