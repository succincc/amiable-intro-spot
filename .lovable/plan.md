# Operation Vanguard — implementation plan (plan only, nothing built)

Sources read: docs/vanguard/HANDOFF.md, docs/RELEASE-BETA-1.md (baseline marker `2026-12-03-a98ca2a65a89`, 133 migrations), plus the module sections they reference. Verified = read in this repo or on a cited public page. Assumption = marked as such.

## 0. Before any build (gate)
- **Isolation (needs your choice):** (a) a Lovable draft with its own test database for interface work, plus `vanguard/<module>` GitHub branches for engine work; or (b) a separate duplicate project. Recommended: (a). A draft does not run GitHub Actions, so engine work is tested in loadtest/e2e on its branch, never on `main`.
- **Ownership:** most of these modules are engine work (root `*.mjs`, workflows, `src/lib/*.server.ts`, `src/routes/api/public/**`, migrations). Lovable builds only screens and switches, and applies migrations you name. The engineer builds the engine side on branches.
- Every module stays OFF by default. It reaches `main` only after CI, loadtest, e2e, the smoke suite (459) and prodcheck (43/43) pass. Migrations stay additive. Remote START/STOP for 30 members, Question Zero, the privacy net (quiet.mjs) and the navy/glass interface stay as they are.

## Priority order
1. **M8 Stale-queue recovery:** biggest beta value, no cost, low risk.
2. **M1 Assessment multi-page:** builds on the existing lane.
3. **M7 iCIMS throughput**
4. **M6 Read-only MCP**
5. **M5 Sorce research memo:** document only, can run in parallel.
6. **M4 Board partner access:** mostly applications to partners.
7. **M2 Phone 2.0 inbound**
8. **M3 Digital representative:** experimental, legally heaviest.

## Modules

**M8 Stale-queue recovery**
- **Existing (verified):** stuck.mjs and stuck.yml classify `needs_help` postings but only report counts. The resolve pass runs every 6 h.
- **Gaps:** automatic re-queue for recoverable classes, and expiry of postings past their freshness window.
- **Strategy:** add a whitelist of recoverable classes. Refuse any row where `submitted_at`, `send_hold`, or `help_reason` is `unconfirmed`/`interrupted`/`submitting`. Re-queue through the existing status transitions and close expired postings as `skipped`. Lovable adds only a count line in Activity.
- **Tests:** one fixture per class; uncertain postings are never resent; before/after counts recorded.
- **Approvals:** none.
- **Credits:** about 3–6 (interface). **Running cost:** $0.

**M1 Assessments: multi-page, evidence, resumption**
- **Existing (verified):** assessexec/assessrun, assess.yml, `ASSESS_SCHEDULED_MODE`, credgate, 31/31 tests. The lane stops at page 1. 9 of 12 production assessments are Workday-hosted.
- **Gaps:** a page loop (Next/Continue, a field count per page, a page cap, STOP checked on every page), page progress, completion evidence, and vendor readers.
- **Strategy:** engine page loop. An additive column for page progress. Evidence goes into the existing `completed_by`/`submission`. Resumption uses the existing `resumed_at`. Cognitive, skills, coding, personality, video, proctored or self-attested tests are never opened; they stay with the member or set aside. Lovable shows page progress and evidence on the Assessments card.
- **Approvals:** a vendor reader only where the provider's terms allow it.
- **Tests:** fixture flow intro → 3 pages → review → submit; STOP mid-flow leaves it unsent; personal tests never opened; a rehearsal presses nothing; one live completion you authorize.
- **Credits:** about 5–10 (one migration plus the card). **Running cost:** Actions minutes only.

**M7 iCIMS throughput**
- **Existing (verified):** icims.mjs reads about 30 portals into the queue. The application side is not measured.
- **Strategy:** measure first (sent/tried ratio per portal, between rounds). Then add fixture forms, multi-page handling shared with M1, and reuse of portal accounts already in `site_accounts`. CAPTCHAs go to the member.
- **Tests:** agentfixtures for iCIMS; zero resends of an uncertain submission.
- **Credits:** about 0–3. **Running cost:** $0.

