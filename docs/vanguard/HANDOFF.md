# Operation Vanguard: technical handoff (3 Dec 2026)

This is a handoff, not a build order. The certified beta (docs/RELEASE-BETA-1.md, tag `beta-1-certified`) must stay
stable: build each module on a `vanguard/<module>` branch, OFF by default, and reach `main` only through CI, loadtest,
e2e, the smoke suite (loadtest/e2e/smoke-ui.mjs) and prodcheck. Costs below are approximate list prices; check them
before committing.

**Rules that apply to every module** (owner's standing rules, unchanged):
- No CAPTCHA, login-wall or platform-restriction bypass.
- Never sign in to or automate a member's LinkedIn, Indeed, ZipRecruiter, Glassdoor or Monster account.
- Never fabricate qualifications, history, eligibility or consent.
- Never guess protected answers (citizenship, authorization, sponsorship, clearance, disability, veteran, criminal
  history).
- Never type SSN or DOB.
- No secrets in public logs.
- Zero mandatory cost to members.
- Nothing live without the owner's authorization.

---

## 1. Expanded assessment automation and multi-page execution
- **Existing:**
  - Six categories: src/lib/assesscat.ts (`listAssessmentCategories`).
  - Reconciliation: assessrecon.mjs, assessreport.mjs, assesscover.mjs, assessgap.mjs.
  - Policy: assesspolicy.mjs (panel side: src/lib/assesspolicy.functions.ts and assesspolicy.server.ts).
  - Execution lane: assessexec.mjs and assessrun.mjs, workflow .github/workflows/assess.yml (every 3 h), with
    `ASSESS_SCHEDULED_MODE` = off / rehearse / on and `laneMayStart`.
  - Licence gate: credgate.mjs.
  - Tests: assesstest.mjs (31/31) and assesslane.e2e.mjs.
  - Docs: docs/genesis/assess.md, assess-autonomy.md, assess-lovable.md.
- **Functional today:**
  - Factual questionnaires (availability, work history, preferences) are filled from verified facts.
  - STOP is re-checked before every item and at the press.
  - Completion is recorded and the application re-queued.
  - "Never show me assessments" sets personal tests aside, reopenably.
  - The production rehearsal opened 1 form, which held 0 fields: it was an intro page.
- **Incomplete:**
  - Multi-page flows: pressing Next or Continue through intro pages and reading each page again. The rehearsal stops at
    page 1 by design.
  - A live completion of a real questionnaire has never happened. The first one needs `ASSESS_SCHEDULED_MODE=on`,
    autopilot on and owner authorization.
  - Vendor coverage: Workday-hosted questionnaires go to the person, unopened (9 of 12 in production). Vendor-specific
    readers (Traitify, SHL, HireVue, Criteria) are not built.
- **Hard limit (not negotiable in code):** cognitive, skills, coding, personality, video, proctored, or any test that
  asks the candidate to attest personal completion is never taken by the AI. Doing so misrepresents the candidate to
  the employer. These stay "yours to take" or set aside.
- **Dependencies:** none paid. Runs on the GitHub Actions browser; vendor pages may need the member's portal session,
  which is already sealed in `site_accounts.session_state`.
- **Integration points:**
  - assessexec.mjs: a page loop with a per-page field census, a max-pages cap and a STOP check per page.
  - The `assessments` table: page-level progress.
- **Costs:** Actions minutes only.
- **Acceptance tests:**
  - Multi-page fixture forms (intro → 3 pages → review → submit) in assesslane.e2e.mjs.
  - STOP mid-flow leaves the assessment unsubmitted.
  - A personal test is never opened.
  - A rehearse run against production presses nothing.
  - One owner-authorized live completion, recorded with evidence.

## 2. ApplyNow Phone 2.0: inbound calling and personalized voice
- **Existing (outbound, built, member-paid):**
  - src/lib/dial.server.ts, src/lib/calling.functions.ts, src/lib/caller.ts, src/lib/calls.ts.
  - UI: src/components/mission-control/calling-extra.tsx (keys), call-sheet.tsx, call-rehearsal.tsx.
  - Tables: drizzle 0030_calls, 0031_calling_extra, 0032_live_calls.
  - Location numbers: phones.mjs and phonecountry.mjs (OpenStreetMap, free), workflow phones.yml.
- **How outbound works today:** calls go through the member's own ElevenLabs Conversational AI agent on the member's
  own Twilio number. They happen on weekdays at 10–12 and 2–4, one per place and a dozen a day at most. The agent states
  only confirmed facts and offers only free calendar windows.
- **Incomplete (designed in docs/genesis/COMMS.md, not built):**
  - Inbound: a signed post-call webhook route, matching the caller to an employer and vacancy, a per-member summary
    e-mail, spam filtering, voicemail fallback, a missed-call notice and a spending cap.
  - Voice cloning: the member's explicit recorded consent, plus a disclosure on every call.
- **Dependencies:** the member's ElevenLabs and Twilio accounts; a public HTTPS webhook (a panel server route).
- **Legal:** say "authorized AI assistant" on every call. Get recording consent where the caller is located (two-party
  consent states). Calling rules (TCPA) apply to outbound calls.
- **Costs (member-paid):**
  - ElevenLabs Conversational AI: about $0.08–0.10 per minute, plus a plan that includes voice cloning.
  - Twilio: a number is about $1.15 a month; voice is about $0.01–0.014 per minute.
- **Integration points:**
  - A new `src/routes/api/` webhook with signature check.
  - The `calls` table with direction = inbound.
  - The inbox classifier, for matching.
  - mail.yml for the summary e-mail.
- **Acceptance tests:**
  - Synthetic inbound calls (signed and unsigned payloads).
  - Wrong-member isolation.
  - Disclosure present in every transcript.
  - The spending cap stops calls.
  - No call outside the window.
  - Smoke and loadtest stay green.

## 3. Experimental digital representative and authorized video meetings
- **Existing:** nothing built (docs/genesis/COMMS.md, "Experimental digital career representative"). The calendar is
  free/busy only, in calendar.server.ts.
- **Constraints:**
  - Consented enrollment of voice and appearance.
  - Always disclosed as AI.
  - Never used in an interview or assessment that requires the candidate personally. Any employer-facing use needs
    that employer's explicit agreement.
  - Off by default.
- **Dependencies:** an avatar or video vendor (e.g. HeyGen, Tavus, D-ID), a meeting platform API, and storage of
  biometric-like data. Illinois BIPA and similar laws apply.
- **Costs:** vendor video is roughly $0.10–1.00 or more per minute, plus enrollment fees (member-paid).
- **Integration points:** none in the certified code. Build as a separate module behind a member switch.
- **Acceptance tests:**
  - A consent record exists before any enrollment.
  - The disclosure is rendered.
  - It cannot be scheduled into an interview slot.
  - Data deletion works.

## 4. Indeed, LinkedIn, ZipRecruiter and Monster
- **Existing:**
  - major-boards.yml with boardpass.mjs and docs/BOARDS.md: board postings are routed to the employer's own
    application, or to the member's "apply yourself" list.
  - No board page is opened and no board account is signed in to. The signed-in board search was retired on 30 Nov 2026
    because every board forbids it.
  - zipmcp.mjs reads ZipRecruiter's public search, which speaks the Model Context Protocol and needs no account. It
    collects employer names only.
  - Free public feeds (feeds.yml).
- **Functional today:**
  - Discovery of board-listed jobs, applied on employer sites.
  - "Apply yourself" lists for the rest.
- **Allowed paths forward:** official partner programs only. Not allowed: scraping signed-in pages or automating member
  accounts.
  - Indeed: Indeed Apply and the Job Sync API need an ATS or employer partnership. A job-seeker tool is generally not
    eligible.
  - LinkedIn: Talent Solutions APIs are partner-gated, and apply-on-behalf is not offered.
  - ZipRecruiter: the publisher or partner API needs approval; the public MCP search is already used.
  - Monster: a partner or publisher feed, by agreement.
- **Costs:** partner terms; usually free for publishers, revenue-share or paid for ATS partners.
- **Acceptance tests:**
  - Any new source passes the existing privacy net (quiet.mjs).
  - A test asserts that no board domain is ever navigated by the browser.
  - Dedupe against the employer-site posting.

## 5. Sorce.jobs competitor research (Monster coverage)
- **Existing:** none. No research has been done in this repository; nothing here asserts how Sorce works.
- **Research questions:**
  - Where its Monster postings come from: publisher feed, aggregator or scrape.
  - Whether it applies on the board or on the employer site.
  - How it handles login walls and assessments.
  - Its pricing and volume claims, against our measured funnel (docs/completion, the supply report).
- **Method:** public pages, terms and app-store listings only. No account abuse and no scraping of their service.
- **Output:** a short memo with sources, then a decision on whether a lawful Monster feed exists for us.

## 6. MCP and external AI assistant integration
- **Existing:** the design in docs/genesis/AGENT-INTEGRATIONS.md, deferred by the owner.
  - It covers principles, read-only member tools (each wraps an existing server function), owner-only diagnostic
    tools, a Lovable prompt and a review checklist.
  - The build was stopped before any push.
  - zipmcp.mjs is our only MCP client.
- **Incomplete:** everything server-side.
- **Constraints:**
  - Read-only.
  - Scoped to the signed-in member.
  - No credentials in tool output.
  - Owner tools refuse members.
- **Dependencies:** Lovable Agent Integrations, or an MCP server route on the panel.
- **Costs:** none beyond hosting.
- **Acceptance tests:**
  - Member A's token cannot read B.
  - Owner tools refuse members.
  - Outputs contain no secrets (privacy net).
  - Rate limits apply.

## 7. iCIMS throughput
- **Existing:** icims.mjs and .github/workflows/icims.yml read postings from about 30 iCIMS employer portals (found by
  the resolver) into the normal queue.
- **Functional:** discovery.
- **Incomplete:** the application side is not measured. The Genesis tracker (GN3) lists iCIMS as not investigated.
  Typical blockers are portal account creation (one account per employer), CAPTCHAs (which must go to the person) and
  multi-page forms.
- **Integration points:**
  - The apply.mjs adapter dispatch (ats.mjs, atsid.mjs).
  - The portal accounts in `site_accounts`.
- **Costs:** none.
- **Acceptance tests:**
  - Fixture iCIMS forms in agentfixtures.mjs.
  - A per-portal sent/tried ratio measured in a gap between rounds.
  - Zero resends of an uncertain submission.

## 8. Stale-queue recovery
- **Existing:** stuck.mjs and .github/workflows/stuck.yml classify every `needs_help` posting by what its own record
  proves stopped it, and whether it can be recovered without the person. They report counts only.
- **Related:**
  - The resolve pass (answers.yml, repository_dispatch `resolve`) runs every 6 h and releases postings once their
    questions are answered.
  - Fresh-first claiming means old postings lose priority.
- **Incomplete:**
  - Automatic re-queue for the recoverable classes.
  - Expiry or closing of postings past their freshness window.
  - The Genesis tracker (GN3) lists it as not investigated.
- **Integration points:** the waitingClass classes in stuck.mjs; the jobs status transitions in apply.mjs.
- **Costs:** none.
- **Acceptance tests:**
  - Each class has a fixture.
  - A recovered posting is never resent if its last attempt was uncertain.
  - Counts before and after are recorded in a gap.
