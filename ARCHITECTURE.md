# Where things are

A one-page map for finding your way around the code. Node.js and ffmpeg, no npm packages, no build step.

```
server.js          the server: settings, routes, start-up            lib/     what the server is made of
web/               the app in the browser (plain JS and CSS)         relay/   the optional stream relay (runs elsewhere)
public/            icons and the bundled players (see VENDOR.md)     test/    npm test
extension/         the optional direct-streams browser helper        docs/    the longer guides
```

## How a request travels

1. **`lib/front.js`** holds the web port and starts `server.js` as a child, so a restart doesn't drop viewers.
2. **`server.js`** checks the host name, the site-password session (`lib/accounts.js`), then the profile, and finds the
   route. Routes are registered with `route(method, path, handler, level)`; the sections of `server.js` are marked
   `// ---- sign in`, `// ---- profiles`, `// ---- playback`, `// ---- admin` and so on. Newer features register
   theirs from `lib/routes-*.js` (listed under `// ---- feature modules` near the end).
3. The browser gets one page (`web/index.html`), one script (`/app.js`: the files of `web/js` joined in the order
   of `web/order.json`; its "admin" list — what only an admin opens — is a second one, `/admin.js`, fetched by
   `later.js` when it's wanted) and one stylesheet (`/app.css`, the same way). Everything in the browser hangs off one
   object, `V`, with its state in `S`. **`web/js` is written in ES5** so old TV browsers run it: no arrow functions,
   `let`/`const`, template strings, optional chaining or `??`.

## Who may do what

Three tables in `server.js` decide, at the one place requests are matched to routes:

- `GUEST_DENY`: what a guest can't ask for.
- `AREAS` / `AREA_API`: the parts of the app the admin can switch off, and the requests refused while one is off. The browser's side of the same list is `V.AREAS` in `web/js/core.js` (pages, links and menu items go).
- `MANAGER_API`: the admin requests a manager may make too. `requireAdmin()` lets a manager through only for these; anything not listed is the admin's alone, so a new admin route is closed to managers until someone adds it here.

## The server (`lib/`)

| Area | Files |
|---|---|
| **Sign-in, profiles, PINs, guests** | `accounts.js` · per-profile data (history, My List, settings): `userdata.js` · screen time: `screentime.js` · parental locks, channel edits and what a parent chose for children: `overrides.js` · which titles, channels and programmes are for children: `forkids.js` |
| **Lists from providers** | `lists.js` (M3U, Xtream, files; fetching, caching, refreshing) · parsing: `parse.js`, `listworker.js` · Stalker portals: `stalker.js` · Jellyfin/Emby/Plex: `mediaserver.js` · media folders: `library.js` |
| **The catalogue** (every list merged into films, series, channels) | `catalog.js` · saved for a quick start: `catsnap.js` · tidy names: `titles.js` · languages: `langs.js` · categories: `smartcats.js` · reading a big provider's answers on another thread: `xtworker.js` |
| **Copies that aren't the title** | how long each copy runs against its film: `copyfit.js` · copies that are another film of that name, made a title of their own: `copysplit.js` · copies the admin hid: `badcopies.js` · wrong TMDB matches found and put right: `tmdbcheck.js`, `tmdbfix.js` · which picture and sound are in a file, once it's been looked into, and what that says of a series' other episodes: `formats.js` |
| **TV guide** | `epg.js` · reading XMLTV: `xmltv.js` · a Schedules Direct lineup as a guide: `schedulesdirect.js` · saved guide files: `guidefile.js` · suggestions for missing guides and logos: `publicdb.js` · event channels: `events.js` · followed teams: `follow.js` · which channels people know, for the order they're in: `chanfame.js` · what a programme is when its guide doesn't say, the film it is, games and how much they matter: `tvkinds.js` |
| **Film and series details** | `tmdb.js` · recommendations: `recs.js`, by what titles are made of, how known and how good they are: `taste.js` · Home rows from TMDB lists: `homelists.js` · ratings and lists from MDBList: `mdblist.js` · which titles people know, for search: `known.js` · Wishlist: `wishlist.js` · a Letterboxd or IMDb watchlist file into it: `watchlist-import.js` |
| **Playing** | how a browser can reach a stream itself: `reach.js` · passing a stream through: `proxy.js` · converting with ffmpeg (HLS sessions, probing, thumbnails): `media.js` · one connection shared by a watch party: `fanout.js` · the stream relay's side here: `streamrelay.js` · outgoing connections and proxies: `net.js` |
| **Commercials on live channels** | told from the programme by the channel's logo, black and silent moments and cuts: `addetect.js` (in `web/js`), one file for both places · on the server, in the pieces of a channel it converts, and what's remembered of each channel: `adwatch.js`, `routes-p17.js` · in the browser, where it may look at the picture, and the screen with the countdown: `adbreak.js` |
| **More from TMDB, on demand** | a title's logo, cast with photos, facts, release dates and reviews; people; episode orders; rows made by choosing: `tmdbmore.js`, `routes-p14.js` · people's pages got ready ahead: `people.js` · in the browser: `titlemore.js` |
| **More like this** | everything here alike to a title (genres, themes, story, makers, cast, decade: `taste.js`; TMDB's own picks; the known and liked first), and what's like those: `alike.js`, `routes-p15.js` · in the browser: `title.js` |
| **Setting up a new install** | the setup page (site password and admin profile, home network only), then a guide a step at a time: `setup.html`/`setup.js`, `/api/setup` in `server.js`, `accounts.js` (site.setup) · in the browser: `setupguide.js` |
| **Subtitles** | found online: `subtitles.js`, `subsources.js`; what a listing is, read from its name and comment: `subnames.js`; the right episode, the video's length and lining a file up with the sound: `subcheck.js` · text subtitles inside a film, given as they are read: `textsubs.js` · picture subtitles (PGS, VobSub, DVB): `picsubs.js` · made from a film's sound by an optional whisper on the server: `subgen.js` (the program for a Docker install is built by `tools/whisper`) |
| **Skip intro / credits** | `intro.js`, `markers.js` |
| **Recording** | `dvr.js` |
| **Channels the admin makes, and other apps** | 24/7 "My channels": `mychannels.js` · playlists, guide and an HDHomeRun tuner for other apps: `outputs.js` |
| **Provider connections** | who's using which now: `usage.js` · what the server itself holds beside what's watched, and lets go of first: `held.js` · which copy and which sound a download takes: `download-sources.js`, `download-audio.js` · films saved in a media folder: `server-downloads.js` · Movies and Series by list: `library-sources.js` · over time: `concurrency.js` · measuring a list's real limit: `conntest.js` · which channels are dead: `health.js` |
| **Household** | messages and watch parties: `social.js` · play queue: `playqueue.js` · "Your viewing": `viewing.js` |
| **For the admin** | playback statistics: `stats.js` · addresses turned away for a while: `bans.js` · putting a backup back: `restore.js` · error reports from devices: `errors.js` · API keys: `apikeys.js` · webhooks: `webhooks.js` |
| **The app in other languages** | which language a device gets, the pages and `/lang/<code>.js`: `i18n.js` · the texts: `web/lang/<code>.json` · in the browser: `web/js/i18n.js` (`V.t`; first in `web/order.json`, since the rest uses it as it loads) · how far along each is: `tools/i18n-check.js` · see `docs/translating.md` |
| **Plumbing** | long jobs in slices, one at a time and behind whoever waits for an answer: `turns.js` (`await turns.back()` between the slices of the server's own work, `turns.next()` where a page may be waiting for it) · JSON files written safely: `store.js` · reading the server's own files quickly at the start: `quickload.js` · pictures from plain-http addresses, for pages on https: `imgproxy.js` · start-up options: `config.js` · small helpers: `util.js` · zip, QR codes: `zip.js`, `qr.js`, `qrcode.js` · CSS for old TV browsers: `cssfallbacks.js` |

`lib/routes-p1.js` … `routes-p17.js` hold the routes of features added later; each begins with a comment saying which
(open in another app, watch-party streaming, channel editing, Stalker and outputs, integrations, picture subtitles,
play queue, following and events, channel health, Home lists and the Wishlist, screen time, the DVR, subtitles made from the sound,
more from TMDB, titles alike, children's profiles for a parent).

## The app in the browser (`web/js/`)

| Area | Files |
|---|---|
| **Start-up and shell** | `web/early.js` (before the app: tells the server when it can't start, and asks ahead for what it asks first) · `main.js` (who's watching → load → show) · `core.js` (helpers, `V.api`, dialogs, menus) · `ui.js` (navigation, router, cards and rows) · `look.js` (the top bar; rows drawn when they're near) · `motion.js` · `store.js` (the profile's data and the catalogue, kept in step with the server) · `realtime.js` (the live connection) · `compat.js` (fill-ins for old TV browsers) · `errors.js` (error reports) |
| **The player** | `player.js` (picks hls.js, mpegts.js, Shaka or the browser's own player, and falls back from one way of playing to the next) · `watch.js` (the full-screen layer, mini player, up next, zapping, keys) · `playerlayout.js` (which control sits where, per screen; Admin → Player layout) · `playerui.js` (what it's about while paused, Start over) · `inbrowser.js` (converting in the browser) · `tune.js`, `playprefs.js`, `avsync.js`, `soundfx.js`, `audioonly.js` · subtitles: `captions.js`, `picsubs.js`, `picsubdec.js`, `subtiming.js` · `endcard.js`, `adbreak.js` (commercials on a live channel: the sound off and a countdown; `css/adbreak.css`), `trailers.js`, `extplayer.js`, `catchup.js`, `multiview.js`, `problem.js` (report a problem) |
| **Finding something** | `home.js`, `rightnow.js`, `ambient.js` (the banner's trailer, the TV's idle screen) · `browse.js` (Movies, Series, Live TV, Radio) · `livehome.js` (Live TV's first page; what's on now; your city's stations) · `guide.js`, `epg.js`, `onlater.js` · `search.js`, `searchpage.js`, `palette.js` · `title.js`, `episodes.js` (a series' seasons and episodes on its page), `titlemore.js`, `sources.js` (which copy to play) · `mine.js`, `chanlists.js`, `playqueue.js`, `homelists.js`, `follow.js`, `viewing.js` |
| **Profiles and the household** | `profiles.js`, `guest.js`, `kidshome.js` (a child's own Home, Movies, Series, Live TV and My List: big pictures) · `family.js` (a child's short menu, the parents' "Children" page, "On children's profiles" in a title's menu) · `settings.js` (the list of everything a person can set, `V.settingsList`, and what each does), `settingsnav.js` (the Settings page that draws it: parts, rows, search; the quick launcher uses the same list), `parental.js`, `screentime.js`, `social.js`, `avatars.js`, `themes.js` |
| **Other screens and devices** | `tv.js` (arrow-key navigation) · `keymap.js` · `remote.js`, `easy.js` (phone as a remote, TV sign-in) · `downloads.js`, `server-downloads.js` (saving in a media folder) · `dvr.js` |
| **Admin** | `later.js` (fetches the Admin pages' and the setup guide's script when one is opened; `V.onAdmin` for what adds to them) · `admin.js` (most tabs) · `adminhome.js` (the Overview: what needs somebody, how each part is doing) · `adminfind.js` (the search over all of Admin) · `adminnav.js` (the phone's section list; long pages as one line a section) · `adminsources.js`, `adminstats.js`, `adminconc.js`, `adminerrors.js`, `channeleditor.js`, `smartcats.js`, `mychannels.js`, `health.js`, `findguides.js`, `integrations.js` |

CSS is in `web/css/`, joined the same way; new rules go in the last numbered file listed in `web/order.json` (a title's and a person's page: `title.css`; Admin: `admin.css`).
a title's and a person's page: `title.css`; Recordings, Downloads, the queue: `later.css`).

## Where the data lives (`data/`)

Everything the server keeps is a JSON file written through `lib/store.js` (written to a temporary file, then renamed,
with a `.bak` of the last good one): `accounts.json`, `settings.json`, `lists.json` and each list's saved copy in
`lists/`, one file per profile in `users/`, guides in `epg/`, TMDB details in `meta/`, and caches that can always be
thrown away (`cache/`, `tmp/`, `catalog.snapshot`). A backup (Admin → Backups & updates) is all of it except what can
be downloaded again, and the recordings. The README's [Data](README.md#data) section says what each file is.

## TV apps (`tv-apps/`)

Three thin wrappers — Android TV / Fire TV, Samsung (Tizen), LG (webOS) — that remember the server's address and open it full screen. None holds any of the app: they load the pages above. Their one link to this code is the way out: `V.leaveApp` in `web/js/tv.js` calls whichever wrapper it is in. See `tv-apps/README.md`.

## Working on it

```bash
DEV=1 node server.js     # rebuilds /app.js and /app.css on every request
npm test                 # every test/*.test.js with Node's own test runner (ffmpeg needed for some)
```

- A change to `web/js` must stay ES5 (see above). A change to a page's HTML can't put script in it — no
  `onclick="…"`: the Content-Security-Policy doesn't run it (`test/backup.test.js` checks both pages and every script).
- New settings: a default in `DEFAULT_SETTINGS` (`server.js`), accepted in `PUT /api/admin/settings`, shown in
  `web/js/admin.js`.
- Nothing provider-supplied goes into HTML without `V.esc()`.
- A text people read goes through `V.t('…')` (`{{…}}` in the three pages), so it can be said in other languages: `docs/translating.md`. What the code compares, stores or sends stays English — an error's message too: `V.en('…')` where it is made, `V.tm(message)` where it is shown.
