'use strict';
/**
 * The front: a tiny process that holds the web port and starts the real server as a child process.
 *
 * - While the server is starting or restarting (a big catalogue can take a minute), the front answers by itself: web
 *   pages get a "Back in a moment" page that reloads on its own when the server is back; the app's own requests get
 *   "503, restarting" (the app already waits and tries again on that). Before, the site simply didn't answer.
 * - Once the server is ready, every new connection is handed to it whole (the front never reads or copies any of it),
 *   so video and pages go exactly as fast as before.
 * - When the server stops by itself (an update, a restored backup, a crash) the front starts it again at once,
 *   without the whole container having to restart. Stop signals (docker stop) are passed on and waited for.
 * - It also starts the server with enough memory (see server.js).
 *
 * NO_RESPAWN=1 (or NO_FRONT=1) runs the server directly, without the front.
 */
const net = require('net');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const stamp = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const log = (...a) => console.log(`[${stamp()}] [front]`, ...a);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * What stops the server from starting, in words for whoever installs it, or '' when it's none of these.
 * (3.0.10: a port only the administrator may use, an address this computer doesn't have, a data folder it can't write
 * to: each was a page of program code in the log, again at every new try, and the page said "Back in a moment" for ever.)
 * { page: what a visitor may read; log: with the names of things }
 */
function startProblem(e, { port, host, dataDir } = {}) {
  const c = (e && e.code) || '';
  if (/^listen$|^getaddrinfo$/.test(e.syscall || '') || c === 'ERR_SOCKET_BAD_PORT') {
    if (c === 'EADDRINUSE') return { log: `Port ${port} is already in use. Start with --port 8081 (or set PORT).` };
    if (c === 'EACCES') return { log: `This user may not use port ${port} (numbers below 1024 are often kept for the administrator). Start with --port 8080 (or set PORT).` };
    if (c === 'EADDRNOTAVAIL' || c === 'ENOTFOUND' || c === 'EAI_AGAIN') return { log: `“${host}” isn’t an address of this computer. Leave out --host (or HOST) to be reached at all of them.` };
    if (c === 'ERR_SOCKET_BAD_PORT') return { log: 'The port must be a number from 1 to 65535: check --port, PORT or "port" in defaults.json.' };
    return null;
  }
  // (Only what it does in its data folder: anything else is a fault of its own, and its code is what's needed.)
  const at = String((e && e.path) || '');
  if (!dataDir || !(at === dataDir || at.startsWith(dataDir + path.sep) || dataDir.startsWith(at + path.sep))) return null;
  if (/^(EACCES|EPERM|EROFS)$/.test(c)) return { page: 'It can’t write to its data folder.', log: `The server can’t write to its data folder (${at}: ${c === 'EROFS' ? 'it is read-only' : 'permission denied'}). Everything it saves goes there: give the user it runs as${process.getuid ? ` (number ${process.getuid()})` : ''} the right to write in ${dataDir}, or choose another folder with --data (or DATA_DIR).` };
  if (/^(ENOTDIR|EEXIST)$/.test(c)) return { page: 'Its data folder isn’t a folder.', log: `The data folder can’t be made: ${at} is a file, not a folder. Choose another with --data (or DATA_DIR).` };
  if (/^(ENOSPC|EDQUOT)$/.test(c)) return { page: 'Its disk is full.', log: `The disk that holds the data folder (${dataDir}) is full. Make some room on it.` };
  return null;
}
/** The certificate and key for https, or null. One that can't be used: said in a line, and the program ends. */
function readTls(cfg) {
  if (!cfg.httpsCert && !cfg.httpsKey) return null;
  const no = (m) => { console.error(m); process.exit(1); };
  if (!cfg.httpsCert || !cfg.httpsKey) { if (!process.env.IPTV_FRONT) console.error(`${cfg.httpsCert ? 'HTTPS_KEY' : 'HTTPS_CERT'} is missing (https needs both the certificate and its key), so the site is served over plain http.`); return null; }
  const out = {};
  for (const [k, f, n] of [['cert', cfg.httpsCert, 'HTTPS_CERT'], ['key', cfg.httpsKey, 'HTTPS_KEY']]) { try { out[k] = fs.readFileSync(f); } catch (e) { no(`${n} can’t be read: ${e.message}`); } }
  try { require('tls').createSecureContext(out); } catch (e) { no(`HTTPS_CERT and HTTPS_KEY can’t be used (they must be PEM files, and belong to each other): ${e.message}`); }
  return out;
}

