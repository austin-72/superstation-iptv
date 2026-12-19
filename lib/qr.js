'use strict';
// QR codes as SVG (lib/qrcode.js: QR Code Generator by Kazuhiko Arase, MIT licence).
const qrcode = require('./qrcode');
// (Text as UTF-8: the library's default keeps only the low byte of each character, so an address with an accented
// letter or an IDN host in it scanned as a different, broken address.)
qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];

/** An SVG QR code for some text (a web address). */
function qrSvg(text, { size = 220, dark = '#000', light = '#fff' } = {}) {
  const q = qrcode(0, 'M');
  q.addData(String(text));
  q.make();
  const n = q.getModuleCount(), quiet = 2, total = n + quiet * 2;
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + quiet} ${y + quiet}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${size}" height="${size}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="${light}"/><path d="${d}" fill="${dark}"/></svg>`;
}

/** The same as text for a terminal (half blocks: two rows of the code to a line), for the start-up message. */
function qrTerminal(text) {
  const q = qrcode(0, 'L');
  q.addData(String(text));
  q.make();
  return q.createASCII(1, 2);
}

module.exports = { qrSvg, qrTerminal };
