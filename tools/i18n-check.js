#!/usr/bin/env node
'use strict';
// How far along each language is: node tools/i18n-check.js [code] [--all]
//
// Reads the texts the app marks for translation — V.t('…'), V.en('…'), V.tc('which', '…') (kept as "[which] …"),
// V.tn(n, '…', …), V.plural(n, '…'), V.secHead('…') in web/js, t('…') in the sign-in and setup scripts, {{…}} in the
// three pages, tr.t(lang, '…') in server.js — and says, for each file in web/lang, which of them it doesn't have yet
// and which of its entries the code no longer has. Nothing here fails a build: a text without a translation is shown
// in English (lib/i18n.js).
//
// A text that reaches V.t through a variable (a list of choices, a message from the server) can't be found this
// way, so it is never listed as missing; an entry for one counts as used while its English is still written
// somewhere in the code.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const STR = "'((?:[^'\\\\\\n]|\\\\.)*)'"; // a '…' literal
const unq = (s) => s.replace(/\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/g, (m, c) => (c[0] === 'u' || c[0] === 'x' ? String.fromCharCode(parseInt(c.slice(1), 16)) : c === 'n' ? '\n' : c));
const all = (re, s, fn) => { let m; const r = new RegExp(re, 'g'); while ((m = r.exec(s))) fn(m); };

/** The files texts are read from: [{ file, text }] (paths from the repository's root). */
function sources(root = ROOT) {
  const rd = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
  const out = [];
  for (const f of fs.readdirSync(path.join(root, 'web', 'js')).filter((x) => x.endsWith('.js')).sort()) out.push({ file: 'web/js/' + f, text: rd('web', 'js', f) });
  for (const f of ['login.js', 'setup.js', 'index.html', 'login.html', 'setup.html']) out.push({ file: 'web/' + f, text: rd('web', f) });
  out.push({ file: 'server.js', text: rd('server.js') });
  for (const f of fs.readdirSync(path.join(root, 'lib')).filter((x) => x.endsWith('.js')).sort()) out.push({ file: 'lib/' + f, text: rd('lib', f) });
  return out;
}

/** Every text marked for translation: Map of text → the files it's in. */
function marked(srcs = sources()) {
  const found = new Map();
  const add = (s, file) => { if (!found.has(s)) found.set(s, new Set()); found.get(s).add(file); };
  for (const { file, text } of srcs) {
    if (file === 'web/js/i18n.js') continue; // (where V.t is made: the examples in it aren't the app's texts)
    if (/\.html$/.test(file)) { all('\\{\\{([^{}]+)\\}\\}', text, (m) => add(m[1], file)); continue; }
    if (/^web\/js\//.test(file)) {
      all('\\bV\\.(?:t|en|secHead)\\(\\s*' + STR, text, (m) => add(unq(m[1]), file));
      all('\\bV\\.tc\\(\\s*' + STR + '\\s*,\\s*' + STR, text, (m) => add('[' + unq(m[1]) + '] ' + unq(m[2]), file));
      all('\\bV\\.tn\\((?:[^,()]|\\([^()]*\\))+,\\s*' + STR, text, (m) => add(unq(m[1]), file));
      all('\\bV\\.plural\\((?:[^,()]|\\((?:[^()]|\\([^()]*\\))*\\))+,\\s*' + STR, text, (m) => add('{n} ' + unq(m[1]), file));
    } else if (file === 'web/login.js' || file === 'web/setup.js') {
      all('(?:^|[^\\w.$])t\\(\\s*' + STR, text, (m) => add(unq(m[1]), file));
    } else if (file === 'server.js') {
      all('\\btr\\.t\\(\\s*\\w+\\s*,\\s*' + STR, text, (m) => add(unq(m[1]), file));
    }
  }
  found.delete('{n} '); // (V.plural itself, in core.js)
  return found;
}

