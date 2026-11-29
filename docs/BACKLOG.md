# Engineering backlog and continuation notes

Kept by the engineer working on the engine. This file is public, like the
rest of the repository: counts and system names only, nothing of anybody's.

Times are US Eastern. Each item says what it rests on: a measurement, a
run's own log, or nothing yet (in which case it is not to be "fixed" until
there is evidence).

## How to pick up from here

1. `node unit.mjs` and `APPLY_SELFTEST=1 node selftest.mjs` must pass before
   any push; `npx tsc --noEmit -p .` and `npx vitest run` when `src/` changed.
   Validate every workflow file as YAML. The round's gate runs the unit
   checks before a browser is installed: nothing they load may need one.
2. Root `*.mjs` and `.github/workflows` are live on push to `main`. `src/`
   and `supabase/migrations` reach production only when the owner asks
   Lovable to pull and publish (a migration only if named).
3. Numbers come from runs, not from reading code: `audit.yml` (inputs
   `only=supply` for the supply report alone), `crumbs.yml` (what stopped
   postings, by system), each lane's "In short" step in `apply.yml`.
4. The database answers 1,000 rows at most per request: use `allRows()`.
5. Nothing is printed that this program's own source does not already say
   (`quiet.mjs`). A workflow pipes outside text through `safe`.

## Standing limits (the owner's)

- Zero added cost. No paid service, proxy, cloud browser or subscription.
- No bypass of a human check; such postings are set out for the person.
- Nothing personal is guessed: citizenship, sponsorship, clearance,
  self-identification, pay history, experience not on record.
- An application whose sending is not known is never sent again from here.
- Radius, titles, pay floor, schedules and switches are the owner's: not
  changed by the engine or its engineer.
- Dependency upgrades: merged 28 Nov with the owner's yes (see below).
- A model on the runner is measured (`localai.yml`), not used, until the owner says.

## Measured baseline, 28 Nov (owner's account, last 7 days)

- Found 3,903 postings; in reach or remote 305; qualified 349; sent 164.
- Qualified and not sent 185: human check 94 (one system alone 67), waiting
  24, incomplete 15, sign-in 13, unconfirmed 13, error 12, left in hand 4.
- 73% of everything found was set aside for where it is.
- Employers whose lists are read: 821; with a job in reach in 30 days: 40.
- The map knows 2,616 employers within the radius; under a quarter were
  on file before 28 Nov.
- Employers not placed on a system: 1,047 (answered "not found" 248,
  refused the visit 181, no system recognised 217, system with no reader 172).

## Done on 28 Nov (see `git log` for hashes)

- One net under everything printed; leak checks; workflows' raw prints
  closed; hand-given addresses no longer echoed.
- Public files no longer name a home area (history still does).
- Supply report; origin of each employer kept; front page tried when a
  guessed careers address is missing; map intake 1,000 a run, every 3 days.
- A list of ages; a referrer's name "if applicable"; Oracle repair loop.
- Long lists read whole (`pages.mjs`).
- Unplaced postings marked with the map reading that failed.
- A posting left in hand by a stopped run is set out for the person.
- Each lane's evidence on the round's record; weekly roll-up in the audit.

## Also done, night of 28 Nov

- Outside words fenced and stripped of sentences addressed to a program;
  answers checked before use (`untrusted.mjs`).
- A dropped or busy read asked again, three times at most (`pages.mjs`).
- A saved answer reused for the same question written another way.
- Oracle's resume wait; lanes for people with autopilot off; the resolver
  looks again at a failure weekly, not daily.

- Fault fixtures in the self-test (a form that refuses after submit; an
  address that will not open); endurance keeps to the sendable forms.
- Parked postings retried only when the applying code changes.
- Audit: unconfirmed submits by page evidence; the record against itself;
  each lane's evidence added up; one-line summary at the end of the log.

## Measured at 4:50 AM, 28 Nov (owner's account)

- On record as sent 174 (was 157 at the start of the 27-28 Nov work):
  confirmed 122, probable 52; unverified 17 (held, never resent). Duplicates
  on record 3, all from before the guard was repaired; none since.
- The record against itself: 0 inconsistent rows of the 5 kinds checked.
- Ordinary rounds since lane evidence began (12 rounds, 24 lane runs):
  3 sent of 69 tried. The queue that remains is mostly what stops.
- The map's employers: 705 named, 494 looked at, 16 placed on a hiring
  system, 0 with a qualified posting yet. 318 of 500 looked at in one run
  showed no hiring system: they are small businesses with their own site,
  and are now read first by the own-site reader (jobposting.mjs).
- Qualified, not sent, 7 days: 178 of 347. Human checks 94 (one system
  67), sign-in 12, unconfirmed 13, error 9, no form 7, incomplete 3.
- Remote and open to the person: 108 qualified, 7 sent; 71 of the 101 not
  sent stopped at a human check.
- Endurance (fixtures, 10 rounds x 4 forms at once, one cut off on
  purpose): 39 of 39 went; 52 s a round first and last; memory 107 -> 108
  MB; no browser context left open.
- Measuring step: 93 s -> 24 s once unplaced postings stopped being re-read.
- Own-site reader, local employers first (5 AM run): 101 sites read in 6
  min (45 needed a browser); 2 published postings in the structured form
  search engines read; 16 postings, 16 for the person's titles, 1 in reach
  and fresh, 1 saved. Small businesses near home mostly do not publish
  their openings in a form a program can read: this source is real but thin.

## Explained since

- The Workday "never reached a form" stops: four postings of one employer
  open that employer's own careers page, 444 characters, no form, no human
  check. Retried with each change to the code; now left for the person
  after the second time (`NO_FORM_AGAIN`). Why their address leads there
  (a closed posting the page does not call closed?) is not known.

## Seen on the 2:30 AM round of 28 Nov and not yet explained

