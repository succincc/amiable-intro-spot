# Workstream: communication, assessments and voice (ov/comms)

Branch `ov/comms` from main d677e18. Migration range 20261201150000-20261201159999.

| # | Task | Acceptance | Status | Tests / evidence |
|---|---|---|---|---|
| 1 | Urgent notices: accuracy + dedup on production's recorded rows; switch-on migration; no flood | counts-only reporter on production rows; dup 0; false positives by rule 0; switch-on capped (6 emails/person/reading, only messages <=72 h old) | in progress | |
| 2 | Assessments: why no due dates; idempotent backfill from stored mail; completion; reminders; resumption | backfill from the person's own stored emails only, idempotent, off by default | pending | |
| 3 | Scheduling end to end (synthetic) | proposes/asks -> reply offers only acceptable slots, no commitment, no duplicate; booking from links stays off | pending | |
| 4 | Follow-ups/outreach/offers | duplicates and unapproved commitments prevented (tests); offers surfaced, never accepted/rejected | pending | |
| 5 | Voice | natural turn-taking, disclosure once, never as candidate; more transcript tests | pending | |
| 6 | Extension-free + free-tier headroom for 30 | autonomy.mjs + e2e; storage numbers from logs | pending | |
