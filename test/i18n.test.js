'use strict';
// The app in other languages (lib/i18n.js, web/js/i18n.js, web/lang): which language a device gets, a text with no
// translation staying English, counts, the pages, and that every language file is sound.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const { I18n } = require('../lib/i18n');
const { marked, faults, check } = require('../tools/i18n-check');

const ROOT = path.join(__dirname, '..');
const LANG = path.join(ROOT, 'web', 'lang');
const NB = String.fromCharCode(0xa0);

function folder(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n-'));
  for (const f of Object.keys(files)) fs.writeFileSync(path.join(dir, f), typeof files[f] === 'string' ? files[f] : JSON.stringify(files[f]));
  return dir;
}
const req = (cookie, accept) => ({ headers: { ...(cookie ? { cookie } : {}), ...(accept ? { 'accept-language': accept } : {}) } });

test('which language a device gets: its own choice, else its browser\'s first language there is one for, else English', () => {
  const tr = new I18n(folder({ 'fr.json': { name: 'Français', text: {} }, 'pt-br.json': { name: 'Português (Brasil)', text: {} } }));
  assert.deepStrictEqual(tr.list(), [{ code: 'en', name: 'English' }, { code: 'fr', name: 'Français' }, { code: 'pt-br', name: 'Português (Brasil)' }]);
  assert.strictEqual(tr.pick(req()), 'en');
  assert.strictEqual(tr.pick(req('', 'fr-FR,fr;q=0.9,en;q=0.8')), 'fr', 'fr-FR: French');
  assert.strictEqual(tr.pick(req('', 'de-DE,de;q=0.9,fr;q=0.5,en;q=0.4')), 'fr', 'no German: the next one there is');
  assert.strictEqual(tr.pick(req('', 'en-GB,en;q=0.9,fr;q=0.8')), 'en', 'English first stays English');
  assert.strictEqual(tr.pick(req('', 'fr;q=0.2, en;q=0.9')), 'en', 'by preference, not by place in the list');
  assert.strictEqual(tr.pick(req('', 'pt-BR,pt;q=0.9')), 'pt-br');
  assert.strictEqual(tr.pick(req('', 'es-ES,es;q=0.9')), 'en');
  assert.strictEqual(tr.pick(req('iptv_sid=abc; iptv_lang=fr', 'en-US')), 'fr', 'chosen on the device: that one, whatever the browser says');
  assert.strictEqual(tr.pick(req('iptv_lang=en', 'fr-FR')), 'en');
  assert.strictEqual(tr.pick(req('iptv_lang=xx; other=1', 'fr-FR')), 'fr', 'a choice there is no file for: as if none was made');
  assert.strictEqual(tr.pick(req('my_iptv_lang=fr; lang=fr', 'en')), 'en', 'another cookie that ends the same isn\'t it');
});

test('a text with no translation stays English; a file that can\'t be read is left out and said', () => {
  const said = [];
  const tr = new I18n(folder({
    'fr.json': { name: 'Français', text: { Save: 'Enregistrer', '{n} day': ['{n} jour', '{n} jours'], 'Hello {name}': 'Bonjour {name}' } },
    'de.json': '{ not json', 'it.json': { text: {} }, 'notes.txt': 'x', 'en.json': { name: 'English', text: { Save: 'Keep' } },
  }), (m) => said.push(m));
  assert.deepStrictEqual(tr.list().map((l) => l.code), ['en', 'fr'], 'English is the code itself, never a file');
  assert.strictEqual(said.length, 2);
  assert.match(said.join('\n'), /de\.json was left out/);
  assert.match(said.join('\n'), /it\.json was left out/);
  assert.strictEqual(tr.t('fr', 'Save'), 'Enregistrer');
  assert.strictEqual(tr.t('fr', 'Something new'), 'Something new');
  assert.strictEqual(tr.t('en', 'Save'), 'Save');
  assert.strictEqual(tr.t('fr', 'Hello {name}', { name: 'Sam' }), 'Bonjour Sam');
  assert.strictEqual(tr.t('fr', '{n} day'), '{n} jour', 'the first form of a text that has several');
  assert.strictEqual(tr.t('fr', 'constructor'), 'constructor', 'only the file\'s own entries');
  assert.strictEqual(new I18n(path.join(os.tmpdir(), 'no-such-folder-i18n')).list().length, 1, 'no folder: English only');
});

