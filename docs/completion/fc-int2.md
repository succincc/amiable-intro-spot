# fc-int2: integration certification and Absolute Autonomy completion (agent INT), 1-2 Dec 2026

Branch `fc/int2`, release D's integration base. Database prefix `int_`, PostgREST port 3103, migration range
20261204120000-20261204129999 (none used: no migration from this agent). Resumed at 11:47 PM ET from ccb7f2a with
the predecessor's uncommitted form-intelligence work, reviewed, fixed and finished (c0048be).

Status words: built / tested-isolated / production-verified / blocked / awaiting-owner. Nothing here is live.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1.1 | Merge origin/main into fc/int2 | main cf45230 in; nothing of main lost | done | 7354125 (conflicts were both-added hunks; resolution = ours, identical to c0048be for apply.mjs/unit.mjs) |
| 1.2 | checks + loadtest + e2e (with_migrations=true) green | all three success on the head | see "CI runs" | |
| 1.3 | Real regressions investigated, never rerun blindly | each failure read and fixed at the cause | done | checks 46580044628: (a) selftest expected null for unchosen self-ID: owner decision changed the answer, expectations updated with the reason; (b) intel-review: cleanLabel dropped "pa0001)?" (a posting code) as a machine name: machineToken narrowed; then "U.S." dropped: dotted-id rule narrowed; (c) selftest "workday: six screens": fixture postings had no `source`, so "How did you hear about us? Search source" (owner case 1) correctly waited; fixtures now carry their record's source (`withSource`) |
| 1.4 | NJ websites merge 73adf3f certified independently | its own tests and synthetic pipeline pass | tested-isolated | RELEASES.md D: py_compile, both selftests, synthetic natcold pipeline exit 0, restore PASS (hashes 9, checksums 13, personal columns 0) |
| 1.5 | Every `process.features?.typescript` block RUNS AND PASSES on Node 22 | local evidence | tested-isolated | Node 22.23.5: unit 1045/1045; with TypeScript stripping off (as Node 20): 1034/1034; the 10 guarded checks (receiptgap 1, assessment lane 1, mail corpus/rejections 8) ran and passed |
| 1.6 | All D migrations apply in order on cmp_tpl2; schemacheck 0 behind | 0 failures, idempotent, 0 behind | tested-isolated | int_rd from cmp_tpl2: 35 migrations from 20261129110000 (20261201150000 held) 0 failures; 9 B/C/D files again 0 failures; schemacheck --db: 0 errors, 0 missing, 0 behind (types.ts entries added from the built database) |
| 2.1-2.13 | The owner's 13 production questions, each a unit test | each passes | tested-isolated | unit "int2 case 1..13" (14 checks); see table below |
| 2.14 | Form intelligence in the reader | labels from label-for, aria-label/labelledby/describedby, legends, table headers, nearby text; non-application fields dropped; optional vs required | built, tested-isolated | apply.mjs readLabel (legend, column header, describedby when every name is a machine name), FIELD_PLACE + notApplicationField in the required-field check, "(optional)" boxes not required; questionnaire.ts uses formintel.ts personItem |
| 2.15 | Backlog cleanup for all approved users: report-only + --apply, idempotent | counts only | built, tested-isolated (unit stub); production slot requested | questionclean.mjs; audit.yml (answers) runs the report; answers.yml `clean: report|apply` by hand |
| 2.16 | Acceptance counts of the 170 | unnecessary / misclassified / answerable / required; released vs submitted separately | awaiting slot | the report prints exactly these; "released earlier and sent since" separately |
| 2.17 | Canary run 46579476108 (coordinator, 12:35 AM ET) | which "required answer missing" are reader defects | done | b5321af: embedded Paylocity (state + address empty x12), react-select read twice, time zone and contact method from the record; the rest are unconfirmed facts (sponsorship, over 18, background, relocate) and statements (0 of 4 answered) |
| 3.1 | Resolve All & Resume Applying for every approved member, and in rounds | resolveAll / getResolveStatus / getStanding / setStanding; the round's pass feature-detected | built (A1), extended | standing keys age_21, privacy_notice, site_terms (engine + panel, parity unit check) |
| 3.2 | Unchosen optional self-ID -> decline option (owner decision granted) | in the pass and the applier; never substantive; "ask me" respected | built, tested-isolated | declineUnchosen on unless SELFID_DECLINE_UNCHOSEN=0; apply.mjs intel wait -> unchosenDecline; selftest + bench keys updated |
| 3.3 | Slot (a): audit of the 214 answer-blocked postings | resolvable now / releasable / must-ask | prepared | audit.yml only=answers on fc/int2 |
| 3.4 | Slot (b): old professional-response fallback in SENT applications | code path, date range, records; report-only | prepared | fallbackaudit.mjs logs (public logs, no production DB); finding: the fallback (ats.mjs composeAnswer) is still main's live path whenever the free models refuse |
| 4 | docs/RELEASES.md; LOVABLE-RELEASE-B/C/D.md | in LOVABLE-COMPLETION style; never 20261201150000 | done | docs/ |

