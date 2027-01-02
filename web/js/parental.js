/* Parental locks (Admin → Channels): locked channels, categories and titles arrive without their stream addresses.
   Entering the parental PIN unlocks them on this device for 30 minutes; the server checks it too. */
'use strict';
V.parental = (function () {
  var until = 0, timer = null;
  var lockedOf = function (it) {
    if (!it) return false;
    if (it.lk) return true;
    if (it.t === 'catchup') return lockedOf(V.entry(it.catchupOf));
    if (it.sk) { var show = V.entry(it.sk); return !!(show && show.lk); }
    return false;
  };
  var isOpen = function () { return until > Date.now(); };
  // The server's "until" in this device's time: TVs and set-top boxes often have a clock that's off by hours, and a
  // clock ahead of the server's by 30 minutes counted a fresh unlock as over at once (the PIN was asked every time).
  var local = function (r) { return r.until && r.now ? Date.now() + (r.until - r.now) : (r.until || 0); };

  // Once unlocked: fetch the locked items' addresses and listings and fill them in (and again after each catalogue load).
  function fill() {
    if (!isOpen() || !S.items) return Promise.resolve();
    var keys = S.items.filter(function (it) { return it.lk && !it.u && it.t !== 'show'; }).map(function (it) { return it.k; });
    if (!keys.length) return Promise.resolve();
    var chunks = [];
    for (var i = 0; i < keys.length; i += 400) chunks.push(keys.slice(i, i + 400));
    return Promise.all(chunks.map(function (c) {
      return V.api('/api/parental/items?keys=' + c.map(encodeURIComponent).join(',')).then(function (r) {
        r.items.forEach(function (x) { var it = V.entry(x.k); if (!it) return; ['u', 'a', 'h', 'E'].forEach(function (f) { if (x[f] !== undefined) it[f] = x[f]; }); });
        V.epg.inject(r.guide);
        if (r.until) until = local(r);
      });
    })).then(function () { V.emit('parental'); });
  }
  // When the 30 minutes are up: take the addresses away again.
  function close() {
    until = 0;
    if (S.items) S.items.forEach(function (it) { if (it.lk) { delete it.u; delete it.a; delete it.h; } });
    V.emit('parental');
  }
  function schedule() { clearTimeout(timer); if (isOpen()) timer = setTimeout(close, Math.min(until - Date.now() + 500, 2147483000)); }

  // (3.4.0: on the number pad, as a profile's PIN: it was a text box, which brings up a TV's own keyboard — or nothing at all.)
  function ask(it, error) {
    if (S.profile && S.profile.kids) { V.toast(V.t('That’s locked.'), { error: true }); return Promise.resolve(false); }
    if (!S.settings.parentalPin) { V.toast(V.t('That’s locked, and no parental PIN has been set yet. Ask the admin (Admin → Channels).'), { error: true, ms: 7000 }); return Promise.resolve(false); }
    return V.pinPad(S.profile, error, {
      title: V.t('Parental PIN'), icon: 'lock',
      note: (it && it.n ? V.t('“{n}” is locked.', { n: it.n }) : V.t('This is locked.')) + ' ' + V.t('Enter the parental PIN to unlock what’s locked on this device for 30 minutes.'),
    }).then(function (pin) {
      if (!pin) return false;
      return V.api('/api/parental/unlock', { body: { pin: pin } }).then(function (r) {
        until = local(r);
        schedule();
        return fill().then(function () { return true; });
      }).catch(function (e) { if (e && (e.status === 403 || e.status === 429)) return ask(it, e.message); V.fail(e); return false; });
    });
  }

  // Playing something locked asks for the PIN first.
  var guard = function (name) {
    var orig = V[name];
    if (!orig || orig._parental) return;
    V[name] = function (it, o) {
      var args = arguments, self = this;
      // (o._addr: the player is up already, and the address it asked for turned out to be locked.)
      if (lockedOf(it) && !isOpen()) { ask(it).then(function (ok) { if (ok) orig.apply(self, args); else if (o && o._addr) V.closePlayer(); }); return; }
      return orig.apply(self, args);
    };
    V[name]._parental = true;
  };
  var checked = '';
  V.on('catalog', function () {
    // (Once per profile: is this device still unlocked from before a reload?)
    var pid = S.profile ? S.profile.id : '';
    if (pid && checked !== pid) { checked = pid; until = 0; V.api('/api/parental').then(function (r) { if (r.until) { until = local(r); schedule(); fill(); } }).catch(function () {}); return; }
    if (isOpen()) fill();
  });
  guard('play'); guard('playCatchup');
  // Lists that show "Locked" in place of what's on: draw them again.
  // (3.4.0: a film's or series' page too, unlocked by pressing Play: back from the film it still said it was locked. A moment
  // later, behind the film.)
  V.on('parental', function () {
    var shut = function () { return /^#\/title\//.test(location.hash) && V.$('#view [data-unlock]'); };
    if (/^#\/(live|radio|guide|channel)/.test(location.hash)) V.router.refresh();
    else if (shut()) setTimeout(function () { if (shut()) V.router.refresh(); }, 1200);
  });

  return {
    open: function (it) { return !lockedOf(it) || isOpen(); },
    locked: lockedOf,
    until: function () { return until; },
    unlock: function (it) { return ask(it); },
    /** The server says it's locked, and this page didn't know: locked since, or unlocked before the server was restarted. The PIN, and then it plays. */
    again: function (it, o) { var u = V.unit(it); u.lk = 1; until = 0; V.play(it, o); },
    lock: function () { V.api('/api/parental/lock', { method: 'POST' }).catch(function () {}); close(); },
  };
})();
