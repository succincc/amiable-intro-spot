# mx-outcome: employment effectiveness and conversion (workstream A)

Branch `mx/outcome` from main f27c370. No migration. Reconciled with what
exists: `outcomes.mjs` and `effectiveness.mjs` (cohort counts, no intervals,
no response window), `scorecard.mjs` (headline conversion), `tailor.mjs`
(model rewrite held to the source; arrangement without a model),
`requirements.mjs` / `knowledge.mjs` (minimum section weighed against the
record), `pay.mjs`, `employment.mjs`. New logic in new modules; small hooks.

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Outcome feedback by cohort (`cohorts.mjs`, verify.yml step) | Per cohort: sent, receipts, employer responses, rejections, interviews, offers, share under 14 d / 30 d; 95% Wilson interval only over >= 30 applications old enough; "too few to tell" below; overall rate against 3-5%; no conclusion under 10 interviews | implemented, tested-synthetic | unit.mjs `cohorts:` checks (5) pass; production: verify run on mx/outcome (see below) |
| 1b | Headline outcome lines in `scorecard.mjs` (coordinator) | Two added lines (all time, 30 days): receipts, responses, rejections, interviews, offers, too-young share, interval and target band | implemented, tested-synthetic | unit `cohorts: the scorecard's headline lines` |
| 2 | Fit ranking (`fitrank.mjs`) | Essential (required/must/minimum) vs preferred (preferred/nice to have/a plus); missing essential lowers a lot, preferred slightly; skills on record, seniority, pay floor, employment type, freshness; deterministic, no model; ordering only (same set before and after) | implemented, tested-synthetic; claim wiring built but off (needs the claim function to sort on it: owner decision) | unit `fitrank:` checks (5) pass; production before/after over queued postings: verify run |
| 3 | ATS resume: no unsupported claim, coverage | see below | in progress | |
| 4 | Employer-specific written responses | gaps noted for agent C | pending | |

## Statistics rule
With 3 interviews in about 248 applications the overall interval is about
0.4%-3.5%: it overlaps the 3-5% band, and no cohort can be told from another.
Nothing in this branch marks any industry, title or system down.
