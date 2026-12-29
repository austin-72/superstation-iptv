/* What only an admin opens — the Admin pages and the setup guide, a sixth of the app — is a script of its own (/admin.js:
   "admin" in web/order.json), fetched when one of them is opened. Every phone and TV in the house used to fetch and read it
   at every start. */
'use strict';
V.adminTabs = {};
// (Sections the other files add: [id, label, after which one]. These two are its own, named here for the command palette's list.)
V.adminExtraTabs = [['errors', V.t('Error reports'), 'stats'], ['channels', V.t('Channels'), 'lists']];
(function () {
  var waiting = [], here = false, asked = null;
  /** For what adds to a section Admin's own script draws: run once that is here, in this order. */
  V.onAdmin = function (fn) { if (here) fn(); else waiting.push(fn); };
  /** Admin's script, fetched once → a promise. */
  V.needAdmin = function () {
    return asked || (asked = new Promise(function (ok, no) {
      var s = document.createElement('script');
      s.src = '/admin.js?v=' + (window.APP_V || '');
      s.onload = function () {
        // (The server was updated under this page: what came belongs to the newer app. The page is opened again for it, once.)
        if (window.ADMIN_V && window.APP_V && window.ADMIN_V !== window.APP_V && !(V.watch && V.watch.it) && V.ls.session('adminFor') !== window.ADMIN_V) { V.ls.session('adminFor', window.ADMIN_V); location.reload(); return; }
        here = true;
        waiting.splice(0).forEach(function (fn) { fn(); });
        ok();
      };
      s.onerror = function () { asked = null; s.parentNode.removeChild(s); no(new Error(V.en('Can’t reach the server.'))); };
      document.head.appendChild(s);
    }));
  };
  // (The real ones take their places as the script runs.)
  ['admin', 'setup'].forEach(function (name) {
    V.route(name, function (view) {
      view.innerHTML = '<div class="spinner"></div>';
      V.needAdmin().then(function () { if (V.$('#view') === view) V.router.render(); }, function (e) { if (V.$('#view') === view) view.innerHTML = V.failed(e); });
    });
  });
})();
