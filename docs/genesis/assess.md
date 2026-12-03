# Genesis: assessments and qualification accuracy (GEN-ASSESS)

Branch `gen/assess`, cut from `origin/main` 45eafa76. Nothing here has been proven in production yet; production
numbers below come from public logs of runs on main (counts only) and are labelled as such. The rest was tested on
isolated infrastructure.

## 1. What was built

| Part | What | State |
|---|---|---|
| Six categories | `src/lib/assesscat.ts` (pure, no imports): every assessment record, portal "Take Assessment" stop and stored invitation goes into exactly one of six categories, with its nature, provider, real destination, duplicate link and a preparation brief | built, unit and vitest tested |
| Panel server function | `listAssessmentCategories` (`src/lib/assesscat.functions.ts` + `assesscat.server.ts`): own session, RLS own rows, feature-detects columns from migrations not yet applied | built; listed in `docs/UI-OVERHAUL.md` |
| Daily summary | `src/routes/api/public/email/summary.ts` + `src/lib/summary.ts`: the generic "ASSESSMENTS TO TAKE: n" is replaced by an "ASSESSMENTS" section with the six categories (the old list remains only as a fallback if the categorized read fails) | wired (goes live when Lovable publishes) |
| Engine reconciliation | `assessrecon.mjs`: per-record masked reconciliation (`#n source nature provider/kind -> category (why); go to: ...`) plus counts; reads only. Runs in `verify.yml` after `assesscover` and at the start of every `assess.yml` run | wired (runs on main after merge) |
| Lane: personal participation | `assessexec.mjs`: a cognitive, skills or coding test is never opened or taken by ApplyNow, even with both written employer permissions (`MEASURES_THEM`); personality, video, background and reference checks were already the person's | wired (lane) |
| Lane: member authorization | `delegationAuthorized(profile)`: delegated completion (only a work sample or written exercise, `DELEGABLE`) additionally needs the member's own explicit authorization, `profile.assess_delegate === true`. No such column exists and no migration adds it: OFF for everyone | built-but-off |
| Scheduled operation | `assess.yml` now has a schedule (`41 1-22/3 * * *`): each run reconciles (reads only), then runs the lane in the mode `vars.ASSESS_SCHEDULED_MODE` names; unset = `off` (nothing opened). Manual dispatch is unchanged | wired, lane off until the owner sets the variable |
| License/credential gate | `credgate.mjs`, hooked into `apply.mjs` at claim time next to the employment-type check: a posting that requires a license or certification (RN, LPN/LVN, NP, CNA, pharmacist, pharmacy technician where the text requires it, PT, OT, SLP, RT, CMA/RMA where required, phlebotomy where required, EMT/paramedic, dental hygienist, radiologic technologist, PA, LCSW/LPC/LMFT, CDL) that the resume, target role and confirmed qualifications do not show is skipped with a plain reason | wired (lowers sending only for unqualified postings; see 6) |
| Gate measurement | `credmeasure.mjs`: newly excluded queued/parked/review postings by credential and status, counts only. Runs in `verify.yml` | wired (needs a run on main) |

Existing machinery reused, not duplicated: the lane (`assessrun.mjs`: STOP via `profile.autopilot` before anything
opens, `begin_submit` for STOP + daily cap + once-only, `submission` never re-pressed, `db.resume` puts the waiting
application back after a confirmed completion), the form engine's queued questionnaire job rows, `planFor` /
`answerFact` / `factsFrom` (verified facts only, sensitive questions to the person), the brief in `assessagent.ts`,
and `readRequirements` / `resumeCertifications` for qualification reading.

## 2. The six categories

| Key | Label (consumer) | Put here when |
|---|---|---|
| `auto_completed` | Automatically completed | completed by the form engine or the delegated agent; or its questionnaire job row is `applied` |
| `auto_processing` | Automatically processing | a factual questionnaire queued for the form engine; or sent once and awaiting confirmation (never resent) |
| `waiting_employer` | Waiting on employer | completed by the person or confirmed by the employer/provider; or an optional feedback survey |
| `personal` | Personal participation required | a cognitive, personality, skills, coding or video assessment; a test inside the person's portal account; a sensitive or unanswered question; a consent/identity form. Carries a short preparation brief and the direct link |
| `technical_failure` | Technical failure | the link would not open or read, could not be filled, no link at all, or an application stop mislabelled as an assessment |
| `expired_duplicate` | Expired or duplicate | expired or closed (rejected, past due, page expired, not needed), more than a day past its date, the same request recorded twice, or an unrecorded invitation older than 21 days |

