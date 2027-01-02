/* Live connection to the server (server-sent events): messages, other devices, watch parties, catalogue updates. */
'use strict';
V.rt = (function () {
  var es = null;
  var retry = 0;
  var timer = 0;
  // (3.0.9: the connection was lost since this page last had everything. What the profile's other devices did meanwhile
  // — a film watched further on the TV while this phone was locked, a title listed, a message — was only sent to
  // devices connected then, and nothing asked for it afterwards: the film resumed here at the old place, and that
  // place was then saved over the newer one. Asked for once the connection is back.)
  var missed = false;
  var catchUp = V.debounce(function () {
    if (!S.profile || !S.data) return;
    var pid = S.profile.id, had = S.heardCatalog, was = JSON.stringify(S.settings || null);
    V.refreshMe().then(function (j) {
      if (!S.profile || S.profile.id !== pid) return;
      V.updateUnread();
      if (JSON.stringify(S.settings || null) !== was) V.emit('settings'); // (its name, colours, areas switched off)
      V.emit('caught-up');
      if (V.flushProgress) V.flushProgress(); // (a place that couldn't be sent: now, not in half a minute. After the answer: on its way, it isn't one of V.unsentProgress, and the server's older one took its place)
      // (The catalogue only when it's another one: reading the copy kept here and indexing it all again, after every
      // drop of a few seconds, kept a phone busy for nothing.)
      if (j.catalogVersion !== had) V.emit('catalog-stale', { version: j.catalogVersion });
    }).catch(askAgain);
  }, 300);
  // (3.0.9: asked for and not come — the network away for a moment, with the live connection still standing. Nothing
  // asked again until something else changed: a title listed on another device just then stayed off this one.)
  var againT = 0;
  function askAgain(e) {
    if (e && e.status >= 400 && e.status < 500) return; // (signed out, no profile any more: said elsewhere)
    missed = true;
    clearTimeout(againT);
    againT = setTimeout(function () { if (missed && S.conn && es && es.readyState === 1) { missed = false; catchUp(); } }, 10000);
  }
  // (3.0.9: a connection that's gone without anyone saying so — a proxy holding this end open after the server
  // restarted, a phone back from another network. The browser took it for a live one, so nothing reached this device
  // again until it was reloaded. The server says something every 25 s: after three times nothing, connect again.)
  var heard = 0, beats = false, looked = Date.now();
  var alive = function () { heard = Date.now(); };
  setInterval(function () {
    var now = Date.now(), slept = now - looked > 45000;
    looked = now;
    if (slept) V.emit('woke'); // (what goes by the clock is looked at now: epg.js. 3.4.0)
    if (slept) heard = Math.max(heard, now - 45000); // (the page was asleep, not the connection: what came meanwhile is on its way in)
    if (!es || !beats || !S.profile || now - heard < 80000) return;
    alive();
    missed = true;
    connect();
  }, 20000);
  // Network back: reconnect now rather than at the end of the back-off.
  window.addEventListener('online', function () { if (S.profile && (!es || es.readyState !== 1)) { retry = 0; clearTimeout(timer); connect(); } });

  function connect() {
    close();
    if (!window.EventSource || !S.profile) return;
    es = new EventSource('/api/events?device=' + encodeURIComponent(V.device.id) + '&name=' + encodeURIComponent(V.device.name) + '&pid=' + encodeURIComponent(S.profile.id));
    es.onopen = function () { V._epsOk = {}; }; // (re)connected: the server may have restarted
    alive();
    // (Playing something: every other beat is answered, so the server knows it when this device goes without a word. lib/social.js lost. 3.4.0)
    var beat = 0;
    es.addEventListener('ka', function () { beats = true; alive(); if ((S.nowPlaying || (document.body.dataset || {}).page === 'multiview') && S.conn && beat++ % 2 === 0) V.api('/api/presence/here', { method: 'POST' }).catch(function () {}); });
    // (A new connection — the server may have restarted and forgotten who's watching what: always say it again, so it
    // doesn't hand someone else the provider connection this device is using, and the stream relay keeps it.)
    es.addEventListener('hello', function (e) { var hi = JSON.parse(e.data); S.conn = hi.conn; retry = 0; lastPresence = ''; V._rtEver = true; V.net.up(); V.emit('rt:connected'); V.rt.presence(S.nowPlaying || null); if (missed) { missed = false; catchUp(); } if (hi.app && V.checkApp) V.checkApp(hi.app); });
    var on = function (name, fn) { es.addEventListener(name, function (e) { alive(); var d; try { d = JSON.parse(e.data); } catch (x) { return; } fn(d); }); };
    on('message', function (m) { V.emit('message', m); });
    on('read', function (d) { V.emit('read', d); });
    on('react', function (d) { V.emit('react', d); });
    on('unsend', function (d) { V.emit('unsend', d); });
    on('progress', function (d) {
      if (!S.data) return;
      if (d.rec) S.data.progress[d.k] = d.rec;
      V.emit('progress', d.k);
      V.emit('remote-progress', d);
    });
    var fetchAll = V.debounce(function () { V.refreshMe().catch(askAgain); }, 800); // several changes in a burst → one refresh
    on('data', function (d) {
      if (!d || !d.h || !S.data || !S.data.history) { fetchAll(); return; }
      // (3.4.0: another device of this profile is playing something — told once a minute: what's new comes with it. That line
      // alone: userdata.js played.)
      var l = S.data.history, h = d.h, first = l[0] && l[0].k === h.k;
      for (var i = 0; i < 6 && i < l.length; i++) if (l[i].k === h.k && h.s >= (l[i].s || 0) && h.at - l[i].at < 6 * 3600e3) { l.splice(i, 1); break; }
      l.unshift(h);
      if (!first) V.emit('data', 'history');
    });
    on('alerts', function (d) { V.emit('rt:alerts', d); }); // (a new episode was watched: nothing new about it any more: homelists.js)
    on('party', function (d) { V.emit('party', d); });
    on('who', function (d) { V.emit('who', d); }); // (somebody has started or stopped watching: rightnow.js)
    on('command', function (d) { V.emit('command', d); });
    on('catalog', function (d) { S.heardCatalog = d.version; if (d.version !== S.catalogVersion) V.emit('catalog-stale', d); });
    on('settings', function (d) { S.settings = Object.assign(S.settings || {}, d); V.emit('settings'); });
    on('profiles', function () { V.emit('profiles'); });
    on('health', function (d) { V.emit('health-v', d); });
    // (3.0.9: the picture, name and Admin button too, and the page: they stayed as they were until a reload — a profile
    // just made the admin had no way in. Not while something is playing, nor under an admin busy in Admin.
    // look: only the name or picture changed, so the catalogue stays.)
    on('profile', function (d) {
      V.refreshMe().then(function () {
        // (A TV or console playing: its catalogue is loaded whole, so once that's done — main.js.)
        if (!d.look && S.catLite && V.watch.it && !V.watch.mini) { V.emit('catalog-stale', { now: true }); return null; }
        return d.look ? null : V.loadCatalog().catch(function () {});
      }).then(function () {
        if (!S.profile) return;
        V.renderShell();
        if (!d.look && (!V.watch.it || V.watch.mini) && !(document.body.dataset.page === 'admin' && V.canManage())) V.router.refresh();
      }).catch(function () {});
    });
    on('removed', function () { V._noProfile = true; setTimeout(function () { V._noProfile = false; }, 5000); V.toast(V.t('This profile was removed.'), { error: true }); V.leaveProfile(); });
    on('lists', function () { V.emit('shared-lists'); });
    on('notify', function (d) { V.notify(d); });
    on('dlfail', function (d) { V.toast((d.n ? d.n + ' — ' : '') + V.t('Download failed: {error}', { error: V.tm(d.error || '') }), { error: true, ms: 9000 }); }); // (saved as a file: downloads.js)
    on('devstate', function (d) { V.emit('devstate', d); });
    on('remote-ask', function (d) { V.emit('remote-ask', d); }); // (remote.js: someone asks to use this screen as a remote)
    on('remote-answer', function (d) { V.emit('remote-answer', d); });
    on('app-updated', function (d) { if (d && d.v) V.checkApp(d.v); else V.appUpdated(); });
    on('screentime', function (d) { V.emit('screentime', d); });
    on('dvr', function (d) { V.emit('dvr', d); });
    on('ads', function (d) { V.emit('ads', d); }); // (commercials on the channel being played: adbreak.js)
    on('subgen', function (d) { V.emit('subgen', d); }); // (subtitles made from a film's sound: integrations.js)
    on('marks', function (d) { V.emit('marks', d); }); // (an intro or credits found while it plays: player.js)
    on('subsync', function (d) { V.emit('subsync', d); }); // (fetched subtitles checked against the sound: integrations.js)
    on('trending', function () { V.emit('trending-push'); }); // (TMDB's charts fetched again: smartcats.js)
    // The admin removed this device (Admin → Overview → Remove): what plays stops, and the page shows why (server.js
    // sendBanned) — any request from here is turned away until the time is up.
    on('kicked', function () { V.emit('banned'); });
    on('restarting', function () { V.toast(V.t('The server is restarting for an update — back in a moment.'), { ms: 8000 }); });
    es.onerror = function () {
      missed = true;
      V.net.down();
      if (es && es.readyState === 2) {
        close(); retry++; clearTimeout(timer); timer = setTimeout(connect, Math.min(V.watch && V.watch.it ? 3000 : 15000, 1000 * Math.pow(2, retry))); // (while watching: back within seconds of the server)
        // The server refused (rather than couldn't be reached): if this device was signed out, any request says so.
        V.api('/api/me').catch(function () {});
      }
    };
  }
  // (A reconnect still waiting goes too: leaving the profile closes the connection, and a retry firing before the
  // server has let go of that profile would open one for it again that nothing ever closes.)
  function close() { clearTimeout(timer); if (es) { try { es.close(); } catch (e) {} es = null; } S.conn = null; }

  var lastPresence = '';
  return {
    connect: function () { missed = false; connect(); }, // (the app has just loaded everything)
    close: close,
    open: function () { return !!(es && es.readyState === 1 && S.conn); },
    /** Tell the household what this device is playing (only if the profile allows it). */
    presence: function (playing) {
      S.nowPlaying = playing;
      if (!S.conn) return;
      // With "show what I'm watching" off, the server still learns which provider connection is in use (so others
      // aren't sent to a busy one), but nobody sees what it is.
      var body = { conn: S.conn, playing: playing ? (V.pref('presence') !== false ? playing : { k: playing.k, alt: playing.alt, hidden: true, idle: playing.idle }) : null };
      var sig = JSON.stringify(body.playing && { k: body.playing.k, alt: body.playing.alt, i: body.playing.idle });
      if (sig === lastPresence && !(playing && playing.force)) return;
      lastPresence = sig;
      V.api('/api/presence', { body: body }).catch(function () {});
    },
  };
})();

