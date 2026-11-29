# What the applier answers without the person having said it

Audited 29 Nov 2026, every rule in `apply.mjs` (`answerQuestion`, `fieldValue`,
`defaultYesNo`, `lastResort`, the Workday and Oracle widgets) and the Chrome
extension (`extension/content.js`). The principle: a question about the
candidate is answered only from what the candidate said (the profile they
filled in, an answer they gave or confirmed, the resume they wrote), from what
that implies, or not at all. A sensitive or consequential question is never
answered without verified information. Anything else goes to the person, once
per wording (the questionnaire) or once for every wording where one answer
validly settles them all (a statement in the onboarding review).

## Held for the person's one-time confirmation

The profile's columns have defaults that claim something. A fact still at its
default, never confirmed in the review (`review_marks`), and implied by nothing
the person said, is held: the applier answers as though it were not on file
(`factgate.mjs`), so only a form that asks it waits, parked on the fact itself;
everything else goes on. The review shows each held fact with the postings it
holds up and frees; confirming it sends them back to the queue at once
(migration `20261129170000`, `questionnaire_reconsider`). The same for every
approved person.

| Fact | Default | Implied by (then not held) |
|---|---|---|
| work_authorized | Yes | a United States citizenship |
| needs_sponsorship | No | a United States citizenship |
| over_18 | Yes | a date of birth 18 or more years ago |
| can_background_check | Yes | nothing |
| veteran_status | not a protected veteran | nothing (held: declined where the form allows, which claims nothing) |
| willing_to_relocate | No | nothing |
| earliest_start | Immediately | nothing |
| country | United States | a home state of the United States |

A fact the person changes in Settings, even back to its default, is theirs
(the database marks it confirmed at the value they chose).

## No longer assumed (each was answered for everybody until 29 Nov)

