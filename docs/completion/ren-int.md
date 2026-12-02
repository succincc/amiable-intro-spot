# Operation Renaissance: agent INT (answer engine) tracker

Branch `ren/int` (from `ren/night` 97bd0fb). Times UTC, 2 Dec 2026.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| S1 | Print the unread prior-employment wordings, and the top one-off and several-conditions wordings, masked | one line per distinct wording, employer as "[the employer]", names/emails/phones/links/3+ digit runs struck, posting count, caps 150/60/60; unit check | **done, tested (isolated)**; not run on production | `backlogclass.mjs maskWording, wordingLines`; unit 1314 of 1314 |
| 1 | One engine: applierAnswer calls resolveQuestion; order defect; delete duplicates; widget country default | parity not falling, targeted selftest green | pending | |
| 2 | Answer contract extended | one shape | pending | |
| 3 | Release rule, parity 48 of 48 as a unit check, accuracy set | | pending | |
| 4 | Coverage from production wordings | needs the coordinator's audit run | waiting on S1 output | |
| 5 | Honest labels, priorWhy text | | pending | |
| 6 | Lovable prompt for the Review page | | pending | |

## Stage 1 hand-in (for the coordinator)

Production slot request: `audit.yml`, ref `main` after merging this commit (or cherry-pick of `backlogclass.mjs` + the unit block),
input `only=answers` (the step that runs `node forusers.mjs backlogclass.mjs`). Reads `profile, jobs (needs_help), answers,
experience, review_marks, search_config`; writes nothing. Expected: the usual audit duration (a few minutes).
New output: after the existing counts, lines starting `backlog wordings:` (three class headers) and `backlog wording [<class>] on N: <masked wording>`
(at most 150 + 60 + 60). Send me those lines.

Masking: the posting's employer (whole name, shortened name, first word) reads `[the employer]`; the person's own names and any capitalised
name inside a sentence read `[name]`; emails, links, phone numbers and any run of 3 or more digits are struck; 1 and 2 digit numbers stay
(ages, years of experience: needed to read the question). quiet.mjs still strikes the owner's details underneath.
