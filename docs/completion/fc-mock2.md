# fc-mock2: completing the mock-candidate tests (30 Nov 2026)

Isolated stack only (local Postgres from cmp_tpl2 + migrations, PostgREST, stand-in gateway, portal, Gmail/Google stand-in).
Ports 56921-56929. No production row, real employer, mailbox, calendar, phone or provider touched.

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Registration + resume upload through the real panel UI | sign-up form -> owner approves in /admin -> resume PDF (+DOCX) uploaded through the UI -> onboarding -> START, per candidate, timed | in progress (driver built: mock2.mjs + fullgate.mjs + resumefile.mjs + setupsteps.mjs) | defect found + fixed: every PDF upload failed with "Invalid `workerSrc` type." where the server hands back the worker module (resume-parse.ts fallback to pdf.js main-thread worker) |
| 2 | Discovery from controlled employer sources | fixture GH/Workday/JSON-LD sources on loopback, real discovery code, then qualification/scoring | not started | |
| 3 | Opportunity ranking | held migration on the test stack only; fitwrite.mjs; claim order follows score+fit; safeguards hold | not started | |
| 4 | Interview scheduling via controlled calendar | freebusy (and booking) stubbed; invitation -> availability -> slot; nothing reaches a real calendar | tested-synthetic | defect fixed: calendar.server.ts called www.googleapis.com directly even on a test stack (now googleBase + GOOGLE_CALENDAR_STANDIN_URL); gmailstub.mjs answers POST /calendar/v3/freeBusy; calendar-standin.test.ts 3/3 pass (busy read at the stand-in, offered times avoid busy, held as "offered", revoked grant -> no times, 0 non-loopback requests). Booking itself is NOT LIVE as shipped (booking.server.ts) |
| 5 | Authorised assessment execution | written AI+delegation permission; assessrun.mjs on fixture; employer record; application resumes | not started | |
| 6 | Complete account cleanup via /admin | 0 rows in every user_id table, 0 files, auth user gone; others untouched | in progress | |
