#!/usr/bin/env bash
# apx/perf: the daily ceiling migration (20261206140000_daily_cap_300) changes
# only what it says. On a copy of the production structure (DB, built from the
# template TPL): begin_submit's source before and after differs in the two
# fallback literals only; the default is 300; rows at 50 or unset become 300,
# any other cap is kept; applied twice, the same state.
#   PGHOST=... PGPORT=... DB=apx_perf_cap TPL=cmp_tpl2 bash loadtest/dailycap.sh
set -euo pipefail
DB=${DB:-apx_perf_cap}; TPL=${TPL:-cmp_tpl2}; M=supabase/migrations
q() { psql -U postgres -d "$DB" -qtA -v ON_ERROR_STOP=1 -c "$1"; }
psql -U postgres -qc "drop database if exists $DB with (force)" -c "create database $DB template $TPL"
for f in $(ls $M/*.sql | sort); do b=$(basename "$f"); [[ "$b" < 20261129110000 ]] && continue; [[ "$b" == 20261201150000_urgent_notices_live.sql ]] && continue; [[ "$b" == 20261206140000_daily_cap_300.sql ]] && continue; psql -U postgres -d "$DB" -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null; done
before=$(q "select prosrc from pg_proc where proname = 'begin_submit' and pronamespace = 'public'::regnamespace")
# Three synthetic people: the untouched default (50), unset, and their own cap (120); foreign keys off for the seed only.
psql -U postgres -d "$DB" -q -v ON_ERROR_STOP=1 -c "set session_replication_role = replica; insert into public.search_config (user_id, daily_cap) values ('00000000-0000-4000-8000-0000000000c1', 50), ('00000000-0000-4000-8000-0000000000c2', null), ('00000000-0000-4000-8000-0000000000c3', 120);" >/dev/null
psql -U postgres -d "$DB" -q -v ON_ERROR_STOP=1 -f $M/20261206140000_daily_cap_300.sql >/dev/null
s1=$(q "select coalesce(string_agg(user_id::text || ':' || coalesce(daily_cap::text, 'null'), ',' order by user_id), '') from public.search_config")
psql -U postgres -d "$DB" -q -v ON_ERROR_STOP=1 -f $M/20261206140000_daily_cap_300.sql >/dev/null
s2=$(q "select coalesce(string_agg(user_id::text || ':' || coalesce(daily_cap::text, 'null'), ',' order by user_id), '') from public.search_config")
after=$(q "select prosrc from pg_proc where proname = 'begin_submit' and pronamespace = 'public'::regnamespace")
def=$(q "select column_default from information_schema.columns where table_schema = 'public' and table_name = 'search_config' and column_name = 'daily_cap'")
fail=0
[ "$(printf '%s' "$after" | sed 's/coalesce(c.daily_cap, 300)/coalesce(c.daily_cap, 50)/; s/coalesce(cap, 300)/coalesce(cap, 50)/')" = "$before" ] || { echo "FAIL begin_submit differs beyond the literal"; fail=1; }
[ "$(printf '%s' "$after" | grep -c '300')" = 2 ] || { echo "FAIL begin_submit: expected the literal 300 twice"; fail=1; }
[ "$def" = "300" ] || { echo "FAIL default is $def"; fail=1; }
[ "$s1" = "$s2" ] || { echo "FAIL not idempotent"; fail=1; }
[ "$s1" = "00000000-0000-4000-8000-0000000000c1:300,00000000-0000-4000-8000-0000000000c2:300,00000000-0000-4000-8000-0000000000c3:120" ] || { echo "FAIL rows: $s1"; fail=1; }
echo "dailycap: begin_submit equal apart from the literal; default $def; rows after: $(q "select count(*) || ' row(s), caps ' || coalesce(string_agg(distinct coalesce(daily_cap::text,'null'), '/'), '-') from public.search_config"); twice: same"
[ "$fail" = 0 ] && echo "dailycap: PASS" || { echo "dailycap: FAILED"; exit 1; }
