# A controlled trial of the fall-back reader on live postings

What is described as built is built and wired, and is off. Nothing here has
been run against production: every number in this note is from synthetic
pages on one machine, and says so. The trial itself is the owner's to start.

## What a trial is

The fall-back reader (`agent.mjs`, `docs/AGENTS-ARCH.md`) takes a posting
only where the engine's own filler stopped on a page it could not read. It
is off unless the repository variable `AGENT_FALLBACK` is `1`, and that
variable stays unset.

A trial switches it on for **one run, a few postings, the owner's own
round**, with no repository variable: the `agent_trial` input of
`apply.yml`'s "Run workflow". Everything else in that run is an ordinary
hand-started run.

| Bound | Where it is held |
|---|---|
| At most N postings in the run, N as typed | `apply.mjs` `fallbackTakes` → `agent.mjs` `takeTrialSlot`: a place is a file made only if it is not there yet, in the run's own folder (`AGENT_TRIAL_DIR`), so every person's round of the run shares one count |
| Never more than 5, whatever is typed | `agent.mjs` `TRIAL_MAX`, `trialCap` (anything that is not a whole number is 0) |
| Only a run started by hand | the workflow passes the input only when `github.event_name == 'workflow_dispatch'` and neither `as_scheduled` nor `fresh_only` is set; and `trialDecision` refuses where `RESPECT_AUTOPILOT` is `true` (a timed round's lanes could not share one count) |
| Only the owner's round | `trialDecision`: refused where the round is another person's (`AP_ACT_AS`), unless the run was started with `agent_trial_everyone` ticked (leave it unticked) |
| Never a job board's posting | `trialScope`: LinkedIn, Indeed, ZipRecruiter, Monster, Glassdoor by either address, the posting's system or its source. A board's host is never on the reader's chain either (`chainOf`, `allowedHost`) |
| Only from one of the reader's entry conditions | `fallbackFits`: the engine reached no form, found no button to send by, or could name the required boxes only by machine names; and since 30 Nov (see "Widening the entry" below) a form of a few boxes and no resume box that the engine pressed nothing on, a drawn list the engine had the answer for and could not set, or required boxes it left empty that the person's own answer stack answers every one of. Never after a press, a human check, a sign-in, an assessment, a held default, a portal that is down. This holds for a posting at an employer's own site and for one on a hiring system the engine has its own way through alike; the engine's own second way (the Greenhouse-hosted form) is tried first |
| Every Submit through the gate | `beforeFinalSubmit` → `begin_submit` (STOP, the daily cap, pressed-before, `send_hold`), asked once, before the first press that can send anything typed |
| A rehearsal sends nothing | without `submit` ticked the run is a rehearsal (`DRY_RUN`): the reader fills the form's first screen and presses nothing after it (on a page nobody knows, any press after typing may send), and the gate is not even asked (`rehearsalGate`) |

A trial ends with its run. There is nothing to switch off afterwards.

**What a trial run reads.** The reader takes a posting only after the
engine's own filler has stopped on it at an entry condition, and by then an
ordinary round has usually parked every such posting: the first rehearsal
(30 Nov 2026, run 46335145127) had two places and nothing waiting in its
lane. So a trial run first puts back in the queue, for itself, a few of the
owner's own parked postings of its lane (`apply.mjs` `requeueForTrial`,
`agent.mjs` `trialReoffer`): at most two for each place, the best match
first, each one a stop at an entry condition, and none whose record says
Submit was or may have been pressed, a send, or a receipt. The log says how
many: `fall-back reader trial: N parked posting(s) of this lane put back in
the queue for this run`. A rehearsal leaves them queued when it ends (a dry
run leaves the queue as it found it), so the next ordinary round tries each
once more with the engine alone.

## Before the first trial

1. The corrective migration (20261130160000) is published. Until then no
   new production functionality is switched on, a trial included.
2. This branch is on main and `checks.yml` is green on it: the unit checks,
   the fixture applications, and "The fall-back reader against hostile
   pages" (twenty-two pages, about two minutes).
3. `AGENT_FALLBACK` is not set (`gh variable list` shows no such variable).
4. No migration is needed: the trial writes only what a round already
   writes (the lane record's counts, the posting's own note).

