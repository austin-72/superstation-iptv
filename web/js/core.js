/* Core helpers shared by every screen. Written for older smart-TV browsers too: no optional chaining or ?? */
'use strict';
var V = (window.V = window.V || {});
var S = (V.S = {});

V.$ = function (s, r) { return (r || document).querySelector(s); };
V.$$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
V.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"'\u202d\u202e]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || ''; }); }; // (the last two turn round all that follows, the app's own words too. 3.4.0)
V.icon = function (n, cls) { return '<svg class="i ' + (cls || '') + '" aria-hidden="true" focusable="false"><use href="#i-' + n + '" xlink:href="#i-' + n + '"/></svg>'; }; // (xlink:href for browsers before Chrome 50)
V.uid = function () { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); };
V.sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
/** The n entries of `lists` (one array or several) with the highest score(x) > 0, best first — without sorting everything. */
V.topN = function (lists, n, score) {
  var top = [], sc = [];
  if (!Array.isArray(lists[0])) lists = [lists];
  for (var l = 0; l < lists.length; l++) {
    var list = lists[l];
    for (var i = 0; i < list.length; i++) {
      var s = score(list[i]);
      if (!(s > 0) || (top.length >= n && s <= sc[top.length - 1])) continue;
      var lo = 0, hi = top.length;
      while (lo < hi) { var mid = (lo + hi) >> 1; if (sc[mid] >= s) lo = mid + 1; else hi = mid; }
      top.splice(lo, 0, list[i]); sc.splice(lo, 0, s);
      if (top.length > n) { top.pop(); sc.pop(); }
    }
  }
  return top;
};
V.debounce = function (fn, ms) { var t; return function () { var a = arguments, self = this; clearTimeout(t); t = setTimeout(function () { fn.apply(self, a); }, ms); }; };
V.throttle = function (fn, ms) { var last = 0, t; return function () { var a = arguments, now = Date.now(); clearTimeout(t); if (now - last >= ms) { last = now; fn.apply(null, a); } else t = setTimeout(function () { last = Date.now(); fn.apply(null, a); }, ms - (now - last)); }; };
/** Runs fn when the browser has a moment (requestIdleCallback; a short timeout on older TV browsers). fn gets a
 *  deadline with timeRemaining(), at most `max` ms (default 12) so a long job split this way never holds up a key press. */
V.now = function () { return window.performance && performance.now ? performance.now() : Date.now(); };
V.idle = function (fn, o) {
  o = o || {};
  var max = o.max || 12;
  var wrap = function (dl) {
    var end = V.now() + Math.min(max, dl && dl.timeRemaining ? Math.max(4, dl.timeRemaining()) : max);
    fn({ timeRemaining: function () { return Math.max(0, end - V.now()); } });
  };
  if (window.requestIdleCallback && !o.soon) return requestIdleCallback(wrap, { timeout: o.timeout || 400 });
  return setTimeout(wrap, o.soon ? 0 : 16);
};
V.clamp = function (x, a, b) { return Math.min(b, Math.max(a, x)); };
V.pick = function (o, k, d) { return o && o[k] != null ? o[k] : d; };
V.hash = function (str, seed) {
  var h1 = 0xdeadbeef ^ (seed || 0), h2 = 0x41c6ce57 ^ (seed || 0);
  for (var i = 0; i < str.length; i++) { var ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
};
V.norm = function (s) {
  // (Letters that have no accent to take off — "Søren", "Straße", "Łódź" — spelt out first, or they were dropped:
  // "soren" never found Søren. The same letters as the server's snorm. And older TV browsers have no normalize().)
  s = String(s || '').toLowerCase();
  if (!/[^\x00-\x7f]/.test(s)) return s.replace(/[^a-z0-9]+/g, ' ').trim(); // (most names; 3.2.0: not looked through for accents as well)
  var tr = { '\u00df': 'ss', '\u00f8': 'o', '\u00e6': 'ae', '\u0153': 'oe', '\u0142': 'l', '\u0111': 'd', '\u00fe': 'th', '\u0131': 'i', '\u00f0': 'd' };
  s = s.replace(/[\u00df\u00f8\u00e6\u0153\u0142\u0111\u00fe\u0131\u00f0]/g, function (c) { return tr[c]; });
  if (s.normalize) s = s.normalize('NFKD');
  return s.replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9Ѐ-ӿ؀-ۿ぀-ヿ一-鿿가-힯]+/g, ' ').trim();
};
/** V.norm of each item's name, in the list's order: kept for the last few lists (by identity — catalogue updates
 *  replace the arrays), so a channel filter typed into doesn't normalise every name again on each key press. */
V.normNames = (function () {
  var memo = [];
  return function (list) {
    for (var i = 0; i < memo.length; i++) if (memo[i].src === list && memo[i].n === list.length) return memo[i].a;
    var a = new Array(list.length);
    for (var j = 0; j < list.length; j++) a[j] = V.norm(list[j] && list[j].n);
    memo.unshift({ src: list, n: list.length, a: a });
    if (memo.length > 3) memo.length = 3;
    return a;
  };
})();