V.refreshMe = function () {
  return V.api('/api/me').then(function (j) {
    S.profile = j.profile;
    var prefs = S.data ? S.data.prefs : null;
    S.data = j.data;
    // (A change made here in the last moment and not sent yet stays: otherwise the setting jumped back, on screen and
    // for everything reading it, until the page was loaded again.)
    if (prefs) S.data.prefs = Object.assign({}, j.data.prefs, V.unsentPrefs ? V.unsentPrefs() : {});
    // (3.0.9: and so do places reached here and not sent yet — watched while the server couldn't be reached: they
    // wait up to 30 s to be sent again, and the server's older ones would show, and be resumed from, until then.)
    var mine = V.unsentProgress ? V.unsentProgress() : {};
    Object.keys(mine).forEach(function (k) { var had = S.data.progress[k]; if (!had || !(had.at > mine[k].at)) S.data.progress[k] = mine[k]; });
    S.settings = j.settings;
    S.unread = j.unread;
    S.away = !!j.away; // (reached from outside the home network: data saver "when I'm away")
    S.alerts = j.alerts || [];
    S.heardCatalog = j.catalogVersion; // (the server's catalogue as last heard of: see catchUp above)
    V.emit('me');
    V.emit('data', '*');
    return j;
  });
};

/** A notification the server wrote in English ("New episode of Lost" · "Season 2, episode 3"), in the viewer's language:
 *  by its kind, so that a title or an episode's name in it is left as it is. → { title, body } */
