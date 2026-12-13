#!/bin/sh
# Creates the database tables with Prisma (Docker / VPS install).
# The container already runs "prisma db push" at every start, so this is optional.
set -e
docker compose up -d --build
docker compose exec app ./node_modules/.bin/prisma db push --schema=schema.prisma --skip-generate
