/* Admin: on a phone one "where am I ▾" button opens every section, with the search beside it (adminfind.js); long pages
   are one line for each section, with what it's set to, until it's opened; Playback's three ways are cards; what's changed
   and still has to be saved says so, also once the page is left. */
'use strict';
(function () {
  // ---------------------------------------------------------------- the phone's section picker, and the search beside it
  V.on('route', function (r) {
    if (!r || r.name !== 'admin') return;
    var view = V.$('#view'), nav = V.$('.adm-nav', view), main = V.$('.adm-main', view);
    if (!nav || !main || V.$('.adm-pick', view)) return;
    // (A computer, a TV: the search stands over the list of sections.)
    if (V.adminFindBox) V.adminFindBox(nav);
    var on = V.$('.adm-l.on', nav), g = on && on.closest('.adm-g'), gh = g && V.$('.adm-gh', g);
    var bar = document.createElement('div');
    bar.className = 'adm-bar';
    bar.innerHTML = '<button type="button" class="adm-pick" aria-haspopup="dialog"><span><small>' + V.esc(gh ? gh.textContent : V.t('Admin')) + '</small><b>' + V.esc(on ? on.textContent : V.t('Overview')) + '</b></span>' + V.icon('next', 'adm-chev') + '</button>' +
      (V.adminFindBox ? '<button type="button" class="adm-find-b" aria-label="' + V.t('Find a setting') + '">' + V.icon('search') + '</button>' : '');
    main.insertBefore(bar, main.firstChild);
    var sheet = function (find) {
      V.dialog({ title: V.t('Admin'), cls: 'lib-sheet adm-sheet', body: '<nav class="adm-nav adm-nav-sheet">' + V.$$('.adm-g', nav).map(function (x) { return x.outerHTML; }).join('') + '</nav>',
        onOpen: function (d) {
          d.addEventListener('click', function (e) { if (e.target.closest('a')) d.close(); });
          if (V.adminFindBox) V.adminFindBox(V.$('.adm-nav-sheet', d), function () { if (d._finish) d._finish(null); });
          var q = find && V.$('.af-q', d);
          if (q) { q.setAttribute('autofocus', ''); q.focus(); return; } // (in the press itself: an iPhone opens its keyboard for nothing else)
          var cur = V.$('.adm-l.on', d); if (cur) { cur.setAttribute('autofocus', ''); if (cur.scrollIntoView) cur.scrollIntoView({ block: 'center' }); }
        } });
    };
    V.$('.adm-pick', bar).onclick = function () { sheet(false); };
    var fb = V.$('.adm-find-b', bar); if (fb) fb.onclick = function () { sheet(true); };
  });

  // ---------------------------------------------------------------- a TV: where the remote is once a section is drawn
  /* (3.2.0: a section draws a moment after its page, so the remote was put on the first link of the list, "Overview",
     each time. It stays on the section that was pressed, to go on down the list or Right into it; come here from anywhere
     else, it's on the page's first button.) */
  var fromList = 0;
  document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('.adm-l')) fromList = Date.now(); }, true);
  V.adminFocus = function (body) {
    if (!V.tvMode) return;
    var stay = Date.now() - fromList < 8000, was = document.activeElement, n = 0;
    fromList = 0;
    (function look() {
      var a = document.activeElement;
      if (!body.isConnected || (a && a !== document.body && a !== was && !a.matches('#view, #view .adm-l')) || body.contains(a) || V.$('dialog[open]')) return; // (it's somewhere on purpose)
      var el = stay ? V.$('#view .adm-l.on') : V.$$('button, a[href], input, select, summary', body).filter(function (x) { return !x.disabled && x.offsetParent && !x.closest('[hidden]'); })[0];
      if (el) { el.focus({ preventScroll: !stay }); return; }
      if (++n < 40) setTimeout(look, 100);
    })();
  };

  // ---------------------------------------------------------------- long pages: one line for each section
  /* Playback was five screens of a phone, Recommendations seven (3.2.0). Their sections are one line each now, with what
     they're set to at its end; pressing one opens it, and those left open are open the next time (on this device). The
     page's own code is as it was: a section is only hidden below its heading (.adm-shut, web/css/admin.css), so what's
     drawn into it while it's shut is there when it opens. */
  var FOLD = { playback: 1, content: 1, recs: 1, network: 1, integrations: 1, api: 1, apps: 1, security: 1, guides: 1, categories: 1, outputs: 1, dvr: 1 };
  var opened = function () { return V.ls.get('adm.open', {}) || {}; };
  var headOf = function (sec) {
    for (var c = sec.firstElementChild; c; c = c.nextElementSibling) { if (c.tagName === 'H2') return c; if (c.classList.contains('sec-h')) return V.$('h2', c); }
    return null;
  };
  var nameOf = function (h) { return h.getAttribute('data-fold') || (h.firstChild && h.firstChild.nodeType === 3 && h.firstChild.nodeValue.trim()) || h.textContent.trim(); };
  var short = function (s) { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > 44 ? s.slice(0, 42).replace(/\s+\S*$/, '') + '…' : s; };
  /* The few words for sections whose switches don't say it: by their name (in English). s: the settings, st: the server's state. */
  var few = function (n, none) { return n ? V.num(n) : none; };
  var NOW = {
    'Default languages': function (s) { return (s.defaultLangs || []).length ? s.defaultLangs.map(function (c) { return V.langName(c) || c; }).join(', ') : V.t('Every language'); },
    'Adult content': function (s) { return s.noAdult ? V.t('Left out') : V.t('By profile'); },
    'Hidden categories': function (s) { return few((s.hiddenGroups || []).length, V.t('None')); },
    'Copies that play something else': function (s, st, sec) { return V.$('.bc-list .spinner', sec) ? '' : few(V.$$('[data-bcshow]', sec).length, V.t('None')); },
    'Options': function (s) { return s.tmdbLang ? s.tmdbLang.split('-')[0].toUpperCase() : ''; },
    'The Movie Database (TMDB)': function (s, st) { return st.tmdb && st.tmdb.enabled ? (st.tmdb.error ? V.t('Trouble') : V.t('Works')) : V.t('Not set up'); },
    'Corrected matches': function (s) { return s.tmdbAutoFix === false ? V.t('Off') : V.t('On'); },
    'Site password': function (s, st) { return st.defaultPassword ? V.t('Still the default') : ''; },
    'Signed-in devices': function (s, st, sec) { return ''; },
    'Addresses this server answers to': function (s) { return few((s.allowedHosts || []).length, ''); },
    'Time zone': function (s, st) { return ((st.tz || {}).now || '').replace(/_/g, ' '); },
    'Proxies': function (s) { return few((s.proxies || []).length, V.t('None')); },
    'Stream relay': function (s) { return s.relay && s.relay.url ? V.t('On') : V.t('Not set up'); },
    'Direct playback from an https address': function (s) { return s.directAddress ? V.t('Set up') : V.t('Not set up'); },
    'Use the combined list in other apps': function () { return ''; },
    'Storage': function (s, st) { return st.disk && st.disk.free >= 0 ? V.t('{size} free', { size: V.fmtSize(st.disk.free) }) : ''; },
    'Backups': function (s, st) { return !st.backup ? '' : st.backup.at ? V.fmtAgo(st.backup.at) : V.t('None yet'); },
    'Updates': function (s, st) { return st.needsRestart ? V.t('Waiting for a restart') : V.t('Version') + ' ' + st.version; },
    'Subtitles made from the sound': function (s, st, sec) { var m = V.$('[data-subgen-mode]', sec); return m ? short(m.options[m.selectedIndex].textContent) : V.t('Not set up'); },
    'Your rules': function (s) { return few((s.groupRules || []).length, V.t('None')); },
    'Categories now': function () { return ''; },
    'Smarter categories': function (s) { return s.smart && s.smart.on ? V.t('On') : V.t('Off'); }, // (off as delivered, and then there's no s.smart yet: it said "On" over a switch that was off. 3.4.0)
    'Webhooks': function (s, st, sec) { return few(V.$$('[data-htest]', sec).length, V.t('None')); },
    'API keys': function (s, st, sec) { return few(V.$$('[data-revoke]', sec).length, V.t('None')); }
  };
  /** What a section is set to, in a few words: what it says itself (data-now), what NOW has for it, the choice made in it, its switches. */
  V.adminNow = function (sec) {
    var own = sec.getAttribute('data-now'), h = headOf(sec), name = h ? nameOf(h) : '', A = S.admin || {}, k;
    if (own !== null) return own;
    for (k in NOW) if (V.t(k) === name) { try { return NOW[k](A.settings || {}, A.status || {}, sec); } catch (e) { return ''; } }
    var live = function (x) { return !x.closest('table, .adm-list, .lang-pick, .groups-adm, .tf-groups, [hidden]'); };
    var r = V.$$('input[type=radio]', sec).filter(live).filter(function (x) { return x.checked; })[0];
    if (r) { var lb = r.closest('label'); return short(((lb && V.$('b', lb)) || lb || r).textContent); }
    var sw = V.$$('input[type=checkbox]', sec).filter(live), sel = V.$$('select', sec).filter(live)[0];
    var key = V.$$('input[data-key], input[data-mdb-key], .int-fields input.input', sec)[0];
    if (key) return key.value ? V.t('Set up') : V.t('Not set up');
    if (sw.length === 1) return sw[0].checked ? V.t('On') : V.t('Off');
    if (sw.length > 1) { var n = sw.filter(function (x) { return x.checked; }).length; return n === sw.length ? V.t('All on') : n ? V.t('{x} of {n} on', { x: n, n: sw.length }) : V.t('Off'); }
    if (sel && sel.selectedIndex >= 0) return short(sel.options[sel.selectedIndex].textContent);
    return '';
  };
  var setShut = function (sec, b, shut) { sec.classList.toggle('adm-shut', shut); b.setAttribute('aria-expanded', shut ? 'false' : 'true'); };
  // (Sections a search led to: open too, also when their page draws them again — a rule added to "Your rules" shut it.)
  var led = {}, here = '';
  V.adminFold = function (tab, body) {
    led = {}; here = tab;
    if (!FOLD[tab]) return;
    var key = function (h) { return tab + '|' + nameOf(h); };
    var dress = function () {
      var secs = V.$$('section.card-sec', body).filter(function (x) { return headOf(x) && !x.parentNode.closest('.card-sec'); });
      if (secs.length < 2) return;
      var op = opened();
      secs.forEach(function (sec) {
        var h = headOf(sec), b = V.$('.fold-b', h);
        if (!b) {
          var name = nameOf(h);
          h.setAttribute('data-fold', name);
          b = document.createElement('button');
          b.type = 'button';
          b.className = 'fold-b';
          b.innerHTML = '<span class="fold-t"></span><span class="fold-v"></span>' + V.icon('next', 'fold-c');
          var t = V.$('.fold-t', b);
          while (h.firstChild) t.appendChild(h.firstChild);
          h.appendChild(b);
          (h.parentNode === sec ? h : h.parentNode).classList.add('fold-h');
          sec.classList.add('adm-fold');
          setShut(sec, b, !op[key(h)] && !led[key(h)]);
          b.onclick = function (e) {
            e.stopPropagation(); // (the page's own buttons are told apart by where they are)
            var shut = !sec.classList.contains('adm-shut'), o = opened();
            setShut(sec, b, shut);
            if (shut) { delete o[key(h)]; delete led[key(h)]; } else o[key(h)] = 1;
            V.ls.set('adm.open', o);
            if (!shut) { var top = sec.getBoundingClientRect().top; if (top < (V.$('#topbar') || body).offsetHeight || sec.getBoundingClientRect().bottom > window.innerHeight) window.scrollBy(0, top - ((V.$('#topbar') || {}).offsetHeight || 60) - 12); }
          };
        }
        var v = V.$('.fold-v', b), now = V.adminNow(sec);
        if (v.textContent !== now) v.textContent = now;
      });
    };
    dress();
    // (A section that comes later, or is drawn again after a save, gets its line too; and its few words follow what's chosen.)
    if (window.MutationObserver) { var t = 0, mo = new MutationObserver(function () { if (t) return; t = setTimeout(function () { t = 0; if (body.isConnected) dress(); else mo.disconnect(); }, 60); }); mo.observe(body, { childList: true, subtree: true }); }
    body.addEventListener('change', function () { setTimeout(dress, 0); setTimeout(dress, 700); });
  };
  /** Opens the section something is in (a search that leads there). */
  V.adminUnfold = function (el) {
    for (var x = el; x && x !== document.body; x = x.parentNode) {
      if (x.tagName === 'DETAILS') x.open = true;
      if (x.tagName === 'SECTION' && headOf(x)) led[here + '|' + nameOf(headOf(x))] = 1; // (its page may not be all there yet, nor folded)
      if (x.classList && x.classList.contains('adm-shut')) { var b = V.$('.fold-b', x); if (b) setShut(x, b, false); }
    }
  };

  // ---------------------------------------------------------------- changed, and not saved yet
  /* Most of Admin saves what's pressed there and then. These have a Save button of their own — some of them screens of a phone
     below what was changed — and leaving the page took the change along without a word (3.4.0). A line at the bottom of the
     screen says so, with the button; left all the same, a message offers to save it after all.
     [section, its button, what it saves, buttons that change something too]. test/d34-stat.test.js checks them against the pages. */
  V.adminForms = [
    ['content', '[data-save-l]', '.lang-pick input, [data-unknown], [data-tmdblang]'],
    ['content', '[data-save-g]', '.groups-adm input'],
    ['categories', '[data-sm-save]', '[data-sm], [data-sm-v], [data-kind-on], [data-show], [data-name], .smart-own [data-o]', '[data-own-rm]'],
    ['categories', '[data-save]', '.rules [data-k]', '.rules [data-rm]'],
    ['network', '[data-save-p]', '.proxies [data-k], [data-def]', '.proxies [data-rm]'],
    ['network', '[data-relay-save]', '[data-relay-url], [data-relay-all], [data-relay-proxy]'],
    ['network', '[data-rc-save]', '[data-rc]'],
    ['network', '[data-save-d]', '[data-direct], [data-dmode]'],
    ['recs', '[data-save]', '[data-key]'],
    ['recs', '[data-mdb-save]', '[data-mdb-key]'],
    ['integrations', '[data-save="sd"]', '[data-f^="sd."], [data-src]'],
    ['integrations', '[data-save="os"]', '[data-f^="os."]'],
    ['brand', '[data-save]', '[data-name], [data-logo], [data-accent], [data-use-accent], [data-file]', '[data-clear]'],
    ['security', '[data-a="hosts"]', '[data-hosts]'],
    ['security', '[data-a="tz"]', '[data-tz]']
  ];
  var form = null, pressed = null; // (the page that's open: { body, main, all: its forms, un: those changed }; the one whose button was just pressed)
  var titleOf = function (b) { var sec = b && b.closest('section'), h = sec && headOf(sec); return h ? nameOf(h) : ''; };
  var unsaved = function (f) { return f.un.map(function (x) { return V.$(x[1], f.body); }).filter(Boolean); };
  var names = function (bs) { return bs.map(titleOf).filter(function (n, i, l) { return n && l.indexOf(n) === i; }).join('”, “'); };
  var bar = function (f) {
    var b = V.$('.adm-uns', f.main), l = unsaved(f);
    if (!l.length) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('div'); b.className = 'adm-uns'; b.setAttribute('role', 'status'); f.main.appendChild(b); b.onclick = function (e) { if (e.target.closest('button')) unsaved(f).forEach(function (x) { x.click(); }); }; }
    b.innerHTML = '<span>' + V.esc(V.t('“{name}” isn’t saved yet', { name: names(l) })) + '</span><button type="button" class="btn sm primary">' + V.t('Save') + '</button>';
  };
  var setUn = function (f, x, on) { var i = f.un.indexOf(x); if (on && i < 0) f.un.push(x); else if (!on && i >= 0) f.un.splice(i, 1); else return; bar(f); };
  V.adminGuard = function (tab, body) {
    var all = V.adminForms.filter(function (x) { return x[0] === tab; });
    form = { tab: tab, body: body, main: body.parentNode, all: all, un: [] };
    if (!all.length) return;
    var f = form, touched = function (e, n) { all.forEach(function (x) { if (x[n] && e.target.closest(x[n])) setUn(f, x, true); }); };
    // (Smarter categories' own switch saves all that's set there, at once: nothing is left over.)
    var change = function (e) { if (e.target.matches('[data-sm="on"]')) { all.forEach(function (x) { if (x[1] === '[data-sm-save]') setUn(f, x, false); }); return; } touched(e, 2); };
    body.addEventListener('change', change);
    body.addEventListener('input', change);
    body.addEventListener('click', function (e) {
      touched(e, 3);
      all.forEach(function (x) { if (e.target.closest(x[1])) { pressed = { f: f, x: x }; setTimeout(function () { pressed = null; }, 0); } });
    }, true); // (before the page's own: its save begins in this very press)
  };
  // (Saved once the server has said so, not when the button is pressed.)
  var put = V.put;
  V.put = function () {
    var p = pressed, r = put.apply(V, arguments);
    pressed = null;
    return p ? r.then(function (v) { setUn(p.f, p.x, false); return v; }) : r;
  };
  V.on('route', function () {
    var f = form, l;
    if (!f || f.body.isConnected) return;
    form = null;
    // (Profiles say "Not saved" on the row itself.)
    l = f.tab === 'profiles' ? V.$$('li.dirty [data-save]', f.body) : unsaved(f);
    if (!l.length) return;
    V.toast(V.t('“{name}” wasn’t saved', { name: f.tab === 'profiles' ? l.map(function (b) { return V.$('.ap-n b', b.closest('li')).textContent; }).join('”, “') : names(l) }), { action: { label: V.t('Save it'), fn: function () { l.forEach(function (b) { b.click(); }); } }, ms: 12000 });
  });

  // ---------------------------------------------------------------- Playback: the three ways as cards; less text up front
  var playback = V.adminTabs.playback;
  V.adminTabs.playback = function (body, A) {
    playback(body, A);
    var radios = V.$$('input[name=routing]', body);
    if (radios.length) {
      var first = radios[0].closest('label');
      var cards = document.createElement('div');
      cards.className = 'route-cards';
      first.parentNode.insertBefore(cards, first);
      radios.forEach(function (r) { var l = r.closest('label'); l.classList.add('route-card'); if (r.value === 'direct-first') { l.classList.add('rec'); var rb = V.$('b', l); if (rb) rb.setAttribute('data-rec', V.t('Recommended choice')); /* (3.0.10: the word stood in the style sheet, in English for everyone) */ }
        // (3.0.10: in the card the name has its own line: what came after it on one began with the dash between them.)
        var b2 = V.$('b', l), tx = b2 && b2.nextSibling;
        if (tx && tx.nodeType === 3) tx.nodeValue = tx.nodeValue.replace(/^\s*[—–:]\s*(\S)/, function (m, c) { return c.toUpperCase(); });
        cards.appendChild(l); });
    }
    // The User-Agent: under Advanced.
    var ua = V.$('[data-s=userAgent]', body), ual = ua && ua.closest('label');
    if (ual) {
      var det = document.createElement('details');
      det.className = 'adm-adv';
      det.innerHTML = '<summary>' + V.t('Advanced') + '</summary>';
      ual.parentNode.insertBefore(det, ual);
      det.appendChild(ual);
    }
  };
})();
