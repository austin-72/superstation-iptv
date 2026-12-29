/* "Report a problem": in the player's menu, on the "Can't play this right now" message, and in Settings → Help. The viewer picks what's
   wrong and can add a note; it goes to Admin → Error reports as "Reported by a viewer", with the same details as the
   automatic reports (device, what was playing and how, what happened just before) plus, when the title wouldn't play,
   every way it tried. Always sent, even when the same problem was reported a moment ago (errors.js), at most 5 in 10
   minutes from one device.
   And why something didn't play (3.2.0): for the person, what didn't lately on their own profile (the top of Settings →
   Help), and for who looks after the server the way from a title's menu to the reports about it. */
'use strict';
(function () {
  var CHOICES = [
    ['play', V.t('Won’t play')], ['buffer', V.t('Stutters or buffers')], ['sound', V.t('No sound')], ['sync', V.t('Sound out of sync')],
    ['wrong', V.t('Plays something else')], ['subs', V.t('Wrong subtitles')], ['info', V.t('Wrong title or picture')], ['other', V.t('Other')],
  ];
  /**
   * Likely secrets in the note ("my PIN is 4321", "password: hunter2") become "…" before it leaves the device (the
   * server does the same again: scrubNote in lib/errors.js).
   */
  var NOTE_WORDS = /^(are|and|or|but|not|doesn'?t|does|did|didn'?t|won'?t|isn'?t|wrong|again|for|the|a|an|it|in|on|box|field|screen|prompt|page|keeps|asked|needed|needs|required|works?|changed?)[.,;:!?]*$/i;
  var scrubNote = V.scrubNote = function (s) {
    return String(s == null ? '' : s).replace(/\b(pin ?codes?|pass ?codes?|pins?|codes?|passwords?|passwd|pwd|pw)\b((?:\s+(?:is|was|=|of|to|it'?s|its))*\s*[:=#-]?\s*)(\S+)/gi, function (m, w, mid, tok) {
      if (NOTE_WORDS.test(tok)) return m;
      if (/^p(ass ?w|w)/i.test(w) && !/^pass ?codes?$/i.test(w)) return w + mid + '…';
      if (/^codes?$/i.test(w) ? /\d{4,}/.test(tok) : /\d/.test(tok)) return w + mid + '…';
      return m;
    });
  };
  var nameOf = function (it) { return it.t === 'episode' ? ((V.showOf(it) || {}).n || it.n) + ' ' + V.epLabel(it) : it.n; };

  /** What's useful to know about the title and the player's sound for this report. */
  var details = function (p, it, choice, failed) {
    var v = p.video || {};
    var o = {
      item: { k: it.k, sk: it.sk || undefined, t: it.t, n: it.n, show: it.t === 'episode' ? (V.showOf(it) || {}).n : undefined, g: it.g, alt: p.alt, backups: (it.a || []).length, ext: (String(it.u || '').split('?')[0].match(/\.(\w{2,5})$/) || [])[1] || '' },
      failed: failed,
    };
    // Something else started playing while the form was open: the player's details would be about that instead.
    if (p.it !== it) { o.item.alt = undefined; o.playerMovedOn = true; return o; }
    if (failed && p._failedWith) o.final = p._failedWith.message;
    if (p._attemptLog && p._attemptLog.length) o.attempts = p._attemptLog.slice();
    if (choice === 'sound' || choice === 'sync') {
      o.sound = { muted: !!v.muted, volume: Math.round((v.volume || 0) * 100) / 100, boost: p.boost, avsync: p.avOffset || 0, webAudio: !!p._audioSrc, clearDialogue: !!V.pref('clearDialogue'), nightMode: !!V.pref('nightMode'), audioTrack: p.audioTrack };
    }
    if (choice === 'info') o.picture = it.i || '';
    if (choice === 'subs') { var tr = p._tracks ? p._tracks() : {}; o.subtitles = tr.subs ? tr.subs.value : 'none'; o.subLang = V.pref('subLang') || ''; }
    return o;
  };

  /** What was watched last, for a report made when nothing is playing: at most four different things. */
  var lastOnes = V.lastWatched = function () {
    var out = [], seen = {};
    ((S.data && S.data.history) || []).forEach(function (h) {
      var it = out.length < 4 ? V.entry(h.k) : null, id = it && (it.sk || it.k);
      if (it && !seen[id]) { seen[id] = 1; out.push(it); }
    });
    return out;
  };
  /**
   * Opens the form. p: the player (V.player). opts: { failed: it couldn't be played }
   * With nothing playing (Settings → Help, the quick launcher) it asks what it's about first, from what was watched last:
   * a report can be sent from a TV without typing. (3.2.0: only a box to type in, which a remote can hardly do.)
   * opts.it: about this title (opts.name: what it's called here), whatever is playing; opts.sent: once it's sent.
   */
  V.reportProblem = function (p, opts) {
    opts = opts || {};
    p = opts.it ? null : p || V.player;
    var it = opts.it || (p && p.it), called = opts.name || (it && nameOf(it)), asks = !it, last = asks ? lastOnes() : [];
    var failed = !!(opts.failed || (p && it && p._failedWith));
    var pick = failed ? 'play' : '', about = asks && !last.length ? 'app' : '';
    V.dialog({
      title: V.t('Report a problem'),
      cls: 'prob-dlg',
      body: (asks ? (last.length ? '<h3>' + V.t('What was it?') + '</h3><div class="chips prob-about" role="group" aria-label="' + V.t('What was it?') + '">' + last.map(function (x, i) { return '<button type="button" class="chip" data-about="' + i + '" aria-pressed="false">' + V.icon('check', 'pc-check') + '<span class="truncate">' + V.esc(nameOf(x)) + '</span></button>'; }).join('') + '<button type="button" class="chip" data-about="app" aria-pressed="false">' + V.icon('check', 'pc-check') + V.t('Something else') + '</button></div><h3>' + V.t('What’s wrong') + '</h3>' : '')
        : '<p class="dim">' + V.t('With “{nameOf}”. What’s wrong? It’s sent to whoever looks after this server, with the details they need to look into it.', { nameOf: V.esc(called) }) + '</p>') +
        '<div class="chips prob-choices" role="group" aria-label="' + V.t('What’s wrong') + '">' + CHOICES.map(function (c) { return '<button type="button" class="chip" data-c="' + c[0] + '" aria-pressed="' + (c[0] === pick) + '">' + V.icon('check', 'pc-check') + V.esc(c[1]) + '</button>'; }).join('') + '</div>' +
        '<label class="field"><span data-notel>' + V.t('Anything else? (optional)') + '</span><textarea class="input" rows="3" maxlength="500" data-note placeholder="' + V.t('For example: it stops after about ten minutes') + '"></textarea></label>' +
        (asks ? '<p class="dim small">' + V.t('Sent to whoever looks after this server, with a few details about this device.') + '</p>' : ''),
      onOpen: function (d) {
        d.addEventListener('click', function (e) {
          var b = e.target.closest('[data-c], [data-about]');
          if (!b) return;
          var k = b.hasAttribute('data-c') ? 'data-c' : 'data-about';
          if (k === 'data-c') pick = b.getAttribute(k); else about = b.getAttribute(k);
          V.$$('[' + k + ']', d).forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
          // (About the app itself, nothing says what's meant but words.)
          V.$('[data-notel]', d).textContent = about === 'app' ? V.t('What happened?') : V.t('Anything else? (optional)');
        });
        var on = V.$('[aria-pressed=true]', d) || (asks && V.$('.chip', d));
        if (on) setTimeout(function () { on.focus(); }, 40);
      },
      actions: [{ label: V.t('Cancel'), value: null }, { label: V.t('Send'), primary: true, fn: function (d) {
        var note = scrubNote(V.$('[data-note]', d).value.trim().slice(0, 500)), f;
        var no = function (msg, sel) { V.toast(msg, { error: true }); f = V.$(sel, d); if (f) f.focus(); return false; };
        if (asks && !about) return no(V.t('Choose what it’s about first'), '[data-about]');
        if (about === 'app' && !note) return no(V.t('Write what happened first.'), '[data-note]');
        if (!pick && about !== 'app') return no(V.t('Choose what’s wrong first'), '[data-c]');
        var c = pick || 'other', label = CHOICES.filter(function (x) { return x[0] === c; })[0][1], on = asks ? last[+about] : it;
        var extra = p && !asks ? details(p, it, c, failed) : on ? { item: { k: on.k, sk: on.sk || undefined, t: on.t, n: on.n, show: on.t === 'episode' ? (V.showOf(on) || {}).n : undefined, g: on.g, backups: (on.a || []).length } } : {};
        if (failed) extra.failed = true;
        extra.choice = c; extra.choiceLabel = label; extra.note = note;
        var sent = V.reportError && V.reportError('user', { message: label + ' — ' + (on ? called || nameOf(on) : note.slice(0, 120)) }, extra);
        if (!sent) { V.toast(V.t('You’ve sent several reports just now. Please try again in a few minutes.'), { error: true }); return false; }
        V.toast(V.t('Thanks for letting us know — your report has been sent.'));
        if (opts.sent) opts.sent();
        return true;
      } }],
    });
  };

  /**
   * The admin: this copy plays something else (another title under this one's name) — hidden for everyone; another
   * copy takes over, or the title goes when there's none (lib/badcopies.js). Undone in Admin → Languages & content.
   * c: { k, sk, alt, name, t }. → a promise of whether it was hidden.
   */
  V.hideCopy = function (c) {
    var many = c.copies > 1;
    return V.confirm(V.t('Hide this copy of “{name}” for everyone? It plays something else.{x} (Admin → Languages & content shows what’s hidden.)', { name: c.name, x: (many ? ' ' + V.t('Another copy of it takes over.') : ' ' + V.t('There’s no other copy, so the {x} goes until you show it again.', { x: (c.t === 'episode' ? V.t('episode') : V.t('film')) })) }), { ok: V.t('Hide this copy'), danger: true }).then(function (ok) {
      if (!ok) return false;
      return V.api('/api/admin/badcopies', { body: { k: c.k, sk: c.sk || undefined, alt: c.alt, why: c.why || '' } }).then(function (r) {
        V.toast(V.t('Hidden for everyone{x}.', { x: (r.left ? ' ' + V.t('— {count} left', { count: V.plural(r.left, 'other copy', 'other copies') }) : '') }));
        return true;
      });
    }).catch(function (e) { V.fail(e); return false; });
  };

  // ------------------------------------------------------------ why something didn't play
  // (causeOf in lib/errors.js, in words for whoever pressed Play: nothing of where it comes from.)
  var WHY = {
    refused: V.t('It was refused. That passes by itself most of the time: try again in a few minutes.'),
    busy: V.t('Everything that can play at once was in use.'),
    gone: V.t('This copy isn’t there any more.'),
    down: V.t('There was a problem where it comes from. Try again in a while.'),
    slow: V.t('It took too long to start.'),
    format: V.t('This device couldn’t play it. Another one may.'),
    stop: V.t('It stopped, and wouldn’t go on.'),
    play: V.t('It didn’t start, whichever way was tried.')
  };
  var reportsOf = function (k) { return '#/admin/errors?k=' + encodeURIComponent(k); };
  var last = null; // (what was answered last, for this profile: there at once when the page is drawn again)
  /** One of them: what it was, when, why, and what can be done. i: its place in the list. */
  var failedHtml = function (x, i) {
    var it = V.entry(x.k), live = x.t === 'live' || x.t === 'radio', cu = x.t === 'catchup', copies = it && !live && !cu && ((it.a && it.a.length) || it.na);
    var name = (x.show ? x.show + ' · ' : '') + (V.epLabel(x) || x.n || '');
    var b = function (a, ic, l) { return '<button type="button" class="btn sm" data-fa="' + a + '" data-fi="' + i + '" aria-label="' + V.esc(l + ' — ' + name) + '">' + V.icon(ic) + ' ' + l + '</button>'; };
    return '<div class="st-ft"><b>' + V.esc(name) + '</b><p>' + V.esc(V.fmtAgo(x.at)) + (x.from ? ' · ' + V.esc(x.from) : '') + ' · ' +
      (x.ok ? V.icon('check', 'ok') + ' ' + V.t('It has worked since.') : !x.here ? V.t('It isn’t here any more.') : V.esc(WHY.hasOwnProperty(x.why) ? WHY[x.why] : WHY.play)) + (x.told && !x.ok && !x.reports ? ' ' + V.t('The admin has been told.') : '') + '</p>' +
      '<div class="btn-row">' + (!x.here ? '' : cu ? b('guide', 'clock', V.t('Programme guide')) : b('play', 'play', x.ok ? V.t('Play') : V.t('Try again'))) +
      (x.here && copies && !x.ok && V.sourcesDialog ? b('copy', 'stack', V.t('Another copy')) : '') +
      (x.reports ? '<a class="btn sm" href="' + reportsOf(x.k) + '">' + V.icon('info') + ' ' + V.t('See the reports') + '</a>' : x.ok || x.told || V.canManage() ? '' : b('tell', 'send', V.t('Tell the admin'))) + '</div></div>';
  };
  var failedDraw = function (el, list) {
    var row = el.parentNode, at = document.activeElement, was = at && el.contains(at) ? at.getAttribute('data-fi') : null, alone = el.getAttribute('data-failed') === 'alone';
    if (row) row.hidden = !list.length && !alone;
    el.innerHTML = list.length ? (alone ? '' : '<h3>' + V.t('Didn’t play lately') + '</h3>') + list.map(failedHtml).join('') : alone ? '<p class="dim">' + V.t('Everything has played lately.') + '</p>' : '';
    if (was !== null) { var f = V.$('[data-fi="' + was + '"]', el) || V.$('button, a', el); if (f) f.focus(); }
  };
  /** Settings → Help, and its search (alone: found by it): what didn't play lately, filled in where the page has a place for it. Asked for then, and only then. */
  V.failedFill = function (box, alone) {
    var el = V.$('[data-failed]', box), pid = S.profile && S.profile.id;
    if (!el) return;
    if (alone) el.setAttribute('data-failed', 'alone');
    if (last && last.pid === pid) failedDraw(el, last.list); else if (!alone && el.parentNode) el.parentNode.hidden = true;
    V.api('/api/me/failed').then(function (r) {
      if (!S.profile || S.profile.id !== pid) return;
      last = { pid: pid, list: (r && r.list) || [] };
      if (!document.body.contains(el)) return;
      failedDraw(el, last.list);
    }).catch(function () {}); // (nothing to say about it: the rest of Help is there)
    el.onclick = function (e) {
      var b = e.target.closest('[data-fa]'), x = b && last && last.list[+b.getAttribute('data-fi')], a = b && b.getAttribute('data-fa');
      if (!x) return;
      if (a === 'guide') { V.router.go('#/channel/' + encodeURIComponent(x.k)); return; }
      if (a === 'tell') {
        V.reportProblem(null, { it: { k: x.k, sk: x.sk, t: x.t, n: x.n }, name: V.$('b', b.closest('.st-ft')).textContent, failed: true, sent: function () { x.told = true; if (document.body.contains(el)) failedDraw(el, last.list); } });
        return;
      }
      // (An episode is known here once its series has been opened.)
      b.disabled = true;
      V.entryOf(x.k, x.sk).then(function (it) {
        b.disabled = false;
        if (!it) { if (x.sk && V.entry(x.sk)) V.router.go('#/title/' + encodeURIComponent(x.sk)); else V.toast(V.t('It isn’t here any more.'), { error: true }); return; }
        if (a === 'copy') V.sourcesDialog(it); else V.play(it);
      });
    };
  };

  // Who looks after the server: from a title's or channel's menu to what was reported about it not playing, only when
  // there's something. (Asked when the menu is opened; the line comes last, so nothing moves under a finger.)
  var menuOf = V.itemMenu;
  V.itemMenu = function (anchor, it) {
    var was = V.$('.popmenu');
    menuOf.apply(this, arguments);
    var m = V.$('.popmenu'), k = it && V.canManage() && !/^rec:/.test(it.k) ? it.t === 'catchup' ? it.catchupOf : it.k : '';
    if (!m || m === was || !k) return;
    V.api('/api/admin/errors/about?k=' + encodeURIComponent(k)).then(function (r) {
      if (!r || !r.n || !document.body.contains(m)) return;
      var b = document.createElement('button'), top = m.offsetTop, low = top + m.offsetHeight;
      b.className = 'pm-i'; b.setAttribute('role', 'menuitem');
      b.innerHTML = V.icon('info') + '<span>' + V.t('Why didn’t this play?') + '</span><small>' + V.esc(V.tn(r.n, '{n} report', '{n} reports') + ' · ' + V.fmtAgo(r.last)) + '</small>';
      b.onclick = function (e) { e.stopPropagation(); V.closeMenus(); V.router.go(reportsOf(k)); };
      m.appendChild(b);
      // (Down to the edge of the screen, or standing on what it was opened from: up by what it has grown.)
      var grew = m.offsetHeight - (low - top);
      if (grew > 0 && (low + grew > window.innerHeight - 8 || (anchor && anchor.getBoundingClientRect && anchor.getBoundingClientRect().top >= low))) m.style.top = Math.max(8, top - grew) + 'px';
      if (m.offsetLeft + m.offsetWidth > window.innerWidth - 8) m.style.left = Math.max(8, window.innerWidth - m.offsetWidth - 8) + 'px';
    }).catch(function () {});
  };

  var prev = V.playerMenuExtras;
  V.playerMenuExtras = function (p, main, pages) {
    if (prev) prev(p, main, pages);
    if (p.it) main.push({ label: V.t('Report a problem'), value: '', fn: function () { V.reportProblem(p); } });
    if (p.it && S.profile && S.profile.admin && (p.it.t === 'movie' || p.it.t === 'episode')) {
      main.push({ label: V.t('Plays something else'), value: '', fn: function () {
        var it = p.it;
        V.hideCopy({ k: it.k, sk: it.sk, alt: p.alt, t: it.t, name: nameOf(it), copies: 1 + (it.a || []).length }).then(function (ok) {
          if (!ok || p.it !== it) return;
          // Another copy plays from here; with none, the player closes.
          if (it.a && it.a.length) p.load(it, { startAt: p.vod ? p._seekFrom() : 0 });
          else V.closePlayer();
        });
      } });
    }
  };
})();