Destination order: the invitation's own link (provider host first, never unsubscribe/logo links); for a Workday
portal stop, the site's candidate home `https://<tenant>.wdN.myworkdayjobs.com/[locale/]<site>/userHome` where the
open task waits (derived from the posting address); the posting only as a last resort.

## 3. Reconciliation of the outstanding production records (masked)

Source: `verify.yml` run 47056921297 on main (07:33 UTC 3 Dec), steps `assessreport.mjs` and `assesscover.mjs`,
counts only; and `summary.yml` run 47105169594. Rows are grouped where the public counts make the records
indistinguishable; the per-record run of `assessrecon.mjs` (slot request S1) replaces this table with one line per
record.

| # | Recorded as | Count | Actually | Status | New category | Destination |
|---|---|---|---|---|---|---|
| A1-A9 | portal, kind unknown, executor person (`inside_their_account`) | 9 | actual assessment inside the employer's Workday account (the "Take Assessment" step; provider not visible from outside) | open, no due date | Personal participation required | Workday candidate home (portal task), derived from the posting address |
| A10-A11 | email, Traitify, personality | 2 | actual assessment (personality) | open | Personal participation required | the invitation link (on record for all 18) |
| A12-A15 | email, Traitify, personality | 4 | actual assessment | closed: rejected (`expired`) | Expired or duplicate | none needed |
| A16 | email, screening questionnaire, form engine, job row queued | 1 | factual questionnaire | open | Automatically processing (the form engine's queued job) | the invitation link |
| A17 | email, screening questionnaire, form engine, no job row yet | 1 | factual questionnaire or the Qualtrics survey (Qualtrics was not in the provider catalogue, so it was recorded as "none known") | open | Automatically processing if factual; Waiting on employer (optional survey) if it is the candidate-experience survey | the invitation link |
| A18 | email, screening questionnaire | 1 | factual questionnaire or the Qualtrics survey | closed: rejected | Expired or duplicate | none needed |

Findings:
- The daily summary's "18 to take" counted 5 closed (rejected) records and an optional survey as things to take. It
  read `emails` (moment = assessment, 21 days) and parked jobs, not the assessment record, so a rejection never
  removed an item. Under the six categories the same record is 11 personal, 1 or 2 processing, 0 or 1 waiting on
  employer, 5 expired or duplicate.
- Completed by ApplyNow so far: 0. Due dates on record: 0 of 18 (no invitation stated one in words the reader knows).
- Duplicates: none visible in the counts (9 portal stops = 9 parked `needs_help/assessment` jobs, one record each).
  The categorizer marks any later copy by job id + kind or by the same link.
- Misclassified application stops: none provable from counts; the Workday stop is recognised by its own "Take
  Assessment" button (`apply.mjs`), so it is a real assessment step.

## 4. Providers

No provider below offers a public candidate-side API that lets a third party take or submit a test for a candidate;
their integrations are employer-side (ATS connectors). Checked from general knowledge only; no research loop.

| Provider | What it is | Candidate-side integration | Engine treatment |
|---|---|---|---|
| Workday | the employer's ATS; an "Assessment" step inside the application, often launching a third-party test | none (the candidate's own signed-in account) | Personal participation required; link to the site's candidate home; application parked `needs_help/assessment`, resumes when marked done |
| Qualtrics | survey platform; employers use it for candidate-experience surveys and sometimes pre-screen questionnaires | none | survey wording, no "required" wording: Waiting on employer (optional); a factual pre-screen: the form engine from verified facts |
| Traitify (Paradox) | short image-based personality assessment | none | Personal participation required; never taken by AI; brief + link |
| SHL | cognitive (Verify), personality (OPQ), skills | none | Personal participation required |
| Harver | gamified/situational pre-employment assessments (high-volume hiring) | none | Personal participation required |
| Criteria | CCAT cognitive, EPP personality, skills tests | none | Personal participation required |
| HireVue | one-way video interviews and game-based assessments | none | Personal participation required; never opened by the lane |
| Predictive Index | behavioural (personality) and cognitive assessments | none | Personal participation required |
| Wonderlic | cognitive ability (WonScore) | none | Personal participation required |

