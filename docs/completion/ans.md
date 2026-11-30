# Answer intelligence (ov/ans) — completion tracker

Owner's requirement: the questionnaire is a last resort. Every form question goes through one answer path
(verified → derived → deduced → generated → validated against the list → filled → one consolidated ask).

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Answer path module (answerpath.mjs) | one entry (planAnswer) ordering verified/derived/deduced/generated/ask; canonical ask key per question | in progress | |
| 2 | Prior-employment deduction | Yes when work history names the employer (or a known alias/parent); No only with resume_complete = Yes; every Workday wording incl. "or any of its companies", "with us as a Former Employee, Contingent Worker…", "otherwise provided services to" | in progress | |
| 3 | Consolidated asks | relatives at the employer, citizenship of a listed country: one statement each, reused for every employer/wording | in progress | |
| 4 | Counts-only reporter (answerreach.mjs, last step of verify.yml) | postings answerable now by source; after 4 statements + 5 facts; distinct asks left; model calls | in progress | |
| 5 | optioneval accuracy | 0 wrong; new + adversarial cases | in progress | |
| 6 | Recovery | answerable postings back to the queue via the guarded requeue (never one pressed/held) | in progress | |
| 7 | CANDIDATE_INTEL recommendation | with regression evidence | pending | |
