# Database pressure and optimization — 6 December 2026
- [x] Measure current health, compute usage, slow queries and existing indexes; compare Tiny and Mini costs.
- [x] Rank read/write bottlenecks using cumulative I/O statistics and trace the largest callers.
- [x] Save the evidence and cost comparison in Files as database-check-2026-12-06.md.
- [ ] Implement targeted discovery/scoring fixes: blocked pending the owner's exception to engine-file ownership; any new helper/index also needs explicitly named migration authorization. Prepared the engineer handoff instead.

# Vanguard Checkpoint 8 — Native Read-Only ApplyNow MCP Integration
- [x] Evaluate existing MCP/hosting infrastructure and adopt official `@modelcontextprotocol/sdk` (`McpServer` + `WebStandardStreamableHTTPServerTransport`).
- [x] Implement fail-closed Bearer JWT + `is_active_member()` + `is_app_owner()` auth, per-caller rate limiting, and redaction in `src/lib/mcp/auth.server.ts`.
- [x] Implement 6 member-scoped read-only tools + 1 admin-only aggregate diagnostics tool in `src/lib/mcp/server.server.ts` and mount at `src/routes/mcp.ts`.
- [x] Verify auth, revocation, 30-member isolation, admin-only diagnostics, read-only enforcement, evidence accuracy, secret redaction, rate limiting, and regression compatibility.
- [ ] Independent live ChatGPT/Claude MCP client connectivity check (deferred until authorized publish).

# Vanguard Checkpoint 7 — Autonomous Digital Representative & Communication Orchestration
- [x] Connect existing Gmail, replykind/replyplan/replyguard, Phone 2.0, outreachgate, and candidate_knowledge via representative.server.ts.
- [x] Add résumé-request attachment replies, verified candidate_knowledge lookup, and complete offer-details request without acceptance.
- [x] Connect Phone 2.0 outcomes to autonomous referral follow-up, bounded callback scheduling, employer rejection updates, and PREFER_EMAIL suppression.
- [x] Apply targeted Phone 2.0 reliability fixes: atomic reservation, fail-closed START/STOP, durable un-sampled DNC suppression, and uncertain provider failure hold.
- [x] Verify all Section 8 fixtures + 30-member isolation + existing suites + engine checks; stop after Checkpoint 7.

# Vanguard Checkpoint 6 — Phone 2.0
- [x] Inspect and reuse the existing calling engine; preserve all Question Zero corrections.
- [x] Implement natural conversation, transparent automated representation, employment integrations and START/STOP safeguards.
- [x] Evaluate LiveKit Agents/Pipecat without unnecessary dependencies or mandatory cost.
- [x] Verify controlled fixtures, 30-member isolation, failure recovery and existing-engine compatibility; no real calls.
- [x] Stop after Checkpoint 6; report blockers, costs, commits and credits. No merge, publication or production writes.

# Vanguard Checkpoint 5 final closure
- [x] Correct production experience-bank inference and employer-question recognition.
- [x] Wire helpers into existing portal-lane claims and resolver release guards; ordinary database claim unchanged.
- [ ] Full closure remains incomplete: private 584-record replay measured 23 resolved/22 potentially resumable before and after; full context, final replay, cohesive browser pipeline and production Gmail reconciliation need further verification. Stopped after credit cap exceeded; browser dependency mismatch blocked the local scenario.
- [x] 79 targeted/regression tests, 1,585 engine checks and wiring passed; automatic build OK. Saved draft-only corrections and detailed closure report; no publication or live applications.

# Review relatives and question ownership
- [x] Add relatives card and exclude duplicate relatives questions from plain lists.
- [x] Group remaining questions by layer with person-only release counts.
- [x] Build harness passed; 1,157 application tests and 1,430 engine checks passed; wiring 0 dangling, schema 0 errors/0 behind, basic security clear. Signed-in desktop/mobile and over-400 rejection verified without saving personal answers.
- [x] Publish requested with marker 2026-12-03-2294aaf36e9e.
- [ ] Verify the published marker.

