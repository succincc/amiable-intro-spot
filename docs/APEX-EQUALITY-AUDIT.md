# Operation Apex: where behaviour depends on being the owner (QA, independent)

Owner requirement of 1 Dec 2026, "universal performance equality": every approved person gets the
owner's capabilities (a 300/day ceiling for all; identical answer, resume, discovery, application,
mail, recruiter-visibility, recovery and AI access). The owner keeps only admin and infrastructure
permissions and never reads others' private records or credentials. Agent PERF implements the cap
change and its own owner-gate audit; this is QA's independent list, read from main `8c1c978`
(code only; nothing dispatched, nothing read from production).

How the engine tells people apart: every engine run signs in as the owner's account
(`APPLYPILOT_EMAIL`) and, for each approved person, sends `x-act-as: <their id>`
(forusers.mjs sets `AP_ACT_AS`). `public.app_uid()` honours the header only when the signed-in
account is in `public.app_owner`. So in engine code "the owner" means `AP_ACT_AS` unset, and in SQL
it means `public.is_app_owner()`.

Verdicts: **admin** (fine: infrastructure, the shared catalogue, reports, or the person's own
consent), **difference** (a capability the owner has and a member does not: a defect for PERF),
**privacy** (conflicts with "never reads others' private records or credentials": for SEC/PERF).

## 1. Capability differences (defects for PERF)

