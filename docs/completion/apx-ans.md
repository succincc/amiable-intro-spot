# apx/ans: the answer engine (Operation Apex, 1 Dec 2026), completion tracker

Branch `apx/ans` from main `8c1c978`. Nothing here is live: the coordinator integrates it. No migration
(the ordered list lives in the existing `resolve_passes.remaining` jsonb). "Isolated" below means local unit /
vitest / targeted selftest, and checks.yml on this branch; nothing was read from or written to production.

## Root cause found: our own note writer cut the questions

The "cut short" questions (production audit 46663625085: 90 of 519 questions; 43 with no whole wording
anywhere) are mostly cut by the applier itself, not by the portals. `apply.mjs` wrote each item of a parked
posting's note as: a required box's label kept to **60** characters, a pick-one group's question kept to
**70**, a refused screen's question kept to **90** (and only the first 3), and the whole note kept to
**300**. The answer path then had to read 59/60/69/70-character items and the last item of a 300-character
note as cut (answerpath.mjs `stopsOf`). It also read a short note's last item as cut whenever a marker
appended later pushed the note past 299 characters.

## Requirements and inventory items

| # | Requirement / item | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Separate "a required answer missing or not taken" into (a) the person's, (b) an answer on record the form did not take, (c) cut short | A read-only production report, counts and kinds only | **built, tested-isolated**; production numbers need the slot below | `stopsplit.mjs` (`splitStops`, `splitLines`), printed by `answeraudit.mjs`. `audit.yml` `only=answers` now also runs `answeraudit.mjs`. Unit check "stopsplit: …" |
| 1c | Fix (c) at the root | Every item written whole; legacy notes read as before; held-out regression tests | **built, tested-isolated** | `stopwords.mjs` (`wholeItem`, `missingNote`, `refusedNote`, `fitNote`, `itemCut`, `WHOLE_MARK`). apply.mjs (minimal hunks) calls it. One cut rule is shared by answerpath.mjs, questionclean.mjs and src/lib/questionnaire.ts; unit checks that the TS copy agrees with the mjs one. Targeted selftests pass: the 6 fixtures that end "incomplete" |
| 1b | Fix (b) where found | A wrong answer the answer path would put a posting back on, fixed in the shared rule | **built, tested-isolated** | answerpath.mjs `planPosting` now marks the posting's own country, as the applier does: a Toronto posting is no longer answered from U.S. facts. "Do you currently require sponsorship" now goes through `sponsorshipNowOrLater`. "Minimum qualifications (…)" now goes to the person. Held-out option corpus |
| 2 | Recover whole wording at capture time; re-read on the next visit | Read label / legend / aria references; no swap to a different question | **built, tested-isolated** | wording.mjs `wholeRefused` now reads `aria-labelledby` / `aria-describedby` texts and labels up to 1200 characters. `wholeOf` picks the label among the boxes around it. It never completes a name the page shows whole into a longer, different question (a legally significant case: "…as an employee?" against "…as an employee or contractor in the last 5 years?"). The next visit: the existing `wordingOffer` re-offers a posting once; its stop is now written whole |
| 3 | One-time checklist: no duplicates, each fact once across employers, no similar-question carry-over | — | **already built (resolveall.mjs consolidate), checked** | Unit check "resolveall: the one-time list…": `fact:` / `statement:` / `k:` asks are shared across employers; employer questions stay per employer (`… @company`) |
| 4 | Resolve All list correct and minimal, ordered, with postings freed | Exact ordered list; server function; UI-OVERHAUL | **built, tested-isolated** (UI needs Lovable) | `resolveall.mjs` `orderedRemaining`: the stored list now follows consolidate's greedy order, with `frees_in_order`, `freed_so_far` and `cut`. `resolveall.server.ts` maps them; `getResolveStatus` already exists (no new function); docs/UI-OVERHAUL.md row updated; resolveall.test.ts |
| 5 | In-house before external AI; written answers only from verified facts | Model calls do not rise | **unchanged, measured** | stopbench and optioneval: 0 new model calls; optioneval 398/398, wrong 0 |
| QA-D1 | A person who needs sponsorship answered "No" when the question carries the employer's instruction | 0 inversions; held-out phrasings; nothing on file goes to the person | **fixed, tested-isolated** | screening.mjs `askedPart` + `sponsorshipAnswer`. Unit "QA-D1: …": QA's 3 cases + 4 held-out, both needs and does-not-need; an instruction that carries the meaning goes to the person |
| QA-D2 | Prior employment answered "No" when the resume spells the employer differently | 0 false "No" for alias / initials / spelling; "No" only where there is no plausible match | **fixed, tested-isolated** | employerfamily.mjs `mayName`, used by factgate.mjs `statementAnswer`, answerpath.mjs `deducePrior` / `stemPlan`, and the panel's src/lib/answerpath.ts `moreSettles` / `stemStatement`. QA's 4 cases + 7 held-out (HP, J&J, BofA, UPS, GE, P&G, Exxon Mobil, Giant Food for Ahold Delhaize). Unit + answerpath.test.ts |
| B1 | Answer-blocked postings 250 / 146 distinct | — | **awaiting-owner** (the person's own answers) plus this branch's fixes | The split report says how many are this program's |
| B2 | Misclassified rows (cut short) | Fewer new cut rows | **root fixed for new stops** | Legacy rows remain until their posting is visited again |
| B4 | Workday questions cut short | Store whole wording at the reader | **built, tested-isolated** | rows 1c and 2 |
| B5 | Repeated answer failures (prior employment, sponsorship) | — | **partly**: QA-D1 and QA-D2 are in these two topics | — |
| B6 | 3 parked postings with no question for the person | — | **open**: needs production rows; the split's "by nothing read" counts them | split report |
| B8 | Free AI allowance | Fewer model calls | unchanged by this branch (0 added) | — |
| B9 | Model-written answers checked for unsupported terms | Every written answer checked before it is typed | **already built on main** (found while reconciling; the inventory row is stale) | apply.mjs ~13990: each written answer (in-house, the model's, the template's) passes prose.mjs `standsUp` and answerpath.mjs `writtenSound`, which runs `namesUnsupportedSkill`, i.e. tailor.mjs `unsupportedTerms` per sentence, before `fillField`. answerpath.mjs planAnswer step 4 checks the same |

## Measured, held out (isolated; synthetic, not production)

`node stopbench.mjs`. The held-out set is 159 questions: loadtest/answer-path.json `deduce` (46) and every
option-corpus question longer than 60 characters whose expected route is the record or the person (113).
None of these were used to build the fix. Each note is read back by the answer path with no other wording on
record, which is the production situation of the 43 "no whole wording" questions.

| | answered from the record | correct | wrong | wrong where only the person may say | read as cut short | model calls |
|---|---|---|---|---|---|---|
| before (label 60, note 300) | 14 / 159 (8.8%) | 13 | 1 | 0 | 134 | 0 |
| after (each item named whole) | 34 / 159 (21.4%) | 34 | **0** | **0** | 0 | 0 |

The before row is measured on the branch's answer path (with the QA-D2 and country fixes). On main the
before row was 15 answered with 2 wrong, and an intermediate after row showed 7 wrong. The 5 that the
answer-path fixes removed (country, "currently", minimum qualifications) were put-back decisions in the
answer path; the applier answers on the form with its own rules. Small corpus, written by hand: a direction,
not a production rate.

## Production slot request (one, reads only)

- Workflow: `audit.yml`, ref `main` (after this branch is merged), input `only=answers`.
- Expected duration: about 10–20 minutes (the step's timeout is 20).
- Rows read: jobs parked `needs_help/incomplete` (about 250 for the owner), answers (about 1,000), review
  marks, experience, past audits and posting texts. Rows written: none.
- What to read in the log:
  - the `stop split:` lines: (a) / (b) / (c) counts, (b) by why (a list would not take the answer, a profile
    field left empty, a file left unattached, the record answers it now, each by list or box and topic), (c)
    by cause (label kept to 60, group's question to 70, the note's 300 cap, the portal's own list);
  - the existing `answer audit:` lines.

## Lovable prompt (Resolve All card, ready to paste)

> In `src/components/mission-control/resolve-all-card.tsx`, the list of `last.remaining` is already in the order that frees the most applications soonest. Change only the line under each item's label: when `item.freedSoFar` is a number, show "Answer in this order: this frees {item.freesInOrder} application(s); {item.freedSoFar} freed once this and the ones above are answered". Otherwise keep the existing "Answering this frees {item.freesAlone} application(s) (on {item.postings})". When `item.cut` is true, add a small muted note under the label: "Only the start of this question was recorded; it will be read in full on the next visit." Do not hide or reorder items, and change nothing else.

## Continuation

1. Run the slot above. If (b) "a list would not take the answer on file" is large, use the topics it prints to
   pick the next option-matching fixes in options.mjs `fitAnswer`.
2. Remove QA-D1 and QA-D2 from agent QA's `loadtest/heldout/defects.mjs` once merged: their cases are in
   unit.mjs here.

## Tests and CI (isolated)

- Local: unit.mjs 1194/1194 on Node 22 (the TS agreement block ran). tsc clean, eslint clean, wfcheck 0 problems. vitest: answerpath, questionnaire, resolveall, review and reviewplan, 184 passed. optioneval 398/398 with 0 wrong. stopbench as above. Targeted selftests passed: the 6 fixtures that end "incomplete".
- checks.yml on this branch: run 46703950618 (dd6060f) succeeded and run 46707113892 (f16214e) succeeded. All five jobs passed in each: applier (Node 20), applier-node22, panel, fixtures (full selftest) and window.
- Agent QA's repro (`loadtest/heldout/defects.mjs`, run from a copy): QA-D1 and QA-D2 cases all ok. D3–D5 belong to other agents.
