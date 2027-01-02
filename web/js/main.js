/* Start-up: who's watching → load the profile's data and catalogue → show the app. Offline: downloads only. */
'use strict';

V.applyBrand = function () {
  var b = S.settings && S.settings.brand;
  var st = V.$('#brand-accent');
  if (!st) { st = document.createElement('style'); st.id = 'brand-accent'; document.head.appendChild(st); }
  // (3.0.10: and what's written on it, white or near black, whichever reads better: it stayed the look's own, which goes
  // with the look's colour — dark words on a dark red button in Ocean, white ones on a yellow one in Midnight.)
  var on = b && V.inkOn(b.accent);
  st.textContent = b && b.accent ? ':root{--accent:' + b.accent + ' !important' + (on ? ';--on:' + on + ' !important' : '') + '}' : '';
};
/** White or near black for words on the colour `hex` ('' when it isn't one written #rgb or #rrggbb). */
V.inkOn = function (hex) {
  var h = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(String(hex || '').trim());
  if (!h) return '';
  h = h[1].length === 3 ? h[1].replace(/./g, '$&$&') : h[1];
  var l = [0, 2, 4].map(function (i) { var v = parseInt(h.substr(i, 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  return 1.05 / (0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2] + 0.05) >= 4 ? '#ffffff' : '#0b0b0d';
};

V.enterApp = function () {
  if (V._entering) return V._entering;
  V._entering = V._enterApp().then(function (x) { V._entering = null; return x; }, function (e) { V._entering = null; throw e; });
  return V._entering;
};
/** A line under the loading spinner ('' removes it). */
V.loadMsg = function (text) {
  var box = V.$('#loading'); if (!box) return;
  var lt = V.$('.load-msg', box);
  if (!text) { if (lt) lt.remove(); return; }
  if (!lt) { lt = document.createElement('p'); lt.className = 'load-msg'; lt.setAttribute('role', 'status'); box.appendChild(lt); }
  lt.textContent = text;
};
V._enterApp = function () {
  V.$('#profiles').hidden = true;
  V.$('#loading').hidden = false;
  V.loadMsg('');
  // Just after the server (re)starts, the catalogue takes a moment: say so instead of a bare spinner.
  var slow = setTimeout(function () { V.loadMsg(V.t('Getting the channels and films ready…')); }, 2500);
  return V.refreshMe().then(function () {
    // Another profile than the one this page last showed (Switch profile): it starts on Home, not on the page the last
    // one left open — Admin ("Admin only"), someone's message thread, a title a kids profile can't see. (The same
    // profile back after its PIN was asked again carries on where it was, and so does a link opened meanwhile.)
    // Without a hashchange: nothing is drawn yet.
    if (V._shownPid && V._shownPid !== S.profile.id && location.hash === V.router.current && location.hash !== '#/home') { try { history.replaceState(null, '', '#/home'); } catch (e) {} }
    V._shownPid = S.profile.id;
    if (S.profile.kids) V.ls.set('kidUsed', true); // (V.pinKept)
    V.ls.set('kidHere', S.profile.kids ? S.profile.id : ''); // (for the downloads, when the server can't be reached)
    V.applyTheme(S.data.prefs.theme || 'midnight');
    V.ls.set('theme', S.data.prefs.theme || 'midnight');
    V.applyLook();
    V.applyBrand();
    return V.loadCatalog().then(function () {
      // (Only the start of a big catalogue is here: what Home begins with, by name. A second and a half at most.)
      if (!S.catalogLoading) return;
      var late = false;
      return Promise.race([V.wantItems(V.homeKeys(), S.askedWanted).then(function (n) { if (late && n) V.redraw(true); }), new Promise(function (ok) { setTimeout(function () { late = true; ok(); }, 1500); })]);
    }).then(V.breath);
  }).then(function () {
    clearTimeout(slow); V.loadMsg('');
    V.$('#loading').hidden = true;
    V.$('#shell').hidden = false;
    V.renderShell();
    V.rt.connect();
    V.epg.load().then(function () { if (/^(home|live|channel)$/.test(document.body.dataset.page)) V.redraw(); });
    V.loadRecs();
    V.loadSharedLists().catch(function () {});
    V.downloads.load();
    V.backWhere();
    // (Without a hashchange: that one came just after, and drew all of Home a second time at every start.)
    if (!location.hash || location.hash === '#' || location.hash === '#/') { try { history.replaceState(null, '', '#/home'); } catch (e) { location.replace('#/home'); } }
    if (V.startPage) V.startPage(); // (Settings → When the app opens: another page than Home)
    V.router.stack = [];
    V.router.render();
    // Every device opens with Home picked in the top bar — and a remote or keyboard starts from there.
    if (location.hash === '#/home' && (V.tvMode || !V.device.touch) && V.focusHomeTab && !(V.kidFocus && V.kidFocus())) V.focusHomeTab();
    if (V.startupPlay) V.startupPlay();
    setTimeout(function () { V.idle(function () { V.hlsAhead(); }, { timeout: 3000 }); }, 1200);
    // Episodes in your progress/history that aren't loaded yet (Xtream series): fetch, then re-draw the rows they belong in.
    // A new profile with nothing watched yet: ask what it likes (once).
    if (!S.data.prefs.onboarded && !S.data.history.length && !Object.keys(S.data.ratings).length && !S.profile.kids) { var onbFor = S.profile.id; setTimeout(function () { if (S.profile && S.profile.id === onbFor) V.onboard(); }, 1200); }
    // The admin hears about provider accounts running out (once a day per device).
    // (Not over Admin itself: its Overview says it, with the buttons that put it right.)
    if (S.alerts && S.alerts.length && V.ls.get('alertDay', '') !== new Date().toDateString() && !/^#\/admin(\/overview)?$/.test(location.hash)) {
      V.ls.set('alertDay', new Date().toDateString());
      var a = S.alerts[0];
      V.toast(a.kind === 'expiry' ? (a.days < 0 ? V.t('{list} has expired', { list: a.list }) : a.days === 0 ? a.list + ' ' + V.t('expires today.') : V.t('{list} expires in {count}', { list: a.list, count: V.plural(a.days, 'day') })) : V.t('{list}: account {status}', { list: a.list, status: a.status }), { error: true, ms: 12000, action: { label: V.t('Details'), fn: function () { V.router.go('#/admin'); } } });
    }
    V.drawRemoteBar();
    V.warmEpisodes().then(function (changed) {
      if (changed && /^(home|mine)$/.test(document.body.dataset.page) && window.scrollY < 400 && !(V.watch && V.watch.it && !V.watch.mini)) { if (V.pageBusy()) V.redraw(); else V.router.refresh(); } // (now: the offer below looks at the banner it draws)
      V.offerResume();
    });
  }).catch(function (e) {
    clearTimeout(slow); V.loadMsg('');
    V.$('#loading').hidden = true;
    if (e.status === 403) return V.showProfiles();
    V.fail(e);
    V.showProfiles();
  });
};

/**
 * Installed on an iPhone or iPad, the app is ended by the phone not long after another one is opened, and then starts at its
 * beginning: a message answered, and the episode list one was in was gone. Opened again within half an hour, as the same
 * person, it's on that page. (3.4.0. Any other browser opens its tab where it was by itself.)
 */
V.backWhere = function () {
  if (!navigator.standalone || !S.profile) return;
  var was = V.ls.get('place', null), name = was && (/^#\/([a-z]+)/.exec(was.h || '') || [])[1];
  V.ls.del('place');
  if ((location.hash && location.hash !== '#/') || !name || !V.routes[name] || /^(home|pair|play|remote|setup|admin|party|together|multiview|trailers)$/.test(name) || was.p !== S.profile.id || !(Date.now() - was.at < 30 * 60e3)) return;
  try { history.replaceState(null, '', was.h); } catch (e) {}
};
document.addEventListener('visibilitychange', function () { if (document.hidden && navigator.standalone && S.profile && S.profile.id) V.ls.set('place', { h: location.hash, p: S.profile.id, at: Date.now() }); });

/** Handoff: if this profile was watching something on another device a moment ago, offer to carry on here. */
V.offerResume = function () {
  if (!S.profile || !S.data) return;
  var cw = V.continueWatching()[0];
  if (!cw || cw.next) return;
  var p = V.progressOf(cw.it.k);
  if (!p || Date.now() - p.at > 20 * 60e3) return;
  // Once per spot per tab (reloading the page doesn't ask again).
  // (Not what was just playing on this very device — the page reloaded after an update, or the profile was switched.)
  if (V.ls.session('playedHere') === cw.it.k) return;
  // (Home's banner is already offering it: "Continue watching … Resume".)
  if (document.body.dataset.page === 'home' && V.$('.hero [data-hero=play]') && V.$('.hero [data-hero=play]').textContent.indexOf(V.t('Resume')) >= 0) return; // (in the app's language: /Resume/ never matched "Reprendre")
  // (Nor on its own page, whose button says so. 3.4.0)
  if (document.body.dataset.page === 'title' && V.router.parse().args[0] === (cw.it.sk || cw.it.k)) return;
  var sig = cw.it.k + '|' + Math.round(p.p);
  if (V.ls.session('resumeOffered') === sig) return;
  V.ls.session('resumeOffered', sig);
  var shut = V.toast(V.t('Continue “{x}” from {p}?', { x: (cw.it.t === 'episode' ? ((V.showOf(cw.it) || {}).n || cw.it.n) + ' ' + V.epLabel(cw.it) : cw.it.n), p: V.fmtDur(p.p) }), { action: { label: V.t('Resume'), fn: function () { V.play(cw.it); } }, ms: 12000 });
  // (Something else is played meanwhile: it asked that over the film's picture. 3.4.0)
  var off = V.on('playing', function () { off(); if (shut) shut(); });
};

V.boot = function () {
  V.applyTheme(V.ls.get('theme', 'midnight'));
  // (TV mode from the start — it was only switched on once a profile was open, so on "Who's watching?" and the PIN
  // pad a TV's arrow keys couldn't leave a text box.)
  try { if (V.applyLook) V.applyLook(); } catch (e) {}
  // (What this device decodes, asked of the browser ahead of the first play: web/js/player.js decodeLimits.)
  try { if (V.decodeLimits) setTimeout(function () { try { V.decodeLimits(); } catch (e) {} }, 3000); } catch (e) {}
  V.initWatch();
  V.player.onUserAction = function () { V.party.onUserAction(); };
  V.$('#me-btn').onclick = function (e) { V.profileMenu(e.currentTarget); };
  V.on('signedout', function () { location.replace('/'); });
  // Removed by the admin: stop what plays, then the server's page saying so (once).
  V.on('banned', function () {
    if (V._banned) return;
    V._banned = true;
    try { if (V.watch && V.watch.it && V.closePlayer) V.closePlayer(); } catch (e) {}
    setTimeout(function () { location.replace('/?removed=1'); }, 200);
  });
  // A new catalogue on the server: loaded again. (The light one — a TV, a console — is loaded whole each time, so not
  // while something's playing, and not more than every 20 minutes: when you're next moving between pages.)
  // (Taken out for everyone — `now`, below — is drawn again whatever is typed on the page; the rest waits: V.redraw.)
  var staleReload = function () {
    if (!S.profile) return; // (3.4.0: at "Who's watching?" meanwhile: whoever is picked gets all of it anyway)
    var must = S.catNow, had = (S.items || []).length;
    S.catStale = false; S.catNow = false; S.catLoadedAt = Date.now(); S.catMust = !!must;
    // (In pieces — the light one, on a TV: the page there stays until all of it has come, and is drawn again then —
    // catalogComplete. Drawn from the first piece, Movies was empty for some seconds, and then back at its top.)
    V.loadCatalog().then(function () { if (!must && had >= 5000 && S.catalogLoading) return; V.renderShell(); if (!must) V.redraw(); else if (!V.watch.it || V.watch.mini) V.router.refresh(); }).catch(function () { S.heardCatalog = ''; /* (not loaded: asked for again once the connection is back — realtime.js) */ });
  };
  // (3.0.9: the wait is for a big one. A TV that opened on an empty or small one — the first list just added, on the
  // set-up pages here or from another device — showed an empty Home for up to 20 minutes, or until it was reloaded.)
  var lightSoon = function () { return S.catNow || (S.items || []).length < 5000 || Date.now() - (S.catLoadedAt || 0) >= (S.catTag && S.catTag.items === S.items ? 2 : 20) * 60e3; }; // (3.4.0: soon when only what changed comes — V.loadCatalog)
  // (`now`: the admin took something out for everyone — adult content — so it isn't left for later, only until
  // what's playing is closed.)
  var staleNow = false;
  V.on('catalog-stale', function (d) { if (d && d.now) staleNow = true; });
  V.on('catalog-stale', V.debounce(function () {
    if (staleNow) { staleNow = false; S.catNow = true; }
    if (S.catLite && ((V.watch.it && !V.watch.mini) || !lightSoon())) { S.catStale = true; return; }
    staleReload();
  }, 4000));
  V.on('route', function () { if (S.catStale && !(V.watch.it && !V.watch.mini) && lightSoon()) setTimeout(staleReload, 1500); });
  // Back after a break: a page (or its episodes, its listings) that couldn't be loaded meanwhile is asked for again,
  // rather than left saying "Can't reach the server" with the server there. (caught-up: realtime.js)
  var loadFailed = function () {
    var b = V.$('#view [data-eps-retry], #view [data-again]');
    if (b) { b.click(); return; }
    if (V.$('dialog[open]') || (V.watch.it && !V.watch.mini)) return;
    if (V.$$('#view p.err').some(function (p) { return p.textContent && p.parentNode.children.length === 1; })) V.router.refresh();
  };
  V.on('caught-up', loadFailed);
  V.on('net-back', loadFailed);
  // The profile this page had open was closed meanwhile (another tab or device on this browser chose "Switch
  // profile", or its PIN has to be entered again): "Who's watching?" again, once, instead of every call failing —
  // a film that was playing went on to fail on all its copies and was reported as a playback error.
  V.on('noprofile', function () {
    if (V._noProfile || !S.profile) return;
    V._noProfile = true;
    V.toast(V.t('Choose who’s watching again — this profile was closed on another tab or device, or its PIN has to be entered again.'), { ms: 9000 });
    V.leaveProfile();
    setTimeout(function () { V._noProfile = false; }, 3000);
  });
  V.on('profiles', function () { if (!S.profile) V.api('/api/boot').then(function (b) { S.boot = b; if (!V.$('#profiles').hidden) V.showProfiles(); }).catch(function () {}); });
  V.on('settings', function () {
    V.renderShell(); V.applyBrand();
    // (The admin has just switched off the area this page belongs to.)
    if (V.pageOff(document.body.dataset.page)) V.router.go('#/home', true);
  });
  V.on('data', function (f) { if (f === 'list' || f === 'favs' || f === '*') { if (document.body.dataset.page === 'mine' && !(f === 'list' && V.savedDraw)) V.router.refresh(); } }); // (savedDraw: mine.js draws Saved itself)
  setInterval(function () { V.checkReminders(); }, 20000);
  setInterval(function () { V.cardsMoveOn(); }, 60000);
  window.addEventListener('scroll', V.throttle(function () { document.body.classList.toggle('scrolled', window.scrollY > 30); }, 100), { passive: true });
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); V.installPrompt = e; });
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('/sw.js').catch(function () {});
  // Pressing the brand or Home while the mini player is open stays where you are.
  V.$('#brand').onclick = function (e) { e.preventDefault(); V.router.go('#/home'); };
  var tries = 0;
  // (3.0.10: a line that's there but brings nothing back doesn't fail for minutes, and all that time there was a bare
  // spinner. It says what it's waiting for — and what was downloaded can be watched meanwhile.)
  // (3.2.1: as soon as it hasn't answered once, or not for 4 seconds: it was 10, and 15 where the server is switched off.)
  var offered = false, offer = function () {
    if (offered) return;
    offered = true;
    V.idb.all('dl').then(function (l) {
      var box = V.$('#loading');
      if (answered || !box || box.hidden || !(l || []).some(function (r) { return r && r.status === 'done'; })) return;
      var b = document.createElement('button');
      b.className = 'btn load-dl'; b.textContent = V.t('Downloads');
      b.onclick = function () { given = true; done(); box.hidden = true; V.offlineMode(); };
      box.appendChild(b);
      if (V.tvMode) b.focus();
    }, function () {});
  };
  var answered = false, waits = [setTimeout(function () { if (!V.$('.load-msg')) V.loadMsg(V.t('Connecting to the server…')); offer(); }, 4000)];
  var given = false;
  var done = function () { answered = true; waits.forEach(clearTimeout); V.loadMsg(''); var b = V.$('#loading .load-dl'); if (b) b.remove(); };
  var load = function () { V.api('/api/boot', { allow401: true }).then(function (b) {
    if (given) return; // (in Downloads: it looks for the server itself, and goes back in)
    done();
    if (!V.$('#profiles').hidden) { V.$('#profiles').hidden = true; V.$('#profiles').innerHTML = ''; } // ("Can't reach the server", below)
    S.boot = b;
    S.settings = b;
    if (b.app && V.checkApp) V.checkApp(b.app); // (this script may be an older one than its page: "Who's watching?" has no live connection to say so)
    V.$('#loading').hidden = true;
    // Straight back into this device's profile (unless this device asks “Who’s watching?” every time).
    if (b.current && (!V.ls.get('askProfile', false) || /[?&]stay\b/.test(location.search))) {
      // (And the next start can count on it: early.js.)
      if (!V.ls.get('askProfile', false) && (V.ls.get('again', null) || {}).p !== b.current) V.ls.set('again', { p: b.current, lite: V.liteCatalog() ? 1 : 0 });
      return V.enterApp();
    }
    // (Someone has to be chosen first: what was asked for the last one isn't theirs.)
    V.ls.del('again'); window._ahead = null;
    V.showProfiles();
  }).catch(function (e) {
    if (given) return;
    // The server may just be restarting: give it a few seconds before falling back to downloads.
    var down = e.status >= 502 && e.status <= 504 || e.proxy; // (and what Cloudflare says for it: 520 to 530)
    if ((e.offline && navigator.onLine !== false || down) && ++tries < 5) {
      V.loadMsg(V.t('Connecting to the server…'));
      if (e.offline) offer();
      return setTimeout(load, 1500 * tries);
    }
    done();
    V.$('#loading').hidden = true;
    if (e.status === 401) return location.replace('/');
    if (e.offline) return V.offlineMode();
    V.$('#profiles').hidden = false;
    V.$('#profiles').innerHTML = V.empty(V.t('Can’t reach the server'), V.esc(V.tm(e.message)), '<button class="btn primary" data-reload>' + V.t('Try again') + '</button>');
    var again = V.$('#profiles [data-reload]');
    if (again) again.onclick = function () { location.reload(); };
    // (3.4.0: and goes on by itself: opened just as the server was down behind a proxy, a TV or a tablet on the wall stood on
    // this page until somebody pressed the button.)
    if (down) setTimeout(load, 10000);
  }); };
  load();
};

/** No connection: show what's been downloaded on this device. */
V.offlineMode = function () {
  S.settings = { brand: { name: '' }, allowDownloads: true, ffmpeg: false, routing: 'direct-only' };
  // (As whoever used this device last had things: subtitles and their language, Skip intros automatically… It was read here and
  // never written: every setting was as new without a connection. And a child's own downloads, not everybody's. 3.4.0)
  var was = V.ls.get('offlineWho', null) || {};
  S.profile = { id: '', name: V.t('Offline'), avatar: 0, langs: was.langs || [], was: was };
  S.data = { prefs: V.ls.get('offlinePrefs', null) || {}, progress: {}, history: [], list: [], favs: [], hidden: [], ratings: {}, bookmarks: [], reminders: [], searches: [], home: { order: [], hidden: [], pinned: [] } };
  S.items = []; V.index([]);
  V.$('#shell').hidden = false;
  V.$('#profiles').hidden = true;
  document.body.classList.add('offline');
  V.downloads.load().then(function () { location.hash = '#/downloads'; V.router.render(); });
  // (Said on the page itself: downloads.js.)
  // Keep checking for the server, and go back in as soon as it answers — unless a download is playing: then just offer.
  var tries = 0, timer = 0, offered = false;
  var back = function () {
    if (V.watch && V.watch.it) {
      if (!offered) { offered = true; V.toast(V.t('The server is back.'), { ms: 30000, action: { label: V.t('Reload'), fn: function () { location.reload(); } } }); }
      return;
    }
    location.reload();
  };
  var again = function () {
    clearTimeout(timer);
    tries++;
    // (One that gets no answer is taken back and asked again: a line that swallowed it is good again long before the
    // browser gives it up, minutes later. 3.0.10)
    var ac = window.AbortController ? new AbortController() : null, t = setTimeout(function () { if (ac) ac.abort(); }, 20000);
    fetch('/api/boot', { headers: { 'X-App': '1' }, cache: 'no-store', credentials: 'same-origin', signal: ac ? ac.signal : undefined }).then(function (r) {
      clearTimeout(t);
      if (r.ok || r.status === 401) back(); else timer = setTimeout(again, Math.min(30000, 3000 * tries));
    }, function () { clearTimeout(t); timer = setTimeout(again, Math.min(30000, 3000 * tries)); });
  };
  window.addEventListener('online', function () { tries = 0; again(); });
  timer = setTimeout(again, 3000);
};

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', V.boot); else V.boot();