# Genesis support-reports completion
- [x] Create the private support screenshot bucket using the supported Storage API.
- [x] Apply the existing support-reports SQL unchanged except the separately performed bucket insert; mirrored as Drizzle 0128.
- [x] Verify both Genesis schemas, private storage, no anonymous access, member isolation, and owner-only administration; rolled-back report checks and live screenshot-policy checks passed. Inherited authenticated table grants also permit owner edits beyond status; SQL left unchanged as requested.
- [x] Preserve all source files and publish the existing latest implementation; applynow.lol's exact marker matches 2026-12-03-0effaf28dfbd and www redirects correctly. Ten existing tests passed; basic security scan clear; schema 0 errors/1 behind because existing generated types were preserved under the no-source-change instruction.

# OVERDRIVE ordered rollout
- [x] Confirm cc81c03 ancestry and apply migrations 1–5 with Drizzle mirrors (0095–0100, including exact replay 0098 after a transcription correction; no affected confirmed disability facts found).
- [ ] Apply migrations 6–16: blocked on engineer-supplied Cloud-compatible new-table migrations; 6, 10, 12, 14 and 16 reference managed auth users, and table grants follow RLS instead of preceding it.
- [ ] Regenerate and retain types after the remaining migrations; partial regeneration removed required computed-column typing and was restored to the previous file.
- [ ] Build only B, C, E, D, Resume sent, and Queue watch interface changes after the ordered schema step completes.
- [x] Clear two baseline compilation errors with type-only frontend corrections; build OK, unit 1166 passed, wiring 0 dangling, basic security scan 0 findings; urgent_notices_live reads false.
- [ ] Complete verification and publish with live marker verification after the schema blocker is resolved; urgent notices remain unapplied.
- [ ] Engineer follow-up: sync-scripts.test.ts cannot recognize the baseline full_description computed type; Vitest 1063 passed, 1 failed, 40 skipped; schema 0 errors, 11 behind pending the rollout.

# Gmail Settings
- [x] Confirm c2ca97a is present.
- [x] Apply the three requested migrations in order and regenerate types.
- [x] Verify owner-only policies and supply missing access grants.
- [x] Add Gmail connection controls and one-time OAuth result banners; retain Apps Script fallback.
- [x] Run tests and signed-in Settings checks; commit changes.

# Receipt confirmation migration
- [x] Confirm main contains commit 49d0e78.
- [x] Apply the provided receipt migration with its Drizzle mirror and verify the back-fill count (1 job; 0 eligible rows remain).
- [x] Run regression tests and security checks; save generated files.
- [x] Request publishing of the snapshot containing 49d0e78 and the Drizzle mirror.

# Daily summary, availability, and heartbeat
- [x] Confirm synced main includes 489994e or newer.
- [x] Apply the three requested migrations in order and verify the schema and timer (both extensions available; five-minute timer active).
- [x] Run tests and publishing security checks (63 tests passed; build OK; basic scan found no issues).
- [x] Commit generated migration files and request publishing.

# Remove database timer
- [x] Confirm synced main includes 15f2c8b.
- [x] Apply the supplied timer-removal migration and confirm applypilot-tick is absent (0 matching jobs).
- [x] Run tests and basic publishing security checks (63 tests passed; build OK; basic scan found no issues).
- [x] Save generated files and request publishing.

# Account recovery setting
- [x] Confirm synced main includes 34ea6b6 and apply the named account recovery migration.
- [x] Add only the requested Settings permission, disabled by default, without changing the engine.
- [x] Verify persistence and the restored off state on desktop/mobile; 258 tests and 228 automation checks passed, preview and basic security checks passed.
- [x] Save the requested changes and request publishing.

# Dashboard questionnaire
- [x] Apply questionnaire reconsideration, fast lane, and archive migrations in order.
- [x] Add the requested dashboard card using the existing questionnaire functions, with blank answer drafts.
- [x] Verify database changes, real answer saving and queue read-back, failure messages, and mobile layout; 427 tests passed (6 skipped).
- [x] Save the requested UI and generated migration records.

# Onboarding review and reply safeguards
- [x] Apply the five requested database migrations in order.
- [x] Add the dashboard review card and refetch it with the questionnaire card.
- [x] Update answer provenance, inbox reply safeguards, and resume upload paths.
- [x] Verify the extension package is version 1.3.0.
- [x] Run tests, verify the main screens, commit, and publish.

