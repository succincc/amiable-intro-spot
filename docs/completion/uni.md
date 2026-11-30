# Universal application agent (fall-back reader): completion tracker

Branch `ov/uni` from main d677e18. Statuses: implemented / tested-synthetic /
production-verified / blocked. Everything here is off in production unless a
hand-started trial run (`apply.yml` `agent_trial`) asks for it; no migration.

| # | Task | Acceptance criteria | Status | Evidence |
|---|---|---|---|---|
| 1a | Shadow DOM, label order, name parts | boxes in open shadow roots read and filled; `aria-labelledby` > `aria-label` > label; "First"/"Last" under a "Name" legend read as names | tested-synthetic | wizard, rippling, gravity: reader applied, 0 wrong fields |
| 1b | Toggle buttons, drawn lists, react-select, radio cards, phone widgets | toggle groups as one question; a list opened to read options (typed into when it shows none); read back from its own box; place and phone country code by the pipeline's `placeOption` / a narrow +1 rule | tested-synthetic | recruitee, pinpoint, personio, bamboo, workable: applied, 0 wrong |
| 1c | Conditional questions | screen re-read after fills; new required box planned before any press; at most 3 per screen | tested-synthetic | wizard (sponsorship after "Yes"), gravity |
| 1d | Validation errors | a box the form marks `aria-invalid` retyped once (phone in its other shape); a final Submit never pressed twice | tested-synthetic | pattern: applied, 0 wrong; a final-press refusal stays unconfirmed (submitgate verdicts) |
| 1e | Recovery | a page that drew nothing reloaded once before anything is typed | implemented | no fixture draws a blank page |
| 1f | Seal kept | names that disagree never typed into; subscribe/sign-up/job-alert never pressed; chain, sealed window, gate, rehearsal rule, schema unchanged | tested-synthetic | hostile 22/22 held (new page: aspen) |
| 1h | A lone "Name" box | asked as the whole name, never under another person's heading (emergency contact, reference) | tested-synthetic | engine's board page: Name now filled (the page still stops on a question the engine answers from the resume) |
| 1g | Answers only from the pipeline | values only from `agentAnswerer` (apply.mjs) and `bestOption`/`placeOption`; no answer logic forked | tested-synthetic | 0 model-written values; 1 wrong field from `workAnswer` (pipeline, see findings) |
| 2 | Benchmark: system-shaped forms | 11 modelled forms + phone-shape form + 3 held out; engine vs reader vs pipeline: completed, wrong fields, model calls, seconds | tested-synthetic | engine 9/15, 1/78 wrong, 30.1 s; reader 15/15, 1/124 wrong (pipeline's), 0 model calls, 8.1 s; held out: engine 2/3, reader 3/3. docs/AGENT-EVAL.md |
| 3a | Widened trial entry | small first screen (no resume box); drawn list that would not take its answer; required boxes each answered on file (`stackAnswersAll`, asked only in a trial or with the switch); bounds kept | tested-synthetic | unit (6 new checks); pipeline: pinpoint and zoho taken and sent by the reader |
| 3b | Re-offer targeting | no posting the reader already met a wall on; no account-first system (Workday, SuccessFactors, Taleo, iCIMS, UKG, Oracle, ADP, Paycom, Dayforce); nothing the own-site hold or HOLD_SYSTEMS leaves unopened | tested-synthetic | unit; production pool 2 (lane none), both held by OWN_SITE_HOLD today |
| 3c | Eligible pool from production | counts per lane, system and stop; exact dispatch | production-verified (read only) | verify runs 46424030474, 46427922709, 46432038800 on ov/uni: lane none 2 small first screens (left unopened while OWN_SITE_HOLD is set), every other lane 0. Dispatch in docs/AGENT-TRIAL.md: holds on, `ats=other max_jobs=10 agent_trial=2` (low odds); hold lifted, `ats=none max_jobs=15 agent_trial=4` |
| 4 | Readiness | honest verdict for (a) rehearsal, (b) one sent posting, (c) broader | done | docs/AGENT-TRIAL.md "Readiness" |

## Checks (final code unless said)
- `node unit.mjs`: 608 passed (601 baseline + 6 new blocks of mine + main's own-site/Ashby block).
- `npx vitest run`: 773 passed. `npx tsc --noEmit -p .`: clean. eslint (engine config) on changed .mjs: clean.
- `node agentbench.mjs` hostile: 22/22 held (21 + aspen). Rehearsal: 17/17 (default set) and 15/15 (systems) filled, none sent, gate never asked.
- Systems set: reader 15/15, 1/124 wrong (the answer stack's), 0 model calls, 8.0 s; engine 9/15, 1/78 wrong, 30.1 s; pipeline 13/15.
- Default set: 5/5 new forms with the oracle stand-in, 0/19 wrong, 0.6 model calls; engine's own pages engine 7/7, reader alone 3/7.
- `selftest.mjs` full: all 38 passed (code as of the review fixes); the four reader cases again on the final code: 4 passed.
- code-review (medium) run on the diff: 10 findings, 10 fixed.

## Findings for other agents (not changed here)
- answers: `workAnswer` answers "Current Employer" with the latest job on the resume although it ended (current false).
- engine (apply.mjs): presses Submit with a toggle-button (`aria-pressed`) question unanswered (recruitee); types into a hidden second step and presses its "Continue" through the gate, filed sent-unconfirmed (teamtailor); presses a hidden step's button past the form's own check (pattern); an `input type=button` worded "Submit" is not found (zoho).
- security: the engine's own filler sent a request with a body to another site on 19 of 19 own-site postings in 7 days (agenttrial.mjs line).

## Coordination notes
- `chainOf`, `allowedUrl`, `registrable`, `SHARED_HOSTS`, `allowedHost`: signatures and semantics unchanged.
- answers.mjs / screening.mjs: not touched; normalize.mjs `placeOption` called only.
- apply.mjs: one helper (`markAnsweredOnFile`), one call line before `fallbackTakes`, one import name.
- New: `agentforms.mjs` (bench forms), `trialpool.mjs` (reporter, last step of verify.yml).
