# st-mock: mock-candidate journey on an isolated stack (Operation Stress Test, 30 Nov 2026)

Everything here runs on a local stack: Postgres from `cmp_tpl2` + `supabase/migrations >= 20261129110000`,
PostgREST behind `loadtest/e2e/gateway.mjs`, controlled employers (`loadtest/e2e/portal.mjs`), the local
Gmail stand-in (`loadtest/e2e/gmailstub.mjs`) and the real engine (`forusers.mjs apply.mjs`). No production
row, no real employer, mailbox, phone or assessment provider is touched.

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Hard server-side test-account isolation | Test account (RFC 2606/6761 domains + `TEST_ACCOUNT_EMAILS`/`TEST_ACCOUNT_DOMAINS`) refused: off-fixture navigation/requests/press (outbound.mjs route + beforePress), off-fixture assessments (assessrun.mjs), email to non-test recipients (gmail.server.ts, read from the raw message's own To/Cc/Bcc), calls (dial.server.ts runCalls), workflow dispatch (engine.functions.ts x3, journey.functions.ts START wake). Real account unaffected. | tested-synthetic | unit.mjs +10 (769 pass); src/lib/testfence.test.ts 11 pass; loadtest/e2e/fencecheck.mjs real Chromium: test account refused 127.0.0.2 + greenhouse, Submit held; real account loads both |
| 2 | Five fictional candidates | Distinct resumes/histories/preferences/availability; example.test addresses; 555-01xx numbers | implemented | loadtest/e2e/candidates.mjs |
| 3 | Whole journey per candidate | Each step timed; submissions verified against the employer's own record | tested-synthetic | loadtest/e2e/mock.mjs (result JSON in hand-back) |
| 3a | Simulated Gmail (owner addition) | Production mail code unchanged; base URLs to a loopback stand-in only when `APN_TEST_STACK=1` and the address is loopback; token refresh, invalid_grant -> reconnect, sealed-state reconnect; sends captured; real recipients refused | tested-synthetic | src/lib/mock-mail.e2e.test.ts, gmailstub.mjs |
| 3b | Admin account removal | Every row of the person gone | fixed + tested-synthetic | Defect: assessments, job_events, posting_seen hold user_id with no FK to auth.users, so deleteUser left them; files in storage (artifacts u/<id>/, archive <id>/) also left. Fix: memberpurge.server.ts before deleteUser |
| 4 | Confusion / manual intervention log | Exact screen + text | partial | Panel UI not driven (see blockers) |

Blockers / not done:
- Panel UI (TanStack Start) not driven with Playwright in this sprint: its server functions need the Supabase
  auth API (sign-up, getClaims) and the storage API, which the local gateway does not provide; steps were run at
  the database/API layer the UI calls, and are labelled so in the per-candidate table.
- Google OAuth consent cannot complete offline: the token row is written as the callback writes it, with the
  code exchange and userinfo answered by the stand-in.
