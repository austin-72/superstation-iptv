/* The player as it's used, beside what player.js and watch.js do (its styles: css/playerui.css):
   - paused, on a TV or a computer: what the film or episode is about, under its name;
   - "Start over" in the settings, for a film or episode that's gone on for a while. */
'use strict';
(function () {
  // ---------------------------------------------------------------- paused: what it's about
  var about = function (text) { var p = V.player, el = V.$('.vp-plot', p.host); if (!el) return; el.textContent = text || ''; el.hidden = !text; };
  /** Its story: the episode's own, or a film's from its details (this server's, as its page asks for them). */
  V.aboutPaused = function () {
    var it = V.watch.it;
    if (!it || (it.t !== 'movie' && it.t !== 'episode') || V.watch.mini || V.watch.dock) return;
    if (it.plot) return about(it.plot);
    if (it.t !== 'movie' || !V.details || window.innerHeight <= 520) return;
    V.details(it.k).then(function (d) { if (V.watch.it === it) about(d && d.plot); }).catch(function () {});
  };
  V.on('playing', function () {
    about('');
    // (The intro and credits of the episode before, still marked on a channel's bar. The next one's are drawn as they come.)
    var m = V.$('.marks', V.player.host); if (m) m.innerHTML = '';
  });
  V.on('player-started', function (p) {
    var v = p.video;
    if (!v || v._aboutHooked) return;
    v._aboutHooked = true;
    v.addEventListener('pause', function () { if (V.player.video === v && V.player.started && !v.ended) V.aboutPaused(); });
  });

  // ---------------------------------------------------------------- the settings
  V.playerMenuExtras = (function (prev) {
    return function (p, main, pages) {
      if (prev) prev(p, main, pages);
      if (p.vod && p.it && (p.it.t === 'movie' || p.it.t === 'episode') && p._seekFrom() > 60) main.push({ label: V.t('Start over'), icon: 'restart', value: '', fn: function () { p.seek(0); } });
    };
  })(V.playerMenuExtras);
})();