## 5. Lane rules (START/STOP, cap, never resend)

- STOP: `runLane` reads `profile.autopilot` before opening anything; not `true`, nothing opens.
- Daily cap and once-only: every send goes through `begin_submit` on the assessment's own job row.
- Never resend: a record with `submission` is skipped; unconfirmed stays unconfirmed (the mail pass confirms).
- Factual questionnaires and administrative forms: answered from verified facts only (`factsFrom` / `answerFact`);
  any sensitive or unanswered question hands the whole form to the person.
- Tests of the person (cognitive, personality, skills, coding, video): never taken; brief + direct link.
- Delegated exercises (work sample, written questions only): both employer permissions in writing AND
  `profile.assess_delegate === true` (no column: OFF for everyone).
- Completion verification and resume: unchanged (`confirmedAfter`, `db.resume`, the mail pass).
- The full answer foundation (resolveQuestion / Question Zero / the verified record) is reused through the form
  engine's path: the hourly pass queues a factual questionnaire as its own job row, and the scheduled apply round
  fills it like an application (same STOP, cap, `begin_submit`, read-back and honest-answers gate). The lane's own
  `answerFact` stays the narrower fact-only reader for what it opens itself.

## 6. Qualification accuracy

How clinical roles passed: discovery scores postings with the model or the local scorer from title/resume overlap
(`src/lib/score.server.ts`); the minimum qualifications were read only when a form asked "do you meet the minimum
qualifications?" (`requirements.mjs` / `knowledge.mjs weighQualifications`), i.e. after the posting was queued and
opened. Nothing excluded a posting for a license the person does not hold, so a "Patient Care Technician" or "CNA"
posting matched a care/customer-service resume on overlap and reached the queue and the form.