- **Workday: 12 postings ended "never reached a form"** in one round, all
  retries of postings that had earlier stopped on a question. Each lane's
  last lines now print what such a page looked like ("no form here, by
  shape", "no form; buttons on page"). Read those before touching the
  Workday path.
- **Workday "How did you hear about us?"**: the required multi-select
  (`source--source`) left at "0 items selected", twice. The lane now
  prints the picker's own trace ("source trace:").

## Repaired on the morning of 28 Nov, from the 6 AM round

- **County**: a required "County" is the county of the person's own town
  from the bundled town list; nothing where the name is two counties.
- **"Don't have an account yet?"** under a sign-in form is pressed when an
  account is to be made (no fixture: the path needs a portal account).
- **PDF read-back at 82-84%** was the check, not the file: job headings
  are laid out title-first, and were looked for employer-first. 79% -> 100%
  on the same fixture PDF; a page with three lines gone still fails. Note:
  the check is a report, not a gate, so no resume was held back by it; the
  commit message of 492abf5 says otherwise and is wrong on that point.

## Seen on the 6 AM round, not yet explained

- **Two remote postings on a job board** stopped on "no submit button"
  after pressing "Apply now"; the page stayed the board's own. A fixture
  of a board whose Apply link hands on to the employer passes on the code
  as it is, so the live cause is something else (a sign-in, a new tab
  refused, the link going nowhere). A change for it was written and taken
  out again: it did not change the fixture's result, so it was a guess.
- **One employer's careers site**: "Apply Now" pressed, then a page with
  only a language picker. Marked "no form twice" and left for the person.

## Done on the day of 28 Nov (owner's approvals of that morning)

- **Dependency upgrade merged** (00c12e6): 23 advisories in 7 packages,
  patch and minor releases within the allowed ranges; every entry from the
  npm registry with a sha512 hash, no install scripts, package.json
  unchanged. Rollback point: branch `rollback-before-deps-2026-11-28`
  (8c9dffd); restoring bun.lock from it undoes the upgrade. Left: zod
  (high; fixed only in 4.x, a major upgrade), esbuild and minimatch
  (moderate, development tools only). Every push now installs frozen and
  builds (`checks.yml`). Needs a Lovable publish to reach the host.
- **Undated postings dated from their own pages** (8c9dffd): 11 of the 25
  "waiting its turn" had no date and could never be claimed outside
  Workday. First runs in the 3 PM-UTC round; read its "undated postings
  read for their date" line.
- **Undefined names fail every push** (no-undef lint over the engine).
- **Answers page** (a2d3575): the same question waits once; the rest
  ranked by how many stopped applications name it ("stops N").
- **Leak check** covers the browser's own error shapes (call logs with
  values, failed fetches with hosts, option lists, assertions).
- **Supply report**: which unread systems hold employers found near home.
- **Lane evidence no longer lost** (775e99a): lanes finishing together
  wrote over each other's entry on the shared round record; each now writes,
  waits, reads back and rewrites. The audit sets the lanes' count against
  the jobs record ("the lanes' own count against the record").
- **Account creation, live failure of the noon round** (d8f587e): after
  "Don't have an account yet?", a privacy statement with "Agree" and no
  boxes. Agreed to (never Decline, never a third party), then the account
  form is waited for. New self-test case "account: ..." failed on the old
  code with the live round's words, passes now.
- **"Phone Device Type" = Cell Phone** (6aca974): Mobile now matches the
  list's "Cell Phone" / "Mobile/Cell", never Home. Regions fixture carries
  the list; failed without, passes with.
- **Upgrade audit**: the between-rounds queue counted by what it does.

## Measured on the morning of 28 Nov

