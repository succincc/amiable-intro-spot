# GENESIS: panel backend for the consumer redesign (GEN-PANEL, 3 Dec 2026)

Branch `gen/panel`, cut from main 45eafa76. Server functions and pure modules only; the interface is Lovable's
(the prompts are in [panel-lovable.md](panel-lovable.md)). Status words: **built** (code on the branch),
**tested (isolated)** (unit/vitest/local Postgres, synthetic data only), **on main**, **published**, **proven in
production**. Nothing here is on main, published or proven in production yet.

## What was built

| Part | What | Status |
|---|---|---|
| A. NEXUS panel-side routing | `src/lib/airouter.ts`: the engine router's guard in TypeScript (`guardOf` = `legalguard.protectedAsk` + non-compete words + `deident.sensitiveQuestion`, `noNewFacts`, `WORKLOADS`, key shapes, `estimateCost`, `externalAllowed`), the Tier 3 consent rule (`memberTierAllowed`: `profile.ai_workloads` ticked, own key, model, prices, limit above zero, ledger readable, room under the limit) and the panel gate `panelGate`. `callGemini` and `callSecond`, the only two clients that send a generation request from the panel, now require a `workload` and pass the gate before anything leaves; a guarded question is never sent. Wired at every call site. | built, tested (isolated) |
| B. Connected Intelligence | `getConnectedIntelligence`, `saveConnectedIntelligence`, `revokeConnection` (`connected.functions.ts`, pure view in `connected.ts`). One reader of the stored settings (`resumemode.server.ts readResumeModeStatus`, moved out of `resumeModeStatus`, which now calls it): no second store. Keys are still saved by the existing `saveAiKey`, `saveBackupKey`, `saveOpenAiKey`, `saveAnthropicKey`. | built, tested (isolated) |
| C. Home dashboard data | `getHomeStats({ range, tzOffsetMinutes? })` (`homestats.functions.ts`, `homestats.server.ts`, pure `homestats.ts`), member's own session only. | built, tested (isolated, fixtures) |
| D. Beta Report a Problem | Migration `20261213140000_support_reports.sql` (table + private `support` bucket), `submitReport`, `listMyReports`, `listReports` (owner), `setReportStatus` (owner) in `support.functions.ts`; sanitizer in `support.ts`. Owner told through the existing mail path (`gmail.server.ts sendToSelf` on the owner's own connected mailbox). | built, tested (isolated: vitest + local Postgres RLS test) |
| E. Owner-only diagnostics | `getOwnerDiagnostics` (`ownerdiag.functions.ts`): `is_app_owner` checked on the server; a member gets `{ ok: false }`. | built, tested (tsc; logic is `shapeQueueWatch`, already tested) |

## UI (built in GitHub after the owner's change of 3 Dec, ~14:20 UTC)

| Piece | Files | Status |
|---|---|---|
| Home | `journey-home.tsx` (onboarding kept; once started it renders `HomeDashboard`), `home-dashboard.tsx` (START/STOP with the status in words, setup readiness, Needs your attention: top three then all, interviews booked, apply-yourself, rejections, recent activity as sentences, signature footer), `home-stats.tsx` (Today / 7 days / 30 days / All filter, Applications / Interviews / Offers tiles, recharts: applications over time and where applications stand, rates with "likely x to y" or "too few to tell", a separate "not counted as applications" card) | built, tested (render + pure tests in `src/lib/home-ui.test.ts`), vite build passes |
| Connected Intelligence | `connected-intelligence.tsx`, `export function ConnectedIntelligence()` (providers with connect / replace / revoke, paid model, prices and monthly limit with a spend bar, the three workloads with "not active yet" reasons, resume mode, usage this month) | built (tsc, build) |
| Report a Problem | `report-problem.tsx`, `export function ReportProblem(props: { open: boolean; onClose: () => void })` (description with counter, optional PNG/JPG/WebP up to 2 MB uploaded to the member's own folder of `support`, page and version from `/version.json` filled in) | built (tsc, build; `owner-boundary.test.ts` checks the upload path) |
| Owner diagnostics and reports | `admin.tsx` (minimal hunk): `QueueWatchCard source="owner"` (`getOwnerDiagnostics`), `BetaReportsCard` (`beta-reports-card.tsx`); the queue watch card is gone from Home | built (tsc, build) |

Deferred: `listMyReports` has no control yet; the Resumes card (`resumes-card.tsx`) and the AI key card (`ai-key.tsx`)
still carry the provider controls that Connected Intelligence now also has (Settings' structure is UI-SHELL's:
remove them there once the section is in place); the `/advanced` engine run buttons stay where they are (they act
on the member's own engine, not technical diagnostics of others); "today" on Home uses the browser's offset.

## A. AI call-site audit (panel)

Every generation request the panel's server makes goes through `callGemini` (gemini.server.ts) or `callSecond`
(second-model.server.ts). Both now call `panelGate` first. `src/lib/airouter.test.ts` holds this table to the
source: each listed file's every `callGemini({` / `callSecond({` names the listed workload, no other file under
`src/lib` or `src/routes/api` calls either, and no file outside the two clients posts to a generation endpoint
(`:generateContent`, `/chat/completions`, `/v1/messages`, `/v1/responses`). Model *listings* used to check a key
(`aikey.functions.ts`, `resumemode.functions.ts`, `provision.functions.ts`) spend nothing and send no content.

| Workload asked for | Panel call site | Router workload | Tiers (in order) | Guarded | Change |
|---|---|---|---|---|---|
| Recruiter correspondence / reply drafts | `classify.server.ts draftReply` (mailbox reading, `email.server.ts`; redraft, `redraft.server.ts`) | `mail` | 1 `plainReply` when no key → 2 Gemini, then Groq → 1 `plainReply` on failure or a draft that fails `soundReply` | **yes**: every question the message asks (`questionsIn`) is checked; a guarded one (work authorization, sponsorship, prior employment, ...) means no model is asked and the plain reply is drafted, so the person answers it | new guard + gate |
| Job scoring | `score.server.ts gemini()` and `scoreInPieces` | `ranking` | 2 Gemini, then Groq in pieces → 1 keyword scorer | yes (gate); no question is put to the model | gate |
| Written-question drafts (assessment / questionnaire invitations) | `moments.server.ts` (assessment written questions, only where the invitation permits AI) | `answer` | 2 Gemini → 4 the person writes | **yes**: guarded questions are taken out before the model is asked and listed back as "[yours to answer ...]"; never drafted | new guard + gate |
| Reply classification | `classify.server.ts classify` | none (rules) | 1 only | n/a: no model | none |
| Question resolution | `resolveall.server.ts`, `questionspage.server.ts`, `review.server.ts` | none | 1 only (record, statements, rules) | n/a: no model | none |
| Resume generation | none in the panel (engine: `tailor.mjs`, `pretailor.mjs`, `resumemode.mjs` premium mode D on the member's own key via `airouter.externalAllowed`) | (engine `tailor`) | engine | engine | none |
| Employer research | none in the panel (rules and pages only: `employeraddresses.server.ts`, `places.ts`) | (engine `research`) | engine | engine | none |
| Form interpretation | none in the panel (`formintel.ts`, rules) | (engine `pick`) | engine | engine | none |
| Assessment classification | `assessagent.ts` / `assessment.ts` (rules) | none | 1 only | n/a | none |
| Questionnaire execution | none in the panel (queued to the engine's form engine, `moments.server.ts`; engine `assessrun.mjs`) | (engine `answer`/`pick`) | engine | engine | none |
| Failure diagnosis | none in the panel (`opswatch.ts`, `summary.ts`, rules) | (`diagnose`: free `false`, external `false`) | 1 only; the gate refuses any model request for it | n/a | gate refuses |

Tier 3 (a member's own paid key) is **not used by any panel call site**: the panel's three model calls stay on
the free models (Tier 2). `memberTierAllowed` is the rule a future panel Tier 3 call must pass (and is what the
Connected Intelligence view reports as "ready"); `panelGate({ tier: 3 })` refuses a workload the engine's table
keeps on the free models (`ranking`, `pick`, `diagnose`). The engine's own Tier 3 (`memberai.mjs`) is unchanged.

**Parity.** `airouter.test.ts` holds `guardOf` equal to the engine's on one shared case list: the 145 masked
production wordings of 2 Dec, the 40 prior-employment examples of `loadtest/answer-path.json` and the 38 cases of
`loadtest/airouter-guard-cases.json` (223 cases; the engine guards 148 of them: 86 of 145 production wordings,
35 of 40 prior examples, 27 of 38 shared). Also equal: `WORKLOADS`, `TIER`, key shapes, `noNewFacts` on 10 cases,
`estimateCost`, `externalAllowed` on every workload. The TS guard reuses the parity-tested panel copies of
`questionKey` (questionnaire.ts), `priorEmployment` (answerpath.ts) and `sensitiveQuestion` (deident.ts).

**Accuracy.** No engine file (root `*.mjs`) changed, so the answer benchmarks cannot move;
re-run on the branch: see the tracker (GN-P9).

**What can change for a member.** (1) A mail that asks a guarded question gets the plain reply as its draft
instead of a model draft (the person answers the question; nothing about it is guessed). Restoring the old
behaviour is not wanted: a model draft could have answered sponsorship or work authorization. (2) A guarded
written question in an assessment invitation is listed "[yours to answer ...]" instead of drafted. Neither
lowers sending: neither path sends an application.

## C. Stats definitions (`getHomeStats`)

All from the member's own rows (RLS own_rows via `app_uid`), read with their session; days in the member's
local time (`tzOffsetMinutes` from the browser, UTC when absent). `range`: `today` (since local midnight), `7d`
and `30d` (whole local days, today included), `all`.

| Number | Definition | Source |
|---|---|---|
| `applications.submitted` | Sent by ApplyNow: `jobs.status` in applied/interview/offer/rejected, `applied_at` set and in range, `apply_mode` neither `by_hand` nor `found_applied` | `jobs` |
| `applications.confirmed` | Employer receipt matched: `confirm_state = confirmed`, `confirmed_at` in range (an application sent earlier counts on the day it was confirmed) | `jobs` |
| `applications.byYou` / `alreadyThere` | The person's own ("I applied") / found already with the employer: never in `submitted` | `jobs.apply_mode` |
| `notApplications.attempts` | Times a run took a posting in hand in range (`job_events.kind = attempted`); **never an application**; null if the history is not readable | `job_events` |
| `notApplications.uncertainNow` | Sends that may have gone but were not seen to land, now (`needs_help` with `help_reason` unconfirmed/interrupted or `send_hold = uncertain`, `applied_at` null); **never an application**, never resent | `jobs` |
| `employer.interviews/offers/rejections` | One per posting and kind, dated by the move (`job_events`); without a readable history, the current status of the range's applications (noted in `notes`) | `job_events`, `jobs` |
| `outcomes` | Of the applications submitted in range, where each stands now: confirmed (overlay), interview, offer, rejected, `noResponse` (still `applied`) | `jobs` |
| `rates` | `confirmed` = confirmed/submitted; `response` = (interview+offer+rejected)/submitted; `interview` = (interview+offer)/submitted; `offer` = offer/submitted; each with a 95% Wilson interval and `tooFewToTell` under 20 applications | computed |
| `series` | Per local day: submitted, confirmed, interviews, offers, rejections | computed |
| `trend` | Submitted in this range against the range before it of the same length; `change` null and `tooFewToTell` when both are under 10; null for `all` | computed |
| `needsYou` | `questions` (the Questions page's unique-question count, as the activity badge), `assessments` (invited/reminded), `signIns` (`help_reason = login`), `humanChecks` (`captcha`), `uncertain`; `total` their sum | `questionspage.server.ts`, `assessments`, `jobs` |
| `running` | `profile.autopilot` (null if unreadable) | `profile` |

Reads are paged (1,000 a page, at most 20,000 rows a list; a cut list is named in `notes`). Tested on fixtures in
`homestats.test.ts` (including a database without `job_events`).

## D. Report a Problem

- **Migration `20261213140000_support_reports.sql`** (additive, idempotent; applied twice cleanly on local
  Postgres 16; grants before RLS; nothing to anon; no SECURITY DEFINER function). Table `support_reports` (id,
  user_id default `app_uid()` → `profile(user_id)` on delete cascade, created_at, page ≤300, app_version ≤80,
  description 1..2000, screenshot_path (own-folder shape only), diag jsonb object ≤16 KB, status
  open/seen/closed). Policies: members insert (status open only) and read their own (`app_uid`,
  `is_active_member`); the owner reads all and updates the status (`is_app_owner`); nobody deletes through the API.
  Private bucket `support`: members add to and read their own folder (`<app_uid>/<uuid>.png|jpg|webp`), the owner
  reads all.
- **Sanitizing (`support.ts`)**: diag keys naming a secret (token, cookie, session, password, authorization, key,
  jwt, ...) are dropped; credential-shaped strings (JWTs, `sk-`, `sk-ant-`, `gsk_`, `AIza`, `sb_secret_`, GitHub
  tokens, Bearer headers, OAuth `code=`/`state=`, long hex/base64) and SSN-shaped numbers are cut; e-mail addresses
  other than the member's own are replaced; depth 4, 40 keys a level, 20 items a list, 500 characters a string,
  12 KB in all. The description keeps the member's words with credentials cut out.
- **Owner notice** (`support.server.ts notifyOwner`): `sendToSelf` on the owner's own connected Gmail (scoped with
  `forUser(supabaseAdmin, owner)`, as the cron passes do; kept out of `support.functions.ts`, which never imports the
  server's client, `activeperson.test.ts`), naming the page, build and report id only, never the description. Best effort; no mail path
  (Gmail not connected) returns `notified: false` and the report is still stored. Rate limit: 5 reports a member
  an hour.
- Isolation test `loadtest/support-reports.test.sql` (added to loadtest.yml's isolation step; passed locally),
  removal test seeded with a report (passed locally), `support_reports` in `OWN_TABLES`, the `support` bucket in
  `memberpurge.server.ts FILE_PLACES`.

## E. Owner-only diagnostics

- `getOwnerDiagnostics` returns the queue watchdog's counts by class and reason, the switches, answer loops, the
  day's figures and the maintenance registry to the owner only (`is_app_owner` on the server); anyone else gets
  `{ ok: false, message: "For the owner only." }`.
- `getQueueWatch` is unchanged (the existing Home card still calls it; members get their own watchdog counts and no
  maintenance registry). Moving the card is a Lovable step (panel-lovable.md section 4); after it, Home calls only
  `getHomeStats`, `getJourney`, `getActivity`.
- **Moves to owner administration**: the Queue watch card (`queue-watch-card.tsx` on Home) → Admin, via
  `getOwnerDiagnostics`; the engine run buttons and technical counts of `/advanced` (`dashboard-diagnostics.tsx`:
  run discovery / scoring / applier / sweep) → Admin; Beta reports (`listReports`, `setReportStatus`) → Admin.

## Security notes

- No key ever reaches the browser: `getConnectedIntelligence` returns booleans for saved keys; tested.
- Every new function reads and writes with the signed-in member's session (RLS); the service key is used only to
  find the owner and send the owner's notice (`submitReport`), never to read a member's rows.
- Owner-only functions check `is_app_owner` on the server; the table and bucket policies enforce the same.
- Problem reports are the one member-written content the owner reads (the owner-least-privilege rule keeps
  applications, answers, mail, credentials and resumes from the owner): a member sends a report to the owner on
  purpose, and the dialog says so. `owner-boundary.test.ts` was extended (not loosened): the list of files that
  touch the file store now names `support.functions.ts`, and the test checks that it only makes signed links from
  the `support` bucket, after `is_app_owner`, and never imports the server's client.
- `panelGate` keeps guarded classes from every panel model call; the model calls stay de-identified (deident.ts).
- Public logs: none of the new code prints content; `panelRouterCounts` keeps counts only.

## Limitations

- `getHomeStats` "today" uses the browser's offset, not the member's stored timezone; a member who travels sees
  their device's day.
- Interviews/offers before `job_events` existed (28 Nov) are dated by the posting's status only in the no-history
  fallback.
- Screenshots: the browser uploads to the `support` bucket itself (storage RLS); the server checks the path's
  shape and folder, not the file's bytes or size (the Lovable prompt caps it at 2 MB, png/jpg/webp).
- The owner notice needs the owner's Gmail connected; otherwise reports are only in Admin.
- Panel Tier 3 is a rule only; no panel call site spends a member's key.

## Tracker

| Row | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| GN-P1 | TS guard equal to the engine's | `guardOf` equal on the shared case list (223 cases), plus workloads, key shapes, noNewFacts, cost, externalAllowed | tested (isolated) | `src/lib/airouter.test.ts` |
| GN-P2 | Every panel model call routed | `callGemini`/`callSecond` require a workload and pass `panelGate`; every call site named; no direct generation request elsewhere | tested (isolated) | `airouter.test.ts` "every panel model call passes the gate"; tsc |
| GN-P3 | Guarded questions never reach a panel model | mail drafts and written-question drafts check questions; gate refuses | tested (isolated) | `airouter.test.ts`; reply/moments vitest files pass |
| GN-P4 | Tier 3 only with consent + limit | `memberTierAllowed` refuses without tick, key, model, prices, limit, ledger, room | tested (isolated) | `airouter.test.ts` |
| GN-P5 | Connected Intelligence functions | one view, one save, revoke; no key returned; no second store | tested (isolated) | `connected.test.ts`; `resumemode.server.ts` shared reader |
| GN-P6 | getHomeStats | definitions above; attempts/uncertain never applications; fixtures | tested (isolated) | `homestats.test.ts` |
| GN-P7 | Report a Problem | migration, RLS, bucket, sanitizer, owner notice, owner list | tested (isolated) | `support.test.ts`, `loadtest/support-reports.test.sql` (local PG16), removal test |
| GN-P8 | Owner-only diagnostics | server-side owner check | built | `ownerdiag.functions.ts` |
| GN-P9 | Zero regression | unit, tsc, eslint, wfcheck, vitest, accuracy 0 wrong, parity, heldout, production benchmark unchanged | see hand-back | checks.yml run on `gen/panel` |
| GN-P10 | Inventory | new server functions in docs/UI-OVERHAUL.md 15.1 | tested | `sync-scripts.test.ts` |
| GN-P11 | Lovable note | migration to apply; the interface is ours | written | [panel-lovable.md](panel-lovable.md) |
| GN-P12 | Home UI | START/STOP in words, readiness, needs (top 3), tiles, charts with filters, recent activity, signature; attempts and unconfirmed sends never called applications | built, tested (render) | `home-dashboard.tsx`, `home-stats.tsx`, `home-ui.test.ts`, vite build |
| GN-P13 | Connected Intelligence UI | the full section, exact export | built | `connected-intelligence.tsx` |
| GN-P14 | Report a Problem UI | form with screenshot, page and version, exact export | built | `report-problem.tsx`, `owner-boundary.test.ts` |
| GN-P15 | Owner-only diagnostics UI | queue watch and reports in Admin, gone from Home | built | `admin.tsx`, `beta-reports-card.tsx`, `queue-watch-card.tsx` |
