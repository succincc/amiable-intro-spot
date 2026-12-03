# Scoped engine credentials (owner decision: investigate least privilege)

Status, 1 Dec 2026 (fin/eng): **steps 1 and 2 built and tested in
isolation; step 3 drafted.** Nothing here is on main or in production.

- Step 1, the database: `supabase/migrations/20261208110000_engine_identity.sql`
  (Lovable activation #23). Empty list as created: every identity answer as
  before (40 of 40, `loadtest/engine-identity.test.sql`).
- Step 2, the engine: `enginecreds.mjs`, used by every script that signs in.
  Inert until the owner sets `ENGINE_EMAIL` / `ENGINE_PASSWORD`: the owner's
  login is used exactly as before.
- Step 3, the owner's login loses x-act-as: `docs/drafts/engine_cutover.draft.sql`
  with its test and rollback beside it. Apply only after the cut-over
  (section 5) and its preconditions.

## 1. Today

- Every engine job signs in with the owner's own login
  (`APPLYPILOT_EMAIL` / `APPLYPILOT_PASSWORD`, in 42 workflows and about 60
  scripts; `forusers.mjs` signs in once a round and `session.mjs` hands that
  session to each script).
- It acts for a person by sending `x-act-as: <their id>`. `public.app_uid()`
  honours that header only when the signed-in login is the owner
  (`app_owner`), and returns the named id.
- 52 of 61 row rules read `app_uid()`; 55 also need `is_active_member()`,
  which looks at the **signed-in** login (`auth.uid()`), not the named one.
- 36 functions and the catalogue's write rules need `is_app_owner()`.

What that means:

1. The owner's personal password sits in the repository's secrets and is
   given to every engine job (and, by design, to branch runs of the read-only
   path: finding A8 in `docs/completion/apx-sec.md`).
2. The owner's panel login can read and write every member's rows by adding
   one header. `app_uid()` does not check that the named id is a member.
3. Engine and owner cannot be told apart, or revoked apart.

## 2. Target (no added cost)

One more ordinary login in the same auth system: a non-person **engine
login**. Not the owner, not a member, no workspace, never used in the panel.

| | Owner's login | Engine login | Member |
|---|---|---|---|
| Own rows | yes | has none | yes |
| `x-act-as` an approved member or the owner | **no** (after step 4) | yes | no |
| `x-act-as` anyone else (pending, unknown) | no | no | no |
| Owner rights (`is_app_owner`) | yes | **no** | no |
| Engine-only maintenance (catalogue writes, member list, archive, compaction) | yes | only through a named allowlist (step 3) | no |

- The list of engine logins is a table, `public.engine_identity (login_id)`,
  empty by default, with row level security and no rule: only the owner in
  the SQL editor can add a row. The column is not called `user_id` on
  purpose: it is not a person's table.
- `app_uid()` honours `x-act-as` for the owner (unchanged for now) **or** for
  a listed engine login naming an approved member or the owner.
- `is_active_member()` gains one branch: a listed engine login that is
  validly acting for somebody. A listed login naming nobody is nobody.
- Record of use. `app_uid()` is called inside row rules and cannot write, so
  a per-request log there is not possible. The record is: the auth system's
  own sign-in log for the engine login, and the `runs` row each person's
  round already writes. A stronger per-request log needs a pre-request hook,
  which Lovable Cloud does not expose; not promised here.

### What this buys, and what it does not

- Buys: the owner's password leaves the repository; the engine can be
  revoked or rotated without touching the owner; after step 4 the owner's
  panel login can no longer read members' rows; the engine login cannot use
  owner-only functions it was not explicitly given.
- Does not buy: the engine login can still read and write every approved
  member's rows (it must, to apply for them). A leaked engine password is
  still serious. Table-level narrowing (step 3) reduces that; it does not
  remove it.

## 3. Steps (the original design; section 3b is what was built)

| Step | What | State (fin/eng) |
|---|---|---|
| 1 | Database: `engine_identity` + the two helpers gain the engine branch. Changes nothing while the table is empty | **built**: migration `20261208110000_engine_identity.sql`, tested in isolation |
| 2 | Engine: sign in with `ENGINE_EMAIL` / `ENGINE_PASSWORD` when set; the owner's own round sends `x-act-as: <owner id>` | **built**: `enginecreds.mjs`, inert until the secrets exist |
| 3 | Database: the engine's allowlist for owner-only work | **built** in the same migration (section 3b); maintenance stays on the owner's login (`OWNER_RIGHTS`) |
| 4 | Database: the owner's login loses `x-act-as` | **draft**: `docs/drafts/engine_cutover.draft.sql` (+ test, rollback); apply only after cut-over |

### Step 1: the draft migration

`docs/drafts/engine_identity.draft.sql`. `app_uid()` is production's body
word for word with one added `or` branch; `is_active_member()` keeps its two
conditions and gains one. Existing grants are untouched.

Tested locally on the full structure (isolated Postgres):

- Empty list, old against new, 5 callers (owner, member, pending, stranger,
  anonymous) by 8 headers (none, empty, naming a member, a pending person,
  the owner, junk, not JSON, an unknown id): 40 of 40 answers of `app_uid()`
  and `is_active_member()` identical.
- `sec-isolation.test.sql`, `removal.test.sql`, `evidence.test.sql`,
  `advisories.test.sql` pass with the draft applied; applied twice cleanly.
- `docs/drafts/engine_identity.draft.test.sql`: an unlisted login is nobody;
  a listed one acts for an approved member and for the owner as a person,
  never with owner rights, never for a pending person, an unknown id, a
  malformed name or nobody; a member still cannot act as anyone; the owner
  path is unchanged; the list is not reachable through the API.

Why it is not shipped today: it rewrites the two functions every row rule
calls, and nothing uses it until step 2 exists. Shipping it alone adds risk
and no benefit. To ship: copy the draft to `supabase/migrations/` with a new
timestamp, the test to `loadtest/engine-identity.test.sql`, one line in
loadtest.yml after `sec-isolation`, and a row in
`docs/LOVABLE-ACTIVATION.md`.

### Step 2: the engine (the larger part)

Found while reading the code; each must be done before the engine login can
run a round:

1. **Sign-in.** About 60 scripts read `APPLYPILOT_EMAIL` themselves, and
   `session.mjs` matches a sign-in by that address. Smallest safe change:
   one tiny preload module (loaded first by `forusers.mjs` for every child,
   as `quiet.mjs` is) that, when both `ENGINE_EMAIL` and `ENGINE_PASSWORD`
   are set **and** the database accepts the engine (below), sets
   `APPLYPILOT_EMAIL` / `APPLYPILOT_PASSWORD` in the process to them. No
   script changes. Workflows pass the two new secrets.
2. **Feature detection.** After signing in as the engine, `forusers.mjs`
   asks `rpc/app_uid` with `x-act-as: <owner id>`. If the answer is the
   owner's id the database has step 1 and a listed engine: use the engine
   login. Otherwise fall back to the owner's secrets, exactly as today. So
   the engine works with either during the transition.
3. **The owner's own round.** Today it sends no header. Under the engine
   login it must send `x-act-as: <owner id>`. But about a dozen places read
   "no `AP_ACT_AS`" as "this is the owner's round" (`apply.mjs` review
   mail and lane keys, `agent.mjs`, `audit.mjs`, `answers.mjs` cache keys).
   These need a separate `AP_OWNER_ROUND=1` so their behaviour is unchanged.
4. **The member list.** `forusers.mjs` reads `members` (owner-only rule) and
   `workspaces_ready`. Needs step 3.
5. **The panel's routes.** `src/lib/enginekey.server.ts` `personFor` accepts
   `x-act-as` "only for an approved member or the owner": unchanged, it uses
   the engine key and the service role, not this login.

### Step 3: the allowlist

A helper `public.is_engine()` (true for a listed login) and explicit
additions, each reviewed on its own:

- read `members` (id and status only, through a function, not the table);
- write the shared catalogue (`company_candidates` and the discovery
  tables' `catalogue_owner` rules): add "or `is_engine()`";
- the maintenance functions the schedules call (archive, compaction,
  retention, storage reports): accept the engine where a workflow calls
  them; keep the destructive owner tools (`admin_reset_workspace`,
  `admin_overview`) owner-only.

Never `is_app_owner()` true for the engine: that would undo the point.

### Step 4: the owner's login loses act-as (DRAFT, do not apply before cut-over)

```sql
-- After every engine job has run on the engine login for a full day.
-- app_uid(): the owner branch removed; only a listed engine login may name another person.
create or replace function public.app_uid()
returns uuid language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  named text;
begin
  if me is null then
    return null;
  end if;
  begin
    named := nullif(current_setting('request.headers', true), '')::json ->> 'x-act-as';
  exception when others then
    named := null;
  end;
  if named is not null
     and named ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and exists (select 1 from engine_identity e where e.login_id = me)
     and (exists (select 1 from members m where m.user_id = named::uuid and m.status = 'approved')
          or exists (select 1 from app_owner o where o.user_id = named::uuid)) then
    return named::uuid;
  end if;
  return me;
end $$;
```

Before applying: check that nothing in the panel sends `x-act-as` with the
owner's session (the panel's "act as" goes through server routes with the
service role; confirm with Lovable), and change the
`sec-isolation.test.sql` checks "the owner acting for A" to the engine.

## 3b. As built (fin/eng)

### The database (step 1 with the allowlist, one migration)

- `public.engine_identity (login_id uuid primary key, note, created_at)`:
  service role only, row level security with no rule, grants before row
  level security, no reference to the managed users table (an engine login
  has no profile row).
- `public.is_engine()`: a listed login that is **not** also the owner or a
  member (a person listed by mistake gains nothing).
- `app_uid()`: production's body with one `or` branch: a listed engine may
  name an approved member or the owner. `is_active_member()`: one branch: a
  listed engine validly acting for somebody. A listed engine naming nobody,
  a pending person, an unknown id or junk is nobody (reads nothing personal).
- The allowlist (each refused to members, allowed to a listed engine; tested):
  `engine_owner()` (the owner's person id, so the owner's round is named by
  id), `engine_members()` (approved members' id and address, never the
  table), the shared catalogue's writes (`company_candidates.catalogue_owner`,
  `employer_places.engine_adds`), `save_panel_summary` (still only for the
  person acted for), `storage_report` (read only: sizes for the round's
  guard). Everything else owner-only stays the owner's and is refused to the
  engine (tested: `admin_overview`, `admin_reset_workspace`, `storage_usage`).
  `is_app_owner()` is never true for the engine.

