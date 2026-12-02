# Operation Renaissance: agent INT (answer engine) tracker

Branch `ren/int` (from `ren/night` 97bd0fb). Times UTC, 2 Dec 2026. Everything below is built and tested in isolation
(local unit, held-out runners, targeted selftest); nothing here is on main or proven in production.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| S1 | Print the unread prior-employment wordings and the top one-off and several-conditions wordings, masked | one line per distinct wording, employer as `[the employer]`, names/emails/phones/links/3+ digit runs struck, posting count, caps 150/60/60; unit check | done, tested (isolated); awaiting the production audit run | `backlogclass.mjs maskWording, wordingLines`; commit cf1823f |
| 1a | `applierAnswer` is a thin call to `resolveQuestion` with the applier's context | one call; behaviour checks | done | `resolveall.mjs applierContext, applierResolve, applierAnswer`; unit "one engine: ..." |
| 1b | Order defect (9.5): `intelWaits` returned before `applierAnswer` | engine asked first; intel guard only withholds | **confirmed and fixed at the root** | `apply.mjs answerQuestion` head; unit checks "intel: ..." and "resolveall: the applier's one hook ..." assert the order |
| 1c | Delete the applier's duplicate older rules, family by family | parity not falling; selftest answering table green | done for 14 families (list below); 6 families left on purpose (below) | differential run over 2,902 labels x 4 profiles, intel on and off; selftest answering table |
| 1d | `answerFromWidgetId` country default | never types a country the profile does not hold | done | `apply.mjs` `p.country \|\| null`; unit "apply: a widget named for a country ..." |
| 2 | Answer contract on the existing shape | question, answer, source, facts, polarity, optionsMatched, validated, authorized, needsPerson | done | `resolveall.mjs contractOf`; unit "answer contract: ..." |
| 3a | Release rule: the pass releases only on answers the applier's call reproduces | withheld otherwise, labelled | done | `resolveall.mjs applierReproduces, fillFor`, `resolvePosting` (item `withheld: "release"`); unit "release rule: ..." |
| 3b | Parity 48 of 48 without either side declining answerable questions; required unit check | exit 1 on any difference | **48 of 48** (42 before); required | `loadtest/heldout/parity.mjs`; unit "parity (required)" |
| 3c | Independent accuracy set | expected answers from the fixture record, both readers measured, wrong 0 | 63 cases; pass 23 answered / 23 correct / 0 wrong; applier the same; agree 63 of 63 | `loadtest/heldout/accuracy.mjs`; unit "accuracy set ..." |
| 4a | Coverage that needs no production wordings | from the record only; dev / held-out split | done: residence in one state, street, preferred name, current and latest employer and title, time at an employer on the record, education level and the high-school question (`recordanswer.mjs`, under the field-release gate); compound rule aligned with the applier's and guarded for legal parts | unit "record answers: ..." (dev); `accuracy.mjs` class `record` (held-out, 10 cases, 0 wrong, 1 left by a guard) |
| 4b | Coverage from the production wordings (priorfamily, professional one-offs through prose) | dev / held-out split per wording | **not started: waits on the production audit output (S1)**; `priorfamily.mjs priorFamilyWhy` and the audit's new line `backlog prior employment no reader recognises, by the gate it fails` are ready for it | continuation below |
| 7 | The two consents the old applier rule ticked are standing answers given once | no silent tick, no per-posting question | done: `ai_screening` (existing) and `future_roles` (new key, engine + `src/lib/standing.ts`) | unit "terms: the two consents beyond applying ..."; vitest resolveall.test.ts |
| 5 | Honest labels in backlogclass; `priorWhy` text | each open class names the layer at fault | done | `backlogclass.mjs layerOf`, new line `backlog layers ...`; unit "backlog labels: ..." |
| 6 | Lovable prompt for the Review page | exact, short, existing server functions only | written (below) | this file |

## Numbers (isolated; before -> after)

- zeroblockers.mjs: resolved 21 of 53, correct 21, **wrong 0, legally significant 0** (unchanged; `ZB_FIELD_RELEASE` still off).
- ENG's set (heldout-aud.mjs): 18 of 18. heldout.mjs 200 of 200. defects.mjs 0 of 25 reproduce.
- parity.mjs: 42 of 48 -> **48 of 48**.
- accuracy.mjs (new): 63 cases, both readers 23 correct, 0 wrong, 1 left; the two agree on 63 of 63.
- unit.mjs: 1313 -> 1344 (with ren/rel 6a5ed68 merged in), all pass, also with GITHUB_ACTIONS=true. eslint, tsc, wfcheck clean.
- Targeted selftest (local, 26 fixtures across workday, ashby, lever, pinpoint, paylocity, greenhouse read-back, the fall-back reader, the fault cases and the six former-default cases, plus the answering table of 70 + 21 rules): all pass.
- Differential run against 97bd0fb with the record's reading on (as production): of 11,608 label x person answers, 21 new answers (profile and work-rights readings the pass already had), 66 answers no longer given (letters and notices read as labels, a label read twice, and the two owner-rule corrections below), 4 changed (an EEO policy acknowledgement no longer answered with a decline).

