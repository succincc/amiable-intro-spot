# Vanguard release: sequence, compatibility, verification and rollback (4 Dec 2026)

Prepared, not executed. Nothing here has been merged, published, migrated or sent. Every step is the owner's or
Lovable's. Autopilot stays OFF for every member until the last step.

## 0. Before anything
- **Autopilot is OFF for every member.** Today both production members are off (apply round 47245340485: "Autopilot is
  off — nothing will be applied to" on every lane).
- **Why it matters:** every path that reaches an employer re-reads autopilot live and refuses when it is off:
  - the applier;
  - the follow-up e-mail endpoint (`/api/public/email/outreach`);
  - calls and callbacks (`dial.server.ts`);
  - the representative's follow-ups (`representative.server.ts`);
  - replies the engine approved (`email.server.ts`);
  - assessments (`assessrun.mjs`).

  With autopilot off, no scheduled workflow can send, call or apply, whatever state the release is in.
- **No production round running** (GitHub → Actions).

## 1. Lovable: read-only checks (run as queries, not migrations)

**a. Migration #29** (`20261212110000`, owner least privilege; its precondition, `archive.mjs actingFor`, is on main):

```sql
select (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('archive_rows', 'archive_rows2') and prosrc like '%not acting for this person%') as row_functions,
       (select count(*) from pg_policy where polrelid = 'storage.objects'::regclass and polname = 'app owner manages artifacts') as old_policy,
       (select count(*) from pg_policy where polrelid = 'storage.objects'::regclass and polname = 'app owner reads artifacts' and polcmd = 'r') as read_policy,
       (select count(*) from pg_policy where polrelid = 'storage.objects'::regclass and polname = 'members manage own artifacts') as own_folder;
```
Expected `2, 0, 1, 1`. If it reads `0, 1, 0, 1`, #29 is not applied: apply `20261212110000_owner_least_privilege.sql`
as written, then run the query again.

About the `archive_rows` / `archive_rows2` "FAILED" lines in e2e: they are **not failures**. The e2e step deliberately
builds a database *without* #29 and requires the owner-token test to fail there ("ok: without the migration the API
test fails, as it must"). It then passes on the database with #29 (run 47276210416, lines 1873–1877). The only open
question is whether #29 is live in production, which is what the query above answers.

**b. The two new tables are absent** (nothing to collide with):

```sql
select to_regclass('public.external_account_connections') is null as ext_absent, to_regclass('public.communication_actions') is null as comm_absent;
```
Expected `true, true`.

## 2. Lovable: apply the two migrations, in order
1. `supabase/migrations/20261214100000_external_account_connections.sql`
2. `supabase/migrations/20261214100500_communication_actions.sql`

Both are additive and idempotent (applied twice locally with the same result). They change no existing table, grant
nothing to anon and reference `profile(user_id)`. Then run, read-only:

```sql
select (select count(*) from pg_class where oid in (to_regclass('public.external_account_connections'), to_regclass('public.communication_actions')) and relrowsecurity) as rls_on,
       (select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name in ('external_account_connections', 'communication_actions') and grantee = 'anon') as anon_grants,
       (select count(*) from pg_trigger where tgrelid = to_regclass('public.external_account_connections') and tgname = 'trg_zz_external_accounts_trusted') as trusted_trigger,
       (select count(*) from pg_policies where schemaname = 'public' and tablename = 'communication_actions') as comm_policies,
       (select count(*) from pg_policies where schemaname = 'public' and tablename = 'external_account_connections') as ext_policies,
       (select count(*) from information_schema.column_privileges where table_schema = 'public' and table_name = 'external_account_connections' and grantee = 'authenticated' and column_name in ('access_token', 'refresh_token')) as token_columns_member_readable,
       (select count(*) from pg_constraint where conrelid = to_regclass('public.communication_actions') and contype = 'u') as comm_unique;
```
Expected `2, 0, 1, 3, 1, 0, 1`. Proven locally on the pre-Vanguard schema (template `cmp_tpl2`), where the first query
read `0, 1, 0, 1` and the second `true, true`.

## 3. Owner: merge `vanguard-reconciliation` into `main`
- **How:** a pull request, then Merge. The engine (GitHub Actions) runs the merged code from its next scheduled run.
- **What the engine changes:**
  - Question Zero answers: relatives near-matches held for the member; history confirmation reaching every path;
    I-9 ability; best fit.
  - Discovery: Vanguard's catalog, the scheduler and ZipRecruiter search.
  - Assessments: multi-page.
- **Panel:** stays on the old build until step 4.

## 4. Lovable: publish the latest `main` (the panel)

## 5. Read-only verification after the release
- **Next scheduled resolve pass** (answers.yml, every six hours, or the panel's Resolve All). Expect these log lines:
  - `question zero facts …`;
  - `resolve all: postings read …`;
  - in the per-question lines, paths `resolve:bestfit` for time zone, hours, on-site and hybrid.
- **`verify.yml` (Run workflow, `only` = `qzreplay`):** on main it compares main with itself, so it is only a
  read-only health check there. The real before/after comparison is the branch run already recorded (see the tracker).
- **Schema probe** (`schemaprobe.yml`): the two new tables no longer answer 404.
- **Panel:** Settings → Connected platforms appears for the owner only; the Questions page no longer asks
  prior-employment questions once "employers not on your résumé" is answered.

## 6. Owner: press START (only when the checks above pass)

## Compatibility during the release (any order is safe; the order above is the cleanest)
| State | Behaviour |
|---|---|
| New tables, old engine and old panel | Unaffected: no old code names either table. |
| New engine, tables absent | Unaffected: no engine file (`*.mjs`) reads or writes either table. |
| New panel, tables absent | Fails closed. Callbacks: none due (an empty list). Follow-ups: an unreadable record holds every one. Board tokens: "disconnected". No error reaches a member: the owner-only card shows nothing. |
| Engine merged, panel not yet published | Unaffected: where ZipRecruiter search is on, the engine asks `/api/public/accounts/token`. It answers 404 until the panel is published, and the search runs without a personal token, as it does today (feeds.mjs falls back to the public search). |

## Rollback
1. **Without deploying anything** (each takes effect at the next run):
   - **Autopilot:** off (already).
   - **Best fit:** repository variable `QZ_BESTFIT=0` (GitHub → Settings → Variables → Actions) turns it off.
   - **I-9 ability:** `QZ_I9_ABILITY=0` turns it off.
   - **ZipRecruiter search:** removing the variable `ZIPRECRUITER` turns it off.
2. **Code:**
   - Use **Revert** on the merged pull request (a new commit on main; history kept). The engine returns to the
     certified code at its next run; then Lovable publishes main again.
   - The certified rollback point is `release/beta-1` (`70121677`); main before the merge is `be1b9932`.
3. **Database:**
   - Leave the two tables. They are additive, and the certified code ignores them.
   - Only if they must go, and only while they hold no rows:
     1. Check: `select (select count(*) from public.external_account_connections), (select count(*) from public.communication_actions);`
        Expected `0, 0`.
     2. Then drop:

        ```sql
        begin; drop table if exists public.communication_actions; drop table if exists public.external_account_connections; drop function if exists public.external_accounts_trusted_guard(); commit;
        ```
   - Proven locally: drop, then re-apply both migrations, reads the same verified `2, 0, 1, 3, 1, 0, 1`.
