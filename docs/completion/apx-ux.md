# apx/ux tracker (OPERATION APEX, 1 Dec 2026)

Branch apx/ux, from main 8c1c978.

Status words:

- **built**: the code exists on this branch;
- **tested-isolated**: tested on local Postgres, PostgREST and the stand-in sign-in, with fictional people;
- **on main / published / proven**: not yet reached by anything here.

| # | Requirement / item | Acceptance | Status | Evidence |
|---|---|---|---|---|
| U1 | Every visible control works or is listed as broken, with file:line | Every page and card under src/routes/_authenticated and src/components is read against its server function or table. uiwiring reports 0 dangling. The panel builds. Key journeys are driven. | done: 12 findings, 4 fixed server-side, 8 as Lovable steps | docs/LOVABLE-APEX.md Part 2. `node uiwiring.mjs`: 0 dangling, 0 mock. `npx vite build`: exit 0. Journeys: 12 pass, 3 findings (Part 3). |
| U2 | application_evidence has a reader and a UI prompt (own rows only) | The server function reads with the person's session and is read-only. Secrets are dropped again. RLS is checked. | built, tested-isolated | src/lib/appevidence{,.functions,.test}.ts (5 tests). RLS checked in SQL (own 1 / other's 0; update, delete and cross-insert refused; anon refused) and through the API (PATCH 403, anon 401). Prompt: LOVABLE-APEX step 1. |
| U3 | Other capabilities without UI (area H) | Each one is listed with a next step. | done | `authorizeIntroduction` waits on I4. There is no self-service data export (matrix row 23). The queue watch shows data only when the summary is saved (H6). |
| U4 | Misleading control: "I only want remote jobs" is not kept by the engine | Before a posting is filled: on-site → skipped; remote unknown → needs_help (location), the claim's missing flag looked up first; an unreadable choice applies nothing that round (fail closed); no column → as before; read only | built, unit-tested | remoteonly.mjs; apply.mjs hook before the radius check; unit.mjs block (3 checks, unit 1179/1179); selftest "plain form: an alert already" PASS (does not reach the claim loop; the e2e rounds do) |
| U5 | STOP says stopped only when a row was written | STOP returns ok:false with a reason when the person has no profile row. | built, tested | src/lib/journey.server.ts; journey-server.test.ts: new case, 19/19 pass |
| U6 | Resolve All never pending for ever | After 30 minutes with no result: pending false, stalled true. | built, tested | src/lib/resolveall.server.ts; resolveall.test.ts 4/4 pass |
| U7 | Queue watch note shows no environment variable name | Plain wording | built, tested | src/lib/opswatch.ts:43; opswatch.test.ts |
| U8 | Competitive matrix | 10 named products plus 1 more; cited; marketing (M) kept apart from review (R); our evidence and how to improve; free or not | done, research | docs/COMPETITIVE-MATRIX.md. Vendor sites could not be fetched from this session (network); figures come from search results, marked M or R. |
| U9 | One consolidated Lovable prompt | Ordered, exact, short; migrations named (none) | done | docs/LOVABLE-APEX.md Part 1 (11 steps) |
| U10 | Privacy control: a person downloads their own data | Own rows only (RLS), secret columns and secret-only tables never included, read-only | built, tested | src/lib/myexport{,.functions,.test}.ts (4 tests); LOVABLE-APEX step 12 |
| H1 | OVERDRIVE interface on main | uiwiring and schemacheck clean | 0 dangling (uiwiring); the build passes | this branch |
| H8 | Readiness re-check on the published panel | The mock journey runs against the published panel. | open | The journeys here ran against a local panel, not the published one. Re-run after Lovable applies LOVABLE-APEX. |

Not done:

- The "queued: claimable 204" defect is not investigated here; it is engine work outside this brief.
- What I read: the watchdog's "claimable" comes from claimtrace.mjs `claimVerdict`, a mirror of the claim rules. That mirror has no knowledge of:
  - the employer-system rule that holds SmartRecruiters;
  - which lanes exist for each system.
- Either gap would produce "claimable" postings that no lane claims. This is unverified.

## CI (branch apx/ux)

| Run | Commit | Result |
|---|---|---|
| checks 46703275328 | 6afc0ee | success. Jobs: fixtures, applier (Node 20), applier-node22, panel, window. |
| e2e 46703375021 | 6afc0ee | success. Sizes 2 and 5, scenario start-stop, every migration applied first. |
| checks 46705904809 | 8a07134 (adds exportMyData) | success (all 5 jobs) |

Local checks before each push:

- `node unit.mjs`: 1179/1179.
- `npx tsc --noEmit -p .`: clean.
- The engine eslint: clean.
- `node wfcheck.mjs`: 54 workflow files, 0 problems.
- Vitest, the 7 files touched: 68/68.
- Selftest "plain form: an alert already": pass.
- `npx vite build`: exit 0.
- uiwiring: 0 dangling. 3 server functions have no page call yet: `applicationEvidence` and `exportMyData` wait on LOVABLE-APEX; `authorizeIntroduction` waits on I4.

Code review:

- The code-review skill was run on 6afc0ee's diff.
- Six of its findings were fixed in 6afc0ee:
  - remote unknown is parked instead of skipped;
  - the claim's missing `remote` flag is looked up;
  - an unreadable choice now fails closed;
  - evidence keeps the newest presses;
  - a missing column is treated as a failed read;
  - kinds are read safely.
- Answered without a code change:
  - the stalled Resolve All cannot overlap, because answers.yml has a single concurrency group with cancel-in-progress false;
  - the limit(2) on resolve_passes holds, because the table has at most one row per person and source, by its primary key;
  - "stalled is not shown" is LOVABLE-APEX step 3.
- exportMyData (8a07134) was reviewed by hand. Every one of its 22 tables was read through the API as a fictional person: own rows only, 0 rows of others.
