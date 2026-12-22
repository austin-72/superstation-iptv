'use strict';
/**
 * Loads the server's own files quicker (3.0.10). Node looks for each of them, and for a package.json beside and above
 * it, with some eight questions to the disk, then reads it 8 KB at a time: over a thousand small operations for the
 * ninety files here, one after another before anything is answered. On a slow or cold disk that was seconds of every
 * start. Here the folder is listed once and each file is read in one go; everything else about them is Node's as ever.
 */
const Module = require('module');
const fs = require('fs');
const path = require('path');

const LIB = __dirname, ROOT = path.dirname(__dirname);
let names = new Set();
try { names = new Set(fs.readdirSync(LIB)); } catch {}
const file = (dir, r) => {
  const n = dir === LIB && r.startsWith('./') ? r.slice(2) : dir === ROOT && r.startsWith('./lib/') ? r.slice(6) : '';
  return n && names.has(n + '.js') ? path.join(LIB, n + '.js') : '';
};

const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...rest) {
  return (parent && typeof request === 'string' && file(parent.path, request)) || resolve.call(this, request, parent, ...rest);
};
const js = Module._extensions['.js'];
Module._extensions['.js'] = function (module, filename) {
  if (path.dirname(filename) !== LIB) return js(module, filename);
  module._compile(fs.readFileSync(filename).toString('utf8'), filename);
};
