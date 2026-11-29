# Lovable: security correction (apply before publishing)

The publish check reported, on `audit_past_applications`: "Stored data
decides which commands audit_past_applications runs … runs database commands
it assembles from stored rows, and any signed-in user can call it."

## What to do

1. Apply this one migration, as it is, after the ten already applied:

   `supabase/migrations/20261130160000_static_audit_and_hardening.sql`

   It changes functions and grants only. It reads, changes and moves no row.
   It can be applied twice without harm.

2. Mirror it into `drizzle/migrations` the way the others were mirrored, and
   regenerate `src/integrations/supabase/types.ts` (no table or column
   changes; function signatures are unchanged).

3. Run the security scan again. The finding on `audit_past_applications`
   should be gone: the function no longer contains any dynamic statement
   (`EXECUTE`) and no longer creates temporary tables. If the scan still
   reports anything about a database function, do not publish; copy the exact
   text of the finding into your summary.

4. Then publish from GitHub main at the commit that contains this file (or
   later). Do not modify any code.

## What the migration does

- `audit_past_applications()`: rewritten with static SQL only. No `EXECUTE`,
  no temporary tables, empty `search_path` with every object named by its
  schema. Same result as before. Signed-in people only; it works on the
  caller's own rows and refuses anyone who is not an active member.
- `reconsider_posting(uuid, boolean)`: its one dynamic statement made static.
- Every `SECURITY DEFINER` function in `public`: `pg_temp` placed last in its
  `search_path`.
- `app_uid_or_owner()`, `request_access(text)`, `schema_report()`: no longer
  executable by anonymous visitors.
- `archive_path_locked(text)`: answers only the owner.

## How it is checked

- `loadtest/dbsec.test.sql` (run by the `loadtest` workflow on GitHub): no
  function in `public` uses dynamic SQL or temporary tables; every
  `SECURITY DEFINER` function has a safe `search_path`, is closed to
  anonymous visitors and checks its caller; every table has row-level
  security. With made-up people (anonymous, pending, two members, owner) and
  hostile text in every column the audit reads, the corrected function
  returns exactly what the old one returned and nothing else changes.
- `verify` workflow, step "What is actually happening…": prints whether an
  anonymous visitor is refused by `app_uid_or_owner` (refused = applied).