V.noteText = function (d) {
  var t = String((d && d.title) || ''), b = String((d && d.body) || ''), m;
  if (d && d.kind === 'episode') {
    if ((m = /^(\d+) new episodes of ([\s\S]+)$/.exec(t))) t = V.t('{count} new episodes of {name}', { count: m[1], name: m[2] });
    else if ((m = /^New episode of ([\s\S]+)$/.exec(t))) t = V.t('New episode of {name}', { name: m[1] });
    if ((m = /^Season (\d+), episode (\d+)$/.exec(b))) b = V.t('Season {season}, episode {episode}', { season: m[1], episode: m[2] });
  } else if (d && d.kind === 'wish') {
    if ((m = /^([\s\S]+) is here$/.exec(t))) t = V.t('{name} is here', { name: m[1] });
    else if ((m = /^(\d+) titles from your wishlist are here$/.exec(t))) t = V.t('{count} titles from your wishlist are here', { count: m[1] }); // (3.0.10: in English for everyone)
    b = V.tm(b);
  } else if (d && d.kind === 'subs') {
    if ((m = /^Subtitles for “([\s\S]+)” are ready$/.exec(t))) t = V.t('Subtitles for “{name}” are ready', { name: m[1] });
    else if ((m = /^Subtitles for “([\s\S]+)” couldn’t be made$/.exec(t))) t = V.t('Subtitles for “{name}” couldn’t be made', { name: m[1] });
    b = V.tm(b);
  }
  return { title: t, body: b };
};

