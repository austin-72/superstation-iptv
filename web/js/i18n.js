/* The app in other languages. The code is written in English, and a text is looked up by its English:
   V.t('Save') is 'Enregistrer' when the language's file (web/lang/<code>.json) has it, and 'Save' when it doesn't —
   so a page can be put into a language a piece at a time, and English never changes.
   lib/i18n.js says what the files hold and which language a device gets; docs/translating.md how to add to one. */
'use strict';
(function () {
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
    return s.replace(/\{(\w+)\}/g, function (m, k) { return vars[k] === undefined || vars[k] === null ? m : String(vars[k]); });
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

  /** A text that depends on a count: V.tn(n, '{n} episode', '{n} episodes'). {n} is the number, written the language's way. */
  V.tn = function (n, one, many, vars) {
    var num = Number(n) || 0, e = entry(one), s;
    if (e) s = typeof e === 'string' ? e : e[Math.min(form(Math.abs(num)), e.length - 1)];
    else s = num === 1 ? one : many;
    var v = { n: V.num(num) };
    if (vars) for (var k in vars) if (has.call(vars, k)) v[k] = vars[k];
    return fill(s, v);
  };

  /** A number the way the language writes it (1,234 · 1 234). */
  V.num = function (n, o) { try { return Number(n).toLocaleString(V.locale, o); } catch (e) { return String(n); } };

  /** The language chosen on this device, or '' when it follows the browser's. */
  V.langChosen = function () { var m = /(?:^|;\s*)iptv_lang=([A-Za-z0-9-]+)/.exec(document.cookie || ''); return m ? m[1].toLowerCase() : ''; };
  /** Chooses it ('' : the browser's again). The server reads it with the page, so the page is loaded again. */
  V.setLang = function (c) {
    document.cookie = 'iptv_lang=' + (c || '') + '; path=/; SameSite=Lax; max-age=' + (c ? 365 * 86400 : 0);
    location.reload();
  };
})();
