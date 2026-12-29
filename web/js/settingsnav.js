/* The Settings page: a search, eight parts — a list down the side on a computer or TV, a list of its own on a phone that
   opens each one — and the part chosen, one row for each setting with what it's set to now. The settings themselves are
   settings.js's list (V.settingsList); this draws them. What few people touch is under "More", which says what's in it.
   #/settings?s=<part> opens one (s=look, s=subs…; the parts there were before 3.2.0 too); &f=<setting> goes to one of its
   settings (V.settingsGo). */
'use strict';
(function () {
  var PARTS = [
    { id: 'you', l: V.t('You'), d: V.t('Name, picture, PIN, languages, privacy'), ic: 'user' },
    { id: 'look', l: V.t('Look'), d: V.t('Colours, text size, TV mode'), ic: 'palette' },
    { id: 'subs', l: V.t('Subtitles and sound'), d: V.t('Size, language, louder voices'), ic: 'cc' },
    { id: 'play', l: V.tc('settings', 'Playing'), d: V.t('Next episode, intros, quality'), ic: 'play' },
    { id: 'notifications', l: V.t('Notifications'), d: V.t('New episodes, reminders'), ic: 'bell' },
    { id: 'remote', l: V.t('TV and remote'), d: V.t('Sign in a TV, phone as remote, buttons'), ic: 'remote' },
    { id: 'device', l: V.t('This device'), d: V.t('What opens first, app language, name'), ic: 'devices' },
    { id: 'help', l: V.t('Help'), d: V.t('Something won’t play? Test, report'), ic: 'help' }
  ];
  var WAS = { watching: 'play', sports: 'you', privacy: 'you', keyboard: 'remote', connection: 'help', player: 'play', playback: 'play', profile: 'you', languages: 'you', phone: 'remote', this: 'device', teams: 'you', direct: 'help' }; // (the parts and headings there were: links people kept, the quick launcher's)
  var has = Object.prototype.hasOwnProperty;
  V.settingsPart = function (id) { for (var i = 0; i < PARTS.length; i++) if (PARTS[i].id === id) return PARTS[i].l; return ''; };
  /** The part a word in the address means: one there is (list: the settings there are), or ''. */
  V.settingsPlace = function (w, list) {
    w = String(w || '').toLowerCase();
    if (has.call(WAS, w)) w = WAS[w];
    return PARTS.some(function (p) { return p.id === w; }) && list.some(function (e) { return e.cat === w; }) ? w : '';
  };
  var left = null; // (as it was when it was last drawn)
  var from = null; // (the setting whose page was opened: a remote comes back to it)
  var phone = function () { return !!(window.matchMedia && matchMedia('(max-width: 760px)').matches); };

  // ------------------------------------------------------------ a setting as a row
  var valueOf = V.settingsValue = function (e) {
    if (e.kind === 'sw') return e.on ? V.t('On') : V.t('Off');
    if (e.kind === 'text') return e.cur || '';
    var of = e.opts || e.of;
    if (of) for (var i = 0; i < of.length; i++) if (String(of[i][0]) === String(e.cur)) return of[i][1];
    return e.v || '';
  };
  var name = function (e, where) { return '<span class="st-l"><b>' + V.esc(e.l) + '</b>' + (e.d || where ? '<small>' + (where ? V.esc(V.settingsPart(e.cat)) + (e.d ? ' · ' : '') : '') + V.esc(e.d || '') + '</small>' : '') + '</span>'; };
  var val = function (e) { return '<span class="st-v">' + V.esc(valueOf(e)) + '</span>'; };
  var optsHtml = function (e) {
    var h = '', open = false;
    e.opts.forEach(function (o) {
      if (o[0] === null) { h += (open ? '</optgroup>' : '') + '<optgroup label="' + V.esc(o[1]) + '">'; open = true; return; }
      h += '<option value="' + V.esc(o[0]) + '"' + (String(o[0]) === String(e.cur) ? ' selected' : '') + '>' + V.esc(o[1]) + '</option>';
    });
    return h + (open ? '</optgroup>' : '');
  };
  /** One setting. where: say which part it's in (a search's results). */
  V.settingsRow = function (e, where) {
    var id = ' data-row="' + e.id + '"', k = e.kind;
    if (k === 'sw') return '<label class="switch st-row"' + id + '><input type="checkbox" ' + e.attr + (e.on ? ' checked' : '') + '><span class="sw"></span>' + name(e, where) + '</label>';
    if (k === 'pick') return '<label class="st-row st-pick"' + id + '>' + name(e, where) + val(e).replace('<span', '<span aria-hidden="true"') + V.icon('next', 'st-chev st-dn') + '<select data-menu="right" ' + e.attr + '>' + optsHtml(e) + '</select></label>';
    if (k === 'text') return '<label class="st-row st-text"' + id + '>' + name(e, where) + '<input class="input" ' + e.attr + ' value="' + V.esc(e.cur) + '" maxlength="' + e.max + '" autocomplete="off"></label>';
    if (k === 'step') {
      var at = -1, n = e.of.length;
      e.of.forEach(function (o, i) { if (o[0] === e.cur) at = i; });
      var b = function (by, says) { return '<button type="button" class="st-a' + (by > 0 ? ' big land' : '') + '" data-by="' + by + '" aria-label="' + says + '"' + (at === (by > 0 ? n - 1 : 0) ? ' aria-disabled="true"' : '') + '>A</button>'; };
      return '<div class="st-block"' + id + '>' + (e.pre ? e.pre() : '') + '<div class="st-row st-step" data-land role="group" aria-label="' + V.esc(e.l) + '">' + name(e, where) + b(-1, V.esc(V.t('{name}: smaller', { name: e.l }))) + '<span class="st-v" aria-live="polite">' + V.esc(valueOf(e)) + '</span>' + b(1, V.esc(V.t('{name}: bigger', { name: e.l }))) + '</div></div>';
    }
    if (k === 'html') return '<div class="st-block' + (e.plain ? ' st-plain' : '') + '"' + id + '>' + (where ? '<div class="st-row">' + name(e, where) + '</div>' : '') + e.html() + '</div>';
    if (k === 'go') return '<a class="st-row st-go" href="' + e.href + '"' + id + '>' + name(e, where) + val(e) + V.icon('next', 'st-chev') + '</a>';
    if (k === 'fold') return '<div class="st-block st-fold"' + id + '><button type="button" class="st-row st-go" data-fold aria-expanded="false">' + name(e, where) + val(e) + V.icon('next', 'st-chev st-dn') + '</button><div class="st-in" hidden></div></div>';
    return '<button type="button" class="st-row st-go' + (e.danger ? ' danger' : '') + '" data-a="' + e.a + '"' + id + '>' + name(e, where) + val(e) + (e.last ? '' : V.icon('next', 'st-chev')) + '</button>';
  };

  V.route('settings', function (view, r) {
    var list = V.settingsList(), q = '';
    var parts = PARTS.filter(function (p) { return list.some(function (e) { return e.cat === p.id; }); });
    var ask = r && r.q && r.q.get ? r.q.get('s') : '';
    var cur = V.settingsPlace(ask, list) || (phone() ? '' : V.settingsPlace(V.ls.session('st.cat'), list) || parts[0].id);
    var opened = V.ls.session('st.more') === cur; // (More was open: it stays so while the page is drawn again)
    var title = cur && phone() ? '<header class="page-h st-h"><a class="icon-btn st-back" href="#/settings" aria-label="' + V.t('Settings') + '">' + V.icon('back') + '</a><h1>' + V.esc(V.settingsPart(cur)) + '</h1></header>' : V.pageHead(V.t('Settings'));
    view.innerHTML = title + '<div class="st-wrap' + (cur ? '' : ' st-listing') + '"><div class="st-side">' +
      '<div class="st-find">' + V.icon('search') + '<input class="input" type="search" data-stq placeholder="' + V.t('Find a setting') + '" aria-label="' + V.t('Find a setting') + '" autocomplete="off" spellcheck="false" enterkeyhint="search"></div>' +
      '<nav class="st-nav" aria-label="' + V.t('Settings sections') + '">' + parts.map(function (p) {
        return '<a class="st-n" href="#/settings?s=' + p.id + '" data-part="' + p.id + '">' + V.icon(p.ic) + '<span><b>' + V.esc(p.l) + '</b><small>' + V.esc(p.d) + '</small></span>' + V.icon('next', 'st-chev') + '</a>';
      }).join('') + '</nav></div><div class="settings" data-stbox></div></div>';
    var box = V.$('[data-stbox]', view), nav = V.$('.st-nav', view), find = V.$('[data-stq]', view);

    /** What's under the list's right: the part chosen, or what the search found. */
    var draw = function () {
      list = V.settingsList();
      V.$$('.st-n', nav).forEach(function (a) { var on = !q && a.getAttribute('data-part') === cur; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
      V.$('.st-wrap', view).classList.toggle('st-listing', !cur && !q);
      V.$('.st-wrap', view).classList.toggle('st-finding', !!q);
      if (q) {
        var got = V.settingsFind(q, list);
        box.innerHTML = got.length ? '<section class="card-sec st-sec" aria-label="' + V.t('Results') + '">' + got.slice(0, 12).map(function (e) { return V.settingsRow(e, true); }).join('') + '</section>'
          : '<div class="empty st-none"><p>' + V.t('No setting is called that.') + '</p>' + (V.palette ? '<button type="button" class="btn" data-everywhere>' + V.icon('search') + ' ' + V.t('Look for it in the whole app') + '</button>' : '') + '</div>';
        if (V.failedFill) V.failedFill(box, true);
        return;
      }
      if (!cur) { box.innerHTML = ''; return; }
      var mine = list.filter(function (e) { return e.cat === cur; }), more = mine.filter(function (e) { return e.more; });
      if (more.length < 2) more = []; // (one alone is no reason to fold)
      box.innerHTML = '<section class="card-sec st-sec" data-part="' + cur + '"><h2 class="st-sh">' + V.esc(V.settingsPart(cur)) + '</h2>' + mine.filter(function (e) { return more.indexOf(e) < 0; }).map(function (e) { return V.settingsRow(e); }).join('') +
        (more.length ? '<button type="button" class="st-row st-go st-more" data-more aria-expanded="' + opened + '"><span class="st-l"><b>' + V.t('More') + '</b><small>' + V.esc(more.map(function (e) { return e.l; }).join(' · ')) + '</small></span>' + V.icon('next', 'st-chev st-dn') + '</button><div class="st-rest"' + (opened ? '' : ' hidden') + '>' + more.map(function (e) { return V.settingsRow(e); }).join('') + '</div>' : '') + '</section>';
      if (V.failedFill) V.failedFill(box); // (Help: what didn't play lately. problem.js)
    };
    var rowEl = function (id) { return V.$('[data-row="' + id + '"]', box); };
    var get = function (id) { return V.settingsList().filter(function (e) { return e.id === id; })[0]; };
    var focusRow = function (id) {
      var el = rowEl(id), e = get(id);
      if (!el || !e) return null;
      var f = (e.foc && V.$(e.foc, el)) || (/^(A|BUTTON)$/.test(el.tagName) ? el : V.$('.land', el) || V.$('input, select, button, a', el));
      if (f) f.focus({ preventScroll: true });
      return el;
    };
    var page = {
      /** One of them drawn again, with the focus where it was. */
      redraw: function (id) {
        var el = rowEl(id), e = get(id), had = el && el.contains(document.activeElement);
        if (!el || !e) return;
        var w = document.createElement('div'); w.innerHTML = V.settingsRow(e, !!q);
        el.parentNode.replaceChild(w.firstChild, el);
        if (had || !document.activeElement || document.activeElement === document.body) focusRow(id);
      },
      /** Only what it says it's set to (it's open, and stays so). */
      value: function (id) { var el = rowEl(id), e = get(id), v = el && V.$('.st-v', el); if (v && e) v.textContent = valueOf(e); },
      all: function (id) { var y = window.pageYOffset; opened = !!V.$('[data-more][aria-expanded=true]', box); draw(); window.scrollTo(0, y); if (id && !focusRow(id)) focusRow(list.filter(function (e) { return e.cat === cur; })[0].id); }
    };
    /** Another part, in place: nothing else on the page is drawn again, and Back leaves Settings, as from the first. */
    var show = function (id) {
      if (id === cur && !q) return;
      cur = id; q = ''; find.value = ''; opened = false; V.ls.session('st.more', 0); V.ls.session('st.cat', id);
      draw(); window.scrollTo(0, 0);
      V.settingsHash('#/settings?s=' + id); here = location.hash;
    };
    if (cur) V.ls.session('st.cat', cur);
    // (Drawn again while it's open — a new catalogue has come —: what was being looked for, and what was open, stay.)
    var here = location.hash, kept = left && left.at === here && Date.now() - left.t < 60 ? left : null;
    left = null;
    if (kept && kept.q) { q = kept.q; find.value = q; }
    V.pageCleanup = function () { left = location.hash !== here ? null : { at: here, t: Date.now(), q: q, open: V.$$('[data-fold][aria-expanded=true]', box).map(function (f) { return f.parentNode.getAttribute('data-row'); }) }; };
    draw();
    V.settingsBind(view, page);
    V.bindPlayerPrefs(view, page);

    var wait = 0;
    find.addEventListener('input', function () { clearTimeout(wait); wait = setTimeout(function () { q = find.value.trim(); draw(); }, 60); });
    find.addEventListener('keydown', function (e) { if ((e.key === 'Escape' || e.key === 'Esc') && find.value) { e.preventDefault(); e.stopPropagation(); find.value = ''; q = ''; draw(); } else if (e.key === 'Enter') { e.preventDefault(); q = find.value.trim(); draw(); var f = V.$('input, select, button, a', box); if (q && f) f.focus(); } });
    nav.addEventListener('click', function (e) {
      var a = e.target.closest('.st-n');
      if (!a || phone()) return; // (a phone: a page of its own, and Back to the list)
      e.preventDefault();
      show(a.getAttribute('data-part'));
      if (V.tvMode) into();
    });
    /** Into the part shown: where it was left, or its first setting. */
    var into = function () { var f = V.$$('input, select, button, a', box).filter(function (x) { return x.offsetParent !== null; })[0]; if (f) f.focus(); };
    if (V.tvMode) {
      // A remote: going down the list shows each part beside it, without pressing OK.
      var t = 0;
      nav.addEventListener('focusin', function (e) { var a = e.target.closest('.st-n'); if (!a) return; clearTimeout(t); t = setTimeout(function () { if (document.activeElement === a) show(a.getAttribute('data-part')); }, 140); });
      // Right from the list: the part's first setting. Left from a setting: its part in the list, not whichever is level with it.
      // (A tick drawn as a dot — a switch, a chip — is where its label is, as in tv.js.)
      var rectOf = function (x) { var o = x.getBoundingClientRect(), l = o.width <= 2 || o.height <= 2 ? x.closest('label') : null; return l ? l.getBoundingClientRect() : o; };
      view.addEventListener('keydown', function (e) {
        // Back while something is being looked for: the list of parts again.
        if (q && !V.$('.popmenu') && !V.$('dialog[open]') && (e.keyCode === 10009 || e.keyCode === 461 || e.key === 'BrowserBack' || e.key === 'GoBack')) { e.preventDefault(); e.stopPropagation(); q = ''; find.value = ''; draw(); (V.$('.st-n.on', nav) || V.$('.st-n', nav)).focus(); return; }
        if (!/^Arrow/.test(e.key || '') || e.altKey || e.ctrlKey || V.$('.popmenu')) return;
        var a = document.activeElement, n = a && a.closest ? a.closest('.st-n') : null;
        // Down from the last one stays there, rather than going on into the other column.
        var side = a && a.closest ? a.closest('.st-side') || (box.contains(a) && box) : null;
        if (e.key === 'ArrowDown' && side) {
          // (From the box to what it found, not to the list of parts, which would put it away.)
          if (a === find && q) { e.preventDefault(); e.stopPropagation(); into(); return; }
          var low = rectOf(a).bottom - 8;
          if (!V.$$('button, a, input, select, summary, textarea', side).some(function (x) { return x !== a && x.offsetParent !== null && rectOf(x).top >= low; })) { e.preventDefault(); e.stopPropagation(); }
          return;
        }
        if (e.key === 'ArrowRight' && n) { e.preventDefault(); e.stopPropagation(); clearTimeout(t); show(n.getAttribute('data-part')); into(); return; }
        if (e.key !== 'ArrowLeft' || !a || !box.contains(a) || (a.tagName === 'INPUT' && a.type !== 'checkbox' && a.type !== 'radio' && a.selectionStart > 0)) return;
        var me = rectOf(a), beside = V.$$('button, a, input, select', box).some(function (x) { if (x === a || x.offsetParent === null) return false; var o = rectOf(x); return o.right <= me.left + 8 && o.bottom > me.top + 4 && o.top < me.bottom - 4; });
        if (beside) return;
        e.preventDefault(); e.stopPropagation();
        var back = V.$('.st-n.on', nav) || V.$('.st-n', nav);
        if (q) back = find;
        back.focus({ preventScroll: true }); window.scrollTo(0, 0);
      });
    }
    // What's under the pointer or the remote is marked, whole (a drop-down list lies over its row unseen).
    var lit = null;
    box.addEventListener('focusin', function (e) {
      var row = e.target.closest('.st-row'), seen = true;
      try { seen = V.tvMode || e.target.matches(':focus-visible'); } catch (x) {}
      if (lit) lit.classList.remove('foc');
      lit = row; if (row && seen) row.classList.add('foc');
    });
    box.addEventListener('focusout', function () { if (lit) lit.classList.remove('foc'); lit = null; });
    box.addEventListener('change', function (e) {
      var s = e.target, row = s.tagName === 'SELECT' && s.closest('.st-pick');
      if (row) { var v = V.$('.st-v', row), o = s.options[s.selectedIndex]; if (v && o) v.textContent = o.textContent; }
    });
    box.addEventListener('click', function (e) {
      var m = e.target.closest('[data-more]'), f = e.target.closest('[data-fold]'), go = e.target.closest('a.st-go');
      if (go) from = { at: here, id: go.getAttribute('data-row') };
      if (m) {
        opened = m.getAttribute('aria-expanded') !== 'true';
        m.setAttribute('aria-expanded', String(opened)); m.nextSibling.hidden = !opened; V.ls.session('st.more', opened ? cur : 0);
      } else if (f) {
        var to = f.getAttribute('aria-expanded') !== 'true', inn = f.nextSibling, id = f.parentNode.getAttribute('data-row');
        if (to) { inn.innerHTML = get(id).open(); if (id === 'mixed') V.mixedCheck(inn); if (id === 'remotekeys') V.bindRemoteKeys(inn, function () { page.value(id); }); }
        f.setAttribute('aria-expanded', String(to)); inn.hidden = !to;
      } else if (e.target.closest('[data-everywhere]')) V.palette.open(q);
      else if (e.target.closest('.st-pick') && e.target.tagName !== 'SELECT') {
        // (A press on its name opens the list as well.)
        var sel = V.$('select', e.target.closest('.st-pick'));
        if (sel && !V.device.touch && sel.showPicker) { e.preventDefault(); sel.focus(); try { sel.showPicker(); } catch (x) {} }
      }
    });

    if (kept) kept.open.forEach(function (id) { var f = V.$('[data-row="' + id + '"] > [data-fold]', box); if (f) f.click(); });

    // One setting asked for (the quick launcher, a link): shown, with the focus on it, and lit up for a moment.
    var want = r && r.q && r.q.get ? r.q.get('f') : '';
    if (want) {
      V.settingsHash('#/settings?s=' + cur); here = location.hash; // (once: not again when the page is drawn again)
      var e = get(want);
      if (e && e.cat === cur && e.more && !opened) { var mb = V.$('[data-more]', box); if (mb) mb.click(); }
      setTimeout(function () {
        var el = focusRow(want);
        if (!el) return;
        if (e.kind === 'fold') { var fb = V.$('[data-fold]', el); if (fb && fb.getAttribute('aria-expanded') !== 'true') fb.click(); }
        el.scrollIntoView({ block: 'center' });
        el.classList.add('pal-flash');
        setTimeout(function () { el.classList.remove('pal-flash'); }, 1800);
      }, 40);
    } else if (V.tvMode) setTimeout(function () { var a = document.activeElement, was = from && from.at === here ? from.id : ''; from = null; if (was && focusRow(was)) return; if (!a || !view.contains(a)) { var n = V.$('.st-n.on', nav) || V.$('.st-n', nav); if (n && document.body.contains(n)) n.focus({ preventScroll: true }); } }, 0);
  });
  /** The page's address, without the page being drawn again (Back goes where it did). */
  V.settingsHash = function (h) { try { history.replaceState(null, '', h); V.router.current = h; V.router.stack[Math.max(0, V.router.stack.length - 1)] = h; } catch (e) {} };
  /** To one setting, wherever it is: V.settingsGo('subSize'). */
  V.settingsGo = function (id) {
    var e = V.settingsList().filter(function (x) { return x.id === id; })[0];
    if (!e) return V.router.go('#/settings');
    // (On that page already: drawn again there, without a step more for Back.)
    V.router.go('#/settings?s=' + e.cat + '&f=' + encodeURIComponent(id), document.body.dataset.page === 'settings');
  };
})();