/**
 * A certificate that has been renewed — Let's Encrypt's every two or three months, by certbot or a proxy's own job — is
 * taken into use within a minute, while everybody goes on watching. (3.4.0: it was read once, at the start: a server left
 * running for a season went on showing the old one, and on the day that ran out every device in the house said "Your
 * connection is not private".) A pair that can't be used — half of it written so far, say — is looked at again the next time.
 */
function renewTls(server, cfg, say = () => {}, every = Number(process.env.TLS_LOOK_MS) || 60e3) {
  const files = [cfg.httpsCert, cfg.httpsKey];
  const look = () => Promise.all(files.map((f) => fs.promises.stat(f))).then((l) => l.map((st) => `${st.ino} ${st.size} ${st.mtimeMs}`).join('|'));
  let was = null, bad = '';
  const first = look().then((s) => { was = s; }, () => {});
  const t = setInterval(async () => {
    await first;
    let now;
    try { now = await look(); } catch { return; } // (being replaced just now)
    if (now === was) return;
    try {
      const [cert, key] = await Promise.all(files.map((f) => fs.promises.readFile(f)));
      require('tls').createSecureContext({ cert, key });
      server.setSecureContext({ cert, key });
      was = now; bad = '';
      say('The new https certificate is in use.');
    } catch (e) { if (bad !== now) { bad = now; say(`The https certificate or its key has changed, and the two can’t be used yet: ${e.message}`); } }
  }, every);
  t.unref();
  return t;
}

/**
 * For a server that answers over https itself: what takes its connections. One that begins in plain http — http://192.168.…,
 * as it was typed for years, or a bookmark from before — is shown the way to https. (3.4.0: nothing came back at all: "This
 * page isn't working", as if the server were off.) The first byte tells: 22 is how TLS begins.
 */
function eitherWay(server) {
  const plain = http.createServer((req, res) => {
    const to = req.headers.host ? { Location: `https://${req.headers.host}${req.url}` } : {};
    res.writeHead(to.Location ? 307 : 400, { ...to, 'Cache-Control': 'no-store', Connection: 'close' }); // (307: what was sent is sent again there)
    res.end();
  });
  return (socket) => {
    const close = () => socket.destroy(), late = setTimeout(close, 120e3);
    socket.on('error', close);
    socket.once('close', () => clearTimeout(late));
    const look = () => {
      const b = socket.read(1);
      if (b === null) { socket.once('readable', look); return; }
      clearTimeout(late);
      socket.removeListener('error', close);
      socket.unshift(b);
      (b[0] === 22 ? server : plain).emit('connection', socket);
    };
    look();
  };
}

/** What the "back in a moment" page says: these are looked up in web/lang (`problem`: what startProblem has for the page). */
const PAGE_TEXTS = ['Back in a moment', 'Waiting for the server', 'The server is restarting. This page carries on by itself as soon as it’s ready.',
  'Still starting — a big catalogue can take a minute or two.', 'The server can’t start', 'Its log says more. This page goes on by itself once it’s put right.',
  'It can’t write to its data folder.', 'Its data folder isn’t a folder.', 'Its disk is full.', 'It stops again each time it’s started.'];

/**
 * opts: { script, args, execArgv, extras, port, host, tls: { cert, key, files } | null, dataDir }
 * extras: options for Node the server does without: left out for good when this Node doesn't know them.
 */
