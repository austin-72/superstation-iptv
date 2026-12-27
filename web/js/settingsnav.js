/* Settings in seven sections (2.9), one shown at a time: a list down the side on a computer or TV, a list of its own on
   a phone that opens each one. The sections themselves are settings.js's (and the modules that add to it); this puts
   each where it belongs by its heading. Also: a few choices as buttons instead of drop-down lists, the looks cut to
   the main few (with "All looks"), and your name saved as you change it. #/settings?s=<section>
   opens one (s=look, s=remote… — a heading's first word works too). */
'use strict';
(function () {
  var CATS = [
    { id: 'you', l: 'You', d: 'Your name, picture, PIN, what you like, languages', ic: 'users', h: ['Profile', 'Languages', 'Remove this profile'] },
    { id: 'look', l: 'Look', d: 'Colours, text size, TV mode', ic: 'palette', h: ['Look'] },
    { id: 'watching', l: 'Watching', d: 'Playback, the player, subtitles, direct streaming', ic: 'play', h: ['Playback', 'Player', 'Subtitles found online', 'Direct streaming', 'http streams'] }, // ('http streams': settings.js V.mixedSection — it was filed under You)
    { id: 'sports', l: 'Sports', d: 'Teams and competitions you follow', ic: 'star', h: ['Teams and competitions'] },
    { id: 'notifications', l: 'Notifications', d: 'What you’re told about, and how', ic: 'bell', h: ['Notifications'] },
    { id: 'privacy', l: 'Privacy & parental', d: 'Who sees what you watch, history, limits', ic: 'shield', h: ['Privacy', 'Parental controls', 'Screen time'] },
    { id: 'device', l: 'This device', d: 'Connection, remote buttons, phone remote', ic: 'devices', h: ['This device', 'Connection', 'Remote and keyboard', 'Phone and TV'] }
  ];
  V.settingsGroups = CATS;
  var catOf = function (title) {
    for (var i = 0; i < CATS.length; i++) if (CATS[i].h.indexOf(title) >= 0) return CATS[i].id;
    return 'you'; // (a section added later with a heading not listed here: with the profile)
  };
  var phone = function () { return !!(window.matchMedia && matchMedia('(max-width: 760px)').matches); };
  // The old ?s= words (the quick launcher's, links): the section of the heading that starts with that word.
  var wanted = function (r, secs) {
    var w = r && r.q && r.q.get ? String(r.q.get('s') || '').toLowerCase() : '';
    if (!w) return '';
    if (CATS.some(function (c) { return c.id === w; })) return w;
    if (w === 'remote') return 'device';
    var hit = secs.filter(function (s) { return (s._stTitle || '').toLowerCase().indexOf(w) === 0; })[0];
    return hit ? hit.dataset.cat : '';
  };

  V.on('route', function (r) {
    if (!r || r.name !== 'settings') return;
    // (3.1.1: the sections that won't be shown are out of sight before the page is first laid out: all seven were, for
    // nothing — most of a second on a PlayStation.)
    var secs = V.$$('#view .settings > .card-sec');
    if (secs.length) { var cur = place(r, secs.filter(function (s) { return !gone(s); })); secs.forEach(function (s) { s.hidden = s.dataset.cat !== cur; }); }
    setTimeout(function () { group(r); }, 0);
  });
  // (A heading's English is kept on it, data-h, when it's shown in another language: V.secHead in settings.js.)
  var titled = function (s) { var h = V.$('h2', s); s._stTitle = h ? h.getAttribute('data-h') || h.textContent.trim() : ''; s.dataset.cat = catOf(s._stTitle); };
  // (A guest's: the profile's own sections aren't theirs — web/js/guest.js.)
  var gone = function (s) { titled(s); return !!(S.profile && S.profile.guest && V.guestGone && V.guestGone[s._stTitle]); };
  /** Which part of Settings to show: the one asked for, the one last open, or the first there is; '' = the list (a phone). */
  var place = function (r, secs) {
    var cur = wanted(r, secs) || (phone() ? '' : V.ls.session('st.cat') || 'you');
    var has = function (id) { return secs.some(function (s) { return s.dataset.cat === id; }); };
    if (cur && !has(cur)) cur = (CATS.filter(function (c) { return has(c.id); })[0] || { id: '' }).id;
    return cur;
  };

  function group(r) {
    var view = V.$('#view'), box = view && V.$('.settings', view);
    if (!box || box._grouped) return;
    box._grouped = true;
    // A guest's: the profile's own sections aren't theirs (web/js/guest.js) — out before the list is made, or "You",
    // "Sports" and "Privacy & parental" were listed and opened on nothing.
    var secs = V.$$('.settings > .card-sec', view).filter(function (s) { if (!gone(s)) return true; s.parentNode.removeChild(s); return false; });
    var have = CATS.filter(function (c) { return secs.some(function (s) { return s.dataset.cat === c.id; }); });
    var cur = place(r, secs);
    if (cur) V.ls.session('st.cat', cur);

    var nav = document.createElement('nav');
    nav.className = 'st-nav';
    nav.setAttribute('aria-label', V.t('Settings sections'));
    nav.innerHTML = have.map(function (c) {
      return '<a class="st-n' + (c.id === cur ? ' on' : '') + '" href="#/settings?s=' + c.id + '"' + (c.id === cur ? ' aria-current="page"' : '') + '>' + V.icon(c.ic) + '<span><b>' + V.esc(V.t(c.l)) + '</b><small>' + V.esc(V.t(c.d)) + '</small></span>' + V.icon('next', 'st-chev') + '</a>';
    }).join('');
    var wrap = document.createElement('div');
    wrap.className = 'st-wrap' + (cur ? '' : ' st-listing');
    box.parentNode.insertBefore(wrap, box);
    wrap.appendChild(nav);
    wrap.appendChild(box);
    secs.forEach(function (s) { s.hidden = s.dataset.cat !== cur; });
    // (A phone, inside a section: the way back to the list, with the section's name.)
    if (cur && phone()) {
      var c0 = have.filter(function (c) { return c.id === cur; })[0];
      var back = document.createElement('a');
      back.className = 'st-back';
      back.href = '#/settings';
      back.innerHTML = V.icon('back') + '<span>' + V.t('Settings') + '</span>';
      box.insertBefore(back, box.firstChild);
      var h1 = V.$('.page-h h1', view); if (h1 && c0) h1.textContent = V.t(c0.l);
    }
    // (Moving between sections replaces the page in the history on a computer; on a phone, Back goes to the list.)
    nav.addEventListener('click', function (e) {
      var a = e.target.closest('.st-n');
      if (!a) return;
      e.preventDefault();
      V.router.go(a.getAttribute('href'), !phone());
    });

    tidy(box, view);
  }

  /** A section's element is needed (the quick launcher going to one setting): its section is shown first. */
  V.settingsReveal = function (el) {
    var sec = el && el.closest && el.closest('.settings > .card-sec');
    if (!sec || !sec.hidden) return false;
    V.router.go('#/settings?s=' + sec.dataset.cat, true);
    return true;
  };

  function tidy(box, view) {
    // ---- a few short choices as buttons (Text size, TV mode…): one press each, easy with a remote
    V.$$('select[data-pref-sel]', box).forEach(function (sel) {
      if (sel.options.length > 6 || sel._seg) return;
      sel._seg = true;
      var seg = document.createElement('div');
      seg.className = 'seg';
      seg.setAttribute('role', 'group');
      var lab = sel.closest('label');
      var name = lab && V.$('span', lab) ? V.$('span', lab).textContent : '';
      if (name) seg.setAttribute('aria-label', name);
      var draw = function () {
        seg.innerHTML = Array.prototype.map.call(sel.options, function (o) { return '<button type="button" class="seg-b" data-v="' + V.esc(o.value) + '" aria-pressed="' + (o.value === sel.value) + '">' + V.esc(o.textContent) + '</button>'; }).join('');
      };
      draw();
      seg.addEventListener('click', function (e) {
        var b = e.target.closest('.seg-b');
        if (!b || sel.value === b.dataset.v) return;
        sel.value = b.dataset.v;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        draw();
        var again = V.$('.seg-b[data-v="' + b.dataset.v + '"]', seg); if (again) again.focus();
      });
      sel.hidden = true;
      // (The list itself is hidden now, so focusing it did nothing — the quick launcher's "Text size", "TV mode"… went
      // to the setting and left focus where it was: its chosen button instead.)
      sel.focus = function (o) { var fb = V.$('.seg-b[aria-pressed="true"]', seg) || V.$('.seg-b', seg); if (fb) fb.focus(o); };
      sel.parentNode.insertBefore(seg, sel.nextSibling);
    });
    // ---- the looks: the main few, then "All looks"
    var th = V.$('.themes', box);
    if (th && !th._cut) {
      th._cut = true;
      var MAIN = ['midnight', 'classic', 'cinema', 'oled', 'light', 'contrast', 'auto'];
      var all = V.$$('.theme', th), cut = 0;
      all.forEach(function (b) { if (MAIN.indexOf(b.dataset.theme) < 0 && !b.classList.contains('on')) { b.classList.add('th-more'); cut++; } });
      if (cut) {
        var more = document.createElement('button');
        more.type = 'button';
        more.className = 'btn th-all';
        more.innerHTML = V.icon('palette') + ' ' + V.t('All {n} looks', { n: all.length });
        more.onclick = function () { th.classList.add('show-all'); more.remove(); var f = V.$('.th-more', th); if (f) f.focus(); };
        th.parentNode.insertBefore(more, th.nextSibling);
      }
    }
    // ---- your name: saved when you leave the box or press Enter (no Save button)
    var nm = V.$('[data-name]', box), nb = V.$('[data-a=name]', box);
    if (nm && nb) {
      nb.classList.add('st-auto');
      nm.addEventListener('change', function () { if (nm.value.trim() && nm.value.trim() !== S.profile.name) nb.click(); });
      nm.addEventListener('blur', function () { if (!nm.value.trim()) nm.value = S.profile.name || ''; }); // (an emptied box isn't saved: show the name it still has)
    }
    // ---- languages: the ones chosen as chips, the rest behind "Add a language" (with a search); saved as you go
    // (Languages keep their Save button: saving reloads the catalogue, so it waits until you've picked them all.)
    var lp = V.$('.lang-pick', box);
    if (lp && !lp._cut) {
      lp._cut = true;
      lp.classList.add('lp-short');
      var find = document.createElement('div');
      find.className = 'lang-find';
      find.innerHTML = '<button type="button" class="btn sm" data-lp-add>' + V.icon('plus') + ' ' + V.t('Add a language') + '</button><input type="search" class="input" data-lp-q placeholder="' + V.t('Find a language') + '" aria-label="' + V.t('Find a language') + '" hidden>';
      lp.parentNode.insertBefore(find, lp.nextSibling);
      var q = V.$('[data-lp-q]', find);
      V.$('[data-lp-add]', find).onclick = function () { lp.classList.remove('lp-short'); V.$$('details', lp).forEach(function (d) { d.open = true; }); this.hidden = true; q.hidden = false; q.focus(); };
      q.addEventListener('input', function () {
        var t = q.value.trim().toLowerCase();
        V.$$('label', lp).forEach(function (l) { l.hidden = !!t && l.textContent.toLowerCase().indexOf(t) < 0; });
      });
    }
  }
})();
