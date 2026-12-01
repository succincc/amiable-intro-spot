# fc-mock2: completing the mock-candidate tests (30 Nov - 1 Dec 2026)

Isolated stack only: local Postgres (cmp_tpl2 + supabase/migrations >= 20261129110000), PostgREST, `loadtest/e2e/fullgate.mjs`
(sign-in, the admin user API, the file store with every file row written AS the caller so the store's real policies decide),
`portal.mjs` (controlled employers + fixture assessment), `gmailstub.mjs` (mail + calendar free/busy), `modelstub.mjs`
(scripted answer key, NOT a model), the panel (`vite dev` of this branch) driven by Playwright. Run: `node loadtest/e2e/mock2.mjs <out>`
(ports 56921-56927). No production row, real employer, mailbox, calendar, phone or provider touched; the browser's requests
off loopback are aborted and counted (0).

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Registration + resume upload through the real panel UI | Request access form -> pending sign-in -> owner approves in /admin -> sign in -> resume uploaded as a real PDF (3) / DOCX (2) through the UI -> email -> preferences -> confirm -> START, timed | tested-synthetic | 5/5 candidates reach "Running" by the panel's own START; 5 uploads stored under u/<id>/resume/ by the store's policies; resume_text holds the candidate's own name. Defects fixed: PDF upload failed with "Invalid `workerSrc` type." where the worker URL import hands back the module (resume-parse.ts falls back to pdf.js's main-thread worker); local stand-in lacked Supabase's storage grants (harness). Email consent remains SIMULATED (token row as the callback writes it). |
| 2 | Discovery from controlled employer sources | GH- and Workday-shaped sources on loopback, real reader, keep/leave per person | tested-synthetic (JSON-LD: not attempted here; discover.mjs's own e2e covers JSON-LD pages) | quick.mjs via forusers.mjs + QUICK_MOCK_EMPLOYERS: 10 boards, 20 requests, 0 errors. AS ONBOARDED: 0 of 20 near-home postings kept (no home location on file -> every on-site posting is "far"). With home city/state set: 4/4 kept per person, 0 far, 0 other-title, 0 other people's employers; saved as `new`. Scoring: needs a model key (not on this stack) -> 0 scored. |
| 3 | Opportunity ranking | held migration on the test DB only; fitwrite.mjs; claim order = score+fit; safeguards | tested-synthetic | 5/5 people: claim order == score+fit_rank desc, found_at; fit changed the order vs score alone for 5/5; held (send_hold), pressed, 3-attempt and skipped postings never claimed (0); cap 2 -> exactly 2 claims. fitwrite wrote 8/8 per person. |
| 4 | Interview scheduling via controlled calendar | free/busy stubbed; invitation -> availability -> slot; nothing reaches a real calendar | tested-synthetic | Defect fixed: calendar.server.ts called www.googleapis.com directly even on a test stack (now googleBase + GOOGLE_CALENDAR_STANDIN_URL, loopback + APN_TEST_STACK only). gmailstub.mjs POST /calendar/v3/freeBusy. calendar-standin.test.ts 3/3: busy read at the stand-in, offered times avoid busy (+15 min pad), held as "offered" on the profile, revoked grant -> no times, 0 non-loopback requests. Booking is NOT LIVE as shipped (booking.server.ts). |
| 5 | Authorised assessment execution | written AI + delegation permission read by ingest; assessrun on fixture; employer record; application resumes | tested-synthetic | assess-permitted.e2e.test.ts (production ingest: assessmentsMoveOn -> recordMissedAssessments): permitted/permitted recorded; same invitation without the sentence -> "not stated"/"not stated". assessrun ASSESS_LANE=on (answers from modelstub.mjs, a scripted answer key, not a model): permitted invitation + permitting page -> completed by the lane, 1 employer record (both answers right), its application back to queued; invitation and page without permission -> handed to the person (delegation_not_stated), 0 employer records, application stays needs_help. With no model at all: both handed to the person (both_permitted_no_model). |
| 6 | Complete account cleanup via /admin | 0 rows in every user_id table, 0 files, login gone; others + owner untouched | tested-synthetic | 5/5 removed by the owner's own "remove" in /admin: 38 user_id tables -> 0 rows, store rows 0, files on disk 0, auth user 0; the not-yet-removed candidates' and the owner's row counts unchanged after each removal. |
| 7 | Defect: bulk "confirm all" confirmed sensitive defaults | a new account's veteran status ("I am not a protected veteran", the column default) was confirmable in one click under "Only you can answer this; ApplyNow never guesses it" | fixed + tested | bulkconfirm.ts + review.functions.ts confirmShownFacts: sensitive facts are never bulk-confirmed; bulkconfirm.test.ts 3/3. UI part: Lovable prompt. |

Final run (1 Dec 00:10-00:16 UTC): 59/59 steps ok; 0 browser requests off loopback; 0 page errors (realtime websocket aside: the stand-in has no realtime).
Per candidate (seconds): request access 1.1-1.9, pending sign-in 11.5 (driver wait), approve 1.1-1.2, sign in 3.6, upload 0.6-1.2,
email (SIMULATED) 0, preferences 3.8-4.0, confirm 13.0-13.1, START 4.1, removal 5.4-11.3.

Findings for the owner (not changed here):
- START with no home location: the setup never asks for one; `remote_ok` and `locations` default to true/{Remote}, so journey.ts
  "where you live (or remote only)" is met for everybody. The quick reader then treats every on-site posting as far:
  0 of 20 near-home fixture postings kept as onboarded, 20 of 20 once a home city/state is on file.
- Titles filled from the resume (setup.functions.ts afterResume -> titles.server.ts suggestTitles, limit 75): the five got
  18-33 search titles each though they typed 2, e.g. a personal banker "Help Desk Technician", "Audit Associate"; a medical office
  administrator "Warehouse Supervisor", "Store Manager"; a software developer "Account Coordinator". They are shown as tags in
  step 3, but nothing says they were added.
- fitrank's adjustment barely separates the person's titles from unrelated ones on these fixtures (+0.28..+0.46 vs +0.29 for
  "Forklift Operator" for a software developer): it reorders within a score, as designed, and nothing more.
