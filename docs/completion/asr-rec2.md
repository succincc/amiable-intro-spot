# Operation Assurance, second branch: agent REC (answer engine) tracker

Branch `asr/rec2` (from main 271a12a, which has `asr/rec` at 7a07639). Times UTC, 3 Dec 2026. Built and tested in
isolation (unit, held-out runners, local Postgres 16, checks.yml and e2e.yml on this branch). Nothing here is on main
or proven in production.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 3a | A failed read of the person's record is never a missing answer | the round stops before anything is applied; the pass before anything is released or kept; only a relation this database lacks reads as nothing | done | `recordread.mjs`; `apply.mjs` main (gate, marks, own answers, answers, roles); `resolveall.mjs readRecord`, `pass`; unit "a read of the record", "the pass: ... unread is an error", "the round: ... each a read that stops the round" |
| 3b | The round says where each fact stands | one counts-only line every round: column, mark, both, neither, read failed, held or not, and the person's own answers that ask it | done | `factgate.mjs factStates, factStatesLine`; unit "facts, where each stands", "facts, the round's line" |
| 3c | The person's own word reaches the engine where the column is empty | the confirmed mark (yes or no in any casing), else their own answer to the fact's own question; never another wording's answer, never a rule's | done | `factgate.mjs confirmedBlankFacts`; unit as above |
| 1 | Structured employer addresses | additive migration 20261212100000; written from the research; `reason` kept; feature-detected; loadtest SQL applied twice with member isolation; Lovable prompt with a verification query | done | below |
| 2 | Agencies | see increments | | |
| 3d | Answer persistence end to end (e2e scenario) | see increments | | |

## Which states leave a fact "not held and not answered" (from the code)

For `needs_sponsorship` (default "No"; `factgate.mjs factClass` holds a fact only where the column is AT its default
and nothing confirms it), a round prints "held: ... (not needs_sponsorship)" and still has no answer in these states:

| state | column | review mark | read by the engine | printed as |
|---|---|---|---|---|
| nothing saved | empty | none | no: the question is the person's | `neither` |
| confirmed, the column never written | empty | confirmed, Yes or No | **yes since asr/rec** (the mark is the fact) | `mark only` |
| confirmed with another spelling | empty | confirmed, "no" / "false" | **yes since this branch** | `mark only` |
| a mark that says neither | empty | confirmed, other words | no | `mark only, not a yes or no` |
| a mark not confirmed | empty | skipped or another state | no | `mark only, not confirmed` |
| answered as a question, not as the fact | empty | none; the person's own answer to the fact's own question | **yes since this branch**, where every such answer agrees | `answer only` |
| answered in other wordings only | empty | none; their answers to other sponsorship wordings | no (each answers its own wording); counted | `neither [own answers asking it: n]` |
| a value the readers cannot read | words that are neither yes nor no | any | no | `column only` or `both` |
| the review unread | any | read failed | **the round stops** (it used to answer every default as confirmed) | `read failed` |

The column's default was withdrawn by migration 20261203120500 (an unconfirmed "No" became NULL), which is how the
column comes to be empty for a person who never typed it. Rehearsals 47014667255 and 47014670782 (main 7a07639, with
the mark reading) still show the owner's sponsorship lists unanswered and no "confirmed facts read" line: so the state
there is not "mark only, Yes or No". The next round's line says which of the others it is.

## Structured employer addresses (item 1)

- Migration `supabase/migrations/20261212100000_employer_address_evidence.sql`: five nullable columns, four checks, one
  trigger that writes `provenance` from the row's status (never `user_confirmed` without the person; always
  `user_confirmed` once they confirm; none on an asked or declined row); a backfill of provenance for rows written
  before; grants restated before row level security; nothing to anon; no policy changed.
