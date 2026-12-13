#!/bin/sh
# Runs as root only to fix folder owners (Render disks are mounted as root),
# then starts the app as the non-root "builder" user.
set -e

STORAGE="${STORAGE_DIR:-/var/mht-storage}"
TMP_BUILDS="${BUILD_TMP_DIR:-/tmp/mht-builds}"

mkdir -p "$STORAGE" "$TMP_BUILDS"
chown -R builder:builder "$STORAGE" "$TMP_BUILDS"

# HOME is set explicitly so Android tools can write their settings folder.
exec runuser -u builder -- env HOME=/home/builder sh -c './node_modules/.bin/prisma db push --schema=schema.prisma --skip-generate && exec node server.js'