- Noon-UTC round (code of ffb9146): 1 tried, 0 sent (the provider's "try
  again later"); PDF read back 1 of 1; nothing waiting in the Workday
  lanes. Queue: 26 queued, 41 sent in 24 h.
- Owner, 30 days, by source (qualified / actionable / sent / confirmed /
  set out / decisions): Workday 130/124/109/77/17/6; Greenhouse
  58/58/48/33/10/4; Eightfold 28/17/5/5/13/0; Oracle 14/13/8/3/6/0; own
  sites 14/13/2/0/12/0; SmartRecruiters 67/0/0/0/67/0. All: 359 / 246 /
  174 / 118 / 10.
- Unconfirmed 17: 13 from before the page's evidence was kept, 4 with no
  receipt after days. None new since 28 Nov; none sent again.
- The second person: 2,518 qualified and 2,449 actionable in 30 days, 9
  sent: their autopilot is off. Theirs to switch; not changed here.
- Local model, first run (made-up material): qwen2.5:1.5b 12 of 16 picks
  right, 2.8 s each, 4 of 4 open answers usable, resume in 22 s with 0
  unsupported lines; the 3B models slower and worse at picking (10 and 5
  replies matching no option). The first memory figure measured only the
  server process and is void; re-measured in the second run.

## Local model benchmark, 28 Nov (made-up material; localai.yml)

| model | picks right / wrong / no option (of 16) | s per pick | open answers usable | resume | memory held |
|---|---|---|---|---|---|
| qwen2.5:1.5b | 12 / 3 / 1 | 4.3 | 4 of 4 | 26 s, 0 unsupported lines | 1.2 GB |
| qwen2.5:3b | 4 / 2 / 10 | 9.1 | 4 of 4 | 46 s, 0 unsupported | 2.2 GB |
| llama3.2:3b | 7 / 3 / 6 | 8.9 | 4 of 4 | not written (failed the source check) | 2.6 GB |
| gemma2:2b | 3 / 1 / 12 | 7.9 | 4 of 4 | not written | 1.9 GB |

Install of the server 42-76 s, fetch 3-7 s, load 2-7 s, CPU only. The
3B models mostly answered a pick-one with the option's number or nothing.
qwen2.5:1.5b's wrong picks include "Yes" to a forklift certification the
resume does not show: a claimed qualification, so it is not fit for
pick-one questions. For a resume (held to unsupportedClaims) and open
answers (held to soundAnswer) it did as well as asked. Not in production.

Second run, after 887f420 (a pick that plainly names an option is taken):

| model | picks right / wrong / no option | s per pick | resume |
|---|---|---|---|
| hosted model in use (baseline) | 16 / 0 / 0 (was 14 / 0 / 2 before the fix) | 1.4 | 7 s, 0 unsupported |
| qwen2.5:1.5b | 14 / 2 / 0 (POS "None of these"; veteran "No") | 7.4 | 36 s, 0 unsupported |
| gemma2:2b | 11 / 3 / 2 (answered gender "Female") | 13.7 | not usable |

The hosted model is better on every count. The 1.5B model's errors vary
run to run (a claimed forklift certification in one run, a self-ID answer
in the next): not fit for pick-one or self-identification questions. Its
only defensible use is a resume when the hosted allowance is spent, held to
unsupportedClaims as every resume is. The owner's decision.

## Architectural review, afternoon of 28 Nov (evidence, then change)

**Isolation (isolation.mjs, tenancy.yml):** 7 negative tests against the
live database with the owner's session: no session, acting as another
person, the owner without naming them, a change and an insert aimed at
another's rows, a stranger's id. **7 passed, 0 failed.** Not yet done:
synthetic users (needs the owner's yes to create test accounts), a worker
credential narrower than the owner's session, encryption of stored tokens
and keys at the application level (design only, below).

**Communications audit.**
- Follow-up emails (outreach.mjs + api/public/email/outreach): one run at
  a time (concurrency group), one employer per 30 days, a daily limit, the
  person's switch, undelivered addresses never written again, role
  addresses or a contact the employer itself names. 09:00 round: owner 12
  looked at, 2 sent (two employers), person 2: 6 looked at, none had a
  published address. **Gap found and closed (0cec441):** the note was
  checked for numbers only; `soundAnswer` was imported and never called.
  Now also no address, link or phone nobody gave, no AI-speak, and no
  certification, licence, degree, clearance or language the resume does
  not hold (5 unit checks). Failing, the plain template goes instead.
- Inbox replies (classify.server.ts, email.server.ts): rejections and
  receipts never answered; offers and assessments drafts only; interview
  replies sent unread only when the person turns auto-reply on; each claimed
  atomically, a failed send never retried by itself. **Gap found and closed
  (22371d0, panel; needs publishing):** a model-written reply was checked
  for placeholders and length only. `soundReply` now refuses any address,
  link or phone number in none of the resume, the person's details or the
  email answered, an SSN-shaped number, a sum of money, AI-speak; the plain
  interview reply (or no draft) is used instead (8 tests).
- Scheduling: calendar.freebusy only (busy times, nothing else readable,
  nothing writable); holds per employer so no hour is offered twice.
- `followups` table: nothing reads or writes it; no scheduled follow-up
  exists to duplicate.
- Phone assistant: stays disabled (call_keys untouched).

**Autopilot respect, every scheduled workflow.** Applying (apply.mjs,
lanes.mjs) and the fresh Workday pass skip a person whose autopilot is off.
Discovery (feeds, oracle, resolve, sweep) and scoring still run for them:
it is what fills their panel, and costs no application. **Gap found and
closed (3cd6614):** pretailor wrote resumes ahead for such a person on the
shared free allowance (13:00 UTC: 4 tried, the allowance already spent for
the owner). Now it writes none for them. Open for the owner: whether
scoring for an autopilot-off person without their own key should stop too.

**Free model allowance.** Every Gemini model was at its free limit by
09:00 and again by 13:00 UTC; outreach fell to the free Groq fallback.
Measured consumers: the applier's answers, pretailor (up to 30 resumes an
hour), outreach (up to 12 notes, 4 times a day), the panel's scoring and
inbox drafts. No paid tier; nothing raised.

**Application-level encryption, design (not built).** Today: Gmail refresh
tokens, saved portal passwords and personal API keys sit in rows guarded
by row-level security; the owner's session can read only its own rows
unless it names another person (`x-act-as`, owner only). Proposal: an
envelope key held only as a server secret (Lovable) and a runner secret,
never in the database; each secret column stored as AES-GCM ciphertext
with the person's id as associated data, so a row copied to another person
does not decrypt; the panel decrypts only in the server function that
uses the secret; the admin screens show "saved / not saved", never a
value. Rotation re-encrypts in place. Needs the owner's yes (a new secret,
a migration, and the panel's publishing).

**Duplicate applications (review.mjs, 2b).** Owner, 30 days: 2 of 171
vacancies sent more than once (3 extra applications): Workday x3 on 24 Nov,
Greenhouse x2 in one hour on 26 Nov. Both before the guards (b1f92d1, 27
Nov 14:17 UTC; c676c77, 22:54). **0 since.** Person 2: 0 of 9. The report
now flags any repeat sent after the guards.

**Fresh Workday pass, first measurement (report only, 13:28 UTC).** Owner:
391 employers, 792 pages, 7,015 postings from the last 3 days, 3,542 with a
fitting title, in 12 min. Too many to save unfiltered: the scorer takes the
newest found first, before any place check, and the free allowance is
already spent by midday. Now kept only within the person's state, its
neighbours or remote (706a926, `placeOf`, 10 unit checks), and the schedule
counts without saving until a run with the rule has been read.

**Index coverage, corrected.** Most "placed but not read" S&P employers are
on SuccessFactors, Oracle, iCIMS or Eightfold, which their own readers take
from the resolver's note: they are read, and the report now says so. The
real remainder: Workday 12 (owner), Greenhouse 1.

**Unread systems, by person.** Taleo 27, Dayforce 20, Avature 13,
BrassRing 10, Cornerstone 3. Near the owner's home: none; near the other
person's: Taleo 1, Dayforce 1. Jobvite and Paylocity are read since this
morning. Ranked, not dismissed: the order is set by near-home supply summed
over every approved person (review.mjs counts it per person), and both
apply only through an account, which is the larger piece of work.

**Person 2's boards lag the owner's.** Of the owner's 865 switched-on
boards, person 2 lacked 40, all added to the owner's list today; the copy
(the panel's hourly tick, `catalogue_sync`) had brought every earlier one
across. Re-read after the 14:00 tick: 12 lacking, every one added to the
owner's list between 14:00 and 14:14, after the tick. Lag of up to an hour,
not a failure; nothing changed.

**Supply, same afternoon (owner).** Between 13:54 and 14:15, with today's
boards being read by the sweep: queued 23 -> 172 (123 posted over a week
ago: backfill at employers read for the first time), S&P 500 employers
read 157 -> 184, with a qualified posting 30 -> 62.

## Afternoon of 28 Nov, after the owner's approvals

**Throughput, 14:00 round (owner; 38 waiting at the start):** 0 sent.
Workday lane 0 of 5 (two on "How did you hear about us?" with a "Job
Sites" heading nothing matched, one portal refusing an unanswered F-1/J-1
question, one "hours per week" with nothing on file, one sign-in); other
lane 0 of 12 (eight UKG boards that take only signed-in applications,
retried after every commit; two questions nothing on file answers); two
Workday lanes had nothing in their share. Repaired: "Job Sites" taken
(bd72b9b); F-1/J-1 answered No only for a US citizen, never assumed
otherwise (bd72b9b); a posting stopped the same way after a retry is not
retried by the next change (da284a0). "Hours per week" stays the owner's
to answer (Answers page).

**Human checks, by proof (owner, 30 days, 97):** 70 set out by a rule with
nothing opened on that posting; 17 with a check's hidden field present on an
email step that did not go through (now "unproven"; the page's own words
are kept from now on); 7 with a challenge detected after submit; 3 with no
note. The weekly probe of a system-wide rule could never run once every
posting was set out; it now takes one of them (ed0df6b).

**Shared model allowance:** spent only on people being applied for
(cd3117c): scoring, inbox drafts, assessment drafts and follow-up notes
for an autopilot-off person without their own key use the free local
scorer or the plain templates.

**Incoming text fenced in the panel's prompts** (38d789e): replies,
assessment drafts, both scoring paths; untrusted.ts kept identical to the
engine's by test.

**Sealing (phase A, 0cc0011):** built, tested, not switched on; steps in
docs/SEALING.md. Phase B (portal passwords) needs the settings screens to
go through the server.

**Fresh Workday reader:** kept within reach (state, neighbours, remote for
residents), remote for other states or countries dropped, same vacancy not
saved twice (06c2ca8). Report only on the schedule until a run is read.

**apply.mjs step 2 landed** (6e402c4, resumeread.mjs; 14,500 lines).

**Seen once, not explained:** one unit run of 27 failed with no name kept
(26 passed). If it recurs, its name is in the log.

## Evening of 28 Nov

**Sealing, phase B** (4e46326): portal passwords now go through the
panel's server (`site-accounts.functions.ts`) and are sealed like the rest.
Still not switched on: the owner's steps are on the private setup page
and in docs/SEALING.md. Session cookies stay unsealed (needs a migration).

**Fresh Workday reader read, then switched on for timed runs.** 14:27
sweep, owner, report only: 262 employers, 527 pages, 4,749 postings from
the last 3 days, 2,317 matching the titles; 222 near, 208 in several
places, 1,887 out of reach (dropped); 481 s. Saving skips any posting
already on record (`ignore-duplicates`), so nothing applied to is touched.
Person 2's autopilot is off, so their pass is skipped. To undo: set the
`APPLY:` default in sweep.yml back to `'false'`.

**Capacity for 30 people (`node scale.mjs`; synthetic, from measured
timings, nothing run against real accounts):**

| People | Turn in a lane | Round, today's queues / full | Tries a person a day, today | Fresh reader reached | Discovery every | Busy mailbox every |
| --- | --- | --- | --- | --- | --- | --- |
| 2 | 135 min | 14 / 262 min | 168 | 2 of 2 | 120 min | 30 min |
| 5 | 54 min | 34 / 268 min | 168 | 5 of 5 | 120 min | 30 min |
| 10 | 27 min | 68 / 269 min | 168 | 10 of 10 | 120 min | 60 min |
| 20 | 13 min | 135 / 259 min | 168 | 20 of 20 | 120 min | 120 min |
| 30 | 9 min | 203 / 269 min | 149 | 23 of 30 | 144 min | 180 min |

What it says: up to 30 people, the runners give each person more tries
than their own daily cap (50) at today's queues, so what limits sending is
ready postings and each person's cap, not runner time. With full queues a
round outlasts its three hours from 2 people up, and rounds come about
every 4.5 h instead; still above the cap. At 30: discovery comes round
every 144 min, not 120; busy mailboxes every 3 h (quiet ones every 30 min).
The fresh reader gave every person 8 minutes in one 25-minute job, so
it would have reached 3 of 30; it now shares the job out (`freshShare`,
forusers.mjs; unchanged at 2 people) and reaches 23 of 30 a run,
the rest first in line next time.

Not measured, and needs the owner's approval of synthetic accounts to
measure: the panel's one server under 30 people's sweeps, portals' own
limits, the free database's size. The jobs table holds 8,626 rows for two
people and nothing removes old postings; the byte size per row is not
known (no size function). Next: one fresh-reader read for all people (the
employer lists are the same; only the titles differ), and the owner's
decision on removing never-applied postings older than the 14-day rule.

## Sprint of 28 Nov, afternoon (performance, scale, security)

**Encryption, live.** 16:19 UTC: same key both sides (0f8b6f6f), 62 values
sealed, 0 failed. Proven since: the engine opened the sealed personal Groq
key at 16:31 (no Groq secret in GitHub; the key passed its format check
only once opened). Gmail: the 16:30 reading got past "asking Gmail" with
the sealed tokens and fetched 28 messages, then the host cut the request
while filing them (over 120 s; earlier readings of ~20 took 47 s). First
reading on the newly published panel; watched at 17:00 before acting.
Portal passwords: no sign-in has used one since sealing yet (the one lane
after 16:19 reached its forms without a sign-in). Saved browser sessions
are now sealed too (ceead81); the seal run that seals the ones already
saved waits for the publish. The seal workflow refuses to seal unless both
sides hold the same key (a028caf).

**Cap and schedule, the facts.** The owner's daily cap is 300 (lane log,
14:55); 50 is the default for a new person and was a modelling mistake,
now corrected. Applying is hourly (watch.yml starts a timed round an hour
after the last; the 3-hour timer is a backstop); today's rounds took 11 to
25 minutes. Multi-hour rounds appear only in the full-queue projection.
Nothing in anyone's settings was changed.

**Discovery once for everyone** (7dfaec3): the fresh Workday reader fetches
each employer once and applies each person's titles, home, boards and held
vacancies; the sweep runs it in shared mode. Before: 3 of 30 people a run;
the model now gives 30 of 30. First live shared run: the 17:37 UTC sweep.

**Mail in six groups at once** (0329a80): reaches 30 busy mailboxes in about
5 rounds instead of 30 calls; falls back to the old way until the panel is
published. Checked against a stand-in panel.

**Applying side by side** (3c6e2d8, off): FORUSERS_PARALLEL. Two fixture runs
at once took the 261 s of one. With 3 at a time and 30 people, a round with
today's queues takes ~68 min instead of ~203 (model).

**Synthetic people, real Postgres** (loadtest/, loadtest.yml): 2, 5, 10, 20
and 30 at once, each signed in as themselves, three rounds of 600 postings,
scoring, 25 taken the engine's way, answers, sign-ins, then every attack:
0 errors, 0 breaches, 75 each (fair), owner sees exactly each person, on
this machine and on a GitHub runner (30 at once: 6.0 s / 5.1 s). 4.9 KB a
posting on disk. Both deliberate breaks were caught. Not covered there:
real portals, Gmail, the panel's server under load.

**Storage** (c0869c8, needs publish): storage_report() and retention
(thin after 45 days, delete after 180, never anything applied to, tried,
waiting, queued or referenced). Report first; nothing is thinned or
deleted without the owner reading the report.

**Assessments, what exists** (moments.ts): detection, the provider named
with how to get ready, the deadline, the AI rule in the email's own words,
written answers drafted only where AI is not forbidden, screening forms
completed only where allowed, a notice to the person, for every person.
Missing: completion seen and the application's state moved on (needs a
place to record it), a reminder before the deadline, practice questions.

