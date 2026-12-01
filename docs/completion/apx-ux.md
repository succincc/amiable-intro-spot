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
