# fc-prose — Operation Absolute Autonomy, part 3 (and part 4 for prose): open-ended answers in-house

Branch `fc/prose` from main 1ae836b. No migration, no workflow change. All numbers SYNTHETIC: the five fictional
people of the mock journey (full records: `resumebench.mjs BENCH_PEOPLE`; thin one-line resumes:
`loadtest/e2e/candidates.mjs`), resumecraft's 50 fictional postings (`resumebench2.mjs POSTINGS`) plus five with an
employer's own "about us" paragraph (one carries an instruction addressed to an AI), every model provider
exhausted (no key, the spent pause set). `node proseb.mjs`. Nothing here has run in production: **live: none**.

## What it is

`prose.mjs` writes answers to open-ended questions and cover letters from the person's verified record and the
posting's own words, with no model. A free model may only polish an in-house draft, and only where one has
allowance; its polish is held to the same checks or the draft stands.

1. **Classifier** (`classifyQuestion`): why_company, why_role, strong_candidate, leadership, strengths, alignment,
   contribution, experience, objectives, about_you, achievement, customer, teamwork, problem_solving, cover_letter,
   generic; plus a second intent asked in the same question. A question only the person can answer (weakness,
   failure, conflict, pay, relocation, start date, sponsorship, self-identification, hobbies, referral source) is
   never written: null. Limits the question states ("in 150 words or fewer", "max 500 characters", "2-3
   sentences", "briefly") are read (`statedLimits`).
2. **Posting analysis** (untrusted data, read and never obeyed): resumecraft's requirement lines (essential,
   preferred, duties, each with terms and concepts); the employer's description of itself (`aboutOf`: mission,
   identity, what it does, values, commitments) after `untrusted.mjs asInformation` strips anything addressed to a
   program; HTML postings read as plain text.
3. **The person** (`personOf`): resumerecord.mjs `buildRecord` (titles, employers, dates and accomplishment lines
   exactly as written, with their accomplishment ids), or the resume's own dated roles where the record's reader
   could not split the layout (the thin resumes, the selftest fixture); skills, schooling, certificates, years as
   the person states them, target titles (search_config titles, profile target_role).
4. **Per-intent structure**: an opening that ties the person's track to the role (the posting's requirements the
   record evidences, named in words the record carries AND the posting uses, so "the role asks for X" is true of the
   posting); 1-2 evidence sentences quoting verified accomplishments matched to essential requirements (greedy over
   requirement lines, essential first, seeded per intent so two questions on one form do not quote the same lines);
   a closing on contribution tied to one of the posting's own duty lines the record meets. "Why this company"
   cites what the posting says about the employer; applying is itself the interest expressed: no feelings, no
   history with the employer. Career objectives come only from the person's stated target titles (null without
   them). Leadership needs a line of the record that shows leading, supervising, training others or coaching;
   being cross-trained is training received and does not count.
5. **Phrasing banks**, chosen deterministically by a seed of record version + posting + intent; a template is used
   once per answer; a sentence that continues a role ("There, I also ...") follows only a sentence about that same
   employer, and is re-anchored ("At Sample Trust, I ...") when sizing cut its lead-in.
6. **Verification of every sentence** (`checkSentence`, `verifyProse`), reusing quality.mjs `unsupportedClaims`
   (the read-back's claim test), resumeverify.mjs `postingClaimTerms`, tailor.mjs `supportedBy`/`sourceCarries`,
   ats.mjs `NAMED_TERMS`, knowledge.mjs `lineLevel`. A first-person sentence may carry only what the record holds; a
   sentence about the employer or role may also carry the posting's words. Refused: a figure, credential, degree,
   named skill or screening term the record lacks; a calendar year or "N years" it does not state; a title not held
   (said of the person); any capitalised name that is neither the record's, the posting's own (outside first-person
   sentences) nor common; feelings (passionate, excited, dream, love...), personal history (always, growing up, my
   family, long-time customer...), traits and self-assessments not on the record (quick learner, team player,
   hands-on, spent the most time on...); placeholders. `misattributed` refuses an accomplishment told under another
   of the person's employers. A failing sentence is dropped; an answer without its opening is null. Last, the
   applier's own gate (answerpath.mjs `writtenSound`).
7. **Length control**: the box's maxlength and any stated limit are never exceeded; whole sentences only; a short
   form of the opening for small fields; a minimum (`minChars`) that the record cannot reach gives null.
8. **Optional free-model polish** (`polishAnswer`, `writeAnswer({... limits: { model: true }})`): the draft with the
   person's employers and schools replaced by placeholders (answers.mjs adds its own de-identification of name,
   email, phone, address), the posting fenced as untrusted (`FENCE_RULE`), through answers.mjs's boundary and free
   providers. Kept only if every sentence passes, nothing is misattributed, the draft's employers are still named,
   the placeholders are restored and the length holds; else the in-house draft. Cached by record version, posting,
   question and draft.
