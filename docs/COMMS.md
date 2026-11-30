# Assessment, voice and communication intelligence (workstream F)

What was built on `v3/comms`, how each part is switched on, and what is
design only. Everything new is off or record-only as shipped. Nothing here
ever sends anything to an employer: the notices go to the person themselves.

The Lovable prompts for the new controls are in `docs/LOVABLE-COMMS.md`.

## Why (production, 29 Nov public `verify` log; counts only)

- 183 messages "asking for an answer" in 30 days; 2 still actionable. One was
  an interview invitation with a scheduling link, 43 hours old, with nothing
  written to anyone ("stays a draft: the person picks").
- 2 interview requests, 0 booked. Auto-reply is off for the owner.
- 6 assessments invited: 0 with a due date on record, 2 with no link on
  record, 0 done. So no reminder could ever have gone, and two of them said
  nowhere where to go.
- The mailbox is read about every 30 minutes (the `watch` round's own log);
  that is the floor for "immediate".

Nothing measured time to notice or time to action. Both are measured now.

## 1. Immediate notices (`urgent.ts`, `urgent.server.ts`)

On every reading of the mailbox (`cron/tick.ts`, step "what cannot wait"),
after `tellOwner`:

| Kind | What it is | First notice |
|---|---|---|
| `interview_request` | asks when the person is free, proposes a time, or invites them | this pass (new) |
| `scheduling_link` | a link to pick a time, any provider in `schedlink.ts` | `tellOwner`'s "pick an interview time" while the message is under 36 h old; this pass after that |
| `deadline` | an employer message asking for something by a stated day or hour | this pass (new) |
| `offer`, `assessment` | as before | `tellOwner`; recorded here so each is measured, and an offer is reminded |

Each notice says what is asked, by when, and the one thing to do, with the
employer's email beneath. Channels, all free and already in use: an email
from the person's own Gmail to their own address (`sendToSelf`; the subject
starts `ApplyNow: action needed - ...`), the top of the panel's activity
feed (`getActivity`, items with `urgent: true`), and, first in the daily
summary where the person has it on, "WAITING ON YOU NOW". `profile.notify_moments`
stays the master switch for every email; `notice_prefs` holds the person's
own settings (email at once, 0 to 2 reminders, quiet hours for reminders,
assessment reminders).

- **Once per message.** One row a message in `urgent_notices`
  (`unique (user_id, message_id)`). The send is claimed in the database before
  it is made (`email_state` none -> sending -> sent). A send Gmail plainly
  refused is tried again; one whose end is not known is never made again (it
  is shown in the feed instead).
- **Reminders.** 12 hours after the first notice, then 24 hours after that,
  never more: `reminders between 0 and 2` is a database check, so three
  messages at most. Where a stated time is nearer, 3 hours before it instead.
  Before a reminder goes, Gmail is asked whether the person wrote in the
  conversation from their own mail (labels and dates only).
- **It stops** when a reply went (from the panel, in the thread, or from
  Gmail), an interview was settled since (a later confirmation, or a booked
  hold), the assessment was completed, a newer message from the same sender
  overtook it, the application was turned down, its time passed, it is 14
  days old, or the person marks it done.
- **Untrusted text.** The employer's words are matched against fixed rules and
  quoted back to the person. They are never given to a model and never
  change what is sent or to whom (tested with an injected instruction).

### How it is switched on

1. Publish `20261130220000_urgent_notices.sql`. From then the pass RECORDS
   only (`mode = 'recorded'`): which messages it would have told the person
   about and when, and how each ended. Nothing is sent and nothing is shown.
   The reporters print "would have been told".
2. To send: a migration that replaces one function, and nothing else:

   ```sql
   create or replace function public.urgent_notices_live()
   returns boolean language sql stable set search_path = '' as $$ select true $$;
   revoke all on function public.urgent_notices_live() from public, anon;
   grant execute on function public.urgent_notices_live() to authenticated, service_role;
   ```

   From the next reading: first notices (six emails a person a reading at
   most), the feed items, reminders, and the three-hour and undated
   assessment reminders of section 3.
3. Each person can turn the immediate email off, set reminders to 0, 1 or 2,
   and set quiet hours (`setNoticePrefs`).

## 2. Scheduling

