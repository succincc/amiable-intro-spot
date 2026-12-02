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

## Continuation

1. Professional yes or no (13 wordings): nothing to add. Checked: with the label read once, the existing option rule
   answers "Do you have experience working with <tool>?" Yes where the resume names the tool, and leaves it otherwise.
2. The employer's short name in a question ("O&M" for a longer posting name): `employerfamily.mjs` aliases, then the
   family reader takes it through `sameFirm`.
3. Stems cut short: once the audit prints them, extend `answerpath.mjs stemPlan` only for starts that can end one way.
