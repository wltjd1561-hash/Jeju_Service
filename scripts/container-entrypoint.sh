#!/bin/sh
set -eu
umask 077

if [ "$(id -u)" = '0' ]; then
  # Railway can mount the volume as root. Prepare the app-owned directory before dropping privileges.
  if [ -n "${RAILWAY_ENVIRONMENT_ID:-}" ] && [ "${RAILWAY_VOLUME_MOUNT_PATH:-}" = '/var/lib/jeju-on' ]; then
    chown node:node /var/lib/jeju-on
    chmod 700 /var/lib/jeju-on
  fi
  exec setpriv --reuid=node --regid=node --init-groups -- "$@"
fi

exec "$@"
