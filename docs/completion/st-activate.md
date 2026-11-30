# st-activate (agent D) completion tracker

| # | Task | Acceptance | Status | Tests | Evidence / blockers |
|---|------|-----------|--------|-------|---------------------|
| 1 | Workday multi-location resolution | "N Locations" postings resolved from cxs job detail (paced, 429-aware, cached, budgeted); existing radius rules applied unchanged; in-reach claimable, others set aside with reason; never apply before radius passes | in progress | | |
| 2 | Opportunity-ranking migration (fit_rank) | nullable jobs.fit_rank; claim_next_job ORDER BY coalesce(score,0)+coalesce(fit_rank,0) desc; all safeguards byte-identical; writer feature-detected; certified locally (diff, loadtest SQL tests, e2e); OWNER-APPROVAL REQUIRED | pending | | |
| 3 | Admin account removal (removeMember) | owner removes member: all rows removed/anonymised, auth user deleted, nobody else touched, owner cannot remove self | pending | | |
| 4 | Remaining candidate confirmations | list remaining one-time confirmations (prod counts/field names); sound deductions only, tested; rest listed as the person's | pending | | |
