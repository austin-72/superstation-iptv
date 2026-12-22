/* Admin, 2.9: on a phone one "where am I ▾" button opens every section (instead of two strips of chips and tabs cut off
   at the edge); the Overview opens with one "Needs attention" list — what's most serious first, each with what to do —
   then the figures as one strip of links; Playback's long explanations fold to a line until you look. */
'use strict';
(function () {
  // ---------------------------------------------------------------- the phone's section picker
  V.on('route', function (r) {
    if (!r || r.name !== 'admin') return;
    var view = V.$('#view'), nav = V.$('.adm-nav', view), main = V.$('.adm-main', view);
    if (!nav || !main || V.$('.adm-pick', view)) return;
    var on = V.$('.adm-l.on', nav), g = on && on.closest('.adm-g'), gh = g && V.$('.adm-gh', g);
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'adm-pick';
    b.setAttribute('aria-haspopup', 'dialog');
    b.innerHTML = '<span><small>' + V.esc(gh ? gh.textContent : V.t('Admin')) + '</small><b>' + V.esc(on ? on.textContent : V.t('Overview')) + '</b></span>' + V.icon('next', 'adm-chev');
    main.insertBefore(b, main.firstChild);
    b.onclick = function () {
      V.dialog({ title: V.t('Admin sections'), cls: 'lib-sheet adm-sheet', body: '<nav class="adm-nav adm-nav-sheet">' + nav.innerHTML + '</nav>',
        onOpen: function (d) {
          d.addEventListener('click', function (e) { if (e.target.closest('a')) d.close(); });
          var cur = V.$('.adm-l.on', d); if (cur) { cur.setAttribute('autofocus', ''); if (cur.scrollIntoView) cur.scrollIntoView({ block: 'center' }); }
        } });
    };
  });

  // ---------------------------------------------------------------- the Overview
  var overview = V.adminTabs.overview;
  V.adminTabs.overview = function (body, A) {
    overview(body, A);
    // Every note at the top (an account running out, the default password, error reports, an update waiting…) in one
    // list: the security ones first, then the warnings, then the rest — each with its link as a button.
    var notes = [];
    for (var n = body.firstElementChild; n && n.classList.contains('note'); n = n.nextElementSibling) notes.push(n);
    if (notes.length) {
      var rank = function (x) { return V.$('use[href="#i-shield"]', x) && x.classList.contains('warn') ? 0 : x.classList.contains('warn') ? 1 : 2; };
      notes.sort(function (a, b) { return rank(a) - rank(b); });
      var sec = document.createElement('section');
      sec.className = 'card-sec adm-attn';
      sec.innerHTML = '<h2>' + V.t('Needs attention') + ' <span class="badge-n">' + notes.length + '</span></h2>';
      var ul = document.createElement('div');
      ul.className = 'attn-list';
      notes.forEach(function (x) {
        x.classList.add('attn', rank(x) === 0 ? 'sev-hi' : rank(x) === 1 ? 'sev-mid' : 'sev-lo');
        var links = V.$$('a, .linkish', x);
        if (links.length) {
          var acts = document.createElement('span'); acts.className = 'attn-acts';
          links.forEach(function (l) { l.classList.add('btn', 'sm'); acts.appendChild(l); });
          // (What was left of the sentence round the link: "…the default. ." → "…the default.")
          var sp = V.$('span', x); if (sp) sp.innerHTML = sp.innerHTML.replace(/[\s·]*(\.\s*)+$/, '.').replace(/\s+—\s*\.$/, '.');
          x.appendChild(acts);
        }
        ul.appendChild(x);
      });
      sec.appendChild(ul);
      body.insertBefore(sec, body.firstChild);
    } else {
      var ok = document.createElement('p');
      ok.className = 'attn-ok';
      ok.innerHTML = V.icon('check', 'ok') + ' ' + V.t('All clear: nothing needs attention.');
      body.insertBefore(ok, body.firstChild);
    }
    // The figures: one strip, each a link to where it's managed.
    var LINK = { Channels: '#/admin/channels', Movies: '#/movies?all=1', Series: '#/series?all=1', Episodes: '#/series?all=1', Radio: '#/radio', 'Guide programmes': '#/admin/guides', Profiles: '#/admin/profiles', 'Signed-in devices': '#/admin/security' };
    V.$$('.stats .stat', body).forEach(function (s) {
      var lab = V.$('span', s), href = lab && LINK[lab.textContent];
      if (lab && !href) for (var en in LINK) if (V.t(en) === lab.textContent) href = LINK[en]; // (the tile's text is in the app's language)
      if (!href) return;
      var a = document.createElement('a');
      a.className = s.className + (/^0$/.test((V.$('b', s) || {}).textContent || '') ? ' zero' : '');
      a.href = href;
      a.innerHTML = s.innerHTML;
      s.parentNode.replaceChild(a, s);
    });
    var stats = V.$('.stats', body);
    if (stats) stats.classList.add('stat-strip');
  };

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
