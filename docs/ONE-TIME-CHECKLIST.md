# One-time checklist: the facts only the person can give

Operation Zero Blockers, agent 1, 1 Dec 2026. Branch `fin/aud`. This is the smallest list of facts that no
automatic method can truthfully supply. Everything else is settled by the record, by a calculation, by a
standing preference or by in-house writing (see "What the record now settles" below).

**Production baseline** (verify run 46743168142, `verify3.log` lines 2222 to 2700): 377 owner postings wait
on candidate information. By the fact they stopped on:

| Fact | Postings |
|---|---|
| Prior employment at this employer | about 208 |
| U.S. visa sponsorship | about 51 |
| Citizenship | about 14 |
| A written question (filed as an error, outside the pass) | 12 |
| A previous employer's address | 10 |
| Parsing defects where the record holds the answer | about 15 |
| Other one-offs | the rest |

**Estimates.** Every "frees" figure below is an **estimate** built from these grouped counts and from the
share of production wordings that each answer settles in the isolated probe. The exact figure comes from
the read-only analyzer (`backlogclass.mjs`, in `audit.yml only=answers`). It prints one line per item:
`backlog if confirmed (estimate: ...) <item> frees N`. It also prints the line for all of them together.
A posting is freed only when every question on it is settled, so the "alone" figures cannot be added up.

**Legally significant items** are marked **(the person's own answer)**. Nothing infers them, nothing
defaults them, and a value the person did not confirm is never used. Provenance stays `user_confirmed`.

---

## In order: each answer frees the most postings at that point

### 1. The complete-history statement **(the person's own answer)**

Panel wording (Review page, `src/lib/questionnaire.ts` `STATEMENT_LABELS.resume_complete`):

> Does your resume list every employer you have ever worked for (as an employee, contractor, consultant,
> temporary or contingent worker, or intern), up to today, including the larger company any of them
> belonged to?

**What it settles.** "Have you ever worked for / been employed or contracted by / are you a former
associate of / X (or its affiliates, subsidiaries, family of companies)". The answer is "No" only when:

- the person answered Yes;
- the resume names none of the employer's names;
- no plausible alias, initials or short form of the employer's name appears on the resume (`employerfamily.mjs mayName`; any doubt goes to the person);
- for "or its affiliates", the statement was confirmed in this group wording (on or after 30 Nov, 14:00 UTC; an earlier confirmation must be given again).

The answer is "Yes" where the person's own work history names the employer.

**Why no automatic method suffices.** A resume can omit jobs. Only the person can say that their resume
leaves none out.

**Never settled by it, even when confirmed:**

- companies the employer acquired, or its predecessors and "legacy organizations": the statement does not cover them;
- "if yes, give the dates" in the same box;
- a relative, an application or an interview;
- a government employer.

**Frees:**

- Of the 64 production wordings probed, 42 settle after confirmation, the same as before this branch.
- `priorfamily.mjs` recognizes 14 more. They count as this one item and the analyzer counts them, but they
  are **not answered yet**. In e2e run 46764767219 the live applier did not fill them, so a released posting
  was parked again, and one was pressed with the box empty and is now held as unconfirmed. Answering them
  waits on the applier side (agent RUN; continuation below).
- Applying the 42/64 share to the about 208 prior-employment postings: about 135 have the question settled
  (estimate). Postings freed by this answer alone: an estimate of about 110 to 135.

**cl/ans finding (1-2 Dec).** The applier read the person's statements without their times (`review_marks`
without `at`), so it could never answer a group wording ("or its affiliates") that the pass, reading `at`, settles.
cl/ans now reads `at` in apply.mjs (one query, feature-detected). That alone did **not** make the applier fill the
family wording: e2e 46774755476 (the switch to `priorEmployment` tried) released 3, sent 0, one pressed with the
box empty (synthetic), so the switch was reverted. The e2e now also carries a strict group wording (`priorstrict`),
which the pass has released since fin/aud, to show whether the applier fills it.

**Continuation (agent RUN, apply.mjs).** Find why `answerQuestion` does not reach `deduce` for "Have you
previously been employed or contracted by X, or any of its affiliates? *" on the synthetic portal: e2e
`resolve-all`, kind `prior`, prints `priorAfterRound`. Then switch `deducePrior` in answerpath.mjs from
`priorEmploymentStrict` to `priorEmployment`. The pass and the applier then answer these wordings together,
and the e2e check `priorNeverReleasedOnAWordingTheApplierDoesNotRead` becomes "released and sent No".

**Note for the owner.** The wording says "intern". A co-op placement is an internship. If the person held a
co-op or a temporary placement that is not on the resume, the true answer is **No**.

### 2. U.S. visa sponsorship **(the person's own answer)**

Panel wording (`PROFILE_FIELDS.needs_sponsorship`): **"Will you need visa sponsorship to work?"**, confirmed on
the Review page.

**What it settles.** Every "now or in the future", employment-based visa or H-1B petition wording, with the
polarity checked (`screening.mjs sponsorshipAnswer` and `askedPart`). A posting outside the U.S. is never
answered from it.

**Why no automatic method suffices.** Immigration status is personal and legally significant. Since migration
20261203120500, an unconfirmed default is never used.

**Frees:** about 51 postings with the question settled. Alone: about 40 (estimate). After item 1: about 45.

### 3. Work authorization in the United States **(the person's own answer)**