- Engine: `employerhistory.mjs loadStored` feels for the columns (`EVIDENCE.columns`), `evidenceOf` and `rowFor` write
  them where they are there; `employerresearch.mjs` hands the page, the time and what the page shows. `reason` is
  written exactly as before in both cases.
- Local Postgres 16 (`rec_addr`: production structure, migrations 20261129110000 onward, 53 files): the migration
  applied twice cleanly; `loadtest/sec-isolation.test.sql` 20 of 20 after it; `loadtest/employer-address-evidence.test.sql`
  22 of 22, run twice; a row as the engine writes it inserted as member A under row level security.
- For LIFE (loadtest.yml is theirs), one step after the sec-isolation step, in the same database:
  `psql ... -f supabase/migrations/20261212100000_employer_address_evidence.sql` twice, then
  `psql ... -qtA -f loadtest/employer-address-evidence.test.sql | grep -E "ok:|FAILED|address-evidence"`.

**Lovable prompt (migration only; no interface change).**

> Apply the migration file `supabase/migrations/20261212100000_employer_address_evidence.sql` exactly as written, with no
> edits (it is additive and safe to apply twice). Then mirror it into `drizzle/migrations` and regenerate
> `src/integrations/supabase/types.ts`, the whole file. Do not change any page, component or server function. Then run
> this query and paste its one row back; every value must be `true`:
>
> ```sql
> select
>   (select count(*) = 5 from information_schema.columns where table_schema = 'public' and table_name = 'employer_addresses'
>      and column_name in ('source_url', 'provenance', 'verified_at', 'evidence', 'research_method')) as five_columns,
>   (select count(*) = 4 from pg_constraint where conrelid = 'public.employer_addresses'::regclass
>      and conname in ('employer_addresses_source_url_shape', 'employer_addresses_provenance_known',
>                      'employer_addresses_evidence_short', 'employer_addresses_method_shape')) as four_checks,
>   (select count(*) = 1 from pg_trigger where tgrelid = 'public.employer_addresses'::regclass
>      and tgname = 'trg_employer_address_provenance' and not tgisinternal) as one_trigger,
>   (not has_table_privilege('anon', 'public.employer_addresses', 'select')
>      and not has_function_privilege('anon', 'public.employer_address_provenance()', 'execute')) as nothing_to_anon,
>   (select relrowsecurity from pg_class where oid = 'public.employer_addresses'::regclass) as row_level_security_on,
>   (select count(*) = 0 from public.employer_addresses
>     where (status = 'confirmed' and provenance is distinct from 'user_confirmed')
>        or (status = 'resolved' and provenance is null)
>        or (status in ('asked', 'declined') and provenance is not null)) as provenance_follows_status;
> ```

# Third run (agent REC3, relaunch of REC2 on the same branch; 3 Dec 2026)