## Sprint of 29 Nov (real-world effectiveness)

**Stage 2 verified live:** sent applications keep their own text, 213 of 213
and 9 of 9; postings without their own copy read the catalogue's (the owner's
534 without either are Workday postings whose details were never read, as
before). Postings table unchanged on disk, 36.9 MB (space reused, not
returned); database 90.3 MB.

**Failures by frequency** (stuck.mjs): 180 of the waiting postings (111 +
69) are SmartRecruiters' system-wide human check (seen 27 Nov on 4 of 4
employers): not a defect, never bypassed; they come back by themselves once
an opened posting goes through. Open: the rule dates the sighting from the
posting's updated_at, so any later write to that posting keeps it standing;
record the sighting's own time before changing anything. Then: missing
candidate information 29, possibly misclassified 20, programming defects 18,
sign-in-only boards 17, authentication 17, unconfirmed 17 (never resent).

**AI efficiency, read again:** Workday 18.7 to 10.3 model questions an
application sent, but per attempt 2.7 to 3.8 (243 over 89 tried; 257 over
68): the fall is mostly more attempts reaching submission (25 of 68 against
13 of 89), not fewer questions a form. Saved answers met about 175 questions
before (42%) and about 56 after (18%): the 177 reusable answers loaded are
rarely matched. Next: log, per question put to the model, whether a loaded
answer existed under another key, and why it was not taken.

