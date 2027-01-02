'use strict';
/**
 * An Xtream Codes account's answers read, put together, turned into entries and saved — on another thread
 * (lib/lists.js _xtRefreshBeside). A big provider's answers are hundreds of megabytes of JSON with 300,000 entries:
 * reading them on the server's only thread held everyone's pages and streams up for seconds at a time, for minutes,
 * every time a list was refreshed. The entries come back a slice at a time, as lib/listworker.js sends them.
 *
 * (pack: what the catalogue's items go by — made here then, packed, all in the head's message: lib/catalog.js packItems.)
 *
 * workerData: { list, info, texts: [{ b: bytes } | { t: text } | { e: message }] × 6, saved: the saved copy's file, out: where to write }
 * Messages: { head } then { items } (the next when asked) then { done } — or { fail: message } (the refresh's own
 * error: told to the admin) or { error: message } (this thread went wrong: the server does it itself).
 */
const { parentPort, workerData } = require('worker_threads');
const fs = require('fs');

const SLICE = 25000;
let stage = 'start';
try {
  const { Lists, xtAssemble, xtParse, sampleUrls, numberSample } = require('./lists');
  const { list, info, texts, saved, out } = workerData;
  const textOf = (x) => (x.b ? require('./parse').decodeText(x.b).trim() : x.t);
  const res = texts.map((x) => { const r = x.e ? new Error(x.e) : xtParse(textOf(x)); x.b = null; return r; });
  let prev;
  const savedCopy = () => {
    if (prev === undefined) {
      prev = null;
      if (!(list.status && list.status.other)) try { const d = JSON.parse(fs.readFileSync(saved, 'utf8')); if (d && d.cats && !d.m3u) prev = d; } catch {}
    }
    return prev;
  };
  const problems = [];
  stage = 'assemble';
  let data;
  try { data = xtAssemble(info, res, savedCopy, problems, list); } catch (e) { parentPort.postMessage({ fail: e.message }); throw null; }
  stage = 'entries';
  // (Only the part of a Lists that turns an account's answers into entries: it uses nothing else of it.)
  const lists = Object.create(Lists.prototype);
  const parsed = lists._xtItems(list, data);
  // The saved copy, a slice at a time (one string of it all would need a second copy of it in memory).
  stage = 'save';
  if (parsed.items.length) {
    const fd = fs.openSync(out, 'w');
    try {
      let first = true;
      fs.writeSync(fd, '{');
      for (const k of Object.keys(data)) {
        const v = data[k];
        if (v === undefined) continue;
        fs.writeSync(fd, (first ? '' : ',') + JSON.stringify(k) + ':');
        first = false;
        if (Array.isArray(v) && v.length > 2000) {
          fs.writeSync(fd, '[');
          for (let i = 0; i < v.length; i += 2000) fs.writeSync(fd, (i ? ',' : '') + v.slice(i, i + 2000).map((x) => (x === undefined ? 'null' : JSON.stringify(x))).join(','));
          fs.writeSync(fd, ']');
        } else fs.writeSync(fd, JSON.stringify(v));
      }
      fs.writeSync(fd, '}');
    } finally { fs.closeSync(fd); }
  }
  const items = parsed.items;
  parsed.numbers = numberSample(items, workerData.numbers);
  if (workerData.pack) {
    stage = 'pack';
    const pack = require('./catalog').packItems(list, items, workerData.pack);
    parentPort.postMessage({ head: { ...parsed, items: undefined, count: items.length, problems, urls: sampleUrls(items) }, pack }, pack.parts.map((b) => b.buffer));
    parentPort.close();
    return;
  }
  parentPort.postMessage({ head: { ...parsed, items: undefined, count: items.length, problems } });
  let i = 0;
  const next = () => {
    if (i >= items.length) { parentPort.postMessage({ done: true }); parentPort.close(); return; }
    parentPort.postMessage({ items: items.slice(i, i + SLICE) });
    i += SLICE;
  };
  parentPort.on('message', next);
  next();
} catch (e) {
  if (e !== null) parentPort.postMessage({ error: `${stage}: ${e && e.message ? e.message : String(e)}` });
  else parentPort.close();
}
