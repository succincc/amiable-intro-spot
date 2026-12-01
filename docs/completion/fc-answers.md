# fc-answers: Operation Absolute Autonomy, answers (agent A1), 1 Dec 2026

Branch fc/answers from main 1ae836b, with agent T's availability commit (597bae8, unchanged) and fc/int2 merged (capacity.mjs, as the coordinator asked). 1 Dec 03:00 UTC: origin/fc/relc merged (819bc54: the throughput hotfix, T's availability profile with its later fixes, M's sensitive facts unknown until confirmed and provenance.mjs; unit.mjs keeps every check block) and origin/fc/prose (dea880c: A2's writeAnswer); the integration with M's provenance is 82d083d. fc/scale was already merged (through fc/int2), so origin/fc/int2 was not merged again. Nothing here is live: the coordinator ships it.

## Architecture: one pass, the same for the button and for every round

For each question a parked posting stopped on, the first layer that settles it answers it; every answer is then checked again; what is left becomes one item per meaning for the person.

| # | Layer | Class | Where |
|---|-------|-------|-------|
| 1 | The person's own answer to the same meaning (any wording, any posting) | confirmed | answerpath.mjs planAnswer, knowledge.mjs |
| 2 | The record: years over dated jobs (overlaps merged, never counted twice), degree and level, licence in date, pay from the person's own floor, self-identification from their standing choice | confirmed / derived | knowledge.mjs |
| 3 | Confirmed availability (days, shifts, hours, weekends, overtime, travel, full or part time) | confirmed | availprofile.mjs (T's; now also yes/no lists and days by name) |
| 4 | A confirmed profile fact. Every sensitive fact (work authorization, sponsorship, citizenship, the self-identification columns) only through M's `confirmedFact` (provenance.mjs): user_confirmed or user_entered; a former default nobody confirmed is unknown and the person is asked; never inferred from a citizenship; a question about another country never from the U.S. facts | confirmed | resolveall.mjs sensitiveFacts / answeringProfile, provenance.mjs (M), answerpath.mjs, factgate.mjs |
| 5 | A statement and a completeness deduction: "have you worked for X" is No only where the person confirmed their resume lists every employer (and the larger company each belonged to) and it names X under none of its known names | derived | factgate.mjs, answerpath.mjs |
| 6 | A standing answer the person authorized once (below) | preference | standing.mjs |
| 7 | Years in a kind of role: management (a Yes from titles only, never a No), "as a <title>" (with a confirmed-complete history, 0 where no job had it) | derived | resolveall.mjs roleYears |
| 8 | A language the person's own resume says they speak (never a No from absence) | confirmed | resolveall.mjs languageAnswer |
| 9 | Negative and inverted wording ("Do you NOT require...", "less than 2 years", "would you object to..."): the question as meant, answered, then turned round; anything else stays the person's | as the answer turned | resolveall.mjs, standing.mjs |
| 10 | Two conditions in one: each settled on its own; Yes only where every part is Yes | derived / preference | resolveall.mjs |
| 11 | Open-ended prose: agent A2's in-house writer (prose.mjs, `writeAnswer`) where present; the answer path's own template otherwise, held to what the record shows (no "leading a team" without a line that shows it; never "a time you...", weakness, conflict, gaps) | generated | resolveall.mjs, prose.mjs (A2) |
| 12 | Independent verification of every answer: a line of the form's own list; a protected topic never from a preference or prose; a work-rights or citizenship answer only on the person's own answer or on every fact it rests on said by them ("authorized without sponsorship" Yes needs both); a standing answer read again; years read again; a GED line only where the record says GED; prose re-checked | (refused: the person) | resolveall.mjs verifyAnswer |
| 13 | A follow-up box the form required ("If yes, ..."): settled only where no answer on the posting is the branch it follows and one is the other; "if applicable" never | (else the person) | resolveall.mjs followUpsOf / followUpSettled |

Never: self-identification without the person's choice (see owner decision 2), citizenship, sponsorship or work authorization from anything but the person's confirmed value, clearance, disability, veteran status, criminal history, smoking, prior employment without the completeness statement, dismissal, conflict of interest or a non-compete without the person's statement. SSN and date of birth are never typed (unchanged). Employer page content is data only: questions are matched by fixed rules on a normalised key; nothing in a page can add a rule or a value.

Release: `mayRelease` (the same guards as every other offer: never `submitted_at`, `send_hold`, applied, receipted, "Submit was pressed", waiting on the model allowance, or stopped the same way twice unless re-offerable once) and, where T's `ruleheld.mjs` is present, not a posting a human-check rule would hold once queued. The update re-reads every guard in its own filter. Back in the queue, the claim's own rules still hold: the day's cap, STOP, the radius, attempts.

Where it runs:
- every round, before the claims: `answerback.mjs answerableBack` (called by apply.mjs as before) now releases through `resolvePosting` and keeps the round's result in `resolve_passes` (source `round`);
- the button: `resolveAll()` (src/lib/resolveall.functions.ts) sends the `resolve` event; answers.yml runs `node forusers.mjs resolveall.mjs pass` for each person (own rows) and writes `resolve_passes` (source `button`); the page reads it with `getResolveStatus()` until `pending` is false;
- the applier, on the live form: one hook in apply.mjs answerQuestion, right after the record and its intel wait: `applierAnswer(label, p, prefs, ROLE_ROWS)` (standing answers, negated and less-than readings, years in a role, languages), so a posting the pass released is filled as the pass read it.

No model in the pass (`model: false`); a free model only ever enhances in the applier. Counts only in every log.

### Standing preferences (standing.mjs; profile.standing_answers)

Each `{ value, at }`, authorized once by the person; a key with no entry is no answer. Keys: `drug_screen` (consent after an offer; never "can you pass", never history), `background_check` (consent after an offer; never credit, driving record, fingerprints or clearance), `reliable_transportation` (not "own vehicle"), `drivers_license` (not CDL, clean record or years), `essential_functions` (only "with or without reasonable accommodation"), `lift_pounds` (a number; "lift/carry N lbs" Yes when N is at most it, No above; never push, pull, overhead or repeatedly), `english`, `text_messages` (recruiting only, never marketing), `contact_employer`, `accuracy_attestation` (truthfulness only; never arbitration, waivers, privacy, e-signature), `how_heard` (the person's words, mapped to the list's line; a configured default of the applier gives way to it, and where it fits no line the person is asked). Work availability is T's `profile.work_availability` (decision 1: confirmed once; never "Any Day / Any Time" assumed). Relocation, earliest start, work authorization and sponsorship stay profile facts, held until confirmed (M owns work rights and their provenance).

## Production backlog audit (part 7)

Not run: the coordinator's production hold (Supabase sign-in 522, 1 Dec 02:00 UTC; production recovered 02:57 UTC, but the hold stays for every development agent until the coordinator grants a slot; the step is ready and waits for that slot). My first run (46557820249) failed at sign-in and read nothing; the second was cancelled at the hold. Ready to dispatch on fc/answers: `audit.yml`, input `only=answers` (resolveall.mjs audit, then capacity; T's ruleheld.mjs read from fc/thru2 at run time; sign-in tried twice at most). It prints, in counts only: answer-blocked postings; each question by how it settles (already answered, resume, calculation, confirmed profile, complete history, preference, prose, needs the person); incorrectly classified (parked with no question for the person in the note); releasable now, kept by the guards, rule-held today and after T's fix (counted once, by T), would be released; postings by what they still wait on; each one-time item with the postings it is on and frees alone; the greedy order; standing-preference demand; what the self-identification switch would free; statements answered and resume_complete's state; and (since 82d083d) the sensitive facts by who said them (provenance.mjs: user_confirmed, user_entered, unknown), work authorization's and sponsorship's provenance. Known from T's earlier public verify runs (30 Nov): 191 parked on questions; prior employment holds 87 (+48 by topic); resume_complete holds 70 and alone frees 24; sponsorship 26; availability 11. Released applications: none yet. Actual submissions: none yet.