function startFront({ script, args = [], execArgv = [], extras = [], port, host, tls = null, dataDir }) {
  let child = null;
  let ready = false;
  let was = false; // it has been ready once (for Docker's health check: lib/healthcheck.js)
  let stopping = false;
  let startedAt = 0;
  let quickFails = 0;
  let restartTimer = null;
  // (3.0.10: a connection handed over just as the server crashed was neither taken nor closed: the browser waited for
  // minutes on a page that never came. The front now keeps its own hold of each until the server says it has it, and
  // answers those it never took itself. null: a server of an older version, which doesn't say so.)
  let handed = null;
  let handedId = 0;
  let since = Date.now(); // when the site went away (for the page)
  let problem = ''; // why the server can't start (for the page), as it said itself — see startProblem

  const brand = () => { try { const s = JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8')); return (s.brand && s.brand.name) || ''; } catch { return ''; } };

  // ------------------------------------------------------------ the "back in a moment" answers
  // (3.0.10: in the visitor's language, as the app is: this page was in English for everyone. The language files are read
  // the first time it's needed, and only its own few texts are kept.)
  let words = null;
  const speak = (req) => {
    try {
      if (!words) {
        const all = new (require('./i18n').I18n)(path.join(path.dirname(script), 'web', 'lang'), () => {});
        for (const [c, l] of all.langs) all.langs.set(c, { text: Object.fromEntries(PAGE_TEXTS.filter((s) => l.text[s]).map((s) => [s, l.text[s]])) });
        words = all;
      }
      const lang = words.pick(req);
      return { lang, t: (s) => words.t(lang, s) };
    } catch { return { lang: 'en', t: (s) => s }; }
  };
  // (3.4.0: nothing in it that a TV of 2016 hasn't: without fetch() it stood there for good, and the turning wheel was made of a
  // colour that browsers only know since 2023. And an error page of a proxy in between isn't the server being back.)
  const inScript = (s) => JSON.stringify(s).replace(/</g, '\\u003c');
  const page = (name, { lang, t }) => `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${name ? esc(name) + ' — ' : ''}${esc(t('Back in a moment'))}</title><meta name="color-scheme" content="dark light">
<style>
:root{--bg:#0b0c10;--fg:#f2f3f5;--dim:#a0a4ad;--accent:#e50914}
@media (prefers-color-scheme: light){:root{--bg:#f6f7f9;--fg:#15171c;--dim:#5b616c}}
html,body{height:100%;margin:0}body{background:#0b0c10;background:var(--bg);color:#f2f3f5;color:var(--fg);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;display:flex;align-items:center;justify-content:center;text-align:center;padding:16px;box-sizing:border-box}
main{max-width:28rem}h1{font-size:1.6rem;margin:.9rem 0 .3rem}p{color:#a0a4ad;color:var(--dim);margin:.3rem 0}
.spin{width:44px;height:44px;margin:0 auto;border-radius:50%;border:4px solid rgba(128,128,128,.3);border-top-color:#e50914;animation:s 1s linear infinite}
@keyframes s{to{transform:rotate(360deg)}}@media (prefers-reduced-motion: reduce){.spin{animation-duration:3s}}
.brand{font-weight:800;color:#e50914;letter-spacing:.01em}
</style></head><body><main>
${name ? `<div class="brand">${esc(name)}</div>` : ''}<div class="spin" role="progressbar" aria-label="${esc(t('Waiting for the server'))}"></div>
<h1>${esc(t('Back in a moment'))}</h1><p>${esc(t('The server is restarting. This page carries on by itself as soon as it’s ready.'))}</p><p class="t" aria-live="polite"></p>
</main><script>
var t0=Date.now(),el=document.querySelector('.t'),h=document.querySelector('h1'),p=document.querySelector('p'),h0=h.textContent,p0=p.textContent;
function tick(){var s=Math.round((Date.now()-t0)/1000);el.textContent=s>20?${inScript(t('Still starting — a big catalogue can take a minute or two.'))}:'';
var x=new XMLHttpRequest();x.open('GET','/__front?'+Date.now(),true);x.timeout=20000;x.ontimeout=x.onerror=function(){setTimeout(tick,3000)};
x.onload=function(){if(x.status<500)return location.reload();setTimeout(tick,2000);var j={};try{j=JSON.parse(x.responseText)}catch(e){return}h.textContent=j.problem?${inScript(t('The server can’t start'))}:h0;p.textContent=j.problem?j.problem+${inScript(' ' + t('Its log says more. This page goes on by itself once it’s put right.'))}:p0;if(j.problem)el.textContent=''};x.send()}
setTimeout(tick,1500);
</script></body></html>`;
  const answer = (req, res) => {
    const url = req.url || '/';
    const h = { 'Retry-After': '5', 'X-Back-Soon': '1', 'Cache-Control': 'no-store', Connection: 'close' }; // (X-Back-Soon: for the Android TV app, which looks again by itself at anybody else's error page)
    if (url.startsWith('/__front')) { res.writeHead(503, { ...h, 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ ready: false, was, since, problem: problem && speak(req).t(problem) })); }
    // (The TV apps ask for it to see whether the server is there: it is, and this page is better than "Nothing answered at
    // http://192.168.…: check the address", which a TV said during an update. 3.4.0)
    if (/^\/icon\.svg(\?|$)/.test(url)) { try { const svg = fs.readFileSync(path.join(path.dirname(script), 'public', 'icon.svg')); res.writeHead(200, { ...h, 'Content-Type': 'image/svg+xml' }); return res.end(req.method === 'HEAD' ? undefined : svg); } catch {} }
    // The app's own requests (and anything that isn't a page): a short "restarting" the app knows to wait on.
    const wantsPage = req.method === 'GET' && !url.startsWith('/api/') && /text\/html/.test(req.headers.accept || '');
    if (!wantsPage) { res.writeHead(503, { ...h, 'Content-Type': 'application/json; charset=utf-8' }); return res.end(JSON.stringify({ error: 'The server is restarting — back in a moment.', restarting: true })); }
    res.writeHead(503, { ...h, 'Content-Type': 'text/html; charset=utf-8' });
    res.end(page(brand(), speak(req)));
  };
  const maint = tls ? https.createServer(tls, answer) : http.createServer(answer);
  maint.keepAliveTimeout = 1000;
  const give = tls ? eitherWay(maint) : (socket) => maint.emit('connection', socket);
  if (tls && tls.files) renewTls(maint, tls.files);

  // ------------------------------------------------------------ the port
  const front = net.createServer({ pauseOnConnect: true }, (socket) => {
    socket.on('error', () => {});
    const local = () => { give(socket); if (!tls) socket.resume(); };
    if (!ready || !child || !child.connected) return local();
    if (handed) {
      const id = ++handedId, to = handed;
      to.set(id, { socket, local });
      const back = () => { if (to.delete(id)) { try { local(); } catch { socket.destroy(); } } };
      try { child.send({ conn: id }, socket, { keepOpen: true }, (err) => { if (err) back(); }); } catch { back(); }
      return;
    }
    try { child.send('conn', socket, (err) => { if (err) { try { local(); } catch { socket.destroy(); } } }); } catch { local(); }
  });
  front.on('error', (e) => {
    const why = startProblem(e, { port, host });
    console.error(why ? why.log : e);
    process.exit(1);
  });
  try { front.listen(port, host); } catch (e) { front.emit('error', e); } // (thrown here: not a number)

  // ------------------------------------------------------------ the server itself
  const start = () => {
    restartTimer = null;
    ready = false;
    handed = null;
    startedAt = Date.now();
    // (In a process group of its own, so whatever it started — conversions, recordings — goes with it when it stops,
    // however it stops.)
    // (Other errors — ENOMEM — are thrown here instead, from a timer: that too ended the front. Tried again shortly.)
    try { child = spawn(process.execPath, [...execArgv, ...extras, script, ...args], { stdio: ['inherit', 'inherit', 'inherit', 'ipc'], env: { ...process.env, IPTV_CHILD: '1', IPTV_FRONT: '1' }, detached: process.platform !== 'win32' }); } catch (e) { child = null; log(`The server could not be started (${e.message}) — trying again in 10 s.`); restartTimer = setTimeout(start, 10e3); return; }
    const pid = child.pid;
    const mine = new Map(); // id → the connections handed to this server that it hasn't taken yet
    const untaken = () => { for (const c of mine.values()) { try { c.local(); } catch { c.socket.destroy(); } } mine.clear(); };
    child.on('message', (m) => {
      if (m && m.took) { const c = mine.get(m.took); if (c) { mine.delete(m.took); c.socket.destroy(); } return; } // (only the front's hold of it)
      if (m && m.ready && m.takes) handed = mine;
      // (Answering isn't the same as staying up: the back-off for crashes resets only after a minute up — below.)
      if (m && m.ready) { ready = was = true; problem = ''; log(`The server is answering (${((Date.now() - since) / 1000).toFixed(0)} s after the site went away).`); }
      // About to stop (an update, a restored backup, shutting down): new visitors get "Back in a moment" from now.
      else if (m && m.stopping) { ready = false; since = Date.now(); }
      else if (m && m.problem) problem = String(m.problem);
    });
    let gone = false;
    const onExit = (code, sig) => {
      gone = true;
      ready = false;
      child = null;
      // (A moment later: what it said last is read first, so one it did take isn't answered twice. 'disconnect' can't be
      // waited for: Node doesn't always say it when the other side is killed.)
      setTimeout(untaken, 100);
      if (pid && process.platform !== 'win32') { try { process.kill(-pid, 'SIGKILL'); } catch {} } // (anything it left running)
      since = Date.now();
      if (stopping) return process.exit(code === null ? 0 : code);
      // (3.2.1: 9 is Node's own "bad option": started again without those it can do without, at once.)
      if (code === 9 && extras.length && Date.now() - startedAt < 10e3) { log(`This Node.js doesn’t know ${extras.join(' or ')}: going on without.`); extras = []; restartTimer = setTimeout(start, 100); return; }
      // Again and again straight after starting: wait longer each time (up to a minute) instead of spinning.
      quickFails = Date.now() - startedAt < 60e3 ? quickFails + 1 : 0;
      // (3.0.10: and the page says so: it promised "Back in a moment" for as long as anybody waited.)
      if (quickFails >= 3 && !problem) problem = 'It stops again each time it’s started.';
      const wait = quickFails > 1 ? Math.min(60e3, 2000 * 2 ** (quickFails - 2)) : 500;
      log(`The server stopped (${sig || 'exit code ' + code}). Starting it again${wait > 1000 ? ` in ${Math.round(wait / 1000)} s` : ''} — visitors see “${problem ? 'The server can’t start' : 'Back in a moment'}” meanwhile.`);
      restartTimer = setTimeout(start, wait);
    };
    child.on('exit', onExit);
    // (Not started at all — EAGAIN/EMFILE/ENFILE/EACCES from spawn — gives 'error' and no 'exit': with no listener the front
    // itself crashed, taking the port with it; now it's handled as a stop, and started again after the usual wait.)
    child.on('error', (e) => { log(`The server could not be started or signalled (${e.message}).`); if (!pid && !gone) onExit(1, null); });
  };
  const stop = (sig) => {
    if (stopping) return;
    stopping = true;
    clearTimeout(restartTimer);
    front.close();
    if (!child) return process.exit(0);
    // (SIGHUP — the terminal it ran in closed — goes on as SIGTERM: the server saves on SIGINT/SIGTERM only, and a
    // SIGHUP passed on as it is ended it at once, losing the settings and progress not yet written to disk.)
    try { child.kill(sig === 'SIGHUP' ? 'SIGTERM' : sig); } catch {}
    // (Should it not stop within 25 s, go anyway: Docker kills everything soon after.)
    setTimeout(() => { try { child && child.kill('SIGKILL'); } catch {} process.exit(0); }, 25000).unref();
  };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => stop(sig));
  // (The front itself going: take the server's process group with it.)
  process.on('exit', () => { if (child && child.pid && process.platform !== 'win32') { try { process.kill(-child.pid, 'SIGKILL'); } catch {} } });
  start();
  return { front, maint, isReady: () => ready };
}

