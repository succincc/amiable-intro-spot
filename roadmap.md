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
