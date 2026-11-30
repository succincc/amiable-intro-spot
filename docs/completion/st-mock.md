# st-mock: mock-candidate journey on an isolated stack (Operation Stress Test, 30 Nov 2026)

Everything runs on a local stack: Postgres from `cmp_tpl2` + `supabase/migrations >= 20261129110000` (24 applied),
PostgREST behind `loadtest/e2e/gateway.mjs`, controlled employers (`loadtest/e2e/portal.mjs`), the local Gmail
stand-in (`loadtest/e2e/gmailstub.mjs`), the real engine (`forusers.mjs apply.mjs`, `assessrun.mjs`) and the real
panel (`vite dev`, driven by `loadtest/e2e/panel.mjs`). No production row, real employer, mailbox, phone or
assessment provider is touched. Run: `node loadtest/e2e/mock.mjs` (header lists the env; ports 56811-56816).

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Hard test-account isolation | Test account = sign-in/profile/mailbox address on RFC 2606/6761 domains (+ `TEST_ACCOUNT_EMAILS`/`TEST_ACCOUNT_DOMAINS`). Refused: browser requests/navigation/sockets off fixtures (outbound.mjs route), the reader's window (agent.mjs guardContext), Submit (outbound.mjs beforePress), engine Node fetch (testfence.mjs, except DB + free AI hosts), assessments (assessrun.mjs), email to non-test recipients (gmail.server.ts, from the raw message's own To/Cc/Bcc), calls (dial.server.ts), workflow dispatch (engine.functions.ts x3, journey.functions.ts START wake). Real account unaffected. | tested-synthetic | unit.mjs 772 pass (+13); testfence.test.ts 11 pass; fencecheck.mjs (real Chromium) pass; mock run: 6/6 rounds held, 0 refusals needed on fixtures |
| 2 | Five fictional candidates | distinct resumes, histories, preferences, availability; example.test; 555-01xx | implemented | loadtest/e2e/candidates.mjs |
| 3 | Journey per candidate | timed; employer's own record is the measure | tested-synthetic | mock.mjs: 32 steps ok; 10/10 ordinary submissions received once with the right person's name/email/phone/resume file; 0 duplicates, 0 cross-person, 0 sent for blocked postings |
| 3a | Simulated Gmail (owner addition) | production mail code unchanged; base URLs move only with `APN_TEST_STACK=1` + loopback; expired->refresh; revoked->reconnect reason->sealed-state reconnect; sends captured; real recipients refused | tested-synthetic | mock-mail.e2e.test.ts 7/7 in the stack run |
| 3b | Admin account removal | every row of the person gone | fixed + tested-synthetic | login-only removal left assessments 1, job_events 19, posting_seen 1; with memberpurge.server.ts: 0 rows anywhere |
| 3c | Mail-reading defects found by the journey | assessment invitations in employers' words | fixed + tested | classify.server.ts ("Next step: online assessment", "complete our online skills assessment"); assessagent.ts ("permits the use of AI"); assessinvite.test.ts 4 pass; classifier suites 90 pass |
| 4 | Confusion / intervention log | exact screen + text | measured (panel driven) | see hand-back; UI fixes are Lovable prompts |

Blockers / limits (evidence in the hand-back):
- Google consent cannot run offline: the token row is written as the callback writes it; code exchange, userinfo and refresh are answered by the stand-in.
- Sign-up, resume upload (storage API) and /admin (local auth.users lacks `last_sign_in_at`; no admin delete endpoint) were not driven in the panel; their rows were written as those screens write them.
- Discovery/qualification/ranking were not exercised: postings are seeded as scored fixtures (no AI key, no real discovery).
- `admin_reset_workspace` ("Empty workspace") still clears only the 16 tables of 27 Nov; needs a migration (owner decision).
