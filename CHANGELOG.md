# Changes in detail

What was changed and fixed, in more detail than the README (which says what the app does). Newer first; versions
from 2.7 on are named. The release notes on GitHub list each version.

## 3.4.2

- The app is the same as 3.4.1. One of its tests counted wrongly on GitHub's computers, and failed there.

## 3.4.1

- **Children have the settings wheel in the player**: quality, source, sleep timer, picture and sound. The simple pages for
  children hid it. Left out there: marking intros, which counts for everybody, and opening a video in another app, where screen
  time isn't counted.
- The tests on GitHub are through in time again: there are so many now that, one file after another, they were stopped at 25
  minutes. Two of them that a fast computer could fail are sturdier.

## 3.4.0

What hadn't been looked at since before Christmas: the player's older parts, subtitles, channels and their guide, the stream
relay, profiles and children, other apps, intros and downloads, Admin, and how it all starts on a slow device.

**Starting**

- **The next episode starts at once.** What plays next is got ready in the last minute of what's playing: which copy, which way,
  and the first pieces of its conversion. It was only begun once it was on the screen: 4 to 7 seconds on a console or TV, and
  half a minute when its provider had nothing to say. Only where the provider has room for it beside what's playing.
- **So does Play on a title's page, on a PlayStation, a TV, and any device where most of what it plays has to be converted.**
  The first 20 seconds are made while the page is open, and no more than those. They're let go of when you leave it, after a
  minute and a quarter, or as soon as somebody else needs the connection. (Both: Admin → Playback → *Get ready when a title's
  page opens*.)
- **A file that isn't there is found out before you press Play.** Some providers list films and episodes they don't have. The
  page says so as it opens, in plain words to a child; the copy goes after the title's others for three days, *Up next* passes
  over such an episode, and the note goes as soon as the file is back.
- **A copy whose provider sends nothing is left after 7 seconds on a console or TV too,** not 20 to 30, the next episode doesn't
  begin with the same one, and a provider that has been slow to begin all week goes after the others.
- **From one film or channel to another on an account of one connection.** A provider takes a second or more to notice that the
  last stream is closed, and refused the next one meanwhile: "in use on another device". It's asked again for some seconds, by
  the server and by the relay.
- **Short provider outages no longer end a film or channel.** One that goes silent is asked again after 8 seconds instead of 20,
  and one that's away for some seconds isn't noticed. When none of a title's providers answers, that's said after half a minute;
  every way of playing every copy was waited for first.

**Playing**

- **On a PlayStation ○ closes what's open:** the film, a menu, a window. It went back a page, and the film with it. OK on the
  seek bar plays or pauses, and there's one countdown to the next episode, not two.
- **Messages over a film** no longer lie on one another or on its buttons.
- **Paused stays paused.** A stream that broke off during a pause, or a tablet waking up, started playing by itself.
- **Seen before and left half-way again: it goes on from there,** and it's in Continue watching. A film watched a second time
  always began at 0:00.
- **Pictures over the seek bar on accounts of one connection,** from the relay's disk, without using a connection, and nothing
  covers them while you drag.
- **The Stop, Next and Previous keys work:** episodes, channels, a film's chapters. A double click is full screen. *End of this
  video* in the sleep timer no longer goes on when the credits are skipped, and a timer that runs out between two episodes isn't
  forgotten.
- **A film that stands still is picked up after 25 seconds,** and in its last seconds it counts as over. A channel paused for a
  quarter of an hour frees its provider's connection.
- **A provider's "please renew" video is no longer kept as the film** on the relay, and the connection test recognises refusals
  sent as a video. Joining a watch party's channel shows a picture within a second or so, not seven.

**Subtitles and sound**

- **Subtitles stand where they should.** In Chrome, Edge and Android they stood a line too low: over the seek bar, or on each
  other.
- **Closed captions on American channels,** which carry them inside the picture: in the Subtitles menu, and they stay on from
  channel to channel.
- **Your choice is kept** for a series, a film or a channel, on every device, also for subtitles found online. The C key takes
  your language's, not the file's first.
- **Accounts that allow one stream:** a film has its own subtitles there too; each pick was refused.
- Subtitles for the hard of hearing come on when they're the only ones, lines in another language are shown with *When it's in
  another language*, teletext has the right letters in six more languages, and those made from the sound survive a restart.

**Skip intro, downloads and recordings**

- **Skip intro on every account.** Accounts of one or two connections never had it: their episodes are now listened to as they
  play, from the second one of a season on. Marking an opening by hand once does it for the season, a scene after the credits is
  kept, and there's *Skip recap* where the file names one. A season takes a quarter of the reading it took.
- **Downloads go on from where they broke off** after a lost line or a locked phone, can be paused, and keep their subtitles and
  Skip intro without a connection. Play uses the copy on the device when there is one.
- **Saving on the server** keeps the film's subtitles, shows how far it is, and tries again when the provider drops it.
- **Recordings:** nothing is lost between two programmes in a row (they share one connection), fewer repeats are recorded, one
  can be made longer, and one that isn't whole says what's missing.

**Live TV and the guide**

- **Local American stations have their own listings.** They're known by their call letters now, however a list or a guide writes
  them ("ABC 6 Knoxville (WATE)" and `abcwate.us`), or by network, number and city. Hundreds had none, or those of a station in
  another state. One the guide hasn't got shows nothing rather than another city's programmes.
- **Discovery, History, Lifetime, The Weather Channel, TV Land and others have theirs,** which a guide had under "US| DISCOVERY
  CHANNEL HD". And no more in a language nobody there speaks: an American "Lifetime" showed the Brazilian one's. In one
  household 1,200 channels more have a guide.
- **One channel, with every list's copy behind it.** "CBS 2 NEW YORK NY (WCBS)" and "CBS 02 (WCBS) NEW YORK" were two, and so
  were "HISTORY" in a "US" and in a "USA" category. Together they have more providers to play from, so one is nearly always
  free: five for each station instead of three, and 1,200 doubles fewer. What was saved by the others goes along.
- **"+1" channels and western feeds have the right times,** one and three hours after the main channel's.
- **Games are the games.** Repeats, summaries and studio shows are left out of Events, On later and reminders, "Live: NFL
  Football" says who plays, and event channels have the right time (American leagues were five hours early) and say when they're
  empty or over.
- **24/7 channels show their series' poster and plot,** with a way to the series, and the series' page says where it's on all
  day.
- **Your own channels** start each title at its beginning, skip one that won't play and can be zapped through. **Type a channel
  number** on Live TV, Radio or the guide.
- **A channel comes back by itself** after its provider was away: tried again for up to two hours, side by side with others too.
  It no longer freezes when its clock starts again, when its sound changes from stereo to 5.1, or when its provider sends ten
  seconds at a time.
- **Event channels keep their own name,** with the game in their guide, and headings between channels ("##### NEWS #####") are
  no longer channels.
- **Guides cut off part way keep their listings** and are fetched again within half an hour. *What's on now* follows a new guide
  within seconds.

**Titles**

- **Cleaner names, fewer doubles, better categories.** Left-over codes, cut tags and file names are tidied, one film under two
  names is one title, and smart categories go by what a series is about: News no longer holds dramas about journalists.
- **Short titles keep their name.** "EN - HEAT - 1995" was called "1995", and "RAGE", "42", "M3GAN" and every other written like
  it by its year too: in one catalogue a film called "2024" had 22 films in it.
- **Two series of one name are two.** "Kung Fu" of 1972 and of 2021, "Dallas", "Frasier": where one list gave no number for one
  of them, every list's episodes were put in with the other's. "Beast" and "The Beast" of one year are two films as well, and
  NESN+ or MeTV+ channels of their own.
- **Numbered event channels are one each.** A league's dozen games of a Sunday ("NFL | 05 - 1pm …") were all in one channel
  called "NFL", and "Event 5" of five different services was one channel: now each is its own, with its number and the service's
  name.
- **New episodes are told of reliably.** They could come a week late or never when a provider didn't answer that night.
- **Rows from MDBList and TMDB** find titles listed here under another entry, and an error page no longer empties them.
  Watchlist imports take semicolons, French columns and thousands of titles.
- **A provider that gives its films and series other numbers** no longer mixes up episodes, or what was hidden. A corrected
  "Wrong details?" leaves nothing of the wrong title.
- A provider whose account has run out isn't downloaded again every half an hour: only the account is asked about.

**Children and profiles**

- **A parent says yes right there:** *Ask for more time* takes a grown-up's PIN on the child's own screen, and the film goes on.
  If you turn it on, what's playing may be seen to its end, once a day.
- **Screen time covers a Chromecast, films opened in other apps, trailers,** and devices whose live connection is blocked.
  **Children** in the admin's own menu shows what's on now and what to look out for.
- **Age limits and unrated titles:** horror nobody has rated stays out of a profile with an age limit, and a switch keeps out
  everything unrated. Anime nobody knows anything about isn't offered to children. **Lock a film or a series** from its menu.
- **Forgotten the admin's PIN?** `node server.js --set-pin`. Every PIN is entered on the number pad, or with a remote's number
  keys and OK. Setup has a step for the household's profiles.

**Together**

- **Watch parties survive a restart of the server,** live channels too. The sleep timer works in one, *Only I can pause and
  skip* can be switched during it, and a "Not now" is told to whoever asked. A screen whose browser gave up is asked whether to
  carry on.
- **Messages on a phone** open on the latest one with the writing box in view, and older ones than the last 80 can be read.
- **Multiview** obeys the sleep timer and asks after four hours whether anybody's there. **Play on another screen** checks that
  it's awake first. **Shared lists:** titles can be taken off, and the others' changes show at once.
- **Guests** no longer get the household's messages or who's watching.

**Looks**

- **The idle screen stays out of the way:** not over multiview or just after a film; its clock moves about, reminders show over
  it, and locked titles stay out of it.
- **Less battery:** the moving background stands still behind a film, and when nothing has been touched for a while.
- **Trailers follow one another,** keep their place when the sound is turned on, and don't lead children to YouTube.
- **Larger text on a TV** fits in the guide and the player, and so do phones on their side and small ones: signing in, a title's
  page, trailers and the player's buttons. A name longer than a phone's line goes on in the next one.
- **More in French:** genres, the languages of sound and subtitles, and why a title's details may be wrong.

**Quicker**

- **New titles arrive without loading everything again.** TVs, phones and computers get only what changed, even after weeks
  away: after eight small changes 1 KB instead of 8 MB, and on a console one or two seconds of work instead of ten.
- **Less going on behind what you watch:** the same profile's other devices fetched all it has every minute, and where you are
  in a film was written to the disk in full every ten seconds.
- **A device switched off at the wall** counts as watching for two minutes, not for fifteen. The guide left open past midnight
  shows today.

**Admin**

- **Time to start:** how long it takes from Play to the picture, by device and by provider, against the days before, and what
  would shorten it. **Statistics add up:** films put right in the browser were in no group, and your own viewing compares this
  month with the same part of the last one.
- **Backups:** putting one back keeps how things are now first, and each night's can be copied to another disk too (off until
  you choose a folder). A file found damaged comes back from the newest good backup instead of starting empty.
- **Lists:** a new sign-in is tried before it replaces the old one, the same account twice is asked about, and a guide's time
  offset and matches survive switching its list off or a new password.
- **Error reports:** "The server was busy" is one report that says what was going on, and what hasn't come back is put away in
  one press.
- **Security** shows where wrong site passwords came from, and can keep that address out. Changes that aren't saved are
  announced, the search box knows everyday words, and the hardware encoders that work here are found for you.

**Other apps, installing**

- **Other apps and recordings use a free connection:** they always took the first list's copy, also while somebody was watching
  on it. The tuner can have only a profile's favourite channels, and apps can be told to wait (both off as delivered).
- **Webhooks** for new episodes, wishes, recordings and more screen time, in plain words for ntfy, and they can be edited.
- **Signing in works at both addresses of a name,** https and http; the http one asked for the password for ever. Built-in https
  takes a renewed certificate without a restart and warns before one runs out.
- **The apps:** on Android TV the screen stays on, VLC opens and the server is found again by itself (remove the old app first);
  Samsung and LG open a second sooner; on an iPhone's home screen it opens where you left it. Light looks no longer begin with a
  dark flash.
- **Docker:** Intel and AMD graphics can be used by the app, a restarting server is no longer "unhealthy", and an image built
  from a Windows copy starts. Tests run on Node 24 as well.
- **The stream relay is version 10:** update yours under Admin → Network & proxies → Stream relay. Logos stay when their server
  is slow or gone.

## 3.3.0

- **Commercials on live TV are muted, with a countdown.** When a break begins the sound goes off, the channel goes small into a
  corner (a fifth of the screen) and the screen says "Commercial break, about 97 seconds remaining…" until the programme is back.
  *Show the commercials* gives this break its picture and sound, *Off for this channel* leaves that channel alone from then on. On
  for everyone as delivered; each profile can turn it off in Settings → Playing, and the admin for the whole server.
- **How a break is found.** A channel's logo is learned from what stays in a corner of the picture. When it goes, together with a
  black or silent moment or the quick cuts of ads, that's a break; when it's back, or another one is there, or no ad has ended for a
  while, it's over (taken back when the next ad ends after all). Turned on in the middle of one, two ads in a row of 15, 30 or 60
  seconds give it away. For a channel the server converts, the server looks at the pieces it makes, some seconds before they're on
  the screen; for one that plays by itself the browser looks at its own picture, where it may. What's learned is kept
  (`adbreaks.json`), for everyone, so the next time a channel is known from the start.
- **The time remaining** is how long that channel's last breaks were: "about". When the server has seen the end already it's exact.
- **A provider whose account has run out isn't played from any more.** Many answer whatever is asked with the same few minutes of
  video asking to renew, and nothing in it says so: with that list first, every film and episode of an evening was those ten minutes,
  and a series went on from one to the next. Its copies are left out while another list has the title (also for recordings, other
  apps, seek-bar pictures and downloads), and named under *Sources*. A title only it has says that the account has run out. The
  account is asked again every ten minutes when something of it is played, so once renewed it's back by itself. How long those
  "films" were and what was in them isn't remembered, and what had been is forgotten.
- **A PlayStation that never asks for its video is given it again.** Right after an episode had ended it sometimes did nothing at all
  with the next one's address, and sat for half a minute before another copy was tried. Now it gets the address once more after six
  seconds.
- **A screen left paused no longer keeps an account "in use".** After 15 minutes of pause it stops counting until it plays on. A tab
  with a paused episode in it, open since the morning, kept a one-connection account busy for everyone else, and a recording waiting.
- **A report of a page that froze while playing says whether the video went on or stood still,** which tells a stuck page from a
  console or browser held up as a whole.

## 3.2.1

- **Scrolling on a PS4 no longer jumps back to the top.** New in 3.2.0, and only with the right stick of the pad, a wheel or a
  pointer on a TV: they move the page without a key being pressed, and the app took what was chosen, still at the top, for pushed off
  the screen and went back to it, within a second, on every page but Home. The page now stays where it was moved to, and
  the next arrow goes on from what's on the screen. On a computer an arrow after the wheel does the same.
- **A page that draws itself again stays where it is.** Live TV and a title's page were shorter for a moment while their rows
  came back, and whoever was far down was moved up.
- **Films and episodes start sooner on devices that can't play a format.** What's inside a file is remembered once it has been
  looked into, and what's true of a series' last two episodes is taken for the next. A device that has failed with a format (Dolby
  Digital Plus on a console, say) goes straight to the conversion with the next one, instead of trying by itself first and giving up after
  as long as 12 seconds. What a device can play by itself still plays by itself, and a device is asked again after 30 days.