## Sprint of 28 Nov, late night (completion and performance)

**Verified live:** migrations 120000, 130000, 140000 (same SQL as reviewed);
full_description reads the same as each posting's own text (2,119 of 2,119;
4,220 of 4,220). Fresh Workday reader now saves: 22:00 UTC sweep, 442
employers, 3,827 wanted, 246 near, 585 saved (0 before). The sweep read all
902 employers for both people through four passing 502s. Postings at
employers already read: median age when found 72 h (384 h before); overall
96 h (192 h). The 77 held replies: 21 drafted for the person, 36 needing
none (30 already answered, 5 resolved, 1 duplicate), 20 waiting for the
model's quota (all "other"); none sent. zod 4.6.7 merged after its branch
passed the build, all tests and the 30-person end-to-end run.

**Built, awaiting publish:** employment type (migration 20261129020000;
engine step live, filtering waits for the columns and the UI). Readers of
posting text moved to full_description (engine live; dashboard Lovable's);
stage 2 migration held in supabase/pending until the dashboard is moved.

**Not yet measurable:** Workday model questions since facts_at (3 tried, 0
sent; reusable answers accumulate from 21:12 UTC); SuccessFactors fix (no
attempt since). **Not done:** multi-year archive, Oracle custom elements,
UKG/ADP, the remaining 30-user scenarios.

## Sprint of 28 Nov, night (backlog closure and performance)

**Lean storage ran live** (storage.yml 21:2x UTC, after a per-person
preflight): 4,010 postings removed (3,828 far or excluded-title, 182 scored
out over 21 days ago), each remembered first; applied 186, interview 2,
rejected 9, needs_help 301, queued 3,277 unchanged. Postings 10,333 to 6,333
rows; the table stays 35.7 MB on disk with 5,918 dead rows, space Postgres
reuses for new rows (not returned). Found before it ran: assessments and
job_events were not asked whether they point at a posting (migration
120000; the preflight held the run until checked: 0 at risk).
Space by kind and index use: migration 130000. **Description catalogue,
stage 1** (migration 140000): text once per address for everybody, written
through, full_description(job); stage 2 (readers moved, second copies
dropped) after it is live.

**Discovery, reader by reader** (freshness.mjs): the 384 h was mostly
postings that existed before an employer was first read and were found
days later (Workday 186, median 408 h), not delay. Genuinely new postings:
Workday 62 at median 48 h, SmartRecruiters 35 at 39 h, Greenhouse 33 at
89 h. Two defects found and fixed: the fresh Workday reader ran in report
form on every sweep watch started (fresh=false default; 18:10 UTC: 3,846
wanted, 253 within reach, 0 saved); and two failures in all, not in a row,
stopped a sweep with 158 to 374 of 902 employers unread.

**Replies:** live, the retry drafted 3 and judged 1 needing none. A few
"other" messages no longer hold the rest; each waiting one is counted by
why (quota, provider busy, out of time). Drafts now read the thread so far,
the person's sent replies included.

**Privacy test flake, found:** the net's own 5-hex name codes, random in a
check, now and then read "771" or "609"; they are taken out before the
search, and a check shows no real fragment is hidden by it.

**SuccessFactors registrations** (the commonest defect, 4 of 16): the
portal's own words, "Password must not be longer than 18 characters" and
"require a valid input: Password"; and "Make My Profile Visible to" left
empty. Passwords for it are now 16 characters with !@#$ only; the
visibility choice takes its most private option.

**Assessments:** 2 of 4 now named; the other two are screening
questionnaires whose emails hold no link and name no provider.

## Sprint of 28 Nov, late night (completion, power, intelligence)

**Both migrations verified live** (verify.yml 20:50 UTC): job_events readable
(no events yet: no round had changed a status since it was applied at about
20:35 UTC; verify now sets "sent" events against applications sent, so
recording is shown, not assumed). Lean storage: the compact_postings report
answered 500 after 10 s (storage.yml 20:42 UTC), past the 8 s a request may
take. Reproduced on a production-sized copy (10,333 postings): 4.48 s there.
Fixed in migration 100000 (758b99a): one reading, judged from columns
without opening the text, inlinable, reference check last, and the three
job_id foreign keys indexed. 0.69 s for the report, 0.25 s an apply batch of
2,000, identical counts. Compaction not run: the report must work first.
Database before: 70.7 MB; jobs 35.7 MB (indexes 4.4 MB), 10,333 rows.

Found and fixed with it: cutting an old application's text touched
updated_at, which the scorecard counts as worked on this week; remembered
postings now also forgotten when the score lines, home or qualifications
change (only those the change could undo). compact.test.sql: the new checks
fail without the migration.

**Replies** (993a18c): the 77 the owner's retry selects (52 action requests,
25 other) were never looked at; why is not yet shown (the clock's status
line now always says what the retry did). Found in the code: a busy model
(5xx) marked a reply "no draft" for good; only a spent one waited. Now busy
waits too; Groq is asked second; a message that has waited six hours, or
the one retry, gets a plain draft (action requests and offers only, drafts
only, nothing invented); "other" still waits for a model.