test('a page in a language: its texts, its code, and the script that brings the language to the page\'s own', () => {
  const tr = new I18n(folder({ 'fr.json': { name: 'Français', text: { Welcome: 'Bienvenue', 'Show password': 'Afficher le mot de passe' } } }));
  const html = '<html lang="__LANG__">\n<h1>{{Welcome}}</h1><p>{{Not translated}}</p><button aria-label="{{Show password}}"></button>\n<script src="/lang/__LANG__.js?v=__V__" defer></script>\n<script src="/app.js?v=__V__" defer></script>';
  assert.strictEqual(tr.page(html, 'fr'), '<html lang="fr">\n<h1>Bienvenue</h1><p>Not translated</p><button aria-label="Afficher le mot de passe"></button>\n<script src="/lang/fr.js?v=__V__" defer></script>\n<script src="/app.js?v=__V__" defer></script>');
  const en = '<html lang="en">\n<h1>Welcome</h1><p>Not translated</p><button aria-label="Show password"></button>\n<script src="/app.js?v=__V__" defer></script>';
  assert.strictEqual(tr.page(html, 'en'), en, 'English: as the page always was, and nothing more to fetch');
  assert.strictEqual(tr.page(html, 'zz'), en, 'a language there is no file for: English');
  // The script: the texts where web/js/i18n.js looks for them, whatever was in V before.
  const ctx = { window: {} };
  vm.runInNewContext(tr.script('fr'), ctx);
  assert.strictEqual(ctx.window.V.LANGS.fr.Welcome, 'Bienvenue');
  assert.strictEqual(tr.script('en'), null);
});

// web/js/i18n.js as the browser runs it: the page's language is on <html lang>, its texts in V.LANGS.
function browser(lang, texts, cookie) {
  const doc = { documentElement: { getAttribute: (k) => (k === 'lang' ? lang : null) }, cookie: cookie || '' };
  // (It comes before core.js, which uses V.t as it loads: V is the language script's when there was one, else made here.)
  const window = texts ? { V: { LANGS: { [lang]: texts } } } : {};
  const location = { reloaded: 0, reload() { this.reloaded++; } };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'web', 'js', 'i18n.js'), 'utf8'), { window, document: doc, location });
  const V = window.V;
  // (V.plural as web/js/core.js has it.)
  V.plural = (n, one, many) => V.tn(n, '{n} ' + one, '{n} ' + (many || one + 's'));
  return { V, doc, location };
}

test('in the browser: V.t, counts the way each language counts, and choosing a language', () => {
  const en = browser('en').V;
  assert.strictEqual(en.lang, 'en');
  assert.strictEqual(en.locale, undefined, 'English: dates and numbers as the browser writes them, as before');
  assert.strictEqual(en.t('Save'), 'Save');
  assert.strictEqual(en.t('Enter the PIN for {name}', { name: 'Sam' }), 'Enter the PIN for Sam');
  assert.deepStrictEqual([0, 1, 2].map((n) => en.plural(n, 'day')), ['0 days', '1 day', '2 days']);
  assert.strictEqual(en.plural(2, 'category', 'categories'), '2 categories');
  assert.strictEqual(en.tn(1, '{n} episode of {show}', '{n} episodes of {show}', { show: 'Dark' }), '1 episode of Dark');

  const fr = browser('fr', { Save: 'Enregistrer', 'Enter the PIN for {name}': 'Saisissez le code PIN de {name}', '{n} day': ['{n} jour', '{n} jours'], '{n} category': ['{n} catégorie', '{n} catégories'], Kids: 'Enfants' }).V;
  assert.strictEqual(fr.lang, 'fr');
  assert.strictEqual(fr.locale, 'fr');
  assert.strictEqual(fr.t('Save'), 'Enregistrer');
  assert.strictEqual(fr.t('Not in the file yet'), 'Not in the file yet');
  assert.strictEqual(fr.t('Enter the PIN for {name}', { name: 'Sam' }), 'Saisissez le code PIN de Sam');
  assert.strictEqual(fr.t('{n} day'), '{n} jour');
  assert.strictEqual(fr.t('toString'), 'toString');
  assert.deepStrictEqual([0, 1, 2, 5].map((n) => fr.plural(n, 'day')), ['0 jour', '1 jour', '2 jours', '5 jours'], 'French: none and one are said the same');
  assert.strictEqual(fr.plural(3, 'category', 'categories'), '3 catégories');
  assert.strictEqual(fr.plural(3, 'channel'), '3 channels', 'a count with no entry: English, whole');
  assert.strictEqual(fr.plural(1234, 'day').replace(/\s/g, ' '), '1 234 jours', 'the number the language\'s way');

  // The page says French but its texts didn't load: English, not a page of blanks.
  const lost = browser('fr').V;
  assert.strictEqual(lost.lang, 'en');
  assert.strictEqual(lost.t('Save'), 'Save');

  const b = browser('en', null, 'iptv_sid=1; iptv_lang=fr');
  assert.strictEqual(b.V.langChosen(), 'fr');
  b.V.setLang('fr');
  assert.match(b.doc.cookie, /^iptv_lang=fr; path=\/; SameSite=Lax; max-age=31536000$/);
  assert.strictEqual(b.location.reloaded, 1, 'the server reads the choice with the page: loaded again');
  b.V.setLang('');
  assert.match(b.doc.cookie, /^iptv_lang=; .*max-age=0$/, 'the browser\'s language again: the choice is forgotten');
  assert.strictEqual(browser('en').V.langChosen(), '');
});