# Requested NEXT and 2.0 rollout
- [x] Apply NEXT's six migrations in order, regenerate types, build its five UI changes, verify, and publish first.
- [x] Apply 2.0's four migrations in order and regenerate types.
- [x] Build only 2.0's five UI changes, preserving all moved controls.
- [x] Run schema/wiring checks, tests, signed-in desktop/mobile verification; save and request publishing. Wiring: 0 dangling; tests: 628 passed, 11 skipped, 1 engineer-owned expectation failed; 477 engine checks passed.
- [x] Include the exact audit-function security finding in the final summary; owner approved publishing with it.
- [ ] Engineer follow-up: recordHandledMyself currently rejects apply_yourself jobs; permitted scope excludes changing the engine.
- [ ] Engineer follow-up: sync-scripts.test.ts expects journey calls to remain unwired; permitted scope excludes editing this test.
- [ ] Engineer follow-up: schemacheck reports jobs.full_description behind although the generated types include the computed full_description function, not a physical column.

# LOVABLE-3.0 Part 2 and Part 3 (UI Overhaul)
- [x] Part 2.1: Job boards copy and Glassdoor/opened updates (BOARDS.md prompts 1-3)
- [x] Part 2.2: Discovery card new columns and Discovery sources new kinds + blocked-host warning (DISCOVERY.md)
- [x] Part 2.3: Voluntary self-identification group in review-card.tsx (DEFAULTS.md)
- [x] Part 2.4: Immediate notices, urgent feed items, scheduling prefs, book-from-links, assessments, calling copy (LOVABLE-COMMS.md prompts 1-6)
- [x] Part 2.5: Sent application note styling in jobs.tsx
- [x] Part 3 Prompt A: Shell navigation, badges, brand, running dot, defects 13.1 & 13.9
- [x] Part 3 Prompt B: Setup 4-step flow + START, /settings gmail forwarding, defect 13.7
- [x] Part 3 Prompt C: Home after START, truthful counts, booked interviews, offers, collapsed apply-yourself, defects 13.10 & 13.11
- [x] Part 3 Prompt D: Questions (/review), Inbox (/inbox), Settings (/settings) section 8, defects 13.5 & 13.8
- [x] Part 3 Prompt E: Advanced (/advanced) section 9 collapsible sections, defects 13.2, 13.3, 13.4, 13.6, section 12 wording
- [x] Part 3 Prompt F: Final verification of LOVABLE-COMMS.md prompts 1-6 in final layout + section 16 checks

# Booking transition activation #22
- [x] Sync GitHub main at a691456 and confirm only 20261208120000_booking_transitions.sql is requested.
- [x] Apply booking migration #22 verbatim as Drizzle 0117 and regenerate full database types; #23 and urgent-notices-live were not applied.
- [x] Checks completed: build harness OK (no manual build), Vitest 1110 passed/40 skipped, unit 1258 passed, wiring 0 dangling (one uncalled function), schema 0 errors/0 behind; booking regression passed.
- [x] Publish requested with zero basic findings; live panel marker 2026-12-01-9c5b67a9dce5 matches local fingerprint (panel unchanged; migration verified separately).
- [x] Deep scan of 6c993ac completed: three Critical findings, one retained booking Warning; report includes all 52 security/configuration and 6 performance advisories, stale scanner results, and recovered HTTP 403.
- [x] OUTREACH_SEND_KEY and SEAL_UNSEAL_KEY left unset; #23 and urgent-notices-live left unapplied.

# Answer Once interface update at 3332970
- [x] Confirm the workspace is exactly GitHub main commit 3332970 with no existing edits.
- [x] Route admin approval and denial through decideMember; preserve rename and show refusals.
- [x] Replace banned sign-in errors with the owner-approval waiting message.
- [x] Add the Answer once section using only existing review and standing-answer functions, with no preselected answers.
- [x] Run build, 1,118 application tests and 1,364 engine checks; wiring and schema checks are clean, and desktop/mobile browser checks passed without saving real answers.
- [x] Fresh basic security scan found no issues; three existing critical deep-scan findings were surfaced for the owner's publish decision.
- [ ] Commit, publish after that decision, and verify the live build marker.
