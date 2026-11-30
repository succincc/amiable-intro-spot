# Lovable: Operation Overdrive publish (30 Nov 2026)

One prompt, everything that remains. LOVABLE-3.0 Parts 1, 2 and 3 are
already applied and published.

## 1. No migrations

This publish adds **no** migration. Do not create or change any file in
`supabase/migrations` or `drizzle/migrations`. `node schemacheck.mjs` must
say "0 behind" without regenerating types; if it does not, stop and copy its
output into your summary.

## 2. Publish the server changes

Pull GitHub main and publish. The server code that changes (do not edit any
of it):

- `src/lib/urgent.server.ts`: the "what cannot wait" pass records its rows
  again (it had recorded none since 30 Nov 04:40 UTC). Still record-only:
  nothing is emailed or shown until a later migration switches it on.
- `src/lib/answerpath.ts`, `review.ts`, `questionnaire.ts`,
  `questionnaire.functions.ts`: one review item per question across every
  employer's wording, and three new one-time statements (relatives at the
  employer, another country's citizenship, professional licences).
- `src/lib/assessfill.ts`, `assessfill.server.ts`, `assessagent*.ts`:
  assessment links and deadlines filled from the person's own mail.
- `src/lib/caller.ts`, `dial.ts`: the optional call's wording.
- `public/applypilot-extension.zip`: version **1.4.4** (the extension no
  longer applies on its own and keeps no clock; it only helps with postings the person applies
  to themselves). It ships as it is.

## 3. Six small interface changes

Do not modify any file in `src/lib`, `src/routes/api`, `supabase/`,
`extension/` or any `*.mjs`.

1. **Review card statements.** In
   `src/components/mission-control/review-card.tsx`, for items with
   `source === "statement"`, under the question add a muted line "One answer
   for every application that asks this, at any employer." For an item with
   `item.sensitive === true`, add "Only you can answer this; ApplyNow never
   guesses it." Change nothing else.
2. **Discovery card.** In the Dashboard "Discovery (last 14 days)" card, add
   a column after "Saved": "Age when found", the median of
   `by_source[kind].age_h` over the rows that have it, in whole hours, "—" if
   none. Read only.
3. **The extension, described truthfully.** Wherever the panel describes the
   optional extension (the download link on `/advanced`, any onboarding or
   settings text), say: "Optional. Applying runs on ApplyNow's servers; the
   extension only helps you with postings you apply to yourself (a human
   check or a sign-in only you can pass)." Never call it required, and never
   say it applies for the person.
4. **Hand-offs by system.** Postings whose `last_error` starts with
   "Ashby: handed to you unopened." are already listed with the other human
   checks. In that list, show the note's first sentence as the reason and
   keep the "I applied" / "Not applying" buttons (`recordHandledMyself`).
   No new query.

5. **Assessments on Home.** In `src/components/mission-control/journey-home.tsx`
   (`ActivityHome`), add an "Assessments" section after "Interviews" and
   before "Offers". Data: `listAssessments()` from `@/lib/assessments.functions`,
   query key `["assessments"]`, refetch every 60 s and on window focus. Render
   it only when a row has status `invited` or `reminded`; heading
   "Assessments (N)". Per row: the job's title and company; "Due {due_text}"
   when `due_text` is set, otherwise "No deadline given"; an "Open" button when
   `link` starts with `https://` (new tab, `rel="noopener noreferrer"`); two
   outline buttons "I've done it" and "Not needed" calling
   `setAssessmentDone({ data: { id: row.id, what: "done" | "not_needed" } })`,
   then toast `said` and invalidate `["assessments"]` and `["activity"]`.
   Loading: one skeleton row; error: `ErrorLine` with retry. While this
   section renders, leave `kind === "assessment"` items out of "Needs you" so
   each assessment appears once. Tap targets at least 44 px, wrapping text,
   no sideways scroll at 360 px.

6. **A shorter review.** In the onboarding review card that renders
   `listReview` items (`review-card.tsx`): (a) put items with `cut === true`
   in a collapsed group at the end titled "Questions we will read in full on
   the next attempt", with the line "The employer's form cut these short;
   ApplyNow re-reads each one whole on its next try. You can still answer
   one you recognise." and leave them out of the headline count; (b)
   collapse items with `source === "answer"` and `sensitive === false` into
   one row "N answers already in use — look over when convenient" that
   expands to today's list, also left out of the headline; keep sensitive
   ones as separate items; (c) headline: "X answers would send Y
   applications", X being the remaining items and Y `waitingPostings`; show
   a "frees N" badge from `item.frees` when it is above 0. Keep the existing
   order and save behaviour.

## 4. Before you publish

- `bun run build`, the application tests, `node unit.mjs`,
  `node uiwiring.mjs` (0 dangling), `node schemacheck.mjs` (0 behind).
- Run the security scan; publish only with zero findings, otherwise copy the
  exact finding into your summary.
- Publish from GitHub main at the commit that contains this file (or later).
- After publishing, run `node panelcheck.mjs https://applynow.lol` and copy
  its "release marker" line into your summary; it must say "published".
- In your summary say separately: what was built, the test and scan results,
  and whether the live site was checked after publishing.
