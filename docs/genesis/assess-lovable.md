# Assessments view: UI note (gen/assess)

The UI is built in GitHub now (owner, 3 Dec); Lovable only applies migrations and publishes. No Lovable prompt is
needed for this work: there is no migration, and the view is built on this branch as
`src/components/mission-control/assessments-view.tsx`.

What the view does (built in the UI increment of `gen/assess`):

- Reads `listAssessmentCategories` (`@/lib/assesscat.functions`, own session) under the query key
  `["assessment-categories"]`.
- Shows the six categories with the labels the server returns, in this order: Personal participation required,
  Automatically processing, Waiting on employer, Automatically completed, Technical failure, Expired or duplicate.
  Completed and Expired or duplicate start collapsed; empty groups are hidden.
- A personal-participation item shows its short preparation brief (`item.prep`) and a direct link
  (`item.destination.url`): "Open assessment" for the invitation, "Open your candidate home" for a Workday portal
  task, "Open the posting" as a last resort. "I've done it" and "Not needed" (`setAssessmentDone`) stay on records.
- Replaces the old "Assessments to take" wording wherever it appeared; PANEL's Home "Needs your attention" lists the
  personal ones from the same server function.
- Owner's visual standard (3 Dec): the six categories as compact glass sections (`bg-card/60`, `backdrop-blur-md`,
  `border-border/60`, `rounded-2xl`) with a count each; every item one clean row: a Lucide icon, the role, the
  employer and a plain status ("Ready for you to take", "ApplyNow is filling this in for you", "Done, the employer
  has it"...). Personal items: one primary "Open assessment" button and a "Prepare" link that opens the brief;
  "I've done it" / "Not needed" as quiet text links.
- Semantic tokens only (UI-SHELL's theme applies), Lucide icons, 44px tap targets, skeleton loading (pulse only
  with motion allowed), empty and error states with retry; checked at 375px and 900px on a static render.
- `AssessmentsView({ only: ["personal"], compact: true })` is the embed for PANEL's "Needs your attention".
- Deferred: the practice Q&A of the old card (`practice` on the record) is not shown; the brief replaces it.
