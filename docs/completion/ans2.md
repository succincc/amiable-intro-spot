# Autonomous answer intelligence (ef/ans2) — completion tracker

Owner's record, production, counts only. Production moved between runs (apply rounds park and requeue postings): 75 parked at 13:38, 88 at 16:12, 71 at 16:19 and 16:25.

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Per-item audit `answeraudit.mjs` (new last step of verify.yml) | every parked question and every unverified answer in one class (on file / derivable / calculable / written / standing / employer / personal-legal / optional / cut short) with the exact rule that escalated it; recovery by source; shortest review in order of postings freed; counts and program words only | implemented, production-verified | runs 46458385052, 46459916917, 46461105713; unit check that no printed interpolation names a question, answer, company or note |
| 2 | Whole wording for cut stops | (a) other writings on the person's own record: every answers row, every parked posting's note, reconsideration notes, past application questions, posting text (wording only); (b) applier reads each refused label whole from the page when Workday's error list cut it and records it as a waiting answers row (`wording.mjs` wholeRefused; two refusal sites in apply.mjs); (c) a posting waiting only on cut questions is offered once more (`reoffered_for = answer-wording`, at most 8 a round, the same guards as answerback, re-checked in the PATCH) | implemented, tested-synthetic, production-measured (counts) | production: 73 cut stops: 5 waiting rows, 6 other answers rows, 62 nowhere (posting texts 71, notes 71, past applications 0 hit nothing); 19 postings qualify for the once-only re-read; selftest refusal fixtures pass |
| 3 | Pipeline | (a) the applier's option rules (`chooseByMeaning`, deterministic only) as a plan step; (b) "are you currently (now) or have you ever (previously) been employed by X" read as "ever" (Yes from the work history, No only from resume_complete; .mjs and panel .ts alike); (c) place questions (`placeq.mjs`, in knowledgeAnswer): within N miles of this location / a named town from home_lat/home_lon with a margin (max(8, 20%) miles), Yes/No; willing to work at / commute to a place only Yes, only inside the person's search radius; never relocate, travel, hybrid/remote, days a week, any/other locations, several places that disagree, no home on file | implemented, tested-synthetic; (a)(b) production-measured; (c) needs a verify run | with the 3 statements: 10/75 → 12/71 answerable; distinct items 62/75 → 55/71 |
| 4 | Shortest review | one item per ask, greedy by postings freed | implemented (reporter) | after every one-time item: 55 items free the 59 postings not yet answerable; 26 of them are genuinely the person's (not cut short) |
| 5 | optioneval 0 wrong | new + adversarial cases | tested-synthetic | 388 cases (+30), 388 as expected, 0 wrong; optioneval now hands the search config to every case as the applier's knowCtx does |
| 6 | Checks | unit, vitest, tsc, eslint, selftest | tested | unit 675/675 (+5 blocks); vitest targeted pass; tsc clean; eslint clean; full selftest at hand-back |

## Production numbers

Before (run 46429949016, 13:38 UTC, 75 parked, 150 stopped questions): answerable now 0; after the 4 statements + 5 held facts 8; with the 3 answer-path statements 10; distinct items 73 now, 62 after; 48 cut short with no whole writing; panel review 68 distinct to free, 214 items.

After (run 46461105713, 16:25 UTC, 71 parked, 139 stopped questions; place rules not yet in it):
- answerable now 0 (nothing answered, 5 facts held); after the 4 statements + held facts 8; with the 3 statements 12 (all 12 put back by the applier's round).
- distinct items for the person: now 64, after every one-time item 55.
- now, by class (139 questions): standing 42, employer 10, personal/legal 25, cut short 62, others 0. After every one-time item: derivable 8, standing (settled by a statement) 46, employer 10, personal/legal 25, cut short 50.
- distinct items now 64 = cut short 33, personal/legal 14, standing 11, employer 6; genuinely the person's (not cut short, not optional) 31.
- unverified answers on file 164: on file and in use 102, derivable from the record 9, standing 32, personal/legal 20, employer 1.