| # | Where | What differs | Why it is a capability difference | Suggested fix (keeps every safeguard) |
|---|---|---|---|---|
| E1 | `search_config.daily_cap` default 50 and `coalesce(c.daily_cap, 50)` in begin_submit / send_hold / sent_by / claim (migrations 20261122000000, 20261129090000, 20261129171000, 20261130170000) | A member with no row or the column default gets 50; the owner's cap is 300 | The owner's decision: a 300/day ceiling for everyone | PERF's cap change. Note: "never change the person's cap" (Apex rules) means a member who CHOSE a lower cap keeps it; only the default/ceiling moves. Needs the owner's word on whether existing member rows at the old default 50 are "chosen" |
| E2 | apply.mjs ~17164 (`SEND_REVIEW`, `!process.env.AP_ACT_AS`) | The owner's middle-band postings (`status=review`, between `review_score` and `auto_apply_score`) are moved to the queue every round; every member's stay held for their own yes | A standing order available to one identity only | Make it a per-person switch read from that person's own record (default off, so no member's preference changes until they opt in); the round reads it per person instead of by identity |
| E3 | forusers.mjs ~485-512 (`ownerHere ? [null, ...rest]`; "The owner's round first, as it has always run") and `turnOrder`/`fairOrder` applied to `rest` only | The owner's apply round always runs first; members rotate after the owner | First claim, first use of the shared free-model allowance (B8: 17/21 refused when spent), first slice of each run's database budget and backpressure | Put the owner into the rotation (or the fair order) for apply.mjs/tailor; keep the owner's run first only for the shared-list jobs in `ONE_LIST` (resolve, indexes, crawl, nearby, feeds), which are infrastructure |
| E4 | agent.mjs 222, apply.mjs ~16647, trialpool.mjs 140 (`AGENT_TRIAL_PEOPLE !== "everyone"`) | The fall-back reader trial runs only in the owner's round unless a hand run says "everyone" | A capability (the universal reader) reachable only for the owner by default | Default the trial's people to everyone, still behind the same hand-started cap and never in a timed round |
| E5 | apply.mjs ~16608 (`RESPECT_AUTOPILOT === "true" \|\| AP_ACT_AS`) | A hand-started run with submit sends for the owner whatever the owner's autopilot says; for a member only when their autopilot is on | Mostly consent, not capability: a member's autopilot is their consent to send. **Keep** for members. Equality is reached by holding the OWNER to the same rule in a hand run (the owner's own STOP is then honoured the same way) | Hold every person, the owner included, to their autopilot in any run that may submit; rehearsals unchanged |

## 2. Privacy (owner reading others' private records)

| # | Where | Finding |
|---|---|---|
| P1 | `public.app_uid()` (supabase/baseline/rebuild.sql ~463) | Any session of the owner's account that sends `x-act-as` becomes that member for every RLS policy: a person holding the owner's password (the owner, in a browser or with curl) can read and write any member's private rows, sealed-credential rows included. Today this is the engine's only way to act for members. It contradicts "the owner never reads others' private records" unless the engine's credential is separated from the owner's personal login. Already related to the owner decision "Investigate scoped least-privilege engine credentials" (APEX-DECISIONS.md I12). For SEC/PERF: a dedicated engine account in its own `engine_actor` table (not the owner's login), with `app_uid()` honouring `x-act-as` only for that account; the owner's own login then sees only the owner's rows. |
| P2 | archive.sql / archive_packs.sql (`if not public.is_app_owner()`), storage policies on bucket `archive` | Archive functions and files are owner-only. The archive job runs as the owner over everyone (infrastructure), but the same gate lets the owner's login read every person's archived records. Same remedy as P1 (the engine actor, not the owner's identity). |
| P3 | `dbe_panel_summary` (`is_app_owner()`), companies.functions.ts `listFailedEmployers` "Only the owner can see this list" | Catalogue counts and failed employers: shared catalogue, not personal data. **admin** (fine) as long as no per-person rows are in them (they are counts and employers; checked in the migration: counts only). |

## 3. Admin or infrastructure (fine)

| Where | Owner-only behaviour | Why fine |
|---|---|---|
| forusers.mjs `ONE_LIST` (resolve, indexes, crawl, nearby, feeds) | Run for the owner only | Builds the shared employer list everyone's discovery reads; the result is copied to everyone (catalogue_sync; review.mjs 3b checks the copy). Watch: if catalogue_sync fails, members get fewer boards than the owner; review.mjs reports it, nothing repairs it automatically |
| discover.mjs ~1163 | Only the owner's round writes `company_candidates` notes | The shared list's RLS; members' finds are handed on by the owner's round |
| sysprobe.mjs 112, catsummary.mjs 111, review.mjs 230/306 | Owner's round only | Shared catalogue reports |
| setting.mjs 41 | A workflow flips only the owner's two search switches | An admin convenience for the owner's own search; members set the same two switches (same_state_only, include_unknown_location) in the panel. **Check for UX:** confirm both are on the member's settings page |
| ukgflow.mjs 39 | UKG account creation: the controlled test is the owner's only | It needs the account holder's authorisation; when switched on, each member must authorise their own (consent, not capability) |
| provisionreport.mjs, crumbs.mjs, audit.mjs, review.mjs digests, supply.mjs | Owner wording / owner-only checks in reports | Reports; no capability |
| answers.mjs 436, descache.mjs 39, apply.mjs 9528, discover.mjs 1028 | `AP_ACT_AS \|\| "owner"` as a cache or state key | Per-person keys; equal treatment |
| testfence.mjs 66 | The owner's test address fences tests | Test isolation |
| members.functions.ts, admin.ts, app-shell.tsx `/admin`, settings-controls.tsx `LargeEmployerImport canManage={isOwner}` | Approving and removing members, the admin page, importing large employers to the shared list | Admin |
| employer_places (20261203110500) `with check is_app_owner()` | Only the owner writes the shared places cache | Shared cache; reads are everyone's |

Not found: no lane, workflow matrix, model, resume, answer or mail code path chooses differently by
identity beyond the rows above. `claimtrace.mjs claimVerdict`, `lanes.mjs lanesFor`, the claim SQL
(`claim_next_job`), the answer path (screening.mjs, factgate.mjs, options.mjs) and the mail reader
take no identity input. Repository variables (`HOLD_SYSTEMS`, `OWN_SITE_HOLD`, `SYSTEM_WALLS`, ...)
apply to every person alike.

## 4. Held-out test that proves equal treatment (idea, for PERF to adopt)

**Twins.** Two synthetic people on the isolated stack (local Postgres + PostgREST, as
loadtest/e2e/scenarios.mjs builds them): A is in `app_owner`, B is an approved member. Give both
byte-identical `profile`, `search_config` (cap 300, same bars), answers, statements, resume and the
same queue (postings cloned with distinct ids, same employers' synthetic portals, same scores,
including some in the review band and some needing a held fact). Then:

1. Run two timed rounds (`RESPECT_AUTOPILOT=true`) with the run order rotated so B goes first in one.
2. Assert, per person: postings claimed, sent, held at the gate (STOP/cap), parked and why; the
   answers typed (field by field, from application evidence); the resume version sent; the review
   band's handling; model requests made and refused; mail filed from identical synthetic mail.
   Every count and every typed answer must be equal (allowing only the order within a round).
3. Flip each person's autopilot off and on between rounds: both are held the same way.
4. Assert the owner's login without `x-act-as` cannot read B's rows (fails today: P1), and with
   the engine actor (after P1's fix) can.

A pure first step that needs no database: run `forusers.mjs`'s order with the owner as one of N
people over 24 simulated hours and assert each person is first equally often (fails today: E3);
and run the round's middle-band step with identical settings for A and B and assert the same
postings move (fails today: E2).