### The engine (step 2)

- `enginecreds.mjs` decides the login. 103 scripts that signed in by reading
  `APPLYPILOT_EMAIL` / `APPLYPILOT_PASSWORD` now call `signInBody()` /
  `login()` / `hasLogin()` (unit check: no script signs in any other way).
- `ENGINE_EMAIL` and `ENGINE_PASSWORD` unset: the owner's login, nothing
  asked, nothing changed (unit check).
- Both set: the first process of a job runs a short probe (engine sign-in,
  then `rpc/engine_owner`). An answer: `AP_ENGINE=1`, `AP_OWNER_ID`, and the
  owner's round sends `x-act-as: <owner id>`; one line "sign-in: engine
  login". No answer (wrong password, no row, database without the
  migration, a branch run fenced from production): the owner's login as
  before, one line "engine login not used (why)". Children inherit the
  answer: asked once per job.
- The owner's round is decided by person id (`ownerRound()`,
  `memberActAs()`), never by the header being absent: agent trial, answer
  and description cache keys, lane keys, review mail, audit and review
  digests, catalogue and setting jobs, trial pool, UKG test, test fence (unit
  check: no "no AP_ACT_AS" test left).
- `OWNER_RIGHTS` (the explicit engine-side allowlist): `archive.mjs`,
  `storage.mjs`, `usage.mjs`, `rebuild.mjs`, `tenancy.mjs` call owner-only
  maintenance functions (archive, retention, compaction, storage detail and
  usage, schema export and report). They keep the owner's own login, in the
  owner's round only; a member's round never runs on the owner's login. A
  session handed by `forusers.mjs` for the engine is never used for them.
