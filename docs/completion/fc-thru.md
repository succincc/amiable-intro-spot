# fc-thru: production throughput (agent T), 30 Nov 2026

Branch fc/thru from main 93d72b5. Evidence: apply round 46511981184 (20:59 UTC), verify 46516554501, measure 46536025752 (23:22 UTC). Counts only.

| # | Task | Acceptance | Status | Evidence / tests |
|---|------|------------|--------|------------------|
| 1 | Classify every unsent, otherwise-qualified owner posting (unsent.mjs, verify step) | counts per class: the person's, external, recoverable by code; nothing printed but counts | in progress | |
| 2 | Availability days/times/shifts asked as "what days/times/shifts are you available to work?" | filled under the existing availability stance, never a "none"/"not available" option; unit checks | in progress | |
| 3 | Refused screens only over the person's own questions counted as "a person's answer", not "defect or portal fault" (platforms.mjs) | unit check | in progress | |
| 4 | Requeue rule for the availability class (refixed.mjs), never a pressed/held posting | unit check | in progress | |
| 5 | "N Locations" Workday postings | production measured | production-verified (no change) | measure 46536025752: wdplaces read 66 of 73 with 0 refusals (429s gone); 0 within the 25 mi radius, 29 beyond after measure.mjs, 46 unread (first place a word alone x14, "US-ST"-like x12) |
