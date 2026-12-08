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

## Putting a page of the app into V.t

Most of the app's pages still have their English written straight into them. A text is translated once the code
asks for it:

```js
'<h2>Profile</h2>'                              →  '<h2>' + V.t('Profile') + '</h2>'
V.toast('Name saved')                           →  V.toast(V.t('Name saved'))
'Enter the PIN for ' + p.name                   →  V.t('Enter the PIN for {name}', { name: p.name })
n + (n === 1 ? ' episode' : ' episodes')        →  V.tn(n, '{n} episode', '{n} episodes')
V.plural(n, 'day')                              (already goes through it: its entry is "{n} day")
```

and in the three pages (`web/index.html`, `login.html`, `setup.html`), which the server fills in: `{{Sign in}}`.
The sign-in and setup scripts have a small `t()` of their own.

- **Whole sentences.** A sentence put together from pieces (`'Made “' + name + '” from '…`) can't be said in a
  language that orders its words differently: one text, with `{braces}` for what changes.
- **Only what is shown.** The app sometimes finds things by their English: Settings sorts its sections by their
  headings (so a heading carries its English, `V.secHead('Profile')`), the player reads error messages, a genre is
  sent to the server by its name. Translate where the text is written to the page, and leave what is compared,
  stored or sent as it is: `'<span>' + V.t(genre) + '</span>'` with `value="' + genre + '"`.
- **What the server says** (`HttpError(400, 'Give the profile a name.')`) stays English on the server and is
  translated where it is shown: `V.fail` does it, and a page that shows `e.message` itself uses `V.t(e.message)`.
  A message with a number in it is not found that way yet.
- `V.t` gives back what the English was — plain text, or HTML — so it is escaped (`V.esc`) or not exactly as the
  English would be.
- Dates and numbers: `toLocaleDateString(V.locale, …)`, `V.num(n)`.
- `tools/i18n-check.js` finds a text by reading `V.t('…')`: a text that reaches `V.t` through a variable (a list of
  choices, a message from the server) is added to the language files by hand.

## What is done

The mechanism, and in French: the sign-in and setup pages, “Who’s watching?”, the top bar and the profile menu, and
Settings (the sections `web/js/settings.js` makes). The rest of the app is still to be put into `V.t`, a file at a
time: `node tools/i18n-check.js fr` only knows about texts that already are.