test('in the browser: a message the code reads back stays English where it is made (V.en) and is translated where it is shown (V.tm)', () => {
  const texts = {
    'The stream stopped.': 'Le flux s’est arrêté.',
    'The stream server answered HTTP {code}.': 'Le serveur de flux a répondu HTTP {code}.',
    'The relay answered HTTP {a}.': 'Le relais a répondu HTTP {a}.',
    'The relay answered HTTP {a}. Is that the relay’s address?': 'Le relais a répondu HTTP {a}. Est-ce bien l’adresse du relais ?',
    'Couldn’t reach {a} ({b}). Check the address.': 'Impossible d’atteindre {a} ({b}). Vérifiez l’adresse.',
    '{name} page': 'Page {name}', '{n} day': ['{n} jour', '{n} jours'],
  };
  const fr = browser('fr', texts).V;
  assert.strictEqual(fr.en('The stream stopped.'), 'The stream stopped.', 'what the code tests and reports stays English');
  assert.strictEqual(fr.en('The stream server answered HTTP {code}.', { code: 502 }), 'The stream server answered HTTP 502.');
  assert.strictEqual(fr.tm('The stream stopped.'), 'Le flux s’est arrêté.');
  assert.strictEqual(fr.tm(fr.en('The stream server answered HTTP {code}.', { code: 502 })), 'Le serveur de flux a répondu HTTP 502.', 'the filled-in words are found again');
  assert.strictEqual(fr.tm('The relay answered HTTP 404. Is that the relay’s address?'), 'Le relais a répondu HTTP 404. Est-ce bien l’adresse du relais ?', 'the text with the most words of its own');
  assert.strictEqual(fr.tm('The relay answered HTTP 404.'), 'Le relais a répondu HTTP 404.');
  assert.strictEqual(fr.tm('Couldn’t reach http://10.0.0.2:8090 (timed out). Check the address.'), 'Impossible d’atteindre http://10.0.0.2:8090 (timed out). Vérifiez l’adresse.');
  assert.strictEqual(fr.tm('Home page'), 'Home page', 'a text that is mostly filled-in words isn\'t guessed at');
  assert.strictEqual(fr.tm('Something the file doesn’t have'), 'Something the file doesn’t have');
  assert.strictEqual(fr.tm(undefined), '');
  assert.strictEqual(fr.tm('3 day'), '3 day', 'a count isn\'t a message');
  // A message with a message in it: the word in capitals is said in the language too; a name in small letters is left.
  const parts = browser('fr', {
    'Stream {a} started, then {WHY}.': 'Le flux {a} a démarré, puis : {WHY}.', 'the provider closed the connection': 'le fournisseur a fermé la connexion',
    'Couldn’t play “{a}” just now.': 'Impossible de lire « {a} » pour l’instant.', 'Home': 'Accueil',
  }).V;
  assert.strictEqual(parts.tm('Stream 2 started, then the provider closed the connection.'), 'Le flux 2 a démarré, puis : le fournisseur a fermé la connexion.');
  assert.strictEqual(parts.tm('Stream 2 started, then ECONNRESET.'), 'Le flux 2 a démarré, puis : ECONNRESET.', 'a part the file doesn\'t have stays as it is');
  assert.strictEqual(parts.tm('Couldn’t play “Home” just now.'), 'Impossible de lire « Home » pour l’instant.', 'a film called Home keeps its name');
  const en = browser('en').V;
  assert.strictEqual(en.tm('The stream stopped.'), 'The stream stopped.');
  assert.strictEqual(en.en('Server error {status}', { status: 500 }), 'Server error 500');
});