## Engine defects found and closed (they were in the pass as well as the applier)

Found by the differential run (the applier's answers before and after, 2,902 labels x 4 fixture people) and by the accuracy set:

1. **Several conditions in one settled by the work authorization alone.** "Are you under 18 years of age and authorized to work
   in the US?" was answered Yes from the authorization fact (`legaltopic.mjs workAuthFromFacts`). Now each condition is
   weighed on its own; a legal condition with mixed answers ("authorized, and will you need sponsorship?") is the person's.
2. **Pay and a qualification ticked as terms.** "Would you accept an hourly rate of $22?" and "I certify that I meet the minimum
   qualifications" were read as acknowledgements (the word "accept" / "certify") and answered Yes. Now never.
3. **AI screening by "automated tools" ticked without the standing authorization** (`formintel.mjs termsKind` missed the plural).
4. **Holding a permit or a visa read off the sponsorship fact.** "Do you have a work permit?" answered No from "needs no
   sponsorship". Now the person's (`legaltopic.mjs permitHeldAsked`).
5. **A self-identification column's default read as a confirmed fact** once the engine was asked first ("Veteran Status" ->
   "I am not a protected veteran"): the applier's context now holds the standing choices only (`selfid.mjs maskSelfId`). Caught by
   the targeted selftest before any push.
