#!/usr/bin/env bash
# apx/perf: the optional daily cap (migration 20261206140000_daily_cap_optional)
# changes only what it says. On a copy of the production structure (DB, from
# template TPL), every migration since 20261129110000 applied first:
#   - begin_submit's source before and after differs in the cap logic only;
#   - the default is gone (NULL: no personal limit); 50 -> NULL; NULL, 2 and
#     300 kept; applied twice, the same state;
#   - behaviour: a numeric cap still refuses at that many presses today; NULL
#     goes past any count; the runaway circuit (600 presses in the last hour)
#     refuses for everyone; a posting already pressed is still 'pressed'.
#   PGHOST=... PGPORT=... DB=apx_perf_cap TPL=cmp_tpl2 bash loadtest/dailycap.sh
set -euo pipefail
DB=${DB:-apx_perf_cap}; TPL=${TPL:-cmp_tpl2}; M=supabase/migrations; MIG=$M/20261206140000_daily_cap_optional.sql
q() { psql -U postgres -d "$DB" -qtA -v ON_ERROR_STOP=1 -c "$1"; }
psql -U postgres -qc "drop database if exists $DB with (force)" -c "create database $DB template $TPL"
for f in $(ls $M/*.sql | sort); do b=$(basename "$f"); [[ "$b" < 20261129110000 ]] && continue; [[ "$b" == 20261201150000_urgent_notices_live.sql ]] && continue; [[ "$f" == "$MIG" ]] && continue; psql -U postgres -d "$DB" -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>&1; done
before=$(q "select prosrc from pg_proc where proname = 'begin_submit' and pronamespace = 'public'::regnamespace")
U() { printf '00000000-0000-4000-8000-0000000000%s' "$1"; }
# Four synthetic people: the old default (50), unset, their own 2, the owner-like 300. Foreign keys off for the seed only.
q "set session_replication_role = replica; insert into public.search_config (user_id, daily_cap) values ('$(U c1)', 50), ('$(U c2)', null), ('$(U c3)', 2), ('$(U c4)', 300);" >/dev/null
psql -U postgres -d "$DB" -q -v ON_ERROR_STOP=1 -f $MIG >/dev/null
rows() { q "select string_agg(right(user_id::text, 2) || ':' || coalesce(daily_cap::text, 'null'), ',' order by user_id) from public.search_config"; }
s1=$(rows); psql -U postgres -d "$DB" -q -v ON_ERROR_STOP=1 -f $MIG >/dev/null; s2=$(rows)
after=$(q "select prosrc from pg_proc where proname = 'begin_submit' and pronamespace = 'public'::regnamespace")
def=$(q "select coalesce(column_default, 'none') from information_schema.columns where table_schema = 'public' and table_name = 'search_config' and column_name = 'daily_cap'")
fail=0
# Text: undo the two known changes on "after" and it must be "before" exactly.
undone=$(printf '%s' "$after" | python3 -c '
import sys
s = sys.stdin.read()
s = s.replace("  select c.daily_cap into cap from public.search_config c where c.user_id = me limit 1;\n", "  select coalesce(c.daily_cap, 50) into cap from public.search_config c where c.user_id = me limit 1;\n  cap := coalesce(cap, 50);\n")
i = s.index("  if cap is not null and pressed >= cap then")
j = s.index("  update public.jobs", i)
s = s[:i] + "  if pressed >= cap then\n    return \x27cap\x27;\n  end if;\n" + s[j:]
sys.stdout.write(s)')
[ "$undone" = "$before" ] || { echo "FAIL begin_submit differs beyond the cap logic"; fail=1; }
[ "$def" = "none" ] || { echo "FAIL default is $def"; fail=1; }
[ "$s1" = "$s2" ] || { echo "FAIL not idempotent"; fail=1; }
[ "$s1" = "c1:null,c2:null,c3:2,c4:300" ] || { echo "FAIL rows: $s1"; fail=1; }
# Behaviour, as each person (auth.uid from the request's claims), p_watched false (STOP is read only when watched).
job() { q "set session_replication_role = replica; insert into public.jobs (user_id, url, title, company, status, $2) values ('$(U "$1")', 'https://example.test/' || gen_random_uuid(), 'Synthetic', 'Synthetic', $3) returning id" | head -1; }
press() { q "set request.jwt.claims = '{\"sub\":\"$(U "$1")\",\"role\":\"authenticated\"}'; set request.jwt.claim.sub = '$(U "$1")'; select public.begin_submit('$2', false)" | tail -1; }
for k in 1 2; do job c3 "submitted_at" "'applied', date_trunc('day', now()) + interval '1 minute'" >/dev/null; done
for k in 1 2 3 4 5; do job c1 "submitted_at" "'applied', date_trunc('day', now()) + interval '1 minute'" >/dev/null; done
q "set session_replication_role = replica; insert into public.jobs (user_id, url, title, company, status, submitted_at) select '$(U c2)', 'https://example.test/r' || g, 'Synthetic', 'Synthetic', 'applied', now() - interval '10 minutes' from generate_series(1, 600) g" >/dev/null
r3=$(press c3 "$(job c3 "attempts" "'applying', 1")"); r1=$(press c1 "$(job c1 "attempts" "'applying', 1")"); r2=$(press c2 "$(job c2 "attempts" "'applying', 1")")
pj=$(job c4 "submitted_at" "'applying', now()"); r4=$(press c4 "$pj")
[ "$r3" = cap ] || { echo "FAIL numeric cap 2 with 2 pressed: $r3"; fail=1; }
[ "$r1" = go ] || { echo "FAIL no personal limit with 5 pressed: $r1"; fail=1; }
[ "$r2" = cap ] || { echo "FAIL runaway circuit at 600 in an hour: $r2"; fail=1; }
[ "$r4" = pressed ] || { echo "FAIL an already pressed posting: $r4"; fail=1; }
echo "dailycap: begin_submit equal apart from the cap logic; default $def; rows $s1 (twice: same); presses: cap 2 -> $r3, no limit -> $r1, runaway -> $r2, pressed again -> $r4"
[ "$fail" = 0 ] && echo "dailycap: PASS" || { echo "dailycap: FAILED"; exit 1; }
