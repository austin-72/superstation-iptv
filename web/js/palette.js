/* The quick launcher (Ctrl+K / ⌘K, a remote button, a long press on Search, the profile menu, or the button on the
   Search page): type to jump to any page, admin tab or setting, switch profile, play a channel ("BBC One", "ch 101"),
   open a film or series, or do something ("Sleep timer 30 min", "Report a problem"). Recent picks come first;
   typos are forgiven. */
'use strict';
(function () {
  var MAX = 12;
  var RECENT = 'palette.recent';

  // ------------------------------------------------------------ matching
  function dist(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var prev2 = null, prev = [], cur, i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      var best = i;
      for (j = 1; j <= b.length; j++) {
        var cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
        var v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
        cur[j] = v;
        if (v < best) best = v;
      }
      if (best > max) return max + 1;
      prev2 = prev; prev = cur;
    }
    return prev[b.length];
  }
  /** How well `text` matches the query (0: not at all). Prefixes beat substrings beat near-misses. */
  function score(text, q) {
    var t = V.norm(text);
    if (!q) return 1;
    if (t.indexOf(q) === 0) return 100;
    var words = t.split(' ');
    var qw = q.split(' ');
    if (words.some(function (w) { return w.indexOf(q) === 0; })) return 85;
    if (qw.every(function (x) { return words.some(function (w) { return w.indexOf(x) === 0; }); })) return 75;
    if (t.indexOf(q) >= 0) return 60;
    // A typo or two: each word typed is close to the start of some word.
    var near = qw.every(function (x) {
      if (x.length < 3) return words.some(function (w) { return w.indexOf(x) === 0; });
      var max = x.length > 6 ? 2 : 1;
      return words.some(function (w) { return dist(x, w.slice(0, x.length), max) <= max || dist(x, w, max) <= max; });
    });
    if (near) return 40;
    // Initials ("pip" → "Picture-in-picture", "tm" → "TV mode").
    var ini = words.map(function (w) { return w.charAt(0); }).join(''), qq = q.replace(/ /g, '');
    return qq.length >= 2 && words.length > 1 && ini.indexOf(qq) === 0 ? 30 : 0;
  }

  // ------------------------------------------------------------ what can be found
  var setting = function (label, sel, kw) {
    return { id: 'set:' + label, label: label, hint: V.t('Setting'), icon: 'gear', kw: kw || '', run: function () { gotoSetting(sel); } };
  };
  function gotoSetting(sel) {
    if (typeof sel === 'function') return sel();
    var find = function () {
      var el = V.$(sel);
      if (!el) return false;
      if (V.settingsReveal && V.settingsReveal(el)) return false; // (its section opened: looked for again once it's drawn)
      var target = el.closest('label, .field, section') || el;
      target.scrollIntoView({ block: 'center' });
      target.classList.add('pal-flash');
      setTimeout(function () { target.classList.remove('pal-flash'); }, 1800);
      var f = el.matches && el.matches('input, select, textarea, button') ? el : V.$('input, select, button', target);
      if (f) f.focus({ preventScroll: true });
      return true;
    };
    if (document.body.dataset.page === 'settings' && find()) return;
    if (document.body.dataset.page !== 'settings') V.router.go('#/settings');
    var n = 0;
    (function again() { if (!find() && ++n < 20) setTimeout(again, 60); })();
  }
  var ADMIN_TABS = [['overview', V.t('Overview')], ['stats', V.t('Statistics')], ['lists', V.t('Lists')], ['guides', V.t('TV guides')], ['profiles', V.t('Profiles'), 'screen time bedtime kids age limit pin'], ['content', V.t('Languages & content')], ['categories', V.t('Categories')], ['playback', V.t('Playback')], ['network', V.t('Network & proxies')], ['recs', V.t('Recommendations')], ['brand', V.t('Brand')], ['security', V.t('Security'), 'password devices'], ['mychannels', V.t('My channels')], ['outputs', V.t('Other apps')], ['integrations', V.t('Integrations'), 'subtitles'], ['api', V.t('API & automations'), 'webhooks keys'], ['apps', V.t('Backups, updates & apps')]];
  // The kinds of thing in the catalogue, kept per catalogue (a new list, or more of it loaded): working it out walks
  // every item (~100k), and the launcher can be opened many times between catalogue changes.
  var typesFor = null, typesN = -1, typesSet = null;
  function catalogueTypes() {
    var items = S.items || [];
    if (typesSet && typesFor === items && typesN === items.length) return typesSet;
    var set = new Set();
    for (var i = 0; i < items.length; i++) set.add(items[i].t);
    typesFor = items; typesN = items.length; typesSet = set;
    return set;
  }
  function staticEntries() {
    var out = [];
    var page = function (id, label, href, icon, kw) { if (V.pageOff(id) || (id === 'queue' && V.areaOff('queue'))) return; out.push({ id: 'page:' + id, label: label, hint: V.t('Page'), icon: icon || 'next', kw: kw || '', run: function () { V.router.go(href); } }); };
    var types = catalogueTypes();
    page('home', V.t('Home'), '#/home', 'home');
    if (types.has('live')) { page('live', V.t('Live TV'), '#/live', 'tv', 'channels'); page('guide', V.t('TV guide'), '#/guide', 'clock', 'epg listings schedule'); page('favs', V.t('Favourite channels'), '#/live?g=__fav', 'heart'); page('multiview', V.t('Multiview'), '#/multiview', 'multi', 'several channels at once'); page('onlater', V.t('On later'), '#/onlater', 'clock'); }
    if (types.has('movie')) page('movies', V.t('Movies'), '#/movies', 'film', 'films');
    if (types.has('show')) page('series', V.t('Series'), '#/series', 'stack', 'tv shows');
    if (types.has('radio')) page('radio', V.t('Radio'), '#/radio', 'radio');
    page('mine', V.t('My List'), '#/mine', 'bookmark', 'watchlist');
    page('history', V.t('Watch history'), '#/mine/history', 'clock');
    page('queue', V.t('Your queue'), '#/mine/queue', 'list', 'play next up');
    page('wishlist', V.t('Wishlist'), '#/wishlist', 'star', 'wanted alerts not here yet');
    page('viewing', V.t('Your viewing'), '#/viewing', 'chart', 'stats statistics time watched');
    if (V.routes.review) page('review', V.t('Year in review'), '#/review', 'sparkle', 'yearly wrapped looking back');
    if (types.has('live')) page('follow', V.t('Teams you follow'), '#/follow', 'star', 'sport sports events football team competition');
    page('search', V.t('Search'), '#/search', 'search');
    if (V.areaOff('messages')) page('messages', V.t('New for you'), '#/messages/alerts', 'bell', 'alerts new episodes'); else page('messages', V.t('Messages'), '#/messages', 'chat', 'chat');
    page('downloads', V.t('Downloads'), '#/downloads', 'download', 'offline');
    if (V.dvr && V.dvr.visible()) page('recordings', V.t('Recordings'), '#/recordings', 'rec', 'dvr recorded record tv');
    page('remote', V.t('Use this as a remote'), '#/remote', 'remote', 'phone control tv');
    page('settings', V.t('Settings'), '#/settings', 'gear', 'preferences options');
    if (S.profile && S.profile.manager && !S.profile.admin && V.canManage()) page('manage', V.t('Manage'), '#/admin', 'shield', 'channels requests errors refresh lists');
    if (S.profile && S.profile.admin) {
      page('admin', V.t('Admin'), '#/admin', 'shield');
      var tabs = ADMIN_TABS.slice();
      (V.adminExtraTabs || []).forEach(function (t) { if (!tabs.some(function (x) { return x[0] === t[0]; })) tabs.push([t[0], t[1]]); });
      if (!tabs.some(function (x) { return x[0] === 'findguides'; })) tabs.push(['findguides', V.t('Find guides and logos'), 'epg missing logos iptv-org']);
      tabs.forEach(function (t) { out.push({ id: 'admin:' + t[0], label: V.t('Admin: {t}', { t: t[1] }), hint: V.t('Admin'), icon: 'shield', kw: t[2] || '', run: function () { V.router.go('#/admin/' + t[0]); } }); });
    }
    // Settings, one by one.
    out.push(setting(V.t('Subtitle style'), function () { V.subtitleStyleDialog(); }, 'captions size colour font'));
    out.push(setting(V.t('Theme'), '.themes .theme.on', 'colours look dark light'));
    out.push(setting(V.t('Text size'), '[data-pref-sel=uiScale]', 'font bigger zoom'));
    out.push(setting(V.t('TV mode'), '[data-pref-sel=tvMode]', 'remote big'));
    out.push(setting(V.t('Reduce motion'), '[data-pref=reduceMotion]', 'animations'));
    out.push(setting(V.t('Languages'), '[name=lmode]', 'language'));
    out.push(setting(V.t('Quality'), '[data-pref-sel=quality]', 'resolution 1080p 720p'));
    out.push(setting(V.t('Preferred audio language'), '[data-pref-sel=audioLang]', 'dub'));
    out.push(setting(V.t('Subtitle language'), '[data-pref-sel=subLang]', 'captions'));
    out.push(setting(V.t('Subtitles on automatically'), '[data-pref-sel=subsMode]', 'captions'));
    out.push(setting(V.t('Play the next episode automatically'), '[data-pref=autoplayNext]', 'autoplay'));
    out.push(setting(V.t('Skip intros automatically'), '[data-pref=autoSkipIntro]', 'credits'));
    out.push(setting(V.t('Are you still watching?'), '[data-pref=stillWatching]'));
    out.push(setting(V.t('Data saver'), '[data-pref-sel=dataSaver]', 'mobile data away from home'));
    out.push(setting(V.t('New episode notifications'), '[data-pref=newEpisodeAlerts]', 'alerts'));
    out.push(setting(V.t('Show others what I’m watching'), '[data-pref=presence]', 'privacy'));
    out.push(setting(V.t('Profile name'), '[data-name]', 'rename'));
    out.push(setting(V.t('Profile picture'), '[data-a=avatar]', 'avatar photo'));
    out.push(setting(V.t('Change PIN'), function () { V.changePin(); }, 'password lock'));
    out.push(setting(V.t('Device name'), '[data-devname]'));
    out.push(setting(V.t('Remote and keyboard buttons'), function () { V.router.go('#/settings?s=remote'); }, 'coloured red green yellow blue keys mapping'));
    out.push(setting(V.t('Sign in a TV'), function () { V.pairDialog(); }, 'pair code'));
    out.push(setting(V.t('Keyboard shortcuts'), function () { V.keyHelp('all'); }, 'keys help'));
    (V.themeList ? V.themeList() : []).forEach(function (t) { out.push({ id: 'theme:' + t.id, label: V.t('Theme: {name}', { name: V.t(t.name) }), hint: V.t('Look'), icon: 'sparkle', run: function () { V.setPref('theme', t.id); V.ls.set('theme', t.id); V.applyTheme(t.id); V.toast(V.t('Theme: {name}', { name: V.t(t.name) })); if (document.body.dataset.page === 'settings') V.router.refresh(); } }); });
    // Profiles.
    ((S.boot && S.boot.profiles) || []).forEach(function (p) {
      if (S.profile && p.id === S.profile.id) return;
      out.push({ id: 'prof:' + p.id, label: V.t('Switch to {name}', { name: p.name }), hint: V.t('Profile'), icon: 'user', kw: 'profile', run: function () { switchTo(p.id); } });
    });
    out.push({ id: 'act:switch', label: V.t('Switch profile'), hint: V.t('Profile'), icon: 'users', kw: 'who is watching', run: function () { V.leaveProfile(); } });
    if (S.profile && S.profile.hasPin) out.push({ id: 'act:lock', label: V.t('Lock profile'), hint: V.t('Profile'), icon: 'lock', run: function () { V.leaveProfile(true); } });
    // Actions.
    var act = function (id, label, fn, icon, kw) { out.push({ id: 'act:' + id, label: label, hint: V.t('Action'), icon: icon || 'play', kw: kw || '', run: fn }); };
    [15, 30, 45, 60, 90].forEach(function (m) { act('sleep' + m, V.t('Sleep timer {m} min', { m: m }), function () { V.setSleep(m); }, 'moon', 'stop after'); });
    if (V.sleepLeft && V.sleepLeft()) act('sleepoff', V.t('Turn off the sleep timer'), function () { V.setSleep(0); }, 'moon');
    var p = V.watch && V.watch.it && V.player && V.player.started ? V.player : null;
    if (p && p.it && p.it.t === 'live' && V.audioOnly) act('soundonly', p._aoActive ? V.t('Turn off sound only') : V.t('Turn on sound only'), function () { V.audioOnly.toggle(p); }, 'headphones', 'audio only listen picture off');
    ['subs', 'subsnext', 'audio', 'pip', 'info', 'last', 'playpause', 'whatson'].forEach(function (k) { if (V.actions && V.actions[k]) act(k, V.actions[k].label, V.actions[k].run, { subs: 'cc', subsnext: 'cc', audio: 'vol', pip: 'pip', info: 'info', last: 'back', playpause: 'play', whatson: 'tv' }[k], { info: 'stats details bitrate', last: 'previous channel', subs: 'captions' }[k]); });
    // Sound and subtitle timing (soundfx.js, subtiming.js), while something plays.
    if (p && p.setSoundFx && V.soundFx && V.soundFx.supported) {
      act('dialogue', V.pref('clearDialogue') ? V.t('Turn off clear dialogue') : V.t('Turn on clear dialogue'), function () { p.setSoundFx('clearDialogue', !V.pref('clearDialogue')); }, 'vol', 'voices speech louder');
      act('night', V.pref('nightMode') ? V.t('Turn off night mode') : V.t('Turn on night mode'), function () { p.setSoundFx('nightMode', !V.pref('nightMode')); }, 'moon', 'quiet loud explosions compress');
    }
    if (p && p.nudgeSubs && p.it && p.it.t !== 'radio') {
      act('subearlier', V.t('Subtitles earlier (0.1 s)'), function () { p.nudgeSubs(-0.1); }, 'cc', 'subtitle timing sync delay');
      act('sublater', V.t('Subtitles later (0.1 s)'), function () { p.nudgeSubs(0.1); }, 'cc', 'subtitle timing sync delay');
      act('subreset', V.t('Subtitle timing: reset'), function () { p.setSubDelay(0); }, 'cc', 'subtitles sync delay in sync');
    }
    act('fullscreen', V.t('Full screen'), function () { if (p) p.toggleFullscreen(); else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {}); }, 'fs');
    act('report', V.t('Report a problem'), reportProblem, 'help', 'bug broken not working error');
    act('customize', V.t('Customise the home page'), function () { V.router.go('#/home'); setTimeout(V.customizeHome, 200); }, 'sliders', 'rows');
    if (V.surprise) act('surprise', V.t('Surprise me'), function () { V.surprise(); }, 'sparkle', 'random');
    if (V.screenTime && V.screenTime.limited()) act('askmore', V.t('Ask for more time'), function () { V.screenTime.ask(); }, 'clock', 'screen time');
    return out;
  }
  function switchTo(id) {
    if (V.watch && V.watch.it) V.closePlayer();
    // The page's own clean-up too (multiview tiles would otherwise keep streaming behind "Who's watching?").
    if (V.pageCleanup) { try { V.pageCleanup(); } catch (e) {} V.pageCleanup = null; }
    V.rt.close();
    // As "Switch profile" does, then straight into the one picked (its PIN pad if it has one; cancelling it leaves
    // you on "Who's watching?").
    // (A setting changed just before is saved to this profile first, not to the one switched to.)
    V.flushPrefs().then(function () { return V.api('/api/profiles/leave', { body: {} }); }).catch(function () {}).then(function () {
      S.profile = null; S.data = null; S.items = []; S.recs = null; S.recsAt = 0; V._recsLoading = null; V._details = null; S.socialCache = null; S.recentShares = null; S.extra = new Map();
      V.epg.clear();
      return V.api('/api/boot').catch(function (e) { V.fail(e); return S.boot; }); // (as in V.leaveProfile: not a page with nothing behind it)
    }).then(function (b) { S.boot = b; V.showProfiles(); return V.selectProfile(id); }).catch(V.fail);
  }
  /** "Report a problem": a note to the admin (Admin → Error reports), with what's on screen. */
  function reportProblem() {
    // Something is playing: the player's own form (with what's wrong and how it played — problem.js).
    if (V.reportProblem && V.player && V.player.it) return V.reportProblem(V.player);
    V.dialog({
      title: V.t('Report a problem'),
      body: '<p class="dim">' + V.t('Tell the admin what went wrong. Details about this device and what’s playing are added.') + '</p><label class="field"><span>' + V.t('What happened?') + '</span><textarea class="input" rows="3" data-what maxlength="800" autofocus></textarea></label>',
      actions: [{ label: V.t('Cancel') }, { label: V.t('Send'), primary: true, fn: function (d) {
        var what = V.$('[data-what]', d).value.trim();
        if (!what) { V.toast(V.t('Write what happened first.'), { error: true }); return false; }
        var it = V.watch && V.watch.it;
        var sent = V.reportError && V.reportError('user', { message: V.t('Other —') + ' ' + what.slice(0, 120) }, { choice: 'other', choiceLabel: V.t('Other'), note: what.slice(0, 500), item: it ? { k: it.k, n: it.n, t: it.t } : undefined });
        if (!sent) { V.toast(V.t('You’ve sent several reports just now. Please try again in a few minutes.'), { error: true }); return false; }
        V.toast(V.t('Thanks for letting us know — your report has been sent.'));
      } }],
    });
  }
  /** Channels, films and series for a query (the instant search). */
  function mediaEntries(q, raw) {
    var out = [];
    var m = /^(?:ch(?:annel)?\.?\s*)?(\d{1,5})$/i.exec(raw.trim());
    if (m) {
      var n = +m[1];
      (S.live || []).concat(S.radio || []).filter(function (c) { return c.no === n || String(c.no) === m[1]; }).slice(0, 3).forEach(function (c) { out.push(chEntry(c, 120)); });
    }
    if (!V.search || q.length < 2) return out;
    var hits = V.search.find(raw.replace(/^ch(annel)?\.?\s+/i, ''), { types: ['live', 'radio', 'movie', 'show'], limit: 30 });
    var far = !hits.length && q.length > 3 && V.search.near ? 25 : 0; // (nothing by that name: the closest few, after everything else that fits)
    if (far) hits = V.search.near(raw, { types: ['live', 'radio', 'movie', 'show'], limit: 6 });
    hits.forEach(function (it, i) {
      var base = 58 - far - i * 1.5 + (V.norm(it.n) === q ? 45 : V.norm(it.n).indexOf(q) === 0 ? 20 : 0);
      out.push(it.t === 'live' || it.t === 'radio' ? chEntry(it, base + 2) : itemEntry(it, base));
    });
    return out;
  }
  var chEntry = function (c, s) { return { id: 'ch:' + c.k, label: c.n, hint: (c.t === 'radio' ? V.t('Radio') : V.t('Channel')) + (c.no ? ' ' + c.no : ''), icon: c.t === 'radio' ? 'radio' : 'tv', art: c.i, s: s, run: function () { V.play(c); } }; };
  var itemEntry = function (it, s) { return { id: 'item:' + it.k, label: it.n, hint: (it.t === 'show' ? V.t('Series') : V.t('Movie')) + (it.y ? ' · ' + it.y : ''), icon: it.t === 'show' ? 'stack' : 'film', art: it.i, s: s, run: function () { V.router.go(V.hrefOf(it)); } }; };
  /** An entry from its id (for recent picks). */
  function resolve(id, stat) {
    if (/^ch:/.test(id)) { var c = V.entry(id.slice(3)); return c ? chEntry(c, 0) : null; }
    if (/^item:/.test(id)) { var it = V.entry(id.slice(5)); return it ? itemEntry(it, 0) : null; }
    for (var i = 0; i < stat.length; i++) if (stat[i].id === id) return stat[i];
    return null;
  }
  var pagesAt = {};
  /** For the search page: pages and settings called what's typed ("movies", "subtitles"), at most three. */
  function pages(raw) {
    var q = V.norm(raw), out = [];
    if (q.length < 4 || !S.profile) return out;
    // (Kept for a minute: asked at every letter typed.)
    if (!pagesAt.l || pagesAt.pid !== S.profile.id || Date.now() - pagesAt.at > 60e3) pagesAt = { at: Date.now(), pid: S.profile.id, l: staticEntries().filter(function (e) { return /^(page|set|act):/.test(e.id) && e.id !== 'page:search'; }).map(function (e) { e.nl = V.norm(e.label); return e; }) };
    pagesAt.l.forEach(function (e) {
      var l = e.nl, s = l === q ? 3 : l.indexOf(q + ' ') === 0 || (l.indexOf(q) === 0 && q.length >= 5) || (/^page:/.test(e.id) && (' ' + l + ' ').indexOf(' ' + q + ' ') >= 0) ? 2 : q.length >= 5 && (' ' + V.norm(e.kw) + ' ').indexOf(' ' + q + ' ') >= 0 ? 1 : 0;
      if (s) out.push({ s: s, label: e.label, icon: e.icon, run: e.run });
    });
    return out.sort(function (a, b) { return b.s - a.s; }).slice(0, 3);
  }
  var recent = function () { var r = V.ls.get(RECENT, []); return Array.isArray(r) ? r : []; };
  var remember = function (id) { var r = recent().filter(function (x) { return x !== id; }); r.unshift(id); V.ls.set(RECENT, r.slice(0, 8)); };

  function results(raw, stat) {
    var q = V.norm(raw);
    var rec = recent();
    if (!q) {
      var list = rec.map(function (id) { return resolve(id, stat); }).filter(Boolean).map(function (e) { return Object.assign({}, e, { recent: true }); });
      var more = ['page:home', 'page:guide', 'page:live', 'page:search', 'page:mine', 'act:sleep30', 'page:settings', 'act:report'].map(function (id) { return resolve(id, stat); }).filter(function (e) { return e && !list.some(function (x) { return x.id === e.id; }); });
      return list.concat(more).slice(0, MAX);
    }
    var scored = [];
    stat.forEach(function (e) {
      var s = Math.max(score(e.label, q), e.kw ? score(e.kw, q) * 0.7 : 0, e.hint ? score(e.hint + ' ' + e.label, q) * 0.8 : 0);
      if (s > 0) scored.push(Object.assign({}, e, { s: s + (rec.indexOf(e.id) >= 0 ? 15 - rec.indexOf(e.id) : 0) }));
    });
    mediaEntries(q, raw).forEach(function (e) { if (rec.indexOf(e.id) >= 0) e.s += 15 - rec.indexOf(e.id); if (!scored.some(function (x) { return x.id === e.id; })) scored.push(e); });
    // Entries other modules add (teams and competitions to follow: follow.js). One that fetches emits 'palette-more'.
    (V.paletteExtra || []).forEach(function (fn) { try { (fn(q, raw) || []).forEach(function (e) { if (!scored.some(function (x) { return x.id === e.id; })) scored.push(e); }); } catch (er) {} });
    scored.sort(function (a, b) { return b.s - a.s; });
    return scored.slice(0, MAX);
  }

  // ------------------------------------------------------------ the launcher
  var openDlg = null;
  function open(initial) {
    if (!S.profile) return;
    if (openDlg) { var od = V.$('dialog.palette-dlg'); if (od && od._finish) od._finish(null); return; }
    var stat = staticEntries();
    var list = [], active = 0, chosen = null, offMore = null;
    openDlg = V.dialog({
      cls: 'palette-dlg',
      body: '<div class="pal-box"><span class="pal-i">' + V.icon('search') + '</span><input class="input pal-in" type="search" role="combobox" aria-expanded="true" aria-controls="pal-list" aria-autocomplete="list" aria-label="' + V.t('Go to a page, setting, channel or title, or do something') + '" placeholder="' + V.t('Go to, play or do…') + '" autocomplete="off" spellcheck="false" enterkeyhint="go"></div>' +
        '<div class="pal-list" id="pal-list" role="listbox" aria-label="' + V.t('Results') + '"></div><p class="pal-foot dim small">' + (V.tvMode ? V.t('OK opens · Back closes') : V.t('↑ ↓ to choose · Enter opens · Esc closes')) + '</p>',
      onOpen: function (d, finish) {
        d.setAttribute('aria-label', V.t('Quick launcher'));
        var input = V.$('.pal-in', d), box = V.$('.pal-list', d);
        if (initial) input.value = initial;
        var draw = function () {
          list = results(input.value, stat);
          if (active >= list.length) active = 0;
          box.innerHTML = list.length ? list.map(function (e, i) {
            return '<button type="button" class="pal-o' + (i === active ? ' on' : '') + '" role="option" id="pal-o' + i + '" aria-selected="' + (i === active) + '" data-i="' + i + '">' +
              (e.art ? '<span class="pal-art">' + V.art(e.art, e.label, 'art sm') + '</span>' : '<span class="pal-ic">' + V.icon(e.icon || 'next') + '</span>') +
              '<span class="pal-t truncate">' + V.esc(e.label) + '</span><span class="pal-h">' + (e.recent ? V.icon('clock', 'tiny') + ' ' : '') + V.esc(e.hint || '') + '</span></button>';
          }).join('') : '<p class="pal-none dim">' + V.t('Nothing matches “{value}”. Try fewer letters.', { value: V.esc(input.value.trim()) }) + '</p>';
          if (list.length) input.setAttribute('aria-activedescendant', 'pal-o' + active); else input.removeAttribute('aria-activedescendant');
        };
        var mark = function () {
          V.$$('.pal-o', box).forEach(function (b, i) { b.classList.toggle('on', i === active); b.setAttribute('aria-selected', i === active); });
          input.setAttribute('aria-activedescendant', 'pal-o' + active);
          var on = V.$('.pal-o.on', box); if (on) on.scrollIntoView({ block: 'nearest' });
        };
        var pick = function (i) { var e = list[i]; if (!e) return; chosen = e; finish(e.id); };
        draw();
        offMore = V.on('palette-more', function () { if (input.value.trim()) draw(); });
        input.addEventListener('input', function () { active = 0; draw(); });
        input.addEventListener('keydown', function (e) {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            // (On a TV the arrows move between the results themselves.)
            if (V.tvMode) { if (e.key === 'ArrowDown') { var f = V.$('.pal-o', box); if (f) { e.preventDefault(); e.stopPropagation(); f.focus(); } } return; }
            e.preventDefault(); e.stopPropagation();
            if (!list.length) return;
            active = (active + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
            mark();
          } else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); pick(active); }
        });
        box.addEventListener('click', function (e) { var b = e.target.closest('[data-i]'); if (b) pick(+b.dataset.i); });
        box.addEventListener('focusin', function (e) { var b = e.target.closest('[data-i]'); if (b && +b.dataset.i !== active) { active = +b.dataset.i; mark(); } });
        box.addEventListener('mousemove', function (e) { var b = e.target.closest('[data-i]'); if (b && +b.dataset.i !== active) { active = +b.dataset.i; mark(); } });
        // Typing while a result has the focus (a TV remote's number keys, a keyboard) goes into the box.
        d.addEventListener('keydown', function (e) {
          if (e.target === input || e.ctrlKey || e.metaKey || e.altKey) return;
          if (e.key && e.key.length === 1 && e.key !== ' ') { e.preventDefault(); input.focus(); input.value += e.key; active = 0; draw(); }
          else if (e.key === 'Backspace' && input.value) { e.preventDefault(); input.focus(); input.value = input.value.slice(0, -1); draw(); }
        });
        // TVs: start on the results (the on-screen keyboard only when asked for); elsewhere, type straight away.
        setTimeout(function () { if (V.tvMode && !initial) { var f = V.$('.pal-o', box); if (f) f.focus(); } else { input.focus(); } }, 40);
      },
    });
    openDlg.then(function (id) {
      openDlg = null;
      if (offMore) offMore();
      if (!id || !chosen) return;
      remember(id);
      // (After the launcher has gone, so focus and Back behave as if the thing had been picked directly.)
      setTimeout(function () { try { chosen.run(); } catch (e) { V.fail(e); } }, 30);
    });
  }
  V.palette = { pages: pages, report: reportProblem, open: open, score: score, entries: staticEntries, results: results };

  // ------------------------------------------------------------ ways in
  // Ctrl+K / ⌘K anywhere (also in a text box: browsers would otherwise jump to their own search bar).
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'k' || e.key === 'K' || e.keyCode === 75)) {
      if (!S.profile || !V.$('#profiles').hidden) return;
      e.preventDefault(); e.stopPropagation();
      open();
    }
  }, true);
  // A long press on the Search button: OK held on a remote, a finger held on a phone.
  var held = null;
  document.addEventListener('keydown', function (e) {
    // (Still holding OK after the launcher opened: the key repeats into it — on its first result, or its box — and
    // would pick that straight away. Those repeats are ignored; a fresh press is not, in case the letting go was never
    // heard.)
    if (held === 'done' && e.key === 'Enter') { if (e.repeat) { e.preventDefault(); e.stopPropagation(); return; } held = null; }
    var a = e.target && e.target.closest && e.target.closest('#topbar [data-nav=search]');
    if (!a || e.key !== 'Enter') return;
    e.preventDefault(); e.stopPropagation();
    if (e.repeat || held) return;
    held = setTimeout(function () { held = 'done'; open(); }, 600);
  }, true);
  document.addEventListener('keyup', function (e) {
    // (OK let go once the launcher is open: focus is in it by then, not on Search, so this is where it's heard.)
    if (held === 'done' && e.key === 'Enter') { held = null; return; }
    var a = e.target && e.target.closest && e.target.closest('#topbar [data-nav=search]');
    if (!a || e.key !== 'Enter' || !held) return;
    if (held !== 'done') { clearTimeout(held); V.router.go('#/search'); }
    held = null;
  }, true);
  var touchT = null, touchFired = false;
  document.addEventListener('touchstart', function (e) {
    var a = e.target.closest && e.target.closest('[data-nav=search]');
    if (!a) return;
    touchFired = false;
    touchT = setTimeout(function () { touchFired = true; if (navigator.vibrate) navigator.vibrate(15); open(); }, 550);
  }, { passive: true });
  document.addEventListener('touchend', function () { clearTimeout(touchT); }, { passive: true });
  document.addEventListener('touchmove', function () { clearTimeout(touchT); }, { passive: true });
  document.addEventListener('click', function (e) { if (touchFired && e.target.closest && e.target.closest('[data-nav=search]')) { touchFired = false; e.preventDefault(); e.stopPropagation(); } }, true);
  // (A long press fires contextmenu too, on Android before the 550 ms timer: that timer is cancelled, or it would open()
  // again and close the launcher this just opened.)
  document.addEventListener('contextmenu', function (e) { if (e.target.closest && e.target.closest('[data-nav=search]')) { e.preventDefault(); clearTimeout(touchT); if (!touchFired) open(); } });
  // A button on the Search page (phones, tablets, TVs).
  var origSearch = V.routes.search;
  V.routes.search = function (view, r) {
    origSearch(view, r);
    var form = V.$('.search-box', view);
    if (!form) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn sm pal-launch';
    b.innerHTML = V.icon('sparkle') + '<span>' + V.t('Quick launcher') + '</span>';
    b.setAttribute('aria-label', V.t('Quick launcher: pages, settings, channels and actions'));
    b.onclick = function () { open(V.$('[data-q]', view) ? V.$('[data-q]', view).value : ''); };
    b.hidden = !!V.$('[data-q]', view).value.trim(); // (while something's typed, pages and settings are among what's found: searchpage.js goTo)
    form.parentNode.insertBefore(b, form.nextSibling);
  };
})();