### Preferences (`schedprefs.ts`, `schedprefs.server.ts`, `scheduling.functions.ts`)

`scheduling_prefs`, one row a person: earliest and latest minute of the day,
days of the week, least notice (2 h to 14 d), the gap kept around anything
busy or held, the most interviews in a day, and a time zone. They only
narrow: a time is offered, confirmed or booked only if it is inside the
availability the person set and free on their calendar and held for nobody
else, AND inside the preferences. Applied wherever a time is chosen:
automatic scheduling replies (`replyplan.server.ts`), drafted replies
(`calendar.server.ts`), calls (`dial.server.ts`), the notice's "open on your
calendar" line, and booking requests.

**Switched on** by the person saving preferences, once
`20261130221000_scheduling_prefs.sql` is published. With no row, every caller
does exactly what it did before (tested: the same proposed time is confirmed
with no preferences and left to the person with them).

`profile.timezone` does not exist in production (every reader falls back to
America/New_York). `scheduling_prefs.timezone` is the first place a person
can set their zone; where it is set, the mail readers and the notices use it.

### Scheduling links (`schedlink.ts`)

Every link is classified by provider and by the kind of page it opens. What
public sources say (searched 29 Nov 2026; vendor pages could not be fetched
from the build sandbox, so each row is to be confirmed by the owner before
any provider is allowed):

| Provider | Candidate-side flow | What we do |
|---|---|---|
| Calendly | Public booking page: a time, a name, an email. No account. Its acceptable-use policy applies to invitees and prohibits access "by any means other than our publicly supported interfaces (for example, scraping)" and automated systems sending more requests than a person could | Notice now. The flow is designed for this page shape; NOT on the allow-list. Owner decision |
| Cal.com | Public booking page, same shape | Notice now; designed for; not allowed |
| Microsoft Bookings | A shared page is public ("anyone will be able to book ... as a customer"); a personal "Bookings with me" page may ask for a Microsoft sign-in | Notice now; designed for; stops at a sign-in; not allowed |
| Google appointment schedules | Public booking page; the owner may require an emailed PIN for people not signed in | Notice now; designed for; stops at the PIN; not allowed |
| GoodTime, ModernLoop | A page made for the one candidate by the employer's scheduling system | Notice only |
| Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Jobvite, BambooHR | The employer's hiring system's own page, keyed to the candidate | Notice only |
| iCIMS self-scheduling | The employer's hiring system; whether it asks for a sign-in could not be confirmed | Notice only |
| HireVue scheduling | An emailed or texted link to a self-schedule page tied to the candidate's record | Notice only |
| Workday self-scheduling | A task in the candidate's own Candidate Home account: needs their sign-in | Notice only, always |
| Paradox (Olivia) | A chat or text conversation with the employer's assistant | Notice only, always |
| SavvyCal, YouCanBookMe, HubSpot Meetings, Acuity, OnceHub, Chili Piper, zcal, TidyCal, Zoho Bookings, Doodle, Setmore, Koalendar | Public booking pages | Notice only (the flow is not designed for their layouts) |

A sign-in is never made for the person, a human check or a verification code
is never got round, and a chat is never held in their name: those are
"notice only" whatever is switched on.

Sources: calendly.com/legal/acceptable-use-policy and
/legal/invitee-terms-conditions; learn.microsoft.com/microsoft-365/bookings
(customize-booking-page, personal-bookings-faq); support.google.com/calendar/answer/10729749
and workspaceupdates.googleblog.com/2022/05/email-verification-for-booking-appointments-google-calendar.html;
doc.workday.com (candidate self-scheduling) and hr.wisc.edu's Workday guide;
support.goodtime.io (scheduling links); hirevuehelpcenter.zendesk.com
(candidate self-scheduling); paradox.ai/products/scheduling.

### Booking from a link (`booking.server.ts`, `booklink.mjs`): DESIGN, NOT LIVE

Built and tested against made-up booking pages only (`booktest.mjs`, 28
cases in a real browser). No real scheduling page has been opened.

Flow, with the same gates as an application:

1. The panel files a `booking_requests` row only where the person's
   "arrange interview times" switch, autopilot, auto-reply AND the "book from
   links" sub-switch are all on, the link is a plain public booking page the
   flow is designed for, free/busy could be read, and at least one time is
   acceptable. The row carries exactly the acceptable start times (inside
   availability and preferences, free, held for nobody else), good for two
   hours.