test('the sign-in page\'s script says its texts in the page\'s language', async () => {
  const run = (lang, texts) => {
    const els = {};
    const el = () => ({ onclick: null, onsubmit: null, classList: { toggle() {}, contains() { return false; } }, setAttribute(k, v) { this[k] = v; }, focus() {}, select() {}, textContent: '', innerHTML: '', value: 'pw', type: 'password', disabled: false });
    const document = { getElementById: (id) => (els[id] = els[id] || el()), documentElement: { className: '', lang } };
    const fetch = () => Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({ error: 'That password isn’t right.' }) });
    const window = { fetch, Promise, V: texts ? { LANGS: { [lang]: texts } } : undefined };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'web', 'login.js'), 'utf8'), { window, fetch, Promise, document, location: { pathname: '/', search: '', hash: '', reload() {}, replace() {} }, navigator: { userAgent: 'Chrome' }, screen: { width: 1920, height: 1080 }, sessionStorage: { getItem() { return ''; }, setItem() {} }, setTimeout, clearTimeout, setInterval, clearInterval, JSON, encodeURIComponent, Date, Math, TypeError, Error, Object });
    els.eye.onclick();
    els.f.onsubmit({ preventDefault() {} });
    return new Promise((ok) => setTimeout(() => ok({ eye: els.eye['aria-label'], err: els.err.textContent }), 20));
  };
  assert.deepStrictEqual(await run('en'), { eye: 'Hide password', err: 'That password isn’t right.' });
  // (What the server answered is in English: said in the page's language when its file has it.)
  assert.deepStrictEqual(await run('fr', { 'Hide password': 'Masquer le mot de passe', 'That password isn’t right.': 'Ce mot de passe n’est pas le bon.' }), { eye: 'Masquer le mot de passe', err: 'Ce mot de passe n’est pas le bon.' });
  assert.deepStrictEqual(await run('fr', { 'Hide password': 'Masquer le mot de passe' }), { eye: 'Masquer le mot de passe', err: 'That password isn’t right.' }, 'a message the file doesn\'t have: as the server said it');
});

test('what a language file may hold: the same words in braces and the same HTML as the English', () => {
  assert.deepStrictEqual(faults({ Save: 'Enregistrer', 'Hi {name}': 'Salut {name}', 'A <b>bold</b> word': 'Un mot en <b>gras</b>', '{n} day': ['{n} jour', '{n} jours'] }), []);
  assert.match(faults({ 'Hi {name}': 'Salut {nom}' })[0], /same words in braces/);
  assert.match(faults({ 'Hi {name}': 'Salut' })[0], /same words in braces/);
  assert.match(faults({ 'A <b>bold</b> word': 'Un mot en <i>gras</i>' })[0], /same HTML tags/);
  assert.match(faults({ Save: 'Enregistrer<img src=x>' }).join('\n'), /same HTML tags/, 'nothing the English doesn\'t have goes into the page');
  assert.match(faults({ 'Open <a href="/a">it</a>': 'Ouvrez-<a href="//elsewhere.example">le</a>' })[0], /same HTML tags/, 'a link stays the link it was');
  assert.match(faults({ Search: 'Rechercher "tout"' })[0], /straight "/);
  assert.match(faults({ '{n} day': ['{n} jour'] })[0], /at least two forms/);
  assert.match(faults({ Save: '' })[0], /a translation is a text/);
  assert.match(faults({ Save: 5 })[0], /a translation is a text/);
});

test('every language file in web/lang is sound, and the texts it translates are the app\'s', () => {
  const texts = marked();
  assert.ok(texts.size > 200 && texts.has('Settings') && texts.has('Who’s watching?') && texts.has('{n} day'), 'the texts marked in the code are found');
  const files = fs.readdirSync(LANG).filter((f) => f.endsWith('.json'));
  assert.ok(files.includes('fr.json'));
  const tr = new I18n(LANG, (m) => assert.fail(m));
  assert.strictEqual(tr.list().length, files.length + 1, 'every file is read');
  for (const f of files) {
    const code = f.slice(0, -5);
    assert.match(code, /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/, f + ': named by its language code, in small letters');
    const raw = fs.readFileSync(path.join(LANG, f), 'utf8');
    assert.ok(!raw.includes(NB), f + ': a no-break space is written \\u00a0, so it can be seen');
    const r = check(code);
    assert.deepStrictEqual(r.wrong, [], f);
    assert.ok(r.name && r.name.length < 40, f + ' has its language\'s name, in that language');
    // (Not that it has everything: a text without a translation is shown in English. Nor that everything it has is
    // still used: an entry whose English was reworded or removed does nothing, so it is said here and by
    // tools/i18n-check.js, and doesn't fail the tests, which would hold up every change to an English text.)
    if (r.unused.length) console.log(f + ': ' + r.unused.length + ' entries whose English is no longer in the code (node tools/i18n-check.js ' + code + ')');
    vm.runInNewContext(tr.script(code), { window: {} });
  }
});

test('web/js/i18n.js and what it added to the pages\' scripts are plain ES5, for old TV browsers', () => {
  for (const f of ['web/js/i18n.js', 'web/login.js', 'web/setup.js']) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const js = src.replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, ''); // (without its comments: they may say "let" or "const")
    assert.ok(!/=>|\blet\b|\bconst\b|`|\?\.|\?\?/.test(js), f);
    assert.doesNotThrow(() => new vm.Script(src), f);
  }
  const order = JSON.parse(fs.readFileSync(path.join(ROOT, 'web', 'order.json'), 'utf8')).js;
  assert.ok(order.indexOf('i18n.js') === order.indexOf('core.js') - 1, 'right before core.js: core.js and every file after it may call V.t');
});