/** Something worth telling the profile about (a new episode…): a toast here, and a system notification when allowed. */
V.notify = function (d) {
  if (!d || !d.title) return;
  var open = function () { if (d.k) V.router.go(V.hrefOf(V.entry(d.k) || { t: 'show', k: d.k })); };
  var said = V.noteText(d);
  V.toast(said.title + (said.body ? ' — ' + said.body : ''), { action: d.k ? { label: V.t('Open'), fn: open } : null, ms: 9000 });
  V.systemNote(said.title, { body: said.body || '', icon: d.i || '/icon-192.png', tag: d.kind + ':' + (d.k || '') }, d.k ? '#/title/' + encodeURIComponent(d.k) : '', open);
};
/** The device's own notification, when the page isn't looked at and they're allowed; tapping it opens `hash`.
 *  (Through the service worker where there is one: on Android a page can't make them itself — "Illegal constructor" —
 *  so reminders and messages never showed there while the phone was on something else.) */
V.systemNote = function (title, opts, hash, open) {
  try {
    if (!(document.hidden && window.Notification && Notification.permission === 'granted')) return;
    opts = Object.assign({ icon: '/icon-192.png' }, opts, { data: { url: location.origin + '/' + (hash || '') } });
    if (navigator.serviceWorker && navigator.serviceWorker.controller) { navigator.serviceWorker.ready.then(function (reg) { return reg.showNotification(title, opts); }).catch(function () {}); return; }
    var n = new Notification(title, opts);
    n.onclick = function () { window.focus(); if (open) open(); else if (hash) V.router.go(hash); n.close(); };
  } catch (e) {}
};
/** The page loaded again, once the place in what was just watched has been sent (2 seconds at most): asked for by the new
 *  page before it had arrived, the older one came back.
 *  (3.0.10: and once all of the new app can be had — the page, its script, its styles, each saying itself which version it
 *  is. Loaded sooner, the service worker gave the old ones it kept, under the new one's address: the page took itself for
 *  the new app, and a TV went on with the old one until somebody closed it. And over plain http, with no saved copy to
 *  stand in, a page asked for just as the server or the proxy in front of it failed was a TV on "Bad gateway" for good.
 *  Everything that opens the new version comes through here.) */
