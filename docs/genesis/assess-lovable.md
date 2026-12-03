# Lovable prompt: the Assessments view in six categories (gen/assess)

Paste this into Lovable as one prompt, after the branch is merged and published.

---

Rebuild the Assessments view so it shows the person's assessments in six groups, read from the server function
`listAssessmentCategories` in `@/lib/assesscat.functions` (no input; call it with `useServerFn`, query key
`["assessment-categories"]`). It returns `{ ready, counts, labels, items }`.

- `counts` and `labels` are keyed by `auto_completed`, `auto_processing`, `waiting_employer`, `personal`,
  `technical_failure`, `expired_duplicate`. Use `labels[key]` as each group's heading, exactly as given:
  "Automatically completed", "Automatically processing", "Waiting on employer", "Personal participation required",
  "Technical failure", "Expired or duplicate". Show the count next to each heading.
- Order the groups: Personal participation required first (it is the only one that needs the person), then
  Automatically processing, Waiting on employer, Automatically completed, Technical failure, Expired or duplicate.
  Collapse Expired or duplicate and Automatically completed by default. Hide a group with 0 items.
- Each item: show `item.what` as the title, and `item.due_at` as "Due <date>" when present.
  - In "Personal participation required": a short note "This one measures you, so only you can take it.", the
    lines of `item.prep` as a short "How to get ready" list, and a primary button "Open assessment" linking to
    `item.destination.url` (new tab, `rel="noopener noreferrer"`). When `item.destination.from === "portal_task"`,
    label the button "Open your candidate home" and add "Sign in with your account for this employer; the
    assessment is waiting under your tasks." When `from === "posting"`, label it "Open the posting".
  - In "Automatically processing": "ApplyNow is completing this from your verified answers." (no button).
  - In "Waiting on employer": "Nothing needed from you." When `item.why === "optional_survey"` say "An optional
    feedback survey; skipping it does not affect your application."
  - In "Technical failure": "We could not open or complete this automatically." and, when
    `item.destination.url` is present, a secondary link "Open it yourself".
  - In "Expired or duplicate": "Closed or already listed; nothing to do."
- Keep the existing "I've done it" and "Not needed" buttons (`setAssessmentDone` from
  `@/lib/assessments.functions`) on items in "Personal participation required" whose `item.ref` is a plain id (not
  starting with `job:` or `mail:`); after either, refetch `["assessment-categories"]` and `["assessments"]`.
- When `ready` is false and there are no items, show "No assessments yet."
- Plain consumer language only: never show `why`, `nature`, `kind` or provider keys as raw codes.
- Do not change any other page.

---