**Answer reuse** (627ccc5, migration 110000): measured after d079c18, 1
reusable answer loaded where 46 were saved: the rule compared with
profile.updated_at, which bookkeeping writes move. Now profile.facts_at,
moved only by a fact. Workday before: 18.7 questions an application sent
(243 over 13, improve.mjs); after: not enough rounds yet.

**Verified live after the 20:54 UTC round:** the event log records (14
events: qualified, attempted, set out); the owner's retry ran and said "4
waiting for the model": the 77 are held by a model refusing, not by the
retry. **Discovery, split** (a072324): at employers already read 3 days
before, median age when found 384 h over 318 postings; newly read
(backfill) 190 h over 3,536; discovery to submission 12 h over 192. Open:
why postings at monitored employers arrive older than backfill (a reader
not seeing new postings early, or reposts carrying their first date):
read it by reader and source before changing anything.

**Scheduler** (e0481b4): the Gmail bridge and the extension now also ask
the panel's clock address, so the database's timer and GitHub's are not the
only things that start a round. The bridge needs its script pasted again.

## Sprint of 28 Nov, night (powerhouse optimization)

**Deployment of 01c2ce7: verified** (verify.yml 20:03 UTC): account_recovery
applied (off for both people); assessments recorded for the first time: 4
(two skills tests, two screening questionnaires), backfilled from past
invitations. All four said "unknown provider": eleven more providers are now
recognised, and a record with none gets it filled in (9bcfd27, needs publish).

**Lean storage built** (5dc4c74, migration 080000, needs applying): see
docs/STORAGE.md. Tested on the production structure; two bugs found by the
test before production (Postgres \b, a missing grant).

**job_events** (ebd9862, migration 090000): when each posting reached each
step, written once; the scorecard's funnel and this-week-against-last come
from it once applied. Why 126 then 128 confirmed: a rolling 7-day window
counted at 19:00 and 20:04 UTC (3 more applications, 2 more receipts);
nothing reclassified.

**AI use** (d079c18): answers the model wrote and kept for reuse were never
read back (the round loaded only confirmed answers): 19.4 model questions an
application sent on Workday. Now reused when newer than the person's record
and 60 days, never over a confirmed answer, each person's own only. To be
measured by improve.mjs over the next rounds.

**Replies tried again:** person 2's two tried (no draft again: no model key);
the owner's 77 not yet: the outcome now goes in the mailbox's status line
(45c36fe, needs publish) to say whether they wait for the model's allowance.

**Isolation** (df949ea): the scope test reads every migration, so a new
per-person table is caught before the baseline knows it.

**Scheduler** (1392f5b): a stopped panel clock is detected by a timer-started
run, taken over and reported once (an issue labelled clock); schedule.mjs
measured live at 20:25 UTC: clock 48 runs a day, longest gap 33 min; GitHub's
timer fired 3 of 144; longest sweep gap 7.6 h inside the 72 h look-back.

**Defects:** the commonest ("no submit button") now keeps the page's offer on
the posting as fixture evidence (f4912b6); the 14 are not fixed blind.

## Sprint of 28 Nov, evening (performance and intelligence)

**Deployment of d8fef7a: verified.** The database answers for
assessments.delegation (verify.yml 18:51 UTC: applied).

**Assessments were never recorded (fixed, 41319ba, needs publish).** The
scheduled job's per-person client limits only the tables on its list
(scope.server.ts OWN_TABLES); assessments was not on it, so every record
went in with no person and failed quietly: 0 recorded, the Mattress Firm
invitation among them. The reminder step would also have read everybody's.
A test now compares the list with the live structure. The end-to-end mail
test fails without the fix ("expected 0 to be 2").

**Storage, measured on the region's real postings** (docs/STORAGE.md):
30 people in one metro share 77% of what they keep (34% at 5); the lean
design projects 132 / 175 / 374 MB at 30 / 90 / 365 days (three metros 165 /
209 / 407). 2,376 postings skipped for distance had been scored by the model
first: scoring now follows the measuring (6823e11; live check at 23:15 UTC).
Stages 2 and 4 (removal, lean retention) wait for the owner's yes.

