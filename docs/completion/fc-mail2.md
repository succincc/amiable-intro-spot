# fc-mail2: email intelligence, verification codes, the lifecycle after submission, recruiter visibility (Operation Overdrive)

Branch `fc/mail2` (main cf45230 merged in at 81adec6). Migration range
20261204150000–20261204159999 (two used). Database prefix `mail_`, PostgREST
port 3106. Earlier work and its measurements: `docs/completion/fc-mail.md`
(fc/mail, parts 8 and 9). Everything here is **built and tested on isolated
infrastructure only**; nothing is released or proven in production.

Mail is untrusted text throughout: read by fixed rules, nothing in it is
followed, nothing from a message goes to a model, nothing is ever sent to an
employer from this work.

## Status by requirement

| # | Requirement (acceptance) | Status | Evidence |
|---|---|---|---|
| 9.1 | Rejection detection and accuracy across receipts, rejections, interviews, assessments, recruiter inquiries, codes, employer updates, offers; certified on a larger held-out set, per class, with intervals | tested-isolated | H4 (222) and H5 (121) held-out sets, each committed before any reader read it (c236943, 0074906); first readings and after-fix readings below; `src/lib/mail-corpus.test.ts` holds every set |
| 9.2 | No false transitions: a status moves only on a matched application + a classified (high-confidence) message + the precedence; ambiguous → no change, flagged; account isolation | tested-isolated | `src/lib/mailtransition.ts` (`classifyMessage`, `decideTransition`, `oneMoveEach`), 12 vitest cases; status-moving readings on H4/H5 after fixes: 0 wrong of 162 |
| 9.3 | Pure classify/transition API for RES's mailbox catch-up | built, tested-isolated | `src/lib/mailtransition.ts`: no database, clock or network; RES calls `decideTransition({ mail, apps, owner, own, threadJobs, history, interviewAt, rejectedAt }, "catchup")` per message and writes only `action: "move"` results (with `evidence`) |
| 9.4 | Reconciliation of mail already received: report-only first, `--apply` idempotent with evidence per correction | tested-isolated (local PostgREST end to end) | `mailreconcile.mjs`; migration `20261204150000_mail_refile.sql` (`public.mail_refile`), `loadtest/mail-refile.test.sql`; `loadtest/e2e/mailreconcile.mjs` (in e2e.yml) |
| 9.5 | The production slot, prepared not run: report-only pass counting missed rejections and wrong statuses | prepared, **awaiting a slot** | section 4 |
| 9.6 | Notices gate rerunnable after the catch-up | built, tested-isolated | `noticecheck.mjs gateReady`, `mail.yml` input `published_at`; `src/lib/notices-gate.test.ts` |
| HC.1 | Verification codes: ordinary verification vs human checks vs phishing-like/unrelated; `awaitCode({ personId, portalDomain, startedAt, timeoutMs })` only for the candidate's own mailbox, after a step the engine started for that portal within a short window, from the portal's sending domain; never printed or stored | built, tested-isolated; wired behind `VCODE_STRICT=1` (off) | `src/lib/vcode.ts`, `vcode.mjs`, strict mode of `src/routes/api/public/email/verify-code.ts` (needs a publish), `apply.mjs strictCodeOrLink`; section 3 |
| HC.2 | Fixtures for Workday, UKG, Paylocity, SuccessFactors, iCIMS; look-alike and stale codes rejected; precision/recall | tested-isolated | `loadtest/vcode-fixtures.mjs` (29 + 12 held out), `loadtest/vcode-fixtures2.mjs` (18 held out); section 3 |
| 17 | Lifecycle after submission: confirmation, correspondence, interviews, scheduling, assessments (only with written permission), deadlines, follow-ups, offers, reconciliation; never impersonate; minimal hand-off; calling optional and OFF | built, tested-isolated (pure + one read-only server function); gap analysis | `src/lib/mailstage.ts stageOf` (7 vitest cases), `getApplicationStage`; section 5 and its Lovable prompt |
| 10 | Inbound recruiter visibility: opt-in, revocable, verified facts only, per-field public page, existing portfolio link, official talent-community forms only, public-source discovery only, introductions only per authorised message, inquiry classification; server functions + feature-detected migration + Lovable prompt; all off by default | built, tested-isolated; **off** | migration `20261204151000_recruiter_visibility.sql`, `src/lib/visibility.ts`, `visibility.server.ts`, `visibility.functions.ts`; `src/lib/visibility.test.ts` (6), `loadtest/visibility.test.sql`; section 6 |
| Live | — | **nothing live** | needs: coordinator merge, Lovable publish, the two migrations applied on the owner's word, the switches |

