/* "Who's watching?" — pick, add and set up profiles; PIN entry. */
'use strict';

// (Sent to the server and kept by these names; shown through V.t.)
V.INTERESTS = ['Action', 'Adventure', 'Animation', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Family', 'Fantasy', 'History', 'Horror', 'Music', 'Mystery', 'Romance', 'Science Fiction', 'Thriller', 'War', 'Western', 'Reality', 'Sport', 'News', 'Kids'];
/** The same for a kids profile: not the ones it has nothing of (3.0.10: a child was asked whether it likes horror) — but one already ticked stays, to untick. */
V.interestsFor = function (kids, has) { return V.INTERESTS.filter(function (g) { return !kids || ['Crime', 'Horror', 'Thriller', 'War'].indexOf(g) < 0 || (has || []).indexOf(g) >= 0; }); };

V.showProfiles = function () {
  var scr = V.$('#profiles');
  V.$('#shell').hidden = true;
  V.$('#player-layer').hidden = true;
  scr.hidden = false;
  document.body.classList.remove('watching', 'mini-playing');
  var b = S.boot;
  var brand = b.brand || {};
  document.title = brand.name || V.t('Who’s watching?');
  if (b.firstRun) {
    scr.innerHTML = '<div class="pf-wrap"><div class="pf-brand">' + V.esc(brand.name || '') + '</div><h1>' + V.t('Welcome') + '</h1><p class="pf-lead">' + V.t('Create the first profile. It becomes the <b>admin</b> — the only one who can add playlists, change the site password and manage everyone’s profiles. It needs a PIN so nobody else can open the admin settings.') + '</p><div class="pf-form"></div></div>';
    V.profileForm(V.$('.pf-form', scr), { first: true });
    return;
  }
  var last = V.ls.get('lastProfile');
  scr.innerHTML = '<div class="pf-wrap"><div class="pf-brand">' + V.esc(brand.name || '') + '</div><h1>' + V.t('Who’s watching?') + '</h1><ul class="pf-grid' + (b.profiles.length < 7 ? ' pf-few' : '') + '" role="list">' +
    b.profiles.map(function (p) {
      return '<li><button class="pf" data-id="' + p.id + '"' + (p.id === last ? ' data-last' : '') + ' aria-label="' + V.esc(p.name) + (p.hasPin ? ', ' + V.t('PIN protected') : '') + (p.kids ? ', ' + V.t('kids profile') : '') + '">' + V.avatar(p.avatar, 'xl') +
        // (2.9: the lock after the name and "Admin" as a label like "Kids" — nothing on top of the picture; and which
        // profile was used last here, said in words — it's the one a remote starts on.)
        '<span class="pf-nl"><span class="pf-n">' + V.esc(p.name) + '</span>' + (p.hasPin ? '<span class="pf-lock" aria-hidden="true">' + V.icon('lock') + '</span>' : '') + '</span>' +
        (p.kids || p.admin ? '<span class="pf-tags">' + (p.kids ? '<span class="pf-kids">' + V.t('Kids') + '</span>' : '') + (p.admin ? '<span class="pf-admin">' + V.t('Admin') + '</span>' : '') + '</span>' : '') +
        (p.id === last && b.profiles.length > 1 ? '<span class="pf-last">' + V.t('Last watched') + '</span>' : '') + '</button></li>';
    }).join('') +
    '<li><button class="pf add" data-add aria-label="' + V.t('Add a profile') + '"><span class="avatar xl add-av">' + V.icon('plus') + '</span><span class="pf-n">' + V.t('Add profile') + '</span></button></li></ul>' +
    '<div class="pf-foot"><button class="btn ghost" data-signout>' + V.icon('logout') + ' ' + V.t('Sign out of this device') + '</button></div></div>';
  scr.onclick = function (e) {
    var p = e.target.closest('[data-id]');
    if (p) return V.selectProfile(p.dataset.id);
    if (e.target.closest('[data-add]')) return V.addProfileDialog();
    // (Asked first, as in the profile menu: a child's press here had the whole family type the site password with a remote.)
    if (e.target.closest('[data-signout]')) V.signOut();
  };
  var f = V.$('[data-last]', scr) || V.$('.pf', scr);
  if (f) setTimeout(function () { f.focus(); }, 30);
};

/** This device signed out: asked first, as the site password is needed to come back. */
V.signOut = function () {
  V.confirm(V.t('Sign out of this device? You’ll need the site password to come back.'), { ok: V.t('Sign out') }).then(function (ok) { if (ok) return V.api('/api/logout', { method: 'POST' }).then(function () { location.replace('/'); }); }).catch(V.fail);
};

/** Is a PIN typed here remembered (the box under it)? As it was left; not by itself on a device a child uses too: theirs was a press away from then on, for half a year. (3.4.0) */
V.pinKept = function () { return V.ls.get('pinRemember', !V.ls.get('kidUsed', false)); };
V.selectProfile = function (id, pin) {
  if (V._selecting) return V._selecting;
  V._selecting = V._selectProfile(id, pin);
  V._selecting.then(function () { V._selecting = null; }, function () { V._selecting = null; });
  return V._selecting;
};
V._selectProfile = function (id, pin) {
  var p = S.boot.profiles.filter(function (x) { return x.id === id; })[0];
  return V.api('/api/profiles/' + id + '/select', { body: pin === undefined ? {} : { pin: pin, remember: V.pinKept() }, allow401: true }).then(function () {
    V.ls.set('lastProfile', id);
    if (S.profile && S.profile.id !== id) S.profile = null; // (an app that didn't finish opening left the last one there)
    return V.enterApp();
  }, function (e) {
    if (e.status === 401 && p && p.hasPin) return V.pinPad(p).then(function (pin2) { if (pin2 !== null) return V._selectProfile(id, pin2); });
    // (Wrong PIN: said once, in the pad — not also in a toast underneath it.)
    if (e.status === 403 || e.status === 429) { if (p && p.hasPin) return V.pinPad(p, e.message).then(function (pin3) { if (pin3 !== null) return V._selectProfile(id, pin3); }); V.toast(V.tm(e.message), { error: true }); return; }
    V.fail(e);
  });
};

/**
 * A big number pad for PINs (works with a TV remote, a keyboard and touch). Resolves to the PIN or null.
 * o.title: another question than this profile's PIN (choosing a new one: settings.js), and nothing to remember.
 * o.note: a line under it; o.icon: in place of the profile's picture (3.4.0: the parental PIN, which was a text box a TV's remote couldn't type in).
 */
V.pinPad = function (p, error, o) {
  return V.dialog({
    title: o && o.title ? o.title : V.t('Enter the PIN for {name}', { name: p.name }), cls: 'pin-dlg',
    body: (o && o.note ? '<p class="dim">' + V.esc(o.note) + '</p>' : '') + '<div class="pin-av">' + (o && o.icon ? V.icon(o.icon, 'big') : V.avatar(p.avatar, 'lg')) + '</div><div class="pin-dots" aria-live="polite"></div>' + '<p class="err center" role="alert"' + (error ? '' : ' hidden') + '>' + V.esc(V.tm(error || '')) + '</p>' + // (the server's words, in the app's language when its file has them; 3.4.0: with a number in them too, "Try again in 5 min")
      (error && !(o && o.title) ? '<p class="dim small center">' + (p.admin ? V.t('Forgotten? A new one can be given where the server is started: see “I’ve forgotten the site password, or a PIN” in the README.') : V.t('Forgotten? The admin can give it a new one: Admin → Profiles.')) + '</p>' : '') +
      '<input class="pin-input" type="password" inputmode="numeric" autocomplete="off" maxlength="8" aria-label="' + V.t('PIN') + '" autofocus>' +
      (o && o.title ? '' : '<label class="check pin-remember"><input type="checkbox" data-remember' + (V.pinKept() ? ' checked' : '') + '><span>' + V.t('Remember on this device') + '</span></label>') +
      '<div class="pin-keys">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 'del', 0, 'ok'].map(function (k) { return '<button class="pin-k' + (k === 'ok' ? ' primary' : '') + '" data-k="' + k + '" aria-label="' + (k === 'del' ? V.t('Delete') : k === 'ok' ? V.t('OK') : k) + '">' + (k === 'del' ? V.icon('back') : k === 'ok' ? V.icon('check') : k) + '</button>'; }).join('') + '</div>',
    onOpen: function (d, finish) {
      var inp = V.$('.pin-input', d), dots = V.$('.pin-dots', d);
      var draw = function () { dots.innerHTML = Array.from({ length: Math.max(4, inp.value.length) }, function (_, i) { return '<i class="' + (i < inp.value.length ? 'on' : '') + '"></i>'; }).join('') + (inp.value ? '<span class="sr-only">' + V.tn(inp.value.length, '{n} digit', '{n} digits') + '</span>' : ''); }; // (the dots, for who hears them: 3.4.0)
      draw();
      // (3.4.0: OK with too few digits did nothing at all, and said nothing.)
      var few = function () { if (inp.value.length >= 4) return; var er = V.$('.err', d); er.hidden = false; er.textContent = V.t('A PIN is 4 to 8 digits.'); };
      inp.addEventListener('input', function () { inp.value = inp.value.replace(/\D/g, '').slice(0, 8); draw(); });
      var rem = V.$('[data-remember]', d);
      if (rem) rem.addEventListener('change', function (e) { V.ls.set('pinRemember', e.target.checked); });
      // (3.2.0: the same press of Enter went on to the button the pad was opened from, and "Change PIN" opened it again.)
      inp.addEventListener('keydown', function (e) { if (e.key !== 'Enter') return; e.preventDefault(); if (inp.value.length >= 4) finish(inp.value); });
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') few(); });
      // A TV: starts on the 5, in the middle, nearest to all the others; the remote's own number keys work from any of them.
      if (V.tvMode) {
        setTimeout(function () { var five = V.$('[data-k="5"]', d); if (five && !inp.value) five.focus(); }, 60);
        d.addEventListener('keydown', function (e) { if (e.target === inp || !/^[0-9]$/.test(e.key || '')) return; e.preventDefault(); if (inp.value.length < 8) { inp.value += e.key; draw(); }
          // (Typed on the remote's own keys, OK is next: it pressed the 5 that had been chosen to begin with. 3.4.0)
          var okK = V.$('[data-k=ok]', d); if (okK) okK.focus(); });
      }
      d.addEventListener('click', function (e) {
        var b = e.target.closest('[data-k]');
        if (!b) return;
        var k = b.dataset.k;
        if (k === 'del') inp.value = inp.value.slice(0, -1);
        else if (k === 'ok') { few(); if (inp.value.length >= 4) finish(inp.value); return; }
        else if (inp.value.length < 8) inp.value += k;
        draw();
        if (!V.device.touch && !V.tvMode && !V.device.tv) inp.focus(); // (on a TV the focus stays on the key just pressed: the hidden box can't be left with the arrows)
      });
    },
  });
};

/**
 * Choose a picture. Resolves to an avatar number, or { upload: <JPEG data URL> } for a photo (when opts.upload),
 * or null.
 */
V.avatarPicker = function (current, opts) {
  opts = opts || {};
  var A = window.AVATARS;
  return V.dialog({
    title: V.t('Choose a picture'), wide: true, cls: 'av-dlg',
    body: (opts.upload ? '<div class="av-upload"><label class="btn">' + V.icon('plus') + ' ' + V.t('Use a photo') + '<input type="file" accept="image/*" data-photo hidden></label><span class="dim small">' + V.t('or pick one below') + '</span></div>' : '') +
      '<div class="tabs av-tabs" role="tablist">' + A.categories.map(function (c, i) { return '<button class="tab' + (i === 0 ? ' on' : '') + '" data-cat="' + i + '">' + V.esc(V.t(c.name)) + '</button>'; }).join('') + '</div><div class="av-grid"></div>',
    onOpen: function (d, finish) {
      var grid = V.$('.av-grid', d);
      var show = function (ci) {
        var c = A.categories[ci];
        var html = '';
        for (var i = c.from; i <= c.to; i++) html += '<button class="av-pick' + (i === current ? ' on' : '') + '" data-av="' + i + '" title="' + V.esc(A.name(i)) + '" aria-label="' + V.esc(A.name(i)) + '">' + V.avatar(i, 'lg') + '</button>';
        grid.innerHTML = html;
        V.$$('[data-cat]', d).forEach(function (b) { b.classList.toggle('on', +b.dataset.cat === ci); });
      };
      var curCat = A.categories.findIndex(function (c) { return current >= c.from && current <= c.to; });
      show(curCat >= 0 ? curCat : 0);
      if (V.tvMode) setTimeout(function () { var on = V.$('.av-pick.on', d) || V.$('.av-pick', d); if (on) on.focus(); }, 60); // (it started on the cross that closes it)
      d.addEventListener('click', function (e) { var b = e.target.closest('[data-cat]'); if (b) show(+b.dataset.cat); var a = e.target.closest('[data-av]'); if (a) finish(+a.dataset.av); });
      var ph = V.$('[data-photo]', d);
      if (ph) ph.onchange = function () {
        var f = ph.files && ph.files[0];
        if (!f) return;
        V.squareImage(f, 320).then(function (url) { finish({ upload: url }); }).catch(function () { V.toast(V.t('That picture couldn’t be read. Try a JPG or PNG.'), { error: true }); });
      };
    },
  });
};

/** The form for a new profile (also used for the very first, admin, profile). */
V.profileForm = function (host, o) {
  var A = window.AVATARS;
  var avatar = Math.floor(Math.random() * (A ? A.count : 1));
  var langs = S.boot.languages || [];
  var defaults = S.boot.defaultLangs || [];
  var defNames = defaults.map(function (c) { var l = langs.filter(function (x) { return x.code === c; })[0]; return l ? l.name : c; }).join(', ');
  host.innerHTML = '<form class="pf-edit"><button type="button" class="pf-av-btn" data-av aria-label="' + V.t('Change picture') + '">' + V.avatar(avatar, 'xl') + '<span class="pf-av-edit">' + V.icon('edit') + '</span></button>' +
    '<div class="pf-fields"><label class="field"><span>' + V.t('Name') + '</span><input class="input" name="name" maxlength="24" required autocomplete="off" autofocus></label>' +
    '<label class="field"><span>' + (o.first ? V.t('PIN (required, 4–8 digits)') : V.t('PIN (optional, 4–8 digits)')) + '</span><input class="input" name="pin" type="password" inputmode="numeric" pattern="\\d{4,8}" maxlength="8"' + (o.first ? ' required' : '') + ' autocomplete="new-password"></label>' +
    (o.first ? '' : '<label class="check"><input type="checkbox" name="kids"><span>' + V.t('Kids profile — only children’s titles and channels, with an age limit the admin can change') + '</span></label>' +
      (S.profile && S.profile.admin ? '<label class="field" data-age hidden><span>' + V.t('Age limit') + '</span><select class="input" name="maxCert">' + [[0, V.t('Little kids (G, TV-Y)')], [1, V.t('Kids (PG, TV-PG)')], [2, V.t('Teens (PG-13, TV-14)')]].map(function (a) { return '<option value="' + a[0] + '"' + (a[0] === 1 ? ' selected' : '') + '>' + a[1] + '</option>'; }).join('') + '</select></label>' : '')) +
    (langs.length ? '<details class="pf-more"><summary>' + (defaults.length ? V.t('Languages (default: {languages})', { languages: V.esc(defNames) }) : V.t('Languages')) + '</summary><p class="dim small">' + V.t('Only titles and channels in these languages are shown. Leave empty to use the default.') + '</p><div class="lang-pick">' + V.langChecks([]) + '</div></details>' : '') +
    '<details class="pf-more"><summary>' + V.t('What do you like? (helps recommendations)') + '</summary><div class="chips">' + V.INTERESTS.map(function (g) { return '<label class="chip-check"><input type="checkbox" name="interest" value="' + g + '"><span>' + V.t(g) + '</span></label>'; }).join('') + '</div></details>' +
    '<div class="err" role="alert"></div><div class="btn-row">' + (o.first ? '' : '<button type="button" class="btn" data-cancel>' + V.t('Cancel') + '</button>') + '<button class="btn primary">' + (o.first ? V.t('Create admin profile') : V.t('Add profile')) + '</button></div></div></form>';
  var f = V.$('form', host);
  V.$('[data-av]', host).onclick = function () { V.avatarPicker(avatar).then(function (i) { if (i !== null && i !== undefined) { avatar = i; V.$('[data-av]', host).innerHTML = V.avatar(avatar, 'xl') + '<span class="pf-av-edit">' + V.icon('edit') + '</span>'; } }); };
  var cancel = V.$('[data-cancel]', host);
  if (cancel) cancel.onclick = function () { if (o.onCancel) o.onCancel(); };
  // (Kids ticked: the kinds a kids profile isn't asked about go, and don't count.)
  var kb = V.$('[name=kids]', f);
  if (kb) kb.onchange = function () { var ag = V.$('[data-age]', f); if (ag) ag.hidden = !kb.checked; var ok = V.interestsFor(kb.checked); V.$$('[name=interest]', f).forEach(function (x) { var off = ok.indexOf(x.value) < 0; x.parentNode.hidden = off; if (off) x.checked = false; }); };
  if (kb && o.kids) { kb.checked = true; kb.onchange(); }
  var made = null; // (the profile, once it's there: pressing again after the list of them couldn't be read said its name was taken)
  f.onsubmit = function (e) {
    e.preventDefault();
    // (Read from the form's own fields: FormData can't be read on older TVs, and adding a profile — the first one too — failed there.)
    var fld = function (n) { return V.$('[name=' + n + ']', f); };
    var body = { name: (fld('name') || {}).value || '', avatar: avatar, pin: (fld('pin') || {}).value || '', kids: !!V.$('[name=kids]:checked', f), maxCert: (fld('maxCert') || {}).value, interests: V.$$('[name=interest]:checked', f).map(function (x) { return x.value; }), langs: V.$$('.lang-pick input:checked', host).map(function (x) { return x.value; }) };
    var btn = V.$('.btn.primary', f);
    btn.disabled = true;
    (made ? Promise.resolve(made) : V.api('/api/profiles', { body: body })).then(function (p) {
      made = p;
      return V.api('/api/boot').then(function (b) {
        S.boot = b;
        if (o.first) { V.ls.set('lastProfile', p.id); return V.enterApp(); }
        if (o.onDone) o.onDone(p);
      });
    }).catch(function (err) { V.$('.err', f).textContent = V.tm(err.message); btn.disabled = false; });
  };
};

V.langChecks = function (selected) {
  var langs = (S.boot && S.boot.languages) || [];
  var sel = new Set(selected || []);
  var common = ['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'ar', 'tr', 'ru', 'pl', 'hi', 'ur', 'zh', 'ja', 'ko', 'sv', 'no', 'da', 'fi', 'el', 'ro', 'hu', 'cs', 'sr', 'hr', 'fa', 'he', 'vi', 'th', 'id'];
  var first = langs.filter(function (l) { return common.indexOf(l.code) >= 0 || sel.has(l.code); });
  var rest = langs.filter(function (l) { return common.indexOf(l.code) < 0 && !sel.has(l.code); });
  var box = function (l) { return '<label class="chip-check"><input type="checkbox" value="' + l.code + '"' + (sel.has(l.code) ? ' checked' : '') + '><span>' + V.esc(V.langShown(l.code)) + (l.native && l.native !== V.langShown(l.code) ? ' <small>' + V.esc(l.native) + '</small>' : '') + '</span></label>'; };
  return '<div class="chips">' + first.map(box).join('') + '</div>' + (rest.length ? '<details><summary class="small">' + V.t('More languages') + '</summary><div class="chips">' + rest.map(box).join('') + '</div></details>' : '');
};

/** then(profile): what comes after; without it, "Who's watching?" with the new one picked. (3.4.0: from Admin → Profiles that page came too, and threw the admin out of Admin.) */
V.addProfileDialog = function (then, kids) {
  var host = document.createElement('div');
  V.dialog({ title: V.t('Add a profile'), body: host, wide: true, onOpen: function (d, finish) {
    V.profileForm(host, { kids: kids, onCancel: function () { finish(); }, onDone: function (p) { finish(); if (then) return then(p); V.showProfiles(); var b = V.$('#profiles [data-id="' + p.id + '"]'); if (b) setTimeout(function () { b.focus(); }, 60); } });
  } });
};

/** Back to “Who’s watching?”. lock: also forget this profile's PIN on this device. */
/** What was asked on the page goes with its profile: "That's all for today" stood over "Who's watching?" when a profile was closed from elsewhere. (3.4.0) */
V.closeBoxes = function () { V.$$('dialog[open]').reverse().forEach(function (d) { if (d._finish) d._finish(null); }); };
V.leaveProfile = function (lock) {
  if (V.closeBoxes) V.closeBoxes();
  if (V.watch && V.watch.it) V.closePlayer();
  // The page's own clean-up too (multiview tiles would otherwise keep streaming behind "Who's watching?").
  if (V.pageCleanup) { try { V.pageCleanup(); } catch (e) {} V.pageCleanup = null; }
  V.rt.close();
  // (A setting changed just before is saved to this profile first, not to the next one picked.)
  V.flushPrefs().then(function () { return V.api('/api/profiles/leave', { body: { lock: !!lock } }); }).catch(function () {}).then(function () {
    S.profile = null; S.data = null; S.items = []; S.recs = null; S.recsAt = 0; V._recsLoading = null; V._details = null; S.socialCache = null; S.extra = new Map();
    V.epg.clear();
    // (3.0.9: the server can't be reached — a phone with no signal: the profiles as last known. The page was left as it
    // was with nobody's data in it, and every tap on it was an error, until it was loaded again.)
    return V.api('/api/boot').catch(function (e) { if (!S.boot || !S.boot.profiles) throw e; return S.boot; });
  }).then(function (b) { S.boot = b; V.applyTheme(V.ls.get('theme', 'midnight')); V.showProfiles(); });
};

/** Straight to another profile (the profile menu, the quick launcher): its PIN pad if it has one; cancelling it leaves "Who's watching?". */
V.switchProfile = function (id) {
  if (V.closeBoxes) V.closeBoxes();
  if (V.watch && V.watch.it) V.closePlayer();
  // The page's own clean-up too (multiview tiles would otherwise keep streaming behind "Who's watching?").
  if (V.pageCleanup) { try { V.pageCleanup(); } catch (e) {} V.pageCleanup = null; }
  V.rt.close();
  // As "Switch profile" does, then straight into the one picked (its PIN pad if it has one; cancelling it leaves
  // you on "Who's watching?").
  // (A setting changed just before is saved to this profile first, not to the one switched to.)
  V.flushPrefs().then(function () { return V.api('/api/profiles/leave', { body: {} }); }).catch(function () {}).then(function () {
    S.profile = null; S.data = null; S.items = []; S.recs = null; S.recsAt = 0; V._recsLoading = null; V._details = null; S.socialCache = null; S.extra = new Map();
    V.epg.clear();
    return V.api('/api/boot').catch(function (e) { V.fail(e); return S.boot; }); // (as in V.leaveProfile: not a page with nothing behind it)
  }).then(function (b) { S.boot = b; V.showProfiles(); return V.selectProfile(id); }).catch(V.fail);
}

/** A file → a centred square JPEG data URL of size×size (photos are shrunk before they're sent). */
V.squareImage = function (file, size) {
  return new Promise(function (res, rej) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      var side = Math.min(img.naturalWidth, img.naturalHeight);
      if (!side) { URL.revokeObjectURL(url); return rej(new Error('empty')); }
      var c = document.createElement('canvas'); c.width = size; c.height = size;
      var g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
      URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg', 0.86));
    };
    img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('unreadable')); };
    img.src = url;
  });
};
