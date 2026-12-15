#!/usr/bin/env bash
# Recreates the test database from the migrations, then seeds it. Uses TEST_DATABASE_URL.
set -euo pipefail
export PGOPTIONS="--client-min-messages=warning"
URL="${TEST_DATABASE_URL:-postgresql://cyanbay:cyanbay@localhost:5432/cyanbay_test}"
psql "$URL" -q -v ON_ERROR_STOP=1 -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
for f in $(ls -d "$(dirname "$0")"/../prisma/migrations/*/ | sort); do psql "$URL" -q -v ON_ERROR_STOP=1 -f "$f/migration.sql"; done
DATABASE_URL="$URL" npx ts-node --transpile-only "$(dirname "$0")/../prisma/seed.ts" >/dev/null
