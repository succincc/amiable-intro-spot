# Lovable: release D, Resolve All & Resume Applying, standing answers, employer addresses, rejections, next step, recruiter visibility (2 Dec 2026)

One prompt, for the publish after release C is healthy. Release D is the
branch `fc/int2`; the coordinator merges it to main before this is pasted.
Release E's three migrations (`docs/LOVABLE-RELEASE-E.md`) are applied
before this one's last two. Do the four parts in order.

## 1. Eight migrations: apply, mirror, regenerate the types

Apply exactly these eight files, as written, in this order. Each one can
safely be applied twice (certified on a copy of the production structure:
every migration through 20261204151000 applied in order, release E's three
included, then these eight
again; `schemacheck` 0 errors, 0 behind).

1. `supabase/migrations/20261202150000_mail_outcomes.sql`
   - Two functions: `sync_job_from_email` keeps offer > interview >
     rejected > applied, and `mail_reconcile` records where each change
     came from. Both act only on the caller's own rows.
2. `supabase/migrations/20261202151500_employer_rootcause.sql`
   - `company_candidates.rootcause` and `rootcause_at` (why an employer
     was not placed, with its evidence). Nullable, nothing filled in.
3. `supabase/migrations/20261202160000_discovery_knowledge.sql`
   - `company_candidates.discovery` (nullable jsonb, with its comment). No
     policy or function change.
4. `supabase/migrations/20261203110000_employer_addresses.sql`
   - The table `employer_addresses`: each previous employer's street
     address, per person; own rows only (four policies), removed with the
     person.
5. `supabase/migrations/20261203110500_employer_places.sql`
   - The shared cache `employer_places` (employers' published workplace
     addresses): members read, only the engine's login adds, nobody
     changes or removes.
6. `supabase/migrations/20261203130000_standing_answers.sql`
   - `profile.standing_answers` (an object up to 8 KB, or null; no default)
     and the table `resolve_passes` (the Resolve All pass's record; own
     rows only, one per source).
7. `supabase/migrations/20261204150000_mail_refile.sql`
   - `public.mail_refile`: SECURITY DEFINER with an empty search_path, the
     caller's own rows, members only, closed to anonymous; it refiles a
     message and its application with the evidence kept. Run by the engine
     only on the owner's word (report first).
8. `supabase/migrations/20261204151000_recruiter_visibility.sql`
   - Two tables, `recruiter_visibility` (one row per person, OFF by
     default) and `recruiter_intro_auth` (one approved message per row);
     own rows only, nothing for anonymous, no function.

Do NOT apply `supabase/migrations/20261201150000_urgent_notices_live.sql`.

Then mirror the eight into `drizzle/migrations` and regenerate
`src/integrations/supabase/types.ts` from the database. `node
schemacheck.mjs` must say "0 errors, 0 behind" (the branch already carries
the generated entries for `employer_addresses`, `resolve_passes`,
`profile.standing_answers`, `recruiter_visibility` and
`recruiter_intro_auth`; regenerating must not remove them).

## 2. Publish the server changes (do not edit any of them)

- **Resolve All & Resume Applying:** `resolveall.functions.ts`,
  `resolveall.server.ts`, `standing.ts`: `resolveAll()`,
  `getResolveStatus()`, `getStanding()`, `setStanding({ answers })`.
