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

## Findings for the coordinator

- **Label defects (EXE, read-back or label extraction):** in 11+ postings the stored label lacks the employer's name where
  a name must stand ("have you previously been employed by", "worked for or its affiliated practices", "worked for inc. or
  any of its subsidiaries", "employed by or one of our subsidiaries"): the name sits in a child element or a template
  variable the label read drops. The engine leaves these to the person on purpose (whose name is missing cannot be known).
- **Stored labels are cut short** (some at about 90 characters, mid-word): the pass reads the cut label, the applier the
  whole one. A cut label is never read as whole.
