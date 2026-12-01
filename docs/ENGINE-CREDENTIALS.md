# Scoped engine credentials (owner decision: investigate least privilege)

Status, 1 Dec 2026: **design, plus a tested draft of the first database
step.** Nothing here is in `supabase/migrations`, on main or in production.
The draft is `docs/drafts/engine_identity.draft.sql` with its test beside it.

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

## 3. Steps

| Step | What | State |
|---|---|---|
| 1 | Database: `engine_identity` + the two helpers gain the engine branch. Changes nothing while the table is empty | **draft, tested locally** |
| 2 | Engine: sign in with `ENGINE_EMAIL` / `ENGINE_PASSWORD` when set; the owner's own round sends `x-act-as: <owner id>` | designed, not built |
| 3 | Database: the engine's allowlist for owner-only work | designed, not built |
| 4 | Database: the owner's login loses `x-act-as` | draft below; apply only after cut-over |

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

## 4. What the owner sets (only when step 2 is built)

1. In Lovable Cloud's auth, create one user, for example
   `engine@<your domain>`, with a long random password. Do not approve it as
   a member. Do not sign in to the panel with it.
2. In the SQL editor: `insert into public.engine_identity (login_id, note)
   values ('<that user's id>', 'engine');`
3. In GitHub, repository secrets: `ENGINE_EMAIL`, `ENGINE_PASSWORD`.
4. After step 4 is applied: change the owner's own password, and remove
   `APPLYPILOT_EMAIL` / `APPLYPILOT_PASSWORD` from the repository.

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
