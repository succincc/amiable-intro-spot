# Lovable: communication (notices, scheduling, assessments)

Background and what each part does: `docs/COMMS.md`.

Apply these three migrations, in this order, only when the owner's publish
request names them, then regenerate `src/integrations/supabase/types.ts`:

1. `supabase/migrations/20261130220000_urgent_notices.sql`
2. `supabase/migrations/20261130221000_scheduling_prefs.sql`
3. `supabase/migrations/20261130222000_assessment_deadlines.sql`

Do not modify any file in `src/lib`, `src/routes/api`, `supabase/migrations`
or any `*.mjs`. Every control below reads and saves through a server
function that already exists; none writes a table directly. Each function
answers `ready: false` (or the old shape) on a database without its
migration, so every prompt can be built before the migrations are applied.

After building, `node uiwiring.mjs` should no longer list `getNotices`,
`setNoticePrefs`, `setNoticeHandled`, `getScheduling`, `setScheduling` or
`setAssessmentDone` as uncalled.

## Backend the pages call

| Function (module) | Input | Returns |
|---|---|---|
| `getNotices()` (`@/lib/notices.functions`) | none | `{ ready, live, emails, prefs: { immediate, reminders, quiet_from, quiet_to, assessment_reminders }, says: { title, summary, will[], never[] }, open: { id, kind, asked, action, link, dueText, dueAt, receivedAt, noticedAt, reminders, employer, role }[] }` |
| `setNoticePrefs({...})` (`@/lib/notices.functions`) | any of `immediate: boolean`, `reminders: 0\|1\|2`, `quiet_from`, `quiet_to` (minutes from midnight, or `null` for none; give both), `assessment_reminders: boolean` | `{ ok, error? }` |
| `setNoticeHandled({ id, how })` (`@/lib/notices.functions`) | `how: "done" \| "dismiss"` | `{ ok, said }` |
| `getScheduling()` (`@/lib/scheduling.functions`) | none | `{ ready, saved, prefs: { earliest_min, latest_min, days, min_notice_hours, buffer_min, max_per_day, timezone, book_from_links }, zone, copy: { title, summary, will[], never[] }, bookFromLinks: { on, schedulingOn, effective, copy: { title, summary, will[], never[] }, providers: { key, name, flow, design, note }[], status } }` |
| `setScheduling({...})` (`@/lib/scheduling.functions`) | any of `earliest_min`, `latest_min` (minutes from midnight), `days` (`"sun"`..`"sat"`), `min_notice_hours` (2 to 336), `buffer_min` (0 to 240), `max_per_day` (1 to 8), `timezone` (IANA name or `null`), `book_from_links: boolean` | `{ ok, error? }` (`error` is a sentence to show as it is) |
| `setAssessmentDone({ id, what })` (`@/lib/assessments.functions`) | `what: "done" \| "not_needed"` | `{ ok, said, resumed? }` |
| `getActivity()` (unchanged call) | as before | each `FeedItem` may now carry `urgent: true`, `dueText`, `due`, `noticeId`; urgent items are already sorted first |

`listAssessments()` rows may now also carry `due_from`, `closed_reason`,
`early_reminded_at`, `reminded_at`, `final_reminded_at`, `nudges`;
`test_kind` may be `background_check` or `reference_check`; `completed_by`
may be `person`. All optional.

---

## Prompt 1: immediate notices (settings)