| Question | Was | Now |
|---|---|---|
| Previously or currently worked for / at / as a contractor for this employer (every wording, Workday's `previousWorker` box) | No | statement `resume_complete` (below): No where the resume lists every employer and does not name this one; otherwise the person, per employer |
| Ever terminated, fired, dismissed, discharged, asked to resign | No | statement `terminated` |
| Non-compete, non-solicitation, restrictive covenant, "any agreement that would restrict you" | No | statement `restrictive_agreement` |
| Debarred, excluded, sanctioned, suspended, revoked, investigated, licensing board | No | statement `debarment` |
| Relatives, family members, household members at the employer; conflict of interest; financial interest | No | the person, per wording and employer |
| "Are there any factors we should consider", "to the best of your knowledge, are you aware of" | No | the person, per wording |
| Disciplined, lawsuit, bankruptcy, government official | No | the person, per wording |
| Outside employment / a second job / your own business, healthcare professional, currently employed | No when the resume did not show it | Yes from the resume; No only with `resume_complete`; otherwise the person |
| Government employment (post-government restrictions) | No when the resume did not mention it | No only with `resume_complete`; otherwise the person |
| Contractor with / services for / currently an employee of the employer | No | Yes from the resume; otherwise `resume_complete` or the person |
| Led, managed, supervised, trained people | No when the resume did not show it | Yes from the resume; otherwise the person |
| Public accounting firm with dealings with the employer (asks of family too) | No | Yes from the resume; otherwise the person |
| Career returner | No | the person |
| WOTC questions (benefits received, time out of work) | No | the person; declining to take the optional survey is still "No" (kept below) |
| Size of the teams you led | "1" | the number on the resume, or the person |
| Type of leadership experience | "Other" | Military or Retail from the resume, or the person |
| Skills box | "Communication" | a skill the resume names, or the person |
| Notice period | "2 weeks" | the person's own start in their words ("2 weeks"), "None" for "Immediately", or the person |
| Start date | two weeks out when nothing readable was on file | from the start the person gave, or the person |
| Willing to relocate (when the profile had none) | No | the profile's fact, or the person |
| Name of the person you were referred by / are related to | N/A | N/A only for a referral-only box; the person otherwise |
| Able to work on-site five days a week / a hybrid schedule | Yes | the person (a schedule) |
| Criminal history (removed earlier, commit bac9ed0) | No | the person |

A saved answer the person did not give (`answers.provenance` not "person") to
any of these questions, or to a held fact's question, is no longer used, and
settles nothing in the database either.

## The statements (asked once in the onboarding review)

Each is asked the adverse way round, Yes or No. A "No" (nothing adverse)
answers every wording "No". A "Yes" answers none: each wording then goes to
the person, since "ever" says nothing of "in the last seven years, for cause".
A follow-up ("If yes, explain", "when", "describe") or a question that sets
two conditions is never answered from a statement.

| Statement | Settles |
|---|---|
| `terminated`: Have you ever been terminated, fired, dismissed, discharged or asked to resign from a job? | every wording of "have you been terminated..." (not military discharge, not criminal) |
| `restrictive_agreement`: Are you bound by a non-compete, non-solicitation or any other agreement that could restrict your work for a new employer? | non-compete, non-solicitation, restrictive covenant, "any agreement that would restrict you" |
| `debarment`: Have you ever been debarred, excluded, suspended, sanctioned or disqualified by a government agency or a licensing board, or are you the subject of a pending inquiry or investigation? | debarment, exclusion lists, sanctions, OFAC, licence revoked or suspended, pending investigation (not school, not a driving licence) |
| `resume_complete`: Does your resume list every employer you have ever worked for (as an employee, a contractor or an intern), up to today? | "have you worked for / been employed by / done contract work for this employer": "No" where the resume does not name the employer at all; one it names stays the person's |

## Kept, with the reason

Each of these claims nothing about the candidate that the candidate did not
say, or is what applying through the portal requires.

| Question | Answer | Reason |
|---|---|---|
| Privacy policy, terms of use, "I acknowledge / agree / certify / confirm / have read", code of conduct | Yes | an acknowledgement the portal requires before it accepts any application |
| Recording or transcription of interviews, AI notetaker, "how we interview" | Yes | consent to the employer's process, required to apply; nothing about the candidate |
| Use of AI tools / automated assessment / processing of personal information (HiredScore and the like) | Yes (agree) | consent to the employer processing the application, required to apply |
| Marketing, newsletter, talent community, additional email | No | declining marketing claims nothing |
| WhatsApp / Telegram / WeChat opt-in | No | declining a messaging channel claims nothing |
| May we text you about your application | Yes | consent to be contacted about the application the person asked for |
| Share your personal social media | No | declining to share claims nothing |
| Best way to reach you | Email | where this program reads and answers the employer |
| Were you referred by an employee | No | known to this program: the posting was found by its search, nobody referred it |
| Represented by a recruiting / staffing agency, third-party recruiter | No | known to this program: it applies directly for the person |
| How did you hear about this job | Company website | about this program's own process, not the candidate (see owner questions) |
| WOTC: would you like to take the optional survey | No | declining an optional survey about the employer's taxes claims nothing |
| Gender identity, sexual orientation, LGBT, race, ethnicity, disability (no answer of the person's on file) | Decline to self-identify | declining claims nothing; the person's own answer is used where they gave one |
| Veteran status held (above) | I do not wish to answer | declining claims nothing |
| Commute / commuting, on-site, in the office, in person, "do you want to work in <the posting's place>", cities you are available to work in (the posting's city), where you plan to work from (the profile's state) | Yes / the place | the search keeps only postings within the radius the person chose, so working there is their own stated position |
| Countries you anticipate working in | the posting's own country (United States for a US posting) | about the job's location, not the candidate's citizenship; never answered for a posting elsewhere |
| Are you interested in this position | Yes | applying is that interest |
| Do you meet the basic / minimum qualifications | Yes | the posting was scored a fit against its own requirements before it was queued; job-specific, so it cannot be asked once (see owner questions) |
| Is the pay rate / salary range acceptable, "I understand the pay" | Yes | the pay is in the posting the person's search chose (see owner questions) |
| Phone device type | Mobile | about the contact number, not the candidate; low stakes (see owner questions) |
| Country phone code | United States of America | the dialling code of the number on file (a North American number), or the country on file |
| Extension | (blank) | none on file |
| Signature, type your name | the person's full name | the person's own name as they entered it |
| Date signed, today's date | today | the date of the application |
| County | the county of the person's own town (geo.mjs) | a fact about the town, never guessed where a town name stands for more than one county |
| Languages you speak fluently | English | the resume and every answer on file are in English: evidence for that one, nothing more |
| Did you graduate, degree levels, years of experience, "experience with X", licensed physician or nurse, a licence the resume names | from the resume or the years on file | evidence; never a "No" for something the resume may simply not mention |
| Are you a US citizen or national (export control) | Yes only for a United States citizenship on file | the person's own citizenship |
| Are you 18 or over, with no fact on file and a finished college degree on the resume | Yes | a finished degree is evidence of adulthood |

## Worked out from the record (knowledge.mjs, 30 Nov)

Asked first, before the rules above, wherever it settles the question; the
person's own answer to the very same words still comes first, and anything
it does not settle goes on to the rules as before. Each answer carries its
class (verified: the person said it; derived: a safe step from what they
said; employer-specific: their answer for this employer) and what it rests
on. One entry point for every caller: `knowledgeAnswer(question, options,
context)`.

| Question | Answered from | Never |
|---|---|---|
| At least / more than N years of experience; how many years (a box or the employer's ranges) | the years on the profile; else the dated jobs of the experience bank or resume, overlaps counted once, a year alone read as any month of it | a No or a single number from jobs unless the person said the resume lists every employer (`resume_complete`) and every job has dates read; a profile total the jobs clearly exceed answers only what both allow |
| N years of a kind of work ("retail", "as a supervisor", "nursing") | a job title that names it (every word), a number the resume itself writes ("6+ years of retail experience"), the person's own answer to that same kind (asked once, "About you: how many years of experience do you have with SQL?"), capped by the total | a duration from a line that only mentions a tool; years of management, leadership or a team from a title; "relevant", "related", "in a similar role", "with our products" (the employer's judgment or its own); a model reading a resume line into a duration (these go to the person) |
| A degree in a field ("Bachelor's in Nursing", "Bachelor of Science") | a finished degree on the resume at that level whose own line names the field | a No; "in a related field" |
| A degree held, a degree under way, the highest level (from a list) | the level on the profile or a finished degree on the resume; "Expected 2027", an end date ahead or "in progress" on file for under way | a degree under way read as held |
| A current, valid or active licence or certification | an expiry on the resume still ahead; the person's own answer for that licence | Yes for one the resume shows expired (held for the person, and no later rule answers it); a current one assumed where no expiry is written |
| Can you start within N days / by a date | the start the person gave ("2 weeks", "Immediately", a date) against it | a No against "within N days of an offer" from a fixed date (the offer's date decides) |
| Currently employed | a job on the record running to now | a No (left to the rules above) |
| Two conditions in one ("a bachelor's degree and 3 years of experience") | each condition from the record: Yes only if all are, No if one is not | the old reading of one condition alone (a degree-only Yes): held for the person where any condition is unsettled |

A date of birth is read for an age and never returned. Self-identification,
citizenship, sponsorship, clearance, criminal history, prior employment,
termination and conflicts stay with the rules above.

## Where this is enforced

- `factgate.mjs`: held facts, statements, person-only questions, the note that
  names a held fact (held to `loadtest/question-keys.json` with the panel and
  the database).
- `apply.mjs`: the rules above; `notTheirsNow` leaves unused a saved answer
  the person did not give to a question only they answer.
- `extension/background.js`, `extension/content.js`: the same held facts; none
  of the old "No" answers.
- `src/lib/review.ts`, `src/lib/questionnaire.ts`: the review asks the held
  facts first, then the statements, then the questions postings wait on, then
  the unverified answers on file; wordings that come down to one fact
  (`src/lib/knowledge.ts`) are asked once, as that fact.
- `knowledge.mjs`: what the record knows and what it settles (above); the
  person's own summary is kept in `candidate_knowledge` (migration
  `20261130140000`) for the review.
- Migration `20261129170000_fact_gate.sql`: the database reads parked postings
  the same way when an answer or a confirmation is saved.
- Checks: `unit.mjs`, `selftest.mjs` (the answering rules), `npx vitest run`,
  `loadtest/factgate.test.sql`.