2. The runner (`booklink.mjs`, workflow `booklinks.yml`, by hand only), only
   while the person's autopilot and auto-reply are still on, opens the page, reads times only where each is written as an exact instant,
   chooses the earliest acceptable one, HOLDS it (the database checks it is
   one of the acceptable ones, fresh, and that both switches are still on),
   types only a name, an email and a phone, records the press, presses
   Confirm ONCE, and records what the page said.
3. A human check, a sign-in, a verification code, a required question, a
   required box, two confirm buttons, or a page that leaves for another site:
   stopped for the person, nothing sent. After the press, anything but a
   plain confirmation is `uncertain`: told to the person, never tried again.

The database refuses (trigger `booking_requests_guard`, error code BK001): a
request for a person whose switches are not both on; a time not in the list
or chosen from a stale list; a second press; going back to try again after
a press; any change after an ending.

**To switch on, all of:** publish `20261130221000`; the owner sets repository
variables `BOOK_FROM_LINKS=1` and `BOOK_LINK_PROVIDERS=<keys>` (empty as
shipped) after deciding provider by provider; a provider-specific adapter is
written and proved for each allowed provider (the generic reader handles
pages that expose times as exact instants; no real provider's page has been
checked against it); the person turns on both switches; and `booklinks.yml`
is given a schedule.

## 3. Assessments

- **Links kept** (`maillinks.ts`, `gmail.server.ts extractText`): the address
  behind an HTML button was lost when a message was read as text. It is now
  kept beneath the text under `[Links in this message]`. What a message is
  and which application it is about are still read from its words alone
  (`withoutLinks` in `classifyEmail`, `emailKind`, `matchJob`, `ownWords`,
  `extractCode`), so stored addresses do not sway classification or matching.
  This is a LIVE change to how new mail is stored (it fixes "no link" on 2 of
  6 production invitations); it changes no classification.
- **Recognition**: `assessmentLink` (known assessment and form hosts, the
  link's own words, the only actionable link); 40 more providers; two kinds
  that are the person's own whatever is said, `background_check` (consent and
  identity details, never typed) and `reference_check` (their referees); a
  personality provider is no longer filed as a skills test.
- **Deadlines** (`deadline.ts`): "within two business days", "you have 5
  days", "active for 7 days", "by 5 PM on Thursday", "by end of day
  tomorrow", "no later than close of business Wednesday". The employer's own
  promises ("we will be in touch by Friday") are passed over. The agent's
  pass fills a missing link and due date on open records from the invitation.
- **Reminders**: 3 days and 1 day ahead as before (live). New, and only once
  notices are live: 3 hours ahead (`final_reminded_at`), and where no deadline
  is stated a note at 2 days and one at 5 days (`nudges`, 2 at most).
- **Completion**: more wordings; a provider's completion mail completes the
  right one of several by the employer it names; the person can mark one
  done or not needed (`setAssessmentDone`), and done resumes the application
  that waited on it under the same guard (never one pressed or held).
- **Closed, not chased**: page expired, application turned down, past due,
  set aside (`closed_reason`).
- The database still refuses the agent without BOTH permissions in writing,
  and now also for the two new kinds (`assessments_agent_needs_both`). No
  test-taking agent exists; `agentLive` is false everywhere.