## 1. The reader, certified on two new held-out sets

Both sets are fictional, written as distinct wordings (not one sentence in
several frames), and committed before any reader read them:

- **H4**, 222 messages (c236943), written without reading the reader's rules.
- **H5**, 121 messages (0074906), written after H4's fixes.

"Main" is `origin/main`'s reader (cf45230). Intervals are 95% Wilson.

**First readings (the certification figures):**

| Set | main | fc/mail2 at its first reading |
|---|---|---|
| H4 (222) | 41.4% | **77.9% [72.0–82.9]** |
| H5 (121) | 38.0% | **85.1% [77.7–90.4]** |

Per class, H4 first reading (recall | precision):

| Class | n | recall main → branch | precision main → branch |
|---|---|---|---|
| rejection | 50 | 38% → 86% [73.8–93] | 82.6% → 95.6% [85.2–98.8] |
| position_closed | 12 | 0% → 83.3% [55.2–95.3] | – → 100% [72.2–100] |
| receipt | 28 | 92.9% → 92.9% [77.4–98] | 49.1% → 76.5% [60–87.6] |
| status_update | 22 | 0% → 50% [30.7–69.3] | – → 84.6% [57.8–95.7] |
| interview | 29 | 24.1% → 58.6% [40.7–74.5] | 70% → 73.9% [53.5–87.5] |
| recruiter_inquiry | 16 | 12.5% → 50% [28–72] | 20% → 100% [67.6–100] |
| assessment | 15 | 33.3% → 80% [54.8–93] | 83.3% → 92.3% [66.7–98.6] |
| verification_code | 12 | 33.3% → 83.3% [55.2–95.3] | 100% → 100% [72.2–100] |
| offer | 12 | 58.3% → 91.7% [64.6–98.5] | 87.5% → 100% [74.1–100] |
| other | 26 | 84.6% → 96.2% [81.1–99.3] | 20.6% → 46.3% [33.7–59.4] |