// ---------- formatting
/** "3 days": the count and its word. In another language the entry is the one for '{n} day' (see V.tn, i18n.js). */
V.plural = function (n, one, many) { return V.tn(n, '{n} ' + one, '{n} ' + (many || one + 's')); };
// (3.0.9: one formatter kept — toLocaleTimeString looks its language and options up again each time, and the guide says
// a time for every programme it draws: that was half of drawing it. A new one when the language or the device's
// time zone changes.)
var clockF = null, clockKey = '';
V.fmtClock = function (ms) {
  var d = new Date(ms), key = (V.locale || '') + '|' + new Date().getTimezoneOffset();
  if (clockKey !== key) {
    clockKey = key; clockF = null;
    try { clockF = new Intl.DateTimeFormat(V.locale || [], { hour: 'numeric', minute: '2-digit' }); } catch (e) {}
  }
  return clockF && !isNaN(d) ? clockF.format(d) : d.toLocaleTimeString(V.locale || [], { hour: 'numeric', minute: '2-digit' });
};
V.fmtDur = function (sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  var h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
  var p = function (n) { return (n < 10 ? '0' : '') + n; };
  return h ? h + ':' + p(m) + ':' + p(s) : m + ':' + p(s);
};
V.fmtLen = function (sec) {
  if (!sec) return '';
  var m = Math.max(1, Math.round(sec / 60));
  return m >= 60 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '') : m + ' min';
};
V.fmtLeft = function (sec) { var m = Math.max(1, Math.round(sec / 60)); return m >= 60 && !(m % 60) ? V.tn(m / 60, '{n} h left', '{n} h left') /* (not "1 h 0 min left") */ : m >= 60 ? V.t('{h} h {m} min left', { h: Math.floor(m / 60), m: m % 60 }) : V.t('{m} min left', { m: m }); };
V.fmtAgo = function (ms) {
  if (!ms) return V.t('never');
  var s = (Date.now() - ms) / 1000;
  if (s < 60) return V.t('just now');
  if (s < 3600) return V.t('{n} min ago', { n: Math.floor(s / 60) });
  if (s < 86400) return V.t('{n} h ago', { n: Math.floor(s / 3600) });
  if (s < 7 * 86400) return V.t('{n} d ago', { n: Math.floor(s / 86400) });
  // (3.0.10: "Dec 15", as every other date here is written, not "12/15/2026"; the year only when it's another one.)
  var d = new Date(ms), o = { month: 'short', day: 'numeric' };
  if (d.getFullYear() !== new Date().getFullYear()) o.year = 'numeric';
  return d.toLocaleDateString(V.locale || [], o);
};
V.fmtDay = function (ms) {
  var today = new Date(); today.setHours(0, 0, 0, 0);
  var diff = Math.round((new Date(ms).setHours(0, 0, 0, 0) - today) / 86400e3);
  if (diff === 0) return V.t('Today');
  if (diff === 1) return V.t('Tomorrow');
  if (diff === -1) return V.t('Yesterday');
  return new Date(ms).toLocaleDateString(V.locale || [], { weekday: 'short', month: 'short', day: 'numeric' });
};
V.fmtBits = function (bps) { if (!bps) return '–'; return bps >= 1e6 ? V.num(bps / 1e6, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' Mbit/s' : Math.round(bps / 1e3) + ' kbit/s'; };
// (3.0.10: written the language's way — 1,4 Go in French, whose own texts say Go and Mo — not always 1.4 GB.)
V.sizeUnits = function () { return [V.t('B'), V.t('KB'), V.t('MB'), V.t('GB'), V.t('TB')]; };
V.fmtSize = function (b) { var u = V.sizeUnits(); if (!b) return '0 ' + u[0]; var i = Math.min(4, Math.floor(Math.log(b) / Math.log(1024))), dg = i > 1 ? 1 : 0; return V.num(b / Math.pow(1024, i), { minimumFractionDigits: dg, maximumFractionDigits: dg }) + ' ' + u[i]; };
V.initials = function (s) {
  // Numbered channels keep their number, so "NFL 05", "EVENT 12" and "PPV 03" read "NFL 5", "E 12", "PPV 3" (not "N0", "E1", "P0").
  var m = /^([A-Za-zÀ-￿][\wÀ-￿+&']*(?:\s+[A-Za-zÀ-￿][\wÀ-￿+&']*)*)\s*[#-]?\s*0*(\d{1,3})$/.exec(String(s || '').replace(/\s+(?:HD|FHD|UHD|4K|SD)$/i, '').trim());
  if (m) {
    var w = m[1].split(/\s+/);
    var pre = w.length === 1 ? (w[0].replace(/[^\wÀ-￿+]/g, '').length <= 3 ? w[0] : w[0][0] + (/\+$/.test(w[0]) ? '+' : '')) : w.slice(0, 2).map(function (x) { return x[0]; }).join('');
    return (pre.toUpperCase() + ' ' + (m[2] || '0')).trim();
  }
  // (An emoji is two signs to a script: the first of them alone was a box with a question mark in it. 3.4.0)
  var pic = /[\ud800-\udbff][\udc00-\udfff]/.exec(String(s || ''));
  return String(s || '?').replace(/[^\w\sÀ-￿]|[\ud800-\udfff]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0]; }).join('').toUpperCase() || (pic ? pic[0] : '?');
};
V.epLabel = function (it) { return it && it.s != null ? 'S' + it.s + ':E' + it.e : ''; };

