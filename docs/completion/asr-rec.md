# Operation Assurance: agent REC (answer engine, recognition) tracker

Branch `asr/rec` (from main 3332970). Times UTC, 2 to 3 Dec 2026. Everything below is built and tested in isolation
(unit, held-out runners, the production-derived benchmark on masked wordings, checks.yml on this branch). Nothing here
is on main or proven in production.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Prior-employment wordings read by pattern | by verb, role, employer reference and trailing instruction, never by exact string; "never" classes stay the person's; odd lines development, even lines held-out; No only under the confirmed statement and never where the resume may name the employer | see increments below | `priorfamily.mjs`, `answerpath.mjs deducePriorFamily`; unit "prior employment, by pattern", "what stays the person's", "the answer"; `accuracy.mjs` (10 new held-out cases) |
| 1b | A label that says its question again is one question | the validation message, the accessible name with words left out, a placeholder, a copy cut short; never where the copy brings a word of its own or drops a negation | done | `labelagain.mjs onceAsked`, at the engine's entry (`resolveall.mjs resolveLayers`, `contractOf`) and in the family reader; unit "label said again", "the engine, on a label said again" |
| 2 | One-off and compound wordings classified and automated where the record holds them | counts per class; record and standing answers from the record; prose grounded; compound split | classified (expected-2026-12-02.tsv); automation: see increments | `loadtest/heldout/production/expected-2026-12-02.tsv` |
| 3 | Production-derived benchmark, permanent | "share of production wordings settled", wrong 0 required, a unit check | done | `loadtest/heldout/production.mjs`; unit "production wordings (loadtest/heldout/production)"; loads neither apply.mjs nor the browser library |
| 4 | Remaining applier-only rules into the engine or deleted | parity 48 of 48, accuracy 0 wrong | see increments | |
| 5 | Read-back layer: engine answers but the box stays empty, or not answered | list of label shapes for EXE, or mine | see increments | |

## Increment 1 (recognition of prior employment, labels said again, the benchmark)

Baseline (main 3332970) -> after, isolated:

- Production wordings benchmark (145 masked wordings on 308 postings): settled 6 of 145 (4.1%), 37 of 308 postings (12%)
  -> **40 of 145 (27.6%), 106 of 308 postings (34.4%)**; wrong 0 before and after. 37 wordings are masked or cut beyond judging.
  - development (odd lines): 5 of 73 -> 23 of 73 wordings; 36 -> 64 of 161 postings; wrong 0.
  - held-out (even lines): 1 of 72 -> 17 of 72 wordings; 1 -> 42 of 147 postings; wrong 0.
  - as production stands (the owner has confirmed sponsorship only): 0 -> **20 wordings on 36 postings**, all of them
    sponsorship questions whose label said the question twice and was weighed as two conditions.
- zeroblockers: resolved 21 of 53, correct 21, wrong 0 (unchanged). accuracy: 63 cases, pass 23 / applier 21 correct, 0 wrong
  -> 73 cases, pass 28 / applier 26 correct, 0 wrong, agree 73 of 73. parity 48 of 48 (unchanged). heldout 200 of 200.
  defects 0 of 25. unit 1365 -> 1371, all pass (also with GITHUB_ACTIONS=true).

What changed, by pattern:

- `labelagain.mjs` (new): the one question of a label that repeats it. Never applied where the tail has a word the question
  lacks, where the copy drops "not / no / never / without / unless / except", or where fewer than three words repeat.
- `priorfamily.mjs`: sentences after the question are read by what they do (go on to the fields below; a note for current
  employees; where a list of subsidiaries is; another field; what "employed" includes or excludes). A sentence that asks
  for a date, a reason, a name or a list here leaves the question to the person, as before. The employer's other names
  (in brackets, after "this includes", after "including") are read only where written with a capital in a label that is
  not in title case, and each is looked for on the resume and the work history in every spelling before a "No"
  (`answerpath.mjs deducePriorFamily`); a "Yes" is never given from such a name. New group wordings (direct and indirect
  parents, holdings, practices, "an X brand", "any subsidiaries"). New never-words (terminated, fired, resigned, ...).
- Kept the person's: acquisitions, predecessors, legacy companies, an agency, a government, relatives, applications,
  interviews, details asked in the same field, another organisation's name alone (the existing rule of
  `loadtest/answer-path.json`), a label that lacks the employer altogether.

Can this lower sending? No new withholding: every change answers more or leaves as before; the two never-word additions
only apply to wordings the family reader did not read before.