**People side by side: adaptive, up to six** (0b3388f, owner's approval):
least of six, the ceiling, free memory, half under load, the number of
people, and three plus own-key holders on the shared model key.

**Replies never written: one more try each** (08c1c90, needs publish),
judged on the thread now; drafts only, never sent from here.

**Scheduler, measured:** GitHub's own timer fired 3 times in 23.5 h for a
10-minute schedule and 1 of 7 sweep slots; the panel's tick wakes watch every
27-33 minutes (48 in 23.5 h), and watch starts each job when its cadence is
due (sweep: 4 hours, the owner's setting since 12:01). The skipped 15:37 and
17:37 runs lost no postings: readers look back days.

**Scorecard** (docs/SCORECARD.md, third step of verify.yml), owner, 19:00
UTC: discovery 192 h median posting age when found; coverage 51% (188 of
371); confirmed 67% (126 of 188); resume match median 60 (28); interview 1%
(2 of 188); reliability 2% of rounds with an error; passwords sealed 100%.

**improve.mjs** (second step of stuck.yml): Workday 19.4 model questions an
application sent; 47 postings stopped the same way after a retry; lanes
with nothing sent in 14 days named for a look.

**Account recovery** (ebd0396, migration 070000): a portal reset at most
once a week, remembered; UKG through the person's mailbox with their
consent; ADP's password screen recorded as evidence first.

**Assessment providers:** TestGorilla, HireVue, Criteria, SHL publish
employer-side APIs (behind the employer's plan or an ATS partnership);
none offers a candidate-side integration. The supported route is the
invitation in the person's own mailbox, as built.

## Sprint of 28 Nov, late afternoon (intelligence, throughput, autonomy)

**End to end, synthetic, real engine** (loadtest/e2e, e2e.yml; 6e509f0):
a Postgres built from supabase/baseline, PostgREST 12.2.3 under the same
ownership rules, a stand-in sign-in, mock employers on 127.0.0.1, and the
real `forusers.mjs apply.mjs`. Locally at 2 people, 4 postings each: every
ordinary posting sent once with its own person's details and a resume; a
human check refused by the mock employer and set out; a broken page set
out; nothing sent twice; two rounds at once sent nothing twice; a round
killed partway left what it held alone, and 91 minutes on the engine set
those out as "interrupted", never resent.
On a GitHub runner (run 46173175134, 3 at a time as production), 4
postings a person, 2 of them a human check and a broken page:

| people | sent / ordinary | twice | wrong person | round | per minute |
|---|---|---|---|---|---|
| 2 | 4 / 4 | 0 | 0 | 56 s | 4.3 |
| 5 | 10 / 10 | 0 | 0 | 110 s | 5.4 |
| 10 | 20 / 20 | 0 | 0 | 217 s | 5.5 |
| 20 | 40 / 40 | 0 | 0 | 382 s | 6.3 |
| 30 | 60 / 60 | 0 | 0 | 550 s | 6.5 |

Every human check refused by the employer and set out (30 of 30 at 30
people), every broken page set out, none recorded as sent. Two rounds at
once: nothing twice. Stopped partway: 1 in hand, left alone at once, set
out as interrupted after 91 minutes, nothing resent. These are mock
employers on the same machine: the round times measure the engine's own
work (browser, filling, waits), not real portals.

**People side by side, measured** (e2e.yml, 30 people, 4 postings each,
real engine, mock employers, no model keys):

| side by side | round | per minute | peak memory | all checks |
|---|---|---|---|---|
| 3 (production) | 558 s | 6.5 | 0.67 GB | clean |
| 6 | 278 s | 12.9 | 1.47 GB | clean |
| 10 | 178 s | 20.2 | 2.23 GB | clean |

Nearly linear, because a browser mostly waits. Not measured here: real
portals' own limits and the free model allowance shared by more people at
once (the keys were empty). Production stays at 3: with 2 people (one with
autopilot off) more side by side changes nothing today. Raising it to 6
when a fourth person is active is the owner's call; forusers now never
starts more than free memory holds (600 MB a person) whatever is asked.

**Certification scenarios** (loadtest/e2e/scenarios.mjs; e2e.yml input
`scenarios`, `none` by default, `all` or names; `scenario_people`). Eight
named tests on the same stack, each a pass or fail with its counts, one
JSON line each. Every round runs under netguard.mjs: model providers
answer 429, any other address off the machine is refused. Measured
locally (PostgreSQL 16, PostgREST 12.2.3, 3 side by side; peak memory is
the round's own process tree, shared pages counted in each process):

| scenario | 5 people | 30 people |
|---|---|---|
| ai-quota: every model call 429 | pass: 30 calls refused, 10/10 sent, mail 5/5 checks (35 refused calls), 0 on another's key | pass: 180 refused, 60/60 sent, mail 5/5 (186 refused), 0 on another's key |
| signin-refused: 2 of 5 refused | pass: 4/4 set out as login, 6/6 others' sign-in postings and 10/10 ordinary sent, 1 attempt per refused person, 0 in round 2 | pass (15 of 30 refused): 30/30 login, 30/30 and 60/60 sent, max 1 attempt, 0 in round 2 |
| session-expired: a portal session good for one application; a stored board session expired | pass: 5 expired cookies met, 10/10 sent on 10 fresh sign-ins, 0 on an expired one; board: 5/5 refused, replaced in the database sealed with the current key, reused without signing in; 40 secrets sealed, 0 in the clear in a dump or the log | pass: 30 expired cookies, 60/60 on 60 fresh sign-ins; board 30/30; 240 sealed, 0 in the clear (50 min) |
| start-stop: autopilot off for every other person | pass: 2 stopped, 1 of them partway; 0 sent after STOP (4 before the fix), 10 left queued, 30/30 after START | pass: 15 stopped, 1 partway; 0 sent after STOP, 88 left queued, 90/90 others sent, 180/180 after START (36 min) |
| key-rotation | pass: 40 secrets; 4/4 sign-ins on the old key; the engine's write sealed with the new; panel reseal 40/40 to the new key; old key alone opens 0; new key alone 4/4 | pass: 240 secrets; 29/29; reseal 240/240; old key alone 0; new key alone 29/29 |
| backup-restore | pass: 24 tables, 71 rows, 0 differ; 40 sealed values identical and open; RLS, 24 policies, grants identical; through the API 50/50 own rows, 0 others', call_keys refused as before, 0 anonymous | pass: 421 rows, 0 differ; 240 sealed; 300/300 own rows, 0 others' |
| fair-share: 10 queued, 3 a round, one capped at 2 | pass: 3 each and 2, none starved (4 each before the fix) | pass: 3 for each of 29 and 2, none starved |
| sustained: 5 rounds | pass: 10 sent a round, 50 in all, 0 twice, 0 left applying or open, 0 processes left, peak 2.9 GB then 2.2-2.6 GB | pass: 60 a round, 300 in all, 0 twice or left over, rounds 550-561 s, peak 3.1 GB then 2.3-2.5 GB (47 min) |

What they found, fixed in apply.mjs: autopilot was read once per round, so
switched off partway it let four more applications out (now read before
every claim); and the round's limit was checked before an await and counted
after it, so four workers sent 4 on MAX_JOBS=3 and 4 on a daily cap of 2
(now checked again in the same breath as the count).

Not covered: stored sessions for ordinary employer portals (the engine
keeps none: it signs in afresh each round; only the boards restore one,
and that is what the board half of session-expired runs); real portals'
and real providers' own behaviour.

**Shared fresh reader, first live run** (18:10 UTC, started by hand after
the 15:37 and 17:37 schedules did not fire; counting only): 1 person (the
other's autopilot is off), 442 employers in 807 s within 18 min, 891
pages, 7,767 fresh, 3,846 wanted, 253 near, 382 several, 3,211 far, 38
held, 0 saved. Against 14:27 per person: 262 employers in 481 s; the same
0.55 employers a second. The fetch-once saving shows only with two or more
people on autopilot.
Not covered: mail, assessments, interviews and offers (panel code, tested
in vitest only), quota exhaustion against a model (keys are empty).

**Eligibility** (eligibility.mjs, a9428ab): any age threshold answered from
the date of birth; a saved over-18 settles only the side it proves; years
of experience are not an age. Unit-tested; live once a form asks.

**Assessments: delegation apart from AI** (4d63a9a, migration 060000):
"permitted" only where the invitation says someone else may complete it
on the candidate's behalf; silence is treated as prohibited. Leave to use
AI is never leave to delegate. Nothing is completed for anyone either way.

**Onboarding report** (onboarding.mjs, second step of verify.yml), live at
18:07 UTC: owner 16 of 18 on file or settled by rule, blank citizenship and
date of birth; 14 postings waiting on an answer, 2 on the date of birth
(an age other than 18), 1 on citizenship. Person 2: blank street address,
city/state/zip, citizenship, availability; nothing waiting.

**Storage, measured** (136d7e2), live 18:06 UTC: 68.3 MB of 500. The same
posting saved for both people: 637 of 7,478 (8.5%), so one description per
posting would save 4.2 MB: a shared postings table is not the lever it was
taken to be. Skipped postings are 5,571 of 9,425 rows and 12.1 MB of the
33.7 MB table; 2,980 found in a day for 2 people against a cap of 300 each.
Proposal (needs the owner's yes; retention stays report-only): keep a
skipped posting as a stub without its description from the start, so it
still stops a duplicate. Projected 30 people, 30 days: about 1.4 GB instead
of 2.6 GB, still over the free 500 MB; saving fewer postings than can never
be applied to is the other half.

**Undrafted replies**: 77 (owner) and 2 (person 2) marked "no draft was
written", all inside the last 72 hours. A reset would offer them to the
drafter again; drafts are not sent unless auto-reply is on. Owner's call.

**Blocked postings, re-read at 18:03 UTC (169)**: the "possibly
misclassified" group (19) is an invisible check's field present and the
step refused: it cannot be told from a real score-based check without
evidence this program does not keep, and working round one is declined,
so these are not counted as recoverable. Defects (14) are named one by one
in the stuck report (no submit button 4, registration 2, no form 4, Oracle
issues 1, Workday search page 1, error 1, filed as a check 1).

## Sprint of 28 Nov, midday (verification, mail, rebuild, autonomy)

**Verified live (production, not synthetic):**
- Gmail with sealed tokens: 17:00 UTC reading, 28 read, 26 filed, 48 s.
- Personal AI key, sealed: opened and used by the engine at 16:31.
- Portal password, sealed: a Workday sign-in at 17:07 filled it and went
  on to step 3 (then stopped on a citizenship question, the owner's).
- Mail in six groups: live at 17:01, all six answering together.
- Three people side by side: live at 17:06 ("2 people, 3 at a time"),
  each person's output whole, 0 errors; the round took 9.5 min.
- Browser sessions: sealing is live; 0 sessions are stored (57 empty).
- Not live yet: the storage report and retention, schema_export and the
  assessments table: the code is published, the migrations are not
  applied (storage_report returned 404). Lovable's publish applies code
  only; the migrations have to be asked for by name.

**Mail bottleneck found and fixed** (72451b4, needs publish): on a quota
answer the model helper waited 12 s and 24 s and probed other models,
40-50 s a draft, with the clock checked only between drafts; and a draft
refused for quota was marked "no draft" for good. Now a deadline no model
call may cross, no waiting out a quota, the rest left for the next reading
unmarked, every message filed in one write.

**Rebuild from the repository** (7548702, needs migration 040000): the
database states its own structure; rebuild.mjs turns it into SQL and
compares a rebuild part by part. Round trip on the stand-in: 0
differences. rebuild.yml runs it against the live structure.

**Claims under contention** (e6864b5): 2 to 30 workers on one queue, each
claim its own commit: 0 taken twice, a stopped worker's posting set out.
Rounds cannot overlap: one concurrency group, never cancelled, and the
watch job starts a round only when the last has finished.
Fixtures: 6 browsers 264 s / 2.46 GB; 8 browsers 263 s / 2.43 GB.

**Waiting for the owner, exactly** (stuck.mjs, 170 at 17:07): 69 set out by
the SmartRecruiters rule (nothing seen on the posting), 18 possibly
misclassified (a check's field present, cause not shown), 17 sent and
unconfirmed (never resent), 14 boards that take only a signed-in account
(UKG 8, ADP 6), 14 programming defects, 13 missing answers, 8 genuine
human checks, 7 authentication, 4 assessments, 6 other. Person 2: 69, all
the same rule. 39 stopped the same way after a retry.

**Assessments as a component** (d78e2e2, needs migration 050000): record per
invitation, completion seen, one reminder inside the last day, expiry,
practice written here at no cost, listAssessments for the dashboard (the
card itself is Lovable's).

**Not done this sprint:** the end-to-end environment (real engine against
PostgREST, mock employers and mailboxes) — PostgREST is not packaged here;
on a runner it can run as a service container. Communication intelligence
beyond the mail fix.

## Open, in order (each with what it rests on)

0. **Workday "Desired hours (per week)"**, required, nothing on file: a
   question for the owner (it is on the Answers page), not to be guessed.
   (The PDF read-back warning is explained and repaired: see above.)
1. **Unconfirmed submits (17 on record; 13 from before the page's own
   evidence was kept).** The note now records what the
   page showed. After a few days: count how many showed a failed check or a
   required word. Only then decide whether "form still on screen, its own
   check failing on a required empty field" may be called not sent. It is
   never sent again from here without the owner's yes.
2. **Workday: "Are you 18 or older?" left empty (2), "How did you hear
   about us?" (2).** Seen in the stops; the cause is not. Read a Workday
   lane's log where one is retried before changing anything.
3. **Human checks: 94 of 185 stalls.** Not to be worked round. The one
   system that walls every application (67 a week) is set straight out for
   the person. Worth asking the owner: stop collecting from it?
4. **Sign-in walls: ADP 6, UKG 5.** An account exists and the password is
   not on file; a reset through the person's own mailbox is possible in
   principle and has not been built or approved.
5. **Local employers.** After the resolver has been through the map's
   employers: read `employers by how they were found` in the supply report.
   If "the map" places few on a system, the next reader to write is for
   whichever system holds most of the unplaced (ADP and UKG are read; Taleo
   21, Dayforce 14, Avature 9, Brassring 9, Jobvite 9, Paylocity 5 are not).
6. **Parked postings are retried after every commit**, whatever the commit
   changed (`requeueStaleParked`). With a deeper checkout the commit time
   of the applying code alone could be used.
7. **A model on the runner**: measured by `localai.yml` (see the
   morning of 28 Nov). Not used in production until the owner says, after
   the second measurement.
8. **Readers every 4 hours** (owner's yes, 28 Nov; 90cb20b). Before: a
   posting at an employer already read was 48 h old (median) when found.
   Measure again on 1 Dec with the supply report's "from employers already
   being read a week before" line.
9. **Bare postcodes** in locations are not placed (no free offline table
   reachable from where this was built).
10. **zod 3 -> 4** would clear the last high advisory; a major upgrade
    touching the panel's forms. Not started; the owner's call.
