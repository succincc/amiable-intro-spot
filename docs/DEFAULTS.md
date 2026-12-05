# What the applier answers without the person having said it

Audited 29 Nov 2026 (three more defaults removed 30 Nov, below), every rule in `apply.mjs` (`answerQuestion`, `fieldValue`,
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
| over_18 | Yes | a date of birth 18 or more years ago; or the person's own total years of work (`years_experience`, a plain number) 18 or more: one cannot have worked 18 years without having lived 18. Nothing else (a graduation year, a resume's dates, a job title) is read as an age: none of them bounds it for certain |
| can_background_check | Yes | nothing |
| veteran_status | not a protected veteran | nothing (held: declined where the form allows; with `CANDIDATE_INTEL` on, not declined either: it is the person's standing choice to make, below) |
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
| `resume_complete`: Does your resume list every employer you have ever worked for (as an employee, contractor, consultant, temporary or contingent worker, or intern), up to today, including the larger company any of them belonged to? | every prior-employment wording (answerpath.mjs: "employed by X or any of its companies", "with us as a Former Employee, Contingent Worker...", "otherwise provided services to X", "a former employee ... of X or one of either company's subsidiaries", "X Bank (including its subsidiaries), Y or Z"): "No" where the resume names none of the employer's names (its own, those the question gives, and a known other name of it); a question about the employer's other companies only from an answer given in this wording (from 30 Nov 2026, 14:00 UTC); one the resume names stays the person's, unless the work history answers it (below) |

Added by the answer path (answerpath.mjs, 30 Nov), asked only while a posting waits on one. The database's own copy of the statements (question_statement) reads only the four above in their narrower wordings, so a posting these settle goes back to the queue on the applier's next round (answerback.mjs), not the moment the person answers:

| Statement | Settles |
|---|---|
| `relatives`: Does a relative or a member of your household work for any employer you apply to through ApplyNow? | "do you have a relative / family member / household member who works for this employer (or its subsidiaries)": "No" (never a follow-up, a name, a conflict of interest, or another organisation) |
| `other_citizenship`: Do you hold the citizenship of any country other than the one in your profile? | "are you a citizen of <countries>" where none of them is the citizenship on file: "No" (never a list that names the person's own country, a resident or green-card question, or with no citizenship on file) |
| `licences_complete`: Does your resume list every professional licence, registration and certification you hold? | "do you hold <a licence, registration or certification>" (one, or a list: "FINRA registrations, state insurance licenses and/or NMLS"): "No" where the resume names none of them (never a driving licence, one to obtain later, a follow-up or a second condition); one the resume names is the record's (knowledge.mjs) |

## Deduced from the person's own work history (answerpath.mjs, 30 Nov)

| Question | Answer | Why |
|---|---|---|
| Prior employment with this employer, in any capacity (every wording above) | Yes | the experience bank or the resume's dated jobs name this employer as an employer (its own name, a name the question gives it, or a known other name: data/answer-path.json); a one-word name is never read inside a longer one or inside a job title |
| Currently employed by this employer | Yes where that job is current; No where it ended and the person said the resume is complete | the same |
| Only as a contractor, intern or contingent worker; "not including as a contingent worker" | never from the work history (it does not say in which capacity) | the statement, or the person |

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
| How did you hear about this job | Company website | about this program's own process, not the candidate (kept by the owner's decision, 30 Nov) |
| WOTC: would you like to take the optional survey | No | declining an optional survey about the employer's taxes claims nothing |
| Commute / commuting, on-site, in the office, in person, "do you want to work in <the posting's place>", cities you are available to work in (the posting's city), where you plan to work from (the profile's state) | Yes / the place | the search keeps only postings within the radius the person chose, so working there is their own stated position |
| Countries you anticipate working in | the posting's own country (United States for a US posting) | about the job's location, not the candidate's citizenship; never answered for a posting elsewhere |
| Are you interested in this position | Yes | applying is that interest |
| "I understand / acknowledge the pay rate is ..." | Yes | an acknowledgement that the figure was read, which says nothing about wanting it (whether pay is acceptable is another question: below) |
| Phone device type | Mobile | about the contact number, not the candidate; low stakes (kept by the owner's decision, 30 Nov) |
| Country phone code | United States of America | the dialling code of the number on file (a North American number), or the country on file |
| Extension | (blank) | none on file |
| Signature, type your name | the person's full name | the person's own name as they entered it |
| Date signed, today's date | today | the date of the application |
| County | the county of the person's own town (geo.mjs) | a fact about the town, never guessed where a town name stands for more than one county |
| Languages you speak fluently | English | the resume and every answer on file are in English: evidence for that one, nothing more |
| Did you graduate, degree levels, years of experience, "experience with X", licensed physician or nurse, a licence the resume names | from the resume or the years on file | evidence; never a "No" for something the resume may simply not mention |
| Are you a US citizen or national (export control) | Yes only for a United States citizenship on file | the person's own citizenship |
| Are you 18 or over, with no fact on file and a finished college degree on the resume | Yes | a finished degree is evidence of adulthood |

## Three defaults removed by the owner's decision (30 Nov): from the record, or the person

Each of these was answered the same way for everybody. Each is now answered
from the posting's own words, the person's record and their standing
choices, and from nothing else (`requirements.mjs`, `pay.mjs`, `selfid.mjs`,
through `knowledgeAnswer` with `context.intel`; the applier's side in
`intel.mjs`).

**The switch.** The repository variable `CANDIDATE_INTEL`. At `1` the
applier answers as this section says. At anything else it answers as
before (the old defaults below still stand), and counts in its public log
what it would have done ("former default, counted only: ..."), so the
change is measured on live forms before it is made. The onboarding review
offers the standing choices for self-identification only once the applier
follows them (it says so in `candidate_knowledge.summary.intel`).

| Question | Was | Now (with `CANDIDATE_INTEL` at 1) |
|---|---|---|
| Do you meet the basic / minimum / required qualifications | Yes, for everybody ("the posting was scored a fit") | **Yes** only where the posting states its minimum qualifications under a heading of their own, every line of them reads as a requirement that can be checked (years of experience in all or of one kind of work, a level of education and its field, a licence or certification, an age, the right to work, sponsorship, citizenship, a background check), and the record meets every one, by what the person said or a safe step from it. **No** only where one is verifiably unmet, and only under a heading that itself calls them the least asked for ("Minimum", "Basic", "Required", "Must have": under a plain "Requirements" or "Qualifications" a line may be a wish, so every one met is still a Yes and one unmet is the person's to say). Otherwise the person: asked once for the one missing fact ("About you: how many years of experience do you have with warehouse?", "... do you hold a current, valid CPR certification?", "... have you finished a bachelor's or anything higher?"), saved as theirs and used for every later posting; or, where a line cannot be checked ("able to lift 50 pounds", "3 years of related experience", "excellent communication skills"), the section's end cannot be told, or the posting has no such heading, asked about that posting itself ("Do you meet the minimum qualifications for the Dock Lead role at Example Freight (posting 3f2a9c)?"), an answer never used for another posting. A line the posting marks as preferred is no minimum. A line that lets something stand in ("equivalent experience may be considered") means no requirement is verifiably unmet. A saved answer to the form's own vague wording is not used for the next posting. |
| Is this pay / rate / salary range acceptable | Yes, for everybody ("the pay is in the posting the person's search chose") | From what the person said about pay: the least they would accept (their own answer to "About you: what is the lowest yearly pay you would accept, in US dollars?", else the salary floor of their search, `search_config.salary_floor`, where above zero) and what they hope for (`profile.salary_expectation`). The pay is the figure the question states, else the posting's (`salary_text`, else `salary_min` / `salary_max`), an hour and a year compared as a year of full-time work (2,080 hours). **Yes** where the whole of the stated pay is at or above their floor (or, with no floor on file, at or above what they hope for). **No** where it is all below their floor. Otherwise the person: with no preference on file, asked once for the floor and used after; a range that straddles the floor, pay nobody stated or another currency, asked about that posting. Pay asked together with a shift, a schedule or a place is the person's, as written. |
| What is your desired salary / hourly rate / minimum salary requirement | the yearly figure on file, whatever unit was asked | only from what the person said: the figure they hope for (their minimum requirement from their floor where one is on file), in the unit asked (by the hour at 2,080 hours a year, by the month a twelfth); nothing on file: the person |
| Gender, race or ethnicity, veteran status, disability, sexual orientation, transgender, pronouns (nothing of the person's on file) | the form's own way of declining, chosen for everybody; Workday's disability set ticked "I do not want to answer"; a veteran status held as "I do not wish to answer" | The person's **standing choice**, made once per category in the onboarding review and skippable: their own self-identification (used where one line of the form is it), "Decline to answer for me, every time" (the form's own way of declining, now as their choice), or "Ask me each time" (an application that asks waits for them, with the form's own lines to choose from). With no choice made **nothing is chosen for them**: a questionnaire that may be left empty is left empty, and a form that will not go without a selection waits on the review's item for that category. A profile column still at its default that nobody confirmed is no choice. Nothing is inferred (pronouns are never read from a gender). |

**A verified No is never sent.** Where the truthful answer to "do you meet
the minimum qualifications" or "is this pay acceptable" is a verified No,
the application is not sent with a No (it would be turned away) and never
with a Yes: it stops at the final Submit, before anything is written down
as pressed, and the posting is set aside (`skipped`) with the reason, for
the person to see and to correct their record where it is wrong
(`intel.mjs` `stopBeforeSubmit`, asked at the top of `beforeFinalSubmit`).
Nothing else about which postings are queued or scored is changed: a
posting's requirements are read only where its own form asks the question.
The applier does count, for every posting it tries, whether its minimum
qualifications can be read at all ("posting tried: ...").

**Where a choice is kept.** `review_marks`, item `selfid:<category>`, value
`decline`, `ask` or `own:<their words>`, and for the four categories the
profile has a column for, that column. No migration: a posting parked on
one of these names what the person is asked as an ordinary question, and
the database sends it back when that question is answered, as for any
other (`loadtest/intel.test.sql`).

**Lovable prompt (review card).** The card works as it is: the five items
arrive as ordinary choice items with a Skip button. This makes them read
as what they are:

> In `src/components/mission-control/review-card.tsx`, items from `listReview` whose `reason` is `"selfid_preference"` are the person's standing choice for one category of voluntary self-identification. Show them in a group of their own instead of under "Assumed on your behalf: please confirm": filter them out of the `"fact"` group, and render them in a new group placed after the facts and before the statements, titled "Voluntary self-identification: your standing choice", with this sentence under the title: "Optional. Choose once for each, or skip. If you skip, we leave these questions empty where a form allows it, and an application whose form insists on an answer waits for you. We never choose for you." Use the existing `ReviewRow` for each item unchanged (the item's own `options` as buttons, never pre-selected, `saveReview({ key, answer })` on Save), with two copy changes for these items only: the Skip button reads "Skip for now" instead of "Skip (I prefer not to say)", and when `item.blocks > 0` show "Holding up {item.blocks} application(s); answering frees {item.frees}" as facts do. Do not add, remove or reorder the options, do not pre-select one, and do not change any server function or type; `src/lib/*` is the engine's.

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

## Left blank by the owner's rule (5 Dec 2026)

"With questions we should skip as many as we can and the default is to leave it blank"; "Only fields marked
mandatory can't be skipped, but any others if bot can't answer should be skipped and not require answer"
(leaveblank.mjs):

- A question the form marks mandatory (its own required mark, a star, "(required)") is answered from the record,
  or stops the application and is asked of the person once, as before.
- Any other question nothing on file answers is left blank: the application goes on, and the person is never
  asked it. Only a box the form shows as optional is treated so; a question whose box cannot be told apart is
  still asked.
- Written questions ("Why do you want to work at Staples?", "What makes you a great fit?", "Why are you leaving
  your current position?") are answered with a response written for that posting from the person's own record
  and the posting (prose.mjs), in a text area or a single-line box alike. "Why are you leaving" looks ahead
  (the next step from the role on the record) and never gives a reason the person did not give.
- The owner's base answers (basis.mjs): a mandatory written question nothing else could answer (it would have
  gone to the person's Questions page or stopped the application) gets the owner's own wording, tailored to the
  posting's role and employer and to a passage from the person's record. The model answer, for "Why are you
  leaving your current position?" and every question like it: "I came across this opportunity and was
  immediately drawn to the position and what the company has to offer. After reviewing the role in greater
  detail, I found it particularly interesting and believe it could be an excellent long-term fit, offering
  meaningful opportunities for professional growth, development, and contribution to the organization." Kinds:
  motivation, a time/situation, growth (weakness), goals. Never for a fact (pay, dates, work rights, self-id,
  the law, references, contact details, schooling, numbers), a yes/no question, or a pick from a list.
- An optional open-ended box is written only from what the program composes itself; no free model is asked, so
  the free allowance goes to what a form requires.
- Nothing is made up: a blank is no answer. `APPLY_LEAVE_BLANK=false` turns the rule off.

Alongside it: the person's own LinkedIn link is read from their own resume when Settings has none
(linkedinlink.mjs), and onboarding's minimum pay is their pay floor; with no hoped-for figure, "desired salary" is
answered with that minimum (pay.mjs).

## Interviewed before, and how to make contact (owner's rules, 5 Dec 2026)

- "Have you previously interviewed with [employer]?": No for every member; a follow-up asking when or for which
  role: N/A (ownerrules.mjs interviewedQuestion). Never a question about an interview being scheduled now.
- The preferred method of contact: Email (the list's email line). The email to use: the member's email on the
  panel, the inbox ApplyNow reads, so the employer's replies reach the synced Gmail (ownerrules.mjs
  contactAnswer). Never a consent to texts or marketing, nor a reference's or a manager's email.

## Consents and AI review (owner's rules, 5 Dec 2026)

- "Consent to all options on my behalf" (consentall.mjs): one choice the member makes on onboarding's review step,
  beside the authorization to apply, or in Profile, Standing answers, with "What is this?" under it explaining it.
  Kept as their dated standing answer `consent_all`. Ticked, every consent an application asks for is Yes (the
  list's own yes line, or the box ticked): to apply, to be contacted (calls, texts, email), to the use and sharing
  of their data, background checks and drug tests including the authorization forms, AI screening, interview
  recording, other roles, and agreements an employer requires to apply (arbitration, a non-compete, an electronic
  signature). Never anything that costs money or asks for bank, card or payment details (consentall.mjs MONEY),
  never marketing (newsletters, promotions, talent communities, job alerts: they would fill the inbox ApplyNow
  reads for the employer's answer), and never a fact (a conviction, work authorization), which is not a consent. A member's own No to one kind of
  consent still wins over it.
- Not ticked: what applying itself needs (a privacy notice, terms of use, an acknowledgement) is given under their
  authorization to apply; consents with their own standing answers (AI screening, interview recording, other
  roles, the accuracy attestation) follow those, Yes by default; every other consent waits for the member
  (formintel.mjs termsKind "personal" and the rest).
- "Would you like to opt out of AI review?": No (the list's line that keeps AI review on), unless the member's
  own standing answer to AI screening is No.

## Start date (owner's rule, 5 Dec 2026)

"Whenever it says start date and there's no answer from users default to one month from current date"
(startdefault.mjs): a start-date question the member has not answered is one month from today (a date box
MM/DD/YYYY; "1 month" for a notice period; the list line nearest a month, such as "2-4 weeks" or "Within 1
month"; "Yes" to "Can you start within N?" where N reaches a month). The member's own start date always wins.
A past job's or a school's dates are never this question.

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
- `requirements.mjs`, `pay.mjs`, `selfid.mjs`, `intel.mjs`: the three
  defaults removed on 30 Nov, the switch `CANDIDATE_INTEL`, what a parked
  posting names, and the stop before Submit on a verified No.
  `src/lib/selfid.ts` and `src/lib/review.ts` are the panel's side (the
  standing choices, held to `loadtest/selfid-keys.json`); `intelcount.mjs`
  reports, per person, what rests on the old defaults.
- Migration `20261129170000_fact_gate.sql`: the database reads parked postings
  the same way when an answer or a confirmation is saved.
- Checks: `unit.mjs`, `selftest.mjs` (the answering rules, and six fixture
  applications on the three defaults removed on 30 Nov), `npx vitest run`,
  `loadtest/factgate.test.sql`, `loadtest/intel.test.sql`, `node
  optioneval.mjs` (96 corpus cases on the three).