- **When a device has the file and does nothing with it**, that's noticed after 3 seconds, and the conversion is being made ready meanwhile.
- **Fewer pauses of the server.** After a quiet spell Node went through all of the server's memory, twice, to give some of it back. On a
  computer short of memory, which has put part of it on its disk, everything had to be fetched for that, and nobody got an answer for 2 to 5
  seconds, a minute or two after most builds of the catalogue. Not done any more on computers with 7 GB or more.

- **Children**: 15 or 30 minutes more after "No more today" are just that. It was the rest of the day for a child without a daily limit.
  A children's channel at night isn't sent by the server either, not only not shown by the app. And a title sent to everyone before
  3.2.0, or taken off a child's profile since, is no longer in the child's messages or in Sent to you.
- **Videos saved on the device** are offered as soon as the server hasn't answered once, or after 4 seconds; it took 10 to 15.
- **My channels** in Admin opens sooner with a big catalogue, and *Record and watch that* says how long it really takes.

## 3.2.0

What search got in 3.1.3, for the rest of the app: every page tried on a phone, a computer and a TV with a real catalogue of
107,000 titles and channels, the presses counted, and reworked. How many it takes now, and before:

| On a TV, with the remote | Before | Now |
|---|---|---|
| Carry on with what you're watching, from Home | 3 | 2 |
| Down to Top picks on Home | 16 | 4 |
| From a series' page to the episode you're at | 8–13 | 2 |
| A recent comedy with good ratings that you haven't seen | 32 | 16 |
| A game that's on now | 97 | 9 |
| CNN | 29 | 10 |
| Pause | 2 | 1 |
| Turn subtitles on | 9–11 | 5–7 |
| Record what's on | 11 | 3 |
| Change a setting, 17 of them from Home | 18 | 11 |

**Home**

- **It starts with what you're in the middle of.** The banner is lower, and more of Continue watching is on the first screen, each
  with the time that's left. On a phone or a computer the play button on a card starts it; on a TV the remote's play key does.
- **Taking something out of Continue watching** keeps what you've seen of it (it used to forget which episodes), can be undone,
  and lasts until you watch it again.
- **Rows in a better order**, no title twice at the front of two rows, and new episodes of what you watch are in Continue
  watching. A row can be hidden from its name, and moods are buttons of their own, for films or series. An order you made in
  Customise stays; one that an old version had saved by itself doesn't.
- **Right now** has a tile for each person who's watching.

**Movies, Series and My List**

- **One line of buttons, then posters**: six on a phone's first screen where there were two. Every category opens at once, and
  sorting, sources and filters are behind one button, which says how many titles are left as you press; "Not watched yet"
  goes with any of them.
- **Better titles first.** Suggested, Best rated and the rows at the front go by what people know and like: the best rated were
  mostly titles with a handful of votes. Copies of one title are there once.
- **A to Z**: a letter with many titles offers the second one, and a finger can run along it.
- **My List**: Edit takes things out with one press and an Undo; History is by day; the Wishlist has posters, and finds
  as you type.

**A film's, a series' and a person's page**

- **A series opens where you are**: the seasons on one line, ticked when you've seen them, and the earlier episodes folded away.
- **A season, or everything up to an episode, can be marked as watched** at once, with an Undo.
- **Missing episodes are named** in a season that has gaps, and seasons of more than 60 are in fifties.
- **Play doesn't wait for a slow provider**: it can be pressed after 0.4 seconds where it took 3.
- **Choosing a source**: lines no longer lie over each other, and copies that read the same are numbered.
- **A person's page** is best known first, or newest first.
- **The light theme on a phone** had white text on white there.

**Recommendations**

- **What's worth watching first**: titles that people know and like, one of each film series, and a little different every day.
  In a trial with 21 made-up viewers the right titles filled 59% of the places, where it was 18%, and *More like this* went from 17% to 48%.
- **A series you're watching** counts after a restart of the server too, and isn't recommended to you. Christmas films wait for
  their season.

**Live TV and the guide**

- **Live TV opens on "For you"**: your channels, the games and films on now, channels people know, and tonight. A start you chose
  yourself stays.
- **Channels people know come first**, each station once, with its copies last; numbers the admin gave still lead. Your city's
  stations are chosen once.
- **What a programme is** is worked out when the guide doesn't say: colours in the guide, films with their poster and rating, live
  games apart from repeats.
- **The guide** starts with your favourites, and on a TV tells the whole of the programme you're on; Up and Down keep to the time.
- **On later**: the best of the next 24 hours, then hour by hour, with your reminders.

**The player**

- **With a remote**: buttons with names, in the order they're wanted. OK pauses; on a channel it goes to Channels. Hold Left or Right
  to move faster, and the jump comes when you let go. Last channel and Start over have buttons, and Left and Right change the
  group or the season in the lists. TVs have a layout of their own in Admin → Player layout, without what you left out on the computer.
- **Subtitles and audio** are on one page, your languages first.
- **On a phone** a tap no longer presses what only just appeared under it, and Skip intro, Up next, the end of a film and errors fit.
- **Paused** on a TV or a computer, it says what it's about.

**Children**

- **A child's profile has its own pages**: what they were watching as big pictures that play at one press, and walls of pictures
  for Movies, Series and Live TV. Settings → Look → *Simple pages for children* turns it off.
- **What's for children is worked out better.** A rating for older ones beats the provider's category; then what TMDB says, names that
  are well known, and the category last. What a parent chose by hand always counts, and the admin is told once when something a child
  was watching has gone.
- **Children's channels at night**: a cartoon channel that shows comedies for grown-ups isn't shown or played on a child's profile meanwhile.
- **Children, a page for parents**: the time today, 15 or 30 minutes more, "No more today", and what was watched, with Block and Allow.
  *On children's profiles…* is in the menu of every title and channel.
- **Time's up** is a picture, for who can't read yet; a child's search knows characters ("elsa") and forgives spelling ("pepa pig"); on a
  child's TV Back stops the video; and "Who's watching?" asks before it signs the device out.

**With a TV remote, everywhere**

- **Hold OK on a poster, an episode, a channel or a programme** for its options, the most wanted first; a short press opens or plays it.
- **Back is where you were**, on what you had opened. It was so 23 times out of 41, now 45 out of 47.
- **Something is always chosen**, also when a page draws itself again, and Play as soon as it can be pressed. *Undo* is one press down.
- **The small player** no longer covers what's chosen; Right at the end of a line reaches it.

**On a phone**

- **Back** closes the menu, the sheet or the full-screen video that's open, and the page stays. It used to leave the page.
- **Easier to press and to read**: buttons are at least 44 pixels, big text has a layout of its own and follows the browser's text size, and
  channel names can be read in light looks.

**Settings and the profile menu**

- **Short, and searchable by everyday words**: eight parts of one line a setting, each with what it's set to. Subtitles show how they'll look.
- **The profile menu starts with the people**: one press switches. My List, the Wishlist, Your viewing, the Quick launcher and Sign out are
  where they belong: in My List, in Settings and on a held Search.
- **The app can open** on Live TV, the guide, Movies, Series or My List. A PIN is changed on the number pad. A problem can be reported without typing.

**Recordings, downloads and the queue**

- **Recordings are pictures**, a programme's together, with what's next and how much room is left. Edit removes, with an Undo.
- **Record in one press** from the guide, On later, the player or the remote's record button. One that can't be whole, because of the
  connections, says so beforehand, with another time when there is one.
- **Watch what's still being recorded**, without another connection.
- **Downloads**: the next 3, 5 or 10 episodes at once, their size against what's free, and with no network their pictures and the next
  episode are there too. On a phone without a network a download led to "Not found".
- **The queue** is put in order by dragging; **Multiview** offers the games on now and your channels first, several at once; the **sleep timer**
  can wait for the end of the programme.

**Together**

- **The phone as a remote** is a page for one hand: what's playing, arrows, and finding something. What's typed on it shows on the TV.
- **Sending a title** is one press on a face. **Watching together** waits for those invited, says who has left, and can be joined later; an
  invitation stays until it's answered. *Play on the TV* is in a title's menu.
- Children aren't sent, or invited to, what they can't have.

**When something doesn't play**

- **Settings → Help** says what didn't play lately on your profile, why in plain words, and what to do: try again, another copy, or tell the admin.
  The admin gets from a title's menu to the reports about it.
- A second title that failed for the same reason within five minutes was never reported. A recording that broke off no longer shows the
  provider's address in its message, and one still being watched as it ended is saved on Windows too.

**Admin**

- **The Overview says what needs you**, with the button that puts it right, and how the rest is doing.
- **Any setting is found by everyday words** ("expired", "too many streams"), in Admin and in the Quick launcher.
- **Error reports by cause**, the new ones marked, with what the app already did about it. **Lists as cards**: state, end date, connections, last fetch.
- **A missing channel**: where it may have gone, and who can't see it and why. Finding a channel in a big catalogue takes 45 ms instead of 300.

**Faster**

- **The server answers while it works.** Its long jobs — a list that came in, the guide, recommendations — take turns, one short piece at a time, and
  whoever is waiting goes first. It lets go of the catalogue it started with once there's a new one (536 → 415 MB in a trial).
- **On slow devices** Movies and Series open at once (their rows are worked out ahead), Admin's script is fetched only when Admin is opened, the player's after the first page, Home is drawn less often, long lists let go
  of what's far above, and the guide asks for listings eight channels ahead instead of one by one.
- **Older TVs** have the spaces between buttons back, and the picture behind a series.

What moved: the channels by number are under *Order* in Live TV; following a game is in its details; Shuffle is under *More* on phones; IMDb links aren't on TVs.

## 3.1.3

Search, all of it: tried on a real catalogue of 107,000 titles and channels with 172 searches. What's meant was at or near
the top for 156 of them; now it is for 166, and for about 170 once TMDB's list of the most-rated titles is in.

- **What people know comes first.** Among names that match alike the order went by TMDB's popularity of the week, and hardly
  by that: "break" was four films called *Break*, then *Breaking Bad*; "home alon" the second film, the third, the fourth
  and then the first. Now by how many people have rated a title. TMDB's list of the most-rated ones (6,000 films, 3,000
  series) is read once a month for it, in the background; until then, and for the rest, it's worked out from how popular they are.
- **The best match** is at the top with its picture, what it is, and Play (or Resume, or Watch). What you've watched, and your
  list and favourites, count for a little more.
- **Posters in lines** instead of rows to scroll sideways: nine on a phone's screen where there were two and a half. Films
  and series are together, each once (they were in "Top results" and again below), and one line of buttons above them:
  categories, decades and a new sort by newest or best rated open with **Filter**. Titles that don't fit get a second line.
- **On a TV the keyboard is beside the results.** It was on top of them: everything found was off the screen until it was
  closed. Six letters across, what you may be typing underneath, and Right goes to the best match.
- **Spelled by ear**: "kwite place", "ratatooey", "fone booth". Nothing at all like what's typed is no longer answered with
  whatever shares a word with it, and what's there as it's typed doesn't bring words that only look like it.
- **Words that aren't in the name**: "the office us", "dune movie", "the bear season 2 episode 3".
- **What's asked for rather than a name**: "christmas movies", "best horror", "new series", "movies", "shows like …".
- **Teams and competitions**: their games on now and in the next three days, each on the best channel that has it.
- **Not in your lists**: a title that isn't here is found on TMDB (with a key), to be told when it arrives.
- **Pages and settings** by name ("subtitles", "settings"), where the Quick launcher's button took a line of every search.
- **People**: whoever is best known first ("nolan" was Nolan North), an actor's films before the one they directed, and only
  in front when they're who's meant. A provider's whole story in the cast's place is nobody.
- **"007"** finds James Bond, and not channel 7. The same channel in HD and SD is shown once; choose Channels to see all of them.
- Recent searches keep the title that was opened, not the three letters typed for it.

## 3.1.2

From a viewer's report and the "Slow to start" ones.

- **An episode its provider refuses to send** said "The account may be in use on another device, or expired", whatever was
  the matter. The server now asks the account, and says which it is: run out, not active, in use on another device — or
  that the account works and it's this one film or episode that's probably missing or broken there.
- **"Next episode"** on the message that an episode can't be played: first when it's this one file that's missing, where
  "Try again" is no use.
- **A picture the device says it can show, and can't.** A computer whose browser says yes to 4K HEVC was given it three
  times over, in three wrappings, before it was converted: 6 to 12 seconds of waiting, with every such film. It's
  converted after the first "no" now, and that copy right away the next time. When two films of the same kind (format,
  size, 10-bit or not) have failed, a copy the device can show goes first, and such films are converted without being tried.
  What it does play stays as it was. Asked again after two weeks.
- **A film that only trickles in** from a provider that answers quickly: after 9 seconds, the next copy that works. Not
  when the viewer chose the copy.

## 3.1.1

When a video ends; and older browsers: the PlayStation 4, TVs up to about 2021.

- **Autoplay** seemed to stop after three episodes: "Are you still watching?" came up behind the "Next episode" card,
  whose countdown stood at 0, and couldn't be reached. It's in front now. And it's asked after an hour and a half of
  episodes playing by themselves, not after three: a series of seven minutes an episode stopped every twenty minutes.
  The countdown also goes on in a small window of its own, on a TV through AirPlay, or behind another window.
- **"That was the last episode" in the middle of a series.** A new catalogue, which comes several times a day, made the
  app forget the episodes of the series that was playing. They're kept now, and the server is asked before an episode is
  called the last one. When it can't be asked, that's what it says. Shuffle too.
- **A video that ends too early.** When the provider's file breaks off, the browser goes straight to the end, as if the
  rest had been played: the film was marked watched, and the next one started. Now it goes on from there, first with the
  same copy, then with another. When no copy has the rest it says so, and the place is kept.
- **"You might like"** after a film: a title without a picture was written in letters too big for its card, over the edge
  and over the name under it. On a phone on its side, the top of the card was out of reach.
- **"A new version is ready"** again and again on TVs up to about 2021, or the app opening itself anew by itself. They
  read the app's version as a number when it looks like one, "081a…" as "81a…", and took that for a newer version. This
  was so with about one version in eight, since 3.0.10.
- **Letters over each other** in titles and headings in browsers that can't use the app's font file (Chrome before 79).
  They get one file for each weight; so does the PlayStation.
- **Everything in its place in older browsers.** Many spaces between things were missing or too big there. The top menu
  ran together, Live TV's list of groups was squashed to half its height, an episode's row could be as tall as the
  screen, and Home's banner had lost its margins. The pages were compared with a new browser's, one by one.
- **Less to do for a slow device.** Settings takes two fifths less work: it laid out all seven parts to show one.
  Home is drawn fewer times while the catalogue is still coming in. The player library for browsers with Media Source
  (400 KB) is no longer fetched by those without. A film's end card and the player's menu don't blur the picture
  behind them there.

## 3.1.0

Four things crispyduck00 made in their own version of the app, brought in with their name on the work. All of them stay
out of the way until they're used, and nothing changes in how films and channels play.

- **Save to the server.** A film, an episode or a whole season can be saved in one of your media folders instead of on
  the device; the app can be closed meanwhile. One at a time, only when the provider has a connection to spare, and it
  gives way to somebody watching. *Downloads* shows the queue. Off until an admin ticks a folder in Admin → Server
  downloads, which also says who may use it (only admins, to begin with).
  - It works in folders shared from Windows or a NAS into Docker, never writes over a file that's there, and stops
    before the disk is full. "Original" keeps the picture as it is.