> In Settings, directly under the existing "email me about interviews, assessments and offers" switch (`notify_moments` in `settings-controls.tsx`), add a card "Immediate notices" in a new component `src/components/mission-control/notices-card.tsx`. Do not change any file in `src/lib`. Load `getNotices` from `@/lib/notices.functions` with `useServerFn` + `useQuery` (query key `["notices"]`, `staleTime` 30_000). Save with `setNoticePrefs`; after each save refetch `["notices"]`; on `{ ok: false }` show `error` in a toast and put the control back.
>
> - If `ready` is false: one muted line "Immediate notices are not set up on this account yet." and nothing else.
> - Otherwise show `says.summary` as the first paragraph, then two lists side by side on wide screens and stacked on phones: "It will" = `says.will`, "It will never" = `says.never`.
> - If `live` is false, show a muted badge above the controls: "Not switched on yet: for now these are only being counted. Your settings are saved and apply the moment it is switched on." Keep the controls enabled.
> - If `emails` is false, show in the warning colour: "All ApplyNow emails to you are switched off above, so notices only appear in your activity feed."
> - Controls, each saving on change:
>   1. Switch "Email me at once" bound to `prefs.immediate`. Helper text: "An email from your own Gmail to yourself the moment an employer asks for an interview, sends a link to pick a time, or asks for something by a deadline. Nothing is ever sent to the employer."
>   2. Segmented control "Reminders if I have not answered" with options "None" (0), "One, after 12 hours" (1), "Two: after 12 hours, then a day later" (2), bound to `prefs.reminders`. Helper text: "Never more than two reminders about one email."
>   3. Switch "Quiet hours for reminders". Off sends `{ quiet_from: null, quiet_to: null }`. On shows two time inputs "From" and "To" (default 21:00 and 08:00) and sends both as minutes from midnight (`hours * 60 + minutes`). Helper text: "Reminders wait until quiet hours end. The first notice is still sent at once."
>   4. Switch "Remind me about assessment deadlines" bound to `prefs.assessment_reminders`. Helper text: "Three days before, the day before and three hours before an assessment is due; if the invitation gives no date, a note after two days and after five."
> - Below the controls, if `open.length > 0`, a heading "Waiting on you now ({open.length})" and one row per item: `employer ?? "An employer"` + " " + `asked` in medium weight; under it `action` and, when `dueText` is set, " · by {dueText}"; under that in muted text "received {relative time of receivedAt}" and, when `reminders > 0`, " · reminded {reminders}×". When `link` starts with `https://`, a primary button "Open" (`target="_blank"`, `rel="noopener noreferrer"`). Two secondary buttons, "Done" and "Dismiss", calling `setNoticeHandled({ id, how: "done" })` / `({ id, how: "dismiss" })`; show the returned `said` in a toast, then refetch `["notices"]` and `["activity"]`.
>
> Mobile first: one column, buttons at least 44 px tall, long text wraps and is never truncated. Use the existing `Section`, `Switch`, `Button`, `ErrorLine` and `Cursor` components and existing styles only.

## Prompt 2: what cannot wait, at the top of the feed

> In `src/components/mission-control/journey-home.tsx` (`ActivityHome`), change only how a feed item with `item.urgent === true` is drawn. Do not change the query, the sort order, the counters or any file in `src/lib`: `getActivity` already returns urgent items first.
>
> For an urgent item:
> - Give the `<article>` a left border in the primary colour and a faint primary background, and put a small badge "Needs you now" before the title. Use the existing `Calendar` icon for kind `interview`, `Mail` for `message`, `Award` for `offer`.
> - Under the title, when `item.dueText` is set, show "By {item.dueText}" in the warning colour.
> - Primary button: when `item.link` starts with `https://`, an external link button labelled `item.action` (`target="_blank"`, `rel="noopener noreferrer"`); otherwise the existing `<Link to="/inbox">` button labelled `item.action`.
> - When `item.noticeId` is set, add two outline buttons under it: "Done" and "Dismiss". Each calls `setNoticeHandled` from `@/lib/notices.functions` (`useServerFn`) with `{ id: item.noticeId, how: "done" }` or `{ id: item.noticeId, how: "dismiss" }`, shows the returned `said` in a toast, then refetches `["activity"]` and invalidates `["notices"]`. On an exception show the error in a toast.
> - Use `item.noticeId ?? item.jobId ?? index` in the React key so two urgent items for one posting do not collide.
>
> Change the "Nothing needs you" line to: "Nothing needs you. You will be told at once about an interview request, a link to pick a time, a deadline, an assessment or an offer." Items without `urgent` are drawn exactly as they are today.

## Prompt 3: scheduling preferences

> In Settings, directly under the interview availability calendar (`interview-calendar.tsx`), add a card "Scheduling preferences" in a new component `src/components/mission-control/scheduling-card.tsx`. Do not change any file in `src/lib`. Load `getScheduling` from `@/lib/scheduling.functions` with `useServerFn` + `useQuery` (query key `["scheduling"]`). Save with `setScheduling`, sending only the field that changed; on `{ ok: false }` show `error` in a toast as it is and restore the control; after a save refetch `["scheduling"]` and invalidate `["communication"]`.
>
> - If `ready` is false: one muted line "Scheduling preferences are not set up on this account yet." and nothing else.
> - First paragraph: `copy.summary`. Then "It will" = `copy.will` and "It will never" = `copy.never`, as two lists.
> - If `saved` is false, a muted line: "Nothing is narrowed until you save a preference. These are the starting values."
> - Controls (values from `prefs`):
>   1. "Earliest interview start" time input bound to `earliest_min` (minutes from midnight; show as a time; step 15 minutes).
>   2. "Latest interview end" time input bound to `latest_min` (same). If it is less than 60 minutes after the earliest, do not save; show "Leave at least an hour between the earliest and the latest time."
>   3. "Days" seven toggle chips Sun to Sat bound to `days` (lower-case three-letter values `"sun"`..`"sat"`); at least one must stay on.
>   4. "Minimum notice" select: 2 hours, 4 hours, 12 hours, 18 hours, 1 day (24), 2 days (48), 3 days (72), 1 week (168), bound to `min_notice_hours`.
>   5. "Gap around other things on my calendar" select: none (0), 15, 30, 45, 60, 90 minutes, bound to `buffer_min`.
>   6. "Most interviews in one day" stepper 1 to 8 bound to `max_per_day`.
>   7. "Time zone" select of IANA zones with these first: America/New_York, America/Chicago, America/Denver, America/Phoenix, America/Los_Angeles, America/Anchorage, Pacific/Honolulu; then the rest of `Intl.supportedValuesOf("timeZone")`. Bound to `timezone`; an option "Same as my profile ({zone})" sends `null`. Helper text: "Times offered to employers and shown to you are read in this zone."
> - Under the controls: "Times are read in {zone}."
>
> Mobile first, one column, inputs at least 44 px tall, existing components and styles only.

