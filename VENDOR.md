# Bundled libraries

The players and the in-browser converter in `public/vendor` are other projects' released files, kept here so the app
needs nothing fetched at run time. This page says exactly which release each one is, so it's known when one needs
updating — check it against the project's releases and security advisories now and then.

| File | Library | Version | Licence | Taken from |
|---|---|---|---|---|
| `hls.min.js` | hls.js | 1.6.19 | Apache-2.0 | `dist/hls.min.js`, unchanged — https://registry.npmjs.org/hls.js/-/hls.js-1.6.19.tgz |
| `mpegts.js` | mpegts.js | 1.8.2 | Apache-2.0 | `dist/mpegts.js` with two changes (see below) — https://registry.npmjs.org/mpegts.js/-/mpegts.js-1.8.2.tgz |
| `shaka-player.compiled.js` | shaka-player | 4.16.54 | Apache-2.0 | `dist/shaka-player.compiled.js`, unchanged — https://registry.npmjs.org/shaka-player/-/shaka-player-4.16.54.tgz |
| `mediabunny.module.js` | mediabunny | 1.61.6 | MPL-2.0 | `dist/bundles/mediabunny.min.mjs`, unchanged (renamed) — https://registry.npmjs.org/mediabunny/-/mediabunny-1.61.6.tgz |
| `mediabunny-ac3.module.js` | @mediabunny/ac3 | 1.61.6 | MPL-2.0 | `dist/bundles/mediabunny-ac3.min.mjs` with one change: its three `from"mediabunny"` imports point at `./mediabunny.module.js` — https://registry.npmjs.org/@mediabunny/ac3/-/ac3-1.61.6.tgz |
| `mediabunny-loader.module.js` | (this project) | – | MIT | five lines that load the two files above |
| `schibsted-grotesk-latin.woff2`, `schibsted-grotesk-latin-ext.woff2` | Schibsted Grotesk (the app's typeface) | 5.3.0 | OFL-1.1 | `files/schibsted-grotesk-latin-wght-normal.woff2` and `…-latin-ext-wght-normal.woff2`, unchanged (renamed) — https://registry.npmjs.org/@fontsource-variable/schibsted-grotesk/-/schibsted-grotesk-5.3.0.tgz |
| `schibsted-grotesk-latin-400.woff2`, `-600`, `-700`, `-800` | Schibsted Grotesk, one weight in each | 5.3.0 | OFL-1.1 | made from `schibsted-grotesk-latin.woff2` with fontTools 4.67 (`varLib.instancer`, wght 400, 600, 700, 800), for older browsers |

## The changes in mpegts.js

A raw channel's clock can start again in the middle of it: the provider's own source broke off and came back, or a 24/7
channel's file begins anew. mpegts.js then put the new pictures where the channel had been minutes before and threw the
sound away, and the picture stood still until the player gave up and connected again. In `parsePES` of its TS demuxer the
times of picture and sound now go through a small method put just before it, `clockShift(pid, dts)`: a step back of more
than half a second, or ahead of more than ten, is taken out of the times that follow, the same for both. A new release
needs the same change (`git log -S clockShift -- public/vendor/mpegts.js` shows it): the line that reads
`d=this.getTimestamp(t,9),_=3===o?this.getTimestamp(t,14):d` gets `,o=this.clockShift(e.pid,_),d+=o,_+=o` after it.

The sound of a raw channel can also change in the middle of it, from stereo to 5.1 for a film and back. mpegts.js went on
comparing with what the sound had been at first, and told the browser of a new kind of sound before every single piece;
and the last piece of the old kind, which it keeps back, came after the news of the new one. The browser couldn't decode
it, and the picture stood still. Two small methods, each called in the first line of the method right after it:
`soundIs(e)` before the TS demuxer's `dispatchAudioInitSegment` notes what the sound is now, and `letOut(type)` before the
MP4 remuxer's `_onTrackMetadataReceived` sends what was kept back on ahead (picture too).

## Checksums (SHA-256)

`npm test` checks the files against these (`test/vendor.test.js`), so a file that changes without this page changing
is caught.

```
72b87a6e58db623feca73ab370970c1126ec06eb3dcd0a67fd14b47b6340b820  hls.min.js
4862c1ac62a6f177b0ea74ea691e1c8ea8d89dd036a0f9affe57604ceed857a9  mpegts.js
f54522fb5adc1cf9a945609a75c89b93a82b240452455577012a6f67e6c395a7  shaka-player.compiled.js
cc6f1f3d5e09758eafc15f7c2712439be3f2e25c301d096b11405a2f78a96e8f  mediabunny.module.js
e584a7f574922185945207a344ca1081e21955cf7994dcf3909bcdcc66c210ca  mediabunny-ac3.module.js
0819ad5f1f18d355d6b28cbe66b7ea3ea1ebee8a191d783ca8a0a72b7018d3e3  mediabunny-loader.module.js
```

## Updating one

1. Get the new release from npm (`npm pack hls.js@<version>`, say) and copy the file named above over the one here —
   for the AC-3 decoder and mpegts.js, make the one change again.
2. Put the new version and checksum (`sha256sum public/vendor/<file>`) on this page.
3. Play something each way that library is used (Admin → Statistics shows which ways are in use) before releasing.

Each library's licence text is next to it in `public/vendor`.