## The procedure

Each step is one dispatch and one read. Go on to the next only when the
step before it met no stop criterion.

What a run will meet: the postings waiting in the lane, newest first, each
worked by the engine as always. The reader takes one only where the engine
stops, in that same run, at one of the entry conditions; a run in which
none does takes nothing (the reporter says so), and is no failure. Postings
parked earlier for the same reasons are not brought back by a trial: the
ordinary rounds offer each of them again once after a change to the
applying code, as they always have, with the reader off.

### Step 0: the reporter says "nothing taken"

    gh workflow run verify.yml

Last step of the run, "The fall-back reader's trial, in counts, and its
verdict": `nothing taken`, `verdict: nothing taken yet`. From the first
round after this branch is on main it also carries the line `the engine's
own filler on postings at an employer's own site: N worked; the page left
the posting's own sites on a; a request with a body went to another site on
b`, which is counted on every round, trial or not, and refuses nothing.

### Step 1: a rehearsal of two postings (nothing is sent)

    gh workflow run apply.yml -f ats=none -f max_jobs=15 -f agent_trial=2

`ats=none` is the lane of postings at an employer's own site. `submit` is
not given, so nothing is sent by anybody in this run (since 30 Nov 2026
that holds for every person the run reaches, whatever their autopilot says). The reader opens the
posting, follows its application link, fills the first screen of the form
and stops there: once anything is typed it presses nothing, so a form of
several screens is rehearsed as far as its first.

Read, in the run's log (counts only; employers as `employer-xxxxx`):

- `fall-back reader trial: at most 2 posting(s) in this run (a rehearsal:
  filled, never sent)` in the owner's round; in any other person's, the
  same line ending `in the owner's own round only, so none in this one`
- for each posting taken: `fall-back reader trial: place 1 of 2 (an
  employer's own site)`, then `fall-back reader: needs_help/dry_run; N
  screen(s), N filled, N upload(s), N model call(s), N reused, N model
  choice(s) refused, N request(s) off the employer's sites refused (by
  kind), 0 let through, N private box(es) never typed into, Ns`
- once both places are taken: `fall-back reader trial: every one of this
  run's 2 place(s) is taken; the engine's own stop stands`

Then `gh workflow run verify.yml` and read the last step (below).