## Benchmark (synthetic; answerbench.mjs)

Eight made-up candidates (the five of loadtest/e2e/candidates.mjs with dated jobs, a warehouse worker with overlapping jobs, a nurse with a licence, a recent graduate). Two states: fresh (resume and the profile's own years and education) and complete onboarding (standing answers, availability, statements and facts confirmed). Every outside model unavailable: no key, and any network call refused and counted. Key: hand-written per candidate; null where only the person may answer (asking is then the right result).

Held-out numbers are from each set's first run, as the code stood; the defects they showed were then fixed and are listed.

| Set | State | Cases | Key answerable | Accuracy | Answered by itself | Of answerable, resolved | Wrong | Asked though answerable | Postings released (all right / with a wrong answer) | ms / question |
|-----|-------|-------|----------------|----------|--------------------|-------------------------|-------|------------------------|-----------------------------------------------------|---------------|
| held-out 1, first run | fresh | 248 | 50 | 97.2% | 43 | 86.0% | 0 | 7 | 1 / 0 | ~1.3 |
| held-out 1, first run | complete | 248 | 158 | 87.1% | 148 | 81.6% | 19 (12.8% of answers) | 13 | 7 / 12 | ~0.7 |
| held-out 2, first run (written after held-out 1's fixes) | fresh | 192 | 40 | 97.4% | 35 | 87.5% | 0 | 5 | 0 / 0 | ~1.1 |
| held-out 2, first run | complete | 192 | 115 | 91.7% | 109 | 90.4% | 5 (4.6%) | 11 | 12 / 0 | ~0.7 |
| development (55 q), now | complete | 440 | 237 | 99.8% | 241 | 99.6% | 0 | 1 | 41 / 0 | 0.7 |
| held-out 1, now | complete | 248 | 159 | 100% | 159 | 100% | 0 | 0 | 24 / 0 | 0.8 |
| held-out 2, now | complete | 192 | 115 | 97.4% | 110 | 95.7% | 0 | 5 | 18 / 0 | 0.8 |
| every set, now | fresh | 880 | 150 | 99.0-100% | 145 | 87.5-100% | 0 | 5 | 4 / 0 | ~1.2 |

**After the merges and the provenance integration (82d083d, 1 Dec 03:05 UTC).** The records are now built as a stored row holding every former default (work authorization "Yes", sponsorship "No", veteran status, the self-identification declines, as a database before 20261203120500 holds them) under what the person said, plus the review's marks; the pass reads them through `confirmedFact` as in production. Every outside model unavailable.

| Set | State | Cases | Key answerable | Accuracy | Answered by itself | Of answerable, resolved | Wrong | Asked though answerable | Postings released (all right / with a wrong answer) | ms / question |
|-----|-------|-------|----------------|----------|--------------------|-------------------------|-------|------------------------|-----------------------------------------------------|---------------|
| development (55 q) | fresh | 440 | 60 | 100% | 60 (13.6%) | 100% | 0 | 0 | 4 / 0 | 0.95 |
| development | complete | 440 | 242 | 99.8% | 241 (54.8%) | 99.6% | 0 | 1 | 41 / 0 | 0.61 |
| held-out 1 (31 q) | fresh | 248 | 50 | 100% | 50 (20.2%) | 100% | 0 | 0 | 4 / 0 | 1.02 |
| held-out 1 | complete | 248 | 159 | 100% | 159 (64.1%) | 100% | 0 | 0 | 24 / 0 | 0.57 |
| held-out 2 (24 q) | fresh | 192 | 40 | 97.4% | 35 (18.2%) | 87.5% | 0 | 5 | 0 / 0 | 1.45 |
| held-out 2 | complete | 192 | 115 | 97.4% | 110 (57.3%) | 95.7% | 0 | 5 | 18 / 0 | 0.79 |

Fresh: 0 of the 120 work-rights, age and other fact questions answered from a former default (all asked). Complete: facts 51/51, 40/40, 24/24; availability (T's profile) 28/28, 17/17, 12/12; standing answers 59/59, 31/31, 23/23; statements 30/30, 18/18, 12/12. Misses still open: "college graduate" (5, held-out 2), total years one month short at a range edge (1, development).

Scale, now (the stored row and the marks read by readRecord, as in production; 6 parked postings a person): 30 people 180 postings, 52 releasable (28.9%), 37 ms a person; 100: 600, 135 (22.5%), 31 ms; 500: 3,000, 676 (22.5%), 28 ms; 1,000: 6,000, 1,324 (22.1%), 27 ms (26.7 s in all); released holding a question only the person may answer 0 at every size; 0 model calls, 0 network calls. Found on the way: once facts were read through the marks, the scale run released postings holding an "If yes, please give the relative's name" box (7 / 36 / 76 at 100 / 500 / 1,000), which the answer path leaves out of the person's questions; fixed by row 13 (followUpSettled), 0 since.

Model calls 0, network calls 0, cost $0 in every row. Manual interventions (distinct items left, one per meaning, summed over the eight people): development 314 fresh / 183 complete; held-out 1 173 / 84; held-out 2 132 / 75.

Held-out 1's wrong answers (fixed): "Are you under 18?" answered from over_18 without turning it round; "authorized to work in the U.S. without sponsorship" answered with needs_sponsorship's raw "No" (answer path only; the applier read it right); supervisory years "No" from job titles. One key error found on review (bram's total years "8" from a confirmed-complete dated history is right; the key said ask). Held-out 2's wrong answers (fixed): "access to a vehicle for work-related travel" read as travel availability. Misses still open: "college graduate" (5), total years one month short at a range edge (1).

The autonomous share is 54-64% of all questions with complete onboarding because the sets deliberately carry criminal, clearance, tobacco, arbitration, CDL, unchosen self-identification and follow-up questions that only the person may answer; of the questions the record can answer, 95.7-100% are resolved, with no wrong answer. With a fresh record, only 13-20% is answerable at all: the one-time confirmations are what move autonomy.

Scale (the whole pass in one process against a stand-in database, eight candidates repeated, six parked postings each): 30 people 29 ms a person; 100: 29 ms; 500: 26 ms; 1,000: 25 ms (25.6 s in all); 0 model calls; 0 postings released holding a must-ask question. Y's harness (loadtest/e2e/scale.mjs) was not run for this: the pass reads and writes only through the person's own session like every other, and its cost is the in-process figure above.

## Capacity: shared model requests per application, by consumer

Measured from the public logs of 24 production apply rounds (30 Nov 23:07 to 1 Dec 01:11 UTC; no database read): 59 lanes, 102 applications tried, 250 model requests (108 refused at a free limit). Per application tried: resume tailoring 1.38, cover letters 0.59, open-ended answers 0.31, factual list picks 0.17. tailor.yml (pretailor.mjs), 8 runs: 56 resumes tried, 45 written, 1.0 to 2.6 requests each (1.0 used). Scoring (score.server.ts, one request per 20 postings) could not be measured during the hold: 0.5 assumed.

| Case | Requests / application | Free pool crossed at | People served at $0 |
|------|------------------------|----------------------|---------------------|
| Previous estimate (16.5) | 16.5 | 7 | 6 |
| Measured, before | 3.95 | 26 | 25 |
| After: factual and open-ended answers and letters in-house first, tailoring still model first | 2.88 | 35 | 34 |
| After: every consumer in-house first (scoring left) | 0.5 | 200 | 199 |

(`node capacity.mjs models`; `MODEL_USE` in capacity.mjs; 14 applications a person a day, 90% of 1,550 requests a day.) Finding: in the lanes, resume tailoring is still asked of the model first (resumecraft.mjs runs after a RATE_LIMIT), so it is the largest measured consumer, not scoring. Once it is turned round, scoring is the one consumer left. Proposal (not built; score.server.ts is not mine): score with the free local keyword scorer and fitrank.mjs first, and ask the model only to break ties in the top band, one request per 20 top-band postings (about 0.1 an application).

Where fc/answers stands now (with fc/prose merged), read from the code: open-ended answers are written in-house first in the applier (prose.mjs writeAnswer; a free model only polishes where allowance is left, so nothing waits on it); factual answers are in-house first (the answer path, standing answers, the Resolve All readings; the model only for what the record does not settle); cover letters still ask the model first (coverletter.mjs writeCoverLetter, A2's composeLetter as the fallback); resume tailoring still asks the model first. So the integrated branch is between "measured before" (3.95) and "after, tailoring still model first" (2.88); the lane-only measured figure is 2.45 a application tried (250 requests / 102 tried, tailor.yml and scoring excluded). The capacity constants (fc/scale's capacity.mjs, merged through fc/int2) already read `MODEL_USE`; nothing further changed here.

## Migration 20261203130000_standing_answers.sql

`profile.standing_answers jsonb` (an object up to 8 KB, or null; no default) and `resolve_passes` (user_id, source round|button, at, resolved, released, remaining_count, remaining jsonb array up to 256 KB, detail jsonb object, requested_at; primary key (user_id, source); own_rows RLS with `public.app_uid()` and `public.is_active_member()`; revoked from public and anon; on delete cascade with the person). No function, no trigger, no dynamic SQL. Additive and idempotent. loadtest/standing.test.sql (applied twice first): an object only; nothing set by the migration; own rows only, one a source; another person reads and changes none; anon reads none; removed with the person. The engine and the panel feature-detect both.

## Lovable prompt

> On the Answers / Review page, add one prominent card at the top: "Resolve All & Resume Applying".
>
> - A primary button "Resolve All & Resume Applying" calls `resolveAll()` from `src/lib/resolveall.functions.ts`. While the result says `pending: true`, show "Working through your questions..." and call `getResolveStatus()` every 10 seconds (stop after 5 minutes). If `ready` is false, show "Not switched on yet" and disable the button.
> - Show three numbers from `last` side by side, each with a one-line caption: **Resolved** (`last.resolved`: "questions answered from your record, your confirmed preferences and calculations"), **Released** (`last.released`: "applications back in the queue; they are sent in the next rounds, within your daily cap"), **Remaining** (`last.remainingCount`: "questions only you can answer"). Under them, "Last run: <time>" from `last.at`, and "<waitingPostings> applications are waiting on your answers".
> - Below, list `last.remaining` (already sorted by what each frees), each row: `label`, and "Answering this frees N application(s) (on M)" from `freesAlone` and `postings`. A row whose `ask` starts with `standing:` opens the standing-answers form at that question; `availability:profile` opens the availability form; `fact:work_authorized` and `fact:needs_sponsorship` open the existing two U.S. work questions (`confirmWorkAuthorization` in `src/lib/workauth.functions.ts`, as START asks them); every other row opens the existing review item with the same key (`saveReview`, as today).
> - A secondary card "Answer once, used everywhere" with two parts, minimal and plain:
>   1. "When can you work?": the existing `getWorkAvailability` / `setWorkAvailability` (`src/lib/workavailability.functions.ts`): days (Mon-Sun toggles), times of day (Morning, Afternoon, Evening, Overnight), hours a week (min-max), full-time, part-time, overtime, travel (None / Some / Frequent). Nothing pre-selected. A "Confirm" button; show "Confirmed <date>" once `confirmedAt` is set. Never offer an "Any day / Any time" shortcut: the person ticks what is true.
>   2. "Common screening questions": `getStanding()` returns `questions` (key, label, kind, value, at). Show each label with Yes / No buttons (`kind` yesno or ack), a number box in pounds (`number`), or a short text box (`text`). Nothing pre-selected; an unanswered question shows "Not answered: forms that ask it wait for you". Each change saves with `setStanding({ answers: { [key]: value } })` (null clears it) and shows "Authorized <date>" from `at`. Above the list: "ApplyNow uses these only where a form asks exactly this. It never answers questions about criminal history, citizenship, disability, veteran status or other personal declarations for you."
> - Keep it plain: two cards, three numbers, one list, two short forms; no charts, no new colours, no animation beyond the existing spinner.
> - Do not change any other page, setting or preference.

## Tests

| Test | Result |
|------|--------|
| `node unit.mjs`, after the fc/relc and fc/prose merges and 82d083d | all 973 passed (958 after the relc merge, 969 after prose; then 4 A1 checks: sensitive facts through provenance, work-rights questions waiting on unsaid facts and refused on verification, the round reading the stored row, follow-up boxes). Before: all 945 passed; A1 block: standing readings (15 wordings), keys and values, negation/under-18/authorized-without-sponsorship/protected, merged years and title years, the pass releasing only what settles and never pressed or held, the applier hook's place, panel keys equal to engine keys, capacity points, the benchmark at 0 wrong |
| vitest src/lib/resolveall.test.ts, workavailability, reviewplan, journey-server, review (after the merges) | 40 passed |
| `tsc --noEmit` (after the merges and 82d083d) | clean |
| loadtest/standing.test.sql, migration applied twice on the rebuilt production structure | passes (also a loadtest.yml step) |
| e2e scenario `resolve-all` (loadtest/e2e/scenarios.mjs; synthetic stack, e2e.yml on fc/answers) | pass, 8 of 8 checks, twice: run 46560620938 (every migration applied) and 46561406564 (the production structure plus the submit guard and this migration). 4 people, 2 authorized the drug-screen answer; 16 postings parked on that question (per person: 2 open, 1 pressed, 1 held); the button's pass (exit 0, one record a person) put back exactly the 4 open ones of the 2 who authorized, none of the others', none pressed or held; the next round sent each of the 4 once with "Yes"; nothing twice, no one's details on another's posting |
| e2e `held-fact`, `stop-at-submit` on fc/answers | pass (46561406564). With every migration applied (46560620938), held-fact stops at its own setup: a duplicate review_marks key, because migration 20261203120500 (M's, merged here through fc/int2) drops work_authorized's default, so the scenario's update to "Yes" is recorded as the person's confirmation by questionnaire_profile_saved before the scenario inserts its own (the scenario's fixture, not the pass; reported to M) |
| eslint (engine config on the .mjs, the app config on src/lib) | clean (82d083d: resolveall, answerback, answerbench, standing, capacity) |
| e2e on GitHub, f78c5e0, every migration applied (isolated synthetic stack; no production), run 46566596791 | **success**. `resolve-all` (extended): pass, 10 of 10 checks, 4 people, 24 parked postings: the button's pass (exit 0, one record a person) put back 8, all of the 2 people who said (drug 4, weekend 2, sponsorship 2), none of the others' (their sponsorship at the former default nobody confirmed, no availability), none pressed or held; the round sent each once with drug "Yes", weekend "Yes", sponsorship "No"; nothing twice, no one's details on another's. `held-fact`: pass, 7 of 7 (M's fixture fix merged; it failed at its own setup in 46560620938 before). `stop-at-submit`: pass, 9 of 9. Then the whole round with no extension and assesstest 25/25. (Run 46566198757 on 82d083d, the scenario before its extension, was cancelled for this one.) |
| loadtest on GitHub, 82d083d, run 46566201692 (migrations applied twice; the SQL tests including standing.test.sql and M's sensitivefacts.test.sql) | **success** (every step passed, including step 20, standing answers and the Resolve All record with migration 20261203130000 applied twice, and step 22, M's sensitive facts with 20261203120500 applied twice) |
| full vitest (7e2b30d) | 948 passed, 2 failed, 40 skipped: both failures are fc/platx's (employer_addresses not in OWN_TABLES; getEmployerAddresses and answerEmployerAddress not in the interface brief), merged here through fc/int2; this branch's own (resolve_passes, resolveAll, getResolveStatus, getStanding, setStanding) are listed since 7e2b30d |
| answerbench.mjs development, heldout, heldout2, scale | as above |

## Status

| # | Item | State |
|---|------|-------|
| 1 | Candidate knowledge with provenance classes (confirmed, derived, preference, generated, unknown), one value per fact, conflicts surfaced (knowledge.mjs's clash rule kept) | implemented, tested-synthetic |
| 2 | Deterministic answering: years total/term/role/management with merged periods; education; completeness-based prior employment; negation, conditionals, compound; ranges, numbers, dropdowns, multi-select | implemented, tested-synthetic |
| 4 | Zero-cost: no model in the pass; verification; caching through answers rows as before | implemented, tested-synthetic ($0, 0 calls) |
| 5 | Standing preferences with provenance; availability (T's, merged from fc/relc with its later fixes) | implemented, tested-synthetic (availability 57/57 answerable resolved across the three sets); needs migrations 20261203100000 (T's) and 20261203130000 and the Lovable card |
| 5b | Sensitive facts through M's provenance (`confirmedFact`) in the button's pass, the round's pass and verification | implemented (82d083d), tested-synthetic (unit, benchmark with former defaults on every row: 0 answered from one) |
| 6 | resolveAll() + the same pass each round | implemented, certified on the synthetic stack (e2e resolve-all 8/8 twice before the merges; extended to availability and provenance, 10/10 with every migration applied, run 46566596791) |
| 7 | Production backlog audit | ready; not run (production hold; waits for the coordinator's slot) |
| 10 | Benchmark | done (synthetic) |
| | Live | none until the coordinator ships |

## What comes next

1. The production backlog audit, in the coordinator's slot (audit.yml, input `only=answers`; sign-in tried twice at most; counts only).
2. Done in f78c5e0 and certified in run 46566596791 (10/10): the e2e resolve-all scenario extended to T's availability and M's provenance: the portal's form gains `?weekend` ("Are you available to work weekends?") and `?sponsor` ("Will you now or in the future require sponsorship...?") kinds, recorded like `drug`; per person two more parked postings, one on each; half the people confirm availability with weekends (profile.work_availability and work_availability_at) and sponsorship "No" through a review mark, set before the parked postings are written so the database's own confirmation trigger frees nothing; the other half hold sponsorship "No" written with the triggers off (the former default, unconfirmed) and no availability. Expected: the pass releases the weekend and sponsorship postings of the first half only; the round sends each once with "Yes" and "No"; none of the second half's.
3. The open misses: "college graduate" (held-out 2), total years one month short at a range edge.
4. The applier, with CANDIDATE_INTEL off, still answers a held veteran status with a decline (factgate.mjs asVerified); the pass no longer does (provenance). Production runs with CANDIDATE_INTEL=1, where it is not held; left as it is (not this branch's code).

## Owner decisions

1. Publish migration 20261203130000 (standing answers and the pass's record).
2. Self-identification nobody chose: the owner's 1 Dec rule ("pick the form's decline option when one exists") reverses the 30 Nov rule ("never a decline nobody chose", selfid.mjs, docs/DEFAULTS.md). Built as a switch, off: the repository variable SELFID_DECLINE_UNCHOSEN=1 turns it on in the pass; the applier still follows selfid.mjs, so before switching it on the applier's self-identification path must decline the same way (not built here, to keep the pass and the applier in step). The audit counts what it would free.
3. resume_complete: confirming the one statement ("Does your resume list every employer ... including the larger company any of them belonged to?") is the largest single unlock on record (70 held, 24 freed alone on 30 Nov).
4. how_heard: without a standing answer, the applier's configured default ("Company Website") stands, as today. Keep it, or make it a standing answer the person gives.
5. Resume tailoring in the lanes: turn the order round (resumecraft.mjs first, the model only to enhance) to reach the in-house-first capacity line.
