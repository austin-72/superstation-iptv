/* If the app can't start on this device (a browser too old to read it, a file that didn't load), tell the server: Admin → Error reports.
   (A file of its own, not a script written into the page: the page's security policy only runs scripts that come from this server.) */
/* (3.1.1) The font in one file for each weight, where the one that holds them all is drawn wrong: Chrome before 79 (TVs up to
   2020 or so), a PlayStation, and any other that was found to (compat.js): web/css/p28.css. */
(function(){try{var u=navigator.userAgent,m=/Chrom(?:e|ium)\/(\d+)/.exec(u);if(/PlayStation/.test(u)||m&&+m[1]<79||localStorage.getItem('ip.font')==='plain')document.documentElement.className+=' plain-font'}catch(e){}})();
/* (3.4.0) The look this device had last (themes.js), on before anything is drawn: the page began dark, and a light look came with
   the app's script, seconds later on a phone that had been away: a flash at every start. ("Match my device": only when it fits.) */
(function(){try{var p=JSON.parse(localStorage.getItem('ip.paint')||'null'),r=document.documentElement,k,m;if(!p||!p.c||p.auto&&matchMedia('(prefers-color-scheme: light)').matches===!!p.dark)return;
for(k in p.c)r.style.setProperty('--'+k,p.c[k]);r.style.colorScheme=p.dark?'dark':'light';if(!p.dark)r.className+=' theme-light';m=document.querySelector('meta[name=theme-color]');if(m)m.content=p.c.bg}catch(e){}})();
if(navigator.standalone)document.documentElement.className+=' ios-app'; /* (installed on an iPhone or iPad: p29.css) */
/* (3.0.10) A device that goes straight back into its profile (main.js: "again"): what the app asks the server first is asked
   now, side by side, while the app itself is still being fetched and read (seconds on a TV) — it was one thing after
   another: who's here, then their data, then the catalogue. Taken by the app when it gets there: core.js V.askedAhead. */
(function(){try{var g=JSON.parse(localStorage.getItem('ip.again')||'null'),q,i,l;if(!g||!g.p||!window.fetch||!window.Promise||/[?&]stay\b/.test(location.search))return;
q=window._ahead={at:Date.now()};l=['/api/boot','/api/me'].concat(g.lite?['/api/catalog?lite=1']:[]);
for(i=0;i<l.length;i++){q[l[i]]=fetch(l[i],{headers:{'X-App':'1','X-Pid':String(g.p)},credentials:'same-origin'});q[l[i]]['catch'](function(){})}}catch(e){}})();
(function(){var V0='';try{var me=document.currentScript||document.getElementsByTagName('script')[0];V0=(/[?&]v=([\w.-]+)/.exec((me&&me.src)||'')||[])[1]||''}catch(q){}
/* (3.0.10: the app's own script or styles not to be had just as the page opens — the server going down for an update, a proxy's
   error page: nothing asked for them again, and a TV showed the spinner until somebody closed the browser. The script: waited
   for, and the page opened again once it's there. The styles: asked for again. Over http there's no saved copy to stand in.) */
var again=function(u,then){setTimeout(function(){var x=new XMLHttpRequest();x.open('GET',u,true);x.onload=function(){if(x.status===200)then();else again(u,then)};x.timeout=90000;x.ontimeout=x.onerror=function(){again(u,then)};x.send()},4000)};
window.addEventListener('error',function(e){var t=e&&e.target;if(t&&t.tagName==='SCRIPT'&&/\/app\.js\?v=/.test(t.src||''))again(t.src,function(){location.reload()})},true);
/* (The styles are asked for before this runs, so their failing may have gone unheard: looked at once the page has loaded.) */
window.addEventListener('load',function(){var l=document.querySelector('link[href*="/app.css?v="]'),none=!l||!l.sheet;try{none=none||!l.sheet.cssRules.length}catch(q){none=1/*(Chrome: a sheet that didn't come has rules nobody may read)*/}if(l&&none)again(l.href,function(){var n=document.createElement('link');n.rel='stylesheet';n.href=l.href;l.parentNode.replaceChild(n,l)})});
/* (3.0.10: the script that came is the one from before this version — the service worker's kept copy, the new one not to be had
   just then. That one takes itself for the new app, going by the page, and stayed for as long as the page was open. Newer ones
   see to it themselves: realtime.js V.checkApp. Waited for, and the page opened again, once, when nothing is playing.) */
window.addEventListener('load',function(){if(!window.V||window.APP_V||!V0)return;try{if(sessionStorage.getItem('ip.early')===V0)return}catch(q){return}
var look=function(){setTimeout(function(){var x=new XMLHttpRequest(),w=window.V.watch;if(w&&w.it||document.querySelector('dialog[open]'))return look();x.open('GET','/app.js?v='+V0,true);
x.onload=function(){if(x.status!==200||x.responseText.indexOf('APP_V="'+V0+'"')<0)return look();w=window.V.watch;if(w&&w.it)return look();try{sessionStorage.setItem('ip.early',V0)}catch(q){return}location.reload()};x.timeout=90000;x.ontimeout=x.onerror=look;x.send()},5000)};look()});
/* (3.0.10: and the styles: seen in Chrome after 3.0.9 was updated while they couldn't be had: the new page and script with the
   styles of before, also after it was opened again. The new ones are put beside them once they come, by another address:
   what's kept under theirs may be the old ones.) */
window.addEventListener('load',function(){var l=document.querySelector('link[href*="/app.css?v="]'),v,n=0;try{if(!l||!l.sheet||!l.sheet.cssRules.length||!V0||!CSS.supports('--a','0'))return;v=getComputedStyle(document.documentElement).getPropertyValue('--app-v').trim()}catch(q){return}if(v===V0)return;
var look=function(){setTimeout(function(){var x=new XMLHttpRequest();x.open('GET',l.href+'&again=1',true);x.timeout=90000;x.onload=function(){var t=x.responseText||'';if(x.status===200&&t.indexOf('--app-v:'+V0)>=0){var k=document.createElement('link');k.rel='stylesheet';k.href=l.href+'&again=1';k.onload=function(){if(l.parentNode)l.parentNode.removeChild(l)};l.parentNode.insertBefore(k,l.nextSibling)}else if(x.status!==200||t.indexOf('--app-v:')<0)look()};
x.ontimeout=x.onerror=look;x.send()},Math.min(60000,1000*Math.pow(2,n++)))};look()});
var E=[];window.onerror=function(m,f,l,c,e){if(E.length<5)E.push({message:String(m),stack:(e&&e.stack)||'',source:{file:f,line:l,col:c}})};
setTimeout(function(){if(window.V&&window.V._errorsReady)return;try{var r=[],i,e,x=new XMLHttpRequest();for(i=0;i<(E.length||1);i++){e=E[i]||{message:'The app didn\u2019t start in 30 seconds (no error was reported)'};r.push({kind:'startup',v:V0,message:e.message,stack:e.stack,source:e.source,page:location.hash,count:1,ctx:{ua:navigator.userAgent,screen:screen.width+'x'+screen.height,viewport:window.innerWidth+'x'+window.innerHeight,state:document.readyState},crumbs:[],extra:{appRan:!!window.V}})}
x.open('POST','/api/client-errors');x.setRequestHeader('X-App','1');x.setRequestHeader('Content-Type','application/json');x.send(JSON.stringify({reports:r}))}catch(z){}},30000)})();