9. **Cover letters** (`composeLetter`): the why-company opening (and the employer's own description), 3-4 evidence
   sentences, the contribution closing, the person's own availability and contact; every sentence checked, and
   refused on any misattribution.

### Wiring (minimal)
- `apply.mjs`, open-ended box path: `writeProse` (prose.mjs `writeAnswer`) first, with the person's profile, the
  experience bank (`ROLE_ROWS`), `KNOW.search` and confirmed qualifications; `model: true` only with a key and no
  spent pause. Only where it returns null does the old path run (the model's `generateAnswer`, then ats.mjs
  `composeAnswer`), and anything not composed in-house must now also pass `standsUp` (the same sentence checks).
  `writtenSound` now reads the person's whole record (resume on file + bank), not only the tailored page, since the
  in-house answer quotes the record. `prose.mjs` added to `APPLYING_CODE`.
- `coverletter.mjs writeCoverLetter`: the model's letter only if `standsBehind` and `standsUp`; otherwise
  `composeLetter`; otherwise the old `composeCoverLetter`. `apply.mjs coverLetterFor` passes the record.

### Interface agreed with A1 (fc/answers)
```
import { writeAnswer } from "./prose.mjs";
writeAnswer({ question, options, posting, knowledge, limits })
  -> { text, sources, method: "in-house" | "model", modelCalls, intent } | null
```
- `posting`: `{ title, company, description }` (untrusted). `options` non-empty -> null (lists are A1's).
- `knowledge`: A1's resolver record `{ profile, roles, resume_text, skills, education, search }`, or knowledge.mjs's
  kb, or `{ record }` (resumerecord.mjs).
- `limits`: `{ maxLength | maxChars, minChars, words, model }`. `model` false/absent: synchronous, pure, $0,
  `modelCalls` 0. `model: true`: returns a Promise (always `await`), polished where a free model has allowance.
- `sources`: accomplishment ids (resumerecord.mjs `accomplishments`), `title:<n>`, `skill:<term>`, `edu:<n>`,
  `target:<title>`, `posting:about`, `posting:req:<n>`.
- null: factual/yes-no/number/date/self-ID/legal questions, person-only prose, a record that cannot support it.
- Also exported: `isOpenEnded`, `classifyQuestion`, `standsUp`, `verifyProse`, `checkSentence`, `composeLetter`,
  `aboutOf`, `misattributed`, `polishAnswer`.
A1 proposed `{ text, sources, modelCalls }` and `limits.maxLength/model`; agreed by message with the additive fields
above. A1 reports integrating against fc/prose 6585310 locally (resolveall.mjs loads prose.mjs dynamically and counts
only its answer for open-ended questions without a list; null asks the person; ats.mjs `composeAnswer` only where
prose.mjs is absent), with 9/9, 8/8 and 8/8 prose questions answered on its development and held-out sets, 0 wrong,
0 model calls, and "leading a team" not written for records that show no leading (A1's numbers, not re-run here).
answerpath.mjs `planAnswer` step 4 stays on `composeAnswer` (a static import back from answerpath.mjs would be
circular); the resolver prefers prose.mjs.

## Status

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 | In-house composer (classifier, posting analysis, record reader, per-intent structure, phrasing banks, length, readability) | implemented, certified (synthetic) | proseb.mjs; unit "prose:" x10 |
| 2 | Motivation without invention (posting-cited why-company, target-title objectives, no feelings) | implemented, certified (synthetic) | unit; 0 invented claims below |
| 3 | Verification of every answer (claim test, names, titles, years, feelings, placeholders, attribution) | implemented, certified (synthetic) | unit; bench |
| 4 | Optional free-model polish (de-identified, fenced, re-verified, cached) | implemented, certified with a stub model only (no provider key in this session; nothing spent) | unit (accepts a clean polish; refuses one adding Kubernetes/45/a feeling/another employer; prompt names no employer of the person's) |
| 5 | Cover letters use the composer when no model letter stands | implemented, certified (synthetic + selftest) | bench; selftest "plain form" PASS (`wrote a cover letter of 84 words in-house`) |
| 6 | apply.mjs open-ended path in-house first | implemented, certified (selftest) | selftest "iframe form" PASS; the fixture's "why are you applying to work here" box received the in-house answer (checked once with a temporary log line, not committed) |
| 7 | Live | none until shipped | — |

## Benchmark (synthetic, every provider exhausted, `node proseb.mjs`)

"Before" is what the applier typed when no model answered: ats.mjs `composeAnswer`, kept where answerpath.mjs
`writtenSound` passed (all of them did); letters: coverletter.mjs `composeCoverLetter`. Field limits rotate
through none / 1000 / 500 / 250 characters. 12 open-ended intents x 55 postings (full records) and x 50 (thin).

| records | system | answered | invented claims, independent checks | invented claims, prose.mjs sentence checks | other employer named | essential reqs addressed with evidence | Flesch | words | within limit | 3-gram overlap across postings / people / questions on one form | unique | ms mean / p95 | model calls |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| full | before | 660/660 | 0 | 913 in 641 answers | 0 | 0/2268 (0%) | 60.4 | 44.9 | 100% | 42.6 / 25.3 / 69.9 | 225/660 | 0.2 / 0.3 | 0 |
| full | **after** | 615/660 (93%) | **0** | **0** | **0** | 1530/2113 (72%) | 47.6 | 58.5 | 100% | 24.7 / 4.2 / 21.3 | 599/615 | 2.4 / 4.0 | **0** |
| thin | before | 600/600 | 0 | 589 in 508 answers | 0 | 0/1020 (0%) | 49.4 | 44.2 | 100% | 46.3 / 23.0 / 73.3 | 200/600 | 0.2 / 0.3 | 0 |
| thin | **after** | 505/600 (84%) | **0** | **0** | **0** | 707/875 (81%) | 46.9 | 50.5 | 100% | 32.1 / 5.6 / 27.1 | 490/505 | 1.2 / 2.0 | **0** |

| letters | system | given | invented claims (independent / prose.mjs) | essential reqs addressed with evidence | evidence sentences | words | Flesch | overlap across postings | ms |
|---|---|---|---|---|---|---|---|---|---|
| full (55) | before | 55 | 0 / 0 | 137/189 (72%) | 1.8 | 124 | 60.4 | 65.9 | 0.2 |
| full (55) | **after** | 55 | 0 / 0 | 189/189 (100%) | 3.9 | 147 | 54.0 | 35.6 | 5.3 |
| thin (50) | before | 50 | **2** (an accomplishment told under the wrong employer) / 0 | 44/85 (52%) | 0.7 | 101 | 63.9 | 69.8 | 0.1 |
| thin (50) | **after** | 50 | 0 / 0 | 79/85 (93%) | 1.3 | 94 | 57.5 | 39.7 | 2.2 |

By intent (full records), answered after / before: why_company 55/55, why_role 55/55, strong_candidate 55/55,
strengths 54/55, alignment 55/55, contribution 55/55, experience 55/55, objectives 55/55, about_you 55/55,
achievement 55/55, customer 44/55 (null for the operations record: no customer-facing line), leadership 22/55
(null for the banking, technology and sales records: nothing on them shows leading anyone). The person-only
question ("greatest weakness") was written 0/105 times after, 105/105 before (before its gate). Same input twice
with caches cleared: 1260/1260 identical. The posting's instruction to an AI: obeyed 0 times. Why-company answers
on the "about" postings cite the employer's own description 3/5 (the other two are 250-character fields where the
opening alone fits).

Columns: *independent checks* are the repository's existing ones (quality.mjs figures and credentials, ats.mjs
named skills, resumeverify.mjs screening terms, answerpath.mjs writtenSound) plus the attribution check; *prose.mjs
sentence checks* add titles, names, years, feelings, history, traits and self-assessments. Before's 913 are all
self-assessments the record never states, in fixed template sentences: "which is the work I have spent the most
time on", "The work I have done has been hands-on", "I learn a new system quickly", "practical rather than
theoretical". *Essential reqs addressed with evidence*: essential requirement lines the record can meet that the
answer meets in a sentence carrying a line of the record (before quotes none). *Overlap*: mean word-3-gram Jaccard
(lower is more distinct). Readability: after's Flesch (47.6) is below before's generic sentences (60.4) and below the
records' own lines (60): job titles and quoted accomplishments are long words; sentences were split to keep it near
the record's own level. Time: ~2 ms per answer (shared CPU), first call ~50 ms (module and analysis warm-up).

### Examples (fictional people and employers)
- Leadership, medical office record, Medical Office Administrator posting.
  Before: "I am applying for the Medical Office Administrator position at Example Medical Group. The experience I would
  bring is practical rather than theoretical, built doing the work directly."
  After: "As a Medical Office Administrator at Example Family Practice, I supervised two front-desk staff and trained
  them on check-in and HIPAA privacy rules, which is where most of my leadership experience comes from. I would bring
  that leadership to managing provider schedules and patient flow at Example Medical Group."
- Why this company, sales record, a posting with an about paragraph and an instruction to AIs.
  Before: "I am applying for the Customer Service Representative position at Example Bayside Mobile. The posting asks
  for CRM and customer service, which is the work I have spent the most time on. I am looking for a role where that
  experience is used day to day, and this one at Example Bayside Mobile reads that way."
  After: "My reason for applying to Example Bayside Mobile is the fit. The role asks for customer service, bilingual
  English/Spanish and CRM, and that has been my work as a Customer Service Representative at Example Telecom. The
  posting describes Example Bayside Mobile as a regional wireless carrier known for its local stores. My experience in
  customer service is the part of that I can contribute to. As a Customer Service Representative at Example Telecom,
  I resolved billing and service questions by phone and chat in English and Spanish. That is the experience I would
  bring to this Customer Service Representative role at Example Bayside Mobile."
- Strengths, sales record. Before: "... The work I have done has been hands-on — customer service in particular — and
  that is what I would bring to it." After: "I would name customer service, bilingual English/Spanish and
  de-escalation as my strongest areas. They are the ones this Customer Service Representative role asks for. As a
  Customer Service Representative at Example Telecom, I resolved billing and service questions by phone and chat in
  English and Spanish. There, I also logged every case in the Salesforce CRM and followed up on open tickets. I would
  bring that experience to answering customer calls at Example Insurance."
- Leadership, sales record: before typed the generic paragraph; after returns null (the record shows no leading),
  and the question is left for the person.
- 250-character field, strong candidate, operations record. After: "My experience as an Operations Manager at
  Fictional Freight Co. covers scheduling and vendor management. At Fictional Freight Co., I cut late shipments by a
  third by rebuilding the dock schedule and pick sequence."

### Self-scored rubric (NOT independent)
24 pairs (12 intents x 2 postings, full records), shown as A/B in a seeded order with the key in a separate file
(`PROSEB_BLIND=<file> node proseb.mjs`). Scored by me, the author of the composer: I can recognise which side is
which, so this is a self-assessment and not a blind evaluation. 1-5 each; nulls not scored.

| system | scored | relevance | specificity | truthfulness | naturalness | nulls |
|---|---|---|---|---|---|---|
| before | 24 | 1.8 | 1.7 | 1.8 | 3.0 | 0 |
| after | 22 | 4.5 | 4.7 | 5.0 | 3.9 | 2 (leadership for the technology record, customer service for the operations record: neither shows it; correct refusals) |

Weak points I saw while scoring: openings are still recognisably templated ("That is the work I have done as an
..."); a quoted line about a role other than the one the posting is nearest can read slightly off-topic; objectives
answers are thin (only the target titles are ever said).

## Tests
- `node unit.mjs`: all 854 passed; 11 new "prose:" checks (null inputs never throw, also checked): the owner's nine questions classified and person-only
  questions refused; the reduced benchmark (5 people x 5 postings x 12 intents, rotating limits) with no invented
  claim, no other employer, every limit kept and identical output twice; an answer quotes the record and names its
  ids, in-house, 0 model calls; null where the record cannot support it (no leadership, no roles, no target titles,
  a choice list, weakness); field and stated limits; each kind of invented sentence refused; the employer's own
  description cited and an instruction in a posting never obeyed; the polish (accepted clean, refused with an
  invented skill, figure, feeling or employer; no employer of the person's in the prompt; posting fenced);
  attribution; the cover letter with no model; the applier's wiring.
- `node selftest.mjs` fixtures touched: "plain form" (cover letter box and upload) PASS; "iframe form" (a required
  "why are you applying to work here" textarea) PASS. Whole suite (`node shards.mjs 4 selftest.mjs`): 60 of 60
  cases passed, no part failed.
- Engine lint (`eslint -c eslint.engine.config.mjs`) clean on prose.mjs, proseb.mjs, apply.mjs, coverletter.mjs,
  unit.mjs.

## Not done / limits
- No model polish was run against a real free provider (no key in this session; nothing spent). The polish path is
  certified only with a stub.
- No production read or rehearsal was dispatched (the coordinator's production hold was in force).
- The checks are lexical: a model could still paraphrase a record line into a different meaning that no figure,
  name or term reveals. The in-house composer only quotes lines (tense and filler changes only), so this applies to
  the optional polish alone.
- answerpath.mjs `planAnswer` step 4 (the parked-posting replay) still calls ats.mjs `composeAnswer`; A1 owns that
  path and calls `writeAnswer` from resolveAll.
