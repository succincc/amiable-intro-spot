# apx-qa: operation archaeology and independent QA (Operation Apex, 1 Dec 2026)

Branch `apx/qa` from main `8c1c978`. No engine behaviour changed, no migration, no workflow edited,
nothing dispatched against production.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | One owner-decision checklist (a/b/c/d) | all 34 inventory decisions placed once, with source; nothing sensitive inferred | done | docs/APEX-DECISIONS.md (13+9+8+4 = 34, plus X1 from the Final Activation report) |
| 2 | History reconciliation | each operation and Overdrive's 27 workstreams with a state and evidence; forgotten features, disconnected components, inaccurate claims, regressions | done (operation/workstream level; per-row detail stays in the trackers, as the inventory already reconciled them) | docs/APEX-HISTORY.md sections 1-3 |
| 3 | 40 env-gated tests | each file's run confirmed in e2e 46672414775 / 46673278506 logs or flagged | done: 23 ran and passed; 17 (4 files) are run by no workflow | APEX-HISTORY.md section 4 |
| 4 | Modules with no test | listed | done | APEX-HISTORY.md section 4 |
| 5 | Held-out/adversarial tests on the riskiest paths | new cases, run, reported; defects in a separate file not run by CI | done: 200/200 pass and now guarded by one appended unit block (unit 1177/1177); 25 cases reproduce 5 defects (not run by CI) | loadtest/heldout/heldout.mjs, loadtest/heldout/defects.mjs, unit.mjs last block |
| 6 | Owner-identity audit (coordinator's addition) | every identity-dependent behaviour marked admin or capability difference; held-out test idea | done | docs/APEX-EQUALITY-AUDIT.md |
| 7 | Branch audit (apx/ans, ats, cov, rec, perf, sec, ux) | risky changes listed for the coordinator; QA defects re-tested per owning branch | done (18:10 UTC): D1, D2 pass on apx/ans; D4, D5 pass on apx/ats (D5 misses 2 variants); D3 7/8 on main 58e7cf5 | APEX-HISTORY.md section 7 |
| 8 | "claimable 204" | an explanation or a precise request | code reading with 3 mismatches + one read-only slot request | APEX-HISTORY.md 3.5 |