6. **A label read twice weighed as two conditions** (Workday: the question, the question again, the control's words): now one
   question, left for the applier's own once-read label. Caught by the targeted selftest.
7. **Age read off a degree while the fact is held** (the applier's own rule; reported by EXE): removed. Age now comes from the
   person's answer or their date of birth on file only. Background check and relocation were already fact-only.
8. **A fact joined to a second condition answered from the fact alone** ("Do you live in New Jersey and are you at least 18?",
   "over 18 with reliable transportation": Yes from the age, in the pass and in the applier): now the person's
   (`resolveall.mjs secondCondition`). Found by the accuracy set.
9. **A policy's consequences read as a statement about the person**: "... falsification may result in termination" was refused
   as a termination question; now acknowledged as the accuracy attestation it is.

## Applier rule families removed from `apply.mjs answerQuestion` (now the engine's; a guard that only withholds is left where noted)

statements (`statementAnswer`), deductions (`deduce`), family prior wordings (`priorFamilyAnswer`), work authorization +
student status + sponsorship (guard), availability, commutable distance, background check + commute + relocation (guard),
U.S. citizenship yes/no, referral No and N/A, terms + recording (guard), on site, AI consent and marketing, contact method,
compound (guard). The plain readings that only the applier had live once in `plainrules.mjs` (citizenship, referral,
marketing, commute, on site), called by `resolveQuestion`.

**Behaviour changes to know about (each is the owner's rule, and each can lower fills until the person answers once):**
"I consent to the use of AI to screen my application" and "... processing of my personal data for future opportunities"
were ticked Yes by an old applier rule; they now wait on the standing authorization / the person (owner rule 7).
Letters and notices read as labels ("Thanks for joining our Talent Community ...") are no longer answered at all.

**Left in `answerQuestion` on purpose (continuation):** the age rule (now the person's answer or date of birth only; the engine reads
the confirmed fact, the applier also the date of birth), `fromProfile` (citizenship shapes, links), `livesInListedState`,
"did you graduate", government employment, licensed physician, and the self-identification / minimum-qualification rules that
are reachable only with `CANDIDATE_INTEL` off (the legacy switch). `lastResort` and `defaultYesNo` are unchanged (already
behind `legalguard.mjs`). Each is "applier answers where the pass asks the person"; the release rule makes the reverse
impossible. Next step: move each into the engine with the same differential gate, then delete.

## Edits outside my own functions (minimal, separated)

- `apply.mjs` import lines 42-115: removed imports my deletions left unused (`availabilityAnswer`, `commutableAnswer`,
  `sponsorshipNowOrLater`, `SPONSOR`, `deduce`, `unchosenDecline`, `priorFamilyAnswer`).
- `unit.mjs`: eight existing checks that asserted the OLD source order of `answerQuestion` now assert the new order and add
  behaviour checks; none weakened, none skipped.
- `formintel.mjs termsKind` (mine), `legaltopic.mjs` (mine), `answerpath.mjs planAnswer` one flag (`ctx.written === false`).
- `src/lib/standing.ts` (SYS's area): one member of `StandingKey` and one label for `future_roles`, the panel's copy of the engine's key (a unit check holds the two equal). No migration: `standing_answers` is the existing JSON column.
- The probes hand the applier's round state on the profile (`statements_at`, `role_rows`), read by `resolveall.mjs applierContext` only when the round's own state is empty; production never sets them.

## For EXE and the coordinator

- e2e check `priorNeverReleasedOnAWordingTheApplierDoesNotRead` (scenarios.mjs ~894, EXE's file) still asserts the old
  behaviour and will fail `resolve-all` until flipped (handover 9.6). The family wordings now reach the applier through the
  one engine, with `HOLD.more.at`.
- `resolveall.mjs fillFor(answer, lines, question)` is the one mapping from a plain answer to a form's own line (decline
  line, acknowledging line, another spelling). EXE's controls may adopt it; parity uses `optionFor` first and it second.
- `ZB_FIELD_RELEASE` stays off: the profile's readings now reach `answerQuestion` before the intel guard, but the controls
  (state, country, date parts) are EXE's fixtures (9.5, second bullet).
- e2e request once EXE's scenario change is in: `e2e.yml` on `ren/int`, `with_migrations=true, only_sizes=true,
  scenarios=resolve-all,held-fact,released-unfilled,resolve-all-release`.

## Production slot request (S1)

`audit.yml`, ref `main` (after this branch's `backlogclass.mjs` is merged), the step `node forusers.mjs backlogclass.mjs`.
Reads `profile, jobs (needs_help), answers, experience, review_marks, search_config`; writes nothing; a few minutes.
Send back the lines starting `backlog wordings:` and `backlog wording [` (at most 270) and the new `backlog layers` line.

## Continuation for item 4 (when the wordings arrive)

1. Sort the `prior employment, no reader recognises the wording` lines into: plain prior employment (extend `priorfamily.mjs`
   VOCAB / WORKING / GROUP by verbs, roles and the way the employer is referred to; never exact strings), not covered by the
   statement (acquired, predecessor, relative, applied: stay the person's), and not prior employment at all (fix `personalFact`).
2. For each new pattern: two wordings in `unit.mjs` (dev) and two different ones in `loadtest/heldout/accuracy.mjs` (held-out),
   plus one that must stay the person's.
3. `several conditions in one`: the compound step already splits and answers only when every part is settled and no legal part
   is mixed; add the split patterns the wordings show to `screening.mjs conditionsOf`.
4. Professional one-offs: route through `prose.mjs` (grounded in the resume; `writtenSound` refuses anything the record does
   not say); addresses, durations, education, names, residence, salary preference from the record only (`fieldanswer.mjs`).

## Lovable prompt (Review page; UI only, no new server code)

> On `src/routes/_authenticated/review.tsx`, add one section at the top titled "Answer once" that every user sees until it is
> empty. Data: call the existing `listReview()` from `@/lib/review.functions` (already used by the review card). Take
> `items` where `source` is `"fact"` or `"statement"`, sorted by `frees` descending, then `blocks` descending. For each item
> show `question`, an input by `kind` (`options` as radio buttons when it has any, otherwise a short text box), and one caption:
> "Holds {blocks} applications; answering this alone sends {frees} back." Never pre-select an answer when `sensitive` or
> `skippable` is true; when `onFile` is not null and the item is not sensitive, show it as "On file: {onFile}" with the choice
> still unselected. Save each sensitive item on its own with `saveReview({ data: { key, answer } })`. For the non-sensitive items
> the user has answered, one button "Confirm these" calls `confirmShownFacts({ data: { items: [{ key, answer }] } })`. After a
> save, show "{reconsidered} applications sent back to the queue" from the result and call `listReview()` again. Above the list
> show "{waitingPostings} applications are waiting on your answers; {requiredToUnblock} answers would release them." A skippable
> item gets a "Leave unanswered" link calling `saveReview({ data: { key, skip: true } })`. No "select all", no default answers,
> no new server functions, no schema changes, no changes to other pages.
>
> In the same section, below the facts, list the standing answers nobody has given yet: call the existing `getStanding()` from
> `@/lib/resolveall.functions` and show every question whose `value` is null, the two consents first: key `ai_screening`
> ("May ApplyNow agree for you that an employer may use an AI or automated tool to review your application?") and key
> `future_roles` ("May ApplyNow agree for you that an employer may keep your application details to consider you for its other
> or future roles?"). Show each `label` with Yes / No buttons (a number box for kind `number`, a text box for kind `text`),
> nothing pre-selected. Save one answer with `setStanding({ data: { answers: { [key]: value } } })` and reload `getStanding()`.
> Caption for the two consents: "Asked once. Until you answer, applications whose form requires this box wait for you."

## CI

- checks.yml 46947275789 on 8d3b919: cancelled by my own re-dispatch after it had failed on one unit check ("parity (required)":
  the log filter struck the word "parity" from the probe's line in CI; fixed by renaming the line).
- checks.yml 46950257216 on ce2757f: applier, applier-node22, panel, window passed; fixtures FAILED on one case
  ("realistic form: the end-to-end test's own confirmed person": the previous case's employer and title in the work-history boxes).
  Cause: apply.mjs keeps the most recent job in a per-run global (WORK); the self-test's reset between cases did not clear it.
  Fixed in 7e5c529 (resetEmployerHistory clears it). Production runs one process per person (forusers.mjs spawns), so no leak there.
- checks.yml **46957386404 on 7e5c529: success, all five jobs** (applier, applier-node22, panel, window, fixtures).
- No e2e dispatched by me (the coordinator's, on ren/rel).

## Branches

- `ren/int` 7e5c529: everything above; the release candidate's input.
- `ren/int-next`: 7e5c529 plus `loadtest/heldout/wordingsread.mjs` (reads the audit's masked wordings again with every reader and
  names the gate each fails) and this tracker. Nothing else. Continue item 4b there.
