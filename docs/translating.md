# The app in other languages

The app is written in English. Each other language is one file in `web/lang`, named by its language code:
`fr.json` is French. A text the file doesn't have is shown in English, so a language can be added a page at a time
and nothing breaks when a new English text arrives.

A device gets the language chosen on it (Settings → This device → *Language of the app on this device*), or else
the first of its browser's languages there is a file for, or else English.

## Adding to a language

```bash
node tools/i18n-check.js fr         # what French doesn't have yet, and which files each text is in
node tools/i18n-check.js fr --all   # the whole list
DEV=1 node server.js                # the language files are read again on every request
npm test                            # test/i18n.test.js checks every language file
```

A language file is its name, in that language, and its texts, each under its English:

```json
{
  "name": "Français",
  "text": {
    "Save": "Enregistrer",
    "Enter the PIN for {name}": "Saisissez le code PIN de {name}",
    "Who’s watching?": "Qui regarde\u00a0?",
    "{n} day": ["{n} jour", "{n} jours"]
  }
}
```

- **The English is copied exactly**: its `’`, `…`, `“ ”` and `—` are those characters, not `'`, `...` or `"`.
- **Words in `{braces}`** are filled in when the text is shown (a name, a number). Keep them as they are, wherever
  they belong in the sentence.
- **HTML in the English** (`<b>`, `<code>`, a link) is kept in the translation, each tag unchanged; a text with none
  gets none. The translation goes into the page where the English would have, so `npm test` refuses anything else.
- **A text for a count** is a list: the form for one, then the form for many. `web/js/i18n.js` (`FORMS`) says which
  form a number takes in each language; a language with more than two forms gets its rule there and as many forms
  in its list.
- **A no-break space** (before `:` `;` `?` `!` in French) is written `\u00a0`, so it can be seen in the file.
- Names of films, channels and providers, and everything that comes from them, are never translated.

A new language is a new file: copy `fr.json`, change its name, translate. Nothing else has to be told about it.

## How the code asks for a text

Every text the app shows goes through `V.t` (`web/js/i18n.js`, which is loaded before everything else in
`web/order.json`):

```js
'<h2>' + V.t('Profile') + '</h2>'
V.toast(V.t('Name saved'))
V.t('Enter the PIN for {name}', { name: p.name })
V.tn(n, '{n} episode', '{n} episodes')           // a count
V.plural(n, 'day')                               // the same, shorter: its entry is "{n} day"
V.secHead('Profile')                             // a Settings heading, which keeps its English for sorting
V.tc('watched', 'History')                       // one English text said two ways: the entry "[watched] History"
throw new Error(V.en('The stream stopped.'))     // stays English in the code; V.tm(e.message) where it is shown
```

and in the three pages (`web/index.html`, `login.html`, `setup.html`), which the server fills in: `{{Sign in}}`.
The sign-in and setup scripts have a small `t()` of their own.

When adding to the app:

- **Whole sentences.** A sentence put together from pieces (`'Made “' + name + '” from '…`) can't be said in a
  language that orders its words differently: one text, with `{braces}` for what changes. A sentence that changes
  with a count or with what it is about is written once for each (`V.tn`, or two `V.t`).
- **Only what is shown.** The app sometimes finds things by their English: Settings sorts its sections by their
  headings (`V.secHead`), a genre is sent to the server by its name, a menu's groups go by its labels. Translate
  where the text is written to the page, and leave what is compared, stored or sent as it is:
  `'<span>' + V.t(genre) + '</span>'` with `value="' + genre + '"`. Where a shown text has to be compared, compare
  it with `V.t('…')` of the same text.
- **Error messages stay English** where they are made — the player reads them (`/decode|format|codec/`) and they go
  into error reports — and are translated where they are shown: `V.en('…', vars)` marks one for translation,
  `V.tm(message)` finds its translation again, with whatever was filled in. `V.fail` and the player's messages do it.
- **What the server says** (`HttpError(400, 'Give the profile a name.')`, the names of the built-in categories)
  stays English on the server and is translated the same way where it is shown. A message the server fills in
  (`` `The relay answered HTTP ${status}.` ``) has its entry with `{a}`, `{b}`… in the order they come:
  `"The relay answered HTTP {a}.": "Le relais a répondu HTTP {a}."`. Where what is filled in is itself a message
  of the server's, its word is in capitals, and it is said in the language too:
  `"Stream {a} started, then {WHY}.": "Le flux {a} a démarré, puis : {WHY}."` with
  `"the provider closed the connection": "le fournisseur a fermé la connexion"`. A name (a film, a list, a profile)
  goes in small letters and is left as it is — a film called *Home* isn't the Home page.
- **A title or a name next to the server's words** (`Because you watched Heat`, `New episode of Lost`) isn't put
  through `V.tm`, which could take an episode called *Home* for a text of the app: the page says the sentence itself,
  from what the server tells it of the kind (`recTitle` in `web/js/home.js`, `V.noteText` in `web/js/realtime.js`).
- `V.t` gives back what the English was — plain text, or HTML — so it is escaped (`V.esc`) or not exactly as the
  English would be.
- Dates and numbers: `toLocaleDateString(V.locale, …)`, `V.num(n)`.
- `tools/i18n-check.js` finds a text by reading `V.t('…')`: a text that reaches `V.t` through a variable (a list of
  choices, a message from the server) is added to the language files by hand, and counts as used while its English
  is still written somewhere in the code — whole, or for a sentence the server puts together from parts, in pieces
  a few lines from one another.
- The browser code stays ES5 (old TV browsers): `test/i18n.test.js` checks `web/js/i18n.js`.

## What is done

The whole app is in `V.t`, and French has every text of it (`node tools/i18n-check.js fr`), with the server's
messages and the names of the built-in categories: what it refuses, the titles of the rows of picks, notifications,
why a channel has no listings, what it says of subtitles, recordings, a list's refresh and the connection test.

Left in English on purpose: names of films, channels, providers and services; the genres TMDB and the providers give
a title; the profile pictures' names; the words the quick launcher also finds a page by; what goes into an error
report or the server's log; a device's name ("Chrome on Windows"), which is kept and can be changed; and what the
server writes for other apps — the lists and guides they read, what it answers them.