Panel wording (`PROFILE_FIELDS.work_authorized`): **"Are you authorized to work in the United States?"**

**What it settles.** Every wording of lawful or legal eligibility, entitlement or right to work in the U.S.
(`legaltopic.mjs workAuthFromFacts`).

"Without restriction", "for any employer" and "without sponsorship" are answered Yes only when the person is
authorized **and** said they need no sponsorship (item 2).

**Why no automatic method suffices.** Authorization is not citizenship, and neither one is ever inferred.

**Frees:** few alone. It is asked on most postings together with item 2 (estimate: under 10 alone).

### 4. Citizenship **(the person's own answer)**

Panel wording (`PROFILE_FIELDS.citizenship`): **"Citizenship"**, with three choices: United States only /
United States and another country / Another country.

If the answer is United States only, the panel also asks this statement: **"Do you hold the citizenship of any
country other than the one in your profile?"**

**What it settles:**

- "Are you a U.S. citizen?" and "a citizen of the United States?";
- "Are you a citizen of Cuba, Iran, North Korea or Syria?";
- "Which, if any, countries are you a citizen of?";
- "Are you a citizen of the European Union?"

Never "U.S. person under ITAR/EAR". That one stays the person's: a permanent resident can be a U.S. person
without being a citizen.

**Frees:** about 14 postings with the question settled. Alone: about 10 (estimate).

### 5. Relatives at an employer applied to **(the person's own answer)**

Panel wording (`MORE_STATEMENT_LABELS.relatives`):

> Does a relative or a member of your household work for any employer you apply to through ApplyNow? (Answer
> Yes if you are not sure: each employer's question then comes to you.)

**Frees:** a handful (estimate: 2 to 5).

### 6. Previous employers' addresses (confirmed once for each employer)

Paylocity requires a street address for every previous employer, and the applier types only an address that
is on file for that employer. An address is on file when either:

- the person confirmed it (the Review item "Confirm the address of employer-…"); or
- it was resolved from their own town for that role and the employer's one published address there (`employerhistory.mjs`).

A posting is released only when **every** previous employer's block can be typed, never with the person's
home address.

**Why no automatic method suffices.** Where the employer has several branches in the person's town, or no
published address, only the person knows which branch it was.

**Frees:** about 10 postings once every employer's row is confirmed or resolved (estimate).

### 7. Licences listed in full

Panel wording (`MORE_STATEMENT_LABELS.licences_complete`):

> Does your resume list every professional licence, registration and certification you hold (for example a
> state insurance licence or a FINRA registration)?

**Frees:** about 2 (estimate). These are the "state insurance licences, FINRA registrations" questions.

---

## Not on this list: settled without the person (this branch, tested in isolation)

The profile-field and work-history-address readings (`fieldanswer.mjs`) are unit-tested, and the live
applier already reaches them through `applierAnswer`. Since Operation Assurance (3 Dec) the pass releases on
them by default (isolated e2e with the release on and off; not yet shown by a production round). The one
switch back is the repository variable `ZB_FIELD_RELEASE=0` (answers.yml hands it to the pass); before, the
variable was read by no workflow, so setting it to 1 changed nothing. With it off the analyzer counts them
as "settled by the profile, release withheld".

| What | How | Module |
|---|---|---|
| About 14 more production wordings of prior employment | Recognized and grouped under item 1, not yet answered (see item 1) | `priorfamily.mjs` |
| First, last and full name; email; phone; city; state; postal code; country | The profile's own value, and a list's own line for it | `fieldanswer.mjs` |
| "Where do you reside", "Are you located in A, B or C", "Are you an EU resident" | From the profile's address. A single name such as "New York" or "Washington" may be a city, so it goes to the person | `fieldanswer.mjs` |
| How did you hear | The posting's actual discovery source (owner decision) | `formintel.mjs` |
| Optional self-ID with a decline line | The form's own decline line (owner decision) | `resolveall.mjs` |
| Years, degree, licence on the resume, language | Calculated from dated roles, or read from the record | `knowledge.mjs` |
| Open-ended "why this role / employer" | Written in-house from the posting and the verified record, then checked with `writtenSound` | `prose.mjs` |

## Still the person's, case by case (not one-time facts)

These are asked per posting. They are never answered from a preference, prose or an acknowledgement
(`legaltopic.mjs`):

- criminal history;
- security clearance;
- termination;
- non-compete;
- conflicts of interest;
- U.S. person under ITAR/EAR;
- an age above 18 without a date of birth;
- self-ID on a list with no decline line;
- prior employment at acquired or predecessor companies.

## The 12 written questions

The 12 "a written question nothing on file answers" postings are filed `help_reason = error`, not
`incomplete`: the form refused them after Submit was pressed, the form still standing, so nothing went and the
press came off the record (`apply.mjs` clears `submitted_at` on `formRefused`; `submitgate.mjs`).

**cl/ans: they are now in the Resolve All pass** (`refusedback.mjs`). Where every notice the form gave is a
question's own label, the pass reads those questions and answers them as any other: written ones by the in-house
writer (`prose.mjs`), from the person's own resume lines and the posting, checked as the applier checks before
typing. It releases the posting **once** (`reoffered_for = refused-written`), and only with every guard null
(applied, confirm_state, confirmed_at, send_hold, submitted_at). A story only the person can tell ("tell us about a
time", "why are you leaving") stays theirs. The analyzer line says how many are read in and how many are settled.