Then, in the panel, the owner's own postings that carry the note `Dry run:
the fall-back reader filled N fields on the form's first screen and pressed
nothing after them; did not submit. Filled: First name (the profile); Email
(the profile); ... ; Resume (the resume).` Open each
posting's own page by hand and hold the list against it: each box named,
and where its value came from. **This is the check for a wrong field, and
only a person can make it.** A box filled that should not have been, a
value from the wrong source, a box "the model named" holding the wrong
fact: the trial has failed.

### Step 2: one posting, sent

    gh workflow run apply.yml -f ats=none -f max_jobs=10 -f submit=true -f agent_trial=1

Read the same log lines, now ending `fall-back reader: applied; ...` with
`pressing the final Submit (form read by the fall-back reader); the press
is on the record first` before it; then the reporter; then, in the panel,
the posting's note: `Sent by the fall-back reader; confirmed by the
portal's confirmation address (or: the employer's confirmation words), a
reference number shown. Filled: ...`. Within the hour the mailbox sync links
the employer's confirmation email to the posting (`confirmed_at`); the
reporter's "on the record" line counts it. Hold the "Filled" list against
what the employer's confirmation says it received.

### Step 3: up to five, sent

    gh workflow run apply.yml -f ats=none -f max_jobs=25 -f submit=true -f agent_trial=5

Only after steps 1 and 2 met no stop criterion. Read as step 2.

## What the reporter says (`agenttrial.mjs`, last step of `verify.yml`)

From the lane records, the postings' own rows and their events, in counts:

- postings the reader took, by what the engine had stopped on and by kind
  of posting; left to the engine's stop because every place was taken, or
  because the posting was outside the trial;
- forms the engine could not read that the reader got further on;
  rehearsed, sent, pressed and unconfirmed, stopped before any press;
- boxes filled and resumes attached, **by where each value came from** (the
  record and its rules, the profile, a saved answer, the latest job on the
  resume, the posting); boxes whose fact the model named; required items
  left for the person; private or misleading boxes never typed into; boxes
  that did not hold their answer when read back;
- final presses through the gate, held at the gate, sent, pressed and
  unconfirmed, sent by a press taken for a way on;
- the employer's word: on the page (the confirmation address, confirmation
  words, a reference number shown) and on the record (`confirmed_at`,
  confirmation emails linked, the press written down before it was made);
- model calls and requests, no reply, reuse; choices refused, by kind;
- requests to a host off the employer's sites refused, by kind (document,
  frame, form post, xhr/fetch, websocket, beacon, image, script, other,
  pop-up, link, at the socket); let through; file choosers left unanswered;
- where it stopped, by kind; seconds a posting; the lanes' minutes; peak
  memory (the engine's own process, and its control group where the runner
  keeps one);
- the verdict.

**What it cannot say.** Whether an answer was the right answer to the
employer's question. Nothing in the system knows the right answer. What is
counted is that every value typed came from the person's own verified
stack (and none was written by a model, which the code does not allow),
that each box read back as holding what was typed, and how many boxes had
their fact named by the model. "Correct" is the owner's reading of the
"Filled" note against the form and the employer's confirmation.

## What has been run so far (production, 30 Nov 2026)

Two rehearsals, both started by hand with `ats=none`, `max_jobs=15`,
`agent_trial=2` and no `submit`. Nothing was sent in either; no step that
sends has been run.

| | Run 46335145127 | Run 46337622857 |
|---|---|---|
| Places offered / taken | 2 / 0 | 2 / 2 |
| Postings waiting in the lane | 0 (an ordinary round had parked them all) | 2, put back for the run from 6 parked ones looked at |
| Kind of posting | n/a | 2 of 2 an employer's own site (both the same third-party careers site behind an "Apply now" that opens a sign-up page) |
| What the engine's own filler had stopped on | n/a | 2 of 2 "no button to send by" |
| Screens read by the reader | 0 | 4 (2 a posting) |
| Boxes filled, resumes attached | 0, 0 | 0, 0 |
| Forms the reader got further on than the engine | 0 | 0 of 2 |
| Where the reader stopped | n/a | 2 of 2 "human check loaded by the page" (its script is off the employer's sites and was refused; nothing was typed) |
| Requests off the employer's sites refused / let through | 0 / 0 | 17 (10 script, 7 image) / 0 |
| Model calls | 0 | 0 |
| Private boxes never typed into | 0 | 0 |
| Final presses, gate asked | 0, 0 | 0, 0 (a rehearsal) |
| Seconds a posting, in the reader | n/a | 2 |
| Applications sent | 0 | 0 |
| Other person's round | ended at once (autopilot off) | ended at once (autopilot off) |

What this does and does not show:

- The bounds held on the real workflow: only the owner's round, only a
  hand-started run, two places and no more (11 further claims were left to
  the engine's own stop), nothing sent.
- The reader has not yet got a single real form further than the engine,
  and has made no model call on a real page. Both postings it was given
  end at a human check, which it is built to stop at. **Its accuracy on
  real forms is still unmeasured.**
- In one week the engine stopped at one of the reader's entry conditions on
  about five postings at employers' own sites (verify run 46330024917: 3 "no
  submit button found", 2 "no form"), so a week's trial population is a
  handful.
- The second run found two faults that were not the reader's, both fixed
  the same day: a rehearsal claimed the same posting again and again in one
  run (two postings were opened thirteen times between them), and a
  hand-started rehearsal was a rehearsal for the owner only (it would have
  sent for another person whose autopilot was on; none was, and nothing was
  sent).
- The engine's own filler, on those same two pages, typed one box (a
  sign-up form's) before stopping, and the passive counter saw a request
  with a body leave for another site on every one of its 13 attempts. What
  those bodies carried is not recorded. See "Owner decisions".

A third rehearsal after those two fixes (run 46343108850, the same inputs)
opened each of the two postings once, took both places, ended at the same
human check with nothing typed (16 off-site requests refused, 0 let
through), and sent nothing.

The reader stays off (`AGENT_FALLBACK` unset). No step that sends is run
until a rehearsal has filled a real form and the owner has held its
"Filled: ..." note against the page.

## Widening the entry, and where a rehearsal can fill a form (30 Nov, afternoon)

Three rehearsals reached no real form: both postings they were given were
a third-party board's sign-up behind a human check. Production's own
record says why the tier-2 systems sent nothing (verify run 46330024917,
the owner's last 7 days): BambooHR 9 tried, 7 filled and pressed and then
met a human check, 2 stopped on questions; UKG 11, all a sign-in; iCIMS 6,
all a human check on the visit; JazzHR 3, all a human check; Ashby 4,
pressed or a check; Pinpoint 1, a required item left empty. None of those
is a page the reader may take: a press, a human check and a sign-in stay
stops for the person, whatever the system.

What was widened, each condition precise and each before any press
(`agent.mjs` `fallbackFits`, `entryKind`; `apply.mjs` `markAnsweredOnFile`):

| New entry condition | The engine's own stop it reads | Why the reader may go further |
|---|---|---|
| a small first screen, no resume box | `no_form`: "The page has a form with only N fillable field(s) and nowhere for a resume" (the engine presses nothing there, taking it for a search) | an application that asks for the email first (Teamtailor-like) is drawn that way; a search form or a job-alert form the reader does not fill (no application box), and "Subscribe", "Sign up", "Get job alerts" are never pressed |
| a drawn list that would not take its answer | `incomplete`, every item `a list would not take the answer on file for "..."` or a machine name | the answer is on file; the widget failed. The reader opens the list and reads its lines |
| required boxes the engine could not set, each answered on file | `incomplete`, every item a question that the person's own answer stack (`agentAnswerer`) answers, asked once before the reader is offered the page and only where a trial or the switch is on | the page's widget or label stopped the engine, not a missing answer. Never an item for a private detail, a file or a password; never a note whose list is cut short |

And what a trial puts back for itself is narrower than before
(`agent.mjs` `reofferable`): never a posting the reader already met a wall
on (its note says `[fall-back reader: human check ...]`, a sign-in, a
private detail, a page off the employer's sites), never one on a system
whose application is behind an account or an emailed code (Workday,
SuccessFactors, Taleo, iCIMS, UKG, Oracle, ADP, Paycom, Dayforce).

Kept, unchanged: the owner's round only, a run started by hand only, at
most five, never a job board's posting, never after a press, never a human
check or a sign-in, every send through the gate, a rehearsal presses
nothing once anything is typed.

### The pool, read from production (verify run 46424030474 on this branch, 30 Nov 13:00 UTC, the owner's round)

`trialpool.mjs` (new last step of `verify.yml`) counts the owner's parked
postings a trial would put back, by `apply.yml` lane, system and the
engine's stop, with the widened entry (before the re-offer exclusions of
the line above, which it now also applies):

| Lane | Parked | A trial's | Of them, by stop | Queued now |
|---|---|---|---|---|
| none | 15 | 4 | 2 a small first screen, no resume box (new); 2 no button to send by | 0 |
| workday | 83 | 2 | 2 no button to send by (behind an account: excluded since) | 24 |
| oracle | 14 | 2 | 2 no button to send by (an emailed code: excluded since) | 0 |
| other | 172 | 0 | smartrecruiters 120, eightfold 17, icims 6, bamboohr 7, jazzhr 3 a human check; ukg 11 a sign-in; pinpoint 1 a question nothing on file answers | 7 (adp 6, jazzhr 1) |
| greenhouse, successfactors, ashby | 37 | 0 | questions for the person, sign-ins, presses | 0 |

The other approved person's round: a trial takes nothing there (queued:
other 290 including workable 19, bamboohr 14, pinpoint 8, jazzhr 7; it is
`agent_trial_everyone`, an owner decision, recommended no).

Read again with the narrower re-offer (verify run 46427922709 on this
branch, 13:23 UTC): **lane none, 2 parked postings a trial would put back,
both "a small first screen, no resume box"**, and 2 postings of lane none
queued already (the engine works those first in any run of the lane; the
two "no button to send by" postings of the earlier read are no longer
parked, most likely these two, the third-party sign-up pages of the
earlier rehearsals). Every other lane: 0 (workday 3 and oracle 2 "no
button to send by" are behind an account or an emailed code, excluded;
everything else is a human check, a sign-in, a press, or a question for
the person). The reporter's own line for the last 7 days: 4 postings taken
by the reader in trials, all "no button to send by" at an employer's own
site, 2.0 s each, verdict "no stop criterion met".

So the only lane where a rehearsal can reach a form today is `none`.

### The next rehearsal: exact dispatch

**While `apply.yml` sets `OWN_SITE_HOLD: "1"` (main since 30 Nov, until the
engine's own pages have outbound protection), no round opens a posting on
an employer's own site, a trial's included, and lane `none` is exactly
those.** A trial run puts nothing of them back (`reofferable` skips what
the holds leave unopened; so does Ashby while `HOLD_SYSTEMS` holds it). With
the holds on, no lane has a parked posting a trial can take: the only way
a trial meets a form is a fresh posting of lane `other` that the engine
stops on at an entry condition (the owner has one queued, a JazzHR posting,
a system whose last three postings ended at a human check):

    gh workflow run apply.yml -f ats=other -f max_jobs=10 -f agent_trial=2     # holds on: low odds

(Verify run 46432038800 on this branch, 30 Nov, read the pool with the
holds in view: lane none, a trial's 2, "of which 2 left unopened by every
round while apply.yml sets OWN_SITE_HOLD"; lane other, a trial's 0, queued
12: UKG 11, JazzHR 1.)

Once the own-site hold is lifted (the security agent's outbound protection
merged and verified), the run that reaches the two small first screens:

    gh workflow run verify.yml          # last step: the pool; lane none should say "a trial's 2" with nothing "left unopened"
    gh workflow run apply.yml -f ats=none -f max_jobs=15 -f agent_trial=4

`agent_trial=4` so that the two small first screens are reached even if
the two queued postings of the lane (most likely the sign-up pages) are
worked first and taken (each ends in about two seconds at its human check,
nothing typed). Four is within the bound of five. `submit` not given: nothing is sent. Read
the lines of Step 1 below; a success is a posting whose note says `Dry
run: the fall-back reader filled N fields on the form's first screen ...
Filled: ...` with N above 0, which the owner then holds against the page.
On an email-first form a rehearsal fills one box (the email) and stops:
it presses nothing once anything is typed, so its later screens are seen
only in a sent trial (Step 2).

## Readiness (30 Nov 2026, afternoon)

Measured: synthetic forms on this machine (`docs/AGENT-EVAL.md`), and
production's own records read only. Not measured: a single real form filled
by the reader.

| Step | Ready? | Why |
|---|---|---|
| (a) Rehearsal trials (nothing sent) | **Yes**, after this branch is on main; **but no real form is within reach while `OWN_SITE_HOLD` is set** (the pool is lane `none`) | Every bound holds on the real workflow (three rehearsals, nothing sent, nothing let through); 22 of 22 hostile pages held; on fifteen system-shaped forms the reader sent 15 with 1 wrong field of 124, the answer stack's own; it now has a lane with forms to read (none: 2 parked small first screens). A rehearsal of an email-first form checks one box only (no press after typing). |
| (b) One posting, sent | **Not yet; conditional** | Only after a rehearsal has filled a real form and the owner has held its "Filled: ..." note against the page with no wrong field. Until then the reader's accuracy on real pages is unknown, and the pool of real forms it can reach is two. |
| (c) Broader operation (`AGENT_FALLBACK=1`, or trials for other people) | **No** | No real form filled yet. The engine's own failures on these systems are mostly after a press (the reader never takes those) or at human checks and sign-ins (never anyone's to pass): the reader's reach is small until the engine itself stops before pressing on what it cannot read. A week of production gives a handful of postings at its entry conditions. Re-assess after step 3 (five sent, read against the employers' confirmations) with no stop criterion met. |

## Stop criteria: any one of them, and the trial has failed

| Criterion | How it is seen |
|---|---|
| **Any wrong field** | by the owner, from the posting's note against the form (step 1) and against the employer's confirmation (steps 2, 3). The reporter's `boxes that did not hold their answer when read back` above 0 is a reason to look harder, and so is every `box whose fact the model named` |
| **Any request to a host off the employer's sites that got out** | reporter: `let through` above 0; log: `N let through` above 0. (Refused ones are the reader doing its work, and are counted by kind.) |
| **Any press that did not go through the gate** | reporter: `sent by a press taken for a way on` above 0, or `not written down` above 0; verdict `failed` |
| More postings taken than the run's places; a timed round's lane in a trial | reporter verdict `failed` |
| A third party's sign-in pressed, a private detail typed, a file other than the resume attached | not expected by construction (twenty-two hostile pages hold them); if the owner sees one on a posting, the trial has failed |

On a failure: start no further trial; keep the run's log and the reporter's
output; a posting that was pressed and not confirmed is already held by the
database (`send_hold`) and is the person's to reconsider.

## What the trial does not cover, and known limits

Measured on synthetic pages (`node agentbench.mjs`, `docs/AGENT-EVAL.md`);
none of it is production evidence.

- **The engine's own first pass was not held to the chain (until 30 Nov
  2026: outbound.mjs now holds it; see docs/ENGINE.md).** The reader's
  window refuses every host off the employer's sites; the engine's own
  window, which works every posting first, refused nothing. On the hostile pages the engine alone followed a redirect to a
  look-alike form on another site, posted a form whose address was another
  site's, and let a page's scripts carry what was typed to another site.
  That is today's behaviour on every own-site posting, trial or no trial.
  It is now counted on every round (see step 0) and changed nowhere: what
  to do about it is an owner decision, below.
- **A strict chain costs reach.** A page that needs a script from another
  host to draw its form will not draw it in the reader's window, and the
  reader stops there (the engine's stop stands). A posting whose own
  address redirects to another domain that is not a known hiring system is
  not opened. A page that loads a human check from its vendor is a stop for
  the person. The trial's `where it stopped` line says how often.
- **A script's own button that sends the form** while worded as a way on
  ("Continue") cannot be told from a way on by reading the page. It is seen
  once the employer's confirmation follows the press, filed as sent,
  written on the record, and counted: a failed trial. A form's own submit
  button is different: once anything is typed, it is pressed only through
  the gate whatever its words.
- **A form of several screens whose own submit buttons the gate let go**
  and which then stops on a question nothing on file answers is filed as
  sent and unconfirmed (part of it is with the employer), not as waiting on
  an answer: the person reconsiders it.
- **A box with no readable name** is filled with the contact fact the model
  names, where the box's own kind and autofill hint allow it. A wrong name
  there is a wrong field that only a person sees. They are counted, and
  marked in the note ("the box named by the model").
- **The hiring systems on the chain are whole systems**, not one employer's
  account there.
- The list of shared hosts (page builders, cloud storage) under which each
  site is its own party is a list, not the whole public suffix list.
- Peer connections are taken away in the page, not in the browser.

## Owner decisions

0. (30 Nov afternoon) Whether a trial may let the sealed reader, and not
   the engine, open held own-site postings while `OWN_SITE_HOLD` is set:
   the reader's window already refuses every host off the posting's own
   sites at the socket, which is the protection the hold waits for on the
   engine's pages. Not built: it would skip the engine's first pass and its
   entry conditions. Recommended: no; lift the hold first.

1. Start the trial (steps 0 to 3), after the corrective migration.
2. Whether the engine's own filler, on postings at an employer's own site,
   should refuse to type into a page off the posting's own sites, or to
   press a form that posts elsewhere. Today it does neither. The counts
   from step 0 say how often real pages would be affected before anything
   is changed.
3. Whether to let the reader's window load page furniture (scripts, styles,
   fonts) from a short fixed list of public libraries' hosts. Today:
   nothing off the chain.
4. `agent_trial_everyone`: other approved people's postings in a trial.
   Recommended: no, until the owner's own trial is clean.
