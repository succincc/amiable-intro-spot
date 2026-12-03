# Assessments with minimum personal involvement (cert/assess)

The owner asked: "ensure assessments are automatically taken by agent; user should never take an assessment."

The coordinator's binding position, already given to the owner, keeps the standing rule. ApplyNow never has AI take
a test that measures the candidate personally: cognitive, skills, coding, proctored, a video interview, or anything
that asks the candidate to attest they completed it themselves. Everything else is automated as far as the record
and the employer allow. This document says what is automatic now, what the person still does, and how to keep that
to the minimum.

## 1. Who does what, by type

| Type | Examples | Who does it | Why |
|---|---|---|---|
| Factual questionnaire | availability, shifts, pay expectation, years, education, start date | ApplyNow (the lane, mode `on`; or the form engine's queued job in a round) | facts from the verified record only; a field no verified fact answers leaves the whole form to the person, never a guess |
| Eligibility form | authorized to work, sponsorship, 18 or older | ApplyNow, from the person's user-confirmed answers only | a legal answer is never inferred; unconfirmed means the person |
| Administrative form | contact details, availability form, references list | ApplyNow where every field is a verified fact; else the person | a signature, SSN, date of birth, consent or ID upload is always the person's ("protected") |
| Scheduling | pick an interview time | ApplyNow where the booking rules allow it (scheduling prefs, `book_from_links`); else a one-tap link | outside this lane: the scheduling pass |
| Personality / work style | Traitify, Predictive Index behavioral, SHL OPQ, Criteria EPP | the person today. Optional future: the work-style profile (section 3), with consent and written provider permission | it measures the person; providers normally require the candidate's own completion |
| Cognitive | CCAT, Wonderlic, SHL Verify, numerical/verbal reasoning | the person, always | measures the person's ability; timed |
| Skills | typing, Excel, customer-service simulation, Harver | the person, always | measures the person's skill |
| Coding | HackerRank, Codility | the person, always | measures the person's skill |
| Video interview | HireVue, one-way video | the person, always | it is the person on camera |
| Proctored / identity-checked | webcam, lockdown browser, photo ID | the person, always | identity and proctoring walls are never passed for anyone |
| Work sample / written exercise | "write a reply to a customer" | ApplyNow only with BOTH written employer permissions AND the member's own authorization (`assess_delegate`, default OFF); otherwise the person | delegated completion needs both parties' consent |

## 2. What runs now (execution, not detection)

- Mode `on` (`assess.yml`, by hand or on schedule with `ASSESS_SCHEDULED_MODE=on`). For each open factual
  questionnaire or form with a link, the lane:
  1. opens the link in a window held to the link's own sites;
  2. answers every field from verified facts;
  3. reads the form back;
  4. checks STOP (`profile.autopilot`): at the start, before every item (new) and at the press (new);
  5. calls `begin_submit` on the form's own job row, which holds STOP, the daily cap and once-only;
  6. presses Submit once.
- Completion is tracked. The assessment row gets `status = completed`, `completed_by = form_engine` and the
  `submission` evidence (pressed, confirmed). The application waiting on it (`needs_help/assessment`) goes back to
  `queued` (`resumed_at`).
- A send that is unconfirmed is never pressed again. The mail pass confirms it.
- `ASSESS_SCHEDULED_MODE` takes `off` (also when unset), `rehearse` or `on`; it is documented in the header of
  `assess.yml`. It stays `off` until the owner sets it, after the production rehearsal (section 5).

## 3. The optional one-time work-style profile (design; NOT built)

Idea: the member answers a canonical work-style inventory once, in their own words. A personality questionnaire is
then answered from the member's own recorded answers, never from a model's guess. All three conditions must hold:

1. the member's explicit consent (`assess_delegate = true`, plus a consent record);
2. the provider or employer permits it in writing (the lane's existing `permission_evidence`; no prohibition and no
   personal-completion attestation on the page);
3. every item on the page maps exactly to an item the member answered. Anything unmatched hands the whole
   questionnaire back to the person.

Not built, because it is neither safe nor quick:
- None of the 18 production records carries any written permission (0 of 18 "permitted").
- The common providers (Traitify, Predictive Index, SHL) ask the candidate to complete it personally. Under this
  design they stay the person's.
- Exact item mapping needs a licensed item bank we do not have.

Migration sketch (owner decision first; additive, idempotent, own rows only):

```sql
alter table public.profile add column if not exists assess_delegate boolean not null default false;
create table if not exists public.workstyle_answers (
  user_id uuid not null references public.profile (user_id) on delete cascade,
  item_key text not null,           -- canonical inventory item
  answer text not null,             -- the member's own choice, verbatim
  answered_at timestamptz not null default now(),
  primary key (user_id, item_key)
);
grant select, insert, update, delete on public.workstyle_answers to authenticated;
alter table public.workstyle_answers enable row level security;
create policy workstyle_own on public.workstyle_answers for all to authenticated
  using (user_id = public.app_uid() and public.is_active_member())
  with check (user_id = public.app_uid() and public.is_active_member());
```

(Also: add it to `OWN_TABLES`, the partial-state checks and the removal test.)

UI sketch:
- Settings, under "Assessments": "Answer a short work-style profile once (about 10 minutes)".
- One statement per screen, with the same choices the common inventories use.
- A separate consent switch: "Let ApplyNow use my own answers where an employer allows it". Off by default, with a
  plain explanation of what it does and does not do.

## 4. For the rest: preparation, reminders, one tap

- Prep brief: every personal item carries a short brief (what it is, format, time, 3 to 5 tips) and the direct
  link (invitation, else the Workday candidate home, else the posting). Built: `AssessmentsView`, "Prepare".
- Reminders (built, deadline keeping): 3 days ahead, the last day, the last 3 hours; at most two notes on an
  undated one.
- One-tap batching (design): a "Do them in one sitting" action on the personal group. It opens a single page that
  lists the personal items in due order, with the brief and link for each and "I've done it" after each. This is a
  front-end addition on `listAssessmentCategories` only; no backend is needed.

## 5. Production evidence

- Isolated e2e (`assesstest.mjs`, 29 checks, runs in `e2e.yml`):
  - A synthetic questionnaire is completed end to end: filled from facts, Submit pressed once on a local fixture,
    the row recorded `completed` by `form_engine` with submission evidence, and the waiting application re-queued.
  - Rehearsal fills 6 forms (14 fields) and prints masked per-field outcomes. It records, claims and presses
    nothing (the record is compared before and after).
  - STOP switched on mid-run sends nothing.
- Production rehearsal (slot request R1):
  - `assess.yml` on main, `mode=rehearse`, `limit=10`, `model=off`, in a gap between rounds.
  - It opens each real outstanding factual questionnaire or form the rules allow, fills it from the record (typed only where the plan would send it: every field answered from
    verified facts), and stops before any press. It prints per form "field #n <topic>: filled from record / left for the person /
    protected".
  - Expected 3 to 6 minutes (browser install plus at most 2 forms per person). Rows read: about 20 assessments and
    the profile. Rows written: 0. Never Submit, never Next.

## 6. The 18 production records under each policy

Source: the reconciliation of 3 Dec (verify run 47056921297, counts). 13 are open; 5 are closed (rejected).

| Policy | Automatic (open records) | The person's | Notes |
|---|---|---|---|
| Before Genesis (lane off) | 0 of 13 | 13 | 0 completed by ApplyNow |
| Now, `ASSESS_SCHEDULED_MODE=on` | up to 2 of 13 (the 2 open screening questionnaires; 1 already has its job row queued) | 11 (9 Workday "Take Assessment" steps, 2 Traitify personality) | if the second is the Qualtrics candidate-experience survey, it is optional: nothing for anyone to do |
| Plus the work-style profile, with consent | up to 2 more (Traitify) only with written provider permission; 0 with today's record (0 of 18 permitted) | 11 | Traitify asks for the candidate's own completion |
| Plus a portal-task reader (future: open the Workday task with the member's portal account and classify it) | up to 9 more, only those that turn out to be factual questionnaires | the rest | the step's provider is not visible from outside today |
| The owner's literal ask (agent takes everything) | 13 of 13 | 0 | refused by the standing rule for tests that measure the person |

## 7. "Never show me assessments" (built; the owner's update)

A per-member switch: `profile.assess_never_show`, OFF by default. Migration `20261213141500_assess_never_show.sql` is
additive and idempotent: one boolean column on `profile`, plus two reopen marks (`jobs.assess_reopened_at`,
`assessments.reopened_at`). All are covered by the tables' existing own-row RLS; nothing is granted to anon. The owner
turns the switch on in Settings.

When it is ON:

1. Everything automatable stays automatic, from the verified record: factual questionnaires, eligibility and
   administrative forms, and work-preference questions with factual answers (the lane and the form engine, sections
   2 and 5). Then the application resumes.
2. An application whose employer requires a personal assessment is quietly set aside:
   - A portal "Take Assessment" stop becomes `jobs.status = skipped`, `skip_reason = 'set aside: personal
     assessment required'`. Nothing is pressed.
     - In the round, at the stop itself (`apply.mjs`).
     - For older ones, once a round (the round's lead lane).
     - At once when the member turns the switch on (`setAssessNeverShow`).
   - An emailed invitation to a cognitive, skills, coding, personality, video or work-sample test is closed on its
     record (`closed_reason not_needed`, `executor_reason set_aside_personal`). A work sample or written exercise
     stays open when the member authorized delegated completion, because the lane may complete it:
     - by the mail pass as it arrives, with no notice and no drafts (`moments.server.ts`);
     - by the round for older ones.
   - Because it is closed or no longer parked, it never appears in Needs your attention, the Home attention count,
     the notifications or the daily summary's assessment section.
   - An invitation that is neither personal nor automatable (an unknown kind) is still told and shown, so no
     deadline is missed unseen.
   - The set-aside and reopen writes to the assessment record go through the trusted path (the person's own rows over
     the service client, after their sign-in), as `assessments_trusted_guard` requires.
   - Questions are not affected: a set-aside posting is no longer parked, so its questions are not asked.
3. Reopen: Applications, "Set aside" (`listSetAside`, `reopenSetAside`; UI `SetAsideApplications`), one row per
   application.
   - One stopped at a portal's assessment step goes back to the person (`needs_help/assessment`).
   - One set aside before its form opened goes back to the queue.
   - An invitation opens again.
   - A reopened item is never set aside again (the dedicated reopen marks, which no other write touches).
4. Claim time (learning):
   - A posting that states in its own words that a personal assessment is required ("must complete a personality
     assessment", "a cognitive ability test is required") is set aside before its form opens. "May", "optional"
     and "if selected" do not count.
   - Employers and hiring systems seen requiring one (set aside, or parked at an assessment) are counted at claim
     time and logged by system. They are ranked lower in the report only: the queue order is the database's
     `claim_next_job` and is not changed here (no hard exclusion without the posting's own words).
5. The daily summary, with the switch on, prints the month's count only: "LAST 30 DAYS: N applications set aside:
   personal assessment required."
6. The setting: `NeverShowAssessmentsRow` (`assess-never-show.tsx`) shows the copy "Never show me assessments.
   ApplyNow completes questionnaires and forms for you. If an employer requires a test you must take personally,
   ApplyNow sets that application aside instead of asking you." The coordinator wires it into Settings, and
   `SetAsideApplications` into Applications' "Set aside" filter, at merge.

Under this switch, the 18 production records of 3 Dec (13 open) come out as:

| | Records |
|---|---|
| Automatic | up to 2 (the screening questionnaires) |
| Set aside, reopenable | 11: 9 Workday applications at "Take Assessment", 2 Traitify invitations |
| Shown to the member | 0 |
| Already closed | 5 |

This lowers sending only in that the 9 set-aside applications are no longer waiting for the member. The one-time
action that restores any of them is Reopen.

Tests:
- vitest `assesspolicy.test.ts`:
  - a set-aside or personal item is counted nowhere in attention;
  - only personal, never-pressed items are set aside; factual forms stay automatic;
  - nothing is submitted;
  - reopen works and sticks;
  - the summary line.
- unit "never show me assessments: claim-time rules".
- e2e `assesstest.mjs`: personal tests are never sent; STOP mid-run sends nothing.
- `code-review` (medium) on the diff: 10 findings, all fixed before the first push:
  - the trusted-guard path;
  - claim-time reopen goes back to the queue;
  - work samples stay open when the member authorized delegation;
  - invisible unknown invitations;
  - "technical interview" is no longer read as a test;
  - dedicated reopen marks;
  - `updated_at` on set-aside writes;
  - one count per application;
  - rehearsal types only forms the plan would send;
  - a reopen error toast.