Owner's P0 of 3 Dec 2026 (recognition and answer intelligence). Built and tested in isolation; nothing here is on
main or proven in production.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| P0-4 | Semantic grouping of questions for the panel and the pass | one group per fact, employer, jurisdiction and scope; machine names, numeric suffixes, the field's message, a placeholder and a doubled label taken off; never two employers, never two ways round, never another country with the US, never a two-condition question with either condition; a cut-short label completed only where exactly one occurrence gives the whole (a stem under 30 characters only from the same posting); a conditional question set aside only where its parent's answer is known and does not meet it | built (pure module), not hooked in (the coordinator's files) | `src/lib/questiongroups.ts`, `src/lib/questiongroups.test.ts` 17 of 17 |
| P0-5 | Auto-reconsider after a save | the held posting goes back with no Resolve All press | the save starts the pass (coordinator, asr/perf a3874a6, `requestPass`); proven here that each of the three reconsider paths re-applies the newly confirmed answer and releases the held posting: the database on the save itself (`questionnaire_reconsider`), the round's own step (`answerback.mjs answerableBack`), and the resolve pass itself (`resolveall.mjs resolvePass`, with its record kept for the panel) | `loadtest/e2e/answerpersist.mjs` checks 5 to 9; e2e run 47021953212 (32ba366, the first six checks) success |
| P0-6 | Persistence end to end | saved as the panel saves it; in the database after signing out and in; read by the pass (`readRecord` + `resolveQuestion`) and the applier's call (`applierAnswer` from the round's own read) and used | done (isolated) | `loadtest/e2e/answerpersist.mjs` 9 of 9 locally (local Postgres 16, PostgREST 12, every migration since the baseline); e2e.yml step |
| P0-2 | Relatives by the question's scope | the standing answer (who works there NOW, relatives and household) never answers the past ("ever been employed", "previously", "former") or friends; a question reaching the employer's companies with employers on the list is the person's (a relationship the record may not know); "If yes, name them" after the question settled by a No only; "works here", "is anyone in your family" read | done (isolated) | `answerpath.mjs asksRelatives, relativeSaid, relativesThenDetails`, TS mirror `src/lib/answerpath.ts asksRelatives` with 5 new shared examples (`loadtest/answer-path.json`); unit "relatives by scope"; accuracy 8 new cases: the old engine gave 3 legally significant wrong answers on them, now 0 |
| P0-1 | Prior employment by the question's scope | a question naming one capacity ("as a seasonal employee", "in a temporary capacity") is never a Yes from a work history (which says where, not in which capacity); a No (never there in any capacity, history confirmed complete) stands; a list offering more ("employed by, worked as a contractor, or otherwise ...", "or engaged as a contractor") is not one capacity | done (isolated) | `answerpath.mjs CAPACITY_QUALIFIER, capacityOnly`, `priorfamily.mjs`, TS mirror; unit "one capacity named"; accuracy 4 new cases (the old engine said Yes to the seasonal one) |
| P0-1 | Completeness mark | how "employment history confirmed complete" is recorded | exists, universal: review mark `statement:resume_complete` = Yes with its time (`answerpath.mjs statementsWithTimes`); the wording covers employee, contractor, consultant, temporary or contingent worker, intern, and the larger company each belonged to; a group-scope No needs the mark given after GROUP_WORDING_AT. No migration needed | — |

## questiongroups: the hook-in (for the coordinator; questionnaire.ts, review.ts and journey.server.ts untouched)

- Panel: after `buildQuestionnaire`, map each `Group` to `{ id: g.key, label: g.question, company: <the member's
  company> , jobIds: g.jobIds, cut: g.cut }` (one item per member where members differ by employer), call
  `groupQuestions(items, known)` with `known` = the answers already settled by item id (empty is safe), and show one
  entry per returned group (its `label`), listing its members' postings once. Saving the one entry saves each member
  as that member saves today (`saveTo`, `savedWording`): a group only ever holds wordings that take the same answer.
  `skipped` items are not shown (each has its `why`).
- Pass (`resolve_passes.remaining`): items `{ id: ask, label, jobIds: job_ids, cut }` with the posting's company,
  the same call; `order` from the note's order on each posting makes the conditional rule work.
- Nothing is answered by the module; it only decides what is shown once.
- Ids stay stable: the module never changes an item's id (a pass ask such as `fact:x`, `standing:k`, `statement:s`,
  or a questionnaire key). `QGroup.key` is a display grouping only; anything keyed by ask (readResolve's
  `answeredSincePass`, saves) keeps using the members' own ids (`QGroup.members[].id`).

## Production benchmark (loadtest/heldout/production.mjs)

| | wordings settled | postings | wrong |
|---|---|---|---|
| main 271a12a (brief) | 41 of 145 | 111 of 308 | 0 |
| this branch at the start of the third run (38b3dc3) | 42 of 145 | 116 of 308 | 0 |
| this branch after the third run | 42 of 145 | 116 of 308 | 0 |

