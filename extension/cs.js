// Runs on every page but only acts on the Superstation IPTV app (it carries <meta name="iptv-direct-streams">).
(function () {
  if (!document.querySelector('meta[name="iptv-direct-streams"]')) return;
  var api = typeof browser !== 'undefined' ? browser : chrome;
  var asked = 'iptv-direct-asked';
  var send = function (msg) {
    try {
      api.runtime.sendMessage(msg, function (r) {
        if (r && r.ok) { document.documentElement.setAttribute('data-iptv-direct', '1'); return; }
        // A site the helper doesn't know yet: any website could carry the tag, so the person says whether it's theirs
        // (once per tab, so saying no doesn't bring the question back on every page).
        if (!r || !r.ask || msg.allow) return;
        // (Not while the page is hidden: Chrome may load an address typed in the bar ahead, unseen (prerendering), and
        // there confirm() answers "no" at once without showing anything — the tab would then never be asked again.)
        if (document.prerendering || document.hidden) {
          var later = function () {
            if (document.prerendering || document.hidden) return;
            document.removeEventListener('visibilitychange', later);
            document.removeEventListener('prerenderingchange', later);
            send(msg);
          };
          document.addEventListener('visibilitychange', later);
          document.addEventListener('prerenderingchange', later);
          return;
        }
        try { if (sessionStorage.getItem(asked)) return; sessionStorage.setItem(asked, '1'); } catch (e) {}
        // (In the language of the app's page: the one it asks about.)
        var words = /^fr/i.test(document.documentElement.lang || '') ? 'Assistant de diffusion directe\u00a0: ' + location.hostname + ' est-il votre propre site IPTV\u00a0?\n\nOK permet à ce site de lire les flux directement depuis les fournisseurs. N’acceptez que pour un site que vous gérez ou auquel vous faites confiance.'
          : 'Direct Streams helper: is ' + location.hostname + ' your own IPTV app?\n\nOK lets this site play streams straight from the providers. Only say yes to a site you run or trust.';
        if (window.confirm(words)) send({ allow: true });
      });
    } catch (e) {}
  };
  send({ app: location.hostname });
})();