// ---------- storage on this device
V.ls = {
  get: function (k, d) { try { var v = localStorage.getItem('ip.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set: function (k, v) { try { localStorage.setItem('ip.' + k, JSON.stringify(v)); } catch (e) {} },
  del: function (k) { try { localStorage.removeItem('ip.' + k); } catch (e) {} },
  /** This tab only, until it's closed: session(k) reads, session(k, v) writes. */
  session: function (k, v) {
    var set = arguments.length > 1;
    if (set) (V._sess || (V._sess = {}))[k] = v; // (also kept in memory, for when the browser blocks sessionStorage)
    try { if (set) { sessionStorage.setItem('ip.' + k, JSON.stringify(v)); return v; } var x = sessionStorage.getItem('ip.' + k); return x == null ? null : JSON.parse(x); } catch (e) { return set ? v : (V._sess || {})[k]; }
  },
};
V.idb = (function () {
  var dbp = null;
  function db() {
    if (!dbp) dbp = new Promise(function (res, rej) {
      if (!window.indexedDB) return rej(new Error('no indexedDB'));
      var r = indexedDB.open('iptv-player', 2);
      r.onupgradeneeded = function () { var d = r.result; if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv'); if (!d.objectStoreNames.contains('dl')) d.createObjectStore('dl'); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
    return dbp;
  }
  function op(store, mode, fn) {
    return db().then(function (d) { return new Promise(function (res, rej) { var tx = d.transaction(store, mode); var r = fn(tx.objectStore(store)); tx.oncomplete = function () { res(r && r.result); }; tx.onerror = function () { rej(tx.error); }; tx.onabort = function () { rej(tx.error || new Error('aborted')); }; }); });
  }
  return {
    get: function (k, store) { return op(store || 'kv', 'readonly', function (s) { return s.get(k); }).catch(function () { return undefined; }); },
    set: function (k, v, store) { return op(store || 'kv', 'readwrite', function (s) { return s.put(v, k); }).catch(function () {}); },
    del: function (k, store) { return op(store || 'kv', 'readwrite', function (s) { return s.delete(k); }).catch(function () {}); },
    all: function (store) { return op(store || 'kv', 'readonly', function (s) { return s.getAll(); }).catch(function () { return []; }); },
    keys: function (store) { return op(store || 'kv', 'readonly', function (s) { return s.getAllKeys(); }).catch(function () { return []; }); },
  };
})();

// ---------- this device
V.device = (function () {
  var id = V.ls.get('device');
  if (!id) { id = V.uid(); V.ls.set('device', id); }
  var ua = navigator.userAgent;
  var touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  // A TV by name — or an Android device that's neither a phone nor touched: a TV box, or an app someone wrapped around
  // the site for their TV, whose web view says only "Android" (a tablet has a touch screen). Or a device with no
  // pointer at all.
  var tv = /Tizen|SMART-TV|SmartTV|Web0S|webOS|NetCast|BRAVIA|AFT[A-Z]|CrKey|GoogleTV|Google TV|Android TV|AndroidTV|HbbTV|Viera|Roku|PlayStation|Xbox|SHIELD|Chromecast|MiTV|MIBOX|BeyondTV/i.test(ua) ||
    (/Android/.test(ua) && !/Mobile/.test(ua) && !touch) ||
    (!touch && !!window.matchMedia && matchMedia('(any-pointer: none)').matches);
  // (3.4.0: a TV first: a Fire TV stick says "Mobile" too, and was "Chrome on Android phone" among the screens to control. And an iPad says it's a Mac, which has no touch screen.)
  var os = /iPhone/.test(ua) ? 'iPhone' : /iPad|Macintosh.*Mobile/.test(ua) || (/Macintosh/.test(ua) && touch) ? 'iPad' : /Android/.test(ua) ? (tv ? V.t('Android TV') : /Mobile/.test(ua) ? V.t('Android phone') : V.t('Android tablet')) : /PlayStation/.test(ua) ? 'PlayStation' : /Xbox/.test(ua) ? 'Xbox' : tv ? 'TV' : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? V.t('Windows PC') : /CrOS/.test(ua) ? 'Chromebook' : V.t('Computer');
  var br = /SuperstationTV/.test(ua) ? '' /* (the app in tv-apps/: no browser to speak of) */ : /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return { id: id, tv: tv, touch: touch, ios: /iPhone|iPad/.test(ua) || (/Macintosh/.test(ua) && touch), name: V.ls.get('deviceName') || (br ? V.t('{br} on {os}', { br: br, os: os }) : os) };
})();

// ---------- events
V._ev = {};
V.on = function (n, fn) { (V._ev[n] = V._ev[n] || []).push(fn); return function () { V.off(n, fn); }; };
V.off = function (n, fn) { V._ev[n] = (V._ev[n] || []).filter(function (x) { return x !== fn; }); };
V.emit = function (n, d) { (V._ev[n] || []).slice().forEach(function (fn) { try { fn(d); } catch (e) { console.error(e); } }); };

// ---------- server calls
/**
 * A phone's Back (its button, or a swipe from the side) closes what's open on the page — a menu, a sheet, the video full
 * screen — and the page stays. It went a page back under it, and the sheet closed with it. A browser that knows Back is for
 * closing (CloseWatcher: Chrome on Android) is told what's open; elsewhere (an iPhone) an entry in the history, with the
 * page's own address, stands for it: Back takes that one.
 * V.overBack(close): something has opened, `close` is what Back does. → what to call when it has been closed another way.
 */
V.overBack = (function () {
  var open = [], due = 0; // (what's open, the last one on top; when we went a step back ourselves)
  var marked = function () { try { return !!(history.state && history.state.over); } catch (e) { return false; } };
  var mark = function () { try { if (!marked()) history.pushState({ over: 1 }, '', location.href); } catch (e) {} };
  // (Closed with its own button: its entry goes too, or the next Back would seem to do nothing. Not at once: a choice in it often opens a page.)
  // (Once: with two things closed in the same moment — the player, and its settings open over it — the second step went a page back, or out of the app.)
  var tidy = function () { if (!open.length && marked() && Date.now() - due > 800) { due = Date.now(); history.back(); } };
  window.addEventListener('popstate', function () {
    if (Date.now() - due < 800) { due = 0; return; }
    if (!open.length || marked()) return;
    var o = open.pop();
    if (open.length) mark();
    o.close();
  });
  var over = function (close) {
    var none = function () {};
    // (And a PlayStation's ○, which the browser keeps to itself: from a film it went to the page before the film's, and out of
    // a menu or the subtitles too. 3.4.0)
    var unheard = /PlayStation/.test(navigator.userAgent);
    if (!unheard && (!V.device || !V.device.touch || V.tvMode)) return none;
    if (window.CloseWatcher) {
      var w = null;
      try { w = new window.CloseWatcher(); } catch (e) { return none; }
      w.onclose = function () { if (w) { w = null; close(); } };
      return function () { var x = w; w = null; if (x) x.destroy(); };
    }
    if (!window.history || !history.pushState) return none;
    var o = { close: close };
    open.push(o); mark();
    return function () { var i = open.indexOf(o); if (i < 0) return; open.splice(i, 1); setTimeout(tidy, 80); };
  };
  /** The entry on top stands for something open: a page opened from it takes its place (ui.js). */
  over.marked = marked;
  return over;
})();

/** What was asked before the app was here to ask it (early.js), once: the answer that's coming, or null. */
V.askedAhead = function (path) {
  var q = window._ahead, p = q && q[path];
  if (!p) return null;
  delete q[path];
  return Date.now() - q.at < 30000 ? p : null;
};
V.api = function (path, opts) {
  opts = opts || {};
  var offline = function (e) { var err = new Error(navigator.onLine === false ? V.en('You’re offline.') : V.en('Can’t reach the server.')); err.offline = true; err.cause = e; return err; };
  var h = { 'X-App': '1' };
  if (S.conn) h['X-Conn'] = S.conn;
  if (S.profile && S.profile.id) h['X-Pid'] = S.profile.id; // (the profile this page shows: another tab may have switched — server.js)
  var body = opts.body;
  // (Playing an episode: its series goes along, so a server that has just restarted — and doesn't know the episode
  // until its series is read again — can read it: server.js itemAsync.)
  if (body && typeof body === 'object' && body.k && body.sk === undefined && /^\/api\/play\//.test(path) && V.entry) { var ent = V.entry(body.k); if (ent && ent.sk) body.sk = ent.sk; }
  if (body !== undefined && !(body instanceof Blob) && !(body instanceof ArrayBuffer) && typeof body !== 'string') { h['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
  var send = function () { return fetch(path, { method: opts.method || (body !== undefined ? 'POST' : 'GET'), headers: Object.assign(h, opts.headers || {}), body: body, keepalive: !!opts.keepalive, credentials: 'same-origin', signal: opts.signal }); };
  // (Anything but a plain answer — another profile was chosen since, the server just restarting: asked as usual.)
  var ahead = body === undefined && !opts.method && V.askedAhead(path);
  return (ahead ? ahead.then(function (r) { return r.ok ? r : send(); }, send) : send())
    .catch(function (e) { if (e && e.name === 'AbortError') throw e; throw offline(e); }) // (a cancelled request stays a cancel, which V.fail says nothing about)
    .then(function (r) {
      if (opts.raw) return r;
      if (r.status === 401 && !opts.allow401) { V.emit('signedout'); }
      // (Removed by the admin: the page says why, and for how long — realtime.js 'kicked' does the same.)
      if (r.status === 403 && r.headers && r.headers.get && r.headers.get('X-Banned')) V.emit('banned');
      // (The connection dropping half-way through the answer is the network too, not a bug.)
      return r.text().catch(function (e) { if (e && e.name === 'AbortError') throw e; throw offline(e); }).then(function (t) {
        var j = null;
        try { j = t ? JSON.parse(t) : null; } catch (e) {}
        // The server is starting up (a big catalogue still being put together): it didn't do anything with this
        // request, so ask again in a few seconds — for up to about four minutes — instead of showing an error.
        // (The same while the server restarts — an update being applied: a few seconds, so asked again every 2 s for up to
        // about two minutes. lib/front.js answers for it meanwhile.)
        if (r.status === 503 && j && j.restarting && !opts.noWait && (opts._tries || 0) < 60) {
          return new Promise(function (ok) { setTimeout(ok, 2000); }).then(function () { return V.api(path, Object.assign({}, opts, { _tries: (opts._tries || 0) + 1 })); });
        }
        if (r.status === 503 && j && j.starting && (opts._tries || 0) < 48) {
          if (V.loadMsg && V.$('#loading') && !V.$('#loading').hidden) V.loadMsg(V.t('The server is starting up — getting the channels and films ready…'));
          return new Promise(function (ok) { setTimeout(ok, 5000); }).then(function () { return V.api(path, Object.assign({}, opts, { _tries: (opts._tries || 0) + 1 })); });
        }
        if (!r.ok) {
          // (No message from the app: a proxy in front of it — Cloudflare — answered instead. Say what that means.)
          var plain = { 502: V.t('The server couldn’t be reached just now (or it’s restarting). Try again in a moment.'), 503: V.t('The server is busy or restarting. Try again in a moment.'), 504: V.t('The server took too long to answer. Try again in a moment.'), 520: V.t('The server gave an unexpected answer. Try again in a moment.'), 521: V.t('The server is down or restarting. Try again in a moment.'), 522: V.t('The server took too long to answer. Try again in a moment.'), 523: V.t('The server can’t be reached just now.'), 524: V.t('The server took too long to answer (more than 100 seconds). It may still be working on it — check again in a minute.') }[r.status];
          var err = new Error((j && j.error) || plain || V.en('Server error {status}', { status: r.status })); err.status = r.status; if (!j && plain && r.status !== 504 && r.status !== 524) err.down = true;
          // (Answered by the proxy in front of the server, not the app: nothing in the app to fix — not reported as a bug.)
          if (!j && plain) err.proxy = true;
          // (The profile this page had open was closed meanwhile — on another tab or device on this browser, or its PIN
          // has to be entered again: "Who's watching?" again, see main.js, rather than every call failing.)
          if (r.status === 403 && j && /^Choose a profile first/.test(j.error || '')) { err.noProfile = true; if (S.profile) V.emit('noprofile'); }
          // A read that the proxy answered for (the server restarting, a blip between them): asked once more, quietly.
          var isGet = !opts.method || opts.method === 'GET';
          if (err.down && isGet && body === undefined && !opts.noWait && !opts._again) return new Promise(function (ok) { setTimeout(ok, 1500); }).then(function () { return V.api(path, Object.assign({}, opts, { _again: true })); });
          throw err;
        }
        return j;
      });
    });
};
V.put = function (path, body) { return V.api(path, { method: 'PUT', body: body }); };
V.del = function (path, body) { return V.api(path, { method: 'DELETE', body: body }); };

// ---------- feedback
V.announce = function (text) { var el = V.$('#sr-live'); if (!el) return; el.textContent = ''; setTimeout(function () { el.textContent = text; }, 50); };
V.toast = function (msg, o) {
  o = o || {};
  var box = V.$('#toasts') || V._toasts;
  if (!box) return;
  V._toasts = box;
  // (Over an open dialog, not under it: "Couldn't save" stood dimmed behind the box it was about, and Undo couldn't be pressed.)
  var dl = V.$$('dialog[open]').pop(), on = dl && dl.showModal ? dl : document.body;
  if (box.parentNode !== on) on.appendChild(box);
  var t = document.createElement('div');
  if (V.crumb) V.crumb('toast', (o.error ? 'error: ' : '') + msg);
  t.className = 'toast' + (o.error ? ' error' : '');
  t.setAttribute('role', o.error ? 'alert' : 'status');
  t.innerHTML = '<span>' + V.esc(msg) + '</span>' + (o.action ? '<button class="toast-act">' + (V.tvMode ? '<span class="toast-dn" aria-hidden="true">▼</span> ' : '') + V.esc(o.action.label) + '</button>' : '') + '<button class="toast-x" aria-label="' + V.t('Dismiss') + '">' + V.icon('x') + '</button>';
  // (Gone with the remote on it: back to where that was. tv.js)
  var close = function () { t.classList.add('out'); setTimeout(function () { var on = t.contains(document.activeElement); t.remove(); if (on && V.leaveNote && !V.leaveNote() && V.tvMode) V.focusNear(); }, 250); };
  if (o.action) t.querySelector('.toast-act').onclick = function () { o.action.fn(); close(); };
  t.querySelector('.toast-x').onclick = close;
  // The same message again (saving twice, say) takes the old one's place instead of stacking up.
  t._said = (o.error ? '!' : '') + msg + (o.action ? '|' + o.action.label : '');
  Array.prototype.slice.call(box.children).forEach(function (x) { if (x._said === t._said) x.remove(); });
  box.appendChild(t);
  // At most three at once: the oldest plain ones go first (ones waiting for an answer stay a little longer).
  var plain = Array.prototype.filter.call(box.children, function (x) { return x !== t && x._said && !x.querySelector('.toast-act'); });
  while (box.children.length > 3 && plain.length) plain.shift().remove();
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(close, o.ms || (o.action ? (V.tvMode ? 12000 : 8000) : 4200));
  return close;
};
V.fail = function (e) {
  if (e && e.name === 'AbortError') return;
  if (e && e.noProfile && V._noProfile) return; // ("Who's watching?" is on its way: main.js 'noprofile')
  console.warn(e);
  V.toast(V.tm((e && e.message) || String(e)), { error: true }); // (a message from the server is in English: in the app's language when its file has it)
  // A failure that isn't the server saying no or the network being down is a bug: report it (errors.js).
  // (3.0.9: nor the server saying "not now" (503: restarting for longer than it's asked again for, converting as much
  // as it may) or "not here" (501: no ffmpeg) — the server doesn't count those as errors of its own either.)
  if (V.reportError && e && !e.offline && !e.proxy && !(e.status && (e.status < 500 || e.status === 501 || e.status === 503))) V.reportError('shown', e instanceof Error ? e : { message: String((e && e.message) || e) }, e.status ? { status: e.status } : {});
};

// ---------- dialogs (native <dialog>, so focus and Escape work everywhere)
V.dialog = function (o) {
  return new Promise(function (resolve) {
    var d = document.createElement('dialog');
    d.className = 'dlg' + (o.wide ? ' wide' : '') + (o.cls ? ' ' + o.cls : '');
    if (o.title) d.setAttribute('aria-label', o.title);
    d.innerHTML = (o.title ? '<header class="dlg-h"><h2>' + V.esc(o.title) + '</h2><button class="icon-btn dlg-x" data-x aria-label="' + V.t('Close') + '">' + V.icon('x') + '</button></header>' : '') +
      '<div class="dlg-b"></div>' + (o.actions && o.actions.length ? '<footer class="dlg-f"></footer>' : '');
    var b = d.querySelector('.dlg-b');
    if (typeof o.body === 'string') b.innerHTML = o.body; else if (o.body) b.appendChild(o.body);
    var done = false;
    var veil = null, escKey = null, offBack = null;
    // (What had focus before, to go back to when it closes: browsers without <dialog> — and older TVs — leave focus
    // nowhere, so a remote's arrows have nothing to move from.)
    var before = document.activeElement;
    var finish = function (v) {
      if (done) return; done = true; try { d.close(); } catch (e) {}
      if (V._toasts && V._toasts.parentNode === d) document.body.appendChild(V._toasts); // (a message shown over it stays)
      d.remove(); if (veil) veil.remove(); if (escKey) document.removeEventListener('keydown', escKey, true); if (offBack) offBack();
      var nowhere = function () { var a = document.activeElement; return !a || a === document.body; };
      if (nowhere() && before && before !== document.body && before.focus && document.documentElement.contains(before)) { try { before.focus({ preventScroll: true }); } catch (e) {} }
      // (From the player's menu, which closed as this opened: the button it belongs to. Nothing had the focus, and a remote's Back left the video. 3.4.0)
      if (nowhere() && before && before.closest && before.closest('.vp-menu') && V.player && V.player.toMenuButton) V.player.toMenuButton();
      // (Opened from something that has gone since — a note, a line drawn again: a remote goes on from the nearest thing. 3.2.0)
      if (nowhere() && V.tvMode) setTimeout(function () { if (nowhere() && !V.$('dialog[open]') && !V.$('.popmenu') && !(V.leaveNote && V.leaveNote()) && V.focusNear) V.focusNear(); }, 120);
      if (o.onClose) { try { o.onClose(v); } catch (e) { console.error(e); } } resolve(v); // (a page's onClose that throws mustn't leave whoever waits on the dialog hanging)
    };
    (o.actions || []).forEach(function (a) {
      var btn = document.createElement('button');
      btn.className = 'btn' + (a.primary ? ' primary' : '') + (a.danger ? ' danger' : '');
      btn.type = 'button';
      btn.textContent = a.label;
      btn.onclick = function () {
        if (!a.fn) return finish(a.value);
        var r;
        try { r = a.fn(d, finish); } catch (e) { return V.fail(e); }
        if (r && r.then) { btn.disabled = true; r.then(function (v) { if (v !== false) finish(v === undefined ? a.value : v); else btn.disabled = false; }, function (e) { btn.disabled = false; V.fail(e); }); } else if (r !== false) finish(r === undefined ? a.value : r);
      };
      d.querySelector('.dlg-f').appendChild(btn);
    });
    // A click on the dimmed backdrop closes it, but not the second click of a double-click that just opened it (it
    // lands on the backdrop), nor a drag that started inside it (selecting text in a box) and ended outside.
    var opened = Date.now(), downOut = false;
    var outside = function (e, el) { if (e.type === 'mousedown') { downOut = e.target === el; return false; } return e.target === el && downOut && Date.now() - opened > 500 && o.dismiss !== false; };
    d.addEventListener('mousedown', function (e) { outside(e, d); });
    d.addEventListener('click', function (e) { if (e.target.closest('[data-x]')) finish(null); if (outside(e, d)) finish(null); });
    d.addEventListener('cancel', function (e) { e.preventDefault(); if (o.dismiss !== false) finish(null); });
    d._finish = finish;
    // Going to another page (Back on a remote or phone) closes it: it belongs to the page it was opened on.
    d._routeClose = function () { if (o.dismiss !== false && Date.now() - opened > 400) finish(null); };
    d._dismiss = function () { if (o.dismiss !== false) finish(null); }; // (the Back button on a TV remote)
    document.body.appendChild(d);
    if (d.showModal) d.showModal();
    else {
      // Browsers without <dialog> (Safari before 15.4, some TVs): centre it over a dimmed page ourselves.
      d.setAttribute('open', '');
      d.className += ' dlg-fallback';
      veil = document.createElement('div');
      veil.className = 'dlg-veil';
      veil.onmousedown = function (e) { outside(e, veil); };
      veil.onclick = function (e) { if (outside(e, veil)) finish(null); };
      document.body.insertBefore(veil, d);
      // Escape closes only the top dialog (each one listens, so the others must not hear it too).
      escKey = function (e) {
        if (!(e.key === 'Escape' || e.keyCode === 27) || V.$$('dialog[open]').pop() !== d) return;
        e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        if (o.dismiss !== false) finish(null);
      };
      document.addEventListener('keydown', escKey, true);
    }
    if (o.dismiss !== false && !(window.CloseWatcher && d.showModal)) offBack = V.overBack(function () { finish(null); }); // (the browser does it for a <dialog> where it can)
    if (o.onOpen) o.onOpen(d, finish);
    var f = d.querySelector('[autofocus]') || d.querySelector('.dlg-b input, .dlg-b select, .dlg-b textarea, .dlg-b button, .dlg-f .primary');
    // (3.0.10: on a phone, without scrolling to it: "Customise your home page" opened in the middle of what explains it.)
    if (f) setTimeout(function () { if (V.device && V.device.touch && !V.tvMode) f.focus({ preventScroll: true }); else f.focus(); }, 30);
  });
};
// (3.0.10: a phone's keyboard covers the page rather than making it shorter, and a dialog stayed in the middle of the whole
// screen: what was being typed, or Save and Send under it, was behind the keys. While it's up, dialogs keep to what's left:
// web/css/p21.css.)
(function () {
  var vv = window.visualViewport, de = document.documentElement;
  if (!vv || !vv.addEventListener || !de.style.setProperty) return;
  var look = function () {
    // (A page zoomed in with two fingers shows less of itself too: that's no keyboard.)
    var up = Math.abs((vv.scale || 1) - 1) < 0.05 && window.innerHeight - vv.height > 140;
    de.classList.toggle('kb', up);
    if (up) { de.style.setProperty('--vvh', Math.round(vv.height) + 'px'); de.style.setProperty('--vvt', Math.round(vv.offsetTop) + 'px'); }
  };
  vv.addEventListener('resize', look);
  vv.addEventListener('scroll', look);
})();
V.confirm = function (text, o) {
  o = o || {};
  return V.dialog({ title: o.title || V.t('Are you sure?'), body: '<p>' + V.esc(text) + '</p>', actions: [{ label: o.cancel || V.t('Cancel'), value: false }, { label: o.ok || V.t('OK'), primary: !o.danger, danger: !!o.danger, value: true }] }).then(function (v) { return !!v; });
};
V.prompt = function (title, o) {
  o = o || {};
  return V.dialog({
    title: title,
    body: (o.text ? '<p>' + V.esc(o.text) + '</p>' : '') + '<label class="field"><span>' + V.esc(o.label || '') + '</span><input class="input" data-v type="' + (o.type || 'text') + '" value="' + V.esc(o.value || '') + '" placeholder="' + V.esc(o.placeholder || '') + '" ' + (o.max ? 'maxlength="' + o.max + '"' : '') + ' autofocus></label>',
    actions: [{ label: V.t('Cancel'), value: null }, { label: o.ok || V.t('OK'), primary: true, fn: function (d) { return d.querySelector('[data-v]').value; } }],
    onOpen: function (d, finish) { d.querySelector('[data-v]').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); finish(e.target.value); } }); },
  });
};

/** A small popup menu next to a button. items: [{label, icon, fn, danger, checked, sep}] */
/**
 * Whole areas of the app the admin has switched off (Admin → Playback → Features): S.settings.off = { messages: true, … }.
 * One place decides what that hides: an area's pages (the router sends them Home), links to those pages and anything
 * marked data-area="…" (hidden by a class on <body>: web/css), and menu items tagged `area`. Each area's own file
 * checks V.areaOff() for what it adds to other pages.
 */
/** The admin, or a profile the admin gave the manager role (channels, list refreshes, error reports, screen-time requests). */
V.canManage = function () { return !!(S.profile && (S.profile.admin || (S.profile.manager && !S.profile.kids))); };
V.AREAS = { messages: [], multiview: ['multiview'], trailers: ['trailers'], moods: ['mood', 'together'], viewing: ['viewing', 'review'], wishlist: ['wishlist'], queue: [], follow: ['follow'], themes: [], rightnow: [], people: ['person'], reviews: [], adbreaks: [], logos: [] };
// (A guest's visit isn't kept: these are the household's own, and the server turns a guest away from them. They were in its launcher and
// on its pages all the same, and led Home, or to "Guests can't do that". 3.4.0)
var NOT_GUESTS = { messages: 1, wishlist: 1, follow: 1 };
V.areaOff = function (area) { var o = S.settings && S.settings.off; return !!(o && o[area] === true) || !!(NOT_GUESTS[area] && S.profile && S.profile.guest); };
/** May this profile watch together with somebody? (Switched off for everyone in Admin, and not for a guest.) */
V.canParty = function () { return !!(S.settings && S.settings.allowParties !== false && S.profile && !S.profile.guest); };
V.pageOff = function (name) { for (var a in V.AREAS) if (V.AREAS.hasOwnProperty(a) && V.AREAS[a].indexOf(name) >= 0 && V.areaOff(a)) return true; return false; };
V.applyAreas = function () {
  var b = document.body, a;
  for (a in V.AREAS) if (V.AREAS.hasOwnProperty(a)) b.classList.toggle('off-' + a, V.areaOff(a));
  // (Looks: a look outside the short list gives way to the standard one, and comes back when they're on again.)
  if (V.applyTheme && V.themeWanted && V.themeWanted !== 'auto') V.applyTheme(V.themeWanted);
  // Messages off: the button at the top is for alerts only (new episodes, wishlist arrivals).
  var mb = V.$('.msg-btn');
  if (mb) { var mo = V.areaOff('messages'); mb.setAttribute('href', mo ? '#/messages/alerts' : '#/messages'); mb.setAttribute('aria-label', mo ? V.t('New for you') : V.t('Messages')); mb.title = mo ? V.t('New for you') : V.t('Messages'); }
  if (V.updateUnread) V.updateUnread();
};
V.menu = function (anchor, items, o) {
  o = o || {};
  items = items.filter(function (it) { return it && !(it.area && V.areaOff(it.area)); });
  V.closeMenus();
  var m = document.createElement('div');
  m.className = 'popmenu' + (o.cls ? ' ' + o.cls : '');
  m.setAttribute('role', 'menu');
  m.innerHTML = items.filter(Boolean).map(function (it, i) {
    if (it.sep) return '<div class="pm-sep" role="separator"></div>';
    if (it.header) return '<div class="pm-h">' + V.esc(it.header) + '</div>';
    // (Several side by side, each a picture with its name: the profiles in the profile menu. it.row: [{ label, art, fn }])
    if (it.row) return '<div class="pm-row" role="group" aria-label="' + V.esc(it.label) + '">' + it.row.map(function (x, j) { return '<button class="pm-p" role="menuitem" data-i="' + i + '" data-j="' + j + '" aria-label="' + V.esc(x.says || x.label) + '">' + x.art + '<span>' + V.esc(x.label) + '</span></button>'; }).join('') + '</div>';
    return '<button class="pm-i' + (it.danger ? ' danger' : '') + '" role="' + (it.checked !== undefined ? 'menuitemcheckbox' : 'menuitem') + '"' + (it.checked !== undefined ? ' aria-checked="' + !!it.checked + '"' : '') + ' data-i="' + i + '">' +
      (it.icon ? V.icon(it.icon) : '') + '<span>' + V.esc(it.label) + '</span>' + (it.checked ? V.icon('check', 'pm-c') : '') + (it.hint ? '<small>' + V.esc(it.hint) + '</small>' : '') + '</button>';
  }).join('');
  // (Opened from something in a dialog: in that dialog, which is on top of the whole page — a menu on the page was drawn
  // behind it. 3.0.10. A browser without <dialog> has it as part of the page: there, just higher.)
  var dlg = anchor.closest && anchor.closest('dialog[open]');
  if (dlg && !dlg.showModal) m.style.zIndex = 1002;
  (dlg && dlg.showModal ? dlg : document.body).appendChild(m);
  var r = anchor.getBoundingClientRect(), box = null;
  // (Something longer than what shows of it — an eight-hour programme in the guide: by the part of it that's to be seen.
  // Its options were in the far corner of the screen, over the channels' names. 3.2.0)
  if (r.left < 0 || r.right > window.innerWidth) {
    for (box = anchor.parentNode; box && box !== document.body && box.nodeType === 1; box = box.parentNode) if (box.scrollWidth > box.clientWidth + 2 && getComputedStyle(box).overflowX !== 'visible') break;
    var bx = box && box.nodeType === 1 && box !== document.body ? box.getBoundingClientRect() : { left: 0, right: window.innerWidth }, bl = Math.max(r.left, bx.left, 0), br = Math.min(r.right, bx.right, window.innerWidth);
    if (br > bl) r = { left: bl, right: br, top: r.top, bottom: r.bottom, width: br - bl, height: r.height };
  }
  var mw = m.offsetWidth, mh = m.offsetHeight;
  var left = o.align === 'left' ? r.left : r.right - mw;
  left = V.clamp(left, 8, window.innerWidth - mw - 8);
  var top = r.bottom + 6;
  if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
  // (o.beside: on a TV, a card's options are next to the card, not over it.)
  if (o.beside && r.width < window.innerWidth * 0.45) {
    var right = r.right + 14 + mw < window.innerWidth - 8 ? r.right + 14 : r.left - 14 - mw >= 8 ? r.left - 14 - mw : 0;
    if (right) { left = right; top = V.clamp(r.top, 8, Math.max(8, window.innerHeight - mh - 8)); }
  } else if (o.beside && top < r.bottom && top + mh > r.top) left = V.clamp(r.right - mw, 8, window.innerWidth - mw - 8); // (over it all the same: at its end, so its name is still to be seen)
  m.style.left = left + 'px';
  m.style.top = top + 'px';
  m.addEventListener('click', function (e) {
    if (dlg) e.stopPropagation(); // (a press for the menu, not for what the dialog does with its own)
    var b = e.target.closest('[data-i]');
    if (!b) return;
    var it = items.filter(Boolean)[+b.dataset.i];
    if (it && it.row) it = it.row[+b.dataset.j];
    V.closeMenus();
    if (it && it.fn) it.fn();
  });
  // Arrow keys (a TV remote) stay inside the menu.
  m.addEventListener('keydown', function (e) {
    var step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (step) {
      e.preventDefault(); e.stopPropagation();
      // (Things side by side are one stop on the way: the one that was last on, or the first.)
      var here = document.activeElement, row = here && here.closest ? here.closest('.pm-row') : null;
      if (row) row._on = here;
      var list = V.$$('.pm-i, .pm-row', m).map(function (x) { return x.classList.contains('pm-row') ? x._on || V.$('.pm-p', x) : x; }), i = list.indexOf(here);
      var n = list[(i + step + list.length) % list.length];
      if (n) n.focus();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Tab') {
      e.preventDefault(); e.stopPropagation();
      var p = document.activeElement, to = p && p.classList.contains('pm-p') ? e.key === 'ArrowLeft' || e.shiftKey ? p.previousElementSibling : p.nextElementSibling : null;
      if (to) { to.focus(); if (to.scrollIntoView) to.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    }
  });
  m._anchor = anchor;
  m._offBack = V.overBack(function () { V.closeMenus(); });
  setTimeout(function () { var f = m.querySelector('.pm-i, .pm-p'); if (f) f.focus(); }, 20);
  return m;
};
/**
 * A drop-down list (<select>) as one of the app's menus, for a TV remote: a TV's browser — or an app wrapped around
 * the site — often can't open a page's drop-down list with the remote, or walks it without saying so. OK on one opens
 * this instead: its choices (under their headings), the current one ticked and focused; picking one sets the list and
 * tells the page, as choosing in the drop-down would. (3.0.10: in a dialog too, so Filter's genre and years can be chosen
 * with a TV's remote: OK did nothing there on TVs that don't open a page's own list.)
 */
V.selectMenu = function (sel) {
  if (!sel || sel.disabled) return false;
  var items = [], cur = null;
  Array.prototype.forEach.call(sel.children, function (n) {
    var add = function (o) {
      if (o.disabled || o.hidden) return;
      var it = { label: o.textContent, checked: o.selected, fn: function () { if (sel.value === o.value) return; sel.value = o.value; var ev; try { ev = new Event('change', { bubbles: true }); } catch (x) { ev = document.createEvent('Event'); ev.initEvent('change', true, false); } sel.dispatchEvent(ev); } };
      if (o.selected) cur = items.length;
      items.push(it);
    };
    if (n.tagName === 'OPTGROUP') { items.push({ header: n.label }); Array.prototype.forEach.call(n.children, add); } else if (n.tagName === 'OPTION') add(n);
  });
  if (!items.length) return false;
  var m = V.menu(sel, items, { align: sel.getAttribute('data-menu') || 'left' });
  m.classList.add('pm-select');
  m.setAttribute('aria-label', sel.getAttribute('aria-label') || V.t('Choose'));
  if (cur !== null) setTimeout(function () { var b = m.querySelector('[data-i="' + cur + '"]'); if (b) { b.focus(); b.scrollIntoView({ block: 'nearest' }); } }, 30);
  return true;
};
V.closeMenus = function (by) { V.$$('.popmenu').forEach(function (m) { var a = m._anchor; V._menuClosed = { a: a, by: by || null, t: Date.now() }; m.remove(); if (m._offBack) m._offBack(); if (a && document.activeElement === document.body) a.focus(); }); };
/**
 * On a TV, a drop-down list clicked (a remote's pointer mode) or tapped opens the app's own menu too, in the look's
 * colours: the TV's own list is drawn by the TV in white or black, whatever the look (web pages can't colour it).
 * Clicking the list again while its menu is open closes it.
 */
(function () {
  var own = function (e) {
    var sel = e.target && e.target.closest && e.target.closest('select');
    if (!sel || !V.tvMode || sel.multiple || sel.disabled) return;
    if (e.type === 'mousedown' && e.button !== 0) return;
    e.preventDefault();
    var c = V._menuClosed;
    if (c && c.a === sel && c.by && sel.contains(c.by) && Date.now() - c.t < 500) return; // (that click closed its menu)
    try { sel.focus({ preventScroll: true }); } catch (x) { sel.focus(); }
    V.selectMenu(sel);
  };
  document.addEventListener('mousedown', own, true);
  document.addEventListener('touchend', own, { capture: true, passive: false });
})();
// (With a finger, a tap beside a menu closes it and does no more: it opened the film behind it too, or the menu again when
// the tap was on its own button.)
var tapped = 0;
document.addEventListener('click', function (e) {
  if (!tapped || Date.now() - tapped > 800) return;
  tapped = 0; e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); else e.stopPropagation();
}, true);
// (Without Pointer Events — iPhones before iOS 13, older TVs — a press outside is a mousedown or a touchstart.)
(window.PointerEvent ? ['pointerdown'] : ['mousedown', 'touchstart']).forEach(function (ev) {
  document.addEventListener(ev, function (e) {
    if (ev !== 'mousedown') tapped = 0;
    if (e.target && e.target.closest && e.target.closest('.popmenu')) return;
    if (!V.tvMode && (e.pointerType === 'touch' || ev === 'touchstart') && V.$('.popmenu')) tapped = Date.now();
    V.closeMenus(e.target);
  }, true);
});
// (Escape closes only the menu, not the dialog it was opened from as well.)
document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && V.$('.popmenu')) { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); else e.stopPropagation(); V.closeMenus(); } }, true);

V.copy = function (text, msg) {
  var done = function () { V.toast(msg || V.t('Copied')); };
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(done, function () { V.prompt(V.t('Copy this'), { value: text }); });
  var ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); done(); } catch (e) { V.prompt(V.t('Copy this'), { value: text }); }
  ta.remove();
};
V.download = function (name, data, type) {
  var blob = data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
};
V.loadScript = (function () {
  var cache = {};
  // (A library is kept by the browser for a month: one that was changed is asked for by another address, or a TV went on with the old one. 3.4.0)
  var NEWER = { '/vendor/mpegts.js': '?v=2' };
  var one = function (src) { return new Promise(function (res, rej) { var s = document.createElement('script'); s.src = src + (NEWER[src] || ''); s.async = true; s.onload = res; s.onerror = function () { s.remove(); rej(new Error(V.en('Couldn’t load {src}', { src: src }))); }; document.head.appendChild(s); }); };
  return function (src) {
    // (A script that didn't arrive — the connection blinked: once more after a second, before saying so.)
    if (!cache[src]) cache[src] = one(src).catch(function () { return new Promise(function (ok) { setTimeout(ok, 1000); }).then(function () { return one(src); }); }).catch(function (e) { delete cache[src]; throw e; });
    return cache[src];
  };
})();

