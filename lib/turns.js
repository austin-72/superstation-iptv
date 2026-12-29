'use strict';
/**
 * Whose turn it is on the server's one thread (3.2.0).
 *
 * Long jobs — putting the catalogue together, linking the guide, sorting titles into categories, recommendations — run
 * in slices of 15 to 25 ms and let others through in between. Each did so by itself: with four of them going, as after
 * every refresh of a list, each round of the event loop was four slices long, and a page that needs ten rounds (a file
 * read, a picture, the next piece of a video) waited for forty. Now there is one line for all of them:
 *   • one slice in each round, whichever job it is of;
 *   • what somebody is waiting for (made for a request: setPage) before what the server does by itself;
 *   • and both wait a moment longer while a request that has just come in isn't answered yet — never for long: BREATH ms
 *     between two slices for a page, and the server's own work gets one every GIVE ms whatever happens.
 *
 * back(): the server's own work. next(): a page's when it's called for one, else the server's own. Both give a promise,
 * or call the function they're given.
 */
const { AsyncResource } = require('async_hooks');

const GIVE = 60; // (ms without a slice after which a job gets one all the same)
const BREATH = 15; // (ms between two slices for pages while another request waits: a picture is read from the disk in that)
const FRESH = 400; // (a request older than this waits for something else — a provider, TMDB, one of these jobs)
const page = [], own = [];
let planned = false, ran = false, gaveAt = 0, freeAt = 0, isPage = () => false;
const asked = new Map(); // answer (http.ServerResponse) → when its request came in

/** Is there a request that came in just now and has no answer yet? */
function waiting(now) {
  for (const [res, at] of asked) {
    if (res.headersSent || res.destroyed || now - at > FRESH || now < at) asked.delete(res); else return true;
  }
  return false;
}
function plan(ms) {
  if (planned) return;
  planned = true;
  if (ms) setTimeout(go, ms); else setImmediate(go);
}
function go() {
  planned = false;
  const now = Date.now();
  if (ran) { ran = false; freeAt = now; }
  const more = page.length + own.length > 0 && waiting(now);
  let f = null;
  if (own.length && ((!page.length && !more) || now - gaveAt >= GIVE || now < gaveAt)) { f = own.shift(); gaveAt = now; } else if (page.length && (!more || now - freeAt >= BREATH || now < freeAt)) f = page.shift();
  if (page.length || own.length) plan(f ? 0 : 2); // (none taken: a look every 2 ms, with the thread free meanwhile)
  if (f) { ran = true; f(); }
}
function join(line, f) {
  if (line === own && !own.length && Date.now() - gaveAt > GIVE) gaveAt = Date.now(); // (a job that begins waits for a page too)
  // (Run as what it was asked for as: called from here, a page's job was taken for the server's own from its second slice on
  // whenever one of those was going too — the slices of all run one after another — and waited its turn as one.)
  if (f) { line.push(AsyncResource.bind(f)); return plan(); }
  return new Promise((ok) => { line.push(ok); plan(); });
}

module.exports = {
  back: (f) => join(own, f),
  next: (f) => join(isPage() ? page : own, f),
  /** A page's, whoever calls: a job of the server's own that a page has come to wait for. */
  page: (f) => join(page, f),
  /** Is what runs now for a page someone has open? */
  forPage: () => isPage(),
  /** Says whether what runs now is for a page someone has open (server.js: Tmdb.forPage). */
  setPage: (f) => { isPage = f; },
  /** A request has come in. (Noted until its answer begins: a video or a live connection isn't waited for.) */
  came: (res) => { asked.set(res, Date.now()); if (res.once) res.once('close', () => asked.delete(res)); if (asked.size > 200) asked.delete(asked.keys().next().value); },
  waiting: () => waiting(Date.now()),
  GIVE, FRESH,
};
