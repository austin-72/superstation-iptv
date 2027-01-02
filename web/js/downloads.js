/* Downloads for watching offline. On https (or the server's own computer) videos are kept inside the app;
   otherwise they're saved as an MP4 file. In the original quality they come straight from the provider when it lets
   web pages read its files: as they are when the browser plays them, or turned into an MP4 in the browser (MKV,
   MPEG-TS, Dolby sound). Otherwise — or for a smaller copy — the server fetches and converts them. */
'use strict';
V.downloads = (function () {
  var queue = [];
  var active = null;
  var items = new Map(); // k -> record
  // (3.4.0: or through a worker: iPhones and iPads before iOS 26 can only write there, and had their downloads as files.)
  var canStore = function () { return !!(window.isSecureContext && navigator.storage && navigator.storage.getDirectory && window.FileSystemFileHandle && ('createWritable' in FileSystemFileHandle.prototype || (window.Worker && window.Blob && window.URL))); };
  var fileName = function (k) { return 'dl-' + k.replace(/[^\w-]/g, '_'); };
  /**
   * The file being written, in the app's own storage (3.4.0). In a worker it's written in place: what's there stays there when the app
   * is closed or the phone locks, and the download goes on from it. (A "writable" keeps nothing until it's closed: a film cut off at
   * 90 % began again from nothing, three times, and was then given up.) Where there's no worker for it, as before.
   * → { size: what's there already, keeps, write(bytes, or { position, data }), flush(), close(), abort() }
   */
  var WRITER = 'var h;function no(id,e){postMessage({id:id,no:{name:e&&e.name||"Error",message:String(e&&e.message||e)}})}onmessage=function(m){m=m.data;var ok=function(v){postMessage({id:m.id,ok:v})};try{' +
    'if(m.a==="open")navigator.storage.getDirectory().then(function(d){return d.getFileHandle(m.f,{create:true})}).then(function(f){if(!f.createSyncAccessHandle)throw new Error("none");return f.createSyncAccessHandle()}).then(function(x){h=x;return m.n<0?h.getSize():Promise.resolve(h.getSize()).then(function(s){if(s<=m.n)return s;return Promise.resolve(h.truncate(m.n)).then(function(){return m.n})})}).then(ok).catch(function(e){no(m.id,e)});' +
    'else if(m.a==="write"){var b=new Uint8Array(m.b),n=h.write(b,{at:m.at});if(n<b.length)throw{name:"QuotaExceededError",message:"quota"};ok(n)}' +
    'else if(m.a==="cut")Promise.resolve(h.truncate(m.n)).then(ok,function(e){no(m.id,e)});else if(m.a==="flush")Promise.resolve(h.flush()).then(ok,function(e){no(m.id,e)});' +
    'else Promise.resolve(h&&h.flush()).then(function(){return h&&h.close()}).then(ok,function(e){no(m.id,e)})}catch(e){no(m.id,e)}};';
  /** keep: how much of what's there is good; the rest goes. */
  function writer(name, keep) {
    var w = null, asked = {}, n = 0;
    var end = function () { if (w) { try { w.terminate(); } catch (e) {} w = null; } Object.keys(asked).forEach(function (i) { asked[i].no(new Error('closed')); }); asked = {}; };
    var ask = function (o, tr) { return new Promise(function (ok, no) { if (!w) return no(new Error('closed')); o.id = ++n; asked[n] = { ok: ok, no: no }; w.postMessage(o, tr || []); }); };
    var plain = function () {
      end();
      return navigator.storage.getDirectory().then(function (dir) { return dir.getFileHandle(name, { create: true }); }).then(function (fh) { return fh.createWritable(); }).then(function (x) {
        return { size: 0, keeps: false, write: function (d) { return x.write(d.data ? { type: 'write', position: d.position, data: d.data } : d); }, cut: function () { return Promise.resolve(); }, flush: function () { return Promise.resolve(); }, close: function () { return x.close(); }, abort: function () { return x.abort().catch(function () {}); } };
      });
    };
    try {
      var at = URL.createObjectURL(new Blob([WRITER], { type: 'text/javascript' }));
      w = new Worker(at);
      w.onmessage = function (e) { var a = asked[e.data.id]; URL.revokeObjectURL(at); if (!a) return; delete asked[e.data.id]; if (e.data.no) { var x = new Error(e.data.no.message); x.name = e.data.no.name; a.no(x); } else a.ok(e.data.ok); };
      w.onerror = end;
    } catch (e) { end(); }
    return ask({ a: 'open', f: name, n: keep || 0 }).then(function (size) {
      var pos = size, shut = function () { return ask({ a: 'close' }).then(end, function (e) { end(); throw e; }); };
      return { size: size, keeps: true,
        write: function (d) {
          var b = d.data || d, p = d.data ? d.position : pos;
          if (b.byteOffset || b.byteLength !== b.buffer.byteLength || d.data) b = b.slice(0); // (the whole of it is handed over: not what it's only a part of)
          if (!d.data) pos += b.byteLength;
          return ask({ a: 'write', b: b.buffer || b, at: p }, [b.buffer || b]);
        },
        cut: function (to) { pos = to; return ask({ a: 'cut', n: to }); },
        flush: function () { return ask({ a: 'flush' }); }, close: shut, abort: function () { return shut().catch(function () {}); } };
    }, function (e) { if (e && e.name === 'NoModificationAllowedError') { end(); throw e; } return plain(); }); // (open in another window; or there's no worker that can)
  }
  /** The provider's own address for a download straight from it ('' when it can't be: special headers, http on https…). */
  var directUrl = function (it) {
    var u = it.u || '';
    if (!/^https?:/i.test(u) || (it.h && Object.keys(it.h).length) || S.settings.routing === 'server') return '';
    if (V.relayOn && V.relayOn()) return ''; // (streams go through the stream relay: downloads come through the server instead)
    if (location.protocol === 'https:' && /^http:/i.test(u) && !(V._mixedHosts && V._mixedHosts[(/^http:\/\/([^/?#]+)/i.exec(u) || [])[1]])) return '';
    var g = V.guessKind(u, it);
    return g === 'native' || (V.mbSupported() && (g === 'ffmpeg' || g === 'ts' || g === 'unknown')) ? u : '';
  };

  /**
   * Copies a film or episode from the provider into `w` (a file being written): as it is when it's a file browsers
   * play, else converted to MP4 in this browser. r gets bytes/size (or a 0–1000 progress) as it goes.
   * tick(r) is told now and then (by default it's saved as a Downloads record; a file saved with the save window
   * isn't one — saving it would put a stray row in Downloads, or overwrite a copy kept in the app).
   */
  function directTo(url, w, r, ac, tick) {
    tick = tick || save;
    var g = V.guessKind(url, {});
    if (g === 'native') {
      var ask = function (from) { return fetch(url, { signal: ac.signal, credentials: 'omit', referrerPolicy: 'no-referrer', headers: from ? { Range: 'bytes=' + from + '-' } : {} }); };
      // (From where it broke off, when it's the same file by its length. A provider whose server won't have that asked from a page: all of it.)
      var had = w.keeps && r.tag ? w.size : 0;
      return (had ? ask(had).then(function (res) {
        var left = Number(res.headers.get('Content-Length')) || 0;
        if (res.status === 206 && 'd' + (had + left) === r.tag) return res;
        if (res.body) res.body.cancel().catch(function () {});
        return null;
      }, function (e) { if (ac.signal.aborted) throw e; return null; }).then(function (res) { if (res) return res; had = 0; r.bytes = r.beganAt = r.kept = 0; return w.cut(0).then(function () { return ask(0); }); }) : ask(0)).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        var ct = res.headers.get('Content-Type') || '';
        if (/text\/|json|mpegurl/i.test(ct)) throw new Error('not a video file');
        r.size = Number(res.headers.get('Content-Length')) || 0;
        if (r.size) r.size += had;
        r.tag = w.keeps && r.size ? 'd' + r.size : '';
        r.type = /^(video|audio)\//.test(ct) ? ct : 'video/mp4';
        var reader = res.body.getReader(), last = 0;
        var copy = function () {
          return reader.read().then(function (chunk) {
            if (chunk.done) return;
            var len = chunk.value.length; // (handed over as it's written)
            return w.write(chunk.value).then(function () {
              r.bytes += len;
              if (Date.now() - last > 700) { last = Date.now(); tick(r); }
              return settle(w, r);
            }).then(copy);
          });
        };
        return copy();
      });
    }
    return V.mbLoad().then(function (M) {
      var input = new M.Input({ source: new M.UrlSource(url, { getRetryDelay: function (n, err) { return n < 2 && !(err instanceof TypeError) ? 2 : null; } }), formats: M.ALL_FORMATS });
      return input.getPrimaryAudioTrack().then(function (at) {
        return Promise.all([at ? at.getCodecParameterString() : null, M.getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: 2, sampleRate: 48000 })]);
      }).then(function (c) {
        var ap = c[0], enc = c[1];
        var keep = ap && /^(mp4a|opus|mp3|flac|fLaC)/.test(ap);
        var out = new WritableStream({ write: function (chunk) { return w.write({ type: 'write', position: chunk.position, data: chunk.data }); } });
        var output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: false }), target: new M.StreamTarget(out, { chunked: true }) });
        return M.Conversion.init({ input: input, output: output, tracks: 'primary', audio: keep || !enc ? {} : { codec: enc, numberOfChannels: 2 }, showWarnings: false });
      }).then(function (conv) {
        if (!conv.isValid || (conv.discardedTracks || []).some(function (d) { return d.track && d.track.type === 'audio'; })) throw new Error(V.en('can’t be converted in the browser'));
        r.type = 'video/mp4'; r.size = 0; r.progress = 0;
        var last = 0;
        conv.onProgress = function (p) { r.progress = p; if (Date.now() - last > 700) { last = Date.now(); tick(r); } };
        ac.signal.addEventListener('abort', function () { conv.cancel().catch(function () {}); });
        return conv.execute();
      }).then(function () { if (input.dispose) input.dispose(); }, function (e) { if (input.dispose) input.dispose(); throw e; });
    });
  }

  /** The device has no room left (not something the provider or the server did). */
  var full = function (e) { return !!e && (e.name === 'QuotaExceededError' || /quota/i.test(e.message || '')); };
  var FULL_MSG = V.t('There’s no room left on this device. Delete some downloads and try again.');

  // One window at a time (3.2.0): what's being downloaded is said to the app's other windows on this device now and then. Now that
  // a download that was cut off goes on by itself, a second window took one still going in the first for that: it was asked
  // of the provider twice, and written twice into one file.
  var TAB = String(Math.random()).slice(2), lookT = 0;
  function beat() { if (active) V.ls.set('dlBeat', { tab: TAB, k: active.r.k, at: Date.now() }); }
  /** What another window is downloading just now, or ''. (A minute without a word: that one was closed. A window out of sight speaks that seldom.) */
  function elsewhere() { var b = V.ls.get('dlBeat', null); return b && b.tab !== TAB && Date.now() - b.at < 65000 ? b.k : ''; }
  function unbeat() { var b = V.ls.get('dlBeat', null); if (b && b.tab === TAB) V.ls.del('dlBeat'); }
  if (window.addEventListener) window.addEventListener('pagehide', unbeat);
  if (window.setInterval) window.setInterval(beat, 20000); // (also while a conversion takes its time to start)
  /** What an app opened without a connection goes by (main.js offlineMode): the settings of whoever used it last, but for the long ones. */
  function keepPrefs() {
    if (!S.profile || !S.profile.id || S.profile.guest || !S.data || !S.data.prefs) return;
    var to = {};
    Object.keys(S.data.prefs).forEach(function (k) { var v = S.data.prefs[k], s = JSON.stringify(v); if (s && s.length < 400) to[k] = v; });
    V.ls.set('offlinePrefs', to);
    V.ls.set('offlineWho', { id: S.profile.id, kids: !!S.profile.kids, langs: S.profile.langs || [] });
  }
  V.on('prefs', function () { keepPrefs(); });
  function load() {
    keepPrefs();
    return V.idb.all('dl').then(function (list) {
      items.clear();
      // An interrupted download starts over; waiting ones go back in the queue (they'd otherwise wait forever).
      // (It runs again on a profile switch: the one downloading now keeps going, and nothing is queued twice.)
      // (Only this profile's waiting ones: another profile's on this device wait for that profile.)
      var pid = S.profile && S.profile.id, mine = function (r) { return !pid || !r.pid || r.pid === pid; };
      queue = queue.filter(mine);
      var other = elsewhere();
      if (other) { clearTimeout(lookT); lookT = setTimeout(load, 10000); } // (how far it is there, and whether it's done)
      (list || []).forEach(function (r) {
        if (r.gone) { if (!going[r.k]) remove(r.k, true); return; } // (taken away, and the app closed before its file was)
        if (active && active.r.k === r.k) { items.set(r.k, active.r); return; }
        if (r.status === 'downloading' && r.k === other) { items.set(r.k, r); return; }
        // (Cut off — the app closed, the phone locked: it goes on by itself, from where it was: r.kept. Three times without
        // getting any further, then it says so. 3.2.0, 3.4.0)
        if (r.status === 'downloading' && (r.cut || 0) < 3 && pid && mine(r)) { r.status = 'queued'; r.cut = (r.cut || 0) + 1; r.bytes = r.kept || 0; r.progress = undefined; V.idb.set(r.k, r, 'dl'); }
        if (r.status === 'downloading' && !pid) r.status = 'queued'; // (opened without a connection: it goes on with one. It said "Interrupted", with a Retry that couldn't. 3.4.0)
        if (r.status === 'downloading') { r.status = 'failed'; r.error = V.en('Interrupted'); /* (kept in English like the other errors: shown through V.tm in the app's language) */ }
        items.set(r.k, r);
        place(r, pid, mine(r));
        if (r.status === 'queued' && mine(r)) {
          var i = queue.map(function (x) { return x.k; }).indexOf(r.k);
          if (i >= 0) queue[i] = r; else queue.push(r);
        }
      });
      // (In the order they were asked for, the one that's half here first: by their names in the store until 3.4.0, so a season went on anyhow once the app had been closed.)
      queue.sort(function (a, b) { return (b.kept > 0) - (a.kept > 0) || Math.abs(a.at - b.at) > 2000 && a.at - b.at || (a.s || 0) - (b.s || 0) || (a.e || 0) - (b.e || 0) || a.at - b.at; });
      V.emit('downloads');
      setTimeout(keepPics, 4000);
      if (queue.length && S.profile && S.profile.id) pump();
    });
  }
  /**
   * How far a downloaded film was watched, kept with it on this device. (3.0.10: watched without a connection, it was
   * only in the page's memory: closed on the plane, it started from the beginning the next time — also one that was half
   * watched at home before — and the place never reached the server.) Offline: taken from here. With the server: what was
   * reached offline is sent (ago: the server keeps a newer one another device has), and what the server knows is noted.
   */
  function place(r, pid, own) {
    if (!S.data || !S.data.progress) return;
    if (!pid) { if (r.pr && !S.data.progress[r.k]) S.data.progress[r.k] = r.pr; return; }
    if (!own) return;
    if (!r.unsent || !r.pr) { note(r.k); return; }
    var p = r.pr, had = S.data.progress[r.k];
    if (!had || !(had.at > p.at)) S.data.progress[r.k] = p;
    V.api('/api/progress', { body: { k: r.k, p: p.w && !p.p ? p.d : p.p, d: p.d, sk: r.sk || '', n: r.n, t: r.t, ago: Math.max(0, Date.now() - p.at) } }).then(function () { r.unsent = false; V.idb.set(r.k, r, 'dl'); autoDel(r.k); }).catch(function () {}); // (not sent: again the next time the app opens)
  }
  function note(k) {
    var r = items.get(k), p = V.progressOf(k), off = !(S.profile && S.profile.id);
    if (!r || !p || (r.pr && r.pr.at === p.at && r.pr.p === p.p) || (!off && r.pid && r.pid !== S.profile.id)) return;
    r.pr = { p: p.p, d: p.d, w: p.w, at: p.at };
    r.unsent = off || !!(V.unsentProgress && V.unsentProgress()[k]); // (and see progress-unsent, below)
    V.idb.set(k, r, 'dl');
  }
  V.on('progress', note);
  V.on('progress-unsent', function (k) { var r = items.get(k); if (r && r.pr && !r.unsent) { r.unsent = true; V.idb.set(k, r, 'dl'); } });
  V.on('progress-sent', function (b) { var r = items.get(b.k); if (r && r.unsent && r.pr && r.pr.at <= b.at) { r.unsent = false; V.idb.set(b.k, r, 'dl'); autoDel(b.k); } });

  // ---- pictures (3.2.0): kept with each download, since the ones the lists have can't be had without a connection
  var urls = {};
  /** Its picture's address: this device's own copy, else where it came from. */
  function pic(r) {
    if (!r.pic) return r.i || '';
    if (!urls[r.k]) { try { urls[r.k] = URL.createObjectURL(new Blob([r.pic], { type: r.picType || 'image/jpeg' })); } catch (e) { return r.i || ''; } }
    return urls[r.k];
  }
  /** (An episode's own picture, else the series'. One that can't be read from here: none, and its initials stand there.) */
  function keepPic(r) {
    var src = r.i && (V.imgSrc ? V.imgSrc(r.i) : r.i);
    if (r.pic || !src || !window.fetch) return Promise.resolve();
    return fetch(src, { referrerPolicy: 'no-referrer' }).then(function (x) {
      var type = x.headers.get('Content-Type') || '';
      if (!x.ok || !/^image\//.test(type)) throw new Error('no picture');
      return x.arrayBuffer().then(function (b) { if (b.byteLength > 1.5e6 || !items.get(r.k)) return; r.pic = b; r.picType = type; V.idb.set(r.k, r, 'dl'); V.emit('downloads'); });
    }).catch(function () { r.noPic = Date.now(); });
  }
  function keepPics() {
    if (!S.profile || !S.profile.id) return; // (no connection)
    var todo = Array.from(items.values()).filter(function (r) { return !r.pic && r.i && !r.gone && !(r.noPic > Date.now() - 86400e3); });
    (function next() { var r = todo.shift(); if (r) keepPic(r).then(next); })();
  }

  /** Is it on this device, whole? And its line in a title's or an episode's menu: Download, or off the device again. */
  function here(k) { var r = items.get(k); return !!r && r.status === 'done' && !r.gone && (!r.pid || !S.profile || r.pid === S.profile.id); }
  function menuItem(it) {
    return here(it.k) ? { label: V.t('Remove from this device'), icon: 'trash', fn: function () { trash([it.k]); } }
      : S.settings.allowDownloads || S.profile.admin ? { label: V.t('Download'), icon: 'download', fn: function () { start(it); } } : null;
  }

  // ---- taken away with one press, and back with another: the file goes 9 seconds later
  var going = {};
  function trash(ks) {
    ks = ks.filter(function (k) { return items.has(k); });
    if (!ks.length) return;
    ks.forEach(function (k) {
      var r = items.get(k);
      r.gone = Date.now(); V.idb.set(k, r, 'dl');
      clearTimeout(going[k]);
      going[k] = setTimeout(function () { delete going[k]; remove(k, true); }, 9000);
    });
    V.emit('downloads');
    var r0 = items.get(ks[0]);
    V.toast(ks.length > 1 ? V.t('{n} removed', { n: ks.length }) : V.t('Removed “{n}”', { n: r0.show ? r0.show + ' S' + r0.s + ':E' + r0.e : r0.n }), { action: { label: V.t('Undo'), fn: function () {
      ks.forEach(function (k) { var r = items.get(k); if (!r || !going[k]) return; clearTimeout(going[k]); delete going[k]; delete r.gone; V.idb.set(k, r, 'dl'); });
      V.emit('downloads');
    } } });
  }
  /** After an episode that plays from this device: the next one that's here too (V.upNext: watch.js). */
  function after(it) {
    if (!it || !it.offlineUrl || !it.sk) return null;
    var own = items.get(it.k) || it, l = Array.from(items.values()).filter(function (r) { return r.sk === it.sk && r.status === 'done' && !r.gone && r.k !== it.k && (r.s > own.s || r.s === own.s && r.e > own.e); }).sort(function (a, b) { return a.s - b.s || a.e - b.e; });
    var r = l[0], n = V.nextInOrder ? V.nextInOrder(it) : null;
    if (!r || (n && n.k !== r.k)) return null; // (one between them isn't here: the usual next one, when there's a connection)
    return Object.assign({}, V.entry(r.k) || { k: r.k, n: r.n, t: r.t, i: pic(r), sk: r.sk, s: r.s, e: r.e, et: r.et, d: r.dur || r.d }, { here: true });
  }
  function save(r) { if (active && active.r === r && r.status === 'downloading') beat(); items.set(r.k, r); V.idb.set(r.k, r, 'dl'); V.emit('downloads'); }

  // A list can hold just part of a series. A deliberate choice applies to every file,
  // including retries. It never silently fills gaps using a different subscription.
  function sourcePicker(d, it, selection) {
    if (it.t !== 'movie' && it.t !== 'show' && it.t !== 'episode') return;
    var action = V.$('.dlg-f .primary', d), which = V.$('[data-which]', d);
    var field = document.createElement('label');
    field.className = 'field';
    field.innerHTML = '<span>' + V.t('Download source') + '</span><select class="input" data-source disabled></select><small class="dim" data-source-note></small>';
    var pos = V.$('[data-q]', d).closest('label');
    pos.parentNode.insertBefore(field, pos);
    var sel = V.$('[data-source]', field), note = V.$('[data-source-note]', field);
    action.disabled = true;
    d._downloadRefs = null;
    V.api('/api/downloads/sources/' + encodeURIComponent(it.k) + (it.sk ? '?sk=' + encodeURIComponent(it.sk) : '')).then(function (data) {
      var rows = data.sources || [];
      function update() {
        var row = rows[+sel.value], current = selection ? selection() : [it];
        var n = row ? current.filter(function (e) { return !!row.refs[e.k]; }).length : current.length;
        d._downloadRefs = row ? row.refs : {};
        note.textContent = n < current.length ? V.t('Only {n} of {total} episodes are on this source. Only those will download.', { n: n, total: current.length }) : '';
        action.disabled = !n || !rows.length;
      }
      var counts = Object.create(null);
      rows.forEach(function (r) { counts[r.name] = (counts[r.name] || 0) + 1; });
      sel.innerHTML = '<option value="-1">' + V.t('Automatic') + '</option>' + rows.map(function (r, i) {
        var label = r.name || V.t('Copy {x}', { x: i + 1 });
        if (r.name && counts[r.name] > 1) label += ' · ' + V.t('Copy {x}', { x: i + 1 });
        return '<option value="' + i + '">' + V.esc(label) + '</option>';
      }).join('');
      sel.disabled = !rows.length;
      field.hidden = rows.length === 1; // (nothing to choose between)
      sel.addEventListener('change', update);
      if (which) which.addEventListener('change', update);
      update();
      if (!rows.length) note.textContent = V.t('No copies to choose from.');
    }).catch(function () { // (the choice can't be offered: downloading as before still can)
      sel.innerHTML = '<option value="-1">' + V.t('Automatic') + '</option>'; d._downloadRefs = {}; action.disabled = false;
    });
  }

  function sourceArgs(it, ref) {
    return (ref ? '&source=' + encodeURIComponent(ref) : '') + (it.sk ? '&sk=' + encodeURIComponent(it.sk) : '');
  }

  function downloadUrl(it, opts) {
    var q = (opts.quality ? '&height=' + opts.quality : '') + (opts.audio != null ? '&audio=' + encodeURIComponent(opts.audio) : opts.audioLang ? '&audioLang=' + encodeURIComponent(opts.audioLang) : V.pref && V.pref('audioLang') ? '&prefer=' + encodeURIComponent(V.pref('audioLang')) : '') + sourceArgs(it, opts.source);
    return '/api/download/' + encodeURIComponent(it.k) + (q ? '?' + q.slice(1) : '');
  }

  function start(it, opts) {
    opts = opts || {};
    if (!S.settings.allowDownloads && !S.profile.admin) return V.toast(V.t('Downloads are turned off on this server.'), { error: true });
    if (it.t === 'live' || it.t === 'show') return V.toast(V.t('Only movies, episodes and audio can be downloaded.'), { error: true });
    if (opts.quality === undefined) return chooser(it);
    var url = downloadUrl(it, opts);
    // (In several languages, and this profile watches in one: the server picks its sound track, the browser would take the first.)
    var du = opts.quality || opts.source || opts.audio != null || opts.audioLang || (V.pref && V.pref('audioLang') && (it.lg && (it.lg.length > 1 || it.lg[0] === 'mul'))) ? '' : directUrl(it);
    // Saving it as a file, in the original quality, in Chrome/Edge: straight from the provider into the file.
    if ((!canStore() || opts.asFile) && du && window.showSaveFilePicker && !opts.quiet) {
      // (A file browsers play is copied as it is: an MP3, WebM, FLAC… keeps its own extension, not ".mp4" on
      // something that isn't one. Anything else is converted to MP4 here.)
      var ext0 = V.guessKind(du, {}) === 'native' && (/\.([a-z0-9]{2,5})$/i.exec(du.split(/[?#]/)[0]) || [])[1];
      var ext = ext0 ? '.' + ext0.toLowerCase() : '.mp4';
      var acc = {}; acc[ext === '.mp4' ? 'video/mp4' : /^\.(mp3|m4a|aac|oga|opus|flac|wav)$/.test(ext) ? 'audio/*' : 'video/*'] = [ext];
      var name = String(it.n || 'video').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 120) + ext;
      var rr = { k: it.k, n: it.n, bytes: 0, size: 0 }, ac0 = new AbortController();
      window.showSaveFilePicker({ suggestedName: name, types: [{ description: V.t('Video'), accept: acc }] }).then(function (fh) {
        return fh.createWritable().then(function (w) {
          V.toast(V.t('Downloading straight from the provider…'));
          return directTo(du, w, rr, ac0, function () {}).then(function () { return w.close(); }, function (e) { return w.abort().catch(function () {}).then(function () { throw e; }); });
        });
      }).then(function () { V.toast(V.t('Saved: {n}', { n: it.n })); }, function (e) {
        if (e && e.name === 'AbortError') return; // (the viewer closed the save window)
        V.toast(V.t('The provider doesn’t allow that from a web page — the server will fetch it instead.'));
        var a0 = document.createElement('a'); a0.href = url + (url.indexOf('?') < 0 ? '?' : '&') + 'file=1'; a0.download = ''; document.body.appendChild(a0); a0.click(); a0.remove();
      });
      return;
    }
    if (!canStore() || opts.asFile) {
      var a = document.createElement('a');
      a.href = url + (url.indexOf('?') < 0 ? '?' : '&') + 'file=1'; a.download = ''; // (file: if it can't be had, the server says so here — realtime.js 'dlfail')
      document.body.appendChild(a); a.click(); a.remove();
      if (!opts.quiet) V.toast(V.t('Download started — the server converts it to MP4 if needed.'));
      return;
    }
    var show = V.showOf(it);
    var r = { k: it.k, n: it.n, t: it.t, i: it.i || (show || {}).i || '', sk: it.sk || '', show: show ? show.n : '', s: it.s, e: it.e, et: it.et, d: it.d || 0, pid: S.profile.id, status: 'queued', bytes: 0, size: 0, at: Date.now(), quality: opts.quality || 0, u: du };
    if (opts.source) r.source = opts.source;
    if (opts.audio != null) r.audio = opts.audio;
    if (opts.audioLang) r.audioLang = opts.audioLang;
    if (going[r.k]) { clearTimeout(going[r.k]); delete going[r.k]; } // (taken away a moment ago: wanted after all)
    V.ls.del('dlPaused'); // (another one wanted: on with all of them)
    save(r);
    // (Asked again while it still waits: this choice replaces the waiting one, rather than both going in the queue —
    // the first would download, then the second all over again into the same file.)
    queue = queue.filter(function (x) { return x.k !== r.k; });
    queue.push(r);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
    if (!opts.quiet) V.toast(V.t('Added to Downloads'), { action: { label: V.t('View'), fn: function () { V.router.go('#/downloads'); } } });
    pump();
  }

  /**
   * Several episodes at once — a season, the whole series, the ones not watched yet — with one choice of quality.
   * Ones already downloaded (or on their way) are left out. Kept in the app, they download one after another in
   * Downloads; as files, the browser saves them one by one (it may ask once whether this site may save several).
   */
  function startMany(eps, opts) {
    // (Inside the app: this profile's own copies count, not another profile's on this device. As files: nothing to go by.)
    var refs = opts.refs || {};
    var have = function (k) { var r = items.get(k); return !opts.asFile && r && !r.gone && (!r.pid || r.pid === S.profile.id) && r.status !== 'failed' && r.status !== 'cancelled'; };
    var todo = eps.filter(function (e) { return e && e.k && !have(e.k); });
    if (!todo.length) return V.toast(V.t('Those are all downloaded already.'));
    if (opts.asFile) {
      // One at a time, the next when the server says the one before has finished: twenty at once would take every
      // connection the provider's account has (and twenty conversions on the server).
      V.toast(V.t('Saving {count} as files, one after another — keep this page open. Your browser may ask whether this site may save several.', { count: V.plural(todo.length, 'episode') }), { ms: 9000 });
      var left = todo.slice(), total = todo.length;
      var told = false, nextOne = function (ended0, clear) {
        if (!left.length) return V.toast(total > 1 ? V.t('All {total} episodes have been sent to your browser.', { total: total }) : V.t('Sent to your browser.'));
        // (No connection free at its provider: it waits for one, instead of failing at once like all those after it.)
        if (!clear) return room(left[0], refs[left[0].k]).then(function (a) { if (a.free !== false) return nextOne(a.ended === undefined ? ended0 : a.ended, true); if (!told) V.toast(V.t('Waiting for a free connection to the provider…')); told = true; setTimeout(function () { nextOne(ended0); }, 10000); });
        var next = left.shift();
        start(next, { quality: opts.quality, audioLang: opts.audioLang, source: refs[next.k], asFile: true, quiet: true });
        var began = Date.now(), going = false;
        var poll = setInterval(function () {
          if (going) return;
          going = true;
          V.api('/api/downloads/active').then(function (r) {
            going = false;
            // (The next one when this one has ended — or never began, which shows after 20 seconds of nothing.)
            if (r.n > 0 && r.ended === ended0) return;
            if (r.ended > ended0 || Date.now() - began > 20000) { clearInterval(poll); nextOne(r.ended); }
          }).catch(function () { going = false; });
        }, 2000);
      };
      V.api('/api/downloads/active').then(function (r) { nextOne(r.ended || 0); }, function () { nextOne(0); });
      return;
    }
    todo.forEach(function (e) { start(e, { quality: opts.quality, audioLang: opts.audioLang, source: refs[e.k], quiet: true }); });
    V.toast(V.tn(todo.length, '{count} added to Downloads', '{count} added to Downloads', { count: V.plural(todo.length, 'episode') }) + (eps.length > todo.length ? ' ' + V.t('({n} downloaded already)', { n: (eps.length - todo.length) }) : ''), { action: { label: V.t('View'), fn: function () { V.router.go('#/downloads'); } } });
  }

  // Keep the profile's language near the top, but leave the original download
  // untouched until the viewer asks the server to pick a particular sound track.
  function audioOptions(series) {
    var preferred = V.pref('audioLang'), langs = [], first = '';
    (S.boot.languages || []).forEach(function (l) {
      var option = '<option value="' + V.esc(l.code) + '">' + V.esc(l.name) + '</option>';
      if (l.code === preferred) first = option; else langs.push(option);
    });
    return '<label class="field"><span>' + V.t('Audio') + '</span><select class="input" data-audio>' +
      '<option value="">' + V.t('No preference') + '</option>' +
      '<optgroup label="' + V.esc(V.t('Preferred audio language')) + '">' + first + langs.join('') + '</optgroup></select></label>' +
      (series ? '<p class="dim small">' + V.t('Each episode uses the chosen language if available, or another main track.') + '</p>' :
        '<button type="button" class="btn sm" data-tracks>' + V.t('Show audio tracks') + '</button>');
  }
  function audioChoice(d) {
    var sel = V.$('[data-audio]', d), v = sel && sel.value;
    return /^\d+$/.test(v) ? { audio: +v } : { audioLang: v || '' };
  }
  // Only inspect a provider's file on request. Language selection works even
  // when its connection limit prevents looking inside before the download.
  function audioTracks(d, it) {
    var btn = V.$('[data-tracks]', d), sel = V.$('[data-audio]', d), group = null, asked = 0;
    if (!btn) return;
    // (A track's number belongs to one file: another copy picked, and the tracks listed are no longer its own.)
    d.addEventListener('change', function (e) {
      if (!e.target.hasAttribute || !e.target.hasAttribute('data-source')) return;
      asked++; d._tracksOf = '';
      if (group) { if (/^\d+$/.test(sel.value)) sel.value = ''; group.remove(); group = null; }
      btn.hidden = btn.disabled = false; btn.textContent = V.t('Show audio tracks');
    });
    btn.onclick = function () {
      btn.disabled = true;
      var mine = ++asked;
      V.api('/api/probe/' + encodeURIComponent(it.k) + '?for=download' + sourceArgs(it, (d._downloadRefs || {})[it.k])).then(function (p) {
        if (mine !== asked) return;
        var tracks = p.audio || [];
        if (!tracks.length) { btn.textContent = V.t('No audio tracks found.'); return; }
        group = document.createElement('optgroup');
        group.label = V.t('Audio tracks');
        d._tracksOf = p.source || '';
        tracks.forEach(function (track) {
          var o = document.createElement('option');
          o.value = String(track.i);
          o.textContent = [V.t('Track {x}', { x: track.i + 1 }), V.trackName(track), (track.codec || '').toUpperCase(), track.channels ? track.channels + 'ch' : ''].filter(Boolean).join(' · ');
          group.appendChild(o);
        });
        sel.insertBefore(group, sel.children[1]);
        btn.hidden = true;
        sel.focus();
      }, function (e) { if (mine === asked) { btn.disabled = false; V.fail(e); } });
    };
  }

  // How big it will be at most in the size chosen, beside what's free on this device (3.2.0: "no room left" came when the
  // last of it was gone, an hour later). Nothing for the original: only the provider knows how big that is.
  var KBPS = { 1080: 6200, 720: 3200, 480: 1600 };
  function sizeNote(d, picked) {
    var box = V.$('[data-est]', d), q = V.$('[data-q]', d), w = V.$('[data-which]', d);
    if (!box || !q) return;
    // (The size chosen last time on this device.)
    var was = V.ls.get('dlQuality', null);
    if (was !== null && Array.prototype.some.call(q.options, function (o) { return o.value === String(was); })) q.value = String(was);
    q.addEventListener('change', function () { V.ls.set('dlQuality', +q.value); });
    var free = -1;
    var tell = function () {
      var list = picked(), secs = 0, known = 0;
      list.forEach(function (e) { if (e.d) { secs += e.d; known++; } });
      if (known) secs = secs / known * list.length;
      var bytes = KBPS[+q.value] && secs ? secs * KBPS[+q.value] * 125 : 0, tight = free >= 0 && bytes * 0.6 > free;
      box.className = 'small ' + (tight ? 'sv-err' : 'dim');
      box.textContent = [bytes ? V.t('At most about {size}', { size: V.fmtSize(bytes) }) : '', free >= 0 ? V.t('{size} free on this device', { size: V.fmtSize(free) }) : ''].filter(Boolean).join(' · ') + (tight ? '. ' + V.t('There may not be room for it: choose a smaller size, or fewer.') : '');
    };
    q.addEventListener('change', tell);
    if (w) w.addEventListener('change', tell);
    tell();
    if (canStore() && navigator.storage.estimate) navigator.storage.estimate().then(function (e) { free = Math.max(0, (e.quota || 0) - (e.usage || 0)); tell(); }, function () {});
  }

  /** A series' Download: which episodes (this season, the whole series, the ones not watched yet), quality and language. */
  // (shown: the season its page has open; another than the one being watched is what's wanted.)
  function chooseSeries(show, season, shown) {
    if (!S.settings.allowDownloads && !S.profile.admin) return V.toast(V.t('Downloads are turned off on this server.'), { error: true });
    var stored = canStore();
    V.loadEpisodes(show).then(function (eps) {
      eps = (eps || []).filter(function (e) { return e && e.t === 'episode'; });
      if (!eps.length) return V.toast(V.t('No episodes to download.'), { error: true });
      var seasons = [];
      eps.forEach(function (e) { if (seasons.indexOf(e.s) < 0) seasons.push(e.s); });
      var unwatched = eps.filter(function (e) { var pr = V.progressOf(e.k); return !(pr && pr.w); });
      var cur = season !== undefined && seasons.indexOf(season) >= 0 ? season : seasons[0];
      // (3.2.0: "three episodes for the car": the next ones to watch that aren't here yet. It was a whole season, or one at a time.)
      var from = V.resumePoint ? eps.indexOf(V.resumePoint(show, eps).ep) : 0;
      if (season === undefined && shown !== undefined && eps[Math.max(0, from)].s !== shown && seasons.indexOf(shown) >= 0) season = cur = shown;
      var ahead = eps.slice(Math.max(0, from)).filter(function (e) { var r = items.get(e.k), pr = V.progressOf(e.k); return !(pr && pr.w) && !(r && !r.gone && r.status !== 'failed' && (!r.pid || r.pid === S.profile.id)); });
      var nexts = [3, 5, 10].filter(function (n) { return ahead.length >= n; });
      function selectedEpisodes(d) {
        var w = V.$('[data-which]', d).value;
        return w.charAt(0) === 'n' && +w.slice(1) ? ahead.slice(0, +w.slice(1)) : w === 'all' ? eps : w === 'new' ? unwatched : eps.filter(function (e) { return 's' + e.s === w; });
      }
      var opt = function (v, label, n, sel) { return '<option value="' + v + '"' + (sel ? ' selected' : '') + '>' + V.esc(label) + ' (' + V.plural(n, 'episode') + ')</option>'; };
      V.dialog({
        title: V.t('Download “{n}”', { n: show.n }),
        onOpen: function (d) { sourcePicker(d, show, function () { return selectedEpisodes(d); }); V.serverDownloads.picker(d); sizeNote(d, function () { return selectedEpisodes(d); }); },
        body: '<label class="field"><span>' + V.t('Episodes') + '</span><select class="input" data-which>' +
            nexts.map(function (n, i) { var a = ahead[0], z = ahead[n - 1]; return '<option value="n' + n + '"' + (season === undefined && !i ? ' selected' : '') + '>' + V.esc(V.t('The next {n}', { n: n }) + ' (S' + a.s + ':E' + a.e + '–' + (z.s === a.s ? '' : 'S' + z.s + ':') + 'E' + z.e + ')') + '</option>'; }).join('') +
            seasons.map(function (s) { return opt('s' + s, s ? V.t('Season {s}', { s: s }) : V.t('Specials'), eps.filter(function (e) { return e.s === s; }).length, s === cur && !(season === undefined && nexts.length)); }).join('') +
            (unwatched.length && unwatched.length < eps.length ? opt('new', V.t('Not watched yet'), unwatched.length) : '') +
            (seasons.length > 1 ? opt('all', V.t('The whole series'), eps.length) : '') + '</select></label>' +
          '<label class="field"><span>' + V.t('Quality') + '</span><select class="input" data-q><option value="0">' + V.t('Original') + '</option><option value="1080">1080p</option><option value="720" selected>' + V.t('720p (smaller)') + '</option><option value="480">' + V.t('480p (smallest)') + '</option></select><small class="dim small" data-est></small></label>' +
          audioOptions(true) +
          '<div data-device-only>' + (stored ? '<label class="check"><input type="checkbox" data-file><span>' + V.t('Save as files on this device instead of inside the app') + '</span></label>' : '<p class="dim small">' + V.t('This address isn’t secure (https), so each episode is saved as an MP4 file. On https they can be kept inside the app for offline watching.') + '</p>') +
          '<p class="dim small">' + V.t('They download one at a time. You can keep watching meanwhile; Downloads shows how far along they are.') + '</p></div>',
        actions: [{ label: V.t('Cancel') }, { label: V.t('Download'), primary: true, fn: function (d) {
          var refs = d._downloadRefs, q = +V.$('[data-q]', d).value, f = V.$('[data-file]', d);
          if (refs === null) return false;
          var pick = selectedEpisodes(d);
          if (refs && Object.keys(refs).length) pick = pick.filter(function (e) { return refs[e.k]; });
          pick = pick.slice().sort(function (a, b) { return (a.s - b.s) || (a.e - b.e); });
          if (V.serverDownloads.selected(d)) return V.serverDownloads.add(d, pick, show.k, { refs: refs, audioLang: audioChoice(d).audioLang });
          startMany(pick, { quality: q, audioLang: audioChoice(d).audioLang, refs: refs, asFile: !stored || (f && f.checked) });
        } }],
      });
    }, function (e) { V.toast(V.t('Couldn’t get the episodes: {message}', { message: V.tm(e.message) }), { error: true }); });
  }

  function chooser(it) {
    var stored = canStore();
    V.dialog({
      title: V.t('Download “{n}”', { n: it.n }),
      onOpen: function (d) { sourcePicker(d, it); audioTracks(d, it); sizeNote(d, function () { return [it]; }); if (it.t === 'movie' || it.t === 'episode') V.serverDownloads.picker(d); },
      body: '<label class="field"><span>' + V.t('Quality') + '</span><select class="input" data-q><option value="0">' + V.t('Original') + '</option><option value="1080">1080p</option><option value="720" selected>' + V.t('720p (smaller)') + '</option><option value="480">' + V.t('480p (smallest)') + '</option></select><small class="dim small" data-est></small></label>' +
        (it.t === 'movie' || it.t === 'episode' ? audioOptions(false) : '') +
        '<div data-device-only>' + (stored ? '<label class="check"><input type="checkbox" data-file><span>' + V.t('Save as a file on this device instead of inside the app') + '</span></label>' : '<p class="dim small">' + V.t('This address isn’t secure (https), so the video is saved as an MP4 file you open with any player. On https it can be kept inside the app for offline watching.') + '</p>') +
        '<p class="dim small">' + V.t('Original quality can download straight from the provider. Choosing audio or a smaller size uses the server.') + '</p></div>',
      actions: [{ label: V.t('Cancel') }, { label: V.t('Download'), primary: true, fn: function (d) {
        var opts = audioChoice(d), f = V.$('[data-file]', d);
        opts.quality = +V.$('[data-q]', d).value;
        opts.asFile = !stored || (f && f.checked);
        if (d._downloadRefs === null) return false;
        // (An exact track: from the very copy whose tracks were shown, also when the source is left to the server.)
        opts.source = (opts.audio != null && d._tracksOf) || (d._downloadRefs || {})[it.k];
        if (V.serverDownloads.selected(d)) {
          var one = {}; one[it.k] = opts.source;
          return V.serverDownloads.add(d, [it], it.sk, { refs: one, audio: opts.audio, audioLang: opts.audioLang });
        }
        start(it, opts);
      } }],
    });
  }

  /** Has the title's provider a connection for it? (Asked before it begins: it would take the one somebody is watching with.) */
  function room(it, ref) { return V.api('/api/downloads/active?k=' + encodeURIComponent(it.k) + sourceArgs(it, ref)).catch(function () { return {}; }); }
  var WAIT = { wait: 1 }, waitT = null;

  // A phone's screen stays on while something downloads and the app is open: locked, the download stops (3.2.0).
  var lock = null;
  function awake() {
    var want = !!active && V.device.touch && !V.tvMode && !document.hidden;
    if (!want) { if (lock) { try { lock.release(); } catch (e) {} lock = null; } return; }
    if (lock || !navigator.wakeLock) return;
    lock = { release: function () { lock = null; } };
    navigator.wakeLock.request('screen').then(function (l) { if (!lock) { l.release(); return; } lock = l; l.addEventListener('release', function () { if (lock === l) lock = null; }); }, function () { lock = null; });
  }
  if (document.addEventListener) document.addEventListener('visibilitychange', awake);

  function pump() {
    setTimeout(awake, 0);
    if (!active) unbeat();
    if (active || !queue.length || V.ls.get('dlPaused', 0)) return;
    if (elsewhere()) { clearTimeout(waitT); waitT = setTimeout(pump, 10000); return; } // (one at a time, whichever window it's in)
    // (One waiting for a free connection is asked for again every 20 seconds; the others, of other providers, go first.)
    var now = Date.now(), n = 0;
    while (n < queue.length && queue[n].till > now) n++;
    clearTimeout(waitT);
    if (n === queue.length) { waitT = setTimeout(pump, 5000); return; }
    var r = queue.splice(n, 1)[0];
    active = { r: r, ac: new AbortController() };
    r.status = 'downloading'; r.began = Date.now(); r.bytes = r.beganAt = r.kept || 0; save(r);
    keepPic(r);
    if (r.u && !r.viaServer) {
      var ac = active.ac, wd = null, cur0 = active;
      r.direct = true;
      writer(fileName(r.k), r.tag ? r.kept : 0)
        .then(function (w) { wd = w; r.bytes = r.beganAt = w.size; return directTo(r.u, w, r, ac); })
        .then(function () { return wd.close(); })
        .then(function () {
          r.status = 'done'; r.doneAt = Date.now(); over(r);
          return navigator.storage.getDirectory().then(function (dir) { return dir.getFileHandle(fileName(r.k)); }).then(function (fh) { return fh.getFile(); }).then(function (f) { r.size = r.bytes = f.size; });
        })
        .then(function () { save(r); landed(r); active = null; if (cur0.done) cur0.done(); pump(); }, function (e) {
          var stop = function () { if (active === cur0) active = null; if (cur0.done) cur0.done(); };
          (wd ? wd.abort().catch(function () {}) : Promise.resolve()).then(function () {
            if (wd && wd.keeps && r.tag) r.kept = r.bytes;
            if (held(cur0, r)) { stop(); return; }
            if (e && e.name === 'AbortError' || ac.signal.aborted) { r.status = 'cancelled'; stop(); if (!cur0.removing) remove(r.k, true); pump(); return; }
            // No room left: fetching it again through the server wouldn't help.
            if (full(e)) {
              r.status = 'failed'; r.error = FULL_MSG; stop(); save(r);
              V.toast(V.t('Download failed: {FULL_MSG}', { FULL_MSG: FULL_MSG }), { error: true });
              navigator.storage.getDirectory().then(function (dir) { return dir.removeEntry(fileName(r.k)); }).catch(function () {}).then(pump);
              return;
            }
            // (Its line went half-way: on from there, in a moment.)
            if (r.kept > 0 && again(r)) { stop(); pump(); return; }
            // The provider doesn't let web pages read it (or the file is something else): the server does it.
            r.viaServer = true; r.direct = false; r.bytes = r.kept = 0; r.tag = ''; r.progress = 0; stop();
            queue.unshift(r); pump();
          });
        });
      return;
    }
    var res, w, reader, last = 0, cur = active;
    // Copy the download into the app's private storage piece by piece.
    var copy = function () {
      return reader.read().then(function (chunk) {
        if (chunk.done) return;
        var len = chunk.value.length; // (handed over as it's written)
        return w.write(chunk.value).then(function () {
          r.bytes += len;
          if (Date.now() - last > 700) { last = Date.now(); save(r); }
          return settle(w, r);
        }).then(copy);
      });
    };
    room(r, r.source).then(function (a) {
      if (a.free === false) throw WAIT;
      r.wait = false;
      return r.tag && r.kept ? writer(fileName(r.k), r.kept) : null; // (something of it is here)
    }).then(function (x) {
      w = x; r.bytes = r.beganAt = r.kept = w ? w.size : 0;
      var u = downloadUrl(r, r);
      return fetch(u + (r.kept ? (u.indexOf('?') < 0 ? '?' : '&') + 'at=' + r.kept + '&tag=' + encodeURIComponent(r.tag) : ''), { signal: cur.ac.signal, credentials: 'same-origin' });
    }).then(function (x) {
      res = x;
      if (!res.ok) return res.json().catch(function () { return {}; }).then(function (j) { throw new Error(j.error || 'HTTP ' + res.status); });
      // (From where it broke off, when it's still the same file; else all of it.)
      var from = res.status === 206 ? Number((/^bytes (\d+)-/.exec(res.headers.get('Content-Range') || '') || [])[1]) : Number(res.headers.get('X-From')) || 0, left = Number(res.headers.get('Content-Length')) || 0;
      if (from !== r.kept) from = 0;
      r.size = left ? from + left : 0;
      r.dur = Number(res.headers.get('X-Duration')) || r.dur || r.d || 0;
      r.type = res.headers.get('Content-Type') || 'video/mp4';
      if (w && from === r.kept) return w;
      r.bytes = r.beganAt = r.kept = 0;
      return w ? w.cut(0).then(function () { return w; }) : writer(fileName(r.k), 0);
    }).then(function (x) { w = x; r.tag = (w.keeps && res.headers.get('X-Tag')) || ''; reader = res.body.getReader(); cur.ask = r.size ? 0 : setInterval(function () { making(r); }, 4000); return copy(); })
      .then(function () { return w.close(); })
      .then(function () {
        r.status = 'done'; r.size = r.bytes; r.doneAt = Date.now(); over(r);
        save(r);
        landed(r);
      }, function (e) {
        // Close the half-written file first (an open one can't be deleted, and its part would stay and use space).
        if (reader) reader.cancel().catch(function () {});
        return (w ? w.abort().catch(function () {}) : Promise.resolve()).then(function () {
          if (w && w.keeps && r.tag) r.kept = r.bytes;
          if (held(cur, r)) return;
          if (e && e.name === 'AbortError' || cur.ac.signal.aborted) { r.status = 'cancelled'; if (active === cur) active = null; if (!cur.removing) return remove(r.k, true); return; }
          // (Its line went, the phone slept: what's here stays, and it goes on from there. 3.4.0)
          if (r.kept > 0 && e !== WAIT && !full(e) && !(res && !res.ok) && again(r)) return;
          // (Its connection was needed by somebody watching: it waits for one, and begins again. 3.0.10)
          return (e === WAIT ? Promise.resolve({ gave: true }) : room(r, r.source)).then(function (a) {
          if (a.gave && !cur.ac.signal.aborted) { r.status = 'queued'; r.wait = true; r.bytes = r.kept || 0; r.till = Date.now() + 20000; queue.push(r); save(r); return; }
          r.status = 'failed'; r.error = full(e) ? FULL_MSG : e && e.name === 'TypeError' ? V.en('Can’t reach the server.') : (e && e.message) || V.t('unknown error'); // (a connection cut half-way: the browser's own words for it — "network error", "Load failed" — are English, whatever the app's language)
          save(r); // (3.0.10: this stood behind the note above, on its line: a failed download went on showing as downloading, and as "Interrupted" the next day)
          V.toast(V.t('Download failed: {error}', { error: V.tm(r.error) }), { error: true });
          if (r.kept > 0 && !full(e)) return null; // (Retry goes on from there)
          r.kept = 0; r.tag = ''; V.idb.set(r.k, r, 'dl');
          return navigator.storage.getDirectory().then(function (dir) { return dir.removeEntry(fileName(r.k)); }).catch(function () {});
          });
        });
      }).then(function () { clearInterval(cur.ask); if (active === cur) active = null; if (cur.done) cur.done(); pump(); });
  }
  /** Pause, and on from there (3.4.0: there was only ×, which took it away): all of them, as one at a time is on its way. */
  function pause(on) {
    if (on) V.ls.set('dlPaused', 1); else V.ls.del('dlPaused');
    if (on && active) { active.pausing = true; active.ac.abort(); } else { queue.forEach(function (r) { r.till = 0; }); pump(); }
    V.emit('downloads');
  }
  function held(a, r) {
    if (!a.pausing || a.removing) return false;
    r.status = 'queued'; r.bytes = r.kept || 0; queue.unshift(r); save(r);
    return true;
  }
  /** What's on the disk for sure is noted every 2 MB: a download that's cut off goes on from there. */
  function settle(w, r) {
    if (!w.keeps || !r.tag || r.bytes - (r.kept || 0) < 2e6) return null;
    var n = r.bytes;
    return w.flush().then(function () { r.kept = n; r.cut = r.tries = 0; save(r); });
  }
  /** Broken off half-way: once more in a few seconds, then after longer, as long as it gets any further in between. → whether it is. */
  function again(r) {
    if ((r.tries || 0) >= 5) { r.tries = 0; return false; }
    r.tries = (r.tries || 0) + 1;
    r.status = 'queued'; r.bytes = r.kept; r.till = Date.now() + [2, 8, 20, 45, 90][r.tries - 1] * 1000;
    queue.unshift(r); save(r);
    return true;
  }
  /** One that's converted for this device first: how big it will be, by how far that is (there's nothing else to tell how long it takes). */
  function making(r) {
    V.api('/api/downloads/active?tag=' + encodeURIComponent(r.tag || '-')).then(function (a) {
      var m = a.making, n = m && (m.done ? m.size : m.secs > 20 && m.dur ? m.size / m.secs * m.dur : 0);
      if (!n || r.status !== 'downloading') return;
      r.size = Math.max(n, r.bytes); r.about = !m.done;
      save(r);
    }).catch(function () {});
  }
  /**
   * What goes with it (3.4.0): its subtitles in this profile's languages — its own, else ones found online when this profile wants
   * any — and where its intro and credits are. On the plane there were none of them.
   */
  var vtt = function (u) { return fetch(u, { credentials: 'same-origin' }).then(function (x) { if (!x.ok) throw new Error('HTTP ' + x.status); return x.text(); }); };
  function extras(r, tag) {
    if (!S.profile || !S.profile.id || !V.pref || (r.t !== 'movie' && r.t !== 'episode')) return Promise.resolve();
    var want = [V.pref('subLang') || ''].concat(S.profile.langs || [], (S.settings && S.settings.defaultLangs) || []).map(function (l) { return l && V.lang2(l); }).filter(function (l, i, a) { return l && a.indexOf(l) === i; }).slice(0, 4);
    var u = downloadUrl(r, r).replace('/api/download/', '/api/downloads/extras/');
    return V.api(u + (u.indexOf('?') < 0 ? '?' : '&') + 'langs=' + (want.join(',') || 'en') + '&dur=' + (r.dur || 0) + (tag ? '&tag=' + encodeURIComponent(tag) : '')).then(function (x) {
      if (x.marks) r.marks = x.marks;
      r.subs = (x.subs || []).map(function (s) { return { lang: s.lang, title: s.title, forced: s.forced, label: V.trackName ? V.trackName(s) : '', vtt: s.vtt }; });
      var first = want[0] || 'en', mode = V.pref('subsMode') || (V.pref('subsDefault') ? 'always' : 'off');
      if (r.subs.some(function (s) { return V.lang2(s.lang) === first && V.subRank(s) < 2; }) || (mode === 'off' && !V.pref('autoFetchSubs')) || !(S.settings.subtitles || S.settings.opensubtitles)) return null;
      return V.api('/api/opensubs/auto', { body: { k: r.k, lang: first, dur: r.dur || 0 } }).then(function (o) { return o && o.url && vtt(o.url).then(function (t) { r.subs.push({ lang: o.lang, from: o.from, label: V.langName(o.lang) + (o.from ? ' · ' + o.from : ''), tok: o.id, vtt: t }); }); }).catch(function () {});
    }).then(function () { if (items.get(r.k) === r) { V.idb.set(r.k, r, 'dl'); V.emit('downloads'); } }).catch(function () {});
  }
  // (Found a moment later: where its intro is, and that the subtitles were some seconds out.)
  V.on('marks', function (d) { var r = d && items.get(d.k); if (r && r.status === 'done') V.api('/api/markers/' + encodeURIComponent(d.k) + '?dur=' + (r.dur || 0)).then(function (m) { if (m.intro || m.credits) { r.marks = { intro: m.intro, credits: m.credits, src: m.src }; V.idb.set(r.k, r, 'dl'); } }).catch(function () {}); });
  V.on('subsync', function (d) { var r = d && items.get(d.k), s = r && (r.subs || []).filter(function (x) { return x.tok && x.tok === d.id; })[0]; if (s && d.state === 'ok' && d.url) vtt(d.url).then(function (t) { s.vtt = t; V.idb.set(r.k, r, 'dl'); }).catch(function () {}); });
  /** It's here. */
  function over(r) { extras(r, r.tag); ['tag', 'kept', 'cut', 'tries', 'about', 'beganAt'].forEach(function (x) { delete r[x]; }); }

  // (Several one after another: said once, when the last of them is here. And not on the page that shows it.)
  function landed(r) {
    if (queue.length || ((document.body && document.body.dataset) || {}).page === 'downloads') return;
    V.toast(V.t('Downloaded: {n}', { n: r.n }));
  }

  function remove(k, quiet) {
    queue = queue.filter(function (x) { return x.k !== k; });
    // Downloading now: stop it, and wait until its file is closed before deleting it.
    var stopped = Promise.resolve();
    if (active && active.r.k === k) {
      var a = active;
      a.removing = true;
      if (a.r.tag && !a.r.direct) V.del('/api/download/' + encodeURIComponent(k) + '?tag=' + encodeURIComponent(a.r.tag)).catch(function () {}); // (nobody else's: not made any further)
      stopped = new Promise(function (res) { a.done = res; setTimeout(res, 5000); }); // (not forever, whatever happens)
      a.ac.abort();
    }
    var gone = stopped.then(function () {
      return navigator.storage && navigator.storage.getDirectory ? navigator.storage.getDirectory().then(function (dir) { return dir.removeEntry(fileName(k)); }).catch(function () {}) : null;
    });
    return gone.then(function () {
      items.delete(k);
      if (urls[k]) { URL.revokeObjectURL(urls[k]); delete urls[k]; }
      return V.idb.del(k, 'dl');
    }).then(function () {
      V.emit('downloads');
      if (!quiet) V.toast(V.t('Removed from this device'));
    });
  }

  /** Is this played from here, wherever Play is pressed? Not a small copy, made for the journey, on a big screen. */
  function instead(it) {
    var r = (it.t === 'movie' || it.t === 'episode') && here(it.k) && items.get(it.k), s = window.screen;
    return !!r && (!r.quality || r.quality >= 720 || !!(s && Math.min(s.width, s.height) < 600));
  }
  /** gone: what to do when its file isn't there any more (said, when there's nothing). */
  function play(k, o, gone) {
    var r = items.get(k);
    if (!r) return Promise.resolve();
    return navigator.storage.getDirectory().then(function (dir) { return dir.getFileHandle(fileName(k)); })
      .then(function (fh) { return fh.getFile(); })
      .then(function (file) {
        var url = URL.createObjectURL(file);
        var kept = (r.subs || []).map(function (s) { return { url: URL.createObjectURL(new Blob([s.vtt], { type: 'text/vtt' })), lang: s.lang, forced: s.forced, title: s.title, label: s.label || (s.from ? V.langName(s.lang) + ' · ' + s.from : V.trackName(s) || V.langName(s.lang)) }; });
        // Let the file go once the player has moved on (checked just after a teardown: a retry or "Watch again" loads
        // this same file again; closing the player or playing something else doesn't).
        var off = V.on('player-teardown', function (p) {
          setTimeout(function () { if (!p.it || p.it.offlineUrl !== url) { off(); URL.revokeObjectURL(url); kept.forEach(function (s) { URL.revokeObjectURL(s.url); }); } }, 0);
        });
        var base = V.entry(k) || { k: r.k, n: r.n, t: r.t, i: pic(r), sk: r.sk, s: r.s, e: r.e, et: r.et, show: r.show, d: r.dur || r.d };
        V.play(Object.assign({}, base, { offlineUrl: url, d: r.dur || base.d, keptSubs: kept, keptMarks: r.marks || null, heard: r.audioLang || '' }), o);
      }).catch(function () { if (gone) return gone(); V.toast(V.t('That download is missing. Download it again.'), { error: true }); });
  }

  // Remove downloads you've finished watching (if the profile wants that).
  // (Not while this very copy plays: it counts as watched at 92%, or from the start when it was watched before, and
  // its file is read as it plays — deleting it then cut off the rest. It goes once the player has moved on.)
  var laterDel = {};
  var playingCopy = function (k) { var w = V.watch && V.watch.it; return !!(w && w.k === k && w.offlineUrl); };
  var autoDel = function (k) {
    if (!V.pref('autoDeleteWatched')) return;
    var p = V.progressOf(k), r = items.get(k);
    if (!(p && p.w && r && r.status === 'done') || r.unsent) return; // (unsent: once the server has heard it was watched — place, above)
    if (playingCopy(k)) { laterDel[k] = 1; return; }
    delete laterDel[k];
    remove(k, true);
  };
  V.on('progress', autoDel);
  V.on('player-teardown', function () {
    setTimeout(function () { Object.keys(laterDel).forEach(function (k) { if (!playingCopy(k)) { delete laterDel[k]; autoDel(k); } }); }, 0);
  });

  return { pause: pause, paused: function () { return !!V.ls.get('dlPaused', 0); }, busy: function () { return !!(active || queue.length && !V.ls.get('dlPaused', 0)); }, start: start, startMany: startMany, chooseSeries: chooseSeries, remove: remove, trash: trash, here: here, instead: instead, menuItem: menuItem, pic: pic, after: after, play: play, load: load, list: function () { return Array.from(items.values()).sort(function (a, b) { return b.at - a.at; }); }, canStore: canStore, retry: function (k) { var r = items.get(k); if (r) { V.ls.del('dlPaused'); r.status = 'queued'; r.bytes = r.kept || 0; r.tries = r.cut = r.till = 0; if (!r.kept) r.viaServer = false; save(r); queue.push(r); pump(); } } };
})();

/** The way back from a series' or a programme's own page to where it was chosen (a phone without a connection has no other; a remote has Back). */
V.savedBack = function (to, name) { return V.tvMode ? '' : '<a class="sv-back" href="' + to + '">' + V.icon('back') + ' ' + V.esc(name) + '</a>'; };
/** "Delete the 3 you've seen" (here and in Recordings). */
V.deleteSeen = function (n) { return n === 1 ? V.t('Delete the one you’ve seen') : V.t('Delete the {n} you’ve seen', { n: n }); };

/**
 * Downloads (3.2.0): what can be watched on this device without a connection, as pictures — a series' episodes together —
 * with how much there's room for on top; what's still on its way over it. #/downloads?of=<series> is one series' own page.
 */
V.route('downloads', function (view, rt) {
  var of = rt && rt.q && rt.q.get('of'), offline = !S.profile || !S.profile.id;
  var server = of || offline ? null : V.serverDownloads.queue();
  var edit = false, last = '', first = true, t0 = Date.now(), space = null, bodies = {};
  view.innerHTML = '<div class="dl"></div>';
  var root = V.$('.dl', view);
  // (3.4.0: without the server nobody is asked who's watching, and a child had the grown-ups' films here too: a tablet last
  // used on a kids profile shows that child's own, and the others' after a sum — main.js says whose it was.)
  var child = offline ? V.ls.get('kidHere', '') : '', hidden = function () { return child && !V.downloads.everyone ? V.downloads.list().filter(function (r) { return !r.gone && r.pid !== child; }).length : 0; };
  var mine = function () { return V.downloads.list().filter(function (r) { return !r.gone && (offline ? !child || V.downloads.everyone || r.pid === child : r.pid === S.profile.id || !r.pid); }); };
  var seen = function (r) { var p = V.progressOf(r.k); return !!(p && p.w); };
  var part = function (r) { var p = V.progressOf(r.k); return V.midway(p) && p.d ? V.clamp(p.p / p.d, 0, 1) : 0; };
  var nameOf = function (r) { return r.show ? r.show + ' · S' + r.s + ':E' + r.e : r.n; };
  var lenOf = function (r) { return r.dur || r.d || 0; };
  var art = function (r) { return V.art(V.downloads.pic(r), r.show || r.n, 'art' + (r.t === 'movie' ? ' sv-up' : '')); };
  /** What there is, a series' together: [{ id, t, items (in order) }], the newest first. */
  var groups = function (list) {
    var by = {}, out = [];
    list.filter(function (r) { return r.status === 'done'; }).forEach(function (r) {
      var id = r.sk && r.show ? r.sk : r.k, g = by['$' + id];
      if (!g) { g = by['$' + id] = { id: id, t: r.show || r.n, items: [] }; out.push(g); }
      g.items.push(r);
    });
    out.forEach(function (g) { g.items.sort(function (a, b) { return (a.s || 0) - (b.s || 0) || (a.e || 0) - (b.e || 0); }); });
    return out;
  };
  var nextOf = function (g) { return g.items.filter(part)[0] || g.items.filter(function (r) { return !seen(r); })[0] || g.items[0]; };
  /** One that's on its way: what it says changes every moment. */
  var going = function (r) {
    var pct = r.size ? r.bytes / r.size : r.progress !== undefined && r.direct ? r.progress : 0, rate = r.began && r.bytes > (r.beganAt || 0) ? (r.bytes - (r.beganAt || 0)) / Math.max(1, (Date.now() - r.began) / 1000) : 0;
    var left = rate && r.size > r.bytes ? V.fmtLeft((r.size - r.bytes) / rate) : pct > 0.02 && r.began ? V.fmtLeft((Date.now() - r.began) / 1000 * (1 - pct) / pct) : '';
    var text = r.status === 'downloading' ? (r.progress !== undefined && r.direct && !r.size ? V.t('Converting in this browser · {n}%', { n: Math.round(r.progress * 100) }) : V.fmtSize(r.bytes) + (r.size ? ' ' + (r.about ? V.t('of about {size}', { size: V.fmtSize(r.size) }) : V.t('of {size}', { size: V.fmtSize(r.size) })) : '')) + (left ? ' · ' + left : '')
      : r.status === 'failed' ? V.t('Failed: {esc}', { esc: V.tm(r.error) || '' }) : offline ? V.t('Goes on when there’s a connection') : V.downloads.paused() ? V.t('Paused') + (r.bytes ? ' · ' + V.fmtSize(r.bytes) + (r.size ? ' ' + V.t('of {size}', { size: V.fmtSize(r.size) }) : '') : '') : r.wait ? V.t('Waiting for a free connection') : V.t('Waiting…');
    return '<b class="truncate">' + V.esc(nameOf(r)) + '</b><span class="' + (r.status === 'failed' ? 'sv-err' : 'dim') + '">' + V.esc(text) + '</span>' +
      (r.status === 'downloading' ? '<span class="bar"><i style="width:' + (pct ? Math.round(pct * 1000) / 10 : 30) + '%"' + (pct ? '' : ' class="indet"') + '></i></span>' : '');
  };
  var goingRow = function (r) {
    bodies[r.k] = going(r);
    return '<li class="sv-t' + (r.status === 'failed' ? ' s-failed' : '') + '" data-k="' + V.esc(r.k) + '"><span class="sv-tb"><span class="sv-ti">' + art(r) + '</span><span class="sv-m">' + bodies[r.k] + '</span></span>' +
      (r.status === 'failed' ? '<button class="btn sm" data-d="retry" data-k="' + V.esc(r.k) + '">' + V.t('Retry') + '</button>' : '') +
      '<button class="icon-btn sm" data-d="stop" data-k="' + V.esc(r.k) + '" aria-label="' + V.esc((r.status === 'failed' ? V.t('Remove') : V.t('Cancel')) + ' ' + nameOf(r)) + '" title="' + (r.status === 'failed' ? V.t('Remove') : V.t('Cancel')) + '">' + V.icon('x') + '</button></li>';
  };
  var bar = function (x) { return x ? '<span class="bar"><i style="width:' + Math.round(x * 100) + '%"></i></span>' : ''; };
  var card = function (g) {
    var r = nextOf(g), n = g.items.length, fresh = g.items.filter(function (x) { return !seen(x); }).length, x = n === 1 ? part(r) : 0;
    var sub = n > 1 ? V.tn(n, '{n} episode', '{n} episodes') + (fresh && fresh < n ? ' · ' + V.t('{n} not seen', { n: fresh }) : !fresh ? ' · ' + V.t('Watched') : '') : [r.show ? 'S' + r.s + ':E' + r.e : '', seen(r) ? V.t('Watched') : x ? V.fmtLeft(lenOf(r) * (1 - x)) : V.fmtLen(lenOf(r)), V.fmtSize(r.size)].filter(Boolean).join(' · ');
    return '<li class="sv-c' + (n > 1 ? ' many' : '') + (fresh ? '' : ' seen') + '"><button class="sv-cb" data-d="' + (edit ? 'rm' : n > 1 ? 'open' : 'play') + '" data-g="' + V.esc(g.id) + '" data-k="' + V.esc(r.k) + '" aria-label="' + V.esc((edit ? V.t('Remove') + ' ' : n > 1 ? '' : V.t('Play') + ' ') + g.t + ', ' + sub) + '"><span class="sv-pic">' + art(r) + (n > 1 ? '<span class="sv-n num">' + n + '</span>' : '') +
      (edit ? '<span class="sv-rm">' + V.icon('trash') + '</span>' : n > 1 ? '' : '<span class="sv-go">' + V.icon('play') + '</span>') + bar(x) + '</span><b class="truncate">' + V.esc(g.t) + '</b><small class="truncate dim">' + V.esc(sub) + '</small></button></li>';
  };
  var row = function (r) {
    var x = part(r);
    return '<li class="sv-e' + (seen(r) ? ' seen' : '') + '"><button class="sv-eb" data-d="play" data-k="' + V.esc(r.k) + '" aria-label="' + V.t('Play') + ' ' + V.esc(nameOf(r)) + '"><span class="sv-pic">' + art(r) + '<span class="sv-go">' + V.icon('play') + '</span>' + bar(x) + '</span><span class="sv-m"><b>' + V.esc('S' + r.s + ':E' + r.e + (r.et ? ' · ' + r.et : '')) + '</b><span class="dim">' +
      (seen(r) || x ? '<b class="sv-st">' + V.esc(seen(r) ? V.t('Watched') : V.fmtLeft(lenOf(r) * (1 - x))) + '</b> · ' : '') + V.esc([V.fmtLen(lenOf(r)), V.fmtSize(r.size), r.quality ? r.quality + 'p' : ''].filter(Boolean).join(' · ')) + '</span></span></button>' +
      '<span class="sv-ea"><button class="icon-btn sm" data-d="del" data-k="' + V.esc(r.k) + '" aria-label="' + V.t('Delete download') + ' ' + V.esc(nameOf(r)) + '" title="' + V.t('Delete') + '">' + V.icon('trash') + '</button></span></li>';
  };
  /** "3 videos · 2.1 GB on this device · 7.9 GB free", with a line that shows it. */
  var roomLine = function (list) {
    var done = list.filter(function (r) { return r.status === 'done'; }), used = done.reduce(function (a, r) { return a + (r.size || 0); }, 0), free = space ? Math.max(0, space.quota - space.usage) : -1;
    return { text: (done.length ? V.tn(done.length, '{n} video on this device', '{n} videos on this device') + ' · ' + V.fmtSize(used) : '') + (free >= 0 ? (done.length ? ' · ' : '') + V.t('{size} free', { size: V.fmtSize(free) }) : ''), pct: free > 0 && used ? Math.max(1, Math.round(used / (used + free) * 100)) : 0 };
  };
  var draw = function () {
    var all = mine(), list = of ? all.filter(function (r) { return r.sk === of; }) : all;
    var way = list.filter(function (r) { return r.status !== 'done'; }).sort(function (a, b) { return (b.status === 'downloading') - (a.status === 'downloading') || (a.status === 'failed') - (b.status === 'failed') || a.at - b.at; }), gs = groups(list), g = of ? gs[0] : null;
    if (of && !list.length) { V.router.go('#/downloads', true); return; }
    var watched = list.filter(function (r) { return r.status === 'done' && seen(r); }), room = roomLine(all), title = of ? list[0].show || list[0].n : V.t('Downloads');
    // (While something downloads this runs every half second or so: only what the ones on their way say is written again.)
    var others = of ? 0 : hidden();
    var sig = JSON.stringify([edit, others, V.downloads.paused(), room.text.replace(/[\d.,]+ \S+ \S+$/, ''), list.map(function (r) { return [r.k, r.status, r.status === 'done' && [seen(r), Math.round(part(r) * 20)], !!r.pic]; })]);
    if (sig === last) {
      V.$$('.dl-way > li', root).forEach(function (li) { var r = way.filter(function (x) { return x.k === li.dataset.k; })[0], b = r && going(r), el = V.$('.sv-m', li); if (el && b !== bodies[r.k]) { el.innerHTML = b; bodies[r.k] = b; } });
      return;
    }
    last = sig;
    var ae = document.activeElement, keep = ae && root.contains(ae) && ae.dataset.d ? { d: ae.dataset.d, k: ae.dataset.k, li: ae.closest('li') } : null;
    if (keep && keep.li) { keep.cls = keep.li.className.split(' ')[0]; keep.i = V.$$('.' + keep.cls, root).indexOf(keep.li); }
    var nx = g && nextOf(g), y = window.pageYOffset;
    root.innerHTML = '<header class="page-h sv-h"><div>' + (of ? V.savedBack('#/downloads', V.t('Downloads')) : '') + '<h1>' + V.esc(title) + '</h1><p class="dim sv-room" data-usage>' + V.esc(room.text) + '</p>' + (room.pct && !of ? '<span class="bar dl-room"><i style="width:' + room.pct + '%"></i></span>' : '') + '</div><div class="page-tools">' +
        (nx ? '<button class="btn primary" data-d="play" data-k="' + V.esc(nx.k) + '">' + V.icon('play') + ' ' + (part(nx) ? V.t('Resume') : V.t('Play')) + ' S' + nx.s + ':E' + nx.e + '</button>' : '') +
        (watched.length && (of || edit) ? '<button class="btn" data-d="seen">' + V.icon('trash') + ' ' + V.deleteSeen(watched.length) + '</button>' : '') +
        (gs.length && !of ? '<button class="btn' + (edit ? ' primary' : '') + '" data-d="edit" aria-pressed="' + edit + '">' + V.icon(edit ? 'check' : 'edit') + ' ' + (edit ? V.t('Done') : V.t('Edit')) + '</button>' : '') + '</div></header>' +
      (offline && !of ? '<p class="note dl-off">' + V.icon('info') + ' <span>' + (navigator.onLine === false ? V.t('No connection.') : V.t('Can’t reach the server.')) + ' ' + V.t('These play without it. The rest comes back by itself.') + '</span></p>' : '') +
      (V.downloads.canStore() ? '' : '<p class="note">' + V.icon('info') + ' <span>' + V.t('This address isn’t secure (https), so downloads are saved as MP4 files instead of inside the app. See the README to turn on https.') + '</span></p>') +
      '<div class="dl-server"></div>' +
      (way.length ? '<section class="sv-s"><div class="sv-sh"><h2>' + V.t('On their way') + (way.length > 1 ? ' <span class="dim num">' + way.length + '</span>' : '') + '</h2>' + (offline ? '' : V.downloads.paused() || way.some(function (r) { return r.status !== 'failed'; }) ? '<button class="btn sm" data-d="pause">' + (V.downloads.paused() ? V.icon('play') + ' ' + V.t('Continue') : V.icon('pause') + ' ' + V.t('Pause')) + '</button>' : '') + '</div><ul class="sv-g dl-way">' + way.map(goingRow).join('') + '</ul>' + (V.device.touch && !V.tvMode && !offline && !V.downloads.paused() && way.some(function (r) { return r.status !== 'failed'; }) ? '<p class="dim small dl-open">' + V.t('Keep the app open until they’re here.') + '</p>' : '') + '</section>' : '') +
      (g ? '<ul class="sv-list">' + g.items.map(row).join('') + '</ul>' : gs.length ? '<section class="sv-s">' + (way.length || server ? '<h2>' + V.t('Ready to watch') + '</h2>' : '') + '<ul class="sv-grid' + (edit ? ' edit' : '') + '">' + gs.map(card).join('') + '</ul></section>' : '') +
      (list.length ? '' : V.empty(V.t('No downloads'), offline ? V.t('Nothing was downloaded on this device.') : V.t('Use {icon} on a film, an episode or a series (a season, or all of it) to watch it without a connection.', { icon: V.icon('download', 'tiny') }), offline ? '' : '<div class="btn-row empty-acts"><a class="btn" href="#/movies">' + V.t('Browse movies') + '</a><a class="btn" href="#/series">' + V.t('Browse series') + '</a></div>', 'download')) +
      (others ? '<p><button class="btn" data-d="others">' + V.icon('users') + ' ' + V.t('Downloads of the other profiles') + ' (' + others + ')</button></p>' : '') +
      (of || offline ? '' : '<label class="check dl-auto"><input type="checkbox" data-auto' + (V.pref('autoDeleteWatched') ? ' checked' : '') + '><span>' + V.t('Delete downloads automatically once watched') + '</span></label>');
    if (server) V.$('.dl-server', root).appendChild(server.el);
    var auto = V.$('[data-auto]', root);
    if (auto) auto.onchange = function (e) { V.setPref('autoDeleteWatched', e.target.checked); };
    if (keep) {
      var bs = V.$$('[data-d]', root), same = bs.filter(function (b) { return b.dataset.d === keep.d && b.dataset.k === keep.k; })[0], lis = keep.cls ? V.$$('.' + keep.cls, root) : [], li = lis[Math.min(keep.i, lis.length - 1)];
      var f = same || (li && (V.$('[data-d="' + keep.d + '"]', li) || V.$('button', li))) || bs[0] || V.$('a[href], button', root);
      if (f) { f.focus({ preventScroll: true }); window.scrollTo(0, y); }
    } else if (first && V.tvMode && !((V.pressedAt || 0) > t0)) { var ff = V.$('.sv-cb, .sv-eb', root); if (ff) ff.focus({ preventScroll: true }); }
    first = false;
  };
  var measure = function () { if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then(function (e) { space = { usage: e.usage || 0, quota: e.quota || 0 }; var u = V.$('[data-usage]', root), t = roomLine(mine()).text; if (u) { if (u.textContent !== t) u.textContent = t; } }, function () {}); };
  draw();
  measure();
  root.addEventListener('click', function (e) {
    var b = e.target.closest('[data-d]'); if (!b) return;
    var k = b.dataset.k, a = b.dataset.d, g = b.dataset.g !== undefined ? groups(mine()).filter(function (x) { return x.id === b.dataset.g; })[0] : null;
    if (a === 'play') V.downloads.play(k);
    else if (a === 'open') V.router.go('#/downloads?of=' + encodeURIComponent(b.dataset.g));
    else if (a === 'retry') V.downloads.retry(k);
    else if (a === 'pause') V.downloads.pause(!V.downloads.paused());
    else if (a === 'edit') { edit = !edit; draw(); }
    else if (a === 'rm' && g) V.downloads.trash(g.items.map(function (r) { return r.k; }));
    else if (a === 'del') V.downloads.trash([k]);
    else if (a === 'seen') V.downloads.trash(mine().filter(function (r) { return r.status === 'done' && seen(r) && (!of || r.sk === of); }).map(function (r) { return r.k; }));
    else if (a === 'stop') V.downloads.remove(k);
    else if (a === 'others') V.grownUps().then(function (ok) { if (ok) { V.downloads.everyone = true; draw(); } });
  });
  // (Back on a remote, or Escape: Edit closes, and not the page.)
  root.addEventListener('keydown', function (e) { if (edit && (e.key === 'Escape' || e.key === 'Esc' || e.key === 'GoBack' || e.key === 'BrowserBack' || e.keyCode === 10009 || e.keyCode === 461)) { edit = false; draw(); e.preventDefault(); e.stopPropagation(); } });
  var there = function () { return document.documentElement.contains(root); };
  var off = V.on('downloads', V.throttle(function () { if (there()) { draw(); measure(); } }, 500)), off2 = V.on('progress', function () { if (there() && !(V.watch && V.watch.it && !V.watch.mini)) draw(); });
  V.pageCleanup = function () { off(); if (typeof off2 === 'function') off2(); if (server) server.stop(); };
});
