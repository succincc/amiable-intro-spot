# Operation Vanguard — Checkpoint 7: Autonomous Digital Representative & Communication Orchestration

Baseline: commit `0cd24d89` (isolated Vanguard draft branch `thr_dgnbrwh8qtvz`).
No merge, publication, production database writes, live employer emails, or live phone calls were performed.

## Reused Existing Infrastructure (Zero Parallel Systems)

Checkpoint 7 connects ApplyNow's existing communication modules through a single lightweight bridge (`src/lib/representative.server.ts`) with no new tables, no second Gmail engine, and no redundant AI router:

- **Email classification, planning & guards**: `src/lib/replykind.ts`, `src/lib/replyplan.server.ts`, `src/lib/replyguard.server.ts`, `src/lib/email.server.ts`, `src/lib/gmail.server.ts`.
- **Verified member knowledge**: `candidate_knowledge` (Question Zero verified-only contract) alongside `review_marks` and `profile`.
- **Domain verification for untrusted inputs**: `src/lib/outreachgate.ts` (`siteOf`, `employersSite`).
- **Phone 2.0**: `src/lib/dial.ts`, `src/lib/dial.server.ts`, `src/lib/caller.ts`.
- **Persistent communication state**: `jobs`, `emails`, `job_events`, `companies`, `profile.interview_holds`, `reply_switches`.

## What Was Connected & Hardened

1. **Autonomous Employer Correspondence**:
   - `replyplan.server.ts` consults verified `candidate_knowledge` facts alongside `review_marks` for `verified_facts` replies.
   - `replykind.ts` + `replyplan.server.ts` + `email.server.ts` + `gmail.server.ts` handle résumé requests by attaching the member-specific `jobs.tailored_resume` (or profile fallback) in-thread via `sendWithAttachment`, failing closed to a draft when no résumé is on file.
   - `offer_details` requests missing written offer details (compensation, location, employment type, start date, conditions, deadline) without accepting or declining offers.
2. **Phone-to-Email & Status Orchestration (`src/lib/representative.server.ts`, `src/lib/dial.server.ts`)**:
   - **Recruiting referrals**: Re-checks live `autopilot`, `auto_reply`, and `reply_switches.follow_up`, verifies the extracted email domain against the employer via `outreachgate.ts`, dedupes via `job_events` (`referral_followup_sent`), and sends a disclosed follow-up email (with tailored résumé when present), falling back to member notification (`sendToSelf`) if unauthorized or unverified.
   - **Callback requests**: Re-checks live `autopilot` and `calls_enabled`, checks employer restrictions, and records a single bounded `callback_scheduled` event (preventing duplicates), falling back to member notification when calling is off or suppressed.
   - **Employer rejections**: Updates `jobs.status` from `applied`/`interview` to `rejected` (never overwriting `offer`) and logs `call_rejection_recorded`.
   - **Prefer written communication**: Detects written-only requests in `dial.ts` (`preferEmail`), stamps `[PREFER_EMAIL]` in `call_note`, and suppresses future automated calls to that employer.
3. **Targeted Phone 2.0 Reliability Fixes (`src/lib/dial.server.ts`)**:
   - **Atomic reservation**: Conditional update `.eq("id", j.id).is("call_state", null).select("id")`.
   - **Fail-closed START/STOP**: Missing or errored live profile read immediately returns `stopped`.
   - **Durable DNC suppression**: Queries suppression flags directly across all historical `jobs` rows (`checkEmployerRestrictions`) rather than a 400-row sample.
   - **Uncertain provider failures**: Only deterministic 4xx pre-dial refusals roll back `call_state` to `null`; 5xx/timeout/ambiguous responses record `call_state: "uncertain"` with `[PLACEMENT_UNCERTAIN]` so they are never auto-retried.

## Fixture-Tested vs. Live-Verified

- **Fixture-tested (controlled Vitest suites)**: Recruiter fact Q&A via `candidate_knowledge`, résumé-request in-thread tailored attachment + fail-closed missing résumé, phone referral autonomous email + untrusted-domain rejection + dedupe, callback scheduling + dedupe, employer call rejection + `PREFER_EMAIL` suppression, mid-pass STOP fail-closed holding, offer-details request without acceptance + promo rejection, durable DNC beyond 400 rows, 5xx uncertain placement hold, and 30-member isolation.
- **Not live-verified**: Real Gmail OAuth sends, live ElevenLabs/Twilio outbound calls, live employer transcripts, and production Supabase writes (intentionally excluded by Checkpoint 7 rules).

## Operating Costs & Remaining Blockers

- **Operating costs**: **$0 mandatory additional cost**. Uses existing Gmail, Supabase, and deterministic rule/knowledge pipelines; calling remains optional BYOK.
- **Remaining blockers**: Live Gmail/Phone 2.0 end-to-end verification and production release authorization remain deferred until final Vanguard certification.