# Autonomous answer intelligence (ef/ans2) — completion tracker

Before (production, run 46429949016, owner's record): 75 postings parked on questions, 150 stopped questions; 0 answerable now; 8 after the 4 statements + 5 held facts; 10 with the 3 answer-path statements; distinct items for the person 73 now, 62 after; 48 stops cut short with no whole writing.

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Per-item audit `answeraudit.mjs` (last step of verify.yml) | every parked question and unverified answer in one of 9 classes, with the rule that escalated it; counts only | implemented | pending dispatch |
| 2 | Whole wording for cut stops | other writings on the person's record (all answers rows, past applications, earlier notes, posting text); applier reads refused labels whole from the page (`wording.mjs` wholeRefused, recorded as waiting rows); once-only re-offer (`reoffered_for = answer-wording`) where cut stops are all that is left | implemented | pending |
| 3 | Pipeline: applier's option rules in the plan | planAnswer takes a line `chooseByMeaning` settles deterministically (as the applier's chooseKnown does) | implemented | pending |
| 4 | Shortest review | greedy order by postings freed; distinct genuine items | implemented (reporter) | pending |
| 5 | optioneval 0 wrong | new + adversarial cases | pending | |
