# Operation Genesis: master acceptance tracker (3 Dec 2026)

Baseline: engine certified at 8e0ab919 (main CI 47114547815, every job), records at 45eafa76.
Statuses: PROVEN (production), TESTED (CI or isolated), BUILT, DESIGNED (documented, not built), EXTERNAL, N/A.

Schedule (EST): 12:00 backend + Lovable handoff · 15:00 Lovable overhaul · 18:00 smoke test · 21:00 corrections ·
23:59 finalization.

Owners: ASSESS (assessments, qualification), ROLES (Eligible Roles, onboarding backend), PANEL (panel AI guard, Home data,
Connected Intelligence, Report a Problem), COORD (integration, design brief, owner setup, communications, certification),
LOVABLE (migrations and publishing only, from 14:20 UTC); UI-SHELL (theme, shell, navigation, branding, catalog, pages).

| # | Requirement | Owner | Status | Evidence / next |
|---|---|---|---|---|
| GN1 | Assessment lifecycle | ASSESS | TESTED (on main; reconciliation ran in production: 18 records, verify 47138774295) | Six categories (assesscat.ts, listAssessmentCategories); masked reconciliation in verify/assess runs; the 18 records: 11 need the person, 1–2 processing, 0–1 waiting on employer, 5 expired; completed by ApplyNow 0. Lane never takes cognitive/skills/coding tests; delegated completion off (no consent column). assess.yml every 3 h, lane mode via ASSESS_SCHEDULED_MODE (unset = off). CI 47131381998, e2e 47127364966 |
| GN2 | Qualification accuracy | ASSESS + ROLES | PROVEN (measured, verify 47138774295) | credgate.mjs at claim time. Owner: 1,273 queued/parked/review postings read, 33 newly set aside (RN 11, CNA 8, NP 4, CMA 3, pharmacist 2, OT 2, social work 1, pharmacy tech 1, PA 1). Member: 3,100 read, 142 set aside (RN 44, physician assistant 40, CNA 28, PT 14, LPN 6, CMA 5, social work 2, others 3). PA matches only "physician assistant"/"PA-C", never the state abbreviation. Soft wording ("preferred", "will train") never gated |
| GN3 | Throughput recoverables | ASSESS | DIAGNOSED | Greenhouse 19 tried 0 sent: all "required answer missing" (answers, not the adapter); Oracle lanes found nothing queued; iCIMS and stale queue not investigated |
| GN4 | Eligible Roles | ROLES | TESTED (on main) | eligible.ts: catalog with reasons + quoted resume lines, credential/pay/seniority gates; bench 6 fictional people: catalogs 17–40, 0 credential and 0 floor violations, the $70k cashier/manager/owner gets no cashier roles. /roles screen |
| GN5 | Eligible Roles feed the engine | ROLES | TESTED | Eligible/Both write search_config.titles via effectiveTitles (read by discover, quick, feeds, readers, scorer); real-panel e2e: approved role reaches search_config.titles; Targeted restores the person's own |
| GN6 | Onboarding | ROLES | TESTED (migration pending) | /onboarding 18 steps, server-resumable (member_setup), Back/Continue/Save and exit/Skip optional only, prefill, Confirm these once, self-ID optional with decline, existing members get "A few new things", intro once. rolesui e2e 25/25 at 375 and 1440 |
| GN7 | NEXUS panel-side guard | PANEL | TESTED (on main) | airouter.ts equal to the engine guard on 223 shared cases; callGemini/callSecond require a workload and pass panelGate; drafts never answer protected questions |
| GN8 | Connected Intelligence settings | PANEL | TESTED | getConnectedIntelligence / save / revoke; Settings → Connected Intelligence |
| GN9 | Home data from real records | PANEL | TESTED | getHomeStats: attempts and unconfirmed sends never counted as applications; small samples marked |
| GN10 | Report a Problem | PANEL | TESTED (migration pending) | support_reports + private bucket (20261213140500); sanitized diagnostics; owner e-mail; owner list in Administration |
| GN11 | Owner-only diagnostics | PANEL + UI-SHELL | TESTED | getOwnerDiagnostics server-checked; Administration visible only to the owner; /advanced sends members to Settings; the browser-extension block is owner-only |
| GN12 | Owner setup checklist | COORD | TESTED (doc) | docs/genesis/OWNER-SETUP.md |
| GN13 | Visual identity, navigation, branding, intro, catalog, Beta | UI-SHELL + PANEL | TESTED (screenshots) | Theme to the owner's mockup (gradient, glass, Inter Tight, gradient CTA); 6-item glass navigation; wordmark + BETA; Powerhouse signature on login/about/intro/footer; /about with measured facts only (no Advanced DM Bot multiplier); ProductIntro 8 cards. Screenshots at 375 and 1440 |
| GN14 | ApplyNow Phone inbound, voice personalization | COORD | DESIGNED (off) | docs/genesis/COMMS.md: outbound exists (member's own ElevenLabs + Twilio); inbound needs its own certification |
| GN15 | Calendar and interview intelligence | COORD | BUILT (existing) / DESIGNED (additions) | docs/genesis/COMMS.md |
| GN16 | Experimental digital representative | COORD | N/A for beta (not built, off) | docs/genesis/COMMS.md |
| GN17 | Consumer UI implementation | UI-SHELL, PANEL, ROLES, ASSESS | TESTED (integrated 5300c93d) | All four branches green in CI; integrated tree: unit 1570, vitest 153 files, tsc, eslint, wfcheck, vite build, uiwiring 0 dangling, accuracy 0 wrong, parity 48/48, held-out 200/200, benchmark 44/145 0 wrong |
| GN18 | Comprehensive smoke test | COORD/SMOKE | TESTED (417/451 on 4f1f347b; the open items below fixed in cert/ui2; START 18/18 in startcert.mjs) | loadtest/e2e/smoke-ui.mjs on synthetic members: sign-in, Beta, Report a problem, onboarding resume + intro once, no forced onboarding, Home copy + Stop writes autopilot off, Applications counts equal Home (All 3 / awaiting 1 / confirmed 1 / interview 1), Resolve all writes 0 protected answers, Confirm these once Yes-before-No + persists, Eligible Roles mode persists + licensed role refused, Settings sections + owner-only Administration, isolation A/B, 0 page/console errors, 0 horizontal scroll. OPEN: Start → autopilot ON unproven (test member lacks START prerequisites); small tap targets (Search chips, Notifications switches, Connected Intelligence checkboxes, Interviews calendar, Questions Edit); 2 switches without accessible names; old-UI areas in Search preferences, Interviews calendar, Profile resume; count mismatches (Home badge 10 vs Needs your attention 3; Resolve all card 0 vs 10 questions); Questions page has no title |
| GN19 | Security, RLS, isolation, performance, deployment verification | COORD | PROVEN (schema, routes) / OPEN (latest release) | e2e 47156414087, loadtest 47156420661 green; shared_intel 403 for members in production; prodcheck 47174136439 31/32 (only the release marker behind). See CERTIFICATION.md CT16–CT17 |
| GN20 | Final power report and recommendation | COORD | DONE | docs/genesis/CERTIFICATION.md: FULL GO for a 3–5 member beta (prodcheck 43/43, smoke 459/459, CI/loadtest/e2e green) |
| GN21 | Optional: AI-assistant read access (MCP) | COORD | DEFERRED (owner, 14:20 UTC) | Design kept in docs/genesis/AGENT-INTEGRATIONS.md; build stopped before any push |