/** Whether `text` is still written somewhere in the code, as a '…' or "…" literal or inside one. */
function written(text, srcs) {
  const forms = [text, text.replace(/'/g, "\\'"), text.replace(/"/g, '\\"')];
  if (/^\{n\} /.test(text)) forms.push(text.slice(4)); // (V.plural(n, 'day') is looked up as '{n} day')
  if (srcs.some((s) => forms.some((f) => s.text.includes(f)))) return true;
  // A message the server fills in as it writes it (`The relay answered HTTP ${r.status}.`) is kept as
  // 'The relay answered HTTP {a}.', which V.tm finds again: its fixed pieces, all in one file.
  const pieces = text.split(/\{\w+\}/).filter((p) => p.trim().length > 3);
  return pieces.length > 0 && /\{\w+\}/.test(text) && srcs.some((s) => pieces.every((p) => s.text.includes(p)));
}

/** A language file against the code: { name, total, done, missing: [text], unused: [text], wrong: [why] }. */
function check(code, { root = ROOT, srcs = sources(root), texts = marked(srcs) } = {}) {
  const j = JSON.parse(fs.readFileSync(path.join(root, 'web', 'lang', code + '.json'), 'utf8'));
  const t = j.text || {};
  const missing = [...texts.keys()].filter((s) => !Object.prototype.hasOwnProperty.call(t, s));
  const unused = Object.keys(t).filter((s) => !texts.has(s) && !written(s, srcs));
  return { name: j.name, total: texts.size, done: texts.size - missing.length, entries: Object.keys(t).length, missing, unused, wrong: faults(t) };
}

/**
 * What's wrong inside a language file's texts, as sentences (none: []). A translation fills the same {words} as its
 * English, and carries the same HTML — the same tags, nothing added — since it goes into the page where the English
 * would; a text with several forms (a count) is a list of two or more.
 */
function faults(text) {
  const out = [];
  const braces = (s) => (s.match(/\{\w+\}/g) || []).sort().join(' ');
  const tags = (s) => (s.match(/<[^>]*>/g) || []).sort().join(' ');
  for (const en of Object.keys(text)) {
    const v = text[en];
    const forms = Array.isArray(v) ? v : [v];
    if (!forms.length || forms.some((f) => typeof f !== 'string' || !f)) { out.push(`“${en}”: a translation is a text, or a list of texts (the forms for a count)`); continue; }
    if (Array.isArray(v) && v.length < 2) out.push(`“${en}”: a list needs at least two forms (one, many)`);
    for (const f of forms) {
      if (braces(f) !== braces(en)) out.push(`“${en}”: its translation “${f}” must fill the same words in braces: ${braces(en) || 'none'}`);
      if (tags(f) !== tags(en)) out.push(`“${en}”: its translation “${f}” must have the same HTML tags as the English, unchanged`);
      if (!tags(en) && /[<>]/.test(f)) out.push(`“${en}”: its translation “${f}” has a < or > the English doesn't`);
      if (!/"/.test(en) && /"/.test(f)) out.push(`“${en}”: its translation “${f}” has a straight " the English doesn't (it may be written into an attribute): use « » or “ ”`);
    }
  }
  return out;
}

module.exports = { sources, marked, check, faults };

if (require.main === module) {
  const args = process.argv.slice(2), full = args.includes('--all'), only = args.filter((a) => !a.startsWith('--'))[0];
  const dir = path.join(ROOT, 'web', 'lang');
  const codes = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).filter((c) => !only || c === only) : [];
  if (!codes.length) { console.log(only ? `No web/lang/${only}.json` : 'No language files in web/lang'); process.exit(1); }
  const srcs = sources(), texts = marked(srcs);
  const show = (title, list, by) => {
    if (!list.length) return;
    console.log(`\n  ${title} (${list.length}):`);
    const shown = full ? list : list.slice(0, 25);
    for (const s of shown) console.log('    ' + JSON.stringify(s) + (by && texts.has(s) ? '   ← ' + [...texts.get(s)].join(', ') : ''));
    if (shown.length < list.length) console.log(`    … and ${list.length - shown.length} more (--all shows them)`);
  };
  for (const code of codes) {
    const r = check(code, { srcs, texts });
    console.log(`${code} — ${r.name}: ${r.done} of the ${r.total} texts marked in the code (${Math.round(100 * r.done / Math.max(1, r.total))}%), ${r.entries} entries`);
    show('Not translated yet', r.missing, true);
    show('In the file, no longer in the code', r.unused);
    show('To put right', r.wrong);
    console.log('');
  }
}
