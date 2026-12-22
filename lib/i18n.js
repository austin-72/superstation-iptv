'use strict';
// The app in other languages.
//
// The code is written in English, and English is also what a text is looked up by: V.t('Save') in web/js,
// {{Save}} in the three pages. Each other language is one file, web/lang/<code>.json:
//
//   { "name": "Français", "text": { "Save": "Enregistrer", "day": ["jour", "jours"] } }
//
// A text with no entry is shown in English, so a language can be added a page at a time and a new English text
// never breaks one. An entry that is a list holds the forms for a count (web/js/i18n.js says which form a number
// takes in each language). Words in {braces} are filled in when the text is shown.
//
// Which language a device gets: the one chosen on it (Settings → This device, kept in the `iptv_lang` cookie), or else
// the first of its browser's languages there is a file for, or else English.
const fs = require('fs');
const path = require('path');
const { readText } = require('./util');

const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// (Own keys only, like the client's V.t: a {constructor} or {toString} in a text came out as "function Object() …".)
const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (!Object.prototype.hasOwnProperty.call(vars, k) || vars[k] === undefined || vars[k] === null ? m : String(vars[k]))) : s);
// (JSON is JavaScript too, but for two line-separator characters in browsers older than 2019.)
const LINE_SEPS = new RegExp('[' + String.fromCharCode(0x2028, 0x2029) + ']', 'g');

class I18n {
  /** dir: the folder of <code>.json files. One that can't be read is left out, and said (log). */
  constructor(dir, log) {
    this.langs = new Map(); // code → { name, text }
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => /^[a-z]{2,3}(-[a-z0-9]{2,8})?\.json$/i.test(f)).sort(); } catch { /* no folder: English only */ }
    for (const f of files) {
      const code = f.slice(0, -5).toLowerCase();
      if (code === 'en') continue;
      try {
        const j = JSON.parse(readText(path.join(dir, f)));
        if (!j || typeof j.name !== 'string' || !j.text || typeof j.text !== 'object') throw new Error('it needs a "name" and a "text"');
        this.langs.set(code, { name: j.name, text: j.text });
      } catch (e) { if (log) log(`Languages: web/lang/${f} was left out (${e.message})`); }
    }
  }

  /** Every language the app can be shown in, English first: [{ code, name }]. */
  list() { return [{ code: 'en', name: 'English' }, ...[...this.langs].map(([code, l]) => ({ code, name: l.name }))]; }
  has(code) { return code === 'en' || this.langs.has(code); }

  /** The language for this request: the device's own choice, else its browser's first language there is one for. */
  pick(req) {
    const h = (req && req.headers) || {};
    const m = /(?:^|;\s*)iptv_lang=([A-Za-z0-9-]{2,12})(?:;|$)/.exec(h.cookie || '');
    if (m && this.has(m[1].toLowerCase())) return m[1].toLowerCase();
    const wanted = String(h['accept-language'] || '').split(',').map((x, i) => {
      const [tag, ...ps] = x.trim().split(';');
      const q = ps.map((p) => /^\s*q=([\d.]+)\s*$/i.exec(p)).filter(Boolean)[0];
      return { tag: tag.trim().toLowerCase(), q: q ? parseFloat(q[1]) : 1, i };
    }).filter((x) => x.tag && x.q > 0).sort((a, b) => b.q - a.q || a.i - b.i);
    for (const w of wanted) {
      if (this.has(w.tag)) return w.tag;
      const base = w.tag.split('-')[0];
      if (this.has(base)) return base;
    }
    return 'en';
  }

  /** `text` in that language (the first form of one that has several), or as it is. */
  t(code, text, vars) {
    const l = this.langs.get(code);
    let out = l && Object.prototype.hasOwnProperty.call(l.text, text) ? l.text[text] : text;
    if (Array.isArray(out)) out = out[0];
    return fill(typeof out === 'string' ? out : text, vars);
  }

  /**
   * A page (web/index.html, login.html, setup.html) in that language: each {{text}} is translated and __LANG__ is
   * the language's code. The page's <script src="/lang/__LANG__.js"> brings the language's texts to the page's own
   * script; in English there are none to bring, so that line is taken out.
   * Texts go in as they are, like the page around them: a language file is part of the app, read before it's merged.
   */
  page(html, code) {
    if (!this.langs.has(code)) code = 'en';
    if (code === 'en') html = html.replace(/[ \t]*<script src="\/lang\/__LANG__\.js[^>]*><\/script>\r?\n?/g, '');
    return html.replace(/__LANG__/g, esc(code)).replace(/\{\{([^{}]+)\}\}/g, (m, s) => this.t(code, s));
  }

  /** /lang/<code>.js: the language's texts, where web/js/i18n.js and the sign-in page's script look for them. */
  script(code) {
    const l = this.langs.get(code);
    if (!l) return null;
    const json = JSON.stringify(l.text).replace(LINE_SEPS, (c) => '\\u' + c.charCodeAt(0).toString(16));
    return `(function(){var V=(window.V=window.V||{});(V.LANGS=V.LANGS||{})[${JSON.stringify(code)}]=${json};})();\n`;
  }

  /** Everything the language files hold, as one text: it goes into the app's version, so a changed file is fetched again. */
  stamp() { return JSON.stringify([...this.langs]); }
}

module.exports = { I18n, fill };