- **A download's list.** When a title is on more than one list, the download says which one it comes from. For a series
  it says how many of the episodes that list has.
- **A download's language.** Choose the sound's language for a film or a whole season, or an exact track of a film.
- **Movies and Series by list.** The *Source* menu shows one list, or only your own files. Only admins have it, because
  it names the lists; Admin → Playback gives it to everyone.

## 3.0.12

What the app's own error reports said, looked into one by one, and a few good ideas from people's own versions.

**Playing**
- The server stopped answering for 2 to 6 seconds every 15 minutes, day and night, on a setup with thousands of
  event channels, and again at the end of each catalogue build: everything playing through it paused. The names of
  10,000 event channels were taken apart twice each time, and 33,000 channels linked to the guide, in one go. What a
  name says is remembered now, and the rest is done in small slices.
- A film started only when its provider had said what's inside, however long that took. It's waited for 1 to 2.5
  seconds at most, and a silent provider no longer hides what is known of the other copies.
- Live channels that need converting start in about 5 seconds instead of 12 on an account that allows one connection.
- Consoles, iPhones and TVs: a film's first bytes were read to see whether the device plays it itself, which it had
  already said it doesn't. Not any more; starts are quicker, most of all with a slow provider.
- Conversions have a folder of their own for each user the server runs as, so nothing else run beside the server can
  take it. When the folder can't be used, another is chosen at once, also while running, and the log says so.
- When a film through the relay can't keep up, the log says what the provider sent and what the film needs.

**Guide and titles**
- A channel gets its own country's listings, never another channel's: "ITV +1" had ITV 1's, "ESPN+ 2" had ESPN 2's, and
  an American guide could end up on a British channel. More names find their guide channel ("BBC 1", "beIN Sport 1",
  "TF1 QHD"). Part of the idea is raphael's (rafal83).
- An episode whose picture is gone from the provider shows TMDB's (raphael's idea too).
- Two films of one name and year in your own folders are two titles when their TMDB numbers say so (crispyduck00's
  idea).

**Downloads and files**
- A download that broke off half-way, or whose conversion failed, was kept as a whole film. It's a failed download now,
  and says why.
- A file in the data folder that a shared folder won't let be read for a moment is read again. It was taken for empty.
- Half-written files left by an interrupted save are cleared a while after a start.

**Error reports**
- A provider that refuses or breaks down is one report with the titles in it, not one for each way it said no.
- A "Slow to start" report says where the seconds went.
- *Cast this video* with no device around says so in plain words.

## 3.0.11

- With ffmpeg 8 (the Docker image has it), channels that are interlaced were converted with comb lines on everything that
  moves, and HDR films with washed-out colours: ffmpeg 8 lists what it can do in another shape, and the app read an empty
  list. Converting an HDR film takes more of the processor now, as it did with ffmpeg 7 and before.
- In a container with a memory limit the server keeps to its share of it in every case.
- Tests: five that only passed with ffmpeg 6, or depended on how fast the computer is.

## 3.0.10

A night of improvements across the whole app, then checks of the result, with a real browser and a pretend provider.
Nothing here was tried on real phones, TVs or a Chromecast.

**Playing**
- A device that loses its connection says so, waits, and carries on by itself. It used to try every copy in half a
  second, give up, and file an error report.
- Channels with Dolby sound are remembered as needing conversion: later starts take about a second. A copy the provider
  refuses isn't asked for a second way when there is another one.
- Films with Dolby sound that the browser converts itself start in 2 seconds instead of 6 on a fast line, and .ts films
  can be resumed and jumped in.
- "Your connection is fine" is only said when it was measured to be; a line too slow for the picture is called that, and
  a lower quality offered where the server can convert.
- Films converted for their container only keep their AAC stereo sound as it is: a twentieth of the work, and a jump
  starts in a third of the time. Two people whose live channel is converted the same way share one conversion and one
  connection.
- The app's own work (subtitles, seek pictures, finding intros, downloads, checks) is counted against a provider's
  connections, starts only where there's room, and gives way to somebody watching.
- Subtitles inside a film come as they're read, from where you are: seconds instead of up to minutes. Lines shown at the
  same time no longer cover each other, and long ones fit a phone.
- Commentary, audio description and "signs only" tracks don't start by themselves; tracks say their language. A film
  starts in the audio language the profile chose, also where that means converting it.
- Watch party: when two people press at once, everybody ends up at the same place; a converted film catches up by
  playing a little faster instead of starting again. Films can be scrubbed on the lock screen.
- Chromecast: a second film goes to the same session, and the bar has pause, back, forward and volume.
- An error could show a film's address with the account's name and password in it. Those are taken out now.

**Finding things**
- Search understands numbers and roman numerals ("rocky four", "oceans 11"), "dr who", "xmen", words together or apart,
  and names a letter wrong; when nothing has that name, it shows what comes closest, if anything does.
- The guide scrolls with a quarter of the work, comes up fast after a long drag, and has Earlier, Later and Evening
  buttons. The channel list in the player reaches every channel, not the first 400.
- Several guides: one whose listings have run out gives way to another, and "No information" to real programmes.
- Followed teams no longer get another team's games; a game on many stations is listed once; reminders and recordings
  move when the guide moves the programme.
- "Shuffled" channels of your own draw from everything that matches (they get a new line-up once).

**Catalogue and server**
- Less memory with a big catalogue: a tenth to a quarter less in a trial with a million entries. Guides, TMDB's details
  and the lists' own items are kept packed until they're needed.
- Guides are put together in small steps: with seven big ones that held everybody up for over two seconds at a time.
- Fewer builds of the catalogue: a doubtful TMDB match, or a list that came in during a build, no longer means another.
  Films TMDB didn't know are asked about again by themselves, a few hundred a day at most.
- Titles keep their identity when a list changes its order or a copy goes, and what was watched, listed or locked stays
  with them. "Season 1 Episode 2" is an episode, not a film. "Charmed (1998)" and "Charmed (2018)" are two series when
  they come from an Xtream login; from a playlist they are still one.
- A list, or one part of an Xtream list, that suddenly comes back less than half its size keeps its copy for up to six
  hours, and says so in Admin → Lists; refreshing it by hand doesn't take the short one sooner. Lists that fail say why
  in plain words. Odd answers from providers are read as far as they can be.
- Channel checks stop when a whole provider is away, instead of marking its channels one by one.
- A folder on a disk that isn't there keeps its titles.

**Your data**
- A full disk, a stop in the middle of a write or a folder that refuses a rename no longer damages a data file and its
  spare copy both. Admin → Overview says what was damaged, what can't be saved, and when the disk is nearly full.
- What was watched, listed or locked goes along when a title's name is read better now. Should you go back to 3.0.9,
  some of it doesn't show there until 3.0.10 is installed again.
- Recordings under way go on after a restart, wait while less than 500 MB is free, and can be stopped and kept. Admin →
  DVR asks before a lower limit deletes recordings.
- Backups leave out what can be fetched again, are put back as a whole or not at all, and only nightly ones are ever
  deleted by themselves. An update cut off half-way is finished at the next start.
- Admin → Backups & updates says that the exported playlist includes locked channels and films, with a switch to leave
  them out (off until you turn it on), and has "Restart now" when an update waits for a restart.

**The app**
- Starting on a slow line with a big catalogue: the first page is about an eighth of the size on phones and computers,
  and has films and series in it everywhere; TVs began with channels only.
- After an update, a page still showing the old version finds out and loads the new one, but not during a film, a
  message or a dialog.
- TVs: what has the focus stays in view and is kept when you come back; TVs without modern layout get the same pages.
- Phones: buttons that were off the screen or too small, dialogs above the keyboard, pages clear of the notch; readable
  colours in every look; a start without a connection opens the saved app and its downloads after a few seconds.
- Children's profiles: the wishlist's search shows only titles for families and children.
- Many pages tidied: dates and sizes in your language, "Try again" where something didn't load, clearer empty pages.

**Everything else**
- Other apps with an Xtream login: sign-ins that were refused, wrong addresses and changing channel numbers are fixed;
  their lists are sent compressed, a tenth of the size. The tuner can keep to a profile's screen time (off by default).
- Jellyfin no longer signs out whoever is watching at each refresh; services that ask to wait are waited for.
- Signing in and PINs no longer hold the others up. Wrong passwords for other apps are counted per address and login
  name: one app left with an old password no longer locks out the others.
- A server that can't start says why. In a container with a memory limit it keeps to 60% of it, unless MAX_MEMORY_MB
  says otherwise.
- The relay is still version 9: nothing to update.

## 3.0.9

A long round of bug fixes and speed-ups: a household's own log and statistics gone through, the app used in a real
browser against a pretend provider that refuses, hangs up and drops out, and over two hundred fixes from there.

**Starting and playing**
- A channel that keeps dropping really gets all its reconnects, then every other way of playing it in turn (3.0.8 only
  fixed the first). A provider that stumbles as a stream is asked for, with no other copy to go to, is asked once more.
- PlayStation and TVs with their own player: likely the causes of "It didn't start in time". A 4K HEVC copy that has to
  be re-encoded no longer goes before a 1080p one that doesn't; the first list has the three pieces such players wait
  for; re-encoded films start far sooner; raw MPEG-TS isn't tried where it can't play.
- Converted channels start 2 to 3 seconds sooner, films from the relay's copy too. Changing channel stops what was being
  got ready at once, so the next one isn't refused on an account with one connection.
- Holding channel up or down starts only the channel it stops on; channel numbers above 9999 can be typed.
- A quality picked in the player (720p or less) is what's played on the next title too, straight away, and channels show
  it in their menu, to change or undo.
- A film resumed or jumped in as a converted copy has its sound from the start; skipping several times adds up; a copy,
  quality or sound track picked while it loads doesn't start it at 0:00; "Choose a source" on a film's page is kept to.
- When a copy fails, the next one keeps the sound and subtitle language, not the track number. Subtitles fetched online
  are in time after a resume, lined up with the copy being watched, and old Russian, Greek, Polish… files are readable.
- Multiview: a tile whose stream ends or goes quiet starts again, and Dolby or HEVC channels are converted.
- Watch party: joining is in time, a break in the connection is caught up with, and jumping doesn't pause everyone.
  Casting: closing the player, or a long pause, no longer ends a converted film.
- Catch-up: programmes start where they should, and one that breaks off carries on. The stream relay being away for a
  few minutes no longer ends a channel.
- The sound track and subtitles chosen in one episode are kept, by language, in the next. A film paused while the server
  restarted waits for Play. A stream that keeps stopping offers a smaller picture.
- A computer's Chrome, Edge or Firefox no longer changes to the browser's own HLS player after one slow start.
- Since 3.0.8, a failed piece of video passed along by the server wasn't asked for again. It is.

**Catalogue and server**
- A refreshed list makes again only that list's part of the catalogue: with a million entries, 10 to 13 s of work instead
  of about 40, at most 1.5 GB instead of 2.4, and nobody kept waiting meanwhile. Nothing new in it: nothing is built.
- Devices no longer load the whole catalogue again for nothing: every 15 minutes for sports events that were over, after
  each build for titles TMDB doesn't know, every night for "My channels", or when someone had opened a film's page.
- Jobs after a build (sports index, people, categories, TMDB) take a fraction of the time and let requests through.
- Titles called like a tag or a year keep their names ("IT", "US", "1923", "(500) Days of Summer"); a "+1" channel isn't
  a backup copy of the channel itself; a series and its remake are two; "1x03" and "S01E01E02" are episodes. What was
  watched, listed, locked or set to record follows.
- A list whose films, series or channels come back empty for once keeps them for a few hours.
- Channels numbered by the app keep their numbers when a list changes.
- Files that never stop changing are written regularly, big backups can be restored, and a restore can't be overwritten
  by a save still under way.

**The app**
- After a restart the site answers in a few seconds: it no longer waits for TMDB's saved details. A page left open over
  an update gets the new app by itself (from this version on).
- The first visit and each update download less than half as much. The guide, search, sorting and TV arrow keys are
  quicker with a big catalogue.
- Back goes to where you were, far down a list too, and a TV's remote keeps its place. A new catalogue no longer
  interrupts typing, closes menus or jumps the page.
- After a lost connection or a server restart, messages, lists, settings and places reached elsewhere arrive without a
  reload; pages that couldn't load do so by themselves; "Play on the TV" finds the TV again; what couldn't be saved is
  kept and sent, or said.
- Two tabs of one browser no longer mix up their profiles.

**Everything else**
- Parental locks, bedtime and blocked channels hold in more places: after lists are reordered, for other apps' logins,
  recordings and new-episode alerts, and in "Something for several of you".
- Recordings: one after another on a provider with one connection both start on time (the first one's extra minutes give
  way); one that couldn't be finished because the disk was full is, once there's room.
- Reminders move with the game, removed ones stay removed, and events are in the right time zone and over midnight.
- Finding intros reads the provider being watched, only with connections to spare. Channel checks don't count the
  house's own internet being down against the channels.
- The relay is version 9 (Admin → Stream relay → Update the relay): it lets go of silent providers at once and handles
  accounts with one connection better. Version 8 goes on working.

## 3.0.8

Every error report so far gone through again, with each fix checked against today's code. Most held; these had only been
covered over, or never got to the cause.

- Behind a proxy such as Cloudflare, a provider refusing a stream was taken for the server being down: the proxy puts
  its own error page in place of the server's answer (any 502 or 504), so the app said "Waiting for the server…" and
  asked for the same dead copy again for minutes. The server's reason now gets through, and the next copy is tried.
- A live channel that drops now gets all four of its reconnects. One that failed ended in an error straight away. When
  they run out and there is no other copy, every other way of playing it is tried once first. Films the same, from
  where they were.
- Some titles were looked up on TMDB again after every build of the catalogue, and the catalogue built again for them:
  a mark that they had been looked up already was lost on the way. This kept the server busy for nothing.
- Loading the catalogue on a TV or phone that keeps no copy of it: a dropped connection is asked again, instead of
  "Failed to fetch" and back to "Who's watching?".
- "The server was busy" reports now say how much the server itself was working in that time, so a computer or disk that
  was held up can be told from a job of the server's own. "It didn't start in time" reports say what had arrived.
- After a restart, the log no longer repeats old "relay couldn't keep up" moments as if they had just happened.

## 3.0.7

A large round of bug fixes and speed-ups across the whole app.

**Playing**
- A backup copy of a film now starts where you were, not at the beginning; "Try again" no longer starts a new film at
  the previous film's position; a copy picked in the Source menu keeps the other copies in the right order.
- One broken stream reporting twice no longer cancels its reconnect; the sleep timer puts the volume back when it's
  turned off during its fade; the subtitle menu no longer lists the previous copy's tracks.
- The controls redraw far less often while playing (much lighter on slow TVs).
- Seek-bar previews share one job per picture, stop when the pointer moves on and are limited per provider, so they
  no longer use up the connections the film needs; their cache folder is kept under a size.
- Closing the player leaves picture-in-picture and the lock-screen controls; multiview tiles that the browser plays
  itself reconnect, a cancelled channel change stays counted, and tile buttons act on the right tile after "Replace".
- The preferred audio and subtitle language is picked when tracks use three-letter codes ("ger", "fre"); turning
  subtitles off survives a reconnect; a stream with no sound in MKV stops being offered as MKV.
- Playlist files play on TVs and PlayStations whose own player sends no cookie, and cast to a Chromecast; multiview on
  those TVs uses signed addresses too.
- Casting a catch-up programme casts that programme, not the live channel, from the right point; the phone remote's
  seek follows the watch party, and a refused remote request can be asked again.
