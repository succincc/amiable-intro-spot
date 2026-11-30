# Workstream: communication, assessments and voice (ov/comms)

Branch `ov/comms` from main d677e18. Migration range 20261201150000-20261201159999
(none added to `supabase/migrations/`; the switch-on is held, below).
Production evidence: verify run 46424403108 on this branch (30 Nov 13:05 UTC), counts only.

| # | Task | Acceptance | Status | Tests / evidence |
|---|---|---|---|---|
| 1a | Reporter for production's recorded notices | counts-only: rows by kind/mode/state, dup per message and conversation, wrong by fixed rule (automated senders, receipts, acknowledgements, codes), misses, time to recorded, what the first live reading would send | implemented, production-run | `noticecheck.mjs`, last step of verify.yml; `src/lib/comms-check.test.ts` (4 tests). Production: **0 rows** for both people; 8 messages urgent by the rules |
| 1b | Why nothing was recorded | root cause shown on the real database API | fixed, tested-synthetic (unit + PostgREST e2e) | mixed told/untold rows written as one array: missing `email_state` sent as NULL, NOT NULL, 23502, whole write refused every reading. Reproduced on PostgREST 12.2.3 + supabase-js 2.119.2 (probe: `23502 ... email_state ... not-null`); `comms.e2e.test.ts` new case: before the fix 0 recorded, after 2; 8/8 with the comms migrations. Unit test emulates the array write (fails before, passes after) |
| 1c | Switch-on cannot flood | <=6 emails/person/reading; only messages <=72 h old emailed; backlog shown, never emailed or reminded | implemented, tested-synthetic | `urgent-server.test.ts` "switch-on" (7 recorded over 150 h: 4 emailed, 3 feed-only, 0 reminders for the backlog, 3 messages max each; 9 waiting: 6 sent). Reminders stop at 5 days unless a stated time is ahead. Assessment notes: first five days only, 2 a pass |
| 1d | Switch-on migration | `create or replace function public.urgent_notices_live() ... select true`, same grants, idempotent | prepared, HELD (gate not met: 0 production rows) | `docs/completion/20261201150000_urgent_notices_live.sql`; applied twice on a local copy with every migration: returns true, anon cannot execute, not security definer, search_path '' |
| 1e | Egress of the pass | read less each reading | implemented, tested-synthetic | whole-list read cut from 14 days to 72 h; open notices' messages by id |
| 2 | Assessments: why no due dates; backfill; completion; reminders; resumption | backfill from the person's own stored mail only, idempotent; no new Gmail reads beyond a read-only re-read of pre-fix invitations; never the form engine from here | implemented, tested-synthetic; production diagnosis read | `assessgap.mjs` (production: 13 open of 15; portal 9, email 4; no due date 13 = 8 portal with no mail about the application, 1 portal whose mail states none, 4 invitations stating none, 0 with deadline words the reader misses; no link 2 = both stored before links were kept; backfill would fill 0 today, 2nd run 0). `assessfill.ts` + `assessfill.server.ts` in the agent's hourly pass; `assessagent.test.ts` new case (relink once, due/provider/kind from later mail, done from job mail and the application resumed, a questionnaire from other mail stays the person's, second pass fills nothing) |
| 3 | Scheduling end to end | ask -> offer only acceptable slots (availability x prefs x free/busy x not held), no commitment; pick -> confirm exactly it -> booked once, others released; no duplicate; booking from links off | tested-synthetic | `src/lib/scheduling-flow.test.ts` (2 tests) on top of the replyplan/schedprefs suites |
| 4 | Follow-ups/outreach/offers | each kind off unless on, needs autopilot+auto-reply, once a conversation, no commitments; offers never accepted/declined; outreach once per employer | tested-synthetic | `src/lib/correspondence-rules.test.ts` (9 tests: 5 kinds table-driven, offers, pay/references/money/paperwork, outreach claim order + unique index). verified_facts covered by replyplan-server.test.ts |
| 5 | Voice | disclosure once, never as the candidate, natural turn-taking, short sentences, interruptions, no commitments | implemented, tested-synthetic; calling stays optional, paid, off | `caller.ts`, `dial.ts` BRIEF; `voice-transcripts.test.ts` 15 scripts (2 new) + new audit rules (<=1 question a turn, sentences <=30 words, no two turns opened alike); 56 voice tests pass |
| 6 | Extension-free and capacity | autonomy + e2e need no extension; headroom for 30 | tested-synthetic + production-read | `node autonomy.mjs`: 32 steps, none by the extension, 0 problems. `loadtest/e2e/run.mjs 3 4`: exit 0, sent twice 0. `loadtest/e2e/noextension.mjs 3 3`: exit 0, heartbeat writers cloud-agent only. Production (verify log): 239 applications in 7 days sent with nobody at the keyboard, 0 via extension; 240 of 244 runs unattended |

## Checks (final)

`node unit.mjs` 601 passed; `npx vitest run` 796 passed (baseline 773); `npx tsc --noEmit` clean;
engine eslint clean; `APPLY_SELFTEST=1 node selftest.mjs` all 38 passed; e2e `run.mjs 3 4` exit 0; `noextension.mjs 3 3` exit 0; `loadtest/e2e/comms.mjs 3` 8/8.

## Note for integration

`loadtest/e2e/run.mjs`'s "what cannot wait" step runs on `supabase/baseline`, which has no
`urgent_notices`, `scheduling_prefs`, `booking_requests` or `reply_switches`: its checks pass
without running. With `extraSql` of 20261129160000, 20261130220000 and 20261130221000 it runs
for real (8/8 with this branch).
