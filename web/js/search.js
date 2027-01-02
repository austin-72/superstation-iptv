/* Instant search over the catalogue: a word index built a little at a time in the background (so the page never
   stalls), prefix and substring matches first, then typo-tolerant matches, then what sounds the same.
   (3.1.3: among names that match alike, what most people know comes first: fame() below.) */
'use strict';
V.search = (function () {
  var TYPE_W = { show: 4, movie: 3, live: 3, radio: 1, episode: 0 };
  var idx = null; // see fresh()
  var ver = 0; // goes up whenever what a search can find changes (remembered answers are dropped)
  var pending = false, urgent = false;

  // Everything but episodes is indexed by word: episodes are found through their series (an episode is called
  // "<series> S01E02"), which keeps the index a quarter the size.
  function fresh(src) {
    return {
      src: src, pos: 0, done: false,
      items: [], names: [], // id -> item, id -> its name in plain letters
      other: new Map(), // id -> its name as people type it without the apostrophes and dots, when that's not the same
      words: new Map(), // word -> [ids]
      list: [], // every word once (typo and middle-of-word matches)
      pre: new Map(), // first 1, 2 and 3 letters -> [words]
      groups: new Map(), // category in plain letters -> [ids]
      byNo: new Map(), // channel number -> [ids]
      ini: new Map(), // the first letters of a well-known title's words ("lotr", "himym") -> [ids]
      starts: new Map(), // the name's first 1, 2 and 3 letters -> [ids] (one or two letters typed: what starts with them)
      gnorm: new Map(), snames: new Map(), mark: [], qid: 0,
    };
  }

  /** A name as it's typed without its apostrophes and dots ("Ocean's Eleven": oceans eleven, "S.W.A.T.": swat,
   *  "9-1-1": 911, "L'Équipe": lequipe), or '' when that changes nothing. (3.0.10: in plain letters these are "ocean s
   *  eleven" and "s w a t", so "oceans 11", "greys anatmy" and "swat" found nothing.) */
  var APO = /[\u2019'\u2018\u0060\u00b4\u02bc]/, LETTERS = /(^| )([a-z0-9](?: [a-z0-9])+)(?= |$)/g;
  function plainer(raw, n) {
    var o = APO.test(raw) ? V.norm(String(raw).replace(/[\u2019'\u2018\u0060\u00b4\u02bc]/g, '')) : n;
    // (Letters and digits on their own, one after another.)
    if (/(^| )[a-z0-9] [a-z0-9]( |$)/.test(o)) o = o.replace(LETTERS, function (m, sp, run) { return sp + run.replace(/ /g, ''); });
    return o === n ? '' : o;
  }

  function addItem(x, it) {
    var id = x.items.length, n = V.norm(it.n), o = plainer(it.n, n);
    x.items.push(it); x.names.push(n);
    var ws = n.split(' ');
    if (o) { x.other.set(id, o); ws = ws.concat(o.split(' ')); }
    for (var j = 0; j < ws.length; j++) {
      var w = ws[j];
      if (!w) continue;
      var l = x.words.get(w);
      if (!l) {
        x.words.set(w, (l = []));
        x.list.push(w);
        for (var p = 1; p <= 3 && p <= w.length; p++) { var k = w.slice(0, p), b = x.pre.get(k); if (!b) x.pre.set(k, (b = [])); b.push(w); }
      }
      if (l[l.length - 1] !== id) l.push(id);
    }
    for (var q = 1; q <= 3 && q <= n.length; q++) { var sk = n.slice(0, q), sl = x.starts.get(sk); if (!sl) x.starts.set(sk, (sl = [])); sl.push(id); }
    if (o) for (var oq = 1; oq <= 3 && oq <= o.length; oq++) { var ok = o.slice(0, oq); if (ok === n.slice(0, oq)) continue; var ol = x.starts.get(ok); if (!ol) x.starts.set(ok, (ol = [])); ol.push(id); }
    // (Only of what many people know: nobody types the others so.)
    if (it.fm >= 22 && ws.length > 2 && it.t !== 'live') {
      var iw = initials(ART.test(n) ? n.replace(ART, '') : n);
      if (iw.length > 2) { var il = x.ini.get(iw); if (!il) x.ini.set(iw, (il = [])); il.push(id); }
    }
    if (it.no) { var nl = x.byNo.get(it.no); if (!nl) x.byNo.set(it.no, (nl = [])); nl.push(id); }
    if (it.g) {
      var g = x.gnorm.get(it.g);
      if (g === undefined) x.gnorm.set(it.g, (g = V.norm(it.g)));
      if (g) { var gl = x.groups.get(g); if (!gl) x.groups.set(g, (gl = [])); gl.push(id); }
    }
    // Smarter categories by name too: "christmas", "halloween", "netflix" find what's in them.
    if (it.sc && V.smart && V.smart.on()) for (var si = 0; si < it.sc.length; si++) {
      var sn = x.snames.get(it.sc[si]);
      if (sn === undefined) x.snames.set(it.sc[si], (sn = V.smart.searchNames(it.sc[si])));
      for (var sj = 0; sj < sn.length; sj++) { if (!sn[sj] || sn[sj] === g) continue; var sl2 = x.groups.get(sn[sj]); if (!sl2) x.groups.set(sn[sj], (sl2 = [])); if (sl2[sl2.length - 1] !== id) sl2.push(id); }
    }
  }

  /** Indexes for up to `ms` milliseconds; true once everything is in. */
  function step(ms) {
    var x = idx, src = x.src, end = V.now() + ms;
    while (x.pos < src.length) {
      var it = src[x.pos++];
      if (it && it.t !== 'episode') addItem(x, it);
      if ((x.pos & 127) === 0 && V.now() > end) break;
    }
    if (x.pos >= src.length && !x.done) {
      x.done = true; ver++; cache = {}; urgent = false;
      V.emit('search-ready');
    }
    return x.done;
  }

  function schedule() {
    if (pending || !idx || idx.done) return;
    // (3.0.10: a TV has enough to do while a big catalogue is coming in, page by page: the index waits until all of it
    // is — catalogComplete — or something is searched for.)
    if (S.catalogLoading && S.catLite && !urgent) return;
    pending = true;
    V.idle(function (dl) {
      pending = false;
      if (!idx || idx.done) return;
      // (Nor while someone moves about with the remote: a slice of this took two thirds as long again as the press.)
      if (S.catLite && !urgent && Date.now() - (V.pressedAt || 0) < 600) { pending = true; setTimeout(function () { pending = false; schedule(); }, 600); return; }
      step(Math.max(4, dl.timeRemaining()));
      schedule();
    }, { soon: urgent, max: 12 });
  }

  /** The catalogue changed. append: the new list is the old one with more on the end (more pages of a big catalogue). */
  function reset(append) {
    var src = S.items || [];
    if (append && idx && idx.src.length && src.length >= idx.src.length && src[0] === idx.src[0] && src[idx.src.length - 1] === idx.src[idx.src.length - 1]) {
      idx.src = src; idx.done = idx.pos >= src.length;
    } else { idx = fresh(src); urgent = false; }
    ver++; cache = {};
    schedule();
  }
  /**
   * The catalogue changed here and there (store.js changeCatalog): what went — gone: key → title — is passed over from now
   * on, and what came is on the end of `src`, from `pos`. (3.4.0: each new version, for a handful of new films, had all of a
   * hundred thousand names read again: seconds of work on a TV, several times a day.)
   */
  var GONE = { k: '', t: 'gone', n: '' };
  function change(gone, src, pos) {
    var x = idx, id, it, n = 0;
    if (!x || !x.done) { idx = fresh(src); ver++; cache = {}; schedule(); return; }
    for (id = 0; gone.size && id < x.items.length; id++) {
      it = x.items[id];
      if (gone.get(it.k) !== it) continue;
      x.items[id] = GONE; x.names[id] = ''; x.other.delete(id); n++;
    }
    x.gone = (x.gone || 0) + n;
    if (x.gone > x.items.length / 10) { idx = fresh(src); } else { x.src = src; x.pos = pos; x.done = pos >= src.length; }
    ver++; cache = {};
    schedule();
  }
  // (V.indexMore puts the longer list in S.items before it calls reset(true): a search in between found a list it
  // didn't know and started the whole index again, so most of the catalogue went missing from results until it was
  // rebuilt. reset(true) keeps what's indexed when the new list is the old one with more on the end, and starts again otherwise.)
  function sync() { if (!idx || (idx.src !== S.items && S.items)) reset(true); }

  /** Damerau–Levenshtein distance, giving up early past `max`. */
  function dist(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var prev2 = null, prev = [], cur;
    for (var j = 0; j <= b.length; j++) prev[j] = j;
    for (var i = 1; i <= a.length; i++) {
      cur = [i];
      var best = i;
      for (var k = 1; k <= b.length; k++) {
        var cost = a.charCodeAt(i - 1) === b.charCodeAt(k - 1) ? 0 : 1;
        var v = Math.min(prev[k] + 1, cur[k - 1] + 1, prev[k - 1] + cost);
        if (prev2 && i > 1 && k > 1 && a[i - 1] === b[k - 2] && a[i - 2] === b[k - 1]) v = Math.min(v, prev2[k - 2] + 1);
        cur[k] = v;
        if (v < best) best = v;
      }
      if (best > max) return max + 1;
      prev2 = prev; prev = cur;
    }
    return prev[b.length];
  }

  /** How well a name (plain letters) matches: the whole query exactly, at the start, at a word, inside a word; or
   *  every word typed somewhere in it. 0: not at all. */
  // (3.0.10: French, Spanish… ones too — "haine" is La Haine as "matrix" is The Matrix.)
  var ART = /^(the|a|an|le|la|les|l|un|une|el|los|las|il|der|das) /;
  // Small words a name may leave out ("fast and furious" is Fast & Furious), and numbers written either way.
  var STOP = { and: 1, the: 1, of: 1, a: 1, an: 1, n: 1, to: 1, in: 1, le: 1, la: 1, les: 1, l: 1, de: 1, du: 1, des: 1, d: 1, et: 1, un: 1, une: 1, plus: 1 };
  // (3.0.10: each way of writing one stands for all the others: "rocky four" and "ocean's 11" found nothing, and nor did
  // "dr who" or "kill bill volume 2".)
  var ALT = {};
  ['1 i one', '2 ii two', '3 iii three', '4 iv four', '5 v five', '6 vi six', '7 vii seven', '8 viii eight', '9 ix nine', '10 x ten', '11 xi eleven', '12 xii twelve', '13 xiii thirteen',
    '14 xiv fourteen', '15 xv fifteen', '16 xvi sixteen', '17 xvii seventeen', '18 xviii eighteen', '19 xix nineteen', '20 xx twenty', '21 xxi',
    'dr doctor', 'mr mister', 'st saint', 'vol volume', 'pt part'].forEach(function (l) {
    var a = l.split(' ');
    a.forEach(function (w) { ALT[w] = a.filter(function (o) { return o !== w; }); });
  });
  /** One of a word's other ways of writing it, as a word of its own in a name. */
  function hasAlt(n, al) { var s = ' ' + n + ' '; for (var i = 0; i < al.length; i++) if (s.indexOf(' ' + al[i] + ' ') >= 0) return true; return false; }
  // (3.1.3: one word typed that's the whole of a little-known title no longer goes before a famous one that starts with
  // it — "break" was four films called Break, then Breaking Bad. Two words or more that are a title are that title.)
  /** A title's score: its name's, or that of its name without apostrophes and dots when that's nearer what's typed. */
  function scoreOf(x, id, Q) {
    var s = scoreName(x.names[id], Q), o = s < Q.whole - 2 && x.other.size ? x.other.get(id) : '';
    return o ? Math.max(s, scoreName(o, Q) - 1) : s;
  }
  function scoreName(n, Q) {
    if (n === Q.nq) return Q.whole;
    if (Q.na && n === Q.na) return Q.whole - 3; // ("a and e", "fast and furious": A&E, Fast & Furious)
    for (var v = 0; v < Q.ways.length; v++) if (n === Q.ways[v] || (!Q.art && ART.test(n) && n.replace(ART, '') === Q.ways[v])) return Q.whole - 4;
    // (3.0.10: a whole word before the start of a longer one: "wick" is in John Wick, which was after everything "Wicked…".)
    var p = n.indexOf(Q.nq), L = Q.nq.length;
    // (The last word half typed and nothing after it: "home alon" is Home Alone before Home Alone 2.)
    if (p === 0) return n.charAt(L) === ' ' ? 90 : n.length <= L * 1.6 && n.indexOf(' ', L) < 0 ? 88 : 84;
    // ("The" left off: "dark knight" is The Dark Knight.)
    if (!Q.art && n.length > 3 && ART.test(n)) { var n2 = n.replace(ART, ''); if (n2 === Q.nq) return Q.whole - 2; if (n2.lastIndexOf(Q.nq, 0) === 0) return n2.charAt(L) === ' ' ? 89 : n2.length <= L * 1.6 && n2.indexOf(' ', L) < 0 ? 87 : 83; }
    if (p > 0) { var ps = n.indexOf(Q.spq); return ps < 0 ? 50 : (n + ' ').indexOf(Q.spq + ' ') >= 0 ? 82 : 74; }
    var inside = 0, miss = 0, whole = 0, got = 0, at = -1, order = 1, nn = n + ' ';
    for (var t = 0; t < Q.toks.length; t++) {
      var tk = Q.toks[t], al = Q.alt[t], here = n.lastIndexOf(tk, 0) === 0 ? 0 : n.indexOf(Q.sp[t]);
      if (here >= 0) { got += tk.length; if (nn.lastIndexOf(tk + ' ', 0) === 0 || nn.indexOf(Q.sp[t] + ' ') >= 0) whole++; if (here < at) order = 0; at = here; }
      else if (al && hasAlt(n, al)) { got += tk.length; whole++; }
      else if (n.indexOf(tk) >= 0) { inside++; got += tk.length; }
      else if (Q.opt[t]) miss++;
      else return 0;
    }
    if (miss === Q.toks.length) return 0;
    return words(Q, n, inside, miss, whole, got, order);
  }
  /** Every word typed is somewhere in a name, not one after the other: better the more of them are whole words, in the
   *  order typed, and the less else there is in the name. ("potter prisoner": Harry Potter and the Prisoner of Azkaban.) */
  function words(Q, n, inside, miss, whole, got, order) {
    return 56 + Math.min(8, 2 * whole) + (order ? 6 : 0) + Math.round(12 * Math.min(1, got / n.replace(/ /g, '').length)) - 9 * inside - 3 * miss;
  }

  /** A name against what's typed, a typo or two allowed: each word typed starts a word of the name, or is one with a
   *  letter or two wrong. 0: not that either. */
  function fuzzy(n, Q) {
    var ws = n.split(' '), typos = 0, miss = 0, whole = 0, got = 0;
    for (var t = 0; t < Q.toks.length; t++) {
      var tk = Q.toks[t], al = Q.alt[t];
      if (n.lastIndexOf(tk, 0) === 0 || n.indexOf(Q.sp[t]) >= 0) { got += tk.length; if (ws.indexOf(tk) >= 0) whole++; continue; }
      if (al && hasAlt(n, al)) { got += tk.length; whole++; continue; }
      var d = 9;
      // (Three letters: one wrong, beside other words — "jon wick".)
      if (tk.length >= 4 || (tk.length === 3 && !al && Q.toks.length > 1 && !Q.opt[t] && !/\d/.test(tk))) {
        var max = tk.length >= 8 ? 2 : 1;
        // (How far each word is from this one is worked out once: ten thousand channels called "… Sports …" were each
        // compared letter by letter with the word typed — a third of a second for one key press on a TV.)
        var far = (Q.far || (Q.far = []))[t] || (Q.far[t] = new Map());
        for (var w = 0; w < ws.length && d > 0; w++) {
          var wd = ws[w], wdD = far.get(wd);
          if (wdD === undefined) {
            wdD = 9;
            if (Math.abs(wd.length - tk.length) <= max) wdD = Math.min(wdD, dist(tk, wd, max));
            // (Still typing it: the start of a longer word.)
            if (wd.length > tk.length) wdD = Math.min(wdD, dist(tk, wd.slice(0, tk.length), max));
            far.set(wd, wdD);
          }
          if (wdD < d) d = wdD;
        }
        if (d > max) d = 9;
      }
      if (d < 9) { got += tk.length - d; typos += d; }
      else if (Q.opt[t]) miss++;
      else return 0;
    }
    if (miss === Q.toks.length) return 0;
    return words(Q, n, 0, miss, whole, got, 0) - typos * 7 + (ws.length - (ART.test(n) ? 1 : 0) <= Q.toks.length ? 12 : 0);
  }

  /** The letters in a word, a bit each. */
  function letters(w) { var m = 0; for (var i = 0; i < w.length; i++) m |= 1 << (w.charCodeAt(i) & 31); return m; }
  /** Could two words be `max` typos apart, by the letters in them? (3.0.10: a letter one has and the other doesn't takes
   *  a typo each: nearly every word of the catalogue is ruled out by that, without going through it letter by letter.) */
  function near2(ma, mb, max) {
    var d = ma & ~mb, n = 0;
    while (d) { if (++n > max) return false; d &= d - 1; }
    d = mb & ~ma; n = 0;
    while (d) { if (++n > max) return false; d &= d - 1; }
    return true;
  }

  /** Words of the index starting with tk. */
  function wordsFrom(x, tk) {
    var b = x.pre.get(tk.length <= 3 ? tk : tk.slice(0, 3));
    if (!b) return [];
    if (tk.length <= 3) return b;
    var out = [];
    for (var i = 0; i < b.length; i++) if (b[i].lastIndexOf(tk, 0) === 0) out.push(b[i]);
    return out;
  }

  var EPCODE = /^(s\d{1,2}(e\d{1,4})?|e\d{1,4}|\d{1,2}x\d{1,3})$/;
  /** An episode code as episodes are named ("Show S01E02"): "s1e2" and "1x02" are s01e02, "s2" s02, "e5" e05. */
  function epPad(t) {
    var pad = function (d) { d = String(+d); return d.length < 2 ? '0' + d : d; };
    var m = /^s(\d{1,2})(?:e(\d{1,4}))?$/.exec(t);
    if (m) return 's' + pad(m[1]) + (m[2] ? 'e' + pad(m[2]) : '');
    if ((m = /^e(\d{1,4})$/.exec(t))) return 'e' + pad(m[1]);
    if ((m = /^(\d{1,2})x(\d{1,3})$/.exec(t))) return 's' + pad(m[1]) + 'e' + pad(m[2]);
    return t;
  }
  var epNames = new Map();
  function epName(e) { var n = epNames.get(e); if (n === undefined) { if (epNames.size > 30000) epNames = new Map(); n = V.norm(e.n); epNames.set(e, n); } return n; }

  var cache = {}, cacheN = 0;

  // Words that say what is wanted, not what it's called ("dune movie", "the office us", "the bear season 2"): the name
  // needn't have them. The kind they name goes a little higher.
  var KIND = { movie: 'movie', movies: 'movie', film: 'movie', films: 'movie', show: 'show', shows: 'show', series: 'show', tv: 'show', channel: 'live', channels: 'live' };
  var ASIDE = { us: 1, uk: 1, usa: 1, hd: 1, '4k': 1, full: 1, online: 1, watch: 1, free: 1, season: 1, episode: 1, episodes: 1, seasons: 1 };
  /** "the bear season 2 episode 3" as episodes are written: "the bear s2e3". */
  function tidy(nq) {
    return nq.replace(/ (?:season|series) (\d{1,2})(?: (?:episode|ep) (\d{1,4}))?(?= |$)/, function (m, s, e) { return ' s' + s + (e ? 'e' + e : ''); })
      .replace(/ (?:episode|ep) (\d{1,4})(?= |$)/, ' e$1');
  }

  /**
   * How well known a title is: 0 to 27, from how many people have rated it (fm: the server's, lib/catalog.js fameOf).
   * Names that match alike are in this order, and a famous one that starts with what's typed is before an unknown one
   * called exactly that. A channel: one with a guide, in the household's country, that several lists have.
   */
  function fame(it) {
    if (it.t !== 'live' && it.t !== 'radio') return it.fm ? it.fm * 0.55 : it.pp ? Math.min(16, 3 * Math.log(1 + it.pp)) : 0; // (none yet: a catalogue saved by an older version)
    // (fm: how well known the channel is, lib/chanfame.js, 3.2.0. By its copies alone "cbs" was a station in Reno. And your city's.)
    var s = (it.E ? 6 : 0) + (it.fm ? 2 + it.fm * 0.2 : Math.min(5, it.a ? it.a.length : it.na || 0)) + (V.isLocal && V.isLocal(it) ? 8 : 0), sc = it.sc, home = S.settings && S.settings.smart && S.settings.smart.region;
    if (home && sc && sc.indexOf('c:' + home) >= 0) s += 5;
    // (A provider's numbered event channels — "NHL | 08" — are empty most of the time.)
    if (it.evc || NUMBERED.test(it.n)) s -= it.es === 'live' ? 2 : it.es === 'none' || !it.ev ? 18 : 8;
    return s;
  }
  var NUMBERED = /[|:#]\s*(?:event\s*)?\d{1,3}\s*$|\bevent\s*\d{1,3}\s*$/i;
  /** What you've watched, or have in your list or favourites. */
  function mine() {
    var o = {}, d = S.data || {}, pr = d.progress || {}, k;
    for (k in pr) { o[k] = 1; if (pr[k] && pr[k].sk) o[pr[k].sk] = 1; }
    (d.list || []).forEach(function (x) { o[x] = 1; });
    (d.favs || []).forEach(function (x) { o[x] = 2; });
    return o;
  }
  /** The first letters of a name's words. */
  function initials(n) { var o = ''; for (var i = 0; i < n.length; i++) if (i === 0 || n.charAt(i - 1) === ' ') o += n.charAt(i); return o; }

  /**
   * How a word sounds, roughly, in a few consonants: "fone" and "phone" are fn, "kwite" and "quite" kt. For words
   * nobody spells right, when nothing is found by its letters. (English spelling; vowels count only at the start.)
   */
  function sound(w) {
    if (/\d/.test(w)) return '';
    var s = w.replace(/^(kn|gn|pn)/, 'n').replace(/^wr/, 'r').replace(/^ps/, 's').replace(/^x/, 's').replace(/sch|sh|tch|cch|ch/g, 'C').replace(/ph/g, 'f').replace(/gh(?=t|$)/g, '')
      .replace(/dg(?=[eiy])/g, 'j').replace(/g(?=[ei])/g, 'j').replace(/c(?=[eiy])/g, 's').replace(/[cq]/g, 'k').replace(/x/g, 'ks').replace(/z/g, 's').replace(/(.)\1+/g, '$1');
    var v = /^[aeiouy]/.test(s) ? 'a' : /^[hw]/.test(s) ? s.charAt(0) : '';
    return v + s.replace(/[aeiouyhw]/g, '');
  }

  /**
   * opts: { types: ['movie','show',…], limit, episodes: bool, groups: false }
   * Returns items, best first.
   */
  function find(q, opts) {
    opts = opts || {};
    var nq = tidy(V.norm(q));
    if (!nq) return [];
    sync();
    var lim = opts.limit || 200;
    var key = nq + '|' + (opts.types ? opts.types.join(',') : '') + '|' + (opts.episodes ? 1 : 0) + (opts.groups === false ? 0 : 1) + '|' + lim;
    var hit = cache[key];
    if (hit && hit.ver === ver && Date.now() - hit.at < 20000) return copy(hit.res);
    var res = run(nq, opts, lim);
    // (An episode that isn't there, or a series whose episodes aren't loaded: the series itself.)
    if (!res.length && nq.indexOf(' ') > 0) {
      var core = nq.split(' ').filter(function (t) { return !EPCODE.test(t); }).join(' ');
      if (core && core !== nq) { var p0 = res.partial; res = run(core, { types: opts.types, groups: opts.groups }, lim); if (p0) res.partial = true; }
    }
    if (res.partial) return res; // (not kept: there's more to find in a moment)
    if (++cacheN > 60) { cache = {}; cacheN = 0; }
    cache[key] = { ver: ver, at: Date.now(), res: res };
    return copy(res);
  }

  /** (scores: how well each one matches, in the same order: the search page puts other finds among them.) */
  function copy(res) { var c = res.slice(); c.scores = res.scores; return c; }

  function run(nq, opts, lim) {
    var x = idx;
    var toks = nq.split(' ').filter(Boolean);
    // A year with other words ("dune 2021"): that year's first, and not a word the name must have.
    var yr = 0, kind = '';
    // (Words of the kind only beside others that say more: "movie" on its own, or "the show", is looked for as it is.)
    var plain = toks.some(function (t) { return !KIND.hasOwnProperty(t) && !ASIDE.hasOwnProperty(t) && !STOP.hasOwnProperty(t) && !EPCODE.test(t); });
    var Q = { nq: nq, whole: 100 + Math.min(16, 8 * (toks.length - 1)), spq: ' ' + nq, toks: toks, sp: toks.map(function (t) { return ' ' + t; }), art: ART.test(nq),
      na: / and /.test(nq) ? nq.replace(/ and /g, ' ') : '',
      alt: toks.map(function (t) { return ALT.hasOwnProperty(t) ? ALT[t] : null; }),
      opt: toks.map(function (t, i) {
        if (toks.length > 1 && /^(19|20)\d\d$/.test(t)) { yr = +t; return 1; }
        if (plain && KIND.hasOwnProperty(t)) { kind = KIND[t]; return 1; }
        return toks.length > 1 && (STOP.hasOwnProperty(t) || plain && i && ASIDE.hasOwnProperty(t)) ? 1 : 0;
      }) };
    // What's typed with a number or a short form written the other ways: "rocky 4" is Rocky IV, "dr strange" Doctor Strange.
    Q.ways = [];
    if (toks.length > 1) for (var tw1 = 0; tw1 < toks.length && Q.ways.length < 8; tw1++) (Q.alt[tw1] || []).forEach(function (o) { var c = toks.slice(); c[tw1] = o; Q.ways.push(c.join(' ')); });
    var types = opts.types ? new Set(opts.types) : null;
    var names = x.names, items = x.items, mark = x.mark, qid = ++x.qid;
    var sc = new Map();
    var tw = function (it) { return TYPE_W[it.t] || 0; };
    var consider = function (id) {
      if (mark[id] === qid) return;
      mark[id] = qid;
      var it = items[id];
      if (types && !types.has(it.t)) return;
      var n = names[id], s = scoreOf(x, id, Q);
      if (s) sc.set(id, s + tw(it) - Math.min(8, n.length / 12));
    };
    // One to three letters: what starts with them is plenty (and far quicker than every word starting with them).
    var enough = false;
    var A = toks.length === 1 && nq.length <= 3 ? x.starts.get(nq) : null;
    if (A) { for (var a = 0; a < A.length; a++) consider(A[a]); enough = sc.size >= lim; }
    // Candidates: everything with a word starting like the most telling word typed (the one with fewest titles).
    var best = null, bestCost = Infinity;
    for (var t = 0; t < toks.length && !enough; t++) {
      if ((Q.opt[t] || Q.alt[t]) && toks.length > 1 && toks.some(function (o, i) { return !Q.opt[i] && !Q.alt[i]; })) continue;
      var ws = wordsFrom(x, toks[t]), cost = 0;
      for (var w = 0; w < ws.length && cost < bestCost; w++) cost += x.words.get(ws[w]).length;
      if (cost < bestCost || (cost === bestCost && best && toks[t].length > best.tk.length)) { bestCost = cost; best = { tk: toks[t], ws: ws }; }
    }
    if (best) for (var b = 0; b < best.ws.length; b++) { var l = x.words.get(best.ws[b]); for (var j = 0; j < l.length; j++) consider(l[j]); }
    // Not many: also where it's in the middle of a word ("sports" in "nbcsports", "zz" in "jazz").
    if (best && sc.size < lim) {
      for (var m = 0; m < x.list.length; m++) {
        var wd = x.list[m];
        if (wd.length > best.tk.length && wd.indexOf(best.tk, 1) > 0) { var l2 = x.words.get(wd); for (var j2 = 0; j2 < l2.length; j2++) consider(l2[j2]); }
      }
    }
    // Spelled together or apart ("spiderman" is Spider-Man, "super man" Superman): names without their spaces.
    var sq = nq.replace(/ /g, '');
    // (Three or four letters: only how a name starts — "xmen", "911", "tsn3".)
    var sqs = sq.length < 5;
    if (sc.size < 20 && sq.length >= 3 && x.done) {
      // (3.0.10: looked for in the names as they are, a space allowed between any two letters: a copy of all 106,000 names
      // without theirs was made at the first word that needed it, a tenth of a second there and then, and kept.)
      var rs = new RegExp((sqs ? '^' : '') + sq.split('').join(' ?'));
      for (var u = 0; u < names.length; u++) {
        var un = names[u], ui = un.search(rs);
        if (ui < 0 || sc.has(u) || (ui > 0 && un.charAt(ui - 1) !== ' ')) continue; // (only from the start of a word: "heart" isn't in "The Art")
        var itu = items[u];
        if (types && !types.has(itu.t)) continue;
        sc.set(u, (ui > 0 ? 52 : un.replace(/ /g, '').length === sq.length ? 100 : 80) + tw(itu) - Math.min(8, un.length / 12));
      }
    }
    // A channel number.
    if (/^[1-9]\d{0,4}$/.test(nq)) (x.byNo.get(+nq) || []).forEach(function (id) { var it = items[id]; if (types && !types.has(it.t)) return; sc.set(id, Math.max(sc.get(id) || 0, Q.whole - 1 + tw(it) - Math.min(8, names[id].length / 12))); });
    // A category's name.
    if (opts.groups !== false && !enough && sc.size < lim * 3) {
      x.groups.forEach(function (ids, g) {
        if (sc.size >= lim * 3 || (g !== nq && g.lastIndexOf(nq, 0) !== 0)) return;
        for (var i = 0; i < ids.length && sc.size < lim * 3; i++) {
          var id = ids[i];
          if (sc.has(id)) continue;
          var it = items[id];
          if (types && !types.has(it.t)) continue;
          sc.set(id, 18 + tw(it) - Math.min(8, names[id].length / 12));
        }
      });
    }
    var out = [], entry = new Map();
    sc.forEach(function (s, id) { if (items[id] === GONE) return; var en = { s: s, n: names[id], it: items[id] }; entry.set(id, en); out.push(en); });
    // Still being indexed (just after the catalogue came): look through some of what isn't yet, the slow way.
    if (!x.done) {
      urgent = true; schedule();
      var src = x.src, stop = Math.min(src.length, x.pos + 4000);
      for (var r = x.pos; r < stop; r++) {
        var it3 = src[r];
        if (!it3 || it3.t === 'episode' || (types && !types.has(it3.t))) continue;
        var n3 = V.norm(it3.n), o3 = plainer(it3.n, n3), s3 = Math.max(scoreName(n3, Q), o3 ? scoreName(o3, Q) - 1 : 0);
        if (s3) out.push({ s: s3 + tw(it3) - Math.min(8, n3.length / 12), n: n3, it: it3 });
      }
    }
    // Episodes: those of the best-matching series (typed "s2", "s01e04"… too).
    if (opts.episodes && (!types || types.has('episode'))) {
      var core = toks.filter(function (tk) { return !EPCODE.test(tk); });
      var shows = [];
      if (core.length) {
        if (core.length === toks.length && (!types || types.has('show'))) { for (var o = 0; o < out.length; o++) if (out[o].it.t === 'show') shows.push(out[o]); }
        else shows = run(core.join(' '), { types: ['show'], groups: false }, 40).map(function (it, i) { return { s: 1000 - i, it: it }; });
        if (shows.length > 30) { shows.sort(function (a, b) { return b.s - a.s; }); shows.length = 30; }
        // (The codes typed as the names have them: "s1e2" found nothing in "… s01e02".)
        var etoks = toks.map(function (tk) { return EPCODE.test(tk) ? epPad(tk) : tk; }), enq = etoks.join(' ');
        var Qe = enq === nq ? Q : { nq: enq, whole: Q.whole, spq: ' ' + enq, toks: etoks, sp: etoks.map(function (t) { return ' ' + t; }), art: Q.art, alt: Q.alt, opt: Q.opt, ways: [], na: '' };
        shows.forEach(function (sh) {
          var eps = sh.it._eps || (S.epsByShow && S.epsByShow.get(sh.it.k)) || [];
          for (var e = 0; e < eps.length; e++) {
            var ep = eps[e], en = epName(ep), es = scoreName(en, Qe);
            if (es) out.push({ s: es - Math.min(8, en.length / 12), n: en, it: ep });
          }
        });
      }
    }
    // Few good hits: allow typos — one per four letters of a word, at most two — every word typed still in the name
    // ("the last huose", "how to train your dargon"), scored on the whole name like the rest.
    var bestS = 0;
    for (var bs = 0; bs < out.length; bs++) if (out[bs].s > bestS) bestS = out[bs].s;
    // (Not when what's typed is there as it is: it brought words that only look like it.)
    if (nq.length >= 4 && (bestS < 74 || (out.length < 3 && bestS < 86))) {
      var fz = toks.map(function (tk, ti) { return { tk: tk, ti: ti }; }).filter(function (o) { return o.tk.length >= 4 && !Q.opt[o.ti] && (!Q.alt[o.ti] || toks.length === 1); })
        .sort(function (a, b) { return b.tk.length - a.tk.length; }).slice(0, 2);
      var tried = {};
      fz.forEach(function (o) {
        var tk = o.tk, max = tk.length >= 8 ? 2 : 1;
        var pool = max < 2 ? x.pre.get(tk[0]) || [] : x.list;
        var lt = letters(tk);
        for (var i = 0; i < pool.length; i++) {
          var wd2 = pool[i];
          if (Math.abs(wd2.length - tk.length) > max || !near2(lt, letters(wd2), max) || dist(tk, wd2, max) > max) continue;
          var list = x.words.get(wd2);
          for (var k = 0; k < list.length; k++) {
            var id2 = list[k];
            if (tried[id2]) continue;
            tried[id2] = 1;
            var it2 = items[id2];
            if (types && !types.has(it2.t)) continue;
            var fs = fuzzy(names[id2], Q), on = x.other.get(id2);
            if (on) fs = Math.max(fs, fuzzy(on, Q));
            if (!fs) continue;
            var ts = fs + tw(it2) - Math.min(8, names[id2].length / 12), cur = entry.get(id2);
            if (!cur) { cur = { s: ts, n: names[id2], it: it2 }; entry.set(id2, cur); out.push(cur); } else if (ts > cur.s) cur.s = ts;
          }
        }
      });
    }
    // The first letters of a well-known title: "lotr", "himym", "got".
    if (toks.length === 1 && /^[a-z]{3,6}$/.test(nq) && !ALT.hasOwnProperty(nq)) {
      var byIni = function (ids, base) {
        ids.forEach(function (id) {
          var it5 = items[id], is = base + tw(it5), en5 = entry.get(id);
          if (types && !types.has(it5.t)) return;
          if (!en5) { en5 = { s: is, n: names[id], it: it5 }; entry.set(id, en5); out.push(en5); } else if (is > en5.s) en5.s = is;
        });
      };
      if (x.ini.has(nq)) byIni(x.ini.get(nq), 84);
      if (nq.length > 3) x.ini.forEach(function (ids, k) { if (k !== nq && k.lastIndexOf(nq, 0) === 0) byIni(ids, 76); });
    }
    // Yours first — watched, in your list, a favourite channel; things you've hidden last.
    var my = mine();
    var hidden = S.data && S.data.hidden && S.data.hidden.length ? new Set(S.data.hidden) : null;
    // Better known ones first among those that match as well, and the year and the kind typed.
    for (var h = 0; h < out.length; h++) {
      var e2 = out[h], it4 = e2.it;
      if (hidden && hidden.has(it4.k)) e2.s -= 60;
      if (my[it4.k]) e2.s += my[it4.k] > 1 ? 12 : 8;
      e2.s += fame(it4);
      if (kind) e2.s += it4.t === kind || (kind === 'live' && it4.t === 'radio') ? 8 : 0;
      if (yr && it4.y) e2.s += it4.y === yr ? 25 : -4;
    }
    // Lots of matches: only the best few hundred need sorting properly.
    if (out.length > lim * 3 && typeof Float64Array !== 'undefined' && Float64Array.prototype.sort) {
      var fa = new Float64Array(out.length);
      for (var q2 = 0; q2 < out.length; q2++) fa[q2] = -out[q2].s;
      fa.sort();
      var cut = -fa[lim - 1];
      out = out.filter(function (y) { return y.s >= cut; });
    }
    // Ties go alphabetically (by the plain-letters name, which is much quicker to compare than localeCompare).
    out.sort(function (a, b) { return b.s - a.s || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0); });
    var res = new Array(Math.min(lim, out.length));
    res.scores = new Array(res.length);
    for (var z = 0; z < res.length; z++) { res[z] = out[z].it; res.scores[z] = out[z].s; }
    if (!x.done) res.partial = true;
    return res;
  }

  /**
   * When find() has nothing: the titles nearest to what's typed, the nearest first — with most of its words, spelled
   * more wrongly than find() forgives ("shits creek"), sounding the same ("fone booth", "kwite place"), or a word that's the
   * first letters of a few ("law and order svu"). (3.0.10: "top gun 2" or "deadpool 3" was an empty page, for films that
   * are here under other names. 3.1.3: by sound too, and only what has most of what's typed: the rest was no help.)
   */
  function near(q, opts) {
    opts = opts || {};
    var nq = tidy(V.norm(q)), x = idx, lim = opts.limit || 24;
    if (!x || !nq || nq.length < 3) return [];
    var types = opts.types ? new Set(opts.types) : null;
    var all = nq.split(' '), toks = all.filter(function (t, i, a) { return a.indexOf(t) === i && !STOP.hasOwnProperty(t) && !EPCODE.test(t); });
    var said = toks.filter(function (t) { return !KIND.hasOwnProperty(t) && !ASIDE.hasOwnProperty(t); });
    if (said.length) toks = said;
    toks = toks.slice(0, 8);
    if (!toks.length) return [];
    var total = 0, got = new Map(); // id -> [letters matched, how far off]
    var put = function (id, len, off) { var g = got.get(id); if (g) { g[0] += len; g[1] += off; } else got.set(id, [len, off]); };
    var words = x.list, snd = null;
    toks.forEach(function (tk) {
      // (A number is little of what's said: "deadpool 3" is about Deadpool.)
      var num = /\d/.test(tk), size = num ? 1 : tk.length;
      total += size;
      var al = ALT.hasOwnProperty(tk) ? ALT[tk] : null;
      var max = num || al || tk.length < 4 ? 0 : tk.length < 5 ? 1 : tk.length < 9 ? 2 : 3, lt = letters(tk), at = new Map(); // id -> how far off, for this word
      var ts = al || tk.length < 4 ? '' : sound(tk);
      if (ts.length < 2) ts = '';
      if (ts && !snd) snd = sounds(x);
      if (!al && (tk.length > 2 || num) || toks.length > 1) for (var i = 0; i < words.length; i++) {
        var w = words[i], d = w === tk || (al && al.indexOf(w) >= 0) ? 0 : tk.length > 3 && w.lastIndexOf(tk, 0) === 0 ? 0.5 : 9;
        if (d > 0 && max && w.length > 3 && w.charAt(0) === tk.charAt(0) && Math.abs(w.length - tk.length) <= max && near2(lt, letters(w), max)) d = Math.min(d, dist(tk, w, max));
        if (ts && d > 0.5) {
          var ws = snd[i];
          if (d <= max) { // (near by its letters: with more than one wrong it has to sound like it as well)
            if (ws === ts) d *= 0.5; else if (d > 1 && dist(ws, ts, 1) > 1) continue; else d += 0.4;
          } else if (ws === ts || (ws.length === ts.length + 1 && ws.lastIndexOf(ts, 0) === 0 && w.charAt(0) === tk.charAt(0))) {
            var half = Math.ceil(tk.length / 2);
            if (ts.length < 3 && Math.abs(w.length - tk.length) > 1 || dist(tk, w, half) > half) continue; // ("minny" and "men" sound alike too)
            d = ws === ts ? 1 : 1.6;
          }
        }
        if (d > max + 0.5 && d > 1.6) continue;
        var l = x.words.get(w);
        for (var j = 0; j < l.length; j++) { var c = at.get(l[j]); if (c === undefined || d < c) at.set(l[j], d); }
      }
      at.forEach(function (d, id) { put(id, size, d); });
    });
    // The first letters of words following each other.
    var ini = toks.filter(function (t) { return t.length >= 3 && t.length <= 6 && /^[a-z]+$/.test(t) && !ALT.hasOwnProperty(t); });
    if (toks.length === 1 && ini.length) {
      for (var e = 0; e < x.names.length; e++) {
        var io = initials(x.names[e]);
        if (ART.test(x.names[e]) && io.charAt(0) !== ini[0].charAt(0)) io = io.slice(1);
        // (Or the start of a long title: "lotr", The Lord of the Rings: The Two Towers. Or its end: "svu".)
        if (io === ini[0]) got.set(e, [total, 0]); else if (ini[0].length > 3 && io.lastIndexOf(ini[0], 0) === 0) got.set(e, [total, 0.5]);
        else if (io.length > ini[0].length && io.slice(-ini[0].length) === ini[0]) got.set(e, [total, 1]);
      }
    } else if (ini.length) got.forEach(function (g, id) {
      if (g[0] >= total) return;
      var io = initials(x.names[id]);
      ini.forEach(function (t) { if (io.indexOf(t) >= 0) g[0] += t.length; });
    });
    var out = [], my = mine(), hidden = S.data && S.data.hidden && S.data.hidden.length ? new Set(S.data.hidden) : null, best = 0;
    got.forEach(function (g, id) {
      var it = x.items[id], part = Math.min(1, g[0] / total);
      if (it === GONE || part < 0.6 || (types && !types.has(it.t)) || (hidden && hidden.has(it.k))) return;
      var n = x.names[id], s = 70 * part - 9 * g[1] + (TYPE_W[it.t] || 0) + fame(it) + (my[it.k] ? 6 : 0) + 8 * Math.min(1, g[0] / n.replace(/ /g, '').length) - Math.min(8, n.length / 8);
      if (s > best) best = s;
      out.push({ s: s, n: n, it: it });
    });
    out.sort(function (a, b) { return b.s - a.s || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0); });
    // (Well behind the first: not what's meant.)
    return out.filter(function (o) { return o.s > best - 34; }).slice(0, lim).map(function (o) { return o.it; });
  }
  /** How each word of the index sounds: worked out the first time it's needed (or before: warm). till: for so many ms at most. */
  function sounds(x, till) {
    var a = x.snd || (x.snd = []), end = till ? V.now() + till : 0;
    for (var i = a.length; i < x.list.length; i++) {
      if (end && (i & 127) === 0 && V.now() > end) break;
      a.push(x.list[i].length > 2 ? sound(x.list[i]) : '');
    }
    return a;
  }
  /** The search page is open: that's done a little at a time, so the first misspelled word doesn't wait for it on a TV. */
  function warm() {
    if (!idx || !idx.done || (idx.snd && idx.snd.length >= idx.list.length)) return;
    V.idle(function (dl) { sounds(idx, Math.max(4, dl.timeRemaining())); warm(); }, { soon: false, max: 8 });
  }

  // What a list's own name adds to a title or a channel.
  var QUAL = /\b(?:hd|fhd|uhd|sd|4k|8k|hevc|h265|h264|x265|raw|backup|1080p?|720p?|2160p?|60fps|50fps|hdr|vip|bk\d?|lq|hq|cam|hdcam|ts|hdts|multi|dual|dubbed|subbed|extended|remastered|unrated)\b/g;
  /**
   * A list with each thing in it once: a channel in HD and SD and from another list, a film whose copies weren't
   * recognised as one ("Shrek" and "Shrek 4K", "Dune" and "Dune - 2021 KR"). The first of them stays.
   */
  function once(list) {
    var seen = {};
    return list.filter(function (it) {
      if (!it) return false;
      var ch = it.t === 'live' || it.t === 'radio', nk = (ch ? 'c' : 't') + it.n, c = plainNames.get(nk);
      if (c === undefined) { if (plainNames.size > 20000) plainNames = new Map(); plainNames.set(nk, (c = plainName(it, ch))); }
      var a = (ch ? 'c' : it.t) + '|' + c + '|' + (ch ? '' : it.y || ''), b = !ch && it.t !== 'episode' && it.i && it.y ? it.t + '|' + it.i + '|' + it.y + '|' + c.split(' ')[0] : '';
      if (seen[a] || (b && seen[b])) return false;
      seen[a] = 1; if (b) seen[b] = 1;
      return true;
    });
  }
  var plainNames = new Map(); // (each name's once: the same few hundred are asked about at every letter)
  function plainName(it, ch) {
    var n = V.norm(String(it.n).replace(/[\u00b2\u00b3\u00b9\u1d2c-\u1d6a\u2070-\u209f]/g, '')), c = n.replace(QUAL, ' ').replace(/\s+/g, ' ').trim();
    // (A channel's country stays: TNT in the US and in the UK are two channels.)
    return (ch ? c.replace(/^(us|usa|uk|ca|au|nz|ie) (.+)$/, '$2 $1') : c.replace(/ (?:19|20)\d\d(?: [a-z]{2})?$/, '')) || n;
  }

  /** Up to n things to suggest while typing: titles and channels, one of each name (a channel in HD and SD once). */
  function suggest(q, n) {
    n = n || 8;
    var list = find(q, { limit: n * 5, types: ['movie', 'show', 'live', 'radio'], groups: false });
    var out = once(list).filter(function (it) { return !(V.inList && S.data && V.inList('hidden', it.k)); }).slice(0, n);
    if (list.partial) out.partial = true;
    return out;
  }

  /** Finishes the index now (tests, and a page that can't wait). */
  function buildNow() { sync(); while (!idx.done) step(1000); }

  V.on('episodes-warm', function () { ver++; cache = {}; });
  return { find: find, near: near, suggest: suggest, once: once, fame: fame, warm: warm, reset: reset, change: change, changed: function () { ver++; cache = {}; }, ready: function () { return !!idx && idx.done; }, buildNow: buildNow, dist: dist };
})();