- A watch party no longer keeps a forgotten TV from asking "Are you still watching?"; offline downloads are no longer
  deleted while still playing; saved files keep their real extension.

**Server and speed**
- Fewer and shorter busy spells: big answers (guide, playlist and guide exports, player libraries) are compressed off
  the main thread; exports are built in slices and kept for a minute; catalogue building and its snapshot are done in
  smaller steps; profile filters are built once per kind of profile; saving large files (profiles, error reports,
  TMDB details) happens in the background; recommendations, "More like this", search keywords, "On later",
  collections and continue-watching do far less work.
- Cancelled downloads and conversions stop ffmpeg and free the provider connection at once; zapping is no longer
  reported as a server error; a malformed range request no longer errors.
- "On later" covers the soonest programmes of all channels (it stopped at the first few hundred).
- Catalogue builds are about a third faster with identical results; start-up, channel filters, the idle screen and
  search rows on TVs do less repeated work; a bulk hide of many channels takes milliseconds instead of seconds.
- Xtream accounts that fall back to their playlist export download it once per refresh, not twice; a portal refresh
  shares the playing sign-in instead of cancelling it; an empty portal answer no longer makes the list unplayable.
- The stream relay no longer hangs requests when a viewer leaves, never saves the wrong part of a film, and follows
  inline playlist keys; party streams count as one connection for the whole broadcast and reopen a stalled one.
- Restart-when-idle waits for tuner streams to other apps; ffmpeg conversions that die part-way fail instead of
  saving a cut-off file; a reaped slow-starting session and empty playlists no longer reach the player.

**Security**
- The browser helper only switches itself on for the app's own address (any site could before).
- The HDHomeRun tuner refuses requests forwarded from outside the local network (behind a reverse proxy or tunnel).
- A TV signed in from a phone keeps the PIN only as long as the phone did; approving codes is rate-limited.
- Media-folder files and artwork follow the profile's limits; guests can't change a series' episode order.
- The stream proxy never serves a page type from the app's address; the picture proxy refuses redirects into the local
  network; sign-in failures are counted before checking (no burst past the limit) and the Xtream check no longer
  freezes the server.
- Locked and hidden titles stay out of custom channels' "on now" and their shared guide, portal episodes and cast
  links; a "playback stopped" webhook no longer reveals hidden viewing; a code approved on one phone can't be
  approved again from another; an admin PIN change also stops the old PIN from adding profiles.
- Filling the failed-login list no longer lifts every lockout (tuner, API keys); the export key can't fetch private
  recordings; settings and progress keys like "__proto__" are ignored.

**Data and correctness**
- Progress from a device that was offline no longer overwrites newer progress made elsewhere.
- A setting changed just before switching profile or closing the page is saved to the right profile.
- After switching profile you land on Home, not the previous person's page; "Sent to you" and screen-time requests
  don't carry over; the taste picker isn't marked done on an empty catalogue and stays closed after ×.
- Edits to a custom channel while it's building are kept; new channels get a free number; Schedules Direct guides and
  accounts no longer wipe or sign each other out; a failed TMDB season is fetched again after an hour; MDBList and
  TMDB failures pause requests instead of waiting on every page.
- Subtitles: styled .ass files, UTF-16 files and lines of spaces work; times are never written as ":60"; the same
  track or file is fetched once; the subtitle cache is kept under 2 GB.
- Watch parties hand over the host when the host drops off; deleted profiles' files don't come back.
- Search finds "s1e2", "1x02" and "s2" style episode codes; recommendations no longer pick a same-named film.
- Search and team names match letters like ø, ß, æ and ł ("soren" finds Søren); guide search ignores accents.
- Episodes without a number are no longer merged into one; a cinema recording swapped for a proper copy really plays
  the proper copy; durations sent in minutes are read as minutes; "Rated R" style ratings are understood.
- Recordings: a deleted, watched series episode isn't recorded again from a repeat; deleting a rule stops episodes
  waiting for a connection; "Record this" during the previous show's padding records the new show; a skipped airing
  moved by the guide stays skipped.
- Guide times exported to other apps (Xtream, HDHomeRun) include the channel's time shift; Xtream streams use the
  stream relay when the list does; channel names after a country prefix ("IL: KAN") get the right language.
- Weekly charts and the "Your week" bars no longer repeat or skip a day around a clock change; event start times
  read just after midnight stay on now; zip files from macOS, ZIP64 archives and damaged zips are handled.

**Other**
- Docker: the healthcheck works with https and a --port; the relay file is in the image; SIGHUP saves before
  stopping; `--set-password` refuses while the server runs; Podman is recognised. Admin hides the zip update where
  the program folder can't be written.
- TV: holding OK on Search no longer clicks into the launcher; light themes show what's selected; the Android, Samsung
  and LG apps handle a restored screen and an address pasted with #/home.
- Translation: messages that joined a name to text are now one text each; French is complete.
- Offline: the app no longer opens on a stale sign-in page, and a catalogue shown from the device's copy is replaced
  once the server is back; a long press on a phone no longer swallows the next tap.
- Tests: seven tests that could fail at random (or every year on 1–3 January) are fixed; npm test runs one file at a
  time, as in CI.

## 3.0.6

- **The player's controls hide again once something starts.** When a film or episode took more than a few seconds
  to start, the controls shown while it started stayed on screen until the mouse moved. They now go a few seconds
  after it starts playing, and again a few seconds after it plays on from a pause or after a menu is closed.
- **A busy spell says which requests came in just before it.** Admin → Error reports now shows, with each "The server
  was busy" report, the requests that arrived just before (and how long each took), the memory in use and how much of
  the spell was spent cleaning up memory, so what holds the server up can be found.
- **A browser extension's failed request is no longer reported as the app's error.** Some extensions wrap the page's
  requests and leave their own copy of a failure unhandled; those are now left out of error reports.

## 3.0.5

