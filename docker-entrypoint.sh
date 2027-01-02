#!/bin/sh
# Make sure the data folder is writable by the app user, then drop root.
# (A host folder mounted at /data is often created by Docker as root.)
#
# Changing the owner of every file takes minutes on a shared Windows/macOS drive once the data folder holds a big
# TMDB cache (100,000+ small files), so it's only done when the app can't already write there. Folders and files
# down to two levels are checked (that's quick: the big cache folders themselves are checked, not each file in them).
set -e
DATA="${DATA_DIR:-/data}"
writable() { # user:group
  su-exec "$1" sh -c '[ -w "$1" ] && [ -x "$1" ] || exit 1; for f in "$1"/* "$1"/*/*; do [ -e "$f" ] || continue; [ -w "$f" ] || exit 1; done' sh "$DATA"
}
# Graphics passed in for hardware transcoding (devices: /dev/dri) belong to a group of the host's, "render" or "video", with
# another number on nearly every computer. The app's user wasn't in it, so the chip couldn't be opened and every conversion
# was done by the processor (3.4.0). It joins that group here, in this container only; who it runs as ends up in $WHO.
graphics() { # user, or user:group
  WHO="$1"
  for d in /dev/dri/renderD* /dev/dri/card*; do
    [ -e "$d" ] || continue
    su-exec "$WHO" sh -c '[ -r "$1" ] && [ -w "$1" ]' sh "$d" && continue
    case "$(stat -c %A "$d")" in ????rw*) ;; *) continue ;; esac # (nor can its group)
    gid="$(stat -c %g "$d")"
    group="$(awk -F: -v g="$gid" '$3 == g { print $1; exit }' /etc/group)"
    if [ -z "$group" ]; then group="graphics$gid"; addgroup -g "$gid" "$group" || return 0; fi
    # (Numbers have no list of groups: PUID and PGID get a name for that.)
    case "$WHO" in *:*)
      sed -e "/^host:/d" -e "/^[^:]*:[^:]*:${WHO%:*}:/d" /etc/passwd > /tmp/passwd.new && echo "host:x:${WHO%:*}:${WHO#*:}::/home/node:/bin/sh" >> /tmp/passwd.new && cat /tmp/passwd.new > /etc/passwd || return 0
      rm -f /tmp/passwd.new; WHO=host ;;
    esac
    addgroup "$WHO" "$group" || return 0
    if su-exec "$WHO" sh -c '[ -r "$1" ] && [ -w "$1" ]' sh "$d"; then echo "Graphics: $d can be used by the app (group $gid)."; else echo "Graphics: $d is here, and the app may not open it (it belongs to group $gid)."; fi
  done
}
if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA"
  if [ -n "$PUID" ] || [ -n "$PGID" ]; then
    # Run as a specific host user, e.g. PUID=1000 PGID=1000
    U="${PUID:-1000}"; G="${PGID:-$U}"
    writable "$U:$G" || { echo "Giving $U:$G the data folder (once)…"; chown -R "$U:$G" "$DATA" 2>/dev/null || true; }
    graphics "$U:$G" || true
    exec su-exec "$WHO" "$@"
  fi
  writable node:node || { echo "Giving the app user the data folder (once)…"; chown -R node:node "$DATA" 2>/dev/null || true; }
  graphics node || true
  exec su-exec "$WHO" "$@"
fi
exec "$@"