REFIXED entry: none (new recognition; no earlier fix is touched). Production path tested: none (isolated only); the
masked wordings are production's, the person and the employer are fixtures.

CI: checks.yml **46989783631** on e4db3ab: applier, applier-node22, panel, window, fixtures all passed.

Prior employment alone (the 53 wordings, 150 postings; fixture person with every statement confirmed):

| half | wordings | settled before | settled after | expected to settle | of those settled | the person's (expected) | wrong | masked beyond judging |
|---|---|---|---|---|---|---|---|---|
| development (odd) | 27 | 2 | 10 | 6 | 6 | 8 | 0 | 13 |
| held-out (even) | 26 | 1 | 7 | 9 | 6 | 7 | 0 | 10 |

The three held-out misses are left as they are (never tuned on): an employer's short name written small in the mask, a
note for current employees between asterisks, and a note followed by a validation message cut after one word.

## Increment 2 (the remaining applier-only rules; the read-back layer; on site)

- `apply.mjs answerQuestion` holds no reading of its own any more for: citizenship's other shapes and residence in listed
  states (moved: `plainrules.mjs` calls `fromprofile.mjs` and the new `livesin.mjs`, so the pass reads them as the
  applier does), "did you graduate", government employment, a licensed physician (deleted).
- **Three defects in the deleted rules, reproduced before deletion** (differential run, 1,118 labels x 4 fixture people):
  a person living in Maryland ("Baltimore, MD" on the resume) was answered "Yes" to "Are you a licensed physician?" and
  "Do you hold a medical license?"; "Have you graduated within the last 12 months?" was "Yes" for any diploma;
  "Are you a public official?" / "involved in procurement or contract award" was "No" for anyone whose resume lacked six
  words, a city clerk included. Each is now the person's. "Did you graduate from high school?" is answered from the
  record's own words (`recordanswer.mjs`), as "Do you have a high school diploma?" already was.
- Differential (before -> after, 1,118 labels x 4 people, 1,122 answers): the only answers no longer given are those of
  the three deleted rules (18 label x person pairs); none changed; none new.
- **Can lower sending:** yes, on forms that ask those three questions of a person the old rules answered. The one-time
  answer that restores each: the person's own answer to that question on the Answers page (kept by wording).
- parity 48 of 48. accuracy 78 cases, pass 30 / applier 28 correct, 0 wrong, agree 78 of 78. unit 1375.
- On site by pattern (`plainrules.mjs`): "willing to work in that / this location" is the posting's own place (5 postings).
- Benchmark after increment 2: **41 of 145 wordings (28.3%), 111 of 308 postings (36%)**; as production stands 21 wordings
  on **41 postings**; wrong 0.
- Read-back layer (item 5): it is the stops whose note kept only the start of the wording with no whole writing on
  record (`backlogclass.mjs layerOf`: "faulty parsing / cut short"). Neither "answered, box left empty" nor "not
  answered": **not readable**. The audit now prints the cut starts masked (a fourth wording class, up to 80 lines) and two
  count lines (what each start asks; the length kept), so the next audit run says which cap made each.

## Classification of the 60 one-off and 32 compound wordings (item 2)

| class | wordings | postings | automated |
|---|---|---|---|
| a label that says its question again (sponsorship 20, citizenship 1) | 21 | 39 | 21, from the confirmed fact (20 of them with what the owner has confirmed today) |
| prior employment filed as one-off or compound | 12 | 28 | 2 settled; 5 masked beyond judging; 5 the person's (details asked, legacy, only now) |
| personal fact (applied or interviewed before, a relationship, a licence, a certification, a facility, a background check, a self-assessment, self-identification) | 16 | 26 | 0 (the person's) |
| professional yes or no ("do you have experience with ...") | 13 | 16 | read once now (9 of the 13 were a label said twice); a Yes where the resume names what is asked was already the engine's (the option rules, with the form's Yes / No list), never a No from absence: none for the fixture, whose resume names none |
| record-answerable by calculation ("how many years of ...") | 9 | 9 | read once now (each was a label said twice); answered where the dated roles match, none for the fixture |
| standing preference (work at the posting's location; hours a week; reliable transportation) | 4 | 8 | 1 (5 postings); the others wait on the person's standing answer |
| not a question (a notice, a heading) / employer-specific | 6 | 13 | 0 |
| label defect: the employer is missing from the label | 3 | 11 | 0 (EXE) |
| work authorization joined to identity, or written about status | 4 | 4 | 0 (never guessed) |
| several real conditions (commute and relocation, travel and residence) | 2 | 2 | 0 |
| masked beyond judging, an acknowledgement cut short, a field with its list unknown | 5 | 8 | 0 |

Professional written: none among these wordings (the one written question is about work authorization: the person's).

## Increment 3 (production round 46983934974: a confirmed sponsorship fact not entered; an "assumed" experience answer)

**Sponsorship.** Six Workday lists logged "wanted null" and twenty Greenhouse forms left the list empty for a person
whose round held only three facts (over 18, background check, relocation): sponsorship was neither held nor on file.

- Replicated on main with the applier's own chain: with the column filled and the review's mark, all six production
  wordings are answered "No"; with the mark and an EMPTY column, none is. The column's default was withdrawn (migration
  20261203120500 sets an unconfirmed value to NULL) and a confirmation "at the value on file" writes the mark without
  the column (`src/lib/review.server.ts saveFact`, `same`). Fix, engine side: `factgate.mjs confirmedBlankFacts`: the
  person's own confirmed mark (Yes or No) is the fact where the column is empty, read by the round (`apply.mjs`, before
  anything is held) and by the pass (`resolveall.mjs readRecord`). Never over a value on file, never one fact from another.
  **Not verified against production data** (I cannot read it): request below.
