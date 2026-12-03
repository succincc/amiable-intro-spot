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
| GN1 | Assessment lifecycle: reconcile, classify, six categories, START/STOP, authorized completion, resume application | ASSESS | WIP | docs/genesis/assess.md |
| GN2 | Qualification accuracy (education, experience, licences, certifications, salary, location, type); clinical matches | ASSESS | WIP | docs/genesis/assess.md |
| GN3 | Throughput recoverables (Oracle, iCIMS, Greenhouse, Workday, stale queue) | ASSESS | WIP | |
| GN4 | Eligible Roles: three modes, grounded catalog with reasons, floors and credentials, controls, reassessment | ROLES | WIP | docs/genesis/roles.md |
| GN5 | Eligible Roles feed discovery, qualification, tailoring and execution | ROLES | WIP | |
| GN6 | Onboarding backend: server-side progress, prefill, foundational facts, existing-member path, intro flag | ROLES | WIP | |
| GN7 | NEXUS panel-side guard (TypeScript twin) and call-site audit | PANEL | WIP | docs/genesis/panel.md |
| GN8 | Connected Intelligence settings backend | PANEL | WIP | |
| GN9 | Home data from real records (charts, filters, attention count) | PANEL | WIP | |
| GN10 | Beta Report a Problem (private to owner, sanitized) | PANEL | WIP | |
| GN11 | Owner-only diagnostics separated from Home | PANEL/LOVABLE | WIP | |
| GN12 | Owner setup checklist | COORD | TESTED (doc) | docs/genesis/OWNER-SETUP.md |
| GN13 | Visual identity, navigation, Home layout, branding, introduction, catalog, Beta | UI-SHELL + PANEL | WIP (built in-repo) | Owner 14:20 UTC: UI built directly in GitHub; brief docs/genesis/coord-lovable.md is the spec |
| GN14 | ApplyNow Phone inbound, voice personalization | COORD | DESIGNED (off) | docs/genesis/COMMS.md: outbound exists (member's own ElevenLabs + Twilio); inbound needs its own certification |
| GN15 | Calendar and interview intelligence | COORD | BUILT (existing) / DESIGNED (additions) | docs/genesis/COMMS.md |
| GN16 | Experimental digital representative | COORD | N/A for beta (not built, off) | docs/genesis/COMMS.md |
| GN17 | Consumer UI implementation | UI-SHELL, PANEL, ROLES, ASSESS | WIP | Lovable only applies migrations and publishes |
| GN18 | Comprehensive smoke test | COORD | WIP (after Lovable) | |
| GN19 | Security, RLS, isolation, performance, deployment verification | COORD | WIP | |
| GN20 | Final power report and recommendation | COORD | WIP | |
| GN21 | Optional: AI-assistant read access (MCP) | COORD | DEFERRED (owner, 14:20 UTC) | Design kept in docs/genesis/AGENT-INTEGRATIONS.md; build stopped before any push |
