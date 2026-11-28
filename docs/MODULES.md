# Taking apply.mjs apart, one safe step at a time

`apply.mjs` is 14,680 lines. One function, `applyToJobOnce`, is 3,925 of
them. Nothing is rewritten: parts are moved out whole, in an order fixed by
what each part depends on, one part per commit, each behind the same gates.

## The gates for every step

1. `node unit.mjs` (178 checks) and `APPLY_SELFTEST=1 node selftest.mjs`
   (9 fixture applications) pass, with each fixture's time within a few
   seconds of the step before.
2. The no-undefined-name lint passes (`eslint.engine.config.mjs`).
3. No behaviour changes in the same commit: a move is a move.
4. The moved file is added to `APPLYING_CODE` in `apply.mjs`, so a later
   change to it is treated as a change to the applier.
5. The next live round is read before the next step.

## Order, by measured dependencies (28 Nov)

Counted with a script over the file's top-level declarations: how many
other top-level names of `apply.mjs` each group uses.

| Step | Group | Lines | Uses inside apply.mjs | State |
| --- | --- | --- | --- | --- |
| 1 | Human-check detector (`visibleCaptcha`, `captchaSeen`, `checkNote`) | 62 | 0 | Done 28 Nov: `humancheck.mjs`; fixtures 9/9, times unchanged (40, 26, 20, 83, 23, 47, 18 s) |
| 2 | Resume reading (`MONTHS`, `parseFieldOfStudy`, `parseRoleDescription`, `parseSchoolFromResume`, `parseWorkFromResume`, `latestRoleFrom`: the one unbroken block; `highestDegree`, `datePart`, `startDateFrom` sit elsewhere and wait for step 3) | 196 | 0 (one import, `structureResume`) | Prepared 28 Nov: `resumeread.mjs`; moved text identical; unit 193, fixtures 9/9 (83, 23, 47, 18 s); landed 28 Nov after step 1 ran through the 14:00 UTC round |
| 3 | Answer rules (`answerQuestion`, `fieldValue`, `defaultYesNo`, `lastResort`, `workAnswer`) | 848 | 19 (most moved in step 2; `used` and `CONFIRMED_QUALS` passed in) | After 2 |
| 4 | Choosing from lists (`bestOption`, `pickFromListbox`) | 463 | 7 | After 3 |
| 5 | Oracle Recruiting adapter (12 functions) | 1,656 | 18 | After 4 |
| 6 | Portal accounts (`ensureAccount`, `successFactorsAccount`, `ukgAccount`, `resetPassword`, …) | 1,938 | 19 (database and mailbox helpers passed in) | After 5 |
| 7 | `applyToJobOnce` split by stage: open and reveal the form, fill, walk screens, submit and confirm | 3,925 | many | Last, one stage at a time |

## What is not done

- No change of behaviour hidden inside a move.
- No new abstraction layer, framework or rewrite.
- Shared state (`USED`, `LAST_LOOK`, the database client) is passed in, not
  imported back from `apply.mjs`: a module importing its importer would make
  the order of loading matter, and `apply.mjs` runs on load.
