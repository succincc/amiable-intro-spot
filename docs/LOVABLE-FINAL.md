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
- `public/applypilot-extension.zip`: version **1.4.3** (the extension no
  longer applies on its own; it only helps with postings the person applies
  to themselves). It ships as it is.

## 3. Four small interface changes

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

## 4. Before you publish

- `bun run build`, the application tests, `node unit.mjs`,
  `node uiwiring.mjs` (0 dangling), `node schemacheck.mjs` (0 behind).
- Run the security scan; publish only with zero findings, otherwise copy the
  exact finding into your summary.
- Publish from GitHub main at the commit that contains this file (or later).
- In your summary say separately: what was built, the test and scan results,
  and whether the live site was checked after publishing.
