# Superstation IPTV — Node.js + ffmpeg, nothing else.
FROM node:22-alpine

# (What a registry shows beside the image.)
LABEL org.opencontainers.image.title="Superstation IPTV" \
      org.opencontainers.image.description="Self-hosted IPTV player, TV guide and DVR for your household, in any browser. M3U and Xtream Codes lists, profiles, no app to install." \
      org.opencontainers.image.source="https://github.com/austin-72/superstation-iptv" \
      org.opencontainers.image.licenses="MIT"

# ffmpeg converts formats browsers can't play; tini forwards stop signals; su-exec drops root after fixing the
# data folder's owner. The VAAPI drivers are for optional Intel/AMD hardware transcoding (pass /dev/dri through).
# (Each driver on its own: libva-intel-driver exists only for x86, and asking for both at once on arm64 failed the
# whole command, so the AMD one was left out there too.)
RUN apk add --no-cache ffmpeg tini su-exec tzdata \
 && (apk add --no-cache mesa-va-gallium 2>/dev/null || true) \
 && (apk add --no-cache libva-intel-driver 2>/dev/null || true)

WORKDIR /app
COPY package.json server.js defaults*.json ./
COPY lib ./lib
COPY web ./web
COPY public ./public
COPY extension ./extension
# (The stream relay's script: Admin → Stream relay compares the relay's version with it and sends it as the update.)
COPY relay/relay.js ./relay/relay.js
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh && mkdir -p /data && chown node:node /data

# The port comes from PORT (docker-compose), else "port" in defaults.json, else 8080.
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    DATA_DIR=/data

VOLUME ["/data"]
EXPOSE 8080

# (Over https when HTTPS_CERT/HTTPS_KEY are set — plain http to an https port never answers 200, so the container was
# always "unhealthy" — and on HOST when it's one address rather than all of them. The server's own command-line
# options too — a --port, --host or --https-cert given in CMD — read from its process, so the check asks the port the
# server actually uses: lib/config.js reads them from the command line, and this check has none of its own.)
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "const fs=require('fs');for(const p of fs.readdirSync('/proc')){if(!/^[0-9]+$/.test(p)||+p===process.pid)continue;let a;try{a=fs.readFileSync('/proc/'+p+'/cmdline','utf8').split('\\0')}catch(e){continue}const i=a.findIndex(x=>/(^|\\/)server\\.js$/.test(x));if(i>=0){process.argv.push(...a.slice(i+1));break}}const c=require('/app/lib/config'),s=!!(c.httpsCert&&c.httpsKey);require(s?'https':'http').get({host:['0.0.0.0','::',''].includes(c.host)?'127.0.0.1':c.host,port:c.port,path:'/icon.svg',rejectUnauthorized:false,timeout:4000},r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1)).on('timeout',()=>process.exit(1))"

ENTRYPOINT ["/sbin/tini", "--", "docker-entrypoint.sh"]
CMD ["node", "server.js"]