**M6 Authenticated read-only MCP (ChatGPT/Claude)**
- **Existing (verified):** design in docs/genesis/AGENT-INTEGRATIONS.md; nothing built on the server.
- **Strategy:** add an MCP server at `/mcp` with OAuth 2.1 through the backend. Each tool is read-only and wraps an existing server function under the caller's own session and row-level security. No owner tools in the member catalog. Revocation means disconnecting the client and revoking its grant. The privacy net applies to outputs, plus rate limits.
- **Approvals:** you enable the backend OAuth server (no cost).
- **Tests:** A's token cannot read B; revoked tokens fail; no secrets in outputs; rate limit enforced.
- **Credits:** about 10–20. **Running cost:** $0.

**M5 Sorce.jobs research (document only)**
- **Verified from public pages:**
  - Sorce says it "applies on company career sites: the employer's own application" [1](https://www.sorce.jobs/help).
  - It claims 3.5M+ listings "from major boards and company career sites" [2](https://www.sorce.jobs/articles/sorce-faq).
  - It names Monster only as a "traditional board" it compares itself against [3](https://www.sorce.jobs/articles/sorce-vs-traditional-job-boards).
  - Pricing is $14.99 a week or $39.99 a month for Pro [1](https://www.sorce.jobs/help).
- **Not verified:** whether its Monster listings come from a feed, an aggregator or a scrape. No public statement found. Treat this as unknown, not as proof of a Monster integration.
- **Output:** a memo in /mnt/documents, then your decision on applying for a Monster publisher feed.
- **Credits:** about 2–4.

**M4 Indeed, LinkedIn, ZipRecruiter, Monster**
- **Existing (verified):** boardpass/boardroute (employer-direct routes or the apply-yourself list), and zipmcp.mjs (public read-only search).
- **Strategy:**
  - (a) Partner applications you submit: Indeed, LinkedIn Talent Solutions, ZipRecruiter publisher API, Monster publisher feed. Assumption: job-seeker tools are generally not eligible for apply-on-behalf.
  - (b) Per-member ZipRecruiter feeds: run each member's own search through the public search, behind the existing two switches.
  - (c) Dedupe against the employer's own posting.
  - Never sign in to, open, or automate a board account.
- **Tests:** a test that no board domain is ever navigated; the privacy net passes; dedupe works.
- **Credits:** about 3–6. **Running cost:** partner terms, usually $0 for publishers.

**M2 Phone 2.0**
- **Existing (verified):** outbound calling through the member's own ElevenLabs and Twilio.
- **Gaps:**
  - A signed inbound webhook under `/api/public/`, with the signature checked.
  - Matching the caller to an employer and vacancy.
  - A summary email, a spam filter, voicemail and a missed-call notice.
  - A spending cap per member.
  - Recorded consent for a cloned voice, and "authorized AI assistant" said on every call.
  - Recording consent in two-party states.
- **Tests:** signed vs unsigned payloads; wrong-member isolation; disclosure in every transcript; the spending cap stops calls; no call outside the window.
- **Credits:** about 10–15. **Running cost (member-paid, optional):** ElevenLabs about $0.08–0.10 per minute; Twilio about $1.15 a month plus about $0.01 per minute.

**M3 Digital representative (experimental)**
- **Existing:** nothing.
- **Strategy:** a separate module behind a member switch, off by default. Consent record before any enrollment, always disclosed as AI, deletion supported. Only interview practice and meetings the employer explicitly agreed to; it can never be booked into an interview or assessment slot.
- **Approvals:** a vendor (HeyGen, Tavus or D-ID) and legal review (BIPA).
- **Credits:** about 10–20. **Running cost:** about $0.10–1.00+ per minute, member-paid.

## Totals
- **Lovable credits, approximate:** 55–100 across all eight.
- **Mandatory extra cost:** $0. Everything paid is optional and member-paid.

## Awaiting
- Your approval of this plan.
- Your choice of isolation: draft with its own test database, or a separate project.
- Which module to start first (recommended: M8).
