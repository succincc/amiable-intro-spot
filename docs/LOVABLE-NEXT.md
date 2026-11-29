# Lovable: publish of 29 Nov (platform readiness sprint)

Apply these migrations first, in this order, then regenerate
`src/integrations/supabase/types.ts`:

1. `supabase/migrations/20261129160000_reply_categories.sql`
2. `supabase/migrations/20261129170000_fact_gate.sql`
3. `supabase/migrations/20261129171000_send_hold.sql`
4. `supabase/migrations/20261129172000_past_application_audit.sql`
5. `supabase/migrations/20261129180000_discovery_sweeps.sql`
6. `supabase/migrations/20261129200000_archive_packs.sql`

The types must then include: `reply_switches`, `emails.reply_kind`,
`emails.reply_plan`, `jobs.send_hold`, `jobs.send_hold_at`,
`past_application_audit`, `posting_reconsiderations`, `discovery_sweeps`,
`archive_packs`, `archive_pack_entries`, `archive_ledger.packs`, and the
functions `reconsider_posting` and `audit_past_applications`.

Then build the five UI changes below. Do not modify any `src/lib` file.
The downloadable extension (`public/applypilot-extension.zip`, version
1.4.0) ships with this publish as it is.

## 1. Settings: Communication

In Settings, add a section titled **Communication**, placed just after the
auto-reply / autopilot switches. On load call `getCommunication()` from
`@/lib/communication.functions` (POST server function, no input). It returns
`{ ready, autopilot, autoReply, kinds: [{ kind, on, title, summary, will: string[], never: string[], sent30, wouldHave30, needs: string[] }], calendarReadable, availabilityStated, facts: [{ field, verified }] }`.

- If `ready` is false, show one muted line: "Automatic replies are coming
  soon." and nothing else.
- Intro text: "ApplyNow can answer a few routine kinds of employer email for
  you, in your name, without you reading them first. Each kind is off until
  you turn it on. Anything else stays a draft for you to read and send."
- If `autopilot` or `autoReply` is false, show a notice above the list:
  "These only work while Autopilot and Auto-reply are both on." with a link
  to those switches. Keep the toggles below usable either way.
- One card per item in `kinds`, in the order given: header `title` with a
  switch bound to `on`; `summary` below it; two short lists, "It will"
  (`will`) and "It will never" (`never`); if `needs` is non-empty an amber
  note "Needs first:" followed by each item (do not disable the switch);
  a small muted footer "Sent automatically in the last 30 days: {sent30}",
  and if `wouldHave30` > 0 add " · {wouldHave30} would have been answered if
  this was on".
- Toggling calls `setCommunication({ kind, on })`, updated optimistically;
  on `ok: false` revert the switch and show its `error` in a toast; then
  re-fetch `getCommunication()`.
- Under the "Confirm details you have confirmed" card list `facts` with a
  check mark for `verified: true` and "not confirmed yet" for the others,
  labels: work_authorized "Authorized to work in the US", needs_sponsorship
  "Visa sponsorship", over_18 "Over 18", earliest_start "Start date",
  willing_to_relocate "Relocation", can_background_check "Background check";
  link to the onboarding review.
- Under the "Arrange interview times" card two status lines: "Google
  Calendar availability: readable" or "not readable — reconnect Gmail and
  allow calendar availability" (`calendarReadable`); "Your interview
  availability: set" or "not set — mark times on the calendar or write hours
  like weekdays 9am to 5pm" (`availabilityStated`).
- Mobile-friendly, existing palette only, no emojis, no email content shown.

## 2. Onboarding review card: statements and held facts

In `src/components/mission-control/review-card.tsx`, add a group
`{ source: "statement", title: "One answer for every application: please answer" }`
between the `fact` and `question` groups in GROUPS. For items whose `source`
is `fact` or `statement`, show under the question, when `item.blocks > 0`:
"Holding up {item.blocks} application(s); answering frees {item.frees}".
Keep the existing "frees … of …" line for `question` items. For `fact`
items change the label "Currently sent: {item.onFile}" to "On file, not sent
until you confirm: {item.onFile}". Statements are Yes/No (`item.options`)
and never skippable. In `review-card-state.ts`, make `reviewItemDisabled`
return true when `!ready` for `source === "statement"` too. Change nothing
else.

## 3. Review past applications (private)

Add a "Review past applications" section, visible only to the signed-in
person, that calls `listPastApplications()` from `@/lib/pastaudit.functions`.

- If `ready` is false: "This list is not available yet."
- Otherwise a summary line from `counts`: "{rows} of {sent} applications
  already sent may have used something you never confirmed".
- Each `items[]` row: company, title, sent date (`sent_at`), a badge
  "Likely" when `evidence === "linked"` and "Possibly" when `"possible"`,
  and "Not confirmed as received" when `sent_state === "uncertain"`; each
  line of `reasons[]` as a bullet; under a "Show answers" disclosure, the
  `answers[]` as "question: answer".
- A button "Mark as looked at" / "Mark as not looked at" calling
  `markPastApplicationReviewed({ data: { jobId: item.job_id, reviewed: !item.reviewed_at } })`,
  then refetch.
- Note: "Nothing here was resent or changed. If something was wrong, contact
  the employer yourself."
- Never show this to anyone but the signed-in person; no resend button.

## 4. Queue / done buttons through the guarded function

Replace every call that sends a posting back to the queue: in
`src/routes/_authenticated/jobs.tsx`, `act(j, "queued")` (which uses
`setJobStatus(job.id, "queued", { attempts: 0 })`); in
`src/routes/_authenticated/dashboard.tsx`, the "done" button's
`setJobStatus(j.id, "queued", { attempts: 0 })`. Each now calls
`reconsiderPosting({ data: { jobId } })` from `@/lib/reconsider.functions`.

- If the result has `state === "warning"`, open a dialog titled "This may
  already have been sent", show `result.warning` verbatim, then a required
  checkbox labelled exactly "I understand this may send a second
  application", and buttons "Cancel" and "Offer it again". "Offer it again"
  is disabled until the box is ticked, then calls
  `reconsiderPosting({ data: { jobId, confirm: true } })`.
- For any other state, show `result.message` as a toast.
- Invalidate the `["jobs"]` query after each call.
- Keep "skip" and "block" as they are. Never call `setJobStatus` with
  "queued" anywhere.

## 5. Settings: My archive (optional, read-only)

On the settings page, add a "My archive" section listing the signed-in
person's own `archive_ledger` rows (period, kind, part, bytes, created_at).
Do not show `path`, and show `sha256` only as a short prefix. Note: "Older
records are kept here, compressed, so nothing is lost." Do not add any
Google Drive option.
