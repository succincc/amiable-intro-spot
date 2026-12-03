# Operation Assurance: agent QZERO (answer intelligence, "Question Zero") tracker

Branch `asr/qz` (from main dcf488b). Times UTC, 3 Dec 2026. Built and tested in isolation unless a row says otherwise.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| Q1 | Data first: why each still-waiting item is open | the resolve pass prints, counts only: postings waiting by the hardest of 8 categories; item instances by category and by path id; the live applier's model reach (task 2's measure); up to 40 items with employer-masked, number/e-mail/URL-stripped wording, category, reason, path id | built, unit-tested; awaiting the production resolve event | `qzero.mjs`; `resolveall.mjs pass()` (one try/catch block, never fails the pass); `resolvePass` returns `plans`/`ctx` as non-enumerable fields (never kept); unit "qzero: ..." (4 checks) |

The categorization is a heuristic over the engine's own readers (legalguard, legaltopic, asklayer, answerpath leftKind,
a token-overlap test for an equivalent answer on file); it only classifies, never answers or releases.

## Production diagnostic (resolve run 47087550507, main 6522747, 3 Dec 2026)

614 postings waiting; by the hardest item: employer-specific 359, missing personal fact 141, recognition 91, researchable 15,
answerable from the record 5, equivalent on file 3. 419 distinct items. Paths: planAnswer:catchall/topic-prior 589,
topic-other 556, cut 79, fact-item-held 66, topic-restrictive 58, topic-conflict 37, topic-compound 22. Model reach: every
open item on 3 postings, at least one on 37 (38 list picks, 0 prose): the pass/applier model difference explains at most
3 postings wholly. The round printed "statements answered: 1 of 4": the employment-history-complete statement
(`statement:resume_complete`) is the precondition for every prior-employment "No" (priorfamily/priorapply), so the 589
topic-prior instances wait on that one owner statement, not on a software rule (to be confirmed by `resolveall.mjs audit`).

| # | Requirement | Status | Evidence |
|---|---|---|---|
| Q2 | Internal-application notice after a prior-employment question ("current employees: please apply via your internal account") read as asking nothing | done (isolated) | `answerpath.mjs coreQuestion` INTERNAL_APPLY; benchmark lines 31, 53 now settled No as expected; unit "coreQuestion: an internal-application notice" |
| Q3 | Employer's name missing from the label ("worked for inc. or any of its subsidiaries", "employed by or one of our subsidiaries") | built, OFF (`QZ_BLANK_FIRM=1`): owner decision | `blankfirm.mjs`; on: +6 wordings / +23 postings, all six against hand labels "P" (lines 7, 11, 22, 24, 56, 102); not relabelled by this agent |
| Q4 | Pass starvation: the clock's pass skipped whenever a round ran | done (isolated) | watch.yml and answers.yml: a round holds the pass back for 6 h at most, then it runs beside it, as the "resolve" event always has (production 47030796597, 47087550507 ran during rounds). Release is a guarded PATCH (status=needs_help, help_reason, applied_at, confirm_state, confirmed_at, send_hold, submitted_at all checked in the filter): a posting a round has claimed is never matched, so no double release. Clock look script 19,982 of 20,000 characters |

## Production benchmark, each of the 103 unresolved wordings (main dcf488b: 42 of 145 settled)

Categories: (a) genuinely missing personal information, (b) recognition failure, (c) researchable, (d) answer-generation
failure, (e) overly conservative verification. Masked as in wordings-2026-12-02.txt (no wording reprinted here).