V.loadNewApp = function () {
  if (V._loadingNew) return;
  V._loadingNew = true;
  var n = 0, sent = Promise.race([V.flushProgress ? V.flushProgress(true) : null, new Promise(function (ok) { setTimeout(ok, 2000); })]).catch(function () {});
  var look = function () {
    var v = V._newApp;
    Promise.all([v ? V.newAppThere(v) : true, sent]).then(function (a) {
      if (!a[0] || v !== V._newApp) { setTimeout(look, n > 20 ? 600000 : Math.min(60000, 3000 * Math.pow(2, n))); n++; return; }
      V._loadingNew = false;
      // (Looked at again just before: a film started, a message begun or a dialog opened meanwhile was cut off by the
      // page loading again.)
      if (V.inUse()) return V.offerNewApp();
      location.reload();
    });
  };
  look();
};
/** Can all of version `v` be had now? (Asked past what's kept: an answer kept under its address may be the old one. One that
 *  never comes — a line that swallowed the question — is no, after a minute and a half: it was waited for as long as the page was open.) */
V.newAppThere = function (v) {
  var has = function (u, mark) { return fetch(u, { cache: 'no-cache', credentials: 'same-origin' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (t) { return t.indexOf(mark) >= 0; }); };
  var late = new Promise(function (ok) { setTimeout(function () { ok(false); }, 90000); });
  return Promise.race([late, Promise.all([has('/', '/app.js?v=' + v), has('/app.js?v=' + v, 'APP_V="' + v + '"'), has('/app.css?v=' + v, '--app-v:' + v)]).then(function (a) { return a[0] && a[1] && a[2]; }, function () { return false; })]);
};
/** Something loading the page again would lose: a message half written, an admin form, a download into the app. */
V.typing = function () {
  if (V.downloads && V.downloads.busy && V.downloads.busy()) return true;
  return V.$$('#view input, #view textarea').some(function (x) { return x.type === 'checkbox' || x.type === 'radio' ? x.checked !== x.defaultChecked : x.value !== x.defaultValue; });
};
/** Is this page in the middle of something that loading it again would cut off? (3.0.10: also several channels at once,
 *  which are no film to the player, and letters typed in the top bar's search box on their way to the Search page.) */
V.inUse = function () {
  return !!((V.watch && V.watch.it) || document.querySelector('dialog[open]') || V.searchTypeAhead || document.body.dataset.page === 'multiview' || V.typing());
};
/**
 * v: the app the server has now, said with each connection. (3.0.9: an update that restarts the server was never told to
 * the pages open at the time — only one of the web app alone was — so a TV or a phone left open went on with the old app
 * for days.) Once for each version: if the page still comes back as the old one (kept somewhere on the way), it's offered
 * rather than loaded over and over.
 * (3.0.10: and asked of the script and the styles themselves, not only of the page: after an update a new page can have the
 * old ones the service worker kept. Opened again once the new ones can be had: V.loadNewApp.)
 */
V.checkApp = function (v) {
  var el = V.$('script[src*="/app.js?v="]'), mine = el && (/[?&]v=([^&]+)/.exec(el.getAttribute('src')) || [])[1];
  var css = '';
  try { css = getComputedStyle(document.documentElement).getPropertyValue('--app-v').trim(); } catch (e) {}
  if (!v || !mine) return;
  if (v === mine && (window.APP_V || v) === v && (css || v) === v) return;
  if (V._newApp === v) return; // (on its way already: said again with each connection)
  // (3.0.10: another one than was on its way or offered: a page that had given up on the version before never took the next.)
  V._newApp = v; V._updToast = false;
  var again = V.ls.session('appFor') === v, n = again ? (+V.ls.session('appTries') || 0) + 1 : 0;
  V.ls.session('appFor', v);
  V.ls.session('appTries', n);
  V.appUpdated(again);
  // (3.0.10: and tried again by itself later on, a few times, further and further apart. The server slow to answer just
  // after its restart, the page saved here opens instead — sw.js — which is the old one; it was offered for half a minute
  // then, and a TV or a tablet on the wall stayed with the old app until somebody closed it.)
  if (!again || n > 6) return;
  setTimeout(function retry() { if (V.inUse()) return setTimeout(retry, 60000); V.loadNewApp(); }, [2, 5, 15, 60, 240, 720][n - 1] * 60000);
};
/** A new version of the app is on the server. (ask: offered, whatever the page is doing.) */
V.appUpdated = function (ask) {
  if (V._updToast) return;
  V._updToast = true;
  // Not in the middle of something: just reload. Otherwise offer it.
  if (!ask && !V.inUse()) { setTimeout(V.loadNewApp, 1500); return; }
  V.offerNewApp(ask);
};
V.offerNewApp = function (ask) {
  V.toast(V.t('A new version is ready.'), { action: { label: V.t('Reload'), fn: function () { location.reload(); } }, ms: 30000 });
  V._updWait = !ask;
};
// (Offered during a film, on a TV nobody presses it: loaded once that's over, with the next page opened.)
V.on('route', function () { if (V._updWait && !V.inUse()) { V._updWait = false; V.loadNewApp(); } });

// ---------------------------------------------------------------- connection status
// A small note while this device is offline or can't reach the server (things keep working where they can).
V.net = (function () {
  var bar = null, shownAt = 0, downSince = 0, wait = 0;
  function show(text, offline) {
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'netbar';
      bar.setAttribute('role', 'status');
      document.body.appendChild(bar);
    }
    bar.className = offline ? 'off' : '';
    bar.innerHTML = '<span class="nb-dot"></span><span>' + V.esc(text) + '</span>' + (offline && location.hash.indexOf('#/downloads') !== 0 ? ' <a href="#/downloads">' + V.t('Downloads') + '</a>' : '');
    if (!shownAt) shownAt = Date.now();
    document.body.classList.add('has-netbar');
  }
  function hide() {
    clearTimeout(wait); downSince = 0;
    if (!bar || !shownAt) return;
    var was = shownAt; shownAt = 0;
    document.body.classList.remove('has-netbar');
    bar.remove(); bar = null;
    if (Date.now() - was > 2500) V.toast(V.t('Back online.'), { ms: 2500 });
  }
  function check() {
    if (navigator.onLine === false) return show(V.t('You’re offline. Downloads still play.'), true);
    // A blip (the server restarting, Wi-Fi switching) shouldn't flash a warning: only after a few seconds.
    if (downSince) return; // already waiting (the browser retries every few seconds)
    downSince = Date.now();
    wait = setTimeout(function () { if (downSince) show(V.t('Can’t reach the server — trying again…'), false); }, 6000);
  }
  window.addEventListener('offline', check);
  window.addEventListener('online', function () {
    if (!shownAt) return;
    // (The live connection may have stayed up through a short drop.)
    // (No profile open — "Who's watching?": there's no live connection to wait for, and the note stayed for good.)
    if (V.rt.open()) V.emit('net-back'); // (nothing was missed, but what was asked for meanwhile failed: main.js)
    if (V.rt.open() || !S.profile) hide(); else show(V.t('Reconnecting…'), false);
  });
  return {
    down: check,
    up: function () {
      hide();
      // (The catalogue on screen is the copy kept here, used because the server couldn't be reached when the page
      // opened: fetched again now, and drawn again — also when the server was back before the note above showed.)
      var offline = S.offlineCatalog;
      S.offlineCatalog = false;
      if (offline) V.emit('catalog-stale', {});
      // (Catalogue changes missed while away: catchUp above.)
    },
  };
})();