// Artwork with a fallback to initials (one listener for the whole page).
V.art = function (src, name, cls) {
  return '<div class="' + (cls || 'art') + '">' + (src ? '<img src="' + V.esc(src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-fallback="' + V.esc(V.initials(name)) + '">' : '<span class="ini">' + V.esc(V.initials(name)) + '</span>') + '</div>';
};
// (A text box marked data-selall selects its text when it's entered: an address or key to copy.)
document.addEventListener('focusin', function (e) { var t = e.target; if (t && t.hasAttribute && t.hasAttribute('data-selall') && t.select) { try { t.select(); } catch (x) {} } });
// A picture that doesn't load: try the other source (TMDB ↔ provider), then a tinted tile with the title.
document.addEventListener('error', function (e) {
  var img = e.target;
  if (!img || img.tagName !== 'IMG') return;
  // (data-rm: taken out altogether. Marked that way, not with a handler written into the HTML: the page's security
  // policy doesn't run those.)
  if (img.hasAttribute('data-rm')) { if (img.parentNode) img.parentNode.removeChild(img); return; }
  // (First of all its other picture, when it has one: an episode's still has no tile to fall back to.)
  if (img.dataset.alt) { var a = img.dataset.alt; img.removeAttribute('data-alt'); img.src = a; return; }
  // Any other picture that doesn't load (backdrops, episode stills): hide it rather than show a broken-image icon.
  if (img.dataset.fallback === undefined) { img.style.visibility = 'hidden'; img.setAttribute('data-hid', ''); return; }
  var s = document.createElement('span');
  s.className = 'ini';
  s.textContent = img.dataset.fallback;
  var title = img.dataset.title;
  var parent = img.parentNode;
  img.replaceWith(s);
  // A poster that's missing becomes a plain title card: the name, large, instead of initials.
  if (title && parent && !parent.querySelector('.card-tt')) { s.hidden = true; var t = document.createElement('span'); t.className = 'card-tt big'; t.textContent = title; parent.insertBefore(t, s.nextSibling); }
}, true);

// …and shown again when that same picture is later given something that does load (a backdrop, the next seek preview).
document.addEventListener('load', function (e) {
  var img = e.target;
  if (img && img.tagName === 'IMG' && img.hasAttribute('data-hid')) { img.removeAttribute('data-hid'); img.style.visibility = ''; }
}, true);

/** A colour that stays stable for a string (used behind text-only cards). */
V.tint = function (s) { var h = parseInt(V.hash(String(s)).slice(0, 6), 36) % 360; return 'hsl(' + h + ',35%,28%)'; };

V.avatar = function (i, cls) {
  // An uploaded photo: "img:<profile id>:<version>"
  if (typeof i === 'string' && i.indexOf('img:') === 0) {
    var parts = i.split(':');
    return '<span class="avatar photo ' + (cls || '') + '"><img src="/api/avatar/' + encodeURIComponent(parts[1]) + '?v=' + encodeURIComponent(parts[2] || '') + '" alt="" decoding="async"></span>';
  }
  var A = window.AVATARS;
  var n = A ? ((+i || 0) % A.count + A.count) % A.count : 0;
  return '<span class="avatar ' + (cls || '') + '">' + (A ? A.svg(n) : '') + '</span>';
};