- **The app in other languages, and all of it in French** (thanks to rafal83, #8). Each device uses its browser's
  language, or the one chosen in Settings → This device; English is unchanged. A language is one file in `web/lang`,
  and anything it doesn't have yet is shown in English. docs/translating.md says how to add one.
- **A translation left behind no longer fails the tests.** When an English text is reworded or removed, its old
  translation is now reported (the tests' output and `node tools/i18n-check.js`) instead of failing the build.
- **The README says how to add a language.**

## 3.0.4

From the household's error reports (Admin → Error reports):

- **A conversion that ended no longer leaves the player stuck for minutes.** When the server's conversion of a film or
  episode had ended (it was stopped elsewhere, or the server restarted), the player went on asking for its pieces,
  each answered "Gone", for two minutes or more before it gave up. It now notices at the first such answer, or at the
  next keep-alive (every 15 seconds), and picks the stream up again where it was.
- **Conversions write their pieces on the container's own disk** in Docker, not in the data folder. The data folder is
  often a folder of the computer shared into the container (Docker Desktop on Windows and macOS), where each file
  operation takes a millisecond or more, about a hundred times longer. A few conversions writing there slowed down
  everything else the server read and wrote, which matched the "server was busy" spells that happened while
  conversions were playing. CONVERT_TMP chooses another folder. Outside Docker nothing changes.
- **"The server was busy" reports say how much of the time was memory clean-up** (garbage collection, which pauses
  everything while it goes through a large catalogue), so a spell with no job under way can be told apart from one
  some code caused.
- **Clearer messages when a stream stops.** A channel that had been playing and then dropped (an event channel going
  off the air, say), or one the stream relay couldn't get, said "The provider doesn't allow direct playback in a
  browser", which wasn't the reason. They now say the stream stopped and couldn't be picked up again, or that the
  relay couldn't get it.
- **The Cast button's device list loads its fonts.** The page's security rules refused Google's fonts, which Chrome's
  Cast dialog uses, and each refusal was reported as an error.
- **A test that sometimes failed on GitHub** (the stream relay as a proxy) no longer does. It could pick a network
  port that another test took at the same moment. It now checks that the relay really listens there, and picks
  another port if not. 3.0.3 itself was fine.

## 3.0.3

- **The admin profile sees adult (18+) groups, and can turn them off for itself.** Every profile, the admin's
  included, started with them off, but the admin's profile had no setting for it, so they stayed hidden there with no
  way to change it (contributed by xoriin, pull request #7). The admin now sees them by default, as *No limits* says.
  Admin → Profiles → the admin → *What you see* → *Show adult (18+) groups* turns them off on the admin's profile only.
  It's saved straight away, and the row then says "No limits, except adult (18+) groups". *Leave out adult (18+)
  content for everyone* (Admin → Languages & content) still hides them from every profile, the admin's too. When the
  admin role moves to another profile, both profiles go on seeing what they saw before.

## 3.0.2

- **Guide reminders stay dismissed.** A reminder came back every time the page reloaded while its programme was on,
  whether it was dismissed or Watch was pressed, and one set to switch channel switched again. Phones reload often:
  Android drops a page in the background, and the app reloads when the server answers again or a new version is out.
  Each device now remembers which reminders it has shown. A reminder only shows in the first 10 minutes of its
  programme, not for one that began long ago, and several starting together share one message with a *TV guide*
  button instead of stacking up over the page. (GitHub issue #2)
- **Admin → TV guides and Playback line up and stay still** (contributed by xoriin, pull requests #4 and #5):
  - *Find guides and logos* sits with the other buttons, and the three number boxes are level.
  - On Playback, the route cards and switches show their whole explanation instead of growing when pointed at, which
    made the page below jump.
- **Ready-made Home rows from MDBList**, one press each, with an MDBList key: *Add a row from a list* (at the
  bottom of Home) now starts with Trending, Popular, Most watched this week, Most watched, Most anticipated, Top on
  streaming (JustWatch's charts) and IMDb's most popular, each for films or for series. MDBList keeps them up to
  date, and the server fetches each again every day (one request a row). A row shows the titles that are here, and
  *See the whole list* shows what isn't.

## 3.0.1

- **Ratings for the whole library work on a free MDBList key.** They were asked for 200 titles at a time from
  MDBList's ratings endpoint, which takes only 10 at a time on a free key and answered "HTTP 400" (Admin →
  Recommendations showed it). They're now asked for with MDBList's batch look-up: 200 titles a request, with every
  rating of each, so a big library needs a few hundred requests in all, and half as many as before. The admin page
  also shows MDBList's own explanation when it refuses something.
- **Letterboxd's rating is out of 5**, as on Letterboxd. MDBList sends it out of 10, and it showed as "9.2".

## 3.0.0

- **Building the catalogue takes about 600 MB less memory at its peak.** Each provider's raw entries (here 1.3 million,
  about 760 MB in all) were kept until the whole catalogue was built, so every list was in memory at once; now each
  list's go as soon as the catalogue has read them in, and only the one being read is in memory. Nothing else changes:
  they're read again from the saved copy for the next build, and a build within a few minutes of another (an admin
  trying out settings) still keeps them, so that one doesn't read them all again.
- **Home's banner plays the trailer.** A few seconds after Home opens, the featured title's trailer plays behind its
  name, without sound, and the speaker button beside My List turns it up. Nothing shows until it's actually playing, so
  a trailer that can't be shown leaves the picture as it was. It pauses when you scroll down to the rows and stops when
  you leave Home or play something. It's off on phones, TVs and slow devices, and with Reduce motion or Data saver,
  unless it's turned on in Settings → Look → *Trailer in Home's banner*. Turning trailers off for everyone (Admin →
  Playback → What's switched on) turns this off too.
- **An idle screen on TVs.** When nothing has been pressed for 10 minutes and nothing is playing, big pictures of the
  household's popular titles fill the screen one after another, drifting slowly, with each one's name and the time.
  It's easier on a TV than the same still page, and spares an OLED screen. Any button brings the page back, and OK
  opens the title on screen. Settings → Look → *Idle screen* sets it to never, or after 5 to 30 minutes on any device.
- **Ratings from IMDb, Rotten Tomatoes, Metacritic and Letterboxd**, with a free MDBList key (Admin →
  Recommendations → *Ratings from more places*):
  - **Title pages** show each site's rating as a badge under the genres: IMDb with how many people rated it, Rotten
    Tomatoes fresh or rotten, the audience score, Metacritic and Letterboxd. A badge opens that site's page for the
    title, except on a TV or a kids profile.
  - **Movies and Series sort by IMDb rating and Rotten Tomatoes.** Twice a day the server asks for the library's
    ratings, 200 titles a request, those not asked about in three weeks first.
  - **The daily limit is kept to.** The free key allows about 1000 requests a day. The server keeps to 950, and the
    library to 570 of them, so title pages and lists always have some left. If MDBList says the limit is reached, it
    waits until the next day. A key that may not ask in bulk still shows ratings on title pages.
  - **An MDBList list can be a Home row** (*Add a row from a list* at the bottom of Home: paste the list's address from mdblist.com), like
    the TMDB lists before. "External" lists only their owner can read are refused with a message saying so.
- **A Chapters menu in the player.** A film or episode whose file has chapters gets *Chapters* under Playback in the
  player's settings: each chapter's name and when it starts, the one playing ticked, a press to jump there. The seek
  bar shows a notch where each chapter starts. The chapters are read with the file's tracks, so nothing more is asked
  of the provider. On an account that allows one connection, what the server read when the title's page was opened
  (its head start) is used too, so tracks and chapters are known there as well.
- **The next episode starts at once through the stream relay.** In an episode's last minute and a half, or on its end
  card if the credits were skipped, the relay starts fetching the next episode onto its disk, so autoplay finds its
  beginning there. The relay shares each account's connections itself and only starts when one is free, which is
  usually the case by then because the episode playing is all on its disk. This also works on accounts that allow one
  connection, and on servers without ffmpeg.
- **Settings that weren't kept are now**: *Moving background*, the player's *time it ends* and *Fetch subtitles
  automatically* only lasted until the page was reloaded (the server dropped them). They're saved with the profile
  now, like the rest.
- **The same few words in another order are another title**: a match or a correction no longer takes "Day Zero" for
  "Zero Day" (names of up to three words; longer ones are rarely reordered).

## 2.9.8

- **TMDB corrections are no longer undone minutes after they're made.** The background check corrects a match from
  what a film's copies say (their lengths and TMDB numbers, most of them, since 2.9.5), but its next pass still judged
  corrections by an older rule — one copy's length, a title with several copies — and undid about half of them ten
  minutes later: "Cracked" moved to the other "Cracked" and back, each time with another build of the catalogue. New
  corrections are now left as made, and those undone this way since 2.9.5 are made again, once (not one someone has
  picked a match for meanwhile).

## 2.9.7

- **Fewer films showing another film's poster and plot.** One provider lists many films under a cut-down name with no
  year ("Men", "The Order", "The Squad", "Maverick"), and searching TMDB for such a name had matched it to a
  better-known film whose title has it in it ("12 Angry Men", "Harry Potter and the Order of the Phoenix", "The Suicide
  Squad", "Top Gun: Maverick") — about 500 titles. A search now takes the one called exactly that name first, even if
  it's newer than the list says it had it (with none called that, the longer title still: "The Fellowship of the
  Ring"), and such matches made before are looked up again, once.
- **More titles found on TMDB.** A name that finds nothing is searched again the other ways the provider may have
  written it — without notes about the copy, each of two names ("Vampire Carnival, Crave"), without a series number or
  collection in front ("JAMES BOND 05 You Only Live Twice") — and only a title that is clearly that name is taken.
  Titles not found before are tried once more this way.
- **Notes about the copy come off names**, so titles read cleanly whether or not TMDB has them: "- With English
  Subtitles", "Chinese-English Subs", "Subs)", "(PHILIPPINES ENG-SUB)", "-PREHD", "HDRIP", "-CAM-RGB" (marked as a
  cinema recording), "LQ", "(James_Bond)", "-AUDIO]", "(+18)". A title renamed this way keeps what's saved for it
  (progress, lists). About 690 series and 35 films that were only apart because of such a note are now one.
- **A film named only by its country, in a category in that country's other language, is in that language**: "CA -
  Aline (2020)" in "|FR| QUEBEC FILMS" is French, not English ("CA" was read as Canada, so English). Quebec's films and
  series were labelled English and shown to English-only profiles; they now go by the household's languages like any
  other French title (here: about 1,000 copies left out for a household that watches in English only). (Channels are
  as before: their country prefix still decides.)
- **The copy-length check looks first at films that may be another title's copy under another name**, and the
  catalogue is built again once it has, so they're put together within hours instead of over a day or more.
- **A fight night's main card is the event**: "UFC 334: Gane vs. Hokit (Main Card)" and "UFC 334: Gane vs. Hokit" are
  one; the prelims stay apart, and so do numbered parts ("Main Card - Part 1", "Part 2"…).
- **One series despite one provider's wrong TMDB number**: two series of exactly the same name and first year are one
  when TMDB's sure matches don't say otherwise ("Cunk on Earth" 2022). And two titles with years of their own that TMDB
  matched by their names to different entries are no longer put together by their name: "Ghost" 1990 and 2020, "Ranma
  ½" 1989 and 2024, "Abducted" 2018 and 2021 were one title before (a year apart, or a copy dated a year off, joined
  them). About 30 such titles are apart again, and parts of a film in parts ("Marco Polo PT1", "PT2") too.

## 2.9.6

- **A profile's languages decide every copy it's offered, not only which titles it sees.** A household with one
  language has multi-language and unlabelled copies put in with its titles as backups ("Night at the Museum 4K
  [MULTI-SUB]" in with the English film) — and every profile that could see the title was offered all of them: a 4K
  copy with French sound played first for a profile set to English only, and unlabelled copies showed for profiles that
  hide titles whose language isn't known. Each copy now keeps its own language through the catalogue's merging, and a
  profile is only offered the copies in its languages: by what the provider says the sound is when it says, otherwise
  by the copy's own label, judged as titles are (multi-language counts as unknown). The others aren't in "Choose a
  source", aren't played or tried when one fails, and are refused if asked for. Profiles that watch in every language
  see no change; a profile with no languages of its own goes by the admin's defaults, as for titles.
- **Fewer films and series listed twice.** A build of the catalogue from this household's lists, before and after:
  about 680 fewer duplicate films and 20 fewer duplicate series, each now one title with the others as its sources.
  - *One TMDB entry, names with "Live", "Part", "vs" or "Season" in them.* Two copies that are surely the same TMDB
    entry were kept apart whenever their names differed and one had such a word ("You Only Live Twice" /
    "… (James_Bond)", "Open Season" / "Open Season 1", "A Quiet Place Part II" / "A Quiet Place 2") — a guard meant for
    a fight night's prelims and main card. Now only different pieces stay apart: prelims, early prelims, main card,
    countdown, weigh-ins, press conferences, highlights and the like, parts with different numbers ("Part One" / "Part
    Two"), and shows on different dates or weeks.
  - *More of the ways a provider writes a film's name are seen as TMDB's title* (so the copy's match is sure, and it
    shows TMDB's name): a series number or collection name in front ("JAMES BOND 05 You Only Live Twice", "The Matrix 2
    Reloaded", "Rambo 1 First Blood"), a name given two ways ("Vampire Carnival, Crave", "Le Trou, The Hole"), words in
    another script after it ("River Of Ghosts رودخانه ارواح"), notes about the copy ("- With English Subtitles", "Subs)",
    "-PREHD", "-CAM-RGB", "LQ"), and "Part II", "Pt2", "II" and "2" as one number. "Part One" against "Part Two" is now
    two numbers, not two names that are mostly the same: such a pair was taken for one film before.
  - *Names that only look different.* "Rocky V" / "Rocky 5", "Kıskanmak" / "Kiskanmak" and "Kiralık Aşk" / "Kiralik
    Ask" (letters accents can't be taken off), "The Nun II" / "The Nun 2 راهبه" are one title, by the same rules as
    before (the same year, or one copy without one); so is a show whose date two providers write differently ("WWE RAW
    2024.08.12" / "… 2024-08-12"), when the name says which one it is.
  - *A copy whose own facts say which film it is.* A film matched by searching its name, under a name that isn't
    TMDB's ("Black Box (Flight 298)", "Harry Potter et l'Ordre du Phénix", "Hard Matter" for "Kill Code"), joins the
    title that surely is that entry when the provider's details for one of its copies give that TMDB number and the
    file runs as long as the film (from the copy-length check's answers already saved: nothing more is asked). It never
    names the title, and a copy whose number differs ("… Reopened 2" against "… Reopened 1") stays apart. More are
    found as the copy-length check goes on.

## 2.9.5

- **Choose a film's source, and see what each one is.** A film on several providers has "N sources · up to 4K" under
  Play; it opens every copy, best first: how big its picture is (4K, 1080p, 720p, SD — from the provider's own scan of
  the file), a red CAM, TS, TC or Screener for copies filmed in a cinema, HDR, the video codec, 5.1 or stereo, the
  sound's language, and how long it runs — or "likely another film", "a clip", "8 min shorter (another cut?)". The one
  that plays first is marked; choosing another plays it from where you were. The player's Source menu says the same
  ("1080p · Provider A", "CAM · Provider B") instead of "Backup 2" and the provider's address.
- **Cinema recordings play last, the bigger picture first.** A copy filmed in a cinema goes after every proper copy
  (only the main copy's name was looked at before; now every copy's, and its provider's name for it). Among copies
  otherwise alike, 4K before 1080p before 720p.
- **A copied running time no longer passes for the file's length.** Two providers send TMDB's running time where the
  file's length goes for over half their films, so every such copy "ran as long as the film", whichever film it was. A
  length of whole minutes that is exactly TMDB's time now counts as not known, and the length the provider measured
  from the video stream comes first when it gives one (one provider's other figure is minutes off for 6% of films).
- **The director counts in checking matches.** Providers give a film's director for 94–100% of their films (the cast
  is missing for a third on some): a copy whose director is TMDB's counts for the match, and one whose isn't, against
  it. When the cast can't tell and the length doesn't say it's right, a different director is reason enough to look
  for the entry of that name whose director it is (Corrected matches: "the director is another one").
- **A year from the name.** A provider that gives no release date ("A Biltmore Christmas (2023)") has its year read
  from the name.

## 2.9.4

- **Admin's sections on a phone, one per row.** The "Admin sections" sheet ran the sections together as underlined
  words ("OverviewStatisticsError reportsChannel health"): their look was only made for the wide-screen sidebar. Now
  each is a row big enough to tap, under its group's heading, with the one you're on marked.

## 2.9.3

Checking 2.9.2 on the server it was made for.

- **"Back up now" no longer shows an error page through Cloudflare.** A backup takes a few minutes, and Cloudflare (or
  another proxy in front of the server) gives up on an answer after 100 seconds: the button showed its "524: A timeout
  occurred" page while the backup went on being made. It now answers within 20 seconds either way — made, or still
  being made, which the list shows ("being made…") until it's there.
- **The copy-length check asks every provider at once: about a day instead of four and a half.** It asked one copy
  every 4 seconds between all the providers — 85,000 copies over 7 lists, about 107 hours. Each provider (by its
  address, so two accounts with the same provider count as one) is now asked at that same pace by itself, all at the
  same time: no provider gets more requests than before. Admin → Recommendations → Corrected matches → "Ask every
  provider at once" (on); off goes back to one after another. Copies already looked up are kept, so a restart only
  loses the copy it was on.
- **The copy-length check no longer holds the server up.** Whether each copy of a film was looked up already is read
  from a small file of its own, slow on a Windows folder shared into Docker, and it went through 256 films between
  breaths: 3 to 6 seconds with no answer, three times in a minute, every time it started (the log: "busy for 5.8 s —
  while looking up copies’ lengths"). It takes a breath every 20 ms now.

## 2.9.2

What a night of going round the site found: what was slow, what was odd, and what didn't show.

- **The nightly backup no longer stops the server — and works again.** It read every file into one string and
  compressed it in one go: about 300 MB here, so the server answered nothing for 10 seconds or more at 3 AM every night
  (the log has "busy for 9.5 s", "10.5 s", "11.0 s" at that time). 2.9.1's people's pages (data/people, 280 MB) made
  that one string too big to make at all, so it failed — and tried again, the same way, every 15 minutes. It's now
  written as it goes, a file at a time, without holding the server up, and leaves out people's pages (they're
  fetched and worked out again by themselves). The backup file is the same as before.
- **The server no longer stops answering for minutes every half hour.** While every film's copies are looked up
  (Admin → Recommendations → Corrected matches), the check of all 75,000 titles ran again after every 500 lookups —
  about every half hour, all day — and for the three minutes it took the server answered nothing for 2.5 to 5.5
  seconds at a time: pages hung, the guide stalled, streams waited. It reads each film's copies' details, one file per
  copy from the data folder, and only paused every 300 titles. Now it pauses every 20 milliseconds, keeps those
  details in memory a while, and after the lookups checks only the films whose lengths just came in (every title
  still every six hours, and when Check now is pressed). The same for the check of copies that are another film, and
  for working out each profile's recommendations after the catalogue changes (a quarter of a second a profile).
- **Refreshing an Xtream list is done beside the server.** Reading a provider's answers — hundreds of megabytes of
  JSON, 300,000 entries for the biggest list here — and turning them into entries ran on the server's only thread,
  twice a day per list. It runs on a thread of its own now (as reading the saved copies at start-up already did), and
  the server only takes the entries in, a slice at a time. If that thread can't be had, it's done as before.
- **The server starts sooner.** Every start read all of TMDB's episode details — 170 MB, 676,000 episodes — before
  answering (part of the 35 to 48 seconds a restart takes here). Each series' details are read the first time it's
  opened now.
- **Admin → Errors shows when the server was busy** for more than 2 seconds without answering, and what was running
  then (a list being refreshed, the catalogue being put together, the matches check…) — not only in the server's log
  (Docker's copy of it showed nothing after 24 November here).
- **Channel health is saved without holding the server up.** Its 4 MB file was written, and copied to its .bak, every
  20 seconds or so while anything played — in one go, which on a Windows folder shared into Docker stops everything
  else for as long as it takes. It's written in the background now, like the other big files.
- **Opening a person's page no longer holds the whole server up.** Each film on the page counted the server's quarter
  of a million TMDB matches again, to see whether they had changed: 6 to 10 seconds a page, during which nobody's
  pages or streams were answered. Counted at most every 20 seconds now, and the page looks its films up in one go.
- **Admin answers at once.** Every page of Admin counted the titles with TMDB details the slow way (a fifth of a
  second each time); Admin → Recommendations counted every episode on each look. Both are kept for a few seconds now.
- **Channel logos on the https address.** Browsers don't show pictures from plain-http addresses on an https page,
  and three channel logos in four are on one: outside the house most channels showed their initials. Those pictures
  now come through the server — only pictures the lists themselves name, each fetched once and kept for 30 days in
  data/cache/img.
- **Settings opens at once.** "When the app opens → A channel I choose" listed every channel in a drop-down —
  33,000 of them, 2 MB of the page and 35,000 elements, drawn each time Settings opened (a fifth of a second on a
  computer, seconds on a TV). It lists the chosen one, favourites and recent channels now, and "Another channel…"
  opens a search of them all.
- **A lighter guide download.** The now-and-next guide every device loads at the start and every 20 minutes carried a
  description for every programme of the last 3 and the next 8 hours: 6.5 of its 10.8 MB. Only what's on and the next
  three hours have one now (the guide and a channel's page fetch their own). It's also compressed without holding the
  server up, and several devices asking at once get the same one.
- **Searching the TV listings is quicker** and doesn't hold the server up (half a second a search): each guide
  channel's listings are looked through once, however many channels share them.
- **Big answers are compressed** for devices that take it (the coming-up list was 206 KB, Admin's statistics 324 KB).
- **A copy the provider refuses isn't converted twice.** When the provider answered the server's repackaging with an
  error (403, 404, 5xx, or a 4xx ffmpeg only names as "4XX"), the full conversion asked it again for the same thing;
  now the next copy is tried at once. ffmpeg's "Server returned 4XX Client Error, but not one of 40{0,1,3,4}" says
  "The provider refused this stream (4xx)" instead.
- **A channel whose sound this browser can't play goes straight to the server's conversion** the next time on that
  device (for two weeks), instead of finding out again first (1.5 to 3.5 s on each start: PBS in a browser without
  AC-3).
- **Corrected matches: one row for the same film's copies.** Six copies of "Air Strike" moved together were six
  identical rows; now "6 copies that run 1 h 37 min are…", with one Undo for all of them.
- **A film's page on a computer or TV shows two rows of "More like this"**, not 80 posters 3,600 pixels tall above the
  cast and the details; More shows the rest.
- **The tab's name follows the page.** After a person's page every page kept that person's name.
- **No stray dot at the end of a line** in the facts under a title — the banner, a title's page, a person's page — when
  a phone wraps them.
- **"Sports on now" and the other on-now rows leave out what's off the air** ("SIGN OFF", paid programming).
- **Home doesn't show the same channels three times.** "Right now", "On now" and "Your channels" all started with your
  favourites and recent channels; "On now" and "Your channels" leave out the ones "Right now" shows.
- **Event channels at the right time, with clean names.** Names like "US (ESPN+ 407) | Monroe (NY) vs. Niagara (Monroe (NY)
  vs. Niagara) (2026-11-29 13:00:05)" were read in the provider's own time zone (its panel's: Amsterdam, Casablanca,
  UTC), so games showed hours early in the guide, On later and Sports; the zone is now learnt from the names that give
  both a time with its zone and the stamp ("1:00PM ET (2026-11-28 13:01:35)"), per country (US, AU…). The admin's
  "Time zone of event channels' times" still comes first. Names with the channel in brackets ("US (ESPN+ 407) | …",
  "(FLSP 113) | …") now get listings too (about 1,100 more channels), and the short form repeated in brackets, a date
  written twice, the underscores ("Monroe_New Rochelle", "Liberty_ MO") and bullets between matches no longer garble the
  title ("NY · vs. Niagara · Monroe · NY · vs. Niagara").
- **The same 81 titles are no longer looked up on TMDB after every catalogue build.** A title whose provider gives a
  wrong TMDB number lost its "looked up again once" mark when the name was searched instead, so the answer was doubted
  after the next build, dropped and found again — and the catalogue was built again for it each time (up to the limit
  of four builds in six hours), with every device loading the whole catalogue again after each.
- **Devices keep their copy of the catalogue while saving a newer one.** The copy kept on a device was wiped before the
  new one was written (a part at a time, in idle moments — a minute a part in a tab in the background), so a catalogue
  that changed again meanwhile left no copy at all, and the device downloaded all of it again (9 MB, 53 MB to read)
  rather than just what changed. The old copy now stays until the new one is whole. Copies kept for earlier guests (a
  new one each visit, 30 MB each, never removed) are cleared.
- **Lists refreshed one after another make one catalogue build**, not one each when they finish seconds apart (two
  builds of half a minute, and every device loading the catalogue twice).
- **A guest's Settings and reminders.** Settings listed "You", "Sports" and "Privacy & parental" to a guest and opened
  each on nothing (a guest's profile sections are left out, but only after the list was made); they're no longer
  listed. The bells and stars for reminders, teams and new-episode alerts aren't shown to a guest any more (a guest's
  visit isn't kept: the bell said "I'll remind you", then showed an error).
- **The guide stays quick however far you scroll.** Every row scrolled past stayed drawn — 50,000 buttons by the end
  of a few thousand channels — and each scroll got slower, on TVs most of all. Rows far off screen are now let go and
  drawn again when they come back.
- **A new list's guide is fetched straight away**, not at the next check up to five minutes later (the guide was empty
  all that time after adding a list).
- **"See all" on Home's Sports, Films, Kids and News on now rows** opens the guide with only those channels, with a
  link back to every channel (it opened the whole guide).
- **"Because you watched…" rows that Top picks has emptied are skipped.** "Because you watched Better Call Saul" was
  left with the last 2 of its 20 — the rest were already in Top picks — so it showed two unrelated series; the next
  "Because you watched…" with titles of its own is shown instead.
- **The guide's tools on a phone**: the day and the group side by side on a line of their own — they were cut to
  "Toda" and "All ch" — then the search, Now and Options.
- **Small things:** two-letter searches aren't saved as recent searches when a result is picked; a guest isn't offered
  to start a shared list (the server doesn't let guests).

## 2.9.1

People's pages open at once, and fixes from the error reports.

- **People's pages are ready ahead.** The details already on the server for every film and series (who is in each,
  who made it) are read into an index of everyone in the titles here, once (under a minute for a large library, then
  only new titles), so any actor's, director's or writer's page opens straight away with their photo and everything of
  theirs in your lists — before TMDB has been asked about them; the biography and "Also known for" fill in a moment
  later. Behind that, at the pace of everything else asked of TMDB, the full pages of the people most likely to be
  opened (directors and series creators first, anyone top-billed in two titles here, anyone in three) are fetched
  ahead and kept in a compact form, a few kilobytes a person, in data/people (and not in TMDB's cache, which no
  longer keeps a person's whole answer). A kept page older than 30 days is shown and fetched again behind it. Admin →
  Recommendations → People's pages shows how far it has got, looks for new people now, or switches the fetching ahead
  off (the index stays). A page opened by a person's name finds them in the index too.
- **"Slow to start" counts only the time the app was on screen.** An iPhone switched to another app while a film was
  starting holds it back until the app is looked at again — those minutes were counted (442 s, 254 s), and a start
  that waited mostly off screen isn't reported at all. The time each way of playing gets before the next is tried
  doesn't run out while the app is off screen either, so coming back to it doesn't find it gave up on the quick ways.
- **No more "the page froze" when an iPhone's home-screen app comes back.** It sometimes says it went away and never
  says it came back: the first moment on screen after that counts as coming back.
- **A profile closed meanwhile asks "Who's watching?"** instead of failing. When another tab or device on the same
  browser switched profile (or the profile's PIN has to be entered again), the film playing tried all 12 ways and
  copies, each refused, and was reported as a playback error; now it stops at once, says why, and shows the profiles.
- **mpegts.js's own log isn't reported.** A sound format the browser can't take (E-AC-3 in Chrome) is written to the
  console by the player library before the player hears of it and tries the next way; only a play that fails
  altogether is reported, with the whole story.

## 2.9.0

A new look and an easier app on computers, phones and TVs — each screen reviewed for each kind of device.

- **The look.** A new typeface (Schibsted Grotesk, bundled with the app: nothing is fetched from elsewhere) and calmer
  colours: charcoal, with red kept for what you do — Play, progress, Live, the name — and white for what's chosen or
  switched on (chips, switches, In My List, the focus ring). The default look (Midnight) is the new one. The old one is
  still there as "Midnight blue (before 2.9)", with all the other looks.
- **The menu is at the top on every device.** Phones have no bar at the bottom any more: the name row (search,
  messages, you) and under it every section — Guide included, which phones didn't have — in a strip you swipe
  sideways; scrolling down slides the name row away and keeps the sections. The top bar has the sections, then Search,
  Messages and you: Admin and "use as a remote" are in your menu (phones keep the remote button), and voice search
  and the on-screen keyboard are on the Search page.
- **Every device opens with Home picked**, and a remote starts there. On a TV, Back on a main section goes up to its
  name in the top bar, then to Home, then (in the TV apps) asks to leave.
- **TVs are drawn for the sofa.** Everything is sized to the screen (text as big at 1920 wide as it looks on a
  computer), kept inside the edges a TV may crop, with no scroll bars and one strong focus: a white pill in the top
  bar, a ring on everything else. The tip about the phone remote is a note in the corner that can't take focus.
- **Home**: what you're in the middle of is one row right under the banner (no "Also in progress" in the banner).
  "Right now" is a row of its own under it — who's watching, a party, a message, a reminder, channels on now with how
  far through they are, and the guide. Then My List, then the moods (Surprise me and Pick for several of us first).
  The picks for you are real rows — top picks and up to two "Because you watched…" — with the rest under "More for you".
  On a phone the banner takes about half the screen. Rows further down are drawn as they come near.
- **Movies and Series** open on rows — in progress, My List, picks, the biggest categories, what's new — each with
  "See all". The list of categories down the side is a strip of chips (Featured, All, yours, the ones chosen lately)
  and "More categories", which opens the full list with its search. Phones show three posters across, TVs six.
- **Live TV**: the guide is in the menu, so no button for it here; On later, Recordings, Your lists, Multiview and
  Radio are one "More". Channel rows are tight columns with how long is left, and "No information" instead of the
  channel's name in italics when there's no listing. On a wide screen a panel on the right tells you about the channel
  you're on, with its buttons. On a phone, the first few groups as chips and "All groups" for the rest.
- **The guide**: its controls on one line (Options has "only channels with listings", the colours and On later);
  what's on now has a red edge instead of being all red, what's over is dimmer, and the now line runs behind the names.
- **My List** is called that everywhere, with five tabs: Saved, Queue, Channels, Bookmarks, History. Saved starts
  with what you're in the middle of and new episodes, then everything saved (films, series or both), then the shared
  lists. History starts with your week.
- **Messages**: Chats and Updates as tabs, the household chat first, the time on each chat's name line, everyone you
  haven't talked to yet as one row of faces, a "New message" button, and something useful in the empty space.
- **Admin**: the Overview opens with one "Needs attention" list, the most serious first, each with its button; the
  figures are one strip of links. On a phone, one button opens every section. Playback's three ways to deliver
  streams are cards, the User-Agent is under Advanced, and long explanations fold to two lines until you look.
- **Settings** are seven sections, one at a time — You, Look, Watching, Sports, Notifications, Privacy & parental,
  This device — a list down the side on a computer or TV, and on a phone a list that opens each one. Short choices
  (text size, TV mode…) are buttons instead of drop-down lists, the looks show the main few with "All looks", your
  name saves as you leave the box, and your languages show the chosen ones with "Add a language".
- **A title's page**: Play is red and says what it plays — "Play S1:E1", "Play · 1 h 30 min", "Resume · 12 min left".
  The other buttons are Trailer, My List, Like, a series' alerts and More (with Not for me and Download). The banner is
  shorter. On a TV, and for a film on every device, the parts are one under another instead of tabs. On a phone the
  picture is on top and the words under it.
- **Episode names lose the file name round them**: "FR - Detectorists - S01E01 - Épisode 1" is just episode 1;
  "Show - S01E02 - The Mole" is "The Mole".
- **The player**: live TV says what's on, its times, how far through it is and what's next. On a TV the buttons are
  bigger, say their name when the remote is on them, and the ones a TV can't use (full screen, picture in picture,
  volume, casting, the small player) aren't there. Shading behind the controls keeps them readable on a bright
  picture. A phone held upright keeps the video on top of its page (as on YouTube), now without a volume button (the
  phone's own) and without a Play button under a film that's already playing; a channel's page says Start over.
- **Signing in**: a calmer page with a red Sign in; on a TV, the QR code and a much bigger code side by side, one plain
  instruction, and how long until a new code comes. On a phone the other way in is "Sign in with another device".
- **Who's watching**: a strict grid (six across, three on a phone) with Add profile and Guest in it, one ring for where
  you are, the lock after the name and Kids and Admin as labels — nothing on top of the pictures.

## 2.8.18

- **On a TV, a drop-down list opens in the look's colours.** Clicking the TV guide's group list (with a remote's pointer
  mode) or tapping it opened the TV's own list, drawn by the TV in white or black whatever the look — a web page can't
  colour that. On a TV it now opens the app's own menu of choices, the same one OK on the remote opens, in the look's
  colours; clicking outside or Back closes it. Computers and phones keep their own lists, whose choices are now drawn in
  the look's colours too where the browser allows (Chrome and Firefox on Windows and Linux).
- Fixed a test that could fail on a slow machine (GitHub's): a TMDB answer refreshed behind a page could be asked for a
  second time by a page that read the old one while the first refresh was finishing. Now an answer just refreshed isn't
  asked for again for a minute.

## 2.8.17

- **Each copy of a film is measured against its TMDB running time.** Most providers' film info says how long the file
  itself runs (their own scan of it), and in practice 88% of copies run within two minutes of TMDB's time. A copy now
  counts as the film when it runs within **2 minutes** of it (Admin → Recommendations → Corrected matches; 1 to 10
  minutes; a PAL copy's 4% shorter running counts too). What a player sees a copy run, once it's playing, is kept and
  counts for more than the provider's word.
- **The copy closest to TMDB's length plays first.** Copies that match go first, then those not known yet, then those a
  few minutes off (another edition, other credits), and last those that are clearly something else: far from TMDB's
  length (another film of the same name), or a few minutes long (a trailer or a broken file — several "Lilo & Stitch",
  "Kill Bill" and "Tropic Thunder" copies are 2-minute files). The provider's own TMDB number and cast for each copy
  count as well, where its length isn't known. The quick check of which copies answer (smart failover) puts the clearly
  wrong ones last too.
- **A title page says when its details may be wrong**: "These details may not be for this film", with why — none of its
  copies runs anywhere near TMDB's length ("TMDB's “Godzilla Minus Zero” runs 2 h 15 min, but the copy here runs
  1 h 26 min"), the provider's cast isn't TMDB's, or it's another name from another year — and **Find the right one**.
  A trailer-length copy, or one a few minutes off, doesn't count against the details. A match picked by hand never
  warns. On the lists as they are, 13 of the 394 films whose copies are known would warn, nearly all wrong matches.
- **The Details tab lists how long the copies run**, and whether they match TMDB's time.
- **"Wrong poster or details?" shows each option's running time** and marks the ones that run as long as the copies here
  ("Same length as the copies here"), first.
- **The TMDB corrections go by what the copies agree on**: the length most of them run (or one that matches TMDB's,
  which settles it), and the TMDB number most of their providers give. "Brother" (2003), matched to "Brother Bear", has
  copies that run 120 minutes and say they're another film — that's corrected now; "The Odyssey", 20 copies of the long
  film and 2 of an 86-minute namesake, stays as it is. Lengths 15% or more off TMDB's count as another film, a match
  within the minutes above as the same.
- **A copy that's another film of the same name becomes a title of its own, as that film.** When some copies of a
  title run as long as its TMDB entry and others clearly don't (by length, or the provider's cast), TMDB is asked what
  the others are: their provider's own TMDB number when that film runs as long as the copy, or else the one entry of
  that name that does (and whose cast isn't another's). "The Odyssey" (2026): its two 86-minute copies are another
  "The Odyssey" and get their own title; "Peter Pan" (1953): a copy that runs 113 minutes is the 2003 film, and joins
  it. Two entries that fit just as well, and nothing is moved. Listed in Admin → Recommendations → Corrected matches
  ("A copy that runs 1 h 26 min is “The Odyssey” (2026), not …"), with Undo, which puts the copy back for good.
  (A title none of whose copies match is a matter for the TMDB checks above, which look for the right entry for the
  whole title the same way: by its copies' length, its cast, its name and year, and the providers' TMDB numbers.)
- **Every film's copies are looked up in the background** (on by default; Admin → Recommendations → Corrected matches):
  one provider request every few seconds, films with several copies and the most popular first, each copy once a week,
  so lengths are known before anyone opens the film. A film someone opens or plays is looked up straight away.

- **A TV remote can change the TV guide's group (and any drop-down list).** A TV's browser — or an app someone wrapped
  around the site for their TV — often can't open a page's drop-down list with the remote, so the guide stayed on All
  channels. OK on a drop-down list now opens the app's own menu of its choices, which the remote walks; and on a TV the
  arrows move on from a drop-down instead of changing it (and the page) with every press. An Android device that's
  neither a phone nor touched (a TV box, or a home-made TV app whose web view says only "Android") now counts as a TV,
  with TV mode on, as do SHIELD, Chromecast and Mi boxes by name.

## 2.8.16

- **A corrected TMDB match can't move a whole title to a namesake any more.** "The Odyssey" (2026) was moved from the
  long film to an 86-minute one of the same name and year: the provider's number for the title was the namesake's, and
  someone had watched its first copy (the namesake's) — while the other 20 copies are the long film. Now a film's length
  only counts as evidence when it has one copy, and the provider's number never replaces a match already of the same
  name and year (unless the cast says so). Corrections made before that these rules wouldn't make are **put back by
  themselves** at the next check, and listed as such in Admin → Recommendations → Corrected matches.
- **A copy that doesn't look like the right film is switched for another even after skipping forward.** It used to
  count where the film had got to, so a skip in its first seconds ("The Odyssey", to 8 minutes) counted as watching it,
  and the wrong copy stayed. Now it's the time it has been playing.
- **When the server's conversion of a copy gets nothing from its provider in time, another copy is tried** instead of
  converting the same copy another way and waiting another 30 seconds ("Lilo & Stitch": a full minute on one slow copy
  before another started in 5 seconds).
- **Smart TVs keep 15 seconds of a film behind what's playing instead of a minute**: at the bitrate of a film converted
  on the server that's hundreds of megabytes, and clearing it out is the likely cause of Samsung TVs freezing for 8–11
  seconds mid-film.
- **The Android TV / Fire TV app comes ready to install with every release** (`superstation-tv.apk`, on the
  Releases page; `releases/latest/download/superstation-tv.apk` is always the newest, short enough to type into the
  Downloader app on a Fire TV) — no Android Studio needed. Its version is now the server's. The instructions in
  `tv-apps/README.md` start with downloading it.
- A font from another site stopped by the page's security policy is no longer reported as an error: the app has none,
  so it was put in the page by something in the browser (an extension or a translation), and nothing is missing.

## 2.8.15

- **Wrong TMDB matches are found and put right by themselves.** Every matched film and series is checked against
  what its provider says about it, and when the evidence clearly says the match is another title, TMDB is asked for
  the entries of that name and the match moves to the one that fits:
  - **The cast:** every series in a provider's list comes with its cast. When none of it is in the matched entry's
    (three or more names each side), the entry of that name whose cast it is gets the match — "Whose Line Is It
    Anyway?" from 2013 matched to the 1988 one, the Russian "Traffic Light" to the American one, "Muppet Babies" from
    1984 to the 2018 series. Names are compared however the provider wrote them (in another order, run together,
    with or without accents). An English dub's cast against the Japanese one finds no entry whose cast agrees, so
    nothing changes.
  - **The length:** a film whose file runs far from the matched entry's running time (over 40% off), going by the real
    length once someone has watched it (or the provider's), moves to the entry of that name that runs as long.
  - **The name and the year:** a match by another name from another year ("Hamilton" (2020) matched to "Bethany
    Hamilton: Unstoppable" (2019), "Police Story 3: Super Cop" (1992) to "Supercop 2") moves to the one entry with
    this name from the provider's year — never when there are two, or the cast or length says the match is right.
  - **The provider's own TMDB number**, when it came after the name was looked up: taken when it's this title (the
    same name, a year that fits) and fits better than the match — not when it's another film's ("BLAME!" given the
    number of "Blame", 2018).
  A match is only changed for one that clearly fits better (the same name, a year that fits, and what was wrong put
  right); one picked by hand is never touched, and each title is asked about again only when its evidence changes.
  It runs after new details come in, at start-up and every six hours. **Admin → Recommendations → Corrected
  matches** lists every change (what it was, what it is now, and why), with **Undo** (the old match is then kept as
  picked by hand), **Check now**, and a switch to turn it off.

## 2.8.14

- **How the stream relay handles films and episodes is set in the app** (Admin → Network & proxies → **Films and
  episodes on the relay**), instead of being fixed in the relay or set on its machine:
  - **Keep them on the relay's disk while they're watched** (as before), or **just pass them on** — nothing on its disk,
    like live channels. Films and episodes can be chosen separately.
  - **Fetch ahead:** all of it as fast as the provider sends (as before), or only 5, 10, 20, 30 or 60 minutes ahead —
    less disk and fewer bytes from the provider; it carries on once a quarter of that has been watched.
  - **Keep what's been watched:** the last minute, 10 minutes (as before) or 30, or all of it (going back is instant).
  - **Keep a film after it's watched:** not at all, 1 or 6 hours (as before), a day, 3 days, a week or 30 days — watching
    it again or carrying on later then plays from the relay without asking the provider. Whole films kept are still
    there after the relay restarts (before, a restart cleared its disk). The longest-unwatched go first when it fills.
  - **When nobody's watching any more:** stop downloading after 30 seconds, 2 minutes (as before) or 10, or finish it.
  - **Disk:** the most it may hold, and how much to always leave free (5 GB, as before).
  - **Speed limit per film**, for providers that block accounts that download too fast.
  - What's on its disk now (films, space used, space free), and **Clear the relay's disk**.
  The server sends the settings to the relay, signed with its secret, when they're saved, when the relay turns out not
  to have them (a new or restarted relay) and every 10 minutes; the relay keeps them in its cache folder. Needs relay
  version 8 — the page offers **Update the relay** when it's older.

## 2.8.13

- **A film that doesn't look like the right one is caught sooner:** under 80% of TMDB's running time, or over 145%
  (160% when the provider's name says it's an extended, director's, uncut or similar cut), instead of under 60% or over
  175%. Real copies come within a few percent — on this household's watching, every real film within 9% — while a
  European TV copy plays 4% fast, some drop the credits, and the longest director's cuts run about 40% longer (The
  Lord of the Rings extended, Kingdom of Heaven, Das Boot) without the provider always saying so. Now caught too: an
  older film under a new one's name, like "The Cat in the Hat" (2003, 82 min) for the 2026 one (108 min).

## 2.8.12

- **Copies that play something else can be hidden for everyone.** Some providers put the wrong file under a title —
  Blippi under "Clifford the Big Red Dog" S1:E2, a 58-minute video under "The Cat in the Hat (2026)" (added three months
  before the film was out, under its name, cast and TMDB number). Nothing in the provider's details gives these away,
  so the admin can now hide such a copy: from **Plays something else — hide this copy** on a viewer's report in
  Admin → Error reports, or **Plays something else** in the player's menu while watching. Another provider's copy of
  the title plays instead; a film with no other copy leaves the catalogue, and an episode its series. What's hidden is
  listed in Admin → Languages & content, under **Copies that play something else**, with **Show again** for when the
  provider fixes it. (A copy is known by its provider and the provider's own number for the file — never the address,
  which holds the account's login.)
- **Report a problem** has a **Plays something else** choice (until now only "Wrong title or picture", which is about
  the details shown, not the video).
- **A film far longer or shorter than it should be is spotted while it plays:** under 60% or over 175% of TMDB's
  running time (films of 40 minutes or more, with TMDB's details). Another copy plays instead when there is one (from
  where it started, within the first two minutes); either way the admin gets a report — "Doesn't look like the right
  film" — with the hide button. Once per film and copy on each device.
- Error reports: a Samsung TV's own browser opening a page on the TV itself (127.0.0.1) is no longer reported as a
  problem with the app.

## 2.8.11

- **The admin can remove someone who's watching, and keep them off for as long as they choose.** Admin → Overview →
  Providers and watching now: each viewer has a **Remove** button. Choose how long (10 minutes up to 30 days, any
  other length in minutes, hours, days or weeks, or until you let them back in), a reason they'll see if you like, and
  whether to sign the device out too. What they're watching stops at once (and anything the server was converting for
  them), and their address is turned away — every page, the app, signing in — showing "You've been removed", when
  they can come back, and the reason. Every device at that address goes with it: the dialog shows the address and who
  else is there right now, warns when it's a home-network or Docker address several devices may share, and won't
  remove a device at your own address. Who's removed is listed under the providers, with when they're back and a
  **Let back in** button. (The address is the one the server sees: behind a reverse proxy or tunnel that needs
  TRUST_PROXY, which this server already has.)
- **Signing in no longer sometimes needs a refresh to reach "Who's watching?".** With a page already in the address
  (/#/home — what the app leaves there, so after signing out, a session running out, or opening a saved address), the
  right password sent the browser to that same address, which it only scrolls to rather than loading: the sign-in page
  stayed (its button greyed out) until a refresh. It now loads the app, at the page that was asked for. The same for
  signing in with a phone's code.
- **Tests: a server started for a test gets 30 s to say it's ready, not 10.** The first server a test run starts, on
  a machine that hasn't run it before (like GitHub's), could take longer than 10 s to load, and the sign-in test
  ("sessions, PINs and live connections") failed before it had begun. Nothing changes in the app. Sign-in checked
  again: the site password (a wrong one turned away), a profile's PIN (a wrong one turned away), staying signed in
  after a reload, and signing out, on a computer and a phone.
- The test of TMDB's request line (2.8.10) allows a slower machine more leeway.

## 2.8.10

- **People's pages open in a second or two, not half a minute.** Everything the server asks TMDB goes through one line,
  about 7 requests a second — and the background jobs (matching titles, filling in details, episode pictures) kept
  that line full, so a page someone had open waited its turn behind them, then sat out any pause TMDB had asked for.
  Now what a page is waiting for goes to the front of the line, waits out at most 3 s of a pause, and gives up on TMDB
  after 8 s rather than 15 (showing the saved answer when there is one). Background jobs carry on behind it as before.
- **Title pages are quicker:** TMDB's part of the page (cast with faces, tagline, logo, reviews) is asked for at the
  same time as the title's own details instead of after them, and a slow provider is waited for at most 1.2 s for a
  film's details when TMDB's are already here (what it sends is kept for next time).
- **Pages fetched a moment ahead:** resting the pointer on a poster or a person's name (a finger touching it on a phone,
  or a TV remote's focus staying on it) fetches what their page needs, so it opens with everything already there.
  Not with a data saver on.
- **Nothing jumping about as a page fills in:** a title's page and Home's banner show what it is and the buttons once
  the story, credits, tagline and lettering are in, with a short fade (at most 1.5 s and 0.7 s of waiting), instead of
  drawing them bit by bit with the title and Play button moving up as each arrived. A logo that arrives later takes no
  more room than the words did. On a phone the banner keeps room for its lettering and story, so the rows under it
  stay put. A person's page shows grey shapes where their picture, details and titles will be, instead of a spinner.
- **Small touches:** big pictures (behind a title or Home, faces, episode pictures) fade in as they arrive rather than
  appearing a line at a time; dialogs and a title's tabs come in with a short fade; buttons, pills, chips and posters
  give a little when pressed. All of it is opacity and size changes only — none on TVs and consoles, or with Reduce
  motion on.
- **Lighter animations:** subtitles move up out of the way of the player's controls by sliding (they used to be laid
  out again on every frame); a poster's hover shadow no longer animates (redrawn every frame); and the moving
  background's three glows are drawn at half size and shown twice as big — the same soft look, a quarter of the
  graphics memory.

## 2.8.9

- **Voice and keyboard buttons on the top bar's search box**, on every page: each opens Search with that one going.
  TVs now get the box too, the two buttons beside it (a remote's Left and Right step out of a text box at its ends);
  where the bar's narrow, the two buttons sit next to the Search button.

## 2.8.8

- **Better matches:** "dark knight" finds The Dark Knight, "fast and furious" Fast & Furious, "rocky 2" Rocky II,
  "spiderman" Spider-Man; a year typed with a name puts that one first ("dune 1984"); of titles that match as well,
  the more popular comes first; a title of exactly the name typed comes before a channel of that number. Typos are
  forgiven on the whole name ("the last huose", "how to train your dargon"), with every word typed still in it — not
  everything that shares one word. A year on its own ("2012") gives that year's films and series. Tried on a real
  catalogue of 107,000 titles: the exact name first 350 times out of 350, near misses found 1,027 times out of 1,039.
- **Other names and what titles are about:** a title's original name and what it's called elsewhere find it ("La casa
  de papel"), and TMDB's keywords give an "About" row ("heist", "time travel").
- **People:** actors, directors and creators from TMDB's details as well as the provider's. "with Tom Hanks",
  "starring …", "directed by Nolan", "created by …" put people first (titles called that still show); "Tom Hanks
  comedy" or "Nolan 2000s" narrows their titles by genre or years; a surname typed whole ranks those with it first.
- **Chips under the search box:** All, People, Films, Series, Channels, Episodes and Radio, with how many of each (Films
  or Series alone show them all as a grid); the categories the results fall into, most first — one narrows every
  row to it, with a link to everything in it; and the decades they're from. A channel shows once in the top results.
- **No suggestions dropping down under the search boxes any more:** the results follow what's typed instead. Typing in
  the top bar's box goes straight to the Search page, every letter carried over.
- **An on-screen keyboard** beside the search box, for a TV remote with no keys to type with (and anyone with a mouse
  who'd rather): letters, numbers, Space, Delete, Clear and Search, moved through with the arrows. On a TV it's open
  when the Search page opens with nothing typed; Back closes it. Not on phones and tablets, which have their own.

## 2.8.7

- **A new player layout, from the household's own choice in the layout sampler:** Settings moves up to the top bar
  (Small player, Watch together, Cast, Settings); on phones Play — with Back 10 and Forward 30 on films and episodes —
  sits big in the middle of the picture; Hide the controls and Sound only leave the bar (Sound only is still in
  Settings); the small player has Stop in its top-left corner, and Mute and Back to full screen in its top-right.
- **Admin → Player layout:** the admin arranges the player for every way it's shown — computer, phone upright (video
  on top of its page, or full screen), sideways and the small player, each for films and episodes or live TV — by
  dragging controls between the top bar, the middle of the picture, either side of the seek bar and the control bar,
  or leaving them out. Changes reach every screen at once; "Back to the built-in layout" undoes them. Catch-up uses the
  live layout plus the film controls it leaves out. Back, Play and Settings can't be left out.
- **Only the pause button pauses:** a tap on the picture shows the controls, or hides them when they're showing; a
  click shows them. The small player works as before. Admin → Player layout has a switch to make the picture pause again.

## 2.8.6

- **Phones held upright play as on YouTube:** a film, episode or channel plays in a strip across the top of a phone or
  tablet held upright, with its page scrolling below — the film's or series' page (episodes, details, cast, reviews,
  more like this) or the channel's schedule. The player's settings and side panels open as a sheet below the video.
  Turned sideways, or with Full screen, it fills the screen; held upright again, it's back on top. Back, or going to
  another page, makes it the small floating player; tapping that brings it back on top of its page. Computers and TVs
  are unchanged. On for everyone unless the admin turns it off (Admin → Playback); each profile can change it in
  Settings → Playback.

## 2.8.5

- **Error reports, gone through again:** Google's Cast script is loaded only on an https address — casting needs one,
  and a Chromecast can't reach "localhost"; on http://localhost (which browsers count as secure) it only failed to find
  its other half, and each place it looked was filed as a report. Its looking about (browser extensions most people
  don't have, Google's site) is no longer reported anywhere, while a script of the app's own that doesn't load still is.
  The cast menu says casting needs the https address when there's nothing else to offer.

## 2.8.4

- **More reviews on a title's page:** the Reviews tab counts all of a title's reviews on TMDB, and "More reviews"
  under them loads the rest, 20 at a time, until there are no more (GET /api/title/:k/reviews?page=N; not on kids
  profiles, nor with reviews switched off in Admin).
- **Sorting reviews:** as on TMDB, newest or oldest first, highest or lowest rated first (those with no rating last),
  or longest first. The choice is remembered on the device for every title.

## 2.8.3

- **Category headings in the accent colour everywhere:** Admin's sections (Status, Lists & channels, Viewing…) and its
  profile settings, the category lists of Live TV and Radio, the phone's category button and the player's menu — a
  little towards the text colour, so they stay readable in every theme.
- **The setup guide's card in Admin** is for new installs only: an install from before the setup page doesn't get it.

## 2.8.2

- **Genres that were nearly empty for series:** TMDB's list of series genres has no Horror, Thriller, Romance,
  History, Music, Sport or Faith, so a series could only be in them through a provider's category name (two horror
  series out of 21,000). TMDB's keywords for each title now count too ("supernatural horror", "psychological
  thriller", "love triangle", "period drama", "stand-up comedy", "cooking"…), and for a series with none, a clear
  phrase in its description ("a horror anthology", "a romantic comedy"). Films gain from the keywords as well.
- **Movies and Series:** the headings in the list of categories are in the theme's accent colour.

## 2.8.1

- **Genres tidied:** a provider's "Comedy." or "Talk-Show", "Mystère", "Krimi", "Familie", "Dokumentarfilm" and
  "Action &amp; Adventure" now count as Comedy, Talk, Mystery, Crime, Family, Documentary and Action + Adventure —
  they were genres of their own with one or two titles each. Catalogues saved before are tidied when the server starts.
- **One meaning of a genre:** with smarter categories on, the Genre filter on Movies and Series offers the same genre
  categories as the list down the side (with how many of the titles shown are in each), and a genre on a title's page
  opens that category.

## 2.8.0

- **Setting up a new install:** no shared `changeme` password any more. The first visit opens one screen to choose the
  site password and make the admin profile (with its PIN), from the home network only, then a setup guide: playlists,
  the TV guide, languages, a TMDB key, the time zone, everything or just watching, and opening it on other devices
  with a QR code. Installs made before keep their password.
- **Time zone without configuring:** taken from the browser at setup, changed in Admin → Security; TZ in the
  environment still wins.
- **The start-up message** no longer lists a container's own addresses (of no use outside it); outside Docker it
  prints this computer's addresses with a QR code.
- **Compose file** uses the ready-made image and only `./data`, with the hardware-transcoding examples (Intel, AMD,
  NVIDIA) written in.
- **Admin** says when the app is on plain http and what that leaves out.
- **Title pages** follow the theme's accent colour (the pressed buttons and the progress on Play were always red).

## 2.7.0

- Movies and Series list their categories down the side (For you: Continue watching, My List, Recommended, Not
  watched yet), with filter chips, sort and A–Z letters; a category sheet on phones.
- Title pages: Play and the actions with their names at the top, then tabs for Episodes (or Bookmarks), Details,
  Cast, Reviews and More like this, whose *More* finds what's like those.

## Earlier

- **Quicker to start:** when the provider has said what a film or episode is (or for a live channel), a server conversion starts straight away, with the look inside the stream running at the same time instead of first — a few seconds sooner. This briefly uses two connections, so it only happens when the account has room for two; if the look finds something else is needed (converting the picture, another audio language), the conversion starts again that way. Admin → Playback → *Start conversions quickly* turns it off. Live conversions come in 2-second pieces instead of 4, and a TV's or phone's own player waits for about three before it starts. On a PlayStation, copies the server already knows can only play through it aren't each checked first, and the signed address comes in the same answer.
- **Fewer steps before the video:** the copy order and how this device reaches the copy that goes first come in one answer. The separate check before an episode is gone too, since the server reads a series again itself when it needs to. On a TV or PlayStation (light catalogue), the stream addresses of a film whose page is open, and of everything in Continue watching, are fetched ahead, and the player comes up at once while an address is fetched.
- **Continue watching opens the page:** a film or episode in *Continue watching* opens its page, whose main button says *Resume* (for a series, *Resume S1:E3*, or the next episode), instead of starting at once.
- **Tighter security, from an outside review of the code:** every page now carries a Content-Security-Policy and frame protection (see [Security](#security)) — for that, the two small scripts written into the pages moved into files of their own and the handful of handlers written into HTML became listeners. The bundled libraries' versions and checksums are written down ([VENDOR.md](VENDOR.md)) and checked by the tests — all four match their official releases. A test takes a backup, empties the server and restores it; another checks that no page or script writes script into HTML. `package.json` now says Node 20 or later, as this page does. There's a [SECURITY.md](SECURITY.md).
- **More formats on more devices:** worked out by measuring — 65 sample files (the common containers, picture and sound formats, and the awkward cases) put through the server's own conversion for a device that only decodes H.264 and for one that decodes everything, checking what came out. What that found, and now does:
  - *Each device says what it decodes*, and only what it can't is converted: which formats it takes, whether its HEVC is 8-bit only, and the tallest picture it decodes (asked of the browser once). A film taller than a phone's or stick's decoder goes is brought down for it instead of failing first.
  - *AV1 and VP9 are passed on as they are* to a device that decodes them (in MP4 pieces: MPEG-TS can't carry them) — before, they were always re-encoded. HEVC goes out in MP4 pieces for Apple's own player (older iPhones, AirPlay to an Apple TV), which shows nothing otherwise.
  - *AVI files with H.264* (no picture timestamps) are copied; the copy used to stop with "first pts and dts value must be set".
  - *HDR films converted for a screen without HEVC* (a PlayStation, older browsers) are brought down to ordinary colours, where they came out grey and washed-out; Admin → Playback says whether your ffmpeg can (it needs the *zscale* filter). If that step ever stops ffmpeg, the film is converted without it.
  - *Interlaced pictures* (broadcast TV, DVD rips) are deinterlaced when converted — no more combing.
  - *Sound the server can't decode* (AC-4 on some broadcast channels): another audio track is used, else the picture plays without sound and says so, instead of the channel failing. A picture format ffmpeg can't decode says that plainly.
  - *A film from the server's copy starts where it was asked to.* The player took the copy's still-growing playlist for a live stream and started near its end — a few seconds into the film, more on a fast provider, minutes for a file on the server's own disk — and the same after a seek.
  - *The position after a seek or a resume in a copy is right.* A copy's picture can only begin at a key frame, up to ten seconds before the point asked for in many films, while its sound begins at the point: the player counted from the point, so the time shown, where it resumed, and separately fetched subtitles were out by that much, with a silent lead-in. The server now reads where the picture really starts and says so, and the player moves up to the point. (For hls.js and Apple's player; a TV's or console's own player gets its copies exactly as before.) With a provider that can't start part-way at all, the copy began at the film's start while the player showed the point asked for — now it knows.
  - A Chromecast gets a conversion of its own (H.264) when what's playing is a copy made for this device's formats.
- **The whole project, read again (seven reviews of the older code):**
  - *Keeps your data:* a data file that can't be read for a moment (a shared Windows folder saying "busy") is tried
    again and never replaced by an empty one; a restart that catches a list or guide mid-refresh no longer puts it on
    hold for 6–48 hours; restoring a backup always restarts (it could carry on and never save again) and checks the
    file whole first; a wrong file uploaded over a playlist no longer replaces it.
  - *Can't be held up or got round:* a crafted error report, a broken guide file or a gzip bomb can't freeze the
    server; the parental PIN and profile PINs lock for longer each time and count guesses across devices and
    profiles; an unlock is for the profile that entered the PIN; a kids profile can't delete itself (who may add
    profiles is the admin's choice: Admin → Profiles → *Only the admin can add profiles*); "don't remember my PIN" now ends 30 minutes after the profile was
    last used; a message between profiles can't carry code; a provider's ids can't name files outside the cache.
  - *Player:* a film that stops well before its end is picked up where it stopped instead of being marked watched and
    followed by the next episode; a browser-side conversion that was given up on is really stopped (it could later
    take over the video and kept its connections); a live channel frozen without saying so reconnects after 20
    seconds; "started muted" by the browser isn't remembered as your choice; an audio-only station isn't converted
    for having no picture; the screen may sleep when paused or finished; trailers stop when the film starts; the
    next-episode countdown waits while the page is hidden; speed keys only on films and episodes.
  - *TVs and older browsers:* arrow keys work on "Who's watching?" and the PIN pad; focused rows no longer snap under
    the top bar on Tizen/webOS up to 4; adding a profile, broad searches, menus closing on an outside press,
    reminders and pause/resume no longer fail on browsers missing newer features; reminders fire once.
  - *Relay and proxy (relay version 7 — Admin → Network → Update the relay):* the provider's connection is closed when
    the server stops reading through the relay; playlists asked for the way ffmpeg asks are rewritten; a ".m3u8"
    that is really the video isn't read as a playlist; addresses written as IPv4-inside-IPv6 are treated as the
    private addresses they are; HEAD on a proxied stream answers instead of downloading it.
  - *Admin:* a failed refresh says so (it said "Refreshed"); renaming a list doesn't download it again; a proxy's host
    can be changed with its password left masked; the User-Agent is checked; removing a guide, deleting a report and
    making a new app password ask first; Statistics shows where a converted start's time goes.
  - *Lighter on big catalogues:* recommendations aren't worked out again after every guide refresh; Home's list rows
    no longer count every matched title per row; episodes of a removed list are dropped from memory.
- **Access, tightened:** a signed stream link opens exactly what it was made for (one conversion session, one proxy
  address, one portal item — it used to cover everything under `/api/proxy`) and only reads; no link is made for a bare
  prefix; a portal (Stalker) item or a media-folder file asked for by a browser needs a profile that may watch it; a
  channel's address can't be swapped for a file on the server's disk; stopping a conversion is its owner's or the
  admin's; a remote allowed for one profile isn't allowed for another on the same phone; locked channels aren't named
  in “watching now”.
- **Starting a video, steadier:** a copy that's given up on can no longer fail a second time a moment later (which
  skipped a copy untried); checking the other copies never opens a second connection on the account being started;
  a copy's own time to start is what's remembered, not the wait for the copy before it; a conversion that's ready
  doesn't wait up to 15 seconds for the look inside; closing the player stops a conversion got ready on the side.
  An episode's copies keep their order between reads of a series (a slow provider left out of one answer used to
  renumber them, so a player's “backup 2” became another copy).
- **Second review, fixed:** a season saved as files goes one episode at a time (it took a connection and a
  conversion per episode, all at once); a head start never overlaps another or takes an account's last connection,
  and what plays next gets one in the last 90 seconds; a subtitle source that failed is asked again after a minute,
  not six hours; two fetched subtitles with the same name no longer show on top of each other; SubDL downloads are
  https-only with every redirect checked; a guide row with no listings can be left with the arrow keys; *Why?* gives
  provider details to the admin only and nothing for a locked channel.
- **Why no listings:** an empty guide row, or a channel's page with no guide information, has a *Why?* that answers
  in plain words — no guide added, the guide failed to download, no guide carries this channel, its listings ran out
  — and what to do, with the channel still a tap away.
- **A head start for Play:** opening a film's or series' page has the server look inside the file its Play button
  would start (when the account has a connection to spare), so the conversion doesn't wait 1–3 seconds for that when
  Play is pressed. Admin → Playback → *Get ready when a title’s page opens* turns it off.
- **Second look at this week's changes:** the remote follows a reloaded screen instead of dropping to the list; two
  windows of one browser are two screens again; Home keeps ordering itself when a list row is added, doesn't count
  hidden rows towards its eight, and counts each row once per visit; the live timeline holds still while dragged.
- **Buffering, explained:** when a video has waited 5 seconds, or stops for the third time in three minutes, the player
  checks the connection between the device and the server and says where the hold-up is — this device's connection, or
  the provider sending slowly — with *Try another copy* when there is one, so nobody restarts things that were fine.
  And the big banner on Home can be switched off (Customise), and so can its *Right now* panel.
- **Timeline, easier and finer:** a taller place to press and a knob that's always there on touch screens; while
  dragging, moving away from the bar (up or down) slows it to a half, a quarter, then a tenth, for landing within a
  few seconds; the time shows how far you're jumping; the mouse wheel over the bar steps 5 seconds (1 with Shift); the
  controls no longer fade out mid-drag, and a cancelled touch doesn't jump.
- **Error reports, gone through again:** an episode whose series has left the catalogue no longer breaks the player's
  Episodes panel; an answer from the proxy in front of the server (502, 520, 524 — the server restarting, a blip) is
  shown but no longer filed as a bug, and a read it answered for is asked once more first; a script that didn't arrive
  is fetched once more before saying so.
- **Home, smarter:** what you're in the middle of leads the page (*Continue watching*, how much is left, one Resume
  button; the film picked for you shows when there's nothing to resume). Rows order themselves — live TV up at the times
  of day it's watched on that device, rows you pick from up, rows never used down, new episodes at the top when there
  are some — until you move a row in Customise, after which your order stays. Recommendations share one *For you* row
  with a chip for each kind, favourite and recent channels one *Your channels* row, and the page shows eight rows with
  the rest behind *More rows*.
- **Remote, steadier:** the picture of what's playing on the remote no longer flashes (it was put in again with every
  update from the screen), a screen that reconnected shows once in the list of screens instead of once per old
  connection, and an open remote follows its screen to the new connection.
- **Slow copies remembered:** a copy the player gave up on because it hadn't started after 9 seconds (while another
  answered quickly) puts its list's copies after the others' for six hours, or until one of its videos starts in under
  8 seconds — so the next episode doesn't begin on the same slow copy. And a device whose own conversion didn't start
  in time has the server's conversion go first for six hours, instead of waiting 8 seconds on it every time.
- **Hardware encoder, checked:** the server tries the chosen hardware encoder on a half-second test picture when it
  starts and whenever the choice changes, and Admin → Playback says whether it works and, if not, why — for example no
  graphics device inside the container, which is always the case for Intel or AMD under Docker Desktop on Windows or Mac.
  One that can't work is never tried on a viewer's video.
- **Subtitles, fixed:** their size now follows the picture on screen, 4.5% of its height at *Subtitle style → 100%*, so they're the same size against the picture in a window, full screen, on a phone held either way or on a TV. They used to be "3.2em", which each browser read differently. Lines sit just above the bottom of the picture, not the bottom of the video's box, which on a phone held upright is in the black below it. A film resumed through the server's conversion no longer shows a screen full of subtitle lines at once: ffmpeg writes times under an hour as *mm:ss*, and the ends of those weren't moved back. Subtitles fetched online (SubDL, Addic7ed, OpenSubtitles) stay on through a reload, such as a jump in a converted film or a new quality, with their times moved to match.
- **SubDL:** a title SubDL doesn't have under its TMDB number is searched again by name (and year, for a film), and a subtitle without a language field counts as the language asked for. A SubDL subtitle whose file SubDL gives as a whole address, or with spaces or brackets in its name, downloads; these were refused as "Bad subtitle" (only addresses on SubDL's own sites are fetched). A download holding only styled .ass/.ssa subtitles is shown as plain ones. When SubDL (or another source) can't search — a bad key, today's searches used up, the site down — *Find subtitles* says so under the results, and the server log says so once an hour, instead of the source being left out silently.
- **Conversions from the relay's copy:** with the stream relay on, the server converts films and episodes from the relay's own copy of the whole film — the same one devices play from — instead of reading the stream through it as it comes. A film is fetched from the provider once, at full speed; the conversion starts on what's already there and jumps within it at once; and the provider connection is free again once the film is all in. (Live channels are converted as before. The relay itself doesn't convert anything.)
- **A slow copy doesn't hold things up:** when a title has several copies and the one starting hasn't begun after 2 seconds, the server checks the others at once and answers 1.5 seconds after the first one responds (a copy still silent counts as slow). If the current copy's provider isn't answering, or answers more than three times slower than another, the player switches to the quick one, usually around 5 seconds in, instead of sitting out timeouts of 12 seconds to a minute. The server also remembers providers that have been very slow (over 8 seconds) or silent in the last ten minutes, and tries their copies last; failed plays stay Channel health's to rank, as set in Admin.
- **Aiming for under 10 seconds:** each way of playing gets a short time before the next is tried: 8 seconds playing straight from the provider (12 on a TV), 8 for converting in this browser (it was 45, and on iPhones it could hang that long), 12 through the server, 30 for the server's conversion. When the way being tried hasn't started after 4 seconds and a server conversion comes next, the server starts getting it ready at the same time, so it's there if needed; it's ended at once if not. (Only when the provider allows a second connection, or the film comes from the stream relay's own copy.) On iPhones and iPads the server converts first, and the browser's own conversion comes after.
- **What it's doing while it starts:** the loading screen says each step — connecting to which provider, which copy (*Copy 2 of 5*), whether the server is repackaging or converting it, why it moved on from the last way or copy — with a running count of seconds, and when it's slow, what's being done about it.
- **Time to start, measured:** each play reports how long it took from pressing Play to the picture. Admin → Statistics → *Time to start* shows the average, how many started within 5 seconds, and the slowest providers. A start over 15 seconds also files a *Slow to start* error report with what each step took.
- **Next episode straight away:** a series' episodes are asked for the moment an episode is chosen, and asked for once. The Next button is there from the start; pressed before the list has arrived, it goes as soon as it has. A series on several lists no longer waits for the slowest provider: once one copy has answered, the others get 2.5 seconds, and a copy left out is in the next answer.
- **The player's settings, all checked:** choosing a backup in *Source* works again (it did nothing while quick switching was on). *Sleep timer → End of this video* says so instead of "1 min left". *Screenshot* of a stream played straight from the provider is taken by the server, full size. *Volume boost* on such a stream switches it through the server's relay, as Clear dialogue and Night mode do. At the end of a film, the *You might like* pictures are fetched in its last two minutes, and one that won't load shows the title instead of an empty box.
- **Smoother on big catalogues:** Home's *Something different* row picks its titles directly instead of shuffling the whole catalogue (a quarter of a second of every visit, on a slow device). Only the posters on screen swing as a row scrolls, each with its own small animation run by the graphics chip. A gap of over 2 minutes is no longer reported as a frozen page: an iPhone's home-screen app goes on saying it's on screen while it's asleep.
- **Through a restart:** a player that was going when the server restarted (an update being applied) waits for it to come back and carries on, instead of trying every copy and giving up. An episode it was playing is read again from its series. Episodes are only read from the provider when a series is opened, so before this a restarted server answered *That isn't available* for it. An episode or film that really isn't there any more is said so straight away.
