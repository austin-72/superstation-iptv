/* The app in other languages. The code is written in English, and a text is looked up by its English:
   V.t('Save') is 'Enregistrer' when the language's file (web/lang/<code>.json) has it, and 'Save' when it doesn't —
   so a page can be put into a language a piece at a time, and English never changes.
   lib/i18n.js says what the files hold and which language a device gets; docs/translating.md how to add to one. */
'use strict';
(function () {
  // (Before core.js, which uses V.t as it loads: V is made here when the language's script didn't make it.)
  var V = (window.V = window.V || {});
  var code = String(document.documentElement.getAttribute('lang') || 'en').toLowerCase();
  // (The page's <script src="/lang/<code>.js"> put the language's texts here — nothing in English, or if it didn't load.)
  var T = (V.LANGS && V.LANGS[code]) || null;
  var has = Object.prototype.hasOwnProperty;

  /** The language the app is shown in on this device: 'en', 'fr'… */
  V.lang = T ? code : 'en';
  /** The same, for writing dates and numbers. In English: however the browser writes them, as it always did. */
  V.locale = T ? code : undefined;

  // Which of a text's forms a count takes (0 is the first). English has two: one, and any other number. A language
  // that counts differently has its rule here — French says "0 jour", "1 jour", "2 jours" — and one with more forms
  // (Polish, Russian, Arabic) returns 0, 1, 2… with as many forms in its file.
  var FORMS = {
    fr: function (n) { return n < 2 ? 0 : 1; }
  };
  var form = FORMS[V.lang.split('-')[0]] || function (n) { return n === 1 ? 0 : 1; };

  var fill = function (s, vars) {
    if (!vars) return s;
    return s.replace(/\{(\w+)\}/g, function (m, k) { return has.call(vars, k) ? '' + vars[k] : m; });
  };
  var entry = function (s) { return T && has.call(T, s) ? T[s] : null; };

  /**
   * A text in the app's language. vars fills the words in braces: V.t('Enter the PIN for {name}', { name: p.name }).
   * What comes back is what the English was — plain text stays plain text, and HTML written into the English may be
   * in the translation too — so it's escaped (V.esc) or not exactly as the English would be.
   */
  V.t = function (s, vars) {
    var e = entry(s);
    if (e && typeof e !== 'string') e = e[0];
    return fill(e || s, vars);
  };

  /**
   * One English text that another language says two ways — "History" is a genre, and what was watched:
   * V.tc('watched', 'History') is the file's "[watched] History" when it has one, and V.t('History') when it doesn't.
   */
  V.tc = function (ctx, s, vars) {
    var e = entry('[' + ctx + '] ' + s);
    if (e && typeof e !== 'string') e = e[0];
    return e ? fill(e, vars) : V.t(s, vars);
  };

  /** A text that depends on a count: V.tn(n, '{n} episode', '{n} episodes'). {n} is the number, written the language's way. */
  V.tn = function (n, one, many, vars) {
    var num = Number(n) || 0, e = entry(one), s;
    if (e) s = typeof e === 'string' ? e : e[Math.min(form(Math.abs(num)), e.length - 1)];
    else s = num === 1 ? one : many;
    var v = { n: V.num(num) };
    if (vars) for (var k in vars) if (has.call(vars, k)) v[k] = vars[k];
    return fill(s, v);
  };

  /**
   * A text that stays in English because the code reads it back — an error's message, which is tested ("can't decode")
   * and sent with error reports — written like V.t so that its translation is asked for, and found by V.tm where the
   * message is shown: throw new Error(V.en('The stream server answered HTTP {code}.', { code: 502 })).
   */
  V.en = function (s, vars) { return fill(s, vars); };

  /**
   * A finished English message — an error's, the server's — in the app's language, when the language has it: as it
   * is, or as one of its texts with the words in braces filled in ("The stream server answered HTTP 502."). A word
   * in braces written in capitals ({WHY}) is a message of its own, said in the language too ("Stream 2 started, then {WHY}.").
   */
  var pats = null;
  // (3.0.10: a day in one is said as days are here: "a expiré le 2026-12-01" isn't how a date is written in a sentence.)
  var said = function (name, s) {
    var d = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s);
    if (d) try { return new Date(+d[1], d[2] - 1, +d[3]).toLocaleDateString(V.locale, { day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) {}
    return /^[A-Z]+$/.test(name) ? V.tm(s) : s;
  };
  V.tm = function (msg) {
    msg = msg === undefined || msg === null ? '' : String(msg);
    if (!T || !msg) return msg;
    var e = entry(msg), i, j;
    if (e) return typeof e === 'string' ? e : e[0];
    if (!pats) { // (made the first time a message isn't found as it is; the texts with the most words of their own first)
      pats = [];
      for (var k in T) {
        if (!has.call(T, k) || typeof T[k] !== 'string' || k.indexOf('{') < 0) continue;
        var own = k.replace(/\{\w+\}/g, '').length, names = [];
        if (own < 12) continue;
        var re = k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\w+)\}/g, function (m, n) { names.push(n); return '([\\s\\S]*?)'; });
        pats.push({ re: new RegExp('^' + re + '$'), names: names, to: T[k], own: own });
      }
      pats.sort(function (a, b) { return b.own - a.own; });
    }
    for (i = 0; i < pats.length; i++) {
      var m = pats[i].re.exec(msg);
      if (!m) continue;
      var vars = {};
      for (j = 0; j < pats[i].names.length; j++) vars[pats[i].names[j]] = said(pats[i].names[j], m[j + 1]);
      return fill(pats[i].to, vars);
    }
    return msg;
  };

  /** A number the way the language writes it (1,234 · 1 234). */
  // (One formatter kept for plain ones: each "12 episodes" looked the language up again, some 40 ms a time on a slow TV.)
  var numF = null, numL = '';
  V.num = function (n, o) {
    try {
      if (o) return Number(n).toLocaleString(V.locale, o);
      if (!numF || numL !== V.locale) { numF = new Intl.NumberFormat(V.locale); numL = V.locale; }
      return numF.format(Number(n));
    } catch (e) { return String(n); }
  };

  /** The language chosen on this device, or '' when it follows the browser's. */
  V.langChosen = function () { var m = /(?:^|;\s*)iptv_lang=([A-Za-z0-9-]+)/.exec(document.cookie || ''); return m ? m[1].toLowerCase() : ''; };
  /** Chooses it ('' : the browser's again). The server reads it with the page, so the page is loaded again. */
  V.setLang = function (c) {
    document.cookie = 'iptv_lang=' + (c || '') + '; path=/; SameSite=Lax; max-age=' + (c ? 365 * 86400 : 0);
    location.reload();
  };
})();
