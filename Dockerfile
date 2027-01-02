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
# (The stream relay's script: Admin → Network & proxies → Stream relay compares the relay's version with it and sends it as the update.)
COPY relay/relay.js ./relay/relay.js
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
# (Built on Windows, it may come with Windows line endings, and then nothing starts.)
RUN sed -i 's/\r$//' /usr/local/bin/docker-entrypoint.sh && chmod +x /usr/local/bin/docker-entrypoint.sh && mkdir -p /data && chown node:node /data

# The port comes from PORT (docker-compose), else "port" in defaults.json, else 8080.
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    DATA_DIR=/data

VOLUME ["/data"]
EXPOSE 8080

# (What it asks, and when a server that's restarting is well: lib/healthcheck.js. The start period is long for a big
# catalogue on a small computer: until it has answered once it's "starting" that long, not "unhealthy".)
HEALTHCHECK --interval=30s --timeout=10s --start-period=10m --retries=3 CMD ["node", "/app/lib/healthcheck.js"]

ENTRYPOINT ["/sbin/tini", "--", "docker-entrypoint.sh"]
CMD ["node", "server.js"]
