# fc-mail: rejection intelligence and mail accuracy (Operation Absolute Autonomy, parts 8 and 9)

Branch `fc/mail`. The owner wrote: "I am receiving rejection emails, but I
am not confident that all are being identified and reflected in the panel."
These are the changes, the measurements and what is still open. Everything
here reads mail as untrusted text: fixed rules only, nothing from a message
goes to a model or changes what is sent or to whom, and nothing is ever sent
to an employer.

## Status by item

| # | Item | State | Where |
|---|---|---|---|
| 1 | Rejections read only on the sentences that decide something (conditional receipt language and quoted text set aside); 40+ rejection wordings | implemented, certified (synthetic) | `src/lib/classify.server.ts` `rejectionOf`, `REJECT`, `NOT_A_DECISION` |
| 2 | Kinds: `position_closed` (the employer withdrew the job; category rejection), `status_update` (still reviewing, on hold, a timeline; no decision), recruiter inquiries told apart, job alerts and newsletters, codes for candidate accounts only, non-job "applications" (a card, a loan) | implemented, certified (synthetic) | `classify.server.ts` `CLOSED`, `STATUS_UPDATE`, `INQUIRY`/`COLD`, `JOB_ALERT`, rule 4c, `NOT_A_JOB`; `emailKind` |
| 3 | Labelled fictional corpus: 248 tuned (35 of them review cases) + 43 held out (spent) + 125 in a second held-out set (first reading 58.4%, after fixes 97.6%; section 1) | implemented | `loadtest/mail-corpus.mjs` (`heldOut2Corpus`); `node mailaudit.mjs corpus [tuned\|heldout\|heldout2]`; `src/lib/mail-corpus.test.ts` |
| 4 | Employer and application matching for decisive mail: conversation (thread), requisition number, title (as the employer writes it), only application at the employer; otherwise none | implemented, certified (synthetic) | `src/lib/mailstatus.ts` `placeDecisive`; used by `email.server.ts` ingest and the reconciler |
| 5 | A recruiter's first word about a role is filed under no application (it used to move a matched application to interview) | implemented, certified (synthetic) | `email.server.ts`, `isColdInquiry` |
| 6 | Status precedence offer > interview > rejected > applied, kept by the database; a rejection after interview counts only for the same application, only when newer, and only in a stronger wording | implemented, certified (local Postgres, every migration) | migration `20261202150000_mail_outcomes.sql` (`sync_job_from_email`); `mailstatus.ts` `ruling`; `loadtest/mail-outcomes.test.sql` |
| 7 | Duplicate prevention: one status move per application; re-reading a rejection writes no second event; the reconciler never moves a message from one application to another | implemented, certified (SQL test, vitest) | same |
| 8 | Retrospective reconciliation, report by default, `--apply` through `public.mail_reconcile` with provenance on `job_events.detail`, idempotent | implemented, certified (SQL test, vitest, unit, end to end on the local stack) | `rejectaudit.mjs`; migration `20261202150000` |
| 9 | Rejection timestamps and analytics for the panel | implemented (server function); interface needs the Lovable prompt below | `src/lib/rejections.ts`, `rejections.functions.ts` `getRejections` |
| 10 | Production audit (counts only) | built; NOT RUN. Production recovered at 02:57 UTC, but the hold stays until the coordinator grants a slot. Dispatches in section 4 | `mailaudit.mjs`, `rejectaudit.mjs`, `mail.yml` input `audit` |
| 11 | Notices gate diagnosis | diagnosed from code and public logs; production confirmation step built, not run (hold) | below; `mailaudit.mjs notices` |
| 12 | Daily catch-up: an urgent message an older reader passed by is recorded (never emailed) | implemented, certified (synthetic) | `urgent.server.ts` `catchUp`, step 1b |
| 13 | An offer worded "we will be extending you an offer" was read as a strong rejection, which could close an application at interview. Negation is now required | implemented, certified (synthetic) | `classify.server.ts` `REJECT`; `mail-corpus.test.ts` |
| 14 | Mail received during downtime: there is no cursor to skip mail; ingest is exactly once after recovery; the 6-hour cron window is the gap | verified, certified (vitest with a failing database); the gap is reported to fc/resilience (orchestration), not changed | `src/lib/mail-downtime.test.ts`; section 9 |
| Live | Nothing in this branch is live until the coordinator merges, Lovable publishes, and the migration is applied | none live | |

## 1. The reader

### Why the old rule missed rejections and invented some

