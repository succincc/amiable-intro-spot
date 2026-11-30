# mx-outcome: employment effectiveness and conversion (workstream A)

Branch `mx/outcome` from main f27c370. No migration. Reconciled with what
exists: `outcomes.mjs` and `effectiveness.mjs` (cohort counts, no intervals,
no response window), `scorecard.mjs` (headline conversion), `tailor.mjs`
(model rewrite held to the source; arrangement without a model),
`requirements.mjs` / `knowledge.mjs` (minimum section weighed against the
record), `pay.mjs`, `employment.mjs`. New logic in new modules (`cohorts.mjs`,
`fitrank.mjs`); small hooks in `scorecard.mjs`, `tailor.mjs`, `apply.mjs`
(one log line), `pretailor.mjs` (one log line), `verify.yml` (one step).

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Outcome feedback by cohort (`cohorts.mjs`, last step of verify.yml) | Per cohort (system, title family, industry where known, seniority, posting age at apply, hour and weekday ET, resume, pay against floor, score against bar, qualification match, applications to the same employer, discovery source): sent, receipts, employer responses, rejections, interviews, offers, too young (<14 d, <30 d); 95% Wilson interval only over >= 30 applications at least 14 days old, else "too few to tell"; overall rate against the 3-5% band; no conclusion under 10 interviews | implemented, tested-synthetic, production-verified (verify run on mx/outcome) | unit `cohorts:` (5 checks) |
| 1b | Headline outcome lines in `scorecard.mjs` (coordinator's note) | Two added lines (every application, 30 days): receipts, employer responses, rejections, interviews, offers, too-young share, interview rate at >= 14 days with interval and target band | implemented, tested-synthetic, production-verified | unit `cohorts: the scorecard's headline lines` |
| 2 | Fit ranking (`fitrank.mjs`) | Essential (required / must / minimum section) vs preferred (preferred heading, nice to have, a plus): unmet essential -1.5, essential skill not on record -0.75 (cap -3), missing preferred -0.2 (cap -0.6); skills on record up to +0.6; seniority overreach -0.2/-0.75; pay under floor -0.5; unchosen type -0.5; fresh +0.4/+0.2, over 30 d -0.3. Deterministic, no model. Ordering only: the same postings before and after | implemented, tested-synthetic, measured on production queue (verify); claim wiring BUILT BUT OFF (the claim order lives in `claim_next_job`; needs a migration: owner decision) | unit `fitrank:` (5 checks) |
| 3 | Resume: no unsupported claim; relevance; coverage | Model-written resume: a skill item the source does not support is dropped; a bullet, summary or headline naming a screened posting term (named skill or requirement-section word) the source does not carry is dropped; counted in `unsupported` and logged. Arrangement (no model): required terms weigh double; bullets chosen greedily for terms the page does not yet show. Coverage of supported terms measured before/after; terms the record lacks shown on the page must stay 0 | implemented, tested-synthetic, measured on production queue (verify) | unit `tailor:` (5 checks); synthetic fixture coverage 3/5 -> 5/5 |
| 4 | Employer-specific written responses | No duplicate of the answer code | noted for agent C: run `unsupportedTerms` / `supportedBy` (tailor.mjs) over model-written open answers (composeAnswer) before they are typed | not started here |

## Statistics rule
With 3 interviews in about 248 applications the overall interval is about
0.4%-3.5%: it overlaps the 3-5% band, and no cohort can be told from another.
Nothing in this branch marks any industry, title or system down.

## Claim wiring (owner decision, not in this branch)
`claim_next_job` orders by `score desc nulls last, found_at asc` inside the
fresh/backlog alternation. To apply the fit: a migration adding
`jobs.fit_rank real` (nullable) and ordering by
`coalesce(j.score, 0) + coalesce(j.fit_rank, 0) desc` in place of
`j.score desc`, plus a writer (`fitOf` over queued postings, PATCH only where
the column exists). Kept out of this sprint: `claim_next_job` is shared with
the send-protection work and must be certified alone.

## Production (verify runs 46496721567 at efbe7ca, 46499283113 at 3bc12c4; counts only)
Person 1 (owner): 244 sent by ApplyNow; receipt 170, employer response 72,
rejected 33, interview 3, offer 0. Every application is under 7 days old
(median 3.6 d, oldest 6.9 d): 100% too young for the 14-day window, so the
judged interview rate is 0/0; so far at any age 3/244 = 1.2% [95% 0.4%-3.6%],
a floor that rises as employers answer. Every cohort: "too few to tell".
Descriptive only: 159 of 244 went to employers applied to 4 or more times;
157 have no qualification match recorded; posting pay is not stated on any of
the 244; industry is not recorded on any.
Person 2: 9 sent; receipt 7, response 1, rejected 1; 0/9 [0%-29.9%].

Ranking (person 1, 102 queued, 90 with text): same postings before and after;
top 10: 2 changed, essential-gap postings 5 -> 4; top 25: 5 changed, 16 -> 12;
top 50: 6 changed, 27 -> 23; of 43 essential-gap postings 32 moved down, 10 up
(behind others with larger gaps), 1 unchanged; 11 preferred-only: 3 down, 5 up, 3 same.
Person 2: 5529 queued, only 2 with text: requirements cannot be read for that
queue (the catalogue holds no text for it), so the order there moves on
freshness and seniority only.

Resume coverage (person 1, 90 postings, arranged resume): supported-term
coverage 766/842 (91.0%) before, 768/842 (91.2%) after; 2 better, 0 worse.
The run's "terms the record does not carry that the page names: 31" counted
the role applied for in the opening sentence ("... the Operations Coordinator
role at Acme") and hyphen forms ("point-of-sale"); reproduced synthetically and
fixed in the measure and in `supportedBy` at 0b16613 (synthetic now 0); not
re-measured in production (three verify dispatches used).