/** In the server (the child): take the connections the front hands over, and say when it's ready for them. */
function attachToFront(server) {
  if (!process.env.IPTV_FRONT || typeof process.send !== 'function') return false;
  const secure = server instanceof https.Server && eitherWay(server);
  process.on('message', (m, socket) => {
    if (m && m.conn && process.connected) { try { process.send({ took: m.conn }, () => {}); } catch {} } // (see `handed`)
    if (!(m === 'conn' || (m && m.conn)) || !socket) return;
    if (secure) return secure(socket);
    server.emit('connection', socket);
    socket.resume();
  });
  // (The front going away — it was stopped hard — means this should go too, saving what it has first.)
  process.on('disconnect', () => { try { process.emit('SIGTERM'); } catch {} setTimeout(() => process.exit(0), 2000).unref(); });
  return true;
}
function tellFrontReady() { try { if (process.send) process.send({ ready: true, takes: true }); } catch {} }
/** In the server: about to stop — the front answers new visitors itself from now on. */
function tellFrontStopping() { try { if (process.env.IPTV_FRONT && process.send && process.connected) process.send({ stopping: true }); } catch {} }

/** In the server: it can't start, and why (for the page). Goes on to `then` once that's said. */
function tellFrontProblem(text, then) {
  let went = false;
  const go = () => { if (!went) { went = true; then(); } };
  try { if (text && process.env.IPTV_FRONT && process.send && process.connected) { process.send({ problem: text }, go); setTimeout(go, 1000); return; } } catch {}
  go();
}

module.exports = { startProblem, readTls, renewTls, tellFrontProblem, startFront, attachToFront, tellFrontReady, tellFrontStopping };