The gate (`credgate.mjs`): a credential is required when the title names it (unless the title is plainly a
non-clinical role that only mentions it: recruiter, sales, billing, coding, analyst, accountant...) or a sentence of
the posting requires it without soft wording ("preferred", "will train", "within 90 days", "or willing to obtain").
The record shows it when the resume, target role, roles entered or a confirmed qualification names it (abbreviations
count; a nurse's record keeps RN and LPN postings). An empty record gates nothing; an ordinary driver's license is
never gated.

Before/after:
- Isolated (unit fixtures, `unit.mjs` "credential gate"): 21 cases, 0 disagreements with the expected verdict;
  non-clinical look-alikes (Nurse Recruiter, Pharmaceutical Sales, Certified Management Accountant) kept.
- Production: NOT MEASURED yet. Public apply logs mask titles ("[a posting]"), so the count of queued/parked postings
  newly excluded needs `credmeasure.mjs` on main (slot request S1). Baseline to compare: 6,701 queued (summary
  47105169594). The gate can lower sending only for postings requiring a credential the record does not show; the
  one-time answer that restores a posting is to add the license or certification to the resume (or confirm it as a
  qualification in the panel).

## 7. Throughput recoverables (C)

Diagnosed only, no fix shipped:
- `adapter:oracle 12 stops / 0 sent`: the recent oracle lanes (apply runs 47080368518, 47088770905) say "No queued
  oracle jobs left" and "0 sent of 0 tried"; the queue holds 14-17 oracle postings in `needs_help` and 6 `skipped`.
  The stops fell earlier in the 24-hour window; the oracle lane is not currently starved of a fix, it is starved of
  queued oracle postings. Continuation: read the oracle `needs_help` reasons with `audit.yml only=holds` (a
  coordinator slot, never beside a round).
- `adapter:greenhouse 21 stops`: in the greenhouse lanes of apply runs 47080368518 and 47088770905, 19 tried, 0
  sent, every one `needs_help/incomplete` with the verdict "a required answer missing or not taken" (relocation /
  located-in-country, prior employment, 18 or older, start date, an acknowledgement, and twice the free model at
  its limit). Not an adapter fault: the answer layer (the owner's open facts), owned by the answer agents.
- `icims 5/0`, `workday 9/1`, `queue:stale 384`: not investigated (time).

## 8. Certification

| Check | Result |
|---|---|
| `node unit.mjs` (Node 22) | all 1567 passed (2 new blocks; 1 expectation tightened: a cognitive test with both permissions is now never opened) |
| `node assesstest.mjs` (lane on synthetic pages, Playwright) | 25 passed, 0 failed (fixtures: the permitted test is now a work sample with the member's authorization) |
| vitest touched (`assesscat`, `sync-scripts`, `summary`, `comms-feed`, `assessagent`, `scope`) | 75 passed |
| `npx tsc --noEmit -p .` | clean |
| engine eslint | clean |
| `node wfcheck.mjs` | 55 files, 0 problems |
| `code-review` skill (medium) on the diff | 10 findings, all fixed before the first push: bare "PT"/"OT" (part-time/overtime) read as therapy licenses; "or nurse" in a title read as RN; "(CNA preferred)" in a title gated; a closed record hid a new invitation or a new portal stop for the same posting; invitation deadlines lost from the summary; the round's gate read less of the record than the measurement (roles, confirmed license answers now shared via `confirmedLicences`); coverage report ignored the member's authorization; an agent record of a non-delegable kind shown as processing; a mail ref mismatch. Each has a regression case (unit "credential gate", vitest `assesscat`) |
| accuracy / parity / heldout / production benchmark | 0 wrong / 48 of 48 / 200 passed / 44 of 145, 0 wrong (unchanged) |

## 9. Limitations

- Per-record production reconciliation and the credential-gate measurement need one read-only run on main (S1).
- The categorizer cannot see inside a Workday account: which provider the "Take Assessment" step launches is unknown.
- `assess_delegate` does not exist as a column; delegated completion is off for everyone until a migration and an
  owner decision add it.
- The credential list is a fixed set of regulated families; an unlisted license is not gated (asked on the form as
  before).
- The scorer still queues clinical postings for a non-clinical record; they are set aside at claim time, before any
  form opens. Gating at scoring time would save queue space (follow-up).

## 10. Tracker

| Row | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| GN-A1 | Reconcile the 18 outstanding records | each classified by nature, status, duplicate | partial: grouped from public counts; per-record via S1 | section 3; `assessrecon.mjs` |
| GN-A2 | Resolve the real destination | invitation link / portal task / posting, in that order | done (isolated) | `invitationLink`, `workdayTaskUrl`; vitest |
| GN-A3 | Six categories, engine and panel | exactly the six, both sides, summary uses them | done (isolated); live after merge + publish | `assesscat.ts`, `listAssessmentCategories`, `summary.ts`, `assessrecon.mjs` |
| GN-A4 | START/STOP, cap, never-resend, scheduled | lane gated; schedule wired, off by default | built; lane mode is the owner's (`ASSESS_SCHEDULED_MODE`) | `assess.yml`; `runLane` |
| GN-A5 | Never AI on tests of the person; delegated only with member authorization | cognitive/skills/coding never; delegation default OFF | done | `assessexec.mjs`; unit block; `assesstest.mjs` 25/25 |
| GN-A6 | Provider table | nine providers, treatment | done | section 4 |
| GN-A7 | Certification | unit, fixtures, gates | done (isolated); CI on branch | section 8 |
| GN-B1 | License/credential gate | a required credential the record lacks is never applied to | wired in `apply.mjs` | `credgate.mjs`; unit block |
| GN-B2 | Before/after counts on production | newly excluded by reason | open: needs S1 | `credmeasure.mjs` |
| GN-A8 | Assessments view (UI) | six glass sections, consumer language, prep + direct link, replaces the old card | built; tsc, vitest, vite build, uiwiring green; static render checked at 375/900px | `assessments-view.tsx`; `assess-lovable.md` |
| GN-C1 | One throughput recoverable | top cause diagnosed | diagnosed (oracle: nothing queued; greenhouse: answer-blocked, not the adapter), not fixed | section 7 |

## 11. Slot requests (coordinator, main only, after merge; none before 15:00 UTC)

- S1: `verify.yml` on main (no inputs). Reads only; expected 10-15 min; new steps read the assessment record
  (about 20 rows), parked jobs, 21 days of assessment mail, and up to 2,000 queued + parked + review postings per
  person with descriptions. Writes nothing. Gives the per-record reconciliation and the credential-gate counts.
  Alternative for the reconciliation alone: `assess.yml` on main with `mode=off` (about 1 minute, reads only).
- No rehearsal requested (the lane's decisions are certified on synthetic pages; production assessments here are
  all the person's or a questionnaire already on the form engine's path).
