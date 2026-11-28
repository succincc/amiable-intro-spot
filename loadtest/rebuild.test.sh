#!/bin/bash
# A structure exported, rebuilt into an empty database from the SQL alone,
# exported again and compared part by part (rebuild.mjs). Local Postgres.
# With no argument the structure is the stand-in's own (fresh.sh and the
# migrations named after it); with RECORDED=<schema.json>, a recorded one.
set -euo pipefail
D=$(cd "$(dirname "$0")" && pwd)
T=$(mktemp -d)
OWNER=00000000-0000-4000-8000-000000000001
export_from() {
  psql -U postgres -d "$1" -qtA -c "insert into auth.users(id) values ('$OWNER') on conflict do nothing; insert into public.app_owner values ('$OWNER') on conflict do nothing;" >/dev/null
  psql -U postgres -d "$1" -qtA -c "set request.jwt.claim.sub='$OWNER'; set role authenticated; select public.schema_export();" | tail -1 > "$2"
}
if [ -n "${RECORDED:-}" ]; then
  cp "$RECORDED" "$T/before.json"
else
  "$D/fresh.sh" "$@" >/dev/null 2>&1
  export_from apn_test "$T/before.json"
fi
node "$D/../rebuild.mjs" sql "$T/before.json" > "$T/rebuild.sql"
psql -U postgres -q -c "drop database if exists apn_rebuilt" -c "create database apn_rebuilt"
psql -U postgres -d apn_rebuilt -q -f "$D/supabase-shim.sql" >/dev/null 2>&1
psql -U postgres -d apn_rebuilt -v ON_ERROR_STOP=1 -q -f "$T/rebuild.sql" 2>&1 | grep -v "NOTICE\|wal_level\|HINT" || true
export_from apn_rebuilt "$T/after.json"
echo "rebuild SQL: $(wc -l < "$T/rebuild.sql") lines"
node "$D/../rebuild.mjs" compare "$T/before.json" "$T/after.json"