The third run's changes withhold answers the old engine gave wrongly (none of them is in the production wordings) and
add a No for relatives followed by "If yes, name them"; the benchmark's settled count is unchanged. Held-out accuracy:
88 cases at main, 99 at 38b3dc3, 111 now; 0 wrong throughout on this branch; parity 48 of 48.

## Owner decisions asked (third run)

1. A group-scope "No" to prior employment ("X or any of its affiliates") rests on the families data knowing X's
   corporate group; for an employer the data does not cover, a former employer's unknown subsidiary would be answered
   "No". Keep (today's rule), or require that the posting's employer be in the verified data before a group-scope No
   (fewer answers; every group-scope No in the production benchmark would go back to the person)?
2. Relatives: the standing answer speaks of who works there now. Questions about relatives who worked there in the past,
   or about friends, now go to the person per employer. Extend the standing answer to cover them (one more choice in
   the same input), or keep them per employer?
3. src/lib/questionnaire.ts (coordinator's) still files an age question other than 18 under `date_of_birth`; the owner's
   rule is over 18 only, never a date of birth. For the coordinator.

## Certification (third run)

- 32ba366 (increment 1): checks 47021949359 success (gate-env Node 20 and 22), e2e 47021953212 success (6 checks).
- 2fbd55a (final code): checks 47024425771 success (gate-env 20/1, 20/40, 22/1; applier; panel; fixtures; window),
  e2e 47024427890 success (answer persistence 9 of 9).
- Local: unit 1445 of 1445; vitest answerpath, questionnaire, questiongroups 181+; parity 48 of 48; accuracy 111 cases
  0 wrong; production benchmark 42 of 145 wordings, 116 of 308 postings, 0 wrong.
- Review by hand (the code-review skill reviews the session's own directory, not this worktree): found and fixed a
  numeric-suffix rule that would have joined "Java 8" with "Java 11", and an identifier rule that would have cut
  "COVID-19".

# Fourth run (agent REC3, branch asr/rec3 from main 9437769; 3 Dec 2026)

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| H1 | questiongroups hooked into the panel's questionnaire | review.ts and questionnaire.functions.ts show `groupQuestionnaire(buildQuestionnaire(...))`; only answer-per-wording groups with nothing on file are joined, only same kind of answer; the group holding most postings keeps its key, the others are listed in `absorbed` (a skip of any of them still counts); every posting's blocking keys read through the joins; frees counted again only where a posting's keys changed; a questionnaire nothing joins is returned as the same object; saving saves each member's own wording as before | done (isolated) | `src/lib/questiongroups.ts groupQuestionnaire`; `questiongroups.test.ts` 20 of 20; reviewperf, review, review-server, review-unlock, reviewplan, reviewshare, questionnaire, journey-server, intel-review, knowledge-review, selfid, sync-scripts all pass |

Unique questions shown (groups), before and after the hook-in (local; script in the hand-back):

| set | before | after | joined groups | grouping time |
|---|---|---|---|---|
| 535 parked postings, 6 items each, 1,500 answers (reviewperf.test.ts's set) | 143 | 123 | 10 | 35 ms (buildReview about 0.6 s in all) |
| production wordings 2 Dec (145 wordings on 308 postings), one employer | 141 | 121 | 10 | 29 ms |
| the same, spread over 40 employers | 199 | 180 | 8 | 49 ms |

What is joined, read by hand: the same question said twice by a form's machinery (the copy dropping a word),
"Will you now or in the future require sponsorship ... (e.g. H-1B visa)" with its plain writing, a US sponsorship
"now" question asked of the employer with the same asked plainly, and the same experience questions with a field
message after them. Never two employers, never two ways round, never another country.
| H2 | One record for the round's step, the pass and the button | `answerback.mjs answerableBack` reads the person's record through `resolveall.mjs readRecord` (new `withJobs: false`: no second read of the postings) and decides from its context; a failed read puts nothing back; readRecord's confirmed answers are the applier's own (`recordanswers.mjs usableAnswers`: no assumed or unsaid answer to a question only the person answers), so the pass never releases on an answer the applier would not type. apply.mjs unchanged (its call still passes its own values, now unused unless `record: false`) | done (isolated) | unit "one record: the usable confirmed answers are the applier's own"; e2e answerpersist check 6 now calls answerableBack with nothing of the round's own; parity 48/48; accuracy 111, 0 wrong |

Cost of H2: the round's step reads the profile, review marks, answers, work history, employer addresses and search
settings once more per person per leading round (six reads; no posting read twice). It can lower releases only where
the pass used an answer the applier never types (an assumed or unsaid answer to a person-only question); such a
posting was parked again by the applier anyway.
| H3 | Prior employment within a time window ("in the last 12 months") | read off the question once (`priorwindow.mjs windowOf`: in/within/during/over the last/past/previous N months/years; any other time, "since 2019", is the person's); the question without it read by the one rule; "No" where never there (the rule's own No, every guard kept) or where every entry at the employer and its family ended at least a month before the window and the history is confirmed complete (group wording where it reaches the group); "Yes" only from a job there ending inside the window or going on, any capacity, nothing asked after; an undated entry, one too close to tell, a related company or a placement: the person's | done (isolated) | `priorwindow.mjs`, `answerpath.mjs deducePriorWindow` (called from `deduce`: the pass and the applier alike); unit "prior window" (2 checks); accuracy 8 new cases (119 in all, 0 wrong); option corpus: `ap-lever-time-limit` expected the person before this change and now expects No (never there, history complete), plus two cases |

Production benchmark after H1 to H3: 42 of 145 wordings, 116 of 308 postings, 0 wrong (no production wording asks a
window of prior employment; the one window there asks about an interview and stays the person's).

# Sponsorship (top priority, 3 Dec 2026 from 04:00 UTC; branch asr/rec3)

Evidence: production pass answers.yml run 47030796597 (03:51 UTC; both U.S. facts "both": column and mark), and every
sponsorship and authorization wording of loadtest/heldout/production/wordings-2026-12-02.txt (25 wordings) read with
both facts confirmed.

| # | Root cause | Where | Fix | Evidence |
|---|---|---|---|---|
| S1 | A two-line list saying Yes or No in the question's own words ("No - I will not require sponsorship", "I do not require sponsorship", "No, I will not require visa sponsorship now or in the future") matched no line: "sponsorship" was a word the question ("sponsor") did not ask, and lines without a leading Yes or No were never read. The engine's "No" then had no line, and the question went to the person: on the pass (options from the waiting row) and on the Answers page alike. The 74-stop wordings carry such two-line lists ("[2]") | options.mjs fitAnswer, readOption | a word in another form is the question's own (stem); `restatedLine`: where every line restates the question, the line that turns it the wanted way; never a line with a claim of its own, another country, or a list one line of which is neither | unit "options: Yes or No said in the question's own words"; accuracy 8 new cases (127, 0 wrong); option corpus 400/400 |
| S2 | The panel keyed a label said twice by the form's machinery ("...visa status? ...require for visa status?") as a question of its own: 25 of 28 sponsorship and authorization wordings stayed on the person's list with both facts confirmed | questionnaire.ts (stop items) | `labelagain.ts`, the engine's onceAsked word for word (labelagain.test.ts holds it to labelagain.mjs on every production wording); applied to each stop item | 25 -> 3 not settled on file (the three left: two I-9 verification wordings and a notice, the person's) |
| S3 | A question of only the two U.S. work facts ("authorized to work in the U.S. and will not require sponsorship") was never settled on the panel, though the engine settles it | questionnaire.ts | `workFactsSettle`: every condition a U.S. work fact, both on the record: settled; either missing: the person's own question, as before (test updated to the owner's rule, with the converse kept) | questionnaire.test.ts |
| S4 | "require sponsorship (e.g. H-1B or F-1 visa status)" was asked as citizenship on the panel | questionnaire.ts profileFieldFor | sponsorship before student status | panel probe |
| S5 | The pass named an open work question by its own wording when joined, said twice or turned round; and named "fact:work_authorized" even when that fact was confirmed (an I-9 wording): each wording a separate item, never marked "answered since the pass", and an item pointing at a fact already answered | resolveall.mjs askFor, the work-authorization layer | `workask.mjs workFactAsk`: the item is the first U.S. fact the record lacks; with both held, the question's own wording; never another country, a visa held, documents to show or a written answer | unit "workask"; with both facts confirmed the 25 production wordings leave 4 items, each its own (I-9 x2, a written one, a notice) |
| S6 | The Questions badge counted every questionnaire group not on file (every wording on every parked posting): 454 | journey.server.ts readActivity (REC's separated hunk) | `questionsbadge.server.ts`: the distinct keys the live Questions page asks now (U.S. facts unconfirmed, availability, standing answers not given, facts and statements to confirm, the last pass's "yours" items not answered since) | questionsbadge.test.ts; journey-server.test.ts ordering assertion restated (it held only while the count was 1) |
| S7 | Privacy: the Answers page printed waiting wordings with employers' names in a public log | apply.mjs refreshAnswers (REC's separated hunk) | `wordmask.mjs`: every employer of a waiting posting printed as employer-xxxxx, any case; a wording no stopped application names is not printed | unit "wordmask" |
| S8 | A work history's date controls reached the person's list | answerpath.mjs / questionnaire.ts NOT_FOR_PERSON | left to the applier's form | unit |

Judgements: an I-9 question ("can you provide verification of your identity and authorization to work") is not the
work-authorization fact (documents to show): the person's, never guessed. "Are you a citizen of the United States?"
stays the person's (one item, profile:citizenship). A privacy-notice receipt is already acknowledged by the engine
within applying (formintel termsAuthorized); the GitHub/GitLab URL item is "recognition" (machine name) in the pass.

Production benchmark: 42 of 145 wordings, 116 of 308 postings, 0 wrong; as production stands with both U.S. facts
confirmed: 21 wordings on 41 postings (the benchmark's sponsorship wordings were already settled; S1 and S2 act on the
option lists and the panel, which the benchmark does not hold).

Badge, once LIFE3's Questions page (questionspage.server.ts, asr/life3 0e0d7ee) is the live page: the badge should
read its `counts.uniqueQuestions` instead (one line in journey.server.ts, after that merge).

# asr/rec4 (from main f334494)

| # | Item | Status | Evidence |
|---|---|---|---|
| B1 | The Questions badge is the Questions page's own count | done: journey.server.ts readActivity reads `questionsPage(db, { section: "A", limit: 1 }).counts.uniqueQuestions` (and `applications.sentWhenShownAnswered` for what answering them sends), one review read; questionsbadge.server.ts is no longer called | journey-server.test.ts: the badge equals the page's uniqueQuestions on the test world; the fake database learned PostgREST's `or` |
| B2 | Does a save's pass wait while application rounds run? | No. requestPass sends the "resolve" event (repository_dispatch); answers.yml's "gives way to an application round" step runs only for `pass=true` (the clock's six-hourly pass, or a hand dispatch with that input), and the Resolve All step runs on `action == 'resolve'` whatever rounds are running. answers.yml's concurrency group is its own (applypilot-answers). So a save is reconsidered within minutes; the rounds' answerback re-offers too. Production: run 47030796597 (03:51, repository_dispatch) ran its pass while rounds ran | unit "a save's pass is never held back by an application round" |

For a production comparison run that does not give way to rounds: the "resolve" event on main
(`gh api repos/succincc/amiable-intro-spot/dispatches -f event_type=resolve`), as the panel's save sends it, not
workflow_dispatch pass=true.