| line | expected (hand label) | class | category | why |
|---|---|---|---|---|
| 3 | C | prior employment | (b) | masked in the benchmark ([name]); production holds the name |
| 4 | C | prior employment | (b) | prior employment at the employer, masked or cut in the benchmark |
| 7 | P | prior employment | (b) | the form left its employer's name out of the label (blankfirm.mjs, built OFF: owner decision) |
| 8 | C | prior employment, masked beyond judging | (b) | masked in the benchmark ([name]); production holds the name |
| 11 | P | prior employment | (b) | the form left its employer's name out of the label (blankfirm.mjs, built OFF: owner decision) |
| 12 | P | prior employment | (c) | corporate history (predecessor, acquired, legacy, brands, family, agency): needs the employer's family data |
| 13 | C | prior employment | (b) | prior employment at the employer, masked or cut in the benchmark |
| 17 | C | prior employment | (b) | prior employment at the employer, masked or cut in the benchmark |
| 18 | C | prior employment | (c) | corporate history (predecessor, acquired, legacy, brands, family, agency): needs the employer's family data |
| 19 | P | prior employment | (c) | corporate history (predecessor, acquired, legacy, brands, family, agency): needs the employer's family data |
| 20 | P | prior employment | (c) | corporate history (predecessor, acquired, legacy, brands, family, agency): needs the employer's family data |
| 21 | S:No | prior employment | (b) | an internal-application notice after the question (FIXED for 31, 53; 21 still open: the employer's short name) |
| 22 | P | prior employment | (b) | the form left its employer's name out of the label (blankfirm.mjs, built OFF: owner decision) |
| 23 | C | prior employment | (b) | prior employment at the employer, masked or cut in the benchmark |
| 24 | P | prior employment | (b) | the form left its employer's name out of the label (blankfirm.mjs, built OFF: owner decision) |
| 25 | P | prior employment | (c) | corporate history (predecessor, acquired, legacy, brands, family, agency): needs the employer's family data |
| 26 | C | prior employment | (b) | masked in the benchmark ([name]); production holds the name |
| 29 | P | prior employment | (c) | corporate history (predecessor, acquired, legacy, brands, family, agency): needs the employer's family data |
| 30 | C | prior employment | (b) | prior employment at the employer, masked or cut in the benchmark |
| 31 | S:No | prior employment | (b) | an internal-application notice after the question (FIXED for 31, 53; 21 still open: the employer's short name) |
| 33 | P | prior employment | (b) | employer missing and an agency clause |
| 34 | P | prior employment | (b) | employer missing and an agency clause |
| 36 | C | prior employment, masked beyond judging | (b) | masked in the benchmark ([name]); production holds the name |
| 37 | C | prior employment | (c) | corporate history (predecessor, acquired, legacy, brands, family, agency): needs the employer's family data |
| 38 | P | prior employment | (c) | corporate history (predecessor, acquired, legacy, brands, family, agency): needs the employer's family data |
| 39 | C | prior employment, masked beyond judging | (b) | masked in the benchmark ([name]); production holds the name |
| 41 | C | prior employment | (c) | corporate history (predecessor, acquired, legacy, brands, family, agency): needs the employer's family data |
| 43 | C | prior employment | (b) | masked in the benchmark ([name]); production holds the name |
| 44 | C | prior employment, masked beyond judging | (b) | masked in the benchmark ([name]); production holds the name |
| 46 | C | prior employment | (b) | masked in the benchmark ([name]); production holds the name |
| 48 | P | prior employment | (c) | corporate history (predecessor, acquired, legacy, brands, family, agency): needs the employer's family data |
| 49 | C | prior employment | (b) | prior employment at the employer, masked or cut in the benchmark |
| 51 | P | prior employment | (c) | corporate history (predecessor, acquired, legacy, brands, family, agency): needs the employer's family data |
| 53 | S:No | prior employment | (b) | an internal-application notice after the question (FIXED for 31, 53; 21 still open: the employer's short name) |
| 54 | C | prior employment | (b) | masked in the benchmark ([name]); production holds the name |
| 56 | P | label defect | (b) | the form left its employer's name out of the label (blankfirm.mjs, built OFF: owner decision) |
| 57 | P | not a question (a notice or a heading) | (b) | not a question (a notice, a heading): the form's, never the person's |
| 58 | P | personal fact | (a) | the record does not hold it (a licence, transportation, a relationship, an earlier application, a self-assessment, a standing preference not given) |
| 60 | P | prior employment with details asked | (b) | prior employment with details: the No settles it |
| 61 | P | prior employment with details asked | (b) | prior employment with details: the No settles it |
| 62 | P | personal fact | (a) | the record does not hold it (a licence, transportation, a relationship, an earlier application, a self-assessment, a standing preference not given) |
| 63 | C | masked beyond judging | (a) | masked beyond judging |
| 64 | C | prior employment, masked beyond judging | (b) | prior employment at the employer, masked or cut in the benchmark |
| 65 | P | personal fact | (a) | the record does not hold it (a licence, transportation, a relationship, an earlier application, a self-assessment, a standing preference not given) |
| 66 | P | prior employment | (c) | corporate history (predecessor, acquired, legacy, brands, family, agency): needs the employer's family data |
| 67 | C | masked beyond judging | (b) | masked: probably sponsorship |
| 68 | P | personal fact | (a) | the record does not hold it (a licence, transportation, a relationship, an earlier application, a self-assessment, a standing preference not given) |
| 69 | P | professional yes or no | (a) | professional yes/no: the fixture's resume does not say it; Yes is built where a resume names it (options.mjs), never No |
| 70 | P | professional yes or no | (a) | professional yes/no: the fixture's resume does not say it; Yes is built where a resume names it (options.mjs), never No |
| 71 | P | professional yes or no | (a) | professional yes/no: the fixture's resume does not say it; Yes is built where a resume names it (options.mjs), never No |
| 72 | P | label defect | (b) | the form left its employer's name out of the label (blankfirm.mjs, built OFF: owner decision) |
| 73 | P | personal fact | (a) | the record does not hold it (a licence, transportation, a relationship, an earlier application, a self-assessment, a standing preference not given) |
| 74 | P | personal fact | (a) | the record does not hold it (a licence, transportation, a relationship, an earlier application, a self-assessment, a standing preference not given) |
| 75 | P | not a question (a notice or a heading) | (b) | not a question (a notice, a heading): the form's, never the person's |
| 76 | P | not a question (a notice or a heading) | (b) | not a question (a notice, a heading): the form's, never the person's |
| 77 | P | not a question (a notice or a heading) | (b) | not a question (a notice, a heading): the form's, never the person's |
| 78 | P | not a question (a notice or a heading) | (b) | not a question (a notice, a heading): the form's, never the person's |
| 79 | P | not a question (a notice or a heading) | (b) | not a question (a notice, a heading): the form's, never the person's |
| 80 | C | masked beyond judging | (b) | masked in the benchmark ([name]); production holds the name |
| 81 | C | prior employment, masked beyond judging | (b) | masked in the benchmark ([name]); production holds the name |
| 82 | P | personal fact | (a) | the record does not hold it (a licence, transportation, a relationship, an earlier application, a self-assessment, a standing preference not given) |
| 83 | P | personal fact | (a) | the record does not hold it (a licence, transportation, a relationship, an earlier application, a self-assessment, a standing preference not given) |
| 84 | C | record-answerable | (b) | education field, list unknown |
| 85 | P | personal fact | (a) | the record does not hold it (a licence, transportation, a relationship, an earlier application, a self-assessment, a standing preference not given) |
| 86 | P | professional yes or no | (a) | professional yes/no: the fixture's resume does not say it; Yes is built where a resume names it (options.mjs), never No |
| 87 | P | professional yes or no | (a) | professional yes/no: the fixture's resume does not say it; Yes is built where a resume names it (options.mjs), never No |
| 88 | P | professional yes or no | (a) | professional yes/no: the fixture's resume does not say it; Yes is built where a resume names it (options.mjs), never No |
| 89 | P | professional yes or no | (a) | professional yes/no: the fixture's resume does not say it; Yes is built where a resume names it (options.mjs), never No |
| 90 | P | professional yes or no | (a) | professional yes/no: the fixture's resume does not say it; Yes is built where a resume names it (options.mjs), never No |
| 91 | P | professional yes or no | (a) | professional yes/no: the fixture's resume does not say it; Yes is built where a resume names it (options.mjs), never No |
| 92 | P | standing preference | (a) | the record does not hold it (a licence, transportation, a relationship, an earlier application, a self-assessment, a standing preference not given) |
| 93 | P | professional yes or no | (a) | professional yes/no: the fixture's resume does not say it; Yes is built where a resume names it (options.mjs), never No |
| 94 | P | prior employment | (c) | corporate history (predecessor, acquired, legacy, brands, family, agency): needs the employer's family data |
| 96 | P | professional yes or no | (a) | professional yes/no: the fixture's resume does not say it; Yes is built where a resume names it (options.mjs), never No |
| 97 | P | professional yes or no | (a) | professional yes/no: the fixture's resume does not say it; Yes is built where a resume names it (options.mjs), never No |
| 98 | P | personal fact | (a) | the record does not hold it (a licence, transportation, a relationship, an earlier application, a self-assessment, a standing preference not given) |
| 100 | P | professional yes or no | (a) | professional yes/no: the fixture's resume does not say it; Yes is built where a resume names it (options.mjs), never No |
| 101 | C | prior employment, masked beyond judging | (b) | prior employment at the employer, masked or cut in the benchmark |
| 102 | P | label defect | (b) | the form left its employer's name out of the label (blankfirm.mjs, built OFF: owner decision) |
| 103 | C | prior employment, masked beyond judging | (b) | masked in the benchmark ([name]); production holds the name |
| 104 | P | record-answerable by calculation only wh | (a) | years in a field: no dated role on record matches; a 0 is not safe (experience outside the history) |
| 105 | P | record-answerable by calculation only wh | (a) | years in a field: no dated role on record matches; a 0 is not safe (experience outside the history) |
| 106 | P | record-answerable by calculation only wh | (a) | years in a field: no dated role on record matches; a 0 is not safe (experience outside the history) |
| 107 | P | record-answerable by calculation only wh | (a) | years in a field: no dated role on record matches; a 0 is not safe (experience outside the history) |
| 108 | P | record-answerable by calculation only wh | (a) | years in a field: no dated role on record matches; a 0 is not safe (experience outside the history) |
| 109 | P | record-answerable by calculation only wh | (a) | years in a field: no dated role on record matches; a 0 is not safe (experience outside the history) |
| 110 | P | record-answerable by calculation only wh | (a) | years in a field: no dated role on record matches; a 0 is not safe (experience outside the history) |
| 111 | P | record-answerable by calculation only wh | (a) | years in a field: no dated role on record matches; a 0 is not safe (experience outside the history) |
| 112 | P | record-answerable by calculation only wh | (a) | years in a field: no dated role on record matches; a 0 is not safe (experience outside the history) |
| 113 | C | acknowledgement, cut short | (b) | acknowledgement cut short |
| 114 | P | self-identification | (a) | the record does not hold it (a licence, transportation, a relationship, an earlier application, a self-assessment, a standing preference not given) |
| 115 | P | personal fact | (a) | the record does not hold it (a licence, transportation, a relationship, an earlier application, a self-assessment, a standing preference not given) |
| 119 | C | prior employment, masked beyond judging | (b) | prior employment at the employer, masked or cut in the benchmark |
| 120 | C | prior employment, masked beyond judging | (b) | prior employment at the employer, masked or cut in the benchmark |
| 128 | P | several real conditions (commute, reloca | (a) | the record does not hold it (a licence, transportation, a relationship, an earlier application, a self-assessment, a standing preference not given) |
| 129 | P | work authorization joined to identity, o | (a) | I-9 identity documents / a verification notice: the person's (owner judgement of 3 Dec) |
| 130 | P | work authorization joined to identity, o | (a) | I-9 identity documents / a verification notice: the person's (owner judgement of 3 Dec) |
| 131 | P | work authorization joined to identity, o | (d) | a written status from both confirmed U.S. facts: generatable, not built (legal wording; owner decision) |
| 133 | P | personal fact | (a) | the record does not hold it (a licence, transportation, a relationship, an earlier application, a self-assessment, a standing preference not given) |
| 134 | P | personal fact | (a) | the record does not hold it (a licence, transportation, a relationship, an earlier application, a self-assessment, a standing preference not given) |
| 135 | P | personal fact | (a) | the record does not hold it (a licence, transportation, a relationship, an earlier application, a self-assessment, a standing preference not given) |
| 144 | P | work authorization joined to identity, o | (a) | I-9 identity documents / a verification notice: the person's (owner judgement of 3 Dec) |
| 145 | P | several real conditions (commute, reloca | (a) | the record does not hold it (a licence, transportation, a relationship, an earlier application, a self-assessment, a standing preference not given) |

Counts: (a) 44, (b) 45, (c) 13, (d) 1

(e) is 0: no benchmark wording is refused by verification. Answerable subset = 145 − 44 (a) = 101.

| | settled | of the answerable 101 | wrong |
|---|---|---|---|
| before (main dcf488b) | 42 of 145 | 42 (41.6%) | 0 |
| after (asr/qz, blank-firm off) | 44 of 145 | 44 (43.6%) | 0 |
| after, blank-firm on (owner decision) | 50 of 145 | 50 (49.5%) | 6 against the hand labels "P" |

Accuracy 146 cases 0 wrong; parity 48 of 48; unit 1503 of 1503.

| # | Requirement | Status | Evidence |
|---|---|---|---|
| Q5 | I-9 ability ("can you provide verification of your identity and right to work", U.S.) answered Yes from both confirmed U.S. facts | built, OFF (`QZ_I9_ABILITY=1`): owner decision (REC's hand labels and the 3 Dec judgement call these the person's) | `i9ability.mjs`; on: production diagnostic items 1, 2, 6 and 10 (about 11 postings, the first only for a U.S. posting); benchmark +2 wordings, both against hand labels "P" (lines 129, 130); never which documents, another country, one fact only |
| Q6 | A doubled label with no question mark between its copies, or with the first copy's examples after its mark (production items 5, 17 and the "file, transfer, and/or sponsor" shape), read once | done (isolated) | `labelagain.mjs copiedByWords` and the panel's twin `src/lib/labelagain.ts` (labelagain.test.ts holds them equal); main left "...visa status (e.g., h-1b visa status) will you now ... require the company to file, transfer, and/or an immigration case ..." unchanged (read as compound); now one question, settled "No" from the confirmed fact; accuracy +4 cases (incl. nofacts and another country: still the person's) |
| Q7 | The person's own address parts ("Legal Address - Country", 9 postings) and "What is your current location?" | done (isolated) | `fieldanswer.mjs`; never a bare "Address - Country" or a work history's address; accuracy +2 |
| Q8 | What the one history statement would settle | in the diagnostic | `qzero.mjs whatIf/historyComplete`: one line, "employment history confirmed complete ... if confirmed Yes now: open items settled N; waiting postings then wholly settled N, releasable N" (counted only, never written) |

Local after Q6–Q8: unit 1507 of 1507; accuracy 154 cases, 0 wrong, pass and applier agree on 154; parity 48 of 48;
held-out 200 of 200; defects 0 of 25; production benchmark 44 of 145, 0 wrong; vitest labelagain, questionnaire,
questiongroups 172 of 172.
| Q9 | "the country where this job is based / located" (production item 9) | done (isolated) | `jobcountry.mjs`: the United States only for a posting plainly there (", NJ", "United States"); a posting plainly elsewhere is now never answered from the U.S. facts (main answered "authorized to work in the country where this job is located without sponsorship?" Yes for a Toronto posting: a pre-existing wrong, outside the person's geography); unit "job country" |
| Q10 | Foundational-facts inventory, per person, universal | done (isolated) | `foundation.mjs`: every one-time item (statement, fact, standing answer, availability, self-identification, profile entry) the pass waits on, with postings, what it alone releases, its greedy-order release, and, where an answer can be tried (a statement's usual word, a held fact's former default, a standing answer's "Yes"/50), the pass read again with it on that item's postings only: items settled, postings wholly settled, releasable under the guards. Counted only, never written (unit "foundation": the context unchanged). 60 s budget in the pass; printed per person ("question zero foundation N: ...") and kept in `resolve_passes.detail.foundation` (20 items, labels 160 chars; worst case 6.9 kB of the 16 kB check; a refused row is kept without it) |
| Q11 | Server side for the panel | done (isolated) | `src/lib/foundation.server.ts readFoundation`, `src/lib/foundation.functions.ts getFoundation` (listed in docs/UI-OVERHAUL.md 15.1); `foundation.test.ts` 3 of 3, sync-scripts inventory green |
| Q12 | GitHub / LinkedIn profile links ("GitHub profile URL", 4 postings) where on the profile, as the applier types them | done (isolated) | `fieldanswer.mjs`; unit |

### Lovable prompt (Confirm these once)

> On the Questions page, above everything else, add a card titled "Confirm these once". Load it with
> `getFoundation()` from `@/lib/foundation.functions` (no arguments). Show each item of `items` in the order given:
> its `label`, and "releases N applications" with N = `releases` (when `atLeast` is true write "at least N").
> If `answeredSincePass` is true, show "Saved, applying on the next pass" instead of the answer controls. Answer
> each with the save that already exists for its kind, keeping that control's own confirm step and wording:
> `standing:<key>` with `setStanding` (as the standing answers section does), `statement:<id>` and `fact:<field>`
> with the review confirm used on the Review page (consents and legal statements keep their explicit confirm, never
> pre-selected), `availability:profile` with `setWorkAvailability`, `profile:<field>` by linking to the profile field.
> Never pre-fill an answer. Hide the card when `items` is empty. In onboarding, before the START step, show the same
> card (same function, same saves) so a new member confirms these facts once before applying begins. Do not change
> any other page, server function or table.

## Production result of 690b0a3d (resolve run 47096962363, main 272289ed) and the follow-up (this head)

- Foundation PROVEN in production: statement:resume_complete on 352 postings, releases 202 alone; tried "Yes": 264
  items settled, 103 postings wholly settled, 99 releasable (partly read: the budget). 9 one-time items in all.
- statement:restrictive_agreement still listed on 49 postings although answered: not a key mismatch. With "No" every
  such wording settles (probe); with "Yes" the engine rightly leaves each employer's question to the person
  (`factgate.mjs statementAnswer`: a Yes says nothing of this employer). Now marked "answered" in the log, ranked last
  and kept off the confirm list.
- The first item took the whole 60 s budget ("not tried" for the rest): now 120 s shared fairly between the items
  tried; the release is written before any of it (resolvePass releases, then the foundation, then keepPass).
- Items 3 and 7 (topic-compound) settled "No" from the confirmed fact: a sentence that only names the question
  between its copies ("this is sometimes called sponsorship", `labelagain.mjs` + panel twin), and one ask in two parts
  ("do you need, or will you need in the future", "immigration related support or sponsorship", "to begin or continue
  employment", `workcore.mjs`).
- Items 14 and 6 (written): `workwritten.mjs`, only where the person is authorized AND needs no sponsorship, U.S.,
  never a visa type, a citizenship or a posting plainly elsewhere: "I am authorized to work in the United States and
  will not require sponsorship, now or in the future." / the form's own "N/A" for the follow-up of a Yes above.
- Item 16 (citizen or permanent resident) stays the person's (profile:citizenship); the categorizer no longer calls it
  answerable. I-9 stays behind QZ_I9_ABILITY.
- The "file, transfer" Answers-page rows (stops 60): every built shape settles; the stored text is still unknown. New
  log lines "question zero waiting work row N" print each waiting U.S. work row a stopped posting names, masked, with
  its lines, its path and its length, so the next resolve run shows the exact stored text.

Local: unit 1543 of 1543; accuracy 163 cases, 0 wrong, pass and applier agree on 163; parity 48 of 48; held-out 200;
defects 0 of 25; benchmark 44 of 145, 0 wrong; e2e answerpersist 10 of 10 and sponsorrows green (local Postgres 16,
PostgREST, q5_ databases, ports 3460-3465); vitest labelagain, questionnaire, questiongroups, foundation 175 of 175.

## Second production run (resolve 47102770440, main c5240f2a)

Items left 416 -> 359; released 1 of 1 releasable; U.S. work: postings held 26, on nothing else 1. The foundation's
lower count (142 / 60 / 58 against 264 / 103 / 99) is a budget artifact, not fewer postings: the 120 s is now shared
between the items tried, so the first read fewer of its 352 postings. The line and the panel now say "AT LEAST (read
R of P postings)" / `atLeast`. The "file, transfer" Answers-page row (stops 56) was not among the printed rows: the
row list matched notes by raw text, the Answers page by words; it now matches by questionKey as the page does, so the
next run prints that row's exact stored text. Every built shape of the family, through the applier's own calls
(applierAnswer, applierPick, whyLeft) with a production-like profile, answers "No"; the stored text differs from all.

# Question Zero 2.0 (branch cert/qz2 from main 64f00c20; Operation Certification)

Baseline, production resolve rc5 (main, 3 Dec 13:00 UTC): 550 postings waiting on the person; 359 distinct open items;
1,307 open item instances (employer-specific 702, recognition 315, personal 137, researchable 102, equivalent 29,
answerable 22); paths: prior employment 549, unplaced 477, cut 61, restrictive 50, held fact (over_18) 36, conflict
and relations 36, self-identification 22, citizenship 19; foundation: resume_complete on 325 postings (191 alone).

| # | Family / item | Status | Evidence |
|---|---|---|---|
| Z1 | Canonical fact keys (key, employer this/group/unnamed, time current/ever/former/window, polarity, detail) | done (isolated); in the pass log ("question zero facts", "question zero facts by family") | `factkeys.mjs`; unit "factkeys" (ever vs currently, current vs ever relatives, 21+ vs under 21, 18 vs 21 never one fact) |
| Z2 | Age and date of birth: every threshold (18 and "under 18" included) yes/no from the date of birth on file, never a two-condition question; an age range from the form's own list; a date-of-birth field or its day/month/year NEVER typed (engine and applier) | done (isolated) | `agerange.mjs`, `resolveall.mjs formIntelAnswer`; apply.mjs (QZERO's two named hunks: the fill loop skips a DOB field; lookupSaved never types a saved answer into one; the Answers page's NEVER list covers birth day/month/year); unit "the date of birth is never typed" (8 labels x 3 readers, with a DOB on file and one saved) and the source check. No migration: `profile.date_of_birth` exists (20261126200000) |
| Z3 | Employment history | unchanged rules (resume_complete + family data; never "No" without the statement); prior-employment wordings the strict reader misses now share one fact | accuracy: "ever employed by Lakeside" Yes, "currently employed by Bayview" No, "currently employed by Stellar" No |
| Z4 | People at the employer by scope: relatives now (relative_employers), relatives in the past (new standing relative_former_employers), friends and contacts now (new standing contact_employers); Yes where a needed list names the employer, No only where every needed list says none; conflicts, windows, past friends, details asked: the person's; "relatives or close personal relationships" no longer answered from the relatives list alone | done (isolated) | `contacts.mjs`, `answerpath.mjs` (moreStatementAnswer, askOf, RELATIVE_NOT_NOW), standing.mjs + panel twin standing.ts (no migration: standing_answers); unit "contacts"; accuracy traps |
| Z5 | Ask the minimum | done (isolated) | foundation.mjs tries the three lists as "none" (counted only); `foundation.server.ts UNIVERSAL_FOUNDATION` + `withUniversal`: resume_complete, the three lists and the date of birth listed for every member until given (a new member before any pass); `onboardflow.server.ts openFoundation` adds the same asks to the onboarding foundation step; foundation.test.ts |

Isolated estimate (`loadtest/heldout/factaudit.mjs`, the 145 production wordings on 308 postings, 50 distinct facts):

| state | settled wordings | postings | open distinct facts (every employer / one employer) | wrong |
|---|---|---|---|---|
| as production stands (both U.S. facts) | 21 | 41 | 47 (15 / 32) | 0 |
| + the universal facts confirmed once | 43 | 115 | 45 (15 / 30) | 0 |
| the whole fixture (ceiling) | 44 | 118 | 44 (14 / 30) | 0 |

Local: unit 1577/1577; accuracy 177 cases, 0 wrong, pass and applier agree on 177; parity 48/48; held-out 200/200;
defects 0/25; benchmark 44/145, 0 wrong; e2e answerpersist 10/10; vitest foundation, onboardflow, standing,
resolveall, journey-server 38/38. sync-scripts' schema-check case fails on main 64f00c20 too (not this branch).

Lovable prompt (Confirm these once and onboarding):

> In the "Confirm these once" card (foundation-card.tsx) and the onboarding foundation step, `getFoundation()` now
> also returns items with `universal: true` (releases 0, at least). Show them like the others. For
> `standing:relative_former_employers` and `standing:contact_employers` use the same list input the card already uses
> for `standing:relative_employers` (employers, or "none that I know of", or "not sure"; saved with `setStanding`, keys
> `relative_former_employers` / `contact_employers`). For `profile:date_of_birth` show a date input on the profile's
> date of birth with the text "Kept private. Never typed into an employer's form: used only to answer age questions
> yes or no, or by age range." and save it through the existing profile save; optional. Change nothing else.

# cert/qz3: the complete employment history confirmed once, WITH EXCEPTIONS (from main 708d0eb3)

Production resolve 47170691245 (main cc96c48a): 1,518 question instances, 245 settled; 356 distinct facts, 331 open
(47 for every employer, 284 about one); employment 663 instances, 0 settled, 231 open facts; statement:resume_complete
on 323 postings is "ANSWERED already" without settling them (answered other than Yes).

| # | Item | Status | Evidence |
|---|---|---|---|
| H1 | Standing answer `unlisted_employers` (no migration: standing_answers): "Your resume plus the employers you list here are every employer you have ever worked for ... List each employer NOT on your resume, or none, or unsure" | done (isolated) | standing.mjs + panel twin standing.ts; `history.mjs` |
| H2 | Confirmed ("none" or "none other: A; B"): read as resume_complete from the time given, with the listed employers in the work history; the engine's own rules decide | done (isolated) | `answerpath.mjs deduce` (one hook): listed Yes; on the resume Yes; unlisted No; a listed subsidiary answers "X or its subsidiaries" Yes (families data); X alone with its subsidiary listed, a predecessor, a listed one asked about now or a window: the person's; "unsure": everything the person's |
| H3 | Foundation: measured (tried as "none", counted only) and first in "Confirm these once" and onboarding | done (isolated) | foundation.mjs offers it where resume_complete is not a Yes, ranked first; foundation.server.ts UNIVERSAL_FOUNDATION first and sorted first; onboarding foundation step reads the same list |

Local: unit 1578/1578; accuracy 189 cases (12 new: listed, unlisted, a listed subsidiary, a parent with a subsidiary
listed, a predecessor, unsure, nothing given, ever vs currently, a window), 0 wrong, pass and applier agree on 189;
parity 48/48; held-out 200/200; defects 0/25; benchmark 44/145, 0 wrong; e2e answerpersist 10/10; vitest 189/189
(foundation, onboardflow, standing, resolveall, journey-server, questionnaire).

Lovable prompt: in "Confirm these once" and the onboarding foundation step, show `standing:unlisted_employers` (now
first) with the generic StandingItemEditor as a list input (employers not on the resume, or "none", or "unsure"; saved
with `setStanding`, key `unlisted_employers`), with its label as the confirmation text. Change nothing else.

## cert/qz3, second push: answered once applies everywhere; educated guesses; no stalling while away

| # | Item | Status | Evidence |
|---|---|---|---|
| H4 | Every pass re-reads every waiting question against the CURRENT record | as built: resolvePass reads every parked posting and readRecord the whole record each run (button, save, clock); the Answers page's ladder re-reads every waiting row in the same run | unit "no stalling while away" |
| H5 | A self-identification stated once (the person's own confirmed answer to ANY wording; the review mark and the profile's column first) answers every wording, mapped onto each form's own list ("Male"/"Man"/"M"; a decline onto "I don't wish to answer"/"Prefer not to say"); disagreeing or assumed answers: no choice | done (isolated) | `selfid.mjs selfIdPrefs(profile, marks, answers)`, `SAME` (M/F); `resolveall.mjs` readRecord, fillFor, the decline line by selfid's own reader, the verifier (the form's own decline line); apply.mjs (QZERO's one-line hunk: SELF.prefs reads the person's own answers); unit "selfid"; accuracy +6 (3 wordings x stated / declined) |
| H6 | Educated-guess sweep | exists and runs in the same resolve run before the pass: apply.mjs refreshAnswers (the Answers page) climbs the applier's ladder (rules, record, assumed answers marked provenance "assumed", the free model's list pick, non-protected only, a reply that must be a line of the form's list); the pass then settles from them. Its reach on the benchmark as production stands: 29 open non-protected list wordings on 48 postings (a ceiling: a model's pick cannot be judged in isolation); protected never | `loadtest/heldout/factaudit.mjs`; production rc5 "items by way {list pick: 32}", every open item on 3 postings |
| H7 | No stalling while away | the clock starts the whole pass every 6 h (watch.yml answers.yml|6|pass=true), a round holds it back 6 h at most (watch.yml, answers.yml), the Answers page sweep then the release run with no panel | unit "no stalling while away" (workflow text and resolveall.mjs pass: keep, release, foundation) |

Local: unit 1582/1582; accuracy 195 cases, 0 wrong, pass and applier agree on 195; parity 48/48; held-out 200/200;
defects 0/25; benchmark 44/145, 0 wrong; e2e answerpersist 10/10; vitest 165/165.