**Switched on:** the link, recognition, deadline-reading and completion
changes are live with the code. The new kinds, `closed_reason`, the
three-hour reminder and the notes need `20261130222000_assessment_deadlines.sql`;
the two new reminders also need notices live. Before it, a new kind is kept
as `unknown` (the person's), and nothing else changes.

## 4. Voice (`caller.ts`, `dial.ts`): optional, paid, off by default; no real calls

- Transcript tests (`voice-transcripts.test.ts`): 13 scripted calls, each
  audited for: the disclosure first with the right recording notice; no
  second introduction except to a new person after a transfer or when asked;
  never speaking as the applicant; short turns; nothing said twice; no time
  agreed or even named outside the open times; no fact stated that was not
  confirmed.
- What the transcripts found and fixed: a four-sentence reply at the front
  desk; the same deflecting sentence said twice in one call; "can he start
  Monday?" not read as a start-date question; "what is this regarding?"
  ending the call instead of being answered in one sentence.
- New: asked to repeat (shorter, never the opening over); "is this a sales
  call"; "which position"; "did he apply"; hold in mid-call; a call back
  passed on and never promised; a voicemail message; a time picked by its day
  or as "the first one" said back in full, and asked about where two fit.
- Fixed: a call setup of "US" with no state was read as a one-party state.
  It is now the strictest notice (the other end may be anywhere), as is any
  code that is not a state's.
- Calls use the scheduling preferences for the open times they are given.

## 5. Reporters

- `actionable.mjs`: what cannot wait by the engine's own rules; scheduling
  links by provider and what is done with them; the older notices' own time
  from arrival to told (from `emails.notified_at`, available in production
  today); immediate notices: time to notice, time to action, told by,
  reminders, still open, and the zeros.
- `conversations.mjs`: interview requests told and acted on; scheduling
  preferences and switches; booking requests by ending, and two zeros
  counted from the rows.
- `assessreport.mjs`: a due date and a link on record at all; reminders by
  stage; closed reasons; done as the person said.

## 1 December: what production's record showed, and what changed (ov/comms)

Counts from verify run 46424403108 on this branch (30 Nov, 13:05 UTC; all
migrations through 20261130222000 applied since about 04:40):

- **Immediate notices recorded nothing.** `urgent_notices`: 0 rows for both
  people, while 8 messages are urgent by the rules (one a Paradox scheduling
  link 63 h old, told by the older notice). Cause, proved on the real
  database API (PostgREST 12.2.3, supabase-js 2.119.2): the pass wrote the
  new rows together, a row already told by the older notice carried
  `noticed_at`, `noticed_by` and `email_state` and an untold one did not, and
  an array is written over the union of its columns with a missing one as
  NULL. `email_state` is NOT NULL: the write was refused (23502) at every
  reading. Fixed: every row carries every column, and one refused row no
  longer keeps the others out (`urgent.server.ts`; unit test emulating the
  array write; `comms.e2e.test.ts` on PostgREST: 0 recorded before, 2 after).
  This is a correction and goes live with the next publish; it still only
  records until the switch below.
- **Switch-on cannot flood.** A first notice is emailed only while its
  message is at most 72 hours old (`EMAIL_WITHIN_H`); an older one (the
  backlog recorded meanwhile) is shown in the panel, never emailed and never
  reminded; no reminder about a message over five days old unless a time it
  states is still ahead; six emails a person a reading at most, as before.
  Notes on undated assessments only in their first five days, two a pass.
- **Less read every reading.** The pass reads the last 72 hours of asking
  mail whole-list and the open notices' own messages by id (it read 14 days).
- **Gate before the switch** (`docs/completion/20261201150000_urgent_notices_live.sql`,
  held out of `supabase/migrations/`): after this branch is published and
  the pass has recorded for a day, `verify.yml`'s last step
  (`noticecheck.mjs`) must show rows on record, 0 rows for one message, 0
  conversations told twice by one sender, 0 wrong by a fixed rule (or each
  explained), 0 missed, and the first live reading at six emails or fewer.

**Assessments** (`assessgap.mjs`, same run): 13 open of 15; 9 recorded at the
employer's own page (`portal`), 4 by email; no due date 13: 8 portal stops
with no mail about the application at all, 1 whose mail states none, 4
invitations that state none (none has deadline words the reader misses). No
link 2: both stored before links were kept. So no due date exists to be
found in the stored mail; the backfill (`assessfill.ts`, in the agent's hourly
pass) fills what later mail says (a reminder's "expires in 3 days", a
provider, a kind, done), reads each pre-fix invitation again from Gmail
once (read-only, three a pass) for its links, and never makes a record the
form engine's. Undated ones get the two notes once notices are live.

## Tests

`npx vitest run` (urgent, urgent-server, schedprefs, assess-deadlines,
voice-transcripts, comms-feed, comms-reporters), `node unit.mjs`,
`node booktest.mjs`, `psql -f loadtest/comms.test.sql` on a database with
every migration, and `src/lib/comms.e2e.test.ts` on the e2e stack
(`loadtest/e2e/run.mjs` runs it after the mail pipeline's).