- Greenhouse: the label is "<question>? question_<id> <question, thinned>?". With the fact on file the engine still
  answered nothing (replicated). Fix: `labelagain.mjs` drops the control's own id between the copies.
- Polarity rules untouched. Accuracy set: 8 production wordings added (6 answered "No" with the fact, 2 without it the
  person's): 88 cases, pass 37 / applier 35 correct, 0 wrong.

**"Assumed".** `apply.mjs evidenceOption` took the line of a list of which HALF the words occurred anywhere in the resume,
as parts of words ("direct" in "Director"); its sibling took "None of the above" where the resume used none of a list's
words; `rangeOption` took the smallest line of any list of sizes; one checkbox rule ticked "None of the above" for
everybody; `lastResort` read a licence or "experience with X" from words scattered over the resume.

- New `resumeclaims.mjs`: a claim is answered only where ONE line of the resume states it (its words whole, in order,
  together); two lines of a list stated, or none: the person's. Never "None" from silence, never the smallest size.
  Every caller goes through it (`evidenceOption`, `rangeOption`, `lastResort`, `defaultYesNo`); the blind "None of the
  above" tick now needs the person's own saved answer; a known answer is matched to an option by whole words ("male"
  no longer matches "female"). No log line or path says "assumed" any more (unit: "no assumed answer reaches a form").
- **Can lower sending:** yes. Forms whose list questions were answered by those rules now wait for the person; the
  one-time answer is their own answer to that question on the Answers page.
