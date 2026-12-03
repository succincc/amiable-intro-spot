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
- Semantic tokens only, Lucide icons, 44px tap targets, loading, empty and error states.
