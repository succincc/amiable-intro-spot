#!/bin/bash
# The fast lane's claim under a race: eight workers on one person's queue at
# once, and a second person's queue beside it. Every posting is taken once,
# the cap (20) is never passed by any number of workers, the other person's
# queue is left alone. A database name as the argument (production structure
# with migration 20261129060000 applied). Counts only.
set -euo pipefail
DB=$1
A=00000000-0000-4000-8000-0000000000a1
B=00000000-0000-4000-8000-0000000000b1
psql -U postgres -d "$DB" -v ON_ERROR_STOP=1 -q <<SQL
insert into auth.users (id, email) values ('$A', 'a@example.test'), ('$B', 'b@example.test');
insert into public.members (user_id, email, full_name, status) values ('$A', 'a@example.test', 'A Example', 'approved'), ('$B', 'b@example.test', 'B Example', 'approved');
insert into public.search_config (id, user_id, auto_apply_score, daily_cap) values (1, '$A', 7, 20), (1, '$B', 7, 300);
insert into public.jobs (url, title, status, score, posted_at, user_id)
  select 'r/' || g, 't', 'queued', 1 + g % 10, now() - (g % 96) * interval '1 hour', '$A' from generate_series(1, 120) g;
insert into public.jobs (url, title, status, score, posted_at, user_id)
  select 'r/' || g, 't', 'queued', 1 + g % 10, now() - (g % 96) * interval '1 hour', '$B' from generate_series(1, 40) g;
SQL
D=$(dirname "$0")
T=$(mktemp -d)
pids=()
for w in 1 2 3 4 5 6 7 8; do
  psql -U postgres -d "$DB" -v ON_ERROR_STOP=1 -q -v person="$A" -f "$D/fastlane.race.sql" 2>"$T/race-$w.txt" &
  pids+=($!)
done
for p in "${pids[@]}"; do wait "$p"; done
won=$(cat "$T"/race-*.txt | grep -o 'WON [0-9]*' | awk '{s+=$2} END {print s}')
got=$(psql -U postgres -d "$DB" -qtA -c "select count(*) filter (where status = 'applied') || ' ' || count(*) filter (where status = 'applying') || ' ' || max(attempts) || ' ' || count(*) filter (where status = 'queued') from public.jobs where user_id = '$A'")
other=$(psql -U postgres -d "$DB" -qtA -c "select count(*) from public.jobs where user_id = '$B' and status <> 'queued'")
read -r sent inhand most left <<<"$got"
echo "race: claimed $won, sent $sent, in hand $inhand, most attempts on one posting $most, still queued $left, other person's touched $other"
[ "$won" = "20" ] && [ "$sent" = "20" ] && [ "$inhand" = "0" ] && [ "$most" = "1" ] && [ "$left" = "100" ] && [ "$other" = "0" ] || { echo "FAIL: the race"; exit 1; }
echo "race: all checks passed"
