'use strict';
/**
 * Docker's question whether the server is well (HEALTHCHECK in the Dockerfile): exit code 0 or 1.
 *
 * Over https when HTTPS_CERT/HTTPS_KEY are set — plain http to an https port never answers 200, so the container was always
 * "unhealthy" — and on HOST when it's one address rather than all of them. The server's own command-line options too — a
 * --port, --host or --https-cert given in CMD — read from its process, so the check asks the port the server really uses:
 * lib/config.js reads them from the command line, and this check has none of its own.
 *
 * (3.4.0: restarting — an update, a restored backup, a crash — is well too, for a quarter of an hour: the front answers
 * meanwhile (lib/front.js) and has the server back in a moment. A big catalogue on a small computer takes longer than the
 * minute and a half after which Docker calls it unhealthy, and what restarts unhealthy containers, or stops sending them
 * visitors, then did that to a server just about to be ready. Not when the front says that it can't start; and the first
 * start, until it has answered once, is "starting" to Docker by itself: --start-period.)
 */
const fs = require('fs');
try {
  for (const p of fs.readdirSync('/proc')) {
    if (!/^[0-9]+$/.test(p) || +p === process.pid) continue;
    let a;
    try { a = fs.readFileSync('/proc/' + p + '/cmdline', 'utf8').split('\0'); } catch { continue; }
    const i = a.findIndex((x) => /(^|\/)server\.js$/.test(x));
    if (i >= 0) { process.argv.push(...a.slice(i + 1).filter(Boolean)); break; }
  }
} catch {}
const c = require('./config');
const https = !!(c.httpsCert && c.httpsKey);
const ask = (path) => new Promise((ok) => {
  require(https ? 'https' : 'http').get({ host: c.ownHost.replace(/^\[|\]$/g, ''), port: c.port, path, rejectUnauthorized: false, timeout: 7000 }, (r) => {
    let t = '';
    r.setEncoding('utf8').on('data', (d) => { if (t.length < 1e4) t += d; }).on('end', () => ok({ status: r.statusCode, text: t })).on('error', () => ok({}));
  }).on('error', () => ok({})).on('timeout', () => ok({}));
});
(async () => {
  const f = await ask('/__front'); // (the front's own, 503; from the server itself, anything else)
  if (f.status === 503) {
    try { const j = JSON.parse(f.text); if (j.ready === false && j.was && !j.problem && Date.now() - j.since < 15 * 60e3) { console.log('restarting'); process.exit(0); } } catch {}
    process.exit(1);
  }
  process.exit((await ask('/icon.svg')).status === 200 ? 0 : 1);
})();
