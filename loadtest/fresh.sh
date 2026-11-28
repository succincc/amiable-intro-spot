#!/bin/bash
# A fresh local test database: the shim, the stand-in schema, then the
# migrations named as arguments. PGHOST/PGPORT say where (a local server).
set -e
D=$(dirname "$0")
psql -U postgres -q -c "drop database if exists apn_test" -c "create database apn_test"
for f in "$D/supabase-shim.sql" "$D/schema.sql" "$@"; do
  psql -U postgres -d apn_test -v ON_ERROR_STOP=1 -q -f "$f"
done
