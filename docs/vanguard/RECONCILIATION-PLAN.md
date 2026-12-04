# Vanguard reconciliation: findings and execution plan (4 Dec 2026)

- **Start:** `e7aaa2b463196d9fa493b5e447ceffe9ca95aa4f`, verified as the head of `thr_dgnbrwh8qtvz`. It is 20 commits on
  top of main `be1b9932`; main has not moved since.
- **Branch:** `vanguard-reconciliation`, created from that commit.
- **Untouched:** main and `thr_dgnbrwh8qtvz`.
- **No production side effects:** no merge, publish, migration, production write or live action. The production schema
  was probed anonymously by status code only (`schemaprobe.yml`, run 47246147273).

## What the branch contains (68 files, +10.7k lines)
| Checkpoint | Main files | Wired into a running workflow? |
|---|---|---|
| 1, 3, 4: discovery (ZipRecruiter search, MIT ATS catalog of 28k boards, Rippling/Breezy/Personio, FreeHire, scheduler, Workday CXS, member fairness, activation) | discovery-scheduler.mjs, freehire.mjs, activation.mjs, seedboards.mjs, boards.mjs, feeds.mjs, zipmcp.mjs, data/seedboards.json | Yes, through feeds.mjs → feeds.yml (feeds.yml also changed); activation is also used by apply/resolve |
| 2: multi-page assessments, per-member external OAuth | assessexec.mjs, assessrun.mjs, external-accounts.{ts,server.ts,functions.ts}, routes/api/public/accounts/{callback,token}.ts, connected-accounts-card.tsx, drizzle 0130/0131 | Assessments: yes (assess.yml). OAuth: the panel only, and its table is missing in production (see D1) |
| 5: Question Zero, competency inference, backlog recovery | knowledge.mjs, answerpath.mjs, affiliations.mjs, resolve*.mjs | Yes. Lovable's own replay measured **0 applications gained** (23 → 23 of 584) |
| 6: Phone 2.0 | dial.ts, dial.server.ts, caller.ts | Panel side; fixtures only, no real calls |
| 7: representative | representative.server.ts, replyplan.server.ts, email.server.ts, gmail.server.ts | Panel side; reads two columns that do not exist (D3) |
| 8: MCP server | src/lib/mcp/{server,auth}.server.ts, routes/mcp.ts, oauth-client-metadata.ts | Route mounted; new dependency `@modelcontextprotocol/sdk` |

## Gate results at e7aaa2b4
These were run here, because **no CI has ever run on the Vanguard branch**: `checks.yml` triggers on main only.
- **unit:** 1,585/1,585.
- **Answer accuracy:** 195 cases, 0 wrong (legally significant 0).
- **wfcheck:** 0 problems.
- **uiwiring:** 0 dangling.
- **tsc, build and the MCP suite (7/7):** pass once `@modelcontextprotocol/sdk` is installed. They fail without it, and
  the lock file must install it in CI.
- **vitest:** 8 failed of 1,444. These are real (D1–D5).

## Defects, by priority (evidence → fix)
| # | Priority | Defect | Evidence | Fix |
|---|---|---|---|---|
| D1 | P1 schema | `external_account_connections` exists only as drizzle 0130/0131. It has no `supabase/migrations` file and is **absent in production** (probe: 404). Generated types and the Settings card assume it exists. 0130 references `auth.users` (forbidden; the loadtest guard rejects it) and stores OAuth tokens in plaintext columns | schemaprobe; sync-scripts schemacheck; migration text | One additive `supabase/migrations` file: reference `profile(user_id)`, grants before RLS, nothing to anon, tokens sealed with the existing application encryption (seal.mjs scheme), 0131's column grants and trusted-writer trigger kept. Rollout row 35. The panel must work without it: "not set up" fallback, as member_setup does |
| D2 | P1 security | `/api/public/accounts/callback` fabricates an `x-act-as` header to reach `personFor(everybody)`: a second act-as path outside scope.server.ts. Two public routes have no engine-key or other proof the guard recognizes | owner-boundary.test (2 failures), enginekey.test (3 failures) | Write as the trusted service using the HMAC-verified `userId` directly, with no act-as. Register the callback and oauth-client-metadata routes in the guard's explicit allowlist with their own proofs (signed state plus one-time cookie; static public metadata) |
| D3 | P1 runtime | representative.server.ts reads `job_events.event` and `companies.domain`, which the migrations never create | schemacheck | Use the real columns (job_events' event-kind column; the employer domain from companies' existing URL/host field) or derive it. Add a fixture against the migration-built schema |
| D4 | P1 build | The new dependency installs only through bun.lock. The CI path and the panel build need it | local tsc/build | Confirm the CI install step uses the lock; add `checks.yml` branch triggers for `vanguard-*` so every push is gated |
| D5 | P2 docs/test | The UI-OVERHAUL inventory doesn't list the new server functions or components | sync-scripts (2 failures) | Add the entries |
| D6 | P1 policy | The board OAuth connect flow (ZipRecruiter/LinkedIn authorize URLs, Indeed/Monster) contradicts the branch's own docs/BOARDS.md: "Candidate OAuth for us: none offered" on every board. With no issued client credentials it is a member-visible control that cannot work | external-accounts.ts endpoints vs BOARDS.md table | Keep the code; hide the card from members until a provider issues credentials (owner-only, labelled "awaiting partner approval"). Apply stays impossible (trigger already refuses `apply_enabled`) |
| D7 | P1 outcome | Question Zero: the 584-record replay shows 547 still blocked; "prior employment" accounts for 483 occurrences | VANGUARD-CHECKPOINT5-CLOSURE.md | Already built on main: the one-time standing fact `standing:unlisted_employers` (Certification; at least 53 postings released by the owner's single answer). Verify that Vanguard's stricter employer-identity rules keep it working; re-run the replay with full context; split the remaining blockers into member input vs recognition vs execution |
| D8 | P2 unverified | Phone 2.0, the representative and MCP are proven only by fixtures. The discovery scheduler's production effect is unmeasured | checkpoint docs | Measure in a gap between rounds after merge. Live calls and messages only with owner authorization |

## Execution sequence (dependencies in brackets)
1. **Gate the branch** (D4): add CI triggers for `vanguard-*` and make the dependency install reproducible. *Everything
   else depends on it.*
2. **Schema** (D1, D3): the corrected supabase migration plus the panel's absent-table fallback. Fix the representative's
   columns. Then schemacheck = 0, with loadtest (isolation, rollout guard) and e2e (migrations applied twice). [1]
3. **Security** (D2, D6): the callback without act-as, explicit route proofs, and the board card hidden from members.
   enginekey and owner-boundary green; MCP isolation suite green. [1]
4. **Docs and inventory** (D5). Full vitest green. [2, 3]
5. **Question Zero** (D7): replay on the reconciled code with full read-only context, classified counts, and fixes for
   recognition blockers only. Accuracy stays at 0 wrong. [2]
6. **Throughput:** one integrated fixture (ingest → score → resume → resolve → browser submit with evidence readback),
   then production funnel counts per lane in a gap. [5]
7. **Regression certification:** smoke 459, startcert 18/18, loadtest 2/5/10/20/30 members, e2e, prodcheck against
   main (still certified). [2–6]
8. **Hand to the owner:** the Lovable message (apply the migration, then publish), only after 7 and only with
   authorization.

Out of order on purpose: assessments, Phone 2.0 and the representative get no new behaviour until steps 1–7 hold;
their fixes here are limited to D3 and the schema.
