/* The whole TV app: remembers the server's address and opens it. Everything else is the server's own pages.
   (Plain old JavaScript on purpose: TVs from 2016 run this.) */
(function () {
  'use strict';
  var KEY = 'server';
  var $ = function (id) { return document.getElementById(id); };
  var ask = $('ask'), wait = $('wait'), addr = $('addr'), err = $('err'), go = $('go');
  var timer = null, going = false, tries = 0;
  var saved = function () { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } };
  var save = function (v) { try { localStorage.setItem(KEY, v); } catch (e) {} };

  // In French on a TV set to French. (The pages it opens have the languages the app has: this one only knows these few words.)
  var FR = {
    'ask-h': 'Où est votre serveur\u00a0?', 'ask-p': 'L’adresse à laquelle vous l’ouvrez dans un navigateur, par exemple <b>http://192.168.1.20:8080</b> ou <b>https://tv.example.com</b>',
    go: 'Ouvrir', 'wait-h': 'Ouverture de', 'wait-p': 'Pour changer l’adresse, appuyez maintenant sur <b>Haut</b> sur la télécommande.',
    'Looking for it…': 'Recherche…',
    'Nothing answered at {a}. It’s looked for again every few seconds, and opens by itself once it answers. If it doesn’t: check the address, and that this TV is on the same network as the server (or that the address works from outside).': 'Rien ne répond à {a}. L’appli réessaie toutes les quelques secondes et s’ouvrira dès que le serveur répondra. Sinon, vérifiez l’adresse, et que ce téléviseur est sur le même réseau que le serveur (ou que l’adresse fonctionne de l’extérieur).',
    'Nothing answered at {a}. Check the address, and that this TV is on the same network as the server (or that the address works from outside).': 'Rien ne répond à {a}. Vérifiez l’adresse, et que ce téléviseur est sur le même réseau que le serveur (ou que l’adresse fonctionne de l’extérieur).',
    'That doesn’t look like an address. It starts with http:// or https://': 'Cela ne ressemble pas à une adresse. Elle commence par http:// ou https://'
  };
  var fr = typeof navigator !== 'undefined' && /^fr/i.test(navigator.language || navigator.userLanguage || '');
  var t = function (s) { return fr && FR[s] || s; };
  if (fr) { document.documentElement.lang = 'fr'; ['ask-h', 'ask-p', 'go', 'wait-h', 'wait-p'].forEach(function (id) { $(id).innerHTML = FR[id]; }); }

  /** "192.168.1.20:8080" → "http://192.168.1.20:8080"; '' when it isn't an address. */
  function tidy(v) {
    // (What's after ? or # is dropped: an address copied from a browser's bar ends in #/home, and the server's icon is
    // looked for after it, which would then never be found.)
    v = String(v || '').replace(/^\s+|\s+$/g, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
    if (!v) return '';
    if (!/^https?:\/\//i.test(v)) v = 'http://' + v;
    return /^https?:\/\/[^\s\/?#]+(\/[^\s]*)?$/i.test(v) ? v : '';
  }
  function showAsk(message) {
    clearTimeout(timer); going = false; tries++; // (a check still under way no longer counts)
    wait.hidden = true; ask.hidden = false;
    addr.value = addr.value || saved();
    err.textContent = message || '';
    addr.focus();
  }
  /** Is the server there? Its icon is asked for (no sign-in needed), with a few seconds to answer. */
  function reachable(url, yes, no) {
    var img = new Image(), done = false;
    var end = function (ok) { if (done) return; done = true; clearTimeout(t); (ok ? yes : no)(); };
    var t = setTimeout(function () { end(false); }, 8000);
    img.onload = function () { end(true); };
    img.onerror = function () { end(false); };
    img.src = url + '/icon.svg?t=' + Date.now();
  }
  /** The address it opened last time didn't answer: looked for again every few seconds until it does or another is
      typed. (A TV just switched on opens this app before its network is up, and it stayed at this question.) */
  function lookAgain(url) {
    var mine = tries;
    var same = function () { return mine === tries && tidy(addr.value) === url; };
    timer = setTimeout(function () {
      if (same()) reachable(url, function () { if (same()) location.replace(url + '/'); }, function () { if (same()) lookAgain(url); });
    }, 5000);
  }
  function open(url) {
    // A new address while the last one is still being looked for replaces it (the old answer is then ignored, so it
    // can't open the address the person just corrected).
    var mine = ++tries;
    going = true;
    err.textContent = t('Looking for it…');
    reachable(url, function () { if (mine !== tries) return; save(url); location.replace(url + '/'); }, function () {
      if (mine !== tries) return;
      var known = url === saved();
      showAsk(t(known ? 'Nothing answered at {a}. It’s looked for again every few seconds, and opens by itself once it answers. If it doesn’t: check the address, and that this TV is on the same network as the server (or that the address works from outside).' : 'Nothing answered at {a}. Check the address, and that this TV is on the same network as the server (or that the address works from outside).').replace('{a}', url));
      if (known) lookAgain(url);
    });
  }
  function submit() {
    var url = tidy(addr.value);
    if (!url) { err.textContent = t('That doesn’t look like an address. It starts with http:// or https://'); return; }
    open(url);
  }
  go.onclick = submit;
  // (65376: Done on Samsung's on-screen keyboard.)
  addr.onkeydown = function (e) { if (e.keyCode === 13 || e.keyCode === 65376) { e.preventDefault(); submit(); } };
  document.addEventListener('keydown', function (e) {
    // Up while it says "Opening…": change the address instead.
    if (!wait.hidden && (e.keyCode === 38 || e.key === 'ArrowUp')) { e.preventDefault(); showAsk(''); return; }
    // Left/right between the box and the button (TVs don't move the focus themselves).
    if (!ask.hidden && e.keyCode === 39 && document.activeElement === addr && addr.selectionStart === addr.value.length) { e.preventDefault(); go.focus(); }
    if (!ask.hidden && e.keyCode === 37 && document.activeElement === go) { e.preventDefault(); addr.focus(); }
    // Back on this page: leave the app.
    if (e.keyCode === 10009 || e.keyCode === 461) {
      try { if (window.tizen && tizen.application) { tizen.application.getCurrentApplication().exit(); return; } } catch (x) {}
      try { if (window.PalmSystem && PalmSystem.platformBack) { PalmSystem.platformBack(); return; } } catch (x) {}
      try { window.close(); } catch (x) {}
    }
  });

  // (3.4.0: the server is asked for at once, while this still says "Opening…", and that for two seconds: it was three, every
  // time the TV's app was opened, and only then a look whether it's there.)
  var url = saved();
  if (!url) showAsk('');
  else {
    $('where').textContent = url.replace(/^https?:\/\//, '');
    wait.hidden = false;
    var mine = ++tries, there = false, up = false;
    var enter = function () { if (there && up && mine === tries) location.replace(url + '/'); };
    reachable(url, function () { there = true; enter(); }, function () { there = null; if (up && mine === tries) retry(); });
    var retry = function () { wait.hidden = true; ask.hidden = false; addr.value = url; open(url); };
    timer = setTimeout(function () { up = true; if (there === null) retry(); else enter(); }, 2000);
  }
})();