## Prompt 4: the "book from scheduling links" sub-switch

> In `src/components/mission-control/communication-card.tsx`, inside the article for the kind `scheduling` ("Arrange interview times") and below its existing lines, add a nested block for booking from links. Do not change any file in `src/lib`. Load `getScheduling` from `@/lib/scheduling.functions` (`useServerFn` + `useQuery`, query key `["scheduling"]`) and save with `setScheduling({ data: { book_from_links: on } })`; after saving refetch `["scheduling"]`. If `getScheduling().ready` is false, render nothing.
>
> - A switch labelled `bookFromLinks.copy.title`, bound to `bookFromLinks.on`. It is disabled, with the helper line "Turn on \"Arrange interview times\" first.", whenever `bookFromLinks.schedulingOn` is false. On `{ ok: false }` show `error` in a toast and restore the switch.
> - Under it: `bookFromLinks.copy.summary`, then "It will" = `bookFromLinks.copy.will` and "It will never" = `bookFromLinks.copy.never` as two lists (the same layout as the kind's own lists).
> - Always show `bookFromLinks.status` in a muted, bordered note directly under the switch, whatever the switch says. Do not reword it.
> - A collapsed disclosure "What happens with each scheduling system's links" (button with `aria-expanded`, at least 44 px tall). When open, one row per `bookFromLinks.providers` entry: `name` in medium weight; a small badge "You pick" when `design` is `"notice_only"` and "Could be booked for you (not switched on)" when `design` is `"form_engine"`; and `note` in muted text under it. Do not show `key` or `flow`.
> - Turning the switch on opens a confirm dialog first: title "Book from scheduling links?", body `bookFromLinks.copy.summary` followed by the `never` list, buttons "Cancel" and "Turn on". Turning it off needs no confirmation.
>
> Never describe this as active or working: the only status text is `bookFromLinks.status`.

## Prompt 5: assessments (done by me, deadlines, two more kinds)

> In `src/components/mission-control/assessments-card.tsx` and `assessment-details.tsx`, add the following. Do not change any file in `src/lib`. Every new field of a `listAssessments` row is optional: hide whatever is missing.
>
> - For a row whose `status` is `invited` or `reminded`, two buttons under its details: "I've done it" and "Not needed". They call `setAssessmentDone` from `@/lib/assessments.functions` (`useServerFn`) with `{ id: row.id, what: "done" }` or `{ id: row.id, what: "not_needed" }`; show the returned `said` in a toast; then refetch the assessments query and invalidate `["activity"]` and `["notices"]`. "Not needed" asks first: "Set this assessment aside? You will not be reminded about it." For a row whose `status` is `expired`, show only "I've done it".
> - Kind labels (`test_kind`): `background_check` = "Background check (yours to authorize)", `reference_check` = "Reference check (your referees to enter)". For both, "Who does it" is always "Yours", with the reason from `executor_reason`: `consent_and_identity` = "It asks for your own consent and identity details, which are never entered for you"; `their_referees` = "It asks for your referees, who are yours to name".
> - Due line: when `due_at` is set show the date and time; when `due_from` is `"stated"` add "(from the invitation)". When `due_at` is missing on an open row show "No deadline given: do it soon; employers usually close these within a week or two."
> - Reminders line, only when any is set: "Reminded: " followed by the ones present, joined with ", ": "3 days before" (`early_reminded_at`), "the day before" (`reminded_at`), "3 hours before" (`final_reminded_at`), and "{nudges} note(s) that it is still open" when `nudges > 0`.
> - Closed line for `status === "expired"`: by `closed_reason`: `past_due` = "The deadline passed", `page_expired` = "Its page says it has expired", `rejected` = "The application was turned down", `not_needed` = "You set it aside"; no line when it is missing.
> - Done line: when `completed_by === "person"` show "Done: you marked it done"; keep the existing wording for the other values.
>
> Buttons at least 44 px tall; existing components and styles only.

## Prompt 6: calls (one line of copy)

> In `src/components/mission-control/calling-extra.tsx`, under the "Where calls are placed" select, change the helper text to: "Every call says it is an automated assistant calling on your behalf and that it is recorded. Where every party must agree, when this is unset, or when it is set to US without a state, the employer is invited to say no." Change nothing else.
