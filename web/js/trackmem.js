/* What was chosen in the Subtitles and Audio lists is kept with the profile (3.4.0): for a series, a film, a channel.
   Kept by language — files have their tracks in any order — and "off" as well; the next episode, the same film tomorrow
   and the same channel start with it. It was forgotten as soon as the player closed: a series watched in Japanese with
   English subtitles was set up again every evening.
   On live TV what was just turned on or off also goes along from channel to channel.
   Changing the languages or the Subtitles setting in Settings starts afresh: that's the newer wish.
   pref `picks`: { key: { s: language, '-' (off) or '?' (a track that doesn't say), r: what kind (V.subRank), n: the
   second (1) of some that read the same, x: 1 (one found online), a: the sound's language, or '?' with
   i: its number where the file doesn't say } }, the last 300. */
'use strict';
(function () {
  var PP = V.Player.prototype, MOST = 300;
  var keyOf = function (it) { return !it || it.t === 'radio' ? '' : it.t === 'catchup' ? it.catchupOf : it.t === 'episode' ? it.sk || it.k : it.k; };
  var all = function () { var m = V.pref('picks'); return m && typeof m === 'object' ? m : {}; };
  var says = function (l) { l = String(l || '').toLowerCase(); return /^(?:und|mis|mul|zxx)?$/.test(l) ? '' : l.slice(0, 12); };

  /** Notes what was chosen for what's playing. kind: 'subs' or 'audio'; x: the line of the menu (null: subtitles off). */
  PP._notePick = function (kind, x, n) {
    var k = keyOf(this.it), m = Object.assign({}, this._pick || {});
    if (!k) return;
    this._byHand = true;
    if (kind === 'audio') {
      if (V.sideSound(x)) return;
      delete m.a; delete m.i;
      if (says(x.lang)) m.a = says(x.lang); else if (n) { m.a = '?'; m.i = n; } // ("Track 2", in files that don't say: by its number)
    } else {
      delete m.s; delete m.r; delete m.x; delete m.n;
      if (!x) m.s = '-'; else { m.s = says(x.lang) || '?'; var r = V.subRank(x); if (r) m.r = r; if (x.ext) m.x = 1; if (x.twin) m.n = x.twin; }
    }
    this._pick = m;
    if (!S.data || !S.data.prefs || S.data.prefs.historyPaused) return; // (for this sitting only)
    // (Off where they're off anyway says nothing: not kept.)
    var keep = Object.assign({}, m), was = all(), to = {};
    if (keep.s === '-' && (V.pref('subsMode') || (V.pref('subsDefault') ? 'always' : 'off')) === 'off') delete keep.s;
    if (JSON.stringify(was[k] || {}) === JSON.stringify(keep)) return;
    Object.keys(was).forEach(function (o) { if (o !== k) to[o] = was[o]; });
    if (Object.keys(keep).length) to[k] = keep; // (at the end: the first ones go when there are too many)
    Object.keys(to).slice(0, -MOST).forEach(function (o) { delete to[o]; });
    V.setPref('picks', to);
  };

  /**
   * The very file found online (or made here) that's on in a film or episode: { u: address, l: what it's called, s: its
   * language }. Paused tonight and gone on with tomorrow, it's on again at once: it was gone, and another one came after a
   * quarter of a minute if any did. f: null when it's turned off, or turned out wrong.
   */
  V.foundSub = {
    of: function (it) { var f = it && (V.pref('foundSubs') || {})[it.k]; return f && /^\/api\/(?:opensubs|subgen)\/file\//.test(f.u) ? f : null; },
    note: function (it, f) {
      if (!it || !S.data || !S.data.prefs || (f && S.data.prefs.historyPaused)) return;
      var was = V.pref('foundSubs') || {}, to = {};
      if (JSON.stringify(was[it.k] || null) === JSON.stringify(f || null)) return;
      Object.keys(was).forEach(function (o) { if (o !== it.k) to[o] = was[o]; });
      if (f) to[it.k] = f;
      Object.keys(to).slice(0, -60).forEach(function (o) { delete to[o]; });
      V.setPref('foundSubs', to);
    },
  };

  // Something new is played: as it was chosen for it before.
  var keepPicks = PP._keepPicks;
  PP._keepPicks = function (it, p) {
    var was = this.it, k = keyOf(it), same = !!k && k === keyOf(was), m = (same && this._pick) || all()[k] || null;
    keepPicks.call(this, it, p);
    // (Captions turned on while zapping stay on from channel to channel, and off ones off, as on any TV.)
    if (!m && !same && this._byHand && this._pick && this._pick.s && was && was.t === 'live' && it.t === 'live') m = { s: this._pick.s };
    else if (!same) this._byHand = false;
    this._pick = m;
    if (it.t !== 'movie' && it.t !== 'episode') return;
    var f = m && m.s === '-' ? null : V.foundSub.of(it);
    if (f) this._extKeep = { k: it.k, url: f.u, label: f.l, lang: f.s }; // (put on as it starts: player.js _loadExtras)
    if (!m) return;
    if (m.a && !this._audioPick) this._audioPick = m.a === '?' ? { i: m.i, alt: -1, lang: '', kept: true } : { i: -1, alt: null, lang: m.a };
    if (m.s === '-') this._subsOff = true;
    else if (m.s && !(this._fileSub >= 0)) { this._fileSub = 0; this._subOn = { alt: null, lang: m.s, forced: m.r === 2, rank: m.r || 0, n: m.n || 0 }; }
  };
  var wanted = PP._subsWanted;
  PP._subsWanted = function (heard) { var s = this._pick && this._pick.s; return s ? s !== '-' : wanted.call(this, heard); };

  // Every way of choosing goes through these lines: the menu, the C and A keys, a remote's buttons, a phone.
  var tracks = PP._tracks;
  PP._tracks = function () {
    var out = tracks.apply(this, arguments), p = this;
    ['subs', 'audio'].forEach(function (kind) {
      if (!out[kind]) return;
      out[kind].items = out[kind].items.map(function (x, n) {
        return Object.assign({}, x, { fn: function () { p._notePick(kind, kind === 'subs' && !n ? null : x, n); return x.fn(); } });
      });
    });
    return out;
  };

  // ---------------------------------------------------------------- a film whose provider allows one connection
  /* Played straight from there, the server can't look inside it as well: the menu had "None" and the C key said there
     were no subtitles, for films with twenty of them. Asked for now, the film goes on through a copy, which takes that
     one connection in its own place and has the file's subtitles with it (lib/sidesubs.js). Nothing in the file: back to
     how it was playing. By itself only where a track of the series' own files was chosen before. */
  var here = function (p) { return p.it ? p.it.k + '|' + p.alt : ''; };
  PP.canLook = function () { var a = this.attempt; return !!(this.started && this.vod && a && a.via !== 'session' && !this._fileTracks && this._shut === here(this) && S.settings.ffmpeg && S.settings.routing !== 'direct-only'); };
  PP._notInside = function () {
    this._shut = here(this);
    var m = this._pick || {}, of = this.it && this.it.lg && this.it.lg[0];
    var own = m.s && m.s !== '-' && !m.x, sound = m.a && (m.a === '?' || V.lang2(m.a)) !== V.lang2(of || (S.profile && S.profile.langs || [])[0]);
    if ((own || sound) && this._looked !== here(this) && this.canLook()) this.lookInside(true);
    else this._menuRefresh();
  };
  PP.lookInside = function (quiet) {
    var a = this.attempt, it = this.it, at = this._seekFrom();
    this._looked = here(this);
    this._look = { k: here(this), a: a, quiet: !!quiet };
    this.load(it, { plan: [{ via: 'session', mode: 'remux' }, a], startAt: at, quiet: true, alt: this.alt, say: V.t('Looking for subtitles in the file…') });
  };
  V.on('player-started', function (p) {
    var l = p._look, si = p.sessionInfo;
    p._look = null;
    if (!l || l.k !== here(p)) return;
    var subs = si && si.subs || [];
    if (!si) return; // (it couldn't be made: playing as before)
    if (!subs.length && !(l.quiet && si.audio && si.audio.length > 1)) {
      p._shut = '';
      if (!l.quiet) { p.osd(V.t('There are no subtitles in this file'), 3000); p._findOnline(); }
      return p.load(p.it, { plan: [l.a], startAt: p._seekFrom(), quiet: true, alt: p.alt });
    }
    if (l.quiet) return;
    // (After _loadExtras has put the file's tracks in the menu.)
    setTimeout(function () {
      if (l.k !== here(p) || !p._fileTracks || p._fileSub >= 0) return;
      var want = V.lang2(p._subLang()), s = p._tracks().subs;
      if (s && s.items.some(function (x, i) { return i && V.lang2(x.lang) === want; })) { p._subsLast = null; p.toggleSubs(); } else if (p._openMenu) { p._menuPage = 'main'; p._openMenu('main', 'cc'); }
    }, 0);
  });
  V.ccMenuExtras = (function (prev) {
    return function (p, main, pages) {
      if (p.canLook && p.canLook()) main.unshift({ label: V.t('Look for subtitles in the file'), value: '', icon: 'search', fn: function () { p.lookInside(); } });
      if (prev) prev(p, main, pages);
    };
  })(V.ccMenuExtras);

  V.on('prefs', function (k) {
    var drop = k === 'subsMode' || k === 'subLang' ? ['s', 'r', 'x', 'n'] : k === 'audioLang' ? ['a', 'i'] : null;
    if (!drop) return;
    if (drop[0] === 's' && Object.keys(V.pref('foundSubs') || {}).length) V.setPref('foundSubs', {});
    var less = function (e) { var o = Object.assign({}, e); drop.forEach(function (f) { delete o[f]; }); return o; };
    var m = all(), to = {};
    Object.keys(m).forEach(function (o) { var e = less(m[o]); if (Object.keys(e).length) to[o] = e; });
    if (V.player && V.player._pick) V.player._pick = less(V.player._pick);
    if (JSON.stringify(m) !== JSON.stringify(to)) V.setPref('picks', to);
  });
})();
