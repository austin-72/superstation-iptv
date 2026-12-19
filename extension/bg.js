// Adds "Access-Control-Allow-Origin: *" to responses for requests made BY the Superstation IPTV app pages only,
// so the app's web player can read streams from providers that don't allow web players. Nothing else is touched.
var api = typeof browser !== 'undefined' ? browser : chrome;
// The app's own address, written in by the server when the helper is downloaded from it (so that one needs no question).
var PRESET = [];
var HOST_RE = /^[a-z0-9.\-\[\]:]+$/i;

function apply(hosts) {
  var rules = hosts.length ? [{
    id: 1,
    priority: 1,
    action: {
      type: 'modifyHeaders',
      responseHeaders: [
        { header: 'access-control-allow-origin', operation: 'set', value: '*' },
        { header: 'access-control-expose-headers', operation: 'set', value: '*' }
      ]
    },
    condition: { initiatorDomains: hosts, resourceTypes: ['xmlhttprequest', 'media', 'other'] }
  }] : [];
  return api.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [1], addRules: rules });
}

api.runtime.onMessage.addListener(function (msg, sender, reply) {
  // The site is taken from where the message really came from (a page our content script runs in), not from what
  // the message says. Any website can carry the app's <meta> tag, so a site that isn't already known is only added
  // once the person has said yes to it (msg.allow, after the content script asked them); otherwise any page could
  // make itself able to read every other site's and the local network's answers.
  var app = '';
  try { app = sender && sender.tab && sender.url ? new URL(sender.url).hostname : ''; } catch (e) {}
  if (!msg || !app || !HOST_RE.test(app)) return;
  // (One at a time: two app tabs opening together each read the list and the second's save dropped the first's site.)
  queue = queue.then(function () { return new Promise(function (settle) { handle(msg, app, function (r) { settle(); reply(r); }); }); });
  return true;
});

var queue = Promise.resolve();
function handle(msg, app, reply) {
  api.storage.local.get('hosts', function (d) {
    var hosts = (d && d.hosts) || [];
    var fail = function () { reply({ ok: false }); };
    var done = function () { reply({ ok: true }); };
    if (hosts.indexOf(app) >= 0) return apply(hosts).then(done, fail);
    if (!msg.allow && PRESET.indexOf(app) < 0) return reply({ ok: false, ask: true });
    // (Saved only once the browser has taken the rule — it keeps the old one when it refuses: a name it refuses
    // would otherwise stay in the list and make every later update fail, for every site.)
    var next = hosts.concat([app]);
    apply(next).then(function () { api.storage.local.set({ hosts: next }, done); }, fail);
  });
}
