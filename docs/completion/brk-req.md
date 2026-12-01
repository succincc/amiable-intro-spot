# brk-req: master requirements audit, never-run tests, mailbox reconciliation (Operation Breakthrough, 1 Dec 2026)

Branch `brk/req` from main `8be7ddd`. Nothing was run against production. No migration.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | docs/MASTER-REQUIREMENTS-AUDIT.md | Ten labels; one row a requirement, by operation; hidden gaps verified by grep; remediation queue; owner decisions | done (tested: n/a, a document) | 167 rows; counts in its section 1; rows marked `V:` were traced today, `T:` cite a tracker |
| 2 | The 17 never-run panel tests in e2e.yml | Each runs with the variables it gates on, or the exact reason it cannot | 10 of 17 wired (assessments 3, assess-permitted 1, journey 6): tested isolated; mock-mail 7 not wired | loadtest/e2e/paneltests.mjs; e2e.yml step "Panel tests gated on the database API"; local 10/10; CI run in the hand-back |
| 3 | Mailbox reconciliation: a second report plans 0 | Reproduced on an isolated database with fictional mail; fixed; mailreconcile2.mjs extended | done: tested isolated; not on main; not proven in production | mailreconcile.mjs `planSettled`; before: second `--apply` wrote 1 more ("rejection filed"); after: 10 planned, 10 answered, second apply identical, read-back DONE; unit +3 |

Not done, with continuation steps:

- mock-mail.e2e.test.ts (7): needs loadtest/e2e/mock.mjs, whose database comes from the local-only template
  `cmp_tpl2`. In e2e.yml, build `cmp_tpl2` the way the "Queue watchdog" step builds `ops_tpl` (baseline via
  rebuild.mjs sql, loadtest/supabase-shim.sql, migrations >= 20261128060000 and < 20261129110000), add a step
  `node loadtest/e2e/mock.mjs`, and run it once on a branch.
- Production: after merge, the coordinator re-runs `mail.yml audit=mailreconcile-apply confirm=apply-mail-reconcile`
  on main (about 2 writes expected; the read-back must say DONE).
- The audit's `T:` rows were not re-traced; the repository variables' live values were not read.