- `forusers.mjs` reads the member list through `engine_members()` on the
  engine login.
- Portal passwords: a member's new portal account no longer gets the owner's
  panel password (it was, in members' rounds: a member could read the
  owner's password from their own saved account); the engine's password is
  never one.
- Workflows: every job given the owner's sign-in is given `ENGINE_EMAIL` and
  `ENGINE_PASSWORD` beside it, main-only, also on the read-only verify path
  (`wfcheck.mjs` rule "engine").
- Not changed: `src/lib/enginekey.server.ts` (the panel's routes use the
  engine key and the service role, not this login); owner-as-person uses of
  `APPLYPILOT_EMAIL` (own addresses in mail, USAJOBS key address, the test
  fence's owner address) and the public-log name key in `quiet.mjs`
  (derived from `APPLYPILOT_PASSWORD`; it changes the `employer-xxxxx` labels
  if that secret is ever removed).

### Before step 3 (the owner's login loses x-act-as)

1. `storage.mjs` acts for each person on the owner's login (its per-person
   storage reports): move that part to the engine login (it reads only), or
   keep step 3 back.
2. Confirm with Lovable that the panel never sends `x-act-as` with the
   owner's own session (its "act as" uses server routes with the service
   role).
3. Change `loadtest/sec-isolation.test.sql`'s "the owner acting for A" checks
   to the engine, and add `docs/drafts/engine_cutover.draft.test.sql` to
   loadtest.yml.
