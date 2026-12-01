# Backup and disaster recovery: audit (Workstream 20)

Written 1 Dec 2026, about 05:20 UTC, from the repository and an isolated
restore test. Nothing here was read from or run against production.

## What exists today

| Layer | What it is | Where | Who can restore it |
|---|---|---|---|
| **Schema** | every migration since the baseline, in git; the baseline itself (`supabase/baseline`, `supabase/rebuild.sql`, `supabase/schema.json`) taken from the production database by `rebuild.yml` | this repository (public; structure only, no rows) | anyone with the repository and a Postgres 16 |
| **Rows** | Supabase's own backups of the project, whatever the free plan includes | Supabase (Lovable Cloud) | the project's owner, from the dashboard |
| **Archived history** | `archive.mjs` (storage.yml): old applications' text and old mail moved to files before rows are slimmed, each file verified before a row changes | the project's own storage (private) | the engine (`archive.mjs` restore path) |
| **Sealed secrets** | Gmail tokens, personal model keys and the like, sealed with `SEAL_KEY` (docs/SEALING.md) | inside the rows | only with the key (repository secret) |
| **Engine state** | quick.yml's reader state, sealed (`QUICK_STATE_KEY`) | GitHub Actions cache (expires) | rebuilt by the next read |
| **Code and workflows** | everything else | git | anyone |

**No engine-controlled copy of the rows exists outside Supabase.** The
engine reaches the database only through the data API with a person's own
session (no service key on Lovable Cloud), so a `pg_dump` from here is not
possible, and a row export through the API would have to go somewhere
private: this repository, its logs, artifacts and caches are public. The
free plan's own backup terms could not be read from this session; the owner
should confirm them in the Supabase dashboard (Database → Backups). Paid
point-in-time recovery is excluded by the zero-cost rule.

## Isolated restore test (schema + sanitized sample)

On the local Postgres 16 (`res_x`, prefix res_), nothing from production:

1. **Schema from git.** The production structure template (`cmp_tpl2`) plus
   the 31 migrations from 20261129110000, in order, this branch's included:
   **2.3 s**, no error.
2. **Sanitized sample.** Made-up rows only (`example.test` addresses,
   "Synthetic" names, made-up postings and mail): 21 people, 6,014
   postings with ~2.5 KB descriptions, 4,816 job events (written by the
   database's own triggers), 4,000 messages: a 25 MB database.
3. **Backup and restore.** `pg_dump -Fc` (1.5 MB file) in **0.4 s**;
   `pg_restore --exit-on-error` into a new empty database in **1.0 s**,
   exit 0.
4. **Compared, original against restored:** 46 tables, 46 with row-level
   security, 55 policies, 155 functions (source, settings and SECURITY
   DEFINER included), 31 triggers, 117 indexes; digests of RLS flags,
   policy expressions, grants, function sources, row counts and every
   posting row: **all identical**.
5. **Isolation on the restored copy, through PostgREST** (port 3102) as one
   synthetic person: jobs 300 of 300 own and 0 of anyone else's, emails
   200/200/0, job events 300/300/0, members 1/1/0; anonymous: 0 rows or
   refused on every table.

The e2e scenario `backup-restore` (loadtest/e2e/scenarios.mjs) proves the
same on the e2e stack with sealed secrets: 40 sealed values identical and
still opening with the key, RLS, policies and grants identical
(docs/BACKLOG.md).

## RPO and RTO

| Event | RPO (data that can be lost) | RTO (time to working again) | Evidence |
|---|---|---|---|
| Database unreachable (tonight's outage) | 0: nothing lost, nothing sent twice | until the database answers, then the breaker's stages: canary, then lanes after `RESTORE_HEALTHY_N` (3) healthy measurements, then heavy readers; about 1 to 2 clock runs (25-50 min) after it answers | e2e outage scenario 15/15; CI audit: 0 lost, 0 duplicates on 1 Dec |
| A bad migration or a wrong bulk update | Supabase's last backup (unconfirmed for the free plan) | owner restores from the dashboard; the engine's schema from git in seconds | this test |
| Project lost or paused beyond 90 days | Supabase's last downloadable backup, if any | a new project (free), schema from git (seconds), rows from the backup, the panel's settings re-pointed (Lovable), repository secrets reset; hours of owner work | docs/STORAGE.md (pausing) |
| Sealing key lost | sealed values unreadable (each person reconnects Gmail, re-enters keys) | per person, minutes | docs/SEALING.md |
| Repository lost | none (git clones, Lovable's copy) | minutes | |

Restore speed is not the constraint: the production database is 126.6 MB
(1 Dec), five times this sample, which restores in about a second here. The
constraint is **having a copy of the rows that the owner controls**.

## Nothing private in public artifacts

Checked on this branch: the only uploaded artifacts are the national
catalog's cold tier (`natcat.yml`, `natcold.yml`: public employer records;
each run's restore test reports "personal columns 0"). The Actions caches
hold Playwright, PostgREST, the selftest proof marker and quick.yml's
state, which is sealed. Logs pass through `quiet.mjs`. No workflow dumps
the database.

## Recommendations (owner decisions; nothing set or built here)

1. **Confirm the free plan's backups** in the Supabase dashboard and write
   the retention here. If none: a weekly manual "Download backup" by the
   owner is the zero-cost RPO of 7 days.
2. **Optional, owner decision:** a weekly encrypted row export through the
   API (each person's rows under their own session, sealed with a key only
   the owner holds) to the project's private storage, never to GitHub. It
   costs nothing and gives an RPO of 7 days independent of the plan; it is
   not built because it moves private data and needs the owner's yes.
3. Keep `rebuild.yml` run after every published migration, so the schema in
   git and production cannot drift (schemacheck.mjs compares against it).
