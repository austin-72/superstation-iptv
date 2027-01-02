// (Which font file: as web/early.js does.)
(function(){try{var u=navigator.userAgent,m=/Chrom(?:e|ium)\/(\d+)/.exec(u);if(/PlayStation/.test(u)||m&&+m[1]<79||localStorage.getItem('ip.font')==='plain')document.documentElement.className+=' plain-font'}catch(e){}})();
// The sign-in page's script. (A file of its own: the page's security policy only runs scripts that come from this server.)
// Older TV browsers (before Chrome 42) have no fetch(): a small stand-in, enough for this page.
if (!window.fetch && window.Promise) window.fetch = function (url, o) {
  o = o || {};
  return new Promise(function (resolve, reject) {
    var x = new XMLHttpRequest();
    x.open(o.method || 'GET', url, true);
    var h = o.headers || {};
    for (var k in h) if (Object.prototype.hasOwnProperty.call(h, k)) x.setRequestHeader(k, h[k]);
    x.withCredentials = true;
    x.onload = function () { var t = x.responseText; resolve({ ok: x.status >= 200 && x.status < 300, status: x.status, json: function () { return new Promise(function (ok) { ok(t ? JSON.parse(t) : null); }); } }); };
    x.onerror = function () { reject(new TypeError('Failed to fetch')); };
    x.send(o.body || null);
  });
};
(function () {
  // The page's texts in its language: /lang/<code>.js put them in V.LANGS (in English there is none). See lib/i18n.js.
  function t(s, vars) {
    var T = (window.V && window.V.LANGS && window.V.LANGS[document.documentElement.lang]) || {};
    var x = Object.prototype.hasOwnProperty.call(T, s) ? T[s] : s;
    if (typeof x !== 'string') x = x[0];
    return x.replace(/\{(\w+)\}/g, function (m, k) { return vars && vars[k] != null ? vars[k] : m; });
  }
  // Signed in: into the app, at the page asked for. (A plain location.replace('/#/home') while already at /#/home only
  // moves to that spot on the page — the browser doesn't load it — so this page stayed until a refresh: then reload.)
  // (3.4.0: first, whether this browser kept the sign-in. With cookies switched off for this address the right password brought
  // the same empty page again, as often as it was typed. kept: what to do then; any other answer goes in, as ever.)
  function into(kept) {
    var go = function () {
      if (location.pathname === '/' && !location.search) location.reload();
      else location.replace('/' + location.hash);
    };
    fetch('/api/boot', { method: 'GET', headers: { 'X-App': '1' }, credentials: 'same-origin' }).then(function (r) { if (r.status === 401) kept(); else go(); }, go);
  }
  var NOT_KEPT = 'This browser doesn’t keep the sign-in. Allow cookies for this address (a private window may not), then try again.';
  var f = document.getElementById('f'), pw = document.getElementById('pw'), go = document.getElementById('go'), err = document.getElementById('err'), eye = document.getElementById('eye');
  eye.onclick = function () { var show = pw.type === 'password'; pw.type = show ? 'text' : 'password'; eye.setAttribute('aria-pressed', show); eye.setAttribute('aria-label', show ? t('Hide password') : t('Show password')); pw.focus(); };
  f.onsubmit = function (e) {
    e.preventDefault();
    go.disabled = true; err.textContent = '';
    fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-App': '1' }, body: JSON.stringify({ password: pw.value }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || (r.status >= 500 ? t('The server isn’t answering properly right now ({status}). Try again in a moment.', { status: r.status }) : 'Sign-in failed')); into(function () { err.textContent = t(NOT_KEPT); go.disabled = false; }); }); })
      .catch(function (x) {
        // (3.0.10: with a number in it — "Wait 5 min and try again" — it was looked for as it is, so never found.)
        var n = /(\d+) min\b/.exec(x.message || '');
        err.textContent = t(x instanceof TypeError ? 'Can’t reach the server.' : n ? x.message.replace(n[0], '{a} min') : x.message, { a: n && n[1] }); go.disabled = false; pw.select();
        document.getElementById('lost').classList.toggle('hide', x instanceof TypeError); }); // (the server's own words are English: t() has them in the page's language)
  };

  // Sign in with a phone: show a code (and QR code); a signed-in phone approves it.
  var pair = document.getElementById('pair'), timer = null, cur = null;
  function start(was) {
    var prev = was || (cur && cur.id) || '';
    try { prev = prev || sessionStorage.getItem('pairId') || ''; } catch (e) {}
    fetch('/api/pair/start', { method: 'POST', headers: { 'X-App': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ prev: prev }) }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'Couldn’t get a code.'); return j; }); }).then(function (j) {
      cur = j;
      try { sessionStorage.setItem('pairId', j.id); } catch (e) {}
      document.getElementById('code').textContent = j.code;
      document.getElementById('qr').innerHTML = j.qr;
      document.getElementById('plink').textContent = j.link.replace(/^https?:\/\//, '');
      document.getElementById('pwait').textContent = t('Waiting for your phone…');
      clearInterval(timer);
      timer = setInterval(poll, 2000);
      // (How long this code lasts: a new one comes by itself before it runs out.)
      clearInterval(start._tick);
      var renew = Date.now() + Math.max(60000, j.expires - Date.now() - 15000);
      var tick = function () { var s = Math.max(0, Math.round((renew - Date.now()) / 1000)); document.getElementById('pexp').textContent = t('A new code comes in {time}', { time: Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2) }); };
      tick(); start._tick = setInterval(tick, 1000);
      setTimeout(function () { if (cur === j) start(); }, Math.max(60000, j.expires - Date.now() - 15000));
    }).catch(function (e) {
      // Couldn't get a code (offline, or too many asked for): say so and try again in a little while.
      cur = null; clearInterval(timer);
      document.getElementById('pwait').textContent = t('{problem} Trying again shortly…', { problem: t(e instanceof TypeError || !e || !e.message ? 'Can’t reach the server.' : e.message) });
      clearTimeout(start._retry);
      start._retry = setTimeout(function () { if (!pair.classList.contains('hide') && !cur) start(); }, 20000);
    });
  }
  function poll() {
    if (!cur) return;
    var j0 = cur;
    fetch('/api/pair/' + cur.id + '?s=' + encodeURIComponent(cur.secret), { headers: { 'X-App': '1' } }).then(function (r) {
      // (Once only: the polls still on their way back for this code mustn't each ask for another — enough of them used
      // up this TV's share of codes, and it could only show "Too many sign-in codes".)
      if (r.status === 404 || r.status === 410) { if (cur === j0) { cur = null; clearInterval(timer); start(j0.id); } return; }
      return r.json().then(function (j) { if (j.ok) { clearInterval(timer); document.getElementById('pwait').textContent = t('Signed in!'); into(function () { document.getElementById('pwait').textContent = t(NOT_KEPT); }); } });
    }).catch(function () {});
  }
  function show(phone) {
    f.classList.toggle('hide', phone); pair.classList.toggle('hide', !phone);
    if (phone) { start(); document.getElementById('usepw').focus(); } else { clearInterval(timer); clearInterval(start._tick); cur = null; pw.focus(); }
  }
  // (On a phone, "your phone" is this one: the other device is what approves it.)
  if (/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) && Math.min(screen.width, screen.height) < 820) document.getElementById('usephone-t').textContent = t('Sign in with another device');
  document.getElementById('usephone').onclick = function () { show(true); };
  document.getElementById('usepw').onclick = function () { show(false); };
  // TVs: typing a password with a remote is no fun — start with the code.
  // (3.4.0: a console too, as in the app itself — core.js V.device. On a PlayStation it was the small box for the password, to be typed with a pad.)
  if (/SMART-TV|SmartTV|Tizen|Web0S|webOS|BRAVIA|AFT|CrKey|Google ?TV|Android ?TV|HbbTV|NetCast|Viera|AQUOS|PhilipsTV|PlayStation|Xbox|Roku|SHIELD|Chromecast|MiTV|MIBOX|BeyondTV/i.test(navigator.userAgent)) { document.documentElement.className += ' tv'; show(true); }
})();