Per class, H5 first reading (after H4's fixes):

| Class | n | recall main → branch | precision main → branch |
|---|---|---|---|
| rejection | 30 | 30% → 86.7% [70.3–94.7] | 90% → 100% [87.1–100] |
| position_closed | 7 | 0% → 100% [64.6–100] | – → 100% [64.6–100] |
| receipt | 17 | 76.5% → 88.2% [65.7–96.7] | 44.8% → 75% [53.1–88.8] |
| status_update | 12 | 0% → 83.3% [55.2–95.3] | – → 90.9% [62.3–98.4] |
| interview | 16 | 25% → 75% [50.5–89.8] | 80% → 100% [75.7–100] |
| recruiter_inquiry | 7 | 0% → 57.1% [25–84.2] | 0% → 100% [51–100] |
| assessment | 8 | 37.5% → 75% [40.9–92.9] | 100% → 100% [61–100] |
| verification_code | 6 | 33.3% → 100% [61–100] | 100% → 100% [61–100] |
| offer | 6 | 83.3% → 100% [61–100] | 100% → 100% [61–100] |
| other | 12 | 83.3% → 91.7% [64.6–98.5] | 16.7% → 47.8% [29.2–67] |

**Rejection recall on unseen mail (first readings, H4+H5): 69 of 80 = 86.3%
[77.0–92.1]**, main 34 of 80. Rejection precision at first reading: H4 95.6%,
H5 100%.

**Status moves (what matters for "no false transitions").** For each
message, the status its label implies against the status the reading would
move a matched, sent application to (high confidence only):

| | right move | wrong move | missed (no move) |
|---|---|---|---|
| H4 first reading (103 should move) | 83 | **6** (2 receipts and 1 update read as interviews, 1 "we will not be scheduling an interview" read as an interview, 2 recruiter first words read as interviews) | 19 |
| H5 first reading (59) | 51 | **0** [0–6.1%] | 8 |
| H4 after fixes | 102 | 0 | 1 |
| H5 after fixes | 57 | 0 | 2 |

The pipeline adds two more guards these counts do not count: a recruiter's
first word is filed with no application (`isColdInquiry`), and a placement
needs firm evidence (`placeDecisive`).

**After the fixes** (H4 and H5 are now tuned sets, not held out): H4 97.7%
[94.8–99.0], H5 99.2% [95.5–99.9]; tuned 100%, H1 100%, H2 97.6%, H3 98.5%
(unchanged). A fifth review set (14 look-alikes written to attack the new
phrases) read 11 of 14 at first; two were narrowed ("as you asked, we have
closed your application" is the person's withdrawal; "not able to offer you
a decision yet" is an update), one stays as known (a person hiring a
contractor, read as a recruiter at low confidence: filed, never moves a
status). Known misreadings, each with its reason: `src/lib/mail-corpus.test.ts`
`KNOWN` (12).

What changed (`src/lib/classify.server.ts`): conditional asks set aside
before the interview rules ("we'll contact you if we'd like to schedule an
interview"); a recruiter's first word read before the interview rules, at
low confidence; closed applications, "not being considered", "not the
successful candidate", "will not be scheduling an interview", "cannot offer
you a position", "have not been offered the post"; withdrawn jobs (closed
before any offer, the client pulled the role); confirmed, moved and
itinerary interviews; updates (under review by, paused, references received,
shortlisting delayed, marked as shortlisted); assessments (unfinished,
case study, one-way video platform); sign-in links; housing/apartment
applications are not jobs.

Expect real mail to read below these figures: the sets are fictional, and
the first readings (77.9%, 85.1%) are the honest generalisation numbers.
Production accuracy is not measured (section 4).

## 2. Transitions and reconciliation

`src/lib/mailtransition.ts` is the one judgement the live reading, RES's
catch-up and the reconciler share. A move needs all three: a high-confidence
reading in a deciding class, an application named on firm evidence
(conversation, requisition number, title, or the only application at that
employer; never moved from one application to another), and the precedence
(offer > interview > rejected > applied). Anything short of that is `flag`
(no change, a fixed reason for the person) or `file`. Rows of another person
are set aside and counted, never matched.

`mailreconcile.mjs` (report by default; `--apply`):

- rejections and withdrawn jobs: `rejectaudit.mjs`'s plan, written through
  `public.mail_reconcile` (migration 20261202150000, release D);
- interviews and offers an older reader missed: written through
  `public.mail_refile` (migration 20261204150000: SECURITY DEFINER, empty
  search_path, the caller's own rows, active members only, interview or offer
  only, never against an application on file as rejected, never an offer
  taken back, never between applications; the evidence on the move's
  `job_events.detail`: by, message_id, class, kind, rule, basis, confidence,
  from, to, mail_at);
- one move per application; an interview after a rejection is flagged;
- an interview or offer on file now read as something else: counted only,
  never walked back;
- without either function it writes nothing of that part and says so.

End to end on the local stack (PostgREST 12.2.3, stand-in sign-in, every
migration, `forusers.mjs` signing in as the owner and naming each person,
made-up mail for two people), `loadtest/e2e/mailreconcile.mjs`:

- report: person 1 — 3 status changes (applied → interview on title/high,
  interview → offer on only/medium, applied → rejected), 1 flagged (an
  interview for an application on file as rejected); person 2 — 1
  (applied → interview);
- `--apply`: exactly those, 4 `job_events` rows with evidence; the rejected
  application untouched; person 2's application moved only by person 2's mail;
- report and `--apply` again: 0 changes, 0 writes.

## 3. Verification codes and links (human-check intelligence)

`vcode.mjs awaitCode({ personId, portalDomain, startedAt, timeoutMs })`
refuses at once, reading nothing, unless this process recorded
(`noteAccountStep`) that the engine itself started an account or sign-in step
for that person and portal within two minutes of `startedAt`. It then asks
the panel's verify-code route in strict mode, which reads the person's own
mailbox through the existing Gmail integration (newer than 1 h, from the
portal's sending domains only) and judges each message with `vcode.ts`:
the address's domain (never the display name; look-alikes refused), after
the step and inside the window, not expired, not a human check (CAPTCHA:
the person's), not phishing-like, about a candidate account, a link only on
the portal's own tenant. The code is passed to `secret()` the moment it
arrives and handed to the caller only; logs carry verdict counts.

Wiring: `apply.mjs` code and activation-link waits go the strict way only
with the repository variable `VCODE_STRICT=1` (off). Turning it on needs the
panel published with the strict verify-code route first; until then the
engine keeps today's lookup (which is itself only called after the engine's
own step).

| Set | n | first reading | now |
|---|---|---|---|
| fixtures (tuned) | 29 | – | precision 12/12, recall 12/12, refusals 17/17 with the stated reason |
| held-out 1 | 12 | precision 2/3, recall 2/5 | 5/5 accepted, 7/7 refused |
| held-out 2 (66e214d, committed before reading) | 18 | precision 7/8, recall 7/8 (a "reply with your password and the code" accepted; a code written "7781 2045" cut to 7781) | 8/8 accepted, 10/10 refused |

Unseen first readings pooled: precision 9/11 = 81.8% [52.3–94.9], recall
9/13 = 69.2% [42.4–87.3]. Too few to call the judge's real-world precision;
the strict path stays off until the first production readings are counted.

## 4. Production slot request (prepared, not run)

**Report-only reconciliation over the owner's stored mail history** (and the
second member's, same run; counts only, writes nothing):

```
gh api repos/succincc/amiable-intro-spot/actions/workflows/mail.yml/dispatches -f ref=fc/mail2 -f 'inputs[audit]=mailreconcile'
```

- Expected duration: 3–6 minutes (two people).
- Reads per person: `jobs` with status applied/interview/offer/rejected/
  needs_help (one page per 1,000), inbound `emails` of the last 365 days
  (light columns paged, then bodies by id in batches of 50 with a 150 ms
  pause), `job_events` of kind interview/offer/rejected, one `profile` row.
  Writes: **0** (`mail.yml` never runs `--apply`; unit.mjs fails the build if
  it ever does).
- Output: per person, rejections read now and how they were filed, interviews
  and offers missed, status changes the rules allow (by transition), evidence
  strength, flags by reason, walk-back counts, isolation count.
- Not covered: mail an older reader dropped as "other" and never stored (the
  mailbox catch-up with durable ids is RES's).

`--apply` afterwards needs migration 20261202150000 (release D) and
20261204150000 applied, and the coordinator's word; then the report again
must say 0.

**Notices gate after the catch-up** (when urgent notices' build with the
catch-up is live): after the first whole 07:00 UTC hour following that
publish,

```
gh api repos/succincc/amiable-intro-spot/actions/workflows/mail.yml/dispatches -f ref=fc/mail2 -f 'inputs[audit]=notices' -f 'inputs[published_at]=<ISO time of the publish>'
```

It prints `TOO EARLY: judge the gate again after <time>` until that hour has
passed, and the rows the catch-up recorded. Urgent notices stay DISABLED
until it passes (unchanged gate: missed 0, wrong 0 or explained, no message
twice, ≤ 6 emails at the first live reading).

## 5. Lifecycle after submission (Workstream 17)

`src/lib/mailstage.ts stageOf({ app, mail, now, zone, followUpsSent,
assessmentsDone })` gives one application's stage (sent, confirmed,
in_review, assessment, interview_requested, interview_scheduled, offer,
rejected, closed), the message it rests on, when the employer last wrote,
and the one next step with who does it:

- offer → the person decides (with the stated deadline); never accepted,
  declined or negotiated by the program;
- interview with a time ahead → the person attends (meeting link);
  without a time → the person chooses one (the scheduling reply offers only
  times availability × preferences × calendar free/busy allow; booking only
  with both switches);
- assessment → the person's, with deadline and link, unless the assessment
  agent records both AI and delegation permission in writing;
- silence ≥ 14 days after a receipt → one follow-up *eligible*, through the
  person's own switch, once; ≥ 45 days → wait, no nudge;
- a no or a withdrawn job → nothing.

Reconciled with what exists (nothing duplicated): receipts
(`spreadReceipts`), replies (`replykind.ts`, six kinds, all off by default),
scheduling (`schedprefs.ts`, `calendar.server.ts` free/busy,
`booking.server.ts` + `booklink.mjs`: design, not live), notices
(`urgent.server.ts`: held), assessments (`assessagent.ts`, `assessexec.mjs`
lane off), outreach (`outreach.mjs`), calling (`caller.ts`: optional, paid,
OFF; quality and routing tests only, unchanged).

Read by the panel through `getApplicationStage({ jobId })`
(`src/lib/lifecycle-stage.functions.ts`): one application on demand, at most
50 of its messages, read only.

**Lovable prompt (exact):**

> On the job detail view, add a "Next step" line under the status: call `getApplicationStage({ jobId })` from `@/lib/lifecycle-stage.functions` when the view opens (query key `["stage", jobId]`). If `ok` is false or `stage` is null, show nothing. Show the stage name in plain words (sent, confirmed, in review, assessment, interview requested, interview scheduled, offer, rejected, position closed). Then by `stage.next.kind`: "handoff" → a highlighted line "Your turn: <choose a time | attend the interview | complete the assessment | decide on the offer>", with "by <due, local date and time>" when `next.due` is set and an "Open" link when `next.link` is set; "wait" → "Waiting on the employer"; "follow_up_eligible" → "No word for a while; a polite check-in is possible if your follow-up emails are on" (no button); "none" → nothing more. Do not add any button that sends, accepts or declines anything.

Gaps found, not filled tonight: (1) the stage is shown per application on
demand, not yet in the feed; (2) a
follow-up after silence has no sender of its own: `outreach.mjs` writes once
after applying, and the `follow_up` reply kind answers an employer's check-in;
an "eligible" follow-up goes nowhere until the owner decides it should;
(3) deadline monitoring for offers (a stated reply-by date) is computed here
but no reminder uses it (urgent notices remind only interview, scheduling
link, deadline, offer and assessment rows the pass records).

## 6. Inbound recruiter visibility (Workstream 10): all off by default

- `recruiter_visibility` (one row per person): `enabled` false by default;
  `fields` chosen one by one; `public_page`; a random 24-character `slug`;
  `published` built from the person's own profile facts at the moment they
  publish (display name, target role, searched titles, city/state or state
  only, years of experience, education level, relocation, earliest start,
  LinkedIn/GitHub/portfolio links); `contact_opt_in` for email/phone;
  `revoked_at`.
- Never shown, whatever is chosen: work authorization, sponsorship,
  citizenship, date of birth, veteran, disability, gender, race/ethnicity,
  salary, street address, postal code, resume text, anything about
  applications.
- The public page is served by `getPublicPortfolio({ slug })` (no sign-in)
  only while the panel's environment has `PUBLIC_PORTFOLIO_PAGES=1`, and only
  the published, chosen fields of an enabled, unrevoked page.
- Revoke: off, page gone, nothing published kept, any authorised
  introduction revoked.
- Introductions: `recruiter_intro_auth` records the person's approval of ONE
  exact message (sha-256) to one recipient domain, used once. No sender is
  built.
- Talent communities: `talentCommunityOk` accepts only the employer's own
  site or its hiring system's official form, never a job board's; the person
  submits it.
- Recruiter discovery: public sources only (an employer's own careers
  pages); not built tonight.
- Inbound inquiries: the reader's `recruiter_inquiry` class (above), filed
  with no application.

Migration `20261204151000_recruiter_visibility.sql`: two tables, own_rows
RLS (`app_uid()`, `is_active_member()`), nothing for anon, no function with
its owner's rights; `loadtest/visibility.test.sql` (off by default, own row
only, signed out nothing, pending member nothing, one authorisation per exact
message, the other person's row untouched); idempotent (applied twice).

**Lovable prompt (exact):**

> Add a "Recruiter visibility" card to Settings (Advanced), OFF by default. Read with `getVisibility()` and change with `setVisibility({...})`, `publishVisibility()`, `revokeVisibility()` from `@/lib/visibility.functions`. If `ready` is false, show "Recruiter visibility is not set up on this account yet." and nothing else. Otherwise show: a switch "Let recruiters find me" (`enabled`); under it, one checkbox per entry of `choices` (the key's text as the label; checked when `fields[key]` is true; saving sends `{ fields: { [key]: checked } }`); a switch "Public page" (`public_page`) and, only when `pagesOn` is true, the page address `/p/<slug>` once `slug` is set; a switch "Show my email and phone on the page" (`contact_opt_in`); a text box "Portfolio link" (`portfolio_url`, https only). A "Publish" button calls `publishVisibility()` and shows what `published` holds as a preview list; a "Revoke" button (with a confirm dialog: "This turns it off and removes your page.") calls `revokeVisibility()`. Show `never` as small text under the card and `keywords` as "How recruiters may search for you". Do not add any other field. Add a public route `/p/$slug` (no sign-in) that calls `getPublicPortfolio({ slug })` and renders `page` as a plain list of label/value pairs (links as links), or "This page is not available." when `page` is null. No analytics, no contact form, nothing else on that page.

## 7. Tests and certification

Local (Node 22):

- `node unit.mjs`: all 1035 passed (the fc-mail2 blocks: the refile
  migration's shape, the reconciler's plan, the vcode wiring; the TypeScript
  ones run on Node 22 here; checks.yml's Node 20 skips them).
- vitest, every file that reads mail (23 files) plus the new ones:
  `mailtransition`, `mailreconcile`, `mail-corpus`, `vcode`, `notices-gate`,
  `mailstage`, `visibility`, `sync-scripts`: all passed.
- `npx tsc --noEmit -p .`: clean. Engine eslint on every changed `.mjs`:
  clean. Panel eslint: no rule findings on new files; `classify.server.ts`
  keeps its prettier-only findings (not reformatted wholesale).
- SQL on the production structure with every migration:
  `mail-outcomes.test.sql`, `mail-refile.test.sql`, `visibility.test.sql`:
  passed; both new migrations applied twice.
- Mail e2e on the local stack (E2E_MIGRATIONS=1): `mail-pipeline.e2e.test.ts`
  7/7, `comms.e2e.test.ts` 8/8 (each run alone; run together in one vitest
  process against one database they interfere), `loadtest/e2e/mailreconcile.mjs`
  exit 0.

GitHub (fc/mail2):

- checks 46585578143 on cf36918 (head of the code): **success** (window,
  applier, panel, fixtures). An earlier run on 3415236 (46583980955) failed
  in the panel's vitest: the two new tables were not in `OWN_TABLES`
  (`scope.server.ts`); fixed in cf36918. Full vitest locally after the fix:
  108 files passed, 8 skipped (the PostgREST ones), 1030 tests.
- e2e with `with_migrations=true` 46585304394 on 3415236: **success** (sizes
  2–30: sent twice 0, wrong person's details 0; mail pipeline 7/7 and what
  cannot wait 8/8 at 30 people; no extension round; assessment lane;
  "mail read again, end to end": statusesWrong 0, eventsWithEvidence 4,
  secondRunQuiet true). Also 46582260351 on e65f08d: success. The first run
  (46580962465) failed before any test: the PostgREST download returned HTTP
  618 (infrastructure).
- loadtest 46582478626 on 99c3ac6: **success** (including mail-outcomes,
  mail-refile and visibility SQL on the production structure; no SQL changed
  after it).

## 8. Owner decisions and what is open

- Turning on: `VCODE_STRICT=1` after the strict verify-code route is
  published; `PUBLIC_PORTFOLIO_PAGES=1` on the panel and the visibility
  migration, both the owner's call.
- Whether an "eligible" follow-up after silence should ever be sent (and by
  which mechanism).
- Introductions: no sender exists; building one needs the owner's word.
