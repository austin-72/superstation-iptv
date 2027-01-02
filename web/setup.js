// The setup page's script (a new install: the site password and the admin profile). ES5, like login.js.
(function () {
  var f = document.getElementById('f'), pw = document.getElementById('pw'), name = document.getElementById('name'), pin = document.getElementById('pin');
  var go = document.getElementById('go'), err = document.getElementById('err'), eye = document.getElementById('eye'), pinEye = document.getElementById('pineye');
  // The page's texts in its language: /lang/<code>.js put them in V.LANGS (in English there is none). See lib/i18n.js.
  function t(s, vars) {
    var T = (window.V && window.V.LANGS && window.V.LANGS[document.documentElement.lang]) || {};
    var x = Object.prototype.hasOwnProperty.call(T, s) ? T[s] : s;
    if (typeof x !== 'string') x = x[0];
    return x.replace(/\{(\w+)\}/g, function (m, k) { return vars && vars[k] != null ? vars[k] : m; });
  }
  var eyeOf = function (b, el, on, off) { b.onclick = function () { var show = el.type === 'password'; el.type = show ? 'text' : 'password'; b.setAttribute('aria-pressed', show); b.setAttribute('aria-label', show ? t(off) : t(on)); el.focus(); }; };
  eyeOf(eye, pw, 'Show password', 'Hide password');
  eyeOf(pinEye, pin, 'Show PIN', 'Hide PIN'); // (3.4.0: a slip in it, typed once and unseen, shut its owner out of the new server)
  pin.addEventListener('input', function () { pin.value = pin.value.replace(/\D/g, '').slice(0, 8); });
  var say = function (msg, el) { err.textContent = t(msg); if (el) el.focus(); }; // (the server's own words too: they're English)
  f.onsubmit = function (e) {
    e.preventDefault();
    if (pw.value.length < 6) return say('Choose a site password of at least 6 characters.', pw);
    if (!name.value.trim()) return say('Give your profile a name.', name);
    if (!/^\d{4,8}$/.test(pin.value)) return say('The PIN is 4 to 8 digits.', pin);
    var tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (x) {}
    go.disabled = true; err.textContent = '';
    var x = new XMLHttpRequest();
    x.open('POST', '/api/setup', true);
    x.setRequestHeader('Content-Type', 'application/json');
    x.setRequestHeader('X-App', '1');
    x.onload = function () {
      var j = {};
      try { j = JSON.parse(x.responseText || '{}'); } catch (y) {}
      if (x.status >= 200 && x.status < 300) { location.replace('/?welcome=1#/setup'); return; }
      // (Set up from another device meanwhile: the sign-in page.)
      if (x.status === 409) { location.replace('/?signin=1'); return; }
      go.disabled = false;
      say(j.error || t('That didn’t work ({status}). Try again.', { status: x.status }));
    };
    x.onerror = function () { go.disabled = false; say('Can’t reach the server.'); };
    x.send(JSON.stringify({ password: pw.value, name: name.value.trim(), pin: pin.value, tz: tz }));
  };
})();