The old reader had one rejection rule of 14 phrases, tested on the whole
message. On the corpus (`node mailaudit.mjs corpus` with main's reader as
the baseline) it read 43% of rejections as rejections; of the 152
messages that are not rejections it read 14 as rejections, 9 of them
receipts (of 37). Two causes:

- **Too few wordings.** "We have chosen to move ahead with another
  candidate", "the role has been offered to another candidate", "your
  application was not shortlisted", "we are going to pass", "after much
  deliberation the team has selected a different candidate", "Status: Not
  Selected", "we have filled the position with a candidate whose skills
  better align", "we won't be progressing your application"...
- **Conditional receipt language.** "If we decide not to move forward with
  your application, we will let you know", "If you are not selected, we will
  keep your resume on file", "If you have not heard from us within 30 days,
  please assume we have decided to pursue other candidates" were all
  rejections to the old rule ("not to move forward", "keep your resume on
  file", "pursue other candidates").

### What it does now (`rejectionOf`)

1. Quoted spans are removed (a newsletter quoting "we have decided to move
   forward with other candidates" is not one).
2. The text is split into sentences (soft line wraps joined first), and a
   sentence that leaves the outcome open or speaks of other applicants is set
   aside: "if / should / unless / in the event / whether ... not / decide /
   unsuccessful / other candidates", "unsuccessful candidates", "candidates
   not selected", "only candidates selected ... will be contacted", "will not
   be contacted / notified", "assume that we", "whether or not".
3. On what remains: a withdrawn job (`CLOSED`: cancelled, withdrawn,
   eliminated, no longer available, no longer hiring for, decided not to fill,
   without making a hire, hiring freeze, closed by the hiring team) is kind
   `position_closed`; otherwise one of the `REJECT` phrasings is a rejection.
   "The position has been filled" is a rejection only when written to the
   applicant about their application (`ABOUT_YOU`), not news of a hire.
4. It reports `afterInterview` when the words speak of an interview held (for
   counting; the status rules go by time, below).

`classifyEmail` asks `rejectionOf` before any other rule, then: a job alert or
newsletter (not a receipt, asks for no time) is "other"; the older rules
(offer, interview, action needed, receipt) as before, with the "next step"
interview rule narrowed to a next step that is a conversation; then a status
update with no decision is filed with the receipts (kind `status_update`), and
a recruiter's first word is an interview-category inquiry (kind
`recruiter_inquiry`). Personal-mail phrases ("are you available", "I'd love to
meet") now need hiring words to be an interview, so a friend's message is not
stored.

### Accuracy on the labelled corpus (fictional; counts are messages)

Recall: of the messages labelled with a class, the share read as that class.
Precision: of the messages read as a class, the share labelled with it.
"Before" is main's reader at `1ae836b`.

Tuned set, 231 messages when this table was made (the rules were written
against it; the last 18 are the review sets below). It is 248 since the third
review set was added (see "Second held-out set"), and all 248 still read right:

| class | n | recall before | recall after | precision before | precision after |
|---|---|---|---|---|---|
| rejection | 65 | 43.1% | 100% | 58.3% | 100% |
| position_closed | 14 | 0% | 100% | n/a | 100% |
| receipt (incl. conditional) | 37 | 73.0% | 100% | 48.2% | 100% |
| status_update | 20 | 0% | 100% | n/a | 100% |
| interview | 20 | 50.0% | 100% | 90.9% | 100% |
| recruiter_inquiry | 8 | 0% | 100% | 0% | 100% |
| assessment | 16 | 56.3% | 100% | 100% | 100% |
| verification_code | 10 | 30.0% | 100% | 75.0% | 100% |
| offer | 11 | 81.8% | 100% | 90.0% | 100% |
| other (newsletters, alerts, personal, commercial, tricky negatives) | 30 | 93.3% | 100% | 31.8% | 100% |
| all | 231 | 49.4% | 100% | | |

Review negatives (9, written to attack this branch's own broadest phrases:
"Unfortunately, we are not able to respond to every applicant", "we are
unable to offer visa sponsorship", "your payment was unsuccessful", "your
interview for the position has been cancelled", "start your new job", "we
will not be scheduling interviews until January", "continue searching our
open roles", "not able to offer relocation assistance"): main read 6 right;
this branch's first version read 1 right, because its widened phrases made
receipts into rejections. The phrases were narrowed (each now needs the
person or their application as its object, an interview cancelled is an
update, "keep looking" needs someone to have decided it), and all 9 are read
right with no other message changing. A second review set (7: "we found a
different time", "still interviewing other candidates", "continuing with other
interviews", "we will contact candidates who better match", a job board's
"Not the right fit?", "we regret to inform you that your interview has been
rescheduled", "we regret that we are not able to respond to each applicant"):
main 3 right, this branch 1 before narrowing, 7 after. A third pair ("we
regret to inform you that we are unable to proceed with your interview on
Monday ... please pick another time"; an offer saying "if you decide not to
accept"): the first was read as a rejection, now an interview; an interview,
call or meeting as the object of "unable to proceed with your" is not the
application.

Held-out set, 43 messages written after the tuning, measured once before any
rule was changed for them (the honest generalisation figure):

| | before (main) | after, first reading | after the general fixes it showed |
|---|---|---|---|
| all classes | 39.5% | 72.1% | 100% |
| rejection recall | 25.0% | 58.3% | 100% |
| rejection precision | 75.0% | 100% | 100% |
| receipt recall | 100% | 100% | 100% |

The first reading missed rejections worded "decided against moving forward",
"decided to focus on candidates with", "opted for a candidate who", "the
panel has recommended another applicant", "we don't think it's the right
match": each fix was made general (the phrase family, not the sentence), and
the held-out set is no longer held out. Expect real mail to sit between the
first reading and the tuned figure until the production audit (section 4)
measures it; precision held at 100% on both sets, which is what protects
interviews and offers.

### Second held-out set (125 messages, 1 Dec 2026)

The first held-out set was spent once its misses were fixed. So a second
set was written on 1 Dec 2026, after all tuning: 125 fictional messages.
It was committed (`f9b9685`) before any reader read it. It was then read
once by this branch's reader as it stood (`f08f6b6`), with main's reader as
the baseline. It covers:

- 37 rejections in uncommon wordings: British civil-service, ATS status
  lines, after an interview, casual, quoted replies, legal footers, a "we
  have filled this position" with job links beneath;
- 18 receipts, conditional ones included;
- 8 jobs cancelled or withdrawn;
- 8 updates, including interviews called off;
- 12 interviews, 6 recruiter inquiries, 9 assessments, 6 codes and 6 offers;
- 15 job alerts, newsletters and look-alikes (a mortgage, a flat, a
  scholarship turned down).

| class | n | main | this branch, first reading | after the general fixes |
|---|---|---|---|---|
| all | 125 | 31.2% | **58.4%** | 97.6% |
| rejection recall | 37 | 5.4% | **48.6%** | 100% |
| rejection precision | | 28.6% | 94.7% | 100% |
| position_closed | 8 | 0% | 62.5% | 100% |
| receipt recall / precision | 18 | 77.8% / 41.2% | 88.9% / 59.3% | 100% / 100% |
| status_update | 8 | 0% | 25.0% | 100% |
| interview | 12 | 16.7% | 33.3% | 91.7% |
| recruiter_inquiry | 6 | 16.7% | 16.7% | 100% |
| assessment | 9 | 22.2% | 55.6% | 88.9% |
| verification_code | 6 | 33.3% | 50.0% | 83.3% |
| offer | 6 | 50.0% | 66.7% | 100% |
| other (precision) | 15 | 86.7% (18.8%) | 100% (30%) | 100% (83.3%) |

The honest generalisation figure is the first reading. On wordings the
reader had not seen, it found about half the rejections (18 of 37). 10 of
the 19 it missed were read as "other". The ingest drops "other" mail that
has no application, so those rejections would never have reached the
panel. 8 were read as receipts, and 1 as an interview: "we are not in a
position to invite you to interview". None of its rejections was a receipt,
an interview or an offer. The one rejection it gave wrongly was a job
withdrawn, read as a plain no.

What it missed, by family (each fixed as a family, not as a sentence):

- "decided to close / decline your application";
- "did not select you"; "did not progress / make it through to the next
  round";
- "no longer considering your application"; "not in your favour";
- "rated ineligible"; "removed from consideration";
- "not in a position to invite you"; "gone in another direction";
- "an internal hire"; "move on with other folks";
- status lines "'Rejected'" and "Not Referred"; "we have filled this
  position";
- jobs withdrawn as "not move forward with filling", "will not be recruited
  to", "funding was not approved".

Outside rejections, the misses were:

- interviews called off, still read as interviews;
- recruiters' first words with no hiring noun ("would you consider a move";
  "saw your resume on Indeed");
- interviews worded as reminders, shortlists, final rounds, screening calls
  and "times you're free";
- a coding exercise, a case study, a typing test;
- a portal's "your offer is ready", "written offer to follow";
- a Workday security code, a phone verification.

The 3 still misread are deliberate (`mail-corpus.test.ts` `KNOWN`):

- a thread reply with no hiring word of its own ("could you do Wednesday at
  4 instead?");
- an assessment reminder that names no hiring word (a bare "assessment" is
  also a tax's);
- a passcode with nothing to say whose it is. A bank's code is not stored.

**A defect beyond the set.** `REJECT` held the alternative
`be (offering|extending) (you )?an? (offer|interview|position)` without a
negation. As a result, "we will be extending you an offer" and "we will be
offering you an interview" were read as strong rejections. Against an
application at interview, that rejection would have closed it. Negation is
now required. 13 (above).

**Self-review.** 17 look-alikes were written to attack the new phrases, as
the earlier review sets did, and measured before narrowing. The first
version read 4 of them right (f08f6b6 read 10, main 13). Its new phrases
had made 6 messages rejections, among them:

- "once we have filled this position we will notify";
- "if you wish to be removed from consideration";
- "we are not in a position to offer visa sponsorship";
- "sorry you did not make it to our career fair";
- "the exchange rate is not in your favor".

They were narrowed, each now needing the person or their application as
its object. Two older over-broad rules were also fixed:

- the `[A-Z][a-z]+` slot in "take our ... test", which the `i` flag turns
  into any word ("take our free typing test" was an assessment);
- "thanks for your interest" and "pleased to offer" counting outside
  hiring mail ("20% off" was an offer).

All 17 are right now and are in the tuned set. The tuned set (248) and the
first held-out set (43) stay at 100%, and the second set is now a
regression set, not a held-out one. Expect real mail to sit between
the first reading and these figures. The production audit (section 4) is the
measure.

## 2. Which application, and what it may do

### Placement (`mailstatus.ts placeDecisive`)

A rejection closes the application it is filed under, so it is given one only
on firm evidence, in this order: the Gmail conversation already holds exactly
one application at that employer; the requisition number quoted
(`requisitionIds`); the title as the employer writes it (no "(Remote)", no
" - Austin, TX", no requisition number) where only one application at the
employer has it; the only application at that employer. Otherwise it stays
with none: "several applications at this employer, the message names none".
The old matcher gave such a rejection to the newest application at the
employer, which closed a live application half the time at an employer with
two. The ingest (`email.server.ts`) uses this for every rejection; a
rejection already filed keeps its application when read again (no churn).

### Status precedence (database and code agree)

offer > interview > rejected > applied / waiting.

- A rejection never touches an offer.
- A rejection moves an interview to rejected only when it is filed under that
  same application (firm placement above) AND it arrived after every
  interview or offer message of that application AND after the application
  was last moved to interview (`job_events`). Before this, a rejection after
  an interview was never recorded at all (the trigger refused any move from
  interview).
- An interview is closed only by a rejection in one of the stronger
  phrasings ("we have decided not to move forward", "you were not
  selected", "we have chosen another candidate", "the role has been offered
  to another candidate"). A softer one ("unfortunately", "it is not the
  right fit", "we are going to pass", "does not meet the requirements") is
  the kind the review sets showed to misfire; against an interview it is
  filed with no application and left for the person (ingest and
  reconciler; `rejectionOf(...).strong`, `REJECT_SOFT`). 2 of the corpus's
  77 rejections are worded only softly; neither speaks of an interview.
- A rejection older than the interview changes nothing.
- A rejection for another application never touches this one: it is never
  given this application.
- An application already rejected is not written again (no second event).

Migration `20261202150000_mail_outcomes.sql` replaces `sync_job_from_email`
with this rule (everything else in it as `20261128020000` left it) and adds
`public.mail_reconcile`. Additive and idempotent: two functions, no table or
column changes, no row changes. `mail_reconcile` is SECURITY DEFINER with
`search_path = ''`, schema-qualified, uses `public.app_uid()`, refuses anyone
who is not `public.is_active_member()`, is revoked from public and anon, has
no EXECUTE and no temporary tables.

Certified on a local Postgres 16 with the production structure and every
migration (`loadtest/mail-outcomes.test.sql`, all passed): a rejection closes
a sent application; never an offer; an older rejection leaves an interview;
another application's rejection never touches it; a newer one of its own is a
rejection after interview with one event; read again, no second event;
`mail_reconcile` refused signed out and without a workspace, files a
misfiled rejection and moves it with provenance, gives an unattached one its
application, never moves a filed message to another application, never moves
an offer, cannot reach another person's mail, and changes nothing the second
time. The migration applied twice changes nothing; `loadtest/dbsec.test.sql`
(run as `loadtest.yml` does) passes with it. To add to CI: a step running
`psql -d <db with every migration> -v ON_ERROR_STOP=1 -f loadtest/mail-outcomes.test.sql`.

## 3. The reconciler (`rejectaudit.mjs`)

```
node forusers.mjs rejectaudit.mjs            # report only (default)
node forusers.mjs rejectaudit.mjs --apply    # write what the rules allow
```

Per person, from their own rows (forusers.mjs, signed in as each person in
turn), the last `REJECTAUDIT_DAYS` (default 365) of inbound mail read again.
For each message now read as a rejection or a withdrawn job: its placement
(kept, attached, held, unmatched, with why), the ruling by the precedence, and
whether the message must be filed again. A message the old reader filed as
the interview (or offer) that put the application there is judged as the
trigger will treat it: filing it as what it is takes the status back first
(reported as "interview (this message, misread) -> rejected"). One status
move per application at most (its latest allowed rejection).

With `--apply`, each change goes through `public.mail_reconcile`, which
checks the same rules again on the rows as they are. A rejection that names
no single application (several at that employer) is filed as a rejection
under none, so the inbox shows it under "Not selected"; no status moves. Without the function
(migration not applied) it writes nothing and says so. It never sends
anything, never writes to an employer, never marks anything sent, never
resubmits. A second run plans and writes nothing (unit and vitest tests run
it on its own result). The `job_events` row of each move carries `detail`:
`{by: "rejectaudit", message_id, kind, rule, from, after_interview, mail_at}`.

Not applied by the reconciler (reported only): other category changes
(an interview on file now read as a receipt, a rejection on file now read as
a receipt). The second would need a decision about restoring the
application; it is counted so the coordinator can decide.

Certified end to end on the local stack (PostgREST 12.2.3 behind the
stand-in sign-in, every migration, `forusers.mjs` signing in as the owner
and naming each person, made-up mail for two people): the report planned 3
moves for person 1 (interview -> rejected after interview, in the
interview's own conversation; applied -> rejected; applied -> rejected
[position closed]) and 1 for person 2, held the offer, left the Acme
rejection that names neither of two applications with none; `--apply` made
exactly those moves (`moved` 3 and 1, `filed` 1 on the offer's message with
its status kept, `filed: no application` 1), wrote 4 `job_events` rows with
provenance, left the second Acme application and the offer untouched; the
report and `--apply` run again planned and wrote nothing.

**To run after certification:** migration 20261202150000 applied, then from
a checkout of main with the verify.yml environment (SUPABASE_URL,
SUPABASE_ANON_KEY, APPLYPILOT_EMAIL, APPLYPILOT_PASSWORD):
`node forusers.mjs rejectaudit.mjs` (read the counts), then
`node forusers.mjs rejectaudit.mjs --apply`, then the report again (must say
0 status changes, 0 messages to file again). `mail.yml` never runs `--apply`.

## 4. Production audit

**Not run: production hold.** Two read-only runs dispatched at 02:06:36 UTC
(mail.yml on fc/mail, 46558544520 mailaudit and 46558547709 notices) were
cancelled within 30 seconds when the coordinator's hold arrived; the audit
step ran about 16 s and may have made one or two sign-in attempts. Nothing
was written; no person's round completed.

Production recovered at 02:57 UTC. The hold stays on until the coordinator
grants a slot. Then run two jobs at most, read-only, counts only, in this
order:

```
gh api repos/succincc/amiable-intro-spot/actions/workflows/mail.yml/dispatches -f ref=fc/mail -f 'inputs[audit]=mailaudit'
gh api repos/succincc/amiable-intro-spot/actions/workflows/mail.yml/dispatches -f ref=fc/mail -f 'inputs[audit]=notices' -f 'inputs[build]=10075e8'
```

A third, when a slot allows, gives the reconciler's plan alone:

```
gh api repos/succincc/amiable-intro-spot/actions/workflows/mail.yml/dispatches -f ref=fc/mail -f 'inputs[audit]=rejectaudit'
```

`mail.yml` never runs `--apply`. The reconciliation itself (`--apply`) waits
for two things: the migration `20261202150000` on production, and the
coordinator's word. Until the audit runs, there are no production counts of
what it would change.

`mailaudit` prints per person: messages on file (and with their words), the
table of stored class against class now, status-moving readings that change,
rejections on file now read as something else, rejections missed (filed as
something else, or with no application), placement, the status changes the
rules allow by transition, those held back by the precedence, the
protection count, mail matched to no application by why, days from
sending to rejection, and how firmly interview and offer mail is filed (an
interview filed on the employer's name alone at an employer with several
applications moves one of them to interview; reported, its placement not
changed here). `rejectaudit` prints the reconciler's plan alone.

Stored messages carry their bodies (`emails.body`), so no Gmail re-read is
needed for what is on file. What the audit cannot see: mail an older reader
filed as "other" with no application, which the ingest drops and never
stores. Re-reading Gmail for it through the panel's sync route is not
read-only (it ingests and sends approved replies), so it was not used. A
read-only Gmail route would need a publish; not built.

## 5. The notices gate (noticecheck.mjs): the 1 missed assessment of 11

**Diagnosis: the older live build's "online assessment" reading.**

- The gate ran in verify run 46551017091 (01:09 UTC, main at 96646bb). The
  same run's release check said "live 2026-11-30-976586299654; behind". That
  marker is commit `10075e8` (stamped 20:52 UTC 30 Nov), which does NOT
  contain `a6d9889` (21:52 UTC 30 Nov: "Next step: online assessment" and
  "complete our online skills assessment" are assessments). So the pass that
  recorded the rows ran the older reader, and the gate judged with the newer.
- Between `10075e8` and `96646bb` the mail reader changed in exactly two
  places: those two rules (`classify.server.ts`) and `aiPolicy`
  (`moments.ts`, which does not decide urgency). `urgent.server.ts`,
  `urgent.ts`, `deadline.ts`, `schedlink.ts`, `replykind.ts` did not change.
  The gate only counts a message stored as interview, offer or action needed
  that has no row. The shape that fits: a "Next step: online assessment"
  message from an automated sender, stored as an interview by the old
  reader; the old `urgentOf` finds nothing (an interview from a no-reply
  address with no time or link to a scheduling page), the new one finds an
  assessment. Reproduced with both builds' own code:
  `stored by the then-live reader: interview | then-live urgentOf: nothing | main urgentOf: assessment`.
- The build live now (`1ae836b`, matched by its release marker at 02:06 UTC)
  contains the fix. But a reading judges a message only within 72 hours of
  its arrival. If the missed message was over 72 hours old when the fixed
  build went live, no reading would ever record it, and the gate would keep
  counting it as missed for about 18 days (the gate reads 18 days of mail).

**What makes the gate pass, without loosening it:** the missed message must
get its row, recorded by a reader that sees it.

1. Publish fc/mail's `urgent.server.ts`. Its daily catch-up (step 1b, at the
   first reading in the 07:00 UTC hour) judges the last 14 days of asking
   mail with no row, as each message would have been read on arrival, and
   records each urgent one: recorded only while notices are not live, never
   emailed or reminded (older than 72 hours), at most 25 a day.
2. After the next 07:00 UTC reading, run verify (or mail.yml
   `audit=notices`). The gate needs: missed 0, wrong 0 (or each explained),
   no message with two rows, no conversation told twice by one sender, and at
   most 6 emails at the first live reading. The `notices` audit runs
   `noticecheck.mjs` with this branch's reader, then explains each miss: its
   reading by the recording build and by this branch, its age, and whether
   only the catch-up can record it.
3. Expect this branch's reader to raise the counts, not the misses: it calls
   more messages assessments ("thank you for applying; the next step is an
   online assessment") and fewer interviews ("we will be in touch about next
   steps" is an update). Messages that become urgent are recorded by the
   catch-up. Rows the old reader recorded that this one reads as a receipt or
   a rejection show as "wrong by a fixed rule". Each of those is the old
   reader's error, explainable from the `notices` audit output. The gate is
   not changed.

**Recording latency.** From the first backfill, the median time from storing
a message to recording its notice row was about 23 h. That figure comes from
the backfill: rows recorded for messages stored before notices existed. It
is not how long a live reading takes, which records within one reading of
storing. It matters to the gate in two ways:

- A message still inside its 72 h is judged again at the next reading, so a
  gate run soon after a deploy can count as missed a message that the next
  reading records. Judge the gate after a full reading cycle, not straight
  after a publish.
- A message past 72 h is recorded only by the daily catch-up (step 1b). Its
  latency is up to a day, by design. So the gate should run after the 07:00
  UTC reading that follows the publish.

Neither changes the gate's bar.

Gap seen in passing, not changed: an assessment invitation that names a
provider but has no link and no stated deadline ("You have been invited to a
HackerRank test ... It expires in 72 hours") produces no notice under either
build, because `momentOf` gives it no assessment moment.

This session's reader changes (section 1) read more mail as assessments: a
coding exercise, a case study, a typing test, a reminder of an unfinished
one. They also read an interview called off with no new time as an update,
not an interview. The first raises what the catch-up records. The second
stops a called-off interview from asking for a notice. Neither makes the
gate count a miss without a row being due.

## 6. Dashboard and inbox: the Lovable prompt

The server function exists (`getRejections`); only the interface is needed.
Exact prompt:

> Publish from main. Apply the migration
> `supabase/migrations/20261202150000_mail_outcomes.sql` (two functions:
> `sync_job_from_email` keeps offer > interview > rejected > applied, and
> `mail_reconcile`). Do NOT apply
> `supabase/migrations/20261201150000_urgent_notices_live.sql`.
> Do not edit any file in `src/lib`. Interface changes only:
>
> 1. Dashboard (the journey home): add a "Rejections" card. It calls
>    `getRejections()` from `@/lib/rejections.functions` (POST, no input) and
>    shows: the total; "after an interview" (`afterInterview`); "position
>    withdrawn by the employer" (`positionsClosed`); "last 7 days" and "last
>    30 days" (`last7`, `last30`); a row of 8 small bars from `byWeek`
>    (`week` is the Monday's date, `n` the count; label each bar with the
>    date on hover); "typically N days after applying"
>    (`medianDaysAfterApplying`, hidden when null); and, when `unplaced` > 0,
>    the line "N rejection emails could not be tied to one application (you
>    applied to more than one role at that employer). See Inbox, Not
>    selected." Below, the five most recent from `recent`: company, title, the
>    date of `at` (relative, full date on hover), and a badge "Position
>    closed" when `kind` is `position_closed`, "After interview" when
>    `afterInterview` is true. Empty state: "No rejections recorded." Refresh
>    it when the `emails` or `jobs` data refreshes.
> 2. Jobs page: next to the "Rejected" status, show the rejection date from
>    `getRejections().recent` matched by `job_id` (when present), and show
>    "Position closed" instead of "Rejected" when that item's `kind` is
>    `position_closed`. Keep the "Rejected" filter as it is.
> 3. Inbox: in each row, after the subject, a small muted label from
>    `emails.kind`: rejection "Not selected", position_closed "Position
>    closed", status_update "Update", recruiter_inquiry "Recruiter",
>    interview_invitation "Interview", assessment "Assessment",
>    verification_code "Code", acknowledgement "Receipt", offer "Offer"
>    (nothing for other kinds). For a row in the "Not selected" tab with no
>    application (`job_id` null), show "Not tied to an application" in muted
>    text where the company is shown. Never hide a rejection and never mark
>    one read automatically.
> 4. Nothing on these views sends email or writes to the database, apart
>    from the inbox's existing "mark read".

## 7. Privacy and isolation

- Every production read goes through `forusers.mjs`: signed in as the owner,
  naming each approved person in turn, so the database shows each round only
  that person's rows. No step reads another person's mailbox; no Gmail read
  is made at all.
- Public logs carry counts and the reader's own fixed rule labels only
  (a stored `classify_why` is printed only when it is a plain label); never
  an address, subject, name, body or link.
- `mail_reconcile` touches only the caller's own rows; the SQL test proves
  another person's message reads as "not found".

## 8. Tests

As of 1 Dec 03:12 UTC, at the head of fc/mail:

- `npx vitest run src/lib/`: 102 files (94 passed, 8 skipped), 953 tests
  passed, 40 skipped.
  - New this session: `mail-downtime.test.ts` (3: nothing filed while the
    database is down; exactly once after recovery; a partial outage
    re-placed).
  - `mail-corpus.test.ts` now covers the second held-out set and the third
    review set. Only the 3 known messages are misread. It never reads an
    offer or interview worded "will be extending" as a no, and reads an
    interview called off with no new time as an update.
  - Earlier: `mailstatus.test.ts`, `rejections.test.ts`, the ingest cases
    in `email-ingest.test.ts`, the catch-up cases in
    `urgent-server.test.ts`.
- `node unit.mjs`: all 851 passed.
- `npx tsc --noEmit`: clean.
- Lint:
  - the engine scripts (`mailaudit.mjs`, `rejectaudit.mjs`,
    `loadtest/mail-corpus.mjs`) pass CI's rule;
  - the new test files pass `eslint`;
  - `classify.server.ts` has no rule findings. It has prettier findings
    only: 58, against 56 already there before this session. It was not
    reformatted wholesale.
- e2e on a local stack (PostgREST 12.2.3, every migration):
  `mail-pipeline.e2e.test.ts` 7 passed, `comms.e2e.test.ts` 8 passed (re-run
  after this session's reader changes).
- Reconciler end to end on the local stack: section 3, from the earlier
  session (the reconciler did not change).
- SQL: `loadtest/mail-outcomes.test.sql` and the others, from the earlier
  session (no SQL changed in this session).

## 9. Mail received during downtime (owner requirement, 1 Dec)

"Gmail reconciliation for messages received during downtime." The database
was unreachable from 02:02 to 02:57 UTC.

**There is no sync point that could skip mail.** No reading uses a cursor.
Each one asks Gmail for a rolling window:

- the cron tick: `in:inbox newer_than:6h`, 30 at most, newest first;
- `/api/public/email/sync`: 2 days, 40;
- the panel: 3 days;
- the Google callback: 2 days, 15.

Each message is filed by its message id: an upsert on `message_id`, with
the earlier reply state kept. `email_sync.last_seen_at` is written at the
end of `ingestMessages`, even when some rows failed, but nothing reads it.
`gmail_history_id` is never written. So a failed ingest cannot advance
anything that gates the next reading.

Certified (`src/lib/mail-downtime.test.ts`, against a database that answers
every call with a 522):

- a reading during the outage files nothing and writes no sync record;
- the first reading after recovery files each message once, the rejection
  under its application;
- an overlapping reading adds no second row and drafts nothing again;
- in a partial outage (applications unreadable, mail writable), a rejection
  is filed with no application, and the next good reading gives it its
  application.

**The gap: the window, not a cursor.** The cron recovers a message only if
a reading succeeds within 6 h of its arrival, and only among the newest 30.
That holds two ways:

- an outage or a failing mailbox longer than 6 h loses mail for the cron;
- more than 30 inbox messages in 6 h loses the older ones.

This outage was 55 minutes, so each person's next successful cron reading
covers it.

Two details of `tick.ts`:

- a failed `mailFor` keeps the person's place, because last_run_at is not
  written;
- a partial ingest sets last_run_at, so carrying-on calls pass the person
  over for 20 minutes, inside the window.

Reported to fc/resilience (agent Z, orchestration), which owns `tick.ts`,
with a suggested fix, not built because of the no-new-features checkpoint:

- keep a last-good time that moves only when a reading filed everything
  (errors 0);
- after a gap longer than 6 h, read `after:<last-good minus 30 min>`,
  capped at 7 days, paging past 30.

A one-off catch-up needs nothing new. Once the coordinator gives a slot,
make one `/api/public/email/sync` call per person with
`{"query":"in:inbox newer_than:2d","max":200}`. That route also sends
approved replies, so it is not read-only. That is the coordinator's call.

## 10. Implemented, certified, live; and what is next

- **Implemented** (on fc/mail): everything in the status table.
- **Certified (isolated):**
  - on the fictional corpus and in vitest: the reader, placement and
    precedence, the reconciler's plan, the catch-up, downtime ingest;
  - on a local Postgres and PostgREST: the migration, `mail_reconcile`, the
    reconciler end to end, the mail e2e suites.
- **Live:** none. Nothing here is live until three things happen: the
  coordinator merges, Lovable publishes, and the migration is applied.

Next, in order:

1. When the coordinator grants a slot: the two read-only audits in
   section 4, then `rejectaudit` (report). They give the first production
   counts:
   - rejections missed;
   - what the reconciler would change;
   - the notices miss explained.
2. Merge, publish (Lovable prompt in section 6), and apply migration
   `20261202150000`.
3. After the next 07:00 UTC reading: the notices gate again (section 5).
4. `rejectaudit --apply`, with the coordinator's word. Then the report again,
   which must say 0 to change.
5. fc/resilience: the cron window after a gap longer than 6 h (section 9).
6. Not done: a read-only Gmail route for mail an older reader dropped as
   "other". Re-reading it now goes through the sync route, which also sends
   approved replies.

