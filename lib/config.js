'use strict';
const fs = require('fs');
const path = require('path');

// (3.4.0: also as --port=8081: that was passed over without a word, and the server was on 8080.)
function arg(name) {
  const i = process.argv.findIndex((a, n) => n > 1 && (a === '--' + name || a.startsWith(`--${name}=`)));
  return i < 0 ? undefined : process.argv[i].includes('=') ? process.argv[i].slice(name.length + 3) : process.argv[i + 1];
}
// (3.4.0: the quotes of TZ="Europe/Paris" are part of it in a file given with docker run --env-file, and in a compose
// file's list. With them it was no time zone, TRUST_PROXY wasn't on, and the port no number. SITE_PASSWORD isn't here: whoever
// has it that way signs in with the quotes. Put right for everything that reads them, and for the server the front starts.)
for (const k of ['PORT', 'HOST', 'DATA_DIR', 'TZ', 'ALLOWED_HOSTS', 'TRUST_PROXY', 'CSP', 'HTTPS_CERT', 'HTTPS_KEY', 'HWACCEL', 'VAAPI_DEVICE', 'FFMPEG_PATH', 'FFPROBE_PATH', 'MAX_MEMORY_MB', 'SELF_RESTART', 'CONVERT_TMP', 'WHISPER_BIN', 'WHISPER_MODEL']) {
  const m = /^\s*(["'])(.*)\1\s*$/.exec(process.env[k] || '');
  if (m) process.env[k] = m[2];
}
/** An address someone wrote as the browser shows it ("https://tv.example.com/") is its name. */
const hostName = (s) => String(s).trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '');

const host = arg('host') || process.env.HOST || '0.0.0.0';
const root = path.resolve(__dirname, '..');
// Optional defaults shipped next to the app (e.g. a preset brand name). Anything here can be changed in Admin.
let presets = {};
try {
  presets = JSON.parse(fs.readFileSync(path.join(root, 'defaults.json'), 'utf8'));
} catch (e) {
  // A missing file is fine; a broken one would silently drop the brand, port and allowed hosts, so say so loudly.
  if (e.code !== 'ENOENT') console.error('\n  !! defaults.json could not be read and is being IGNORED: ' + e.message + '\n     (often a missing comma between lines, or a comma after the last one)\n');
}

module.exports = {
  root,
  presets,
  version: require('../package.json').version,
  port: parseInt(arg('port') || process.env.PORT || presets.port || '8080', 10),
  // Every page needs the site password, so it listens on the whole network by default.
  host,
  // …and where it reaches itself: conversions read a portal's channels, and what needs it, through the server.
  ownHost: ['0.0.0.0', '::', ''].includes(host) ? '127.0.0.1' : host.includes(':') ? `[${host}]` : host,
  dataDir: path.resolve(arg('data') || process.env.DATA_DIR || path.join(root, 'data')),
  ffmpeg: process.env.FFMPEG_PATH || 'ffmpeg',
  ffprobe: process.env.FFPROBE_PATH || 'ffprobe',
  // HTTPS: give a certificate and key (PEM files) to serve https directly.
  httpsCert: process.env.HTTPS_CERT || arg('https-cert') || '',
  httpsKey: process.env.HTTPS_KEY || arg('https-key') || '',
  // Behind a reverse proxy (Caddy, nginx, Traefik…): trust X-Forwarded-* headers.
  trustProxy: /^(1|true|yes)$/i.test(process.env.TRUST_PROXY || '') || presets.trustProxy === true,
  allowedHosts: [...(process.env.ALLOWED_HOSTS || '').split(','), ...(Array.isArray(presets.allowedHosts) ? presets.allowedHosts : [])].map(hostName).filter(Boolean),
  // The Content-Security-Policy and frame protection every page is sent (server.js): on unless switched off — CSP=off,
  // or "csp": false in defaults.json — should a device or a proxy in front ever need it gone.
  csp: !(/^(0|off|false|no)$/i.test(process.env.CSP || '') || presets.csp === false),
  tmdbBase: process.env.TMDB_BASE || 'https://api.themoviedb.org/3',
  hwaccel: process.env.HWACCEL || '', // '', 'vaapi', 'nvenc', 'qsv', 'videotoolbox'
  vaapiDevice: process.env.VAAPI_DEVICE || '/dev/dri/renderD128',
};