## The thirteen questions (unit.mjs "int2 case ...")

| # | Question | Now |
|---|---|---|
| 1 | How did you hear about us? Search source | the posting's discovery source (jobs.source, else a job board's address): employer feed -> the company-website line; a board -> that board's line or the boards' line; unknown -> the person's standing words, else asked once (`standing:how_heard`); never guessed |
| 2 | application[process_information] | read as "process information" (wrapper dropped), classified as a privacy-notice consent -> `standing:privacy_notice`; the live reader now reads the legend / column header / describedby for such boxes |
| 3 | Are you 21 or older? | date of birth on file (never typed) or the standing answer `age_21`; never from "18 or older" |
| 4, 5 | Desired hours per week; between 1 and 40 | the confirmed availability's hours, inside the form's range, else `availability:profile` |
| 6 | Citizenship | only a citizenship the person said (provenance), never from work authorization or place; else `profile:citizenship` |
| 7 | acceptTermsAndAgreements | "accept terms and agreements" -> the site's terms for applying: acknowledged under the person's authorization to apply (START), as on main, with the category counted and the words read kept as a hash (owner rule 7 as the coordinator set it, 2 Dec). Beyond applying (interviews recorded, an AI tool): only on a dated standing answer. Arbitration, check or test authorization forms, third-party sharing, money: the person's. Marketing and texts: never. The same rule at every box the applier used to tick (application consent groups, account creation, iCIMS notice, UKG registration) |
| 8 | Citizen of the European Union? | Yes where the said citizenship is an EU country; No only with the one-time "no other citizenship" statement; else `statement:other_citizenship` |
| 9 | Do you have your New Jersey LBA? | Yes where the resume names it; No only with `licences_complete`; else that one statement |
| 10 | enter search query q | never a question (label, and on the live page its search form / role=search / nav / banner) |
| 11 | middle name middlename middlename | "middle name"; the name record's own middle name or a written middle initial; an optional box stays blank; never invented |
| 12 | overall result (gpa) gradeaverage gradeaverage | "overall result (gpa)"; the resume's one stated GPA; else asked; never invented |
| 13 | Previous employment with CVS Health or its affiliates | read as "Have you previously been employed by ..."; No only with a confirmed-complete history in the group wording; Yes from a known affiliate (Aetna) on the history; else `statement:resume_complete` |

## Owner decisions applied (granted 1 Dec)

- Discovery source: the posting's actual source. Self-ID nobody chose: the form's decline (switch `SELFID_DECLINE_UNCHOSEN=0` turns it off).
- Terms (rule 7, corrected by the coordinator on 2 Dec): routine acknowledgements within applying keep main's behaviour
  (with category and evidence); consents beyond applying need one dated standing answer (`interview_recording`,
  `ai_screening`); binding or check/test authorization forms, third-party sharing and money are the person's; marketing never.

## CI runs (fc/int2)

See docs/RELEASES.md "D certification runs".
