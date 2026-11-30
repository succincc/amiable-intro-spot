# Autonomy and answer intelligence (mx/answers) — completion tracker

Builds on ans.md / ans2.md (answerpath, answerback, answerreach, answeraudit, wording, placeq): not redone. Production numbers are the owner's record, counts only, from verify runs on this branch (3 of 3 dispatches used). Production moved between runs (113 parked at 18:53 on main; 120 at 19:41 and 20:03).

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Per-class audit of every waiting question on production | each left question by class and rule, plus its shape in the program's own words (answergap.mjs shapeOf: every other word "_", no name/answer/figure); cut ones by hiring system | production-verified | runs 46496349830, 46499913207; unit check: no printed interpolation names a question/answer/company |
| 1a | Prior employment, every wording seen (biggest "employer" class) | "any of the X Family of Companies"; a label read twice (with or without a word between); an instruction for the fields below ("If yes, please complete the section below"), never one asking for details in this field ("If so, when?", "list the dates"); "do you now (work) or have you ever"; "the X ... any of our companies". No from resume_complete only; Yes from the work history, withheld where the form asks details below. Engine and panel alike | implemented, tested-synthetic, production-measured | answer-path.json +15 cases (engine + panel), optioneval +7 (395, 0 wrong); production: review's distinct answers 98 → 96, resume_complete frees 14 → 16 postings, employer-specific items 23 → 21 |
| 2 | "Answered but still waiting" | the engine's own reason per posting (answergap.mjs stillWaitingWhy); re-queue once blockers are genuinely resolved | implemented, tested-synthetic, production-diagnosed (fix needs one production round) | production (3 postings, runs 2 and 3): 2 = a stop the note kept only the start of, which the review matches to an answered whole writing while the engine required exactly one whole writing (and also read notes' stops and posting sentences as candidates); 1 = waiting on the free model allowance (offered again after 6 h by apply.mjs, by design). Fix: answerpath.mjs everyWholeAnswered — a cut stop whose every whole writing on record (answers rows, as the review reads them) is answered goes back through answerback's usual guards; the applier answers it only after reading it whole on the form. The review in turn counts a cut stop answered only when every whole writing it may be is answered (questionnaire.ts), never one answered of two |
| 3 | Cut-short questions read whole | from the hiring system where it supports it | implemented, production-measured | Greenhouse public job data (`?questions=true`, ghwording.mjs) in the answer path's round, recorded as waiting rows like apply.mjs recordUnknowns; self-ID never read. Production: 3 Greenhouse postings eligible (greenhouse.io URLs), 3 read, 1 question completed; cut short 62 → 60. The other Greenhouse cut stops are on custom-domain URLs (board token unknown): not reached. Workday: unchanged, read whole on the next visit (wording.mjs); 8 offered at the 19:20 round |
| 4 | Optional questions | skip when the form permits | already in place (verified) | agent.mjs fills only required boxes when nothing answers; every parked stop is a field the form refused to move without: 0 of 243 optional (audit class "optional" 0) |
| 5 | Smallest one-time confirmation | count before/after | implemented (server), Lovable prompt | `confirmShownFacts` (review.functions.ts): the shown facts/statements confirmed in one action through saveReviewItem each. Production: 5 default facts + 6 statements = 11 one-time items; resume_complete alone holds 53 postings |
| 6 | Written answers grounded | a sentence naming a skill the resume does not carry is not typed | implemented (feature-detected) | writtenSound uses tailor.mjs unsupportedTerms + fitrank.mjs GENERIC when present (mx/outcome); unit check with a stand-in |
| 7 | Checks | unit, vitest, tsc, eslint, optioneval, selftest | tested | unit 700/700 (+2 blocks); vitest touched files 183 passed (+2 new); tsc clean; eslint clean; optioneval 395/395, 0 wrong |

## Production numbers (counts only)

| | main 18:53 (46487607109) | branch 19:41 (46496349830) | branch 20:03 (46499913207) |
|---|---|---|---|
| parked postings / stopped questions | 113 / 232 | 120 / 243 | 120 / 243 |
| distinct items for the person now | 98 | 101 | 99; run 3 (46502627880): 98 (97 with Greenhouse read whole) |
| answerable after every one-time item | 17 | 23 | 25; run 3: 27 |
| review: distinct answers to free all | 92 | 98 | 96; run 3: 95 |
| employer-specific items (questions) | 27 (43) | 23 (38) | 21 (36); run 3: 20 (34) |
| cut short, no whole writing | 65 | 62 | 62 (60 with Greenhouse) |
| answered in review, still waiting | 2 | 3 | 3 (run 3 at 87ea169: 3; candidate fix narrowed after it, needs a production round) |

Model requests: the new resolvers use none (deterministic). Workday 18.2 model calls per application sent, 2.0 per attempt (measure.mjs, unchanged by this branch).