- **The Questions page reads stopped questions as a person reads them:**
  `formintel.ts`, `questionnaire.ts`, `answerpath.ts` (a site's search bar
  or cookie banner is never a question; "middle name middlename
  middlename" reads "middle name").
- **Employer addresses:** `employer-addresses.functions.ts`,
  `employeraddresses.server.ts`: `getEmployerAddresses()`,
  `answerEmployerAddress(...)`.
- **Rejections:** `rejections.ts`, `rejections.functions.ts`:
  `getRejections()`; `mailstatus.ts`.
- **Work availability** (release B's functions, unchanged).
- **Mail (fc-mail2):** `mailtransition.ts`, `mailstage.ts`,
  `lifecycle-stage.functions.ts` (`getApplicationStage({ jobId })`, read
  only), `vcode.ts`, `notices-gate`; `visibility.ts`, `visibility.server.ts`,
  `visibility.functions.ts` (`getVisibility`, `setVisibility`,
  `publishVisibility`, `revokeVisibility`, `getPublicPortfolio`). The public
  page is served only while the panel's environment has
  `PUBLIC_PORTFOLIO_PAGES=1` (not set by this publish).

## 3. Six interface changes

Do not modify any file in `src/lib`, `src/routes/api`, `supabase/` (apart
from part 1), `extension/` or any `*.mjs`.

1. **"Resolve All & Resume Applying" card, at the top of the Questions page
   (`src/routes/_authenticated/review.tsx`), in a new component
   `src/components/mission-control/resolve-all-card.tsx`.**
   - A primary button "Resolve All & Resume Applying" calls `resolveAll()`
     from `@/lib/resolveall.functions`. While the result says
     `pending: true`, show "Working through your questions..." and call
     `getResolveStatus()` every 10 seconds (stop after 5 minutes). If
     `ready` is false, show "Not switched on yet" and disable the button.
   - Three numbers from `last`, each with a one-line caption:
     **Resolved** (`last.resolved`: "questions answered from your record,
     your confirmed preferences and calculations"), **Released**
     (`last.released`: "applications back in the queue; they are sent in
     the next rounds, within your daily cap"), **Remaining**
     (`last.remainingCount`: "questions only you can answer"). Under them,
     "Last run: <time>" from `last.at`, and "<waitingPostings>
     applications are waiting on your answers".
   - Below, `last.remaining` (already sorted by what each frees), one row
     each: `label`, and "Answering this frees N application(s) (on M)" from
     `freesAlone` and `postings`. A row whose `ask` starts with `standing:`
     opens the standing-answers card (change 2) at that question;
     `availability:profile` opens release B's availability card;
     `fact:work_authorized` and `fact:needs_sponsorship` open release C's
     two U.S. questions (`confirmWorkAuthorization`); every other row opens
     the existing review item with the same key (`saveReview`, as today).
   - Released is not sent: never show "Released" as applications sent.
2. **"Answer once, used everywhere" card, under it, in
   `src/components/mission-control/standing-answers-card.tsx`.**
   - `getStanding()` returns `ready` and `questions` (key, label, kind,
     value, at). Show each label with Yes / No buttons (`kind` yesno or
     ack), a number box in pounds (`number`) or a short text box (`text`).
     Nothing pre-selected; an unanswered one shows "Not answered: forms
     that ask it wait for you". Each change saves with
     `setStanding({ answers: { [key]: value } })` (null clears it) and shows
     "Authorized <date>" from `at`. On `ok: false` show its `error`.
   - Above the list: "ApplyNow uses these only where a form asks exactly
     this. It never answers questions about criminal history, citizenship,
     disability, veteran status or other personal declarations for you,
     and never accepts an arbitration agreement, a waiver, a non-compete, a
     background-check or drug-test authorization form or a signature."
   - The list includes three new questions; show them like the others:
     "Are you 21 or older?" (`age_21`), "May ApplyNow agree for you that an
     employer may record or transcribe your interviews (...)?"
     (`interview_recording`) and "May ApplyNow agree for you that an employer
     may use an AI or automated tool to review your application?"
     (`ai_screening`). Until the person answers the last two, an application
     asking that consent waits for them. (Routine acknowledgements needed to
     apply at all, a privacy notice, the terms of use for applying, the
     accuracy of the application, are acknowledged under the person's START,
     as today; arbitration, check or test authorization forms, third-party
     sharing and anything financial are always the person's; marketing and
     texts never.)
3. **"Employer addresses" card on the Questions page,** below the
   existing `<ReviewCard mode="questions" />`, in a new component
   `src/components/mission-control/employer-addresses-card.tsx`:
   - Data: `getEmployerAddresses()` and `answerEmployerAddress(...)` from
     `@/lib/employer-addresses.functions`, TanStack Query key
     `["employer-addresses"]`, invalidated after a successful answer; show
     the returned error inline under the item when `ok` is false.
   - Title "Employer addresses". One line under it: "Some applications ask
     for each previous employer's street address. ApplyNow types only an
     address you confirm here, or one your own work history establishes: an
     address you gave for the role, a branch you named, the employer's only
     location in your town, or the employer's only location. Nothing is
     guessed."
   - `available` false: "This turns on once the owner enables employer
     addresses." and nothing else. No items: "Nothing to confirm yet.
     Employers from your work history appear here when an application asks
     for their address." `waiting` > 0: a small badge "N waiting".
   - One row per item, as the server orders them: employer, then
     `role_title` and "role_city, role_state" muted.
     - `asked`: `reason` muted; `options` as a radio list ("street, city,
       state zip", tag "from the employer's website" for `employer_site`,
       "public map record" for `business_record`; when any shown option is
       `business_record`, one muted line "Map records: © Overture Maps
       Foundation, CDLA-Permissive-2.0 (overturemaps.org)."); an "Enter it
       myself" choice revealing Street (required), Suite/unit (optional),
       City (required), State (US two-letter select, required), ZIP (5
       digits, required); "Confirm" (disabled until a choice or the fields
       are filled) and a quiet "Don't give an address" (`decline: true`).
       Answers: `answerEmployerAddress({ data: { id, choose: optionId } })`,
       `({ data: { id, own: { street, street2, city, state, zip } } })` or
       `({ data: { id, decline: true } })`.
     - `resolved`: the current address, muted "Established from your work
       history and the employer's published addresses.", "Looks right"
       (sends `own` with the same values) and "Change" (prefilled inputs).
     - `confirmed`: the address with a check and "Confirmed"; "Change".
     - `declined`: muted "You chose not to give one; applications that
       require it wait for you." and "Give an address".
   - Never prefill a street from anything but the item's own options or
     current address; never auto-select an option.
4. **Rejections.**
   - Dashboard (the journey home): a "Rejections" card calling
     `getRejections()` from `@/lib/rejections.functions`: the total; "after
     an interview" (`afterInterview`); "position withdrawn by the employer"
     (`positionsClosed`); "last 7 days" and "last 30 days" (`last7`,
     `last30`); 8 small bars from `byWeek` (`week` the Monday's date, `n`
     the count; the date on hover); "typically N days after applying"
     (`medianDaysAfterApplying`, hidden when null); when `unplaced` > 0,
     "N rejection emails could not be tied to one application (you applied
     to more than one role at that employer). See Inbox, Not selected."
     Below, the five most recent from `recent`: company, title, the date of
     `at` (relative; full date on hover), a badge "Position closed" when
     `kind` is `position_closed`, "After interview" when `afterInterview`.
     Empty: "No rejections recorded."
   - Jobs page: beside "Rejected", the date from `recent` matched by
     `job_id`, and "Position closed" instead of "Rejected" when that item's
     `kind` is `position_closed`. Keep the "Rejected" filter as it is.
   - Inbox: after each subject a small muted label from `emails.kind`:
     rejection "Not selected", position_closed "Position closed",
     status_update "Update", recruiter_inquiry "Recruiter",
     interview_invitation "Interview", assessment "Assessment",
     verification_code "Code", acknowledgement "Receipt", offer "Offer"
     (nothing for other kinds). A "Not selected" row with no application
     (`job_id` null) shows "Not tied to an application" muted where the
     company is shown. Never hide a rejection; never mark one read
     automatically.

5. **Next step on the job detail view.** Under the status, call
   `getApplicationStage({ jobId })` from `@/lib/lifecycle-stage.functions`
   when the view opens (query key `["stage", jobId]`). If `ok` is false or
   `stage` is null, show nothing. Show the stage name in plain words (sent,
   confirmed, in review, assessment, interview requested, interview
   scheduled, offer, rejected, position closed). Then by
   `stage.next.kind`: "handoff" → a highlighted line "Your turn: <choose a
   time | attend the interview | complete the assessment | decide on the
   offer>", with "by <due, local date and time>" when `next.due` is set and
   an "Open" link when `next.link` is set; "wait" → "Waiting on the
   employer"; "follow_up_eligible" → "No word for a while; a polite
   check-in is possible if your follow-up emails are on" (no button);
   "none" → nothing more. No button that sends, accepts or declines
   anything.
6. **Recruiter visibility (Settings, Advanced), OFF by default.** Read with
   `getVisibility()` and change with `setVisibility({...})`,
   `publishVisibility()`, `revokeVisibility()` from
   `@/lib/visibility.functions`. If `ready` is false, show "Recruiter
   visibility is not set up on this account yet." and nothing else.
   Otherwise: a switch "Let recruiters find me" (`enabled`); one checkbox
   per entry of `choices` (the key's text as the label; checked when
   `fields[key]` is true; saving sends `{ fields: { [key]: checked } }`); a
   switch "Public page" (`public_page`) and, only when `pagesOn` is true,
   the page address `/p/<slug>` once `slug` is set; a switch "Show my email
   and phone on the page" (`contact_opt_in`); a text box "Portfolio link"
   (`portfolio_url`, https only). "Publish" calls `publishVisibility()` and
   shows what `published` holds as a preview list; "Revoke" (confirm
   dialog: "This turns it off and removes your page.") calls
   `revokeVisibility()`. Show `never` as small text under the card and
   `keywords` as "How recruiters may search for you". Add a public route
   `/p/$slug` (no sign-in) that calls `getPublicPortfolio({ slug })` and
   renders `page` as a plain list of label/value pairs (links as links), or
   "This page is not available." when `page` is null. No analytics, no
   contact form, nothing else on that page.

All six: plain cards from `src/components/ui`, matching ReviewCard; no new
colours, no charts beyond the eight bars, labels on every input, usable on
a phone (stack under 640px). Change nothing else.

## 4. Before and after publishing

- Run `bun run build`, the application tests, `node unit.mjs`,
  `node uiwiring.mjs` (0 dangling) and `node schemacheck.mjs` (0 errors,
  0 behind).
- Run the security scan. Publish only with zero findings; otherwise copy
  the exact finding into your summary.
- Publish from GitHub main at the commit that contains this file, or later.
- Report separately: the eight migrations applied in order and mirrored (and
  20261201150000 left unapplied); the types regenerated; the build, test
  and scan results; that the Questions page shows the Resolve All card with
  `ready` true and the standing-answers card with nothing selected for a
  person who never answered; that the Employer addresses card shows its
  empty state for a person with no items; that the dashboard shows the
  Rejections card; and that Recruiter visibility shows OFF for everyone and
  `/p/<anything>` says "This page is not available.".
