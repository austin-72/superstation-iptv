/* Home → "Right now": a small panel inside the big banner (or on its own when there's no banner) with what's
   happening in the household this minute — who else is watching, a watch party you're invited to, a new message,
   your next reminder and a couple of channels. Each part is only there when it has something to say; with nothing
   but channels it's just those; with no channels either there's no panel. It folds away to one line (remembered on
   this device), a profile can leave it out in Customise, and the admin can switch it off for everyone
   (Admin → Playback → What's switched on). */
'use strict';

V.rightNow = (function () {
  var soc = null, socAt = 0, fetching = null;
  var FOLD = 'home.rnFold';
  // Folded or open is remembered on each device. Until someone chooses: open where it sits beside the banner's title,
  // folded to its one line where it sits under it (a phone), so the rows below aren't pushed down the screen.
  var NARROW = '(max-width: 899px)';
  var folded = function () {
    var v = V.ls.get(FOLD, null);
    if (v == null) return !!(typeof window !== 'undefined' && window.matchMedia && window.matchMedia(NARROW).matches);
    return !!v;
  };
  var wanted = function () { return !V.areaOff('rightnow') && (S.data.home.hidden || []).indexOf('rightnow') < 0; };
  var guest = function () { return !!(S.profile && S.profile.guest); };

  function social(force) {
    if (!force && soc && Date.now() - socAt < 20e3) return Promise.resolve(soc);
    if (fetching) return fetching;
    fetching = V.api('/api/social').then(function (s) {
      fetching = null; soc = s; socAt = Date.now();
      S.socialCache = s; S.unread = s.unread; if (V.updateUnread) V.updateUnread();
      if (V.noteSent) V.noteSent(s.sent);
      return s;
    }, function (e) { fetching = null; throw e; });
    return fetching;
  }

  /** "in 40 min", "at 8:00 PM", "tomorrow at 8:00 PM". */
  function when(ms) {
    var d = ms - Date.now();
    if (d < 60e3) return V.t('now');
    if (d < 90 * 60e3) return V.t('in {max} min', { max: Math.max(1, Math.round(d / 60e3)) });
    var day = V.fmtDay(ms);
    return (day === V.t('Today') ? '' : day === V.t('Tomorrow') ? V.t('tomorrow') + ' ' : day + ' ') + V.t('at {ms}', { ms: V.fmtClock(ms) });
  }
  function titleOf(it, x) {
    // (An episode of a series this device hasn't opened yet: the server said which series and episode.)
    if (!it && x && x.sk) return { n: (V.entry(x.sk) || {}).n || x.n, sub: (x.s != null ? 'S' + x.s + ':E' + x.e : '') + (x.et ? ' · ' + x.et : '') };
    if (!it) return { n: x ? x.n : '', sub: '' };
    if (it.t === 'episode') return { n: (V.showOf(it) || {}).n || it.n, sub: V.epLabel(it) + (it.et ? ' · ' + it.et : '') };
    if (it.t === 'live' || it.t === 'radio') { var nn = V.epg.nowNext(it); return { n: it.n, sub: nn.now && !nn.now.ph ? nn.now.t : '' }; } // (a placeholder block isn't a programme)
    return { n: it.n, sub: it.y ? String(it.y) : '' };
  }

  /** The parts with something in them, in the order they matter: { id, html, sum }. */
  /** How many channels are yours: favourites, and ones watched. */
  function mineFirst() { return (S.data.favs || []).map(V.entry).concat(V.recentChannels()).filter(function (c) { return c && c.t === 'live'; }).length; }
  /** The channels "On now" shows: your channels first (favourites, then the ones watched lately), then the first with a guide. */
  function nowChannels(want) {
    var got = {}, chans = [];
    // (Off the air just now: not among what's on. 3.2.0)
    var off = function (c) { var n = V.offAir && V.epg.any && V.epg.any() ? V.epg.nowNext(c).now : null; return !!(n && !n.ph && V.offAir(n.t)); };
    var take = function (c) { if (c && c.t === 'live' && !got[c.k] && chans.length < want && !off(c)) { got[c.k] = 1; chans.push(c); } };
    (S.data.favs || []).map(V.entry).forEach(take);
    V.recentChannels().forEach(take);
    // (None of yours, or not enough: the channels people know, best first, where the app knows which those are.)
    if (chans.length < want && V.liveNow && V.epg.any && V.epg.any()) try { ((V.liveNow() || {}).known || []).slice(0, 40).forEach(function (x) { take(x.c); }); } catch (e) { console.error(e); }
    // (Channels without listings skipped cheaply first: when none has listings, looked never reached 60 and every
    // channel's placeholder blocks were made, each minute.)
    for (var i = 0, looked = V.epg.any && !V.epg.any() ? 60 : 0; chans.length < want && i < S.live.length && looked < 60; i++) { if (V.epg.has && !V.epg.has(S.live[i])) continue; var nw = V.epg.nowNext(S.live[i]).now; if (nw && !nw.ph) { looked++; take(S.live[i]); } }
    for (var j = 0; chans.length < want && j < S.live.length; j++) take(S.live[j]);
    return chans;
  }
  function parts(s, strip) {
    var out = [], now = Date.now(), me = S.profile.id;
    var name = function (pid) { var p = (s.profiles || []).filter(function (x) { return x.id === pid; })[0]; return p ? p.name : V.t('Someone'); };
    var av = function (pid) { var p = (s.profiles || []).filter(function (x) { return x.id === pid; })[0]; return V.avatar(p ? p.avatar : 0, 'sm'); };

    // (Asked to join a party: said once, by the invitation, not also as "Alex is watching".)
    var asked = guest() || (S.settings && S.settings.allowParties === false) ? [] : (s.parties || []).filter(function (p) { return p.host !== me && (p.members || []).indexOf(me) < 0; });
    // 1. Who else is watching (each profile decides whether others see this: Settings → Privacy)
    var seen = {};
    var pres = guest() ? [] : (s.presence || []).filter(function (x) { if (seen[x.pid] || asked.some(function (p) { return p.host === x.pid && p.k === x.k; }) || !(V.entry(x.k) || (x.sk && V.entry(x.sk)))) return false; seen[x.pid] = 1; return true; });
    // (In Home's row — 3.2.0 — each of them is a tile like the channels', pressed to watch it too. As one with two lines of
    // buttons it was twice as high as the rest, and so was the whole row; on a TV half of "Use as remote" was cut off.)
    if (pres.length && strip) {
      out.push({ id: 'who', sum: '', tiles: true, html: pres.slice(0, 4).map(function (x) {
        var t = titleOf(V.entry(x.k), x), who = V.esc(name(x.pid)), sub = [who + ' ' + V.t('is watching'), x.tv ? V.t('on the TV') : '', x.sk ? V.esc(t.sub) : ''].filter(Boolean).join(' · ');
        // (3.2.0: pressed, what can be done about it: with them, on one's own, or as their remote. It started the same film
        // from its beginning, by itself, beside theirs.)
        return '<div class="rn-ch rn-pt"><button class="rn-row" data-rn-who="' + V.esc(x.pid) + '" data-k="' + V.esc(x.k) + '"' + (x.sk ? ' data-rn-sk="' + V.esc(x.sk) + '"' : '') + (x.tv ? ' data-tv="1"' : '') + ' aria-haspopup="menu" aria-label="' + V.esc(t.n) + ' (' + sub + ')"><span class="rn-av">' + av(x.pid) + '<i class="rn-dot" aria-hidden="true"></i></span><span class="rn-tx"><b>' + V.esc(t.n) + '</b><small>' + sub + '</small></span></button></div>';
      }).join('') });
    } else if (pres.length) {
      out.push({ id: 'who', sum: pres.length === 1 ? name(pres[0].pid) + ' ' + V.t('is watching') : V.t('{count} people are watching', { count: pres.length }), html: pres.slice(0, 3).map(function (x, i) {
        var it = V.entry(x.k), t = titleOf(it, x), who = name(x.pid), play = 'data-rn-play="' + V.esc(x.k) + '"' + (x.sk ? ' data-rn-sk="' + V.esc(x.sk) + '"' : '');
        var sub = [t.sub, x.tv ? V.t('on the TV') : ''].filter(Boolean).join(' · ');
        return '<div class="rn-row"><span class="rn-av">' + av(x.pid) + '<i class="rn-dot" aria-hidden="true"></i></span><span class="rn-tx"><b>' + V.esc(who) + ' ' + V.t('is watching') + ' ' + V.esc(t.n) + '</b>' + (sub ? '<small>' + V.esc(sub) + '</small>' : '') + '</span>' +
          (i ? '<button class="icon-btn sm" ' + play + ' aria-label="' + V.t('Watch {n} too', { n: V.esc(t.n) }) + '">' + V.icon('play') + '</button>' : '') + '</div>' +
          (i ? '' : '<div class="rn-acts"><button class="btn sm primary" ' + play + '>' + V.icon('play') + ' ' + V.t('Watch it too') + '</button><a class="btn sm" href="#/remote">' + V.icon('remote') + ' ' + V.t('Use as remote') + '</a></div>');
      }).join('') });
    }

    // 2. A watch party you're invited to and haven't joined
    var inv = asked;
    if (inv.length) {
      var p0 = inv[0];
      out.push({ id: 'party', sum: V.t('a watch party'), html: '<div class="rn-row">' + V.icon('party', 'rn-i') + '<span class="rn-tx"><b>' + V.t('{name} started a watch party', { name: V.esc(name(p0.host)) }) + '</b><small>' + V.esc(p0.n || '') + '</small></span><button class="btn sm primary" data-rn-party="' + V.esc(p0.id) + '">' + V.t('Join') + '</button></div>' });
    }

    // 3. A message you haven't read
    if (!guest() && !V.areaOff('messages')) {
      // (An invitation that still stands is said just before this one.)
      var unread = (s.conversations || []).filter(function (c) { return c.unread > 0 && c.last && c.last.from !== me && !(c.last.party && c.unread === 1 && asked.some(function (p) { return p.id === c.last.party; })); });
      if (unread.length) {
        var c0 = unread[0], m = c0.last, n = unread.reduce(function (a, c) { return a + c.unread; }, 0);
        var text = (V.msgText ? V.msgText(m) : m.text) || (m.item ? V.t('Sent you {n}', { n: m.item.n }) : m.party ? V.t('Invited you to a watch party') : V.t('New message'));
        // (A title somebody sent: its picture and name, a press from Play. 3.2.0)
        var mi = n === 1 && m.item && !m.party ? V.entry(m.item.k) || (m.item.sk && V.entry(m.item.sk)) : null;
        if (mi) out.push({ id: 'msg', sum: V.t('1 new message'), html: '<div class="rn-row rn-sent"><span class="rn-pic">' + V.art(mi.i || m.item.i, m.item.n, 'art') + '</span><a class="rn-tx" href="#/messages/' + encodeURIComponent(c0.id) + '"><small>' + V.t('{name} sent you', { name: V.esc(name(m.from)) }) + '</small><b>' + V.esc(m.item.n) + '</b>' + (m.text ? '<small>' + V.esc(m.text) + '</small>' : '') + '</a><button class="btn sm primary" data-rn-play="' + V.esc(m.item.k) + '"' + (m.item.sk ? ' data-rn-sk="' + V.esc(m.item.sk) + '"' : '') + '>' + V.icon('play') + ' ' + V.t('Play') + '</button></div>' });
        else out.push({ id: 'msg', sum: n === 1 ? V.t('1 new message') : V.t('{n} new messages', { n: n }), html: '<div class="rn-row">' + V.icon('chat', 'rn-i') + '<span class="rn-tx"><b>' + (n > 1 ? V.t('{n} new messages', { n: n }) : V.t('New message from {name}', { name: V.esc(name(m.from)) })) + '</b><small>' + V.esc((n > 1 ? name(m.from) + ': ' : c0.id === 'all' ? V.t('To everyone:') + ' ' : '') + text) + '</small></span><a class="btn sm" href="#/messages/' + encodeURIComponent(c0.id) + '">' + V.t('Reply') + '</a></div>' });
      }
    }

    // 4. Your next reminder
    var rems = (S.data.reminders || []).filter(function (r) { return r.e > now && V.entry(r.k); }).sort(function (a, b) { return a.s - b.s; });
    if (rems.length) {
      var r0 = rems[0], ch = V.entry(r0.k), on = r0.s <= now + 60e3, more = rems.length - 1;
      var sub = ch.n + (more ? ' ' + V.t('· {more} more later', { more: more }) : '');
      out.push({ id: 'rem', sum: rems.length === 1 ? V.t('1 reminder') : V.t('{count} reminders', { count: rems.length }), html: on ?
        '<div class="rn-row">' + V.icon('bellf', 'rn-i warn') + '<span class="rn-tx"><b>' + V.t('{t} is on now', { t: V.esc(r0.t) }) + '</b><small>' + V.esc(sub) + '</small></span><button class="btn sm primary" data-rn-play="' + V.esc(ch.k) + '">' + V.t('Watch') + '</button></div>' :
        '<a class="rn-row rn-link" href="#/onlater">' + V.icon('bellf', 'rn-i warn') + '<span class="rn-tx"><b>' + V.t('{t} starts {when}', { t: V.esc(r0.t), when: V.esc(when(r0.s)) }) + '</b><small>' + V.esc(sub) + '</small></span></a>' });
    }

    // 4b. What was recorded in the last days and hasn't been seen (3.2.0): where it is.
    var made = V.dvr && V.dvr.fresh ? V.dvr.fresh() : [];
    if (made.length) out.push({ id: 'made', sum: V.tn(made.length, '{n} new recording', '{n} new recordings'), html: '<a class="rn-row rn-link" href="#/recordings">' + V.icon('rec', 'rn-i warn') + '<span class="rn-tx"><b>' + V.esc(made.length === 1 ? V.t('Recorded: {t}', { t: made[0].t }) : V.tn(made.length, '{n} new recording', '{n} new recordings')) + '</b><small>' + V.esc(made.length === 1 ? [made[0].st, made[0].ch].filter(Boolean).join(' · ') : made.map(function (r) { return r.t; }).filter(function (t, i, l) { return l.indexOf(t) === i; }).slice(0, 4).join(', ')) + '</small></span></a>' });

    // 5. On now: your channels first (favourites, then the ones watched lately), then the first with a guide
    if (S.live.length) {
      var chans = nowChannels(strip ? 8 : out.length ? 2 : 3); // (three when they're all there is to show; a row on Home: eight)
      if (chans.length) {
        out.push({ id: 'now', sum: '', html: (strip ? '' : '<div class="rn-h"><h3>' + V.t('On now') + '</h3><a href="#/guide">' + V.t('Guide') + '</a></div>') + chans.map(function (c) {
          var nn = V.epg.nowNext(c); if (nn.now && nn.now.ph) nn = { now: null, next: null }; var soon = V.soonOn ? V.soonOn(nn) : null; if (soon) nn = { now: soon, next: null }; var left = soon ? when(soon.s) : nn.now ? V.fmtLeft((nn.now.e - now) / 1000) : '';
          // (In the row: how far through the programme is, as a bar.)
          var pct = nn.now && nn.now.e > nn.now.s ? Math.max(0, Math.min(100, Math.round((now - nn.now.s) / (nn.now.e - nn.now.s) * 100))) : 0;
          return '<button class="rn-row rn-ch" data-rn-play="' + V.esc(c.k) + '"><span class="rn-logo">' + (c.i ? '<img src="' + V.esc(c.i) + '" alt="" loading="lazy" referrerpolicy="no-referrer" data-fallback="' + V.esc(V.initials(c.n)) + '">' : V.icon('tv')) + '</span><span class="rn-tx"><b>' + V.esc(nn.now ? nn.now.t : c.n) + '</b><small>' + V.esc(nn.now ? c.n : c.g || '') + '</small></span>' + (left ? '<span class="rn-left">' + V.esc(left) + '</span>' : '') + (strip && pct ? '<span class="rn-pg"><i style="width:' + pct + '%"></i></span>' : '') + '</button>';
        }).join('') + (strip ? '<a class="rn-row rn-guide" href="#/guide">' + V.icon('clock', 'rn-i') + '<span class="rn-tx"><b>' + V.t('Full guide') + '</b><small>' + V.t('Everything on now and later') + '</small></span>' + V.icon('next') + '</a>' : '') });
      }
    }
    return out;
  }

  function draw(el, s) {
    var strip = el.classList.contains('rn-strip');
    var ps = parts(s, strip);
    if (!ps.length) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    var sums = ps.map(function (p) { return p.sum; }).filter(Boolean);
    var isFolded = !strip && folded();
    el.classList.toggle('rn-folded', isFolded);
    if (isFolded) {
      el.innerHTML = '<button class="rn-pill" data-rn-fold="0" aria-expanded="false">' + (sums.length ? '<i class="rn-dot" aria-hidden="true"></i>' : '') + '<span>' + V.esc(sums.length ? sums.join(' · ') : V.t('Right now')) + '</span>' + V.icon('next', 'rn-chev down') + '</button>';
      return;
    }
    // (Redrawn each minute: keep the keyboard's place.)
    var had = document.activeElement && el.contains(document.activeElement) ? (document.activeElement.getAttribute('data-rn-play') || document.activeElement.getAttribute('href') || '') : null;
    // (A row on Home — 2.9 — has no folding: it's one row like the others, its parts side by side.)
    // (3.2.0: nothing new: left as it is. And moved along as far as it was: each minute the row went back to its first tile,
    // and what had the focus was off the screen.)
    var was = V.$('.rn-secs', el), along = was ? was.scrollLeft : 0, html = (strip ? '<div class="row-h"><h2>' + V.t('Right now') + '</h2></div>' : '<div class="rn-top"><h2>' + V.t('Right now') + '</h2><button class="icon-btn sm" data-rn-fold="1" aria-expanded="true" aria-label="' + V.t('Fold Right now away') + '">' + V.icon('next', 'rn-chev up') + '</button></div>') +
      '<div class="rn-secs">' + ps.map(function (p) { return '<section class="rn-sec rn-' + p.id + (p.tiles ? ' rn-now' : '') + '">' + p.html + '</section>'; }).join('') + '</div>';
    if (was && el._html === html) return;
    el._html = html; el.innerHTML = html;
    if (along) V.$('.rn-secs', el).scrollLeft = along;
    if (had) { var again = V.$$('[data-rn-play], a[href]', el).filter(function (x) { return (x.getAttribute('data-rn-play') || x.getAttribute('href')) === had; })[0]; if (again) again.focus({ preventScroll: true }); else if (V.tvMode && V.focusNear) V.focusNear(); }
  }

  /** Fills the panel (an <aside class="rn">) and keeps it current until the page changes. */
  function mount(el) {
    if (!el) return;
    var alive = true, timer = null, n = 0;
    var show = function (force) { social(force).then(function (s) { if (alive && document.documentElement.contains(el)) draw(el, s); }).catch(function () { if (alive && !soc) draw(el, { profiles: [], presence: [], conversations: [], parties: [] }); }); };
    el.addEventListener('click', function (e) {
      var b;
      if ((b = e.target.closest('[data-rn-fold]'))) { V.ls.set(FOLD, b.dataset.rnFold === '1' ? 1 : 0); draw(el, soc || {}); var f = V.$('[data-rn-fold]', el); if (f) f.focus(); return; }
      if ((b = e.target.closest('[data-rn-party]'))) { V.party.join(b.dataset.rnParty); return; }
      if ((b = e.target.closest('[data-rn-who]'))) { V.whoMenu(b, { pid: b.getAttribute('data-rn-who'), k: b.dataset.k, sk: b.dataset.rnSk, tv: !!b.dataset.tv }); return; }
      if ((b = e.target.closest('[data-rn-play]'))) V.watchToo(b.dataset.rnPlay, b.dataset.rnSk);
    });
    // (OK held on a TV, the right button of a mouse, a finger held: a channel's options, as on any other channel. 3.2.0)
    el.addEventListener('contextmenu', function (e) { var b = e.target.closest('[data-rn-play]'), it = b && V.entry(b.getAttribute('data-rn-play')); if (it) { e.preventDefault(); V.itemMenu(b, it); } });
    var offs = ['message', 'read', 'unsend'].map(function (ev) { return V.on(ev, V.debounce(function () { show(true); }, 600)); });
    offs.push(V.on('party', V.debounce(function () { show(false); }, 2000))); // (a party says something every few seconds: no more than one look in twenty)
    offs.push(V.on('who', V.debounce(function () { if (!document.hidden) show(true); }, 2500)));
    offs.push(V.on('epg', function () { if (soc && !document.hidden) draw(el, soc); }), V.on('reminders', function () { if (soc) draw(el, soc); }), V.on('dvr-state', function () { if (soc) draw(el, soc); }));
    // The minutes move on by themselves; who's watching is asked again every other minute (it's announced — 'who' — but
    // a page that was asleep then has missed it).
    timer = setInterval(function () { if (document.hidden) return; n++; if (n % 2 === 0) show(true); else if (soc) draw(el, soc); }, 60e3);
    var prev = V.pageCleanup;
    V.pageCleanup = function () { alive = false; clearInterval(timer); offs.forEach(function (off) { off(); }); if (prev) prev(); };
    // (What was known a moment ago, straight away; at the start, your channels meanwhile: the row came in under Continue
    // watching a second or two later, and pushed the rest of the page down.)
    if (soc) draw(el, soc);
    else if (el.classList.contains('rn-strip') && (mineFirst() >= 3 || (V.epg.any && V.epg.any()))) draw(el, { profiles: [], presence: [], conversations: [], parties: [] });
    show(false);
  }

  /** What somebody else is watching, played here too. */
  V.watchToo = function (k, sk) {
    var it = V.entry(k), show = sk ? V.entry(sk) : null;
    if (it) V.play(it);
    else if (show) V.loadEpisodes(show).then(function () { var ep = V.entry(k); if (ep) V.play(ep); else V.router.go(V.hrefOf(show)); }).catch(V.fail);
  };
  /** Somebody who's watching: with them, the same on one's own, its page, or as the remote for their screen. x: { pid, k, sk, tv } */
  V.whoMenu = function (b, x) {
    var p = ((soc && soc.profiles) || (S.socialCache && S.socialCache.profiles) || []).filter(function (y) { return y.id === x.pid; })[0], name = p ? p.name : V.t('Someone'), it = V.entry(x.k) || (x.sk && V.entry(x.sk));
    V.menu(b, [{ header: name + (it ? ' · ' + (it.t === 'episode' ? (V.showOf(it) || {}).n || it.n : it.n) : '') },
      S.settings.allowParties !== false && V.party ? { label: V.t('Watch together with {name}', { name: name }), icon: 'party', fn: function () { V.party.withThem(x.pid); } } : null,
      { label: V.t('Watch it on your own'), icon: 'play', fn: function () { V.watchToo(x.k, x.sk); } },
      it && it.t !== 'live' && it.t !== 'radio' ? { label: V.t('Details'), icon: 'info', fn: function () { V.router.go(V.hrefOf(it)); } } : null,
      { label: V.t('Send {name} a message', { name: name }), icon: 'chat', area: 'messages', fn: function () { V.router.go('#/messages/' + x.pid); } },
      x.tv && !V.tvMode ? { label: V.t('Use as remote'), icon: 'remote', fn: function () { V.router.go('#/remote'); } } : null], { align: 'left' });
  };

  return {
    wanted: wanted,
    /** The empty panel, for home.js to put in the banner (solo: there's no banner). */
    html: function (solo) { return wanted() ? '<aside class="rn' + (solo ? ' rn-solo' : '') + '" aria-label="' + V.t('Right now') + '" hidden></aside>' : ''; },
    /** Home's "Right now" row (2.9): the same parts, side by side, with up to eight channels and the guide. */
    strip: function () { return wanted() ? '<section class="rn rn-strip row" aria-label="' + V.t('Right now') + '" hidden></section>' : ''; },
    mount: mount,
    /** How many channels here are this profile's own: favourites, and ones it has watched. */
    mine: function () { return mineFirst(); },
    /** The channels Home's "Right now" row shows (home.js leaves them out of the "On now" row under it). */
    stripChannels: function () { return wanted() && S.live.length ? nowChannels(8) : []; },
    _parts: parts, // (tests)
  };
})();