4. One full day with every workflow's line saying "sign-in: engine login".

## 4. What the owner sets (after #23 is applied and step 2 is on main)

1. In Lovable Cloud (Users), create one user, for example
   `engine@<your domain>` (not a reserved test domain), with a long random
   password (32+ characters). Do not approve it as a member, do not make it
   the owner, never sign in to the panel with it.
2. Copy that user's id. In the SQL editor:
   `insert into public.engine_identity (login_id, note) values ('<that id>', 'engine');`
3. Check: `select public.is_engine()` is false for you in the SQL editor
   (nobody is signed in there), and
   `select count(*) from public.engine_identity` is 1.
4. In GitHub (Settings, Secrets, Actions): `ENGINE_EMAIL`, `ENGINE_PASSWORD`.
5. Verify: the next round's log says `sign-in: engine login (the owner's
   round acts for the owner by id)`; one verify round on main (read only).
   A round that says "engine login not used (...)" ran on the owner's login
   as before; the reason says what to fix.
6. After a full day and the preconditions above: apply step 3
   (`docs/drafts/engine_cutover.draft.sql`) as a migration, then change the
   owner's own password. Keep `APPLYPILOT_EMAIL` / `APPLYPILOT_PASSWORD` in
   GitHub while `OWNER_RIGHTS` jobs need them.

## 5. Cut-over with no downtime

1. Publish step 1 (no effect: empty list).
2. Merge step 2 (no effect: secrets unset, so the owner's login is used).
3. Publish step 3.
4. Owner does 1 to 3 of section 4. The next round detects the engine and
   uses it; a round that cannot (wrong password, row missing) falls back to
   the owner's login and says so in one counted line.
5. Watch one day: every workflow's round line says "engine login".
6. Publish step 4. Owner does 4 of section 4.

## 6. Roll back

- Before step 4: delete the `engine_identity` row, or unset the two secrets.
  Either returns every job to the owner's login at once.
- After step 4: re-publish step 1's `app_uid()` (the owner branch back) and
  restore the two old secrets.

## 7. Tests to add with each step

- Step 1: the draft test, in loadtest.yml.
- Step 2: unit checks for the preload (unset: nothing changes; set and
  accepted: engine; set and refused: owner, one line); the e2e scenarios run
  once with an engine login in the isolated database; "the owner's round"
  behaviours unchanged under `AP_OWNER_ROUND`.
- Step 3: each allowlisted function refused to a member, allowed to the
  engine, and the two admin tools refused to the engine.
- Step 4: the owner with `x-act-as` reads only the owner's rows.

## 8. The owner's ordinary account and a member's content (3 Dec 2026, asr/life2)

The owner's decision: members have the same personal job-seeking functions as the owner and none of the
owner's authority; and a person's applications, answers, mail, credentials and resumes are theirs alone, also
from the owner's ordinary account. The owner administers accounts: approve, revoke, remove, reset, counts.

**What holds after migration `20261212110000_owner_least_privilege.sql`** (`loadtest/owner-least-privilege.test.sql`):

- The owner's own panel session (the owner's token, no `x-act-as`) reads 0 rows of another person in every
  table of people's rows (43), changes none, and is handed none by any function: `archive_rows` and
  `archive_rows2`, which handed back whole rows of any person named, now answer only a caller acting for that
  person. The owner's login reads a person's uploaded file and no longer writes, replaces or deletes it.
- The owner still reads the list of people, approves, revokes, removes, resets a workspace, and sees the
  account overview: names, addresses, states and counts; no posting, answer, message, credential or resume.
- A member, and a revoked person, reach no owner function and nobody else's rows; a member naming the owner in
  `x-act-as` is still themselves.
- The panel never sends `x-act-as` or `x-person` from a signed-in session, and every route that works for a
  named person proves the engine's key first (`src/lib/owner-boundary.test.ts`).

**The remaining gap, on purpose.** Until the engine has its own login, a request that carries the owner's
token and `x-act-as: <a person>` is the engine's path: it reads and writes that person's rows (every round
does). The database cannot tell who sent it. Three things rest on the owner's token today and close together
at the cut-over:

| What | Why the engine needs it | Closes when |
|---|---|---|
| `app_uid()` honours `x-act-as` for the owner's login | every round acts for a person | the cut-over draft is applied (section 5): the owner's login loses the header; a listed engine keeps it |
| Storage: "app owner reads artifacts" (every person's uploaded resume file) | the applier attaches the person's own file (`apply.mjs ownResumeFile`) | after the cut-over the policy can drop `is_app_owner()` and keep `is_engine()`; it already names both |
| Storage: the owner reads, writes and removes every person's archive file; the archive functions are the owner's | the archive job (`archive.mjs`, in `OWNER_RIGHTS`) | the archive job moves to the engine login: take `archive.mjs` out of `OWNER_RIGHTS`, give the archive bucket's four policies and the archive functions `is_engine()` beside the owner (the two row functions already have it) |

Not known, and to be read in production before storage is narrowed to "acting for that person": whether the
Storage API passes the request's `x-act-as` header to the database (`request.headers`). If it does, the two
storage read policies can require `(storage.foldername(name))[n] = app_uid()::text` as the tables do.

**Also found, not changed here:** `admin_reset_workspace` empties 16 tables and leaves the person's rows in 28
newer ones (assessments, application_evidence, booking_requests, candidate_knowledge, answer_picks, job_events,
resume_submissions, resume_usage, review_marks, scheduling_prefs, reply_switches, urgent_notices and others).
Nobody but the person can read them; a reset should still remove them. Step: recreate the function over the
panel's own list (`scope.server.ts OWN_TABLES`), with `loadtest/removal.test.sql`'s check that no row is left.