- Edits in `apply.mjs` outside my three functions (the coordinator's instruction; each marked "asr/rec"): `evidenceOption`,
  `rangeOption`, their two callers' arguments, the "None of the above" tick, the option match by whole words, and the
  round's read of the marks before `heldFacts`.

## Increment 4 (previous employers' addresses, researched and verified)

Why nothing was ever resolved (root causes, from production logs and a live read of the public record):

1. The step "Previous employers' addresses (before the round)" **timed out after 8 minutes in 3 of 3 rounds read**
   (46967830859, 46983934974, 46985825678) and printed nothing: every employer's site read in turn, then a 200-second
   Overture read, per person, and nothing saved until the end.
2. Overture now writes a region as "US-NJ"; `employerplaces.py` kept only "NJ": **every place it read was dropped**.
3. A place only the public record knew was offered, never resolved, although the record carries the place's own page.
4. An employer missing from the catalogue had no site at all.
5. A role once stored as "asked" was never looked at again.

Built (`employerresearch.mjs` new, `employerprep.mjs prepare`, `employerplaces.py`, `employerhistory.mjs`):

- public records first (region normalised; "St" / "Saint", a trailing "Pharmacy"), then each place in the role's own town
  checked against its OWN page (structured data, the page's text, or a script-drawn page's data), tracking taken off the
  address, never a social network's or a hiring system's page; where the page is gone, its archived copy;
- resolved only where the page shows the same street in that town (source "employer_site", reason "researched <date>:
  <page> shows this street in <town> ..."), or, for a role that has ended whose page is gone for certain, from the one
  public record in that town (source "business_record"); several branches in one town, a page that refuses, a job still
  held, another town: the person is asked, with the candidates offered;
- within a time budget (100 seconds a person by default), saved as each role is settled; an "asked" row is updated only
  while it is still "asked"; a confirmed or declined row and a remote role are never touched;
- status stays "resolved" (never "confirmed": only the person confirms); the verification date, the page and what it
  shows are kept in `reason` (no migration: the table has no column for them; an additive migration is the follow-up);
- the pass settles a previous employer's address box from these rows on Paylocity, where the applier types the block
  (selftest "paylocity: work history"); on other systems the applier does not type these blocks yet (EXE).

Measured:

- **Live, local, 2 Dec 2026 (Overture 2026-11-18.0, read through `employerplaces.py` in 22 seconds):** for the owner's
  three roles, from the employer's name, town and state alone: found in the role's town 3 of 3, exactly one record there
  3 of 3, the expected street 3 of 3, each with its own page. Before: 0 of 3 (the read dropped every row, and the step
  never finished).
- **Verification against the three live pages could not be run here**: this machine's network reaches Overture and
  nothing else (the employers' sites and the Internet Archive are refused by the proxy). With the network closed all
  three are "asked", which is the rule working. The unit fixtures are fictional employers in the shapes of the live
  records; the owner's employers and towns are deliberately in no file of this public repository.
- Production wordings benchmark: unchanged by this increment (41 of 145 wordings, 111 of 308 postings; wrong 0).

## Increment 5 (relatives) and 6 (layers)

- `affiliations.mjs` + the standing answer `relative_employers` (text, 400 characters; **no migration**: the existing
  `standing_answers` column): a list of employers, "none", "unsure", or a list with either. A relatives question about
  an employer: on the list "Yes"; not on it "No" only under "none"; "unsure" the person's, never a "Yes". With no
  list the older statement stands as before. `src/lib/standing.ts` carries the key (one member, one label, the length).
- `asklayer.mjs`: each item the pass leaves open says its layer (yours, researchable, recognition, form execution,
  external); `resolve_passes.remaining[].layer` and `detail.byLayer` keep it (no migration: the JSON columns);
  `src/lib/resolveall.server.ts` passes `layer` on (a pass kept before reads "yours").

## Findings for the coordinator

- **Label defects (EXE, read-back or label extraction):** in 11+ postings the stored label lacks the employer's name where
  a name must stand ("have you previously been employed by", "worked for or its affiliated practices", "worked for inc. or
  any of its subsidiaries", "employed by or one of our subsidiaries"): the name sits in a child element or a template
  variable the label read drops. The engine leaves these to the person on purpose (whose name is missing cannot be known).
- **Stored labels are cut short** (some at about 90 characters, mid-word): the pass reads the cut label, the applier the
  whole one. A cut label is never read as whole.
- **A refused screen's labels are still cut at 90 characters, silently** (`apply.mjs` near line 6920: `errs.push({ label:
  String(label).slice(0, 90), ...`), then written into a note that says "each item named whole" (`stopwords.mjs
  refusedNote`). Wordings in the production file end mid-word at 88 to 93 characters ("...or any of our s", "...or in
  th"). Fix for EXE: keep the label whole there (`wholeItem(refusedLabel(label))`), or cut it visibly with "…".
- **Label shapes the applier stores that are not the question** (all read as one question by the engine now, except the
  first): the employer's name missing; the question followed by "The field <question> is required"; the question
  followed by its accessible name with the emphasised words left out; a select's placeholder ("* Select.."); machine
  names ("question_123 input_question_123").

## Production slot request

`audit.yml`, ref `main` (after this branch is merged), step `node forusers.mjs backlogclass.mjs`. Read-only (profile,
jobs needs_help, answers, experience, review_marks, search_config); a few minutes; writes nothing. Send back the lines
`backlog layers`, `backlog read-back ...` (2 lines), `backlog wordings: cut short ...` and its `backlog wording [cut short
...]` lines (at most 80), and the three existing wording classes again (to measure this branch on production).

## CI on this branch

| run | commit | result |
|---|---|---|
| 46989783631 | e4db3ab (increment 1) | passed, all jobs |
| 46993313174 | f4d8d34 (increment 2) | passed, all jobs |
| 46996665808 | 344fc39 (review fixes) | passed, all jobs |
| 47000351220 | 682ebf7 (increments 3 and 4, on main cd998b2) | **failed in fixtures**: two selftest cases on one fixture form whose two lists were answered by the assumed rules (the smallest line of "accounts in your most recent book"; "Vendor scheduling" from two parts of a resume line). Every other job passed. |
| 47002974177 | 37b50ad | same two cases expected to fail (dispatched before the fixture was changed) |
| (next) | the head of this branch | the fixture form now asks what one line of the fixture resume states (`selftest.mjs`, one marked hunk in EXE's file); both cases pass locally |

## Lovable prompts (UI only; no new server functions, no schema changes)

**Relatives (Review page).**

> On `src/routes/_authenticated/review.tsx`, in the "Answer once" section, show one card titled "Relatives and household
> members at employers" in place of the Yes / No item whose `key` is `statement:relatives`. Data: call the existing
> `getStanding()` from `@/lib/resolveall.functions` and take the question whose `key` is `relative_employers`.
> Inputs: (1) a multi-line text box, optional, labelled "Employers where a relative or a member of your household works,
> one per line"; (2) one required choice, nothing pre-selected: "None that I know of (apart from any I listed)" or
> "Not sure". Build one text from them: no employers and "None" -> `none`; no employers and "Not sure" -> `unsure`;
> employers and "None" -> `none other: A; B; C`; employers and "Not sure" -> `unsure other: A; B; C` (each name trimmed,
> joined with "; "; if the text is longer than 400 characters, say so and do not save). Save it with the existing
> `setStanding({ data: { answers: { relative_employers: text } } })`, then call `getStanding()` and `listReview()` again.
> Caption: "Asked once. An employer on your list is answered Yes. Another employer is answered No only if you chose
> None that I know of. Not sure means each employer's own question comes to you." When `relative_employers` already has
> a `value`, show it read back (the names as a list, and which of the two choices) with an "Edit" link, and hide the
> `statement:relatives` item; never call `saveReview` for `statement:relatives` from this card. If the standing list
> elsewhere on the page shows `relative_employers` as a plain text box, leave it out there. No "Yes" is ever
> pre-selected and nothing is saved until the person presses Save.

**Whose turn it is (Review page, the list of what the last pass left open).**

> On `src/routes/_authenticated/review.tsx`, where the items of `getResolveStatus()` (from
> `@/lib/resolveall.functions`) are listed (`last.remaining`), group them by each item's `layer` (a string, one of
> `yours`, `researchable`, `recognition`, `form execution`, `external`; treat anything else as `yours`), in that order,
> each group with its count, and stop describing the whole list as questions for the person. Headings and one line
> each: `yours` -> "Yours to answer" / "Only you can say these. Each is asked once."; `researchable` -> "We are looking
> these up" / "For example a previous employer's address. Nothing to do unless we ask you to choose."; `recognition` ->
> "We could not read these" / "The form's wording was not understood. We are working on it; you may answer one if you
> wish."; `form execution` -> "Answered, but the form did not take it" / "Your answer is on file. The next attempt
> tries again."; `external` -> "Waiting on something else" / "For example the daily allowance of the writing model."
> Only the `yours` group shows answer inputs and counts toward "answers would release them"; the other groups show the
> item's `label` and "on {postings} applications" with no input (for `recognition`, an optional "Answer it anyway" link
> that opens the same input as a `yours` item). The summary line becomes "{n} yours, {m} ours" where ours is the sum of
> the other four groups. No new server functions, no schema changes.

## Production requests (all read-only unless said)

1. `audit.yml` on `main` after merge (as above): the backlog layers, the read-back lines and the four wording classes.
2. One read of the owner's rows, counts and booleans only: whether `profile.needs_sponsorship` is empty; whether
   `review_marks` holds `fact:needs_sponsorship` confirmed and with which of Yes / No; how many `answers` rows with
   provenance "person" map to that fact. This confirms or refutes the cause in increment 3.
3. One `apply.yml` round on `main` after merge (writes, as every round): the step "Previous employers' addresses" must
   end within its 8 minutes and print `employer history: public records release ...` and
   `employer history: {"roles":..,"resolved":..,"asked":..,"shown":..,"archived":..}`. Expected for the owner: 3 roles
   researched; resolved 2 or 3 (the closed store depends on what its old page answers), asked the rest.

## Continuation

1. Professional yes or no (13 wordings): nothing to add. Checked: with the label read once, the existing option rule
   answers "Do you have experience working with <tool>?" Yes where the resume names the tool, and leaves it otherwise.
2. The employer's short name in a question ("O&M" for a longer posting name): `employerfamily.mjs` aliases, then the
   family reader takes it through `sameFirm`.
3. Stems cut short: once the audit prints them, extend `answerpath.mjs stemPlan` only for starts that can end one way.
