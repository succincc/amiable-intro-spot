# Universal application agent (fall-back reader): completion tracker

Branch `ov/uni` from main d677e18. Owner: the universal-agent engineer of the
30 Nov sprint. Statuses: implemented / tested-synthetic / production-verified
/ blocked.

| # | Task | Acceptance criteria | Status | Evidence |
|---|---|---|---|---|
| 1 | Reader improvements (deterministic first) | new unfamiliar-system forms completed by the reader with 0 wrong fields; hostile 21/21 still held; seal unchanged | in progress | |
| 2 | Benchmark: realistic forms of systems the engine has no handler for | 11 forms (BambooHR, JazzHR, Breezy, Workable, Recruitee, Personio, Teamtailor, Pinpoint, Rippling, Gravity Forms, multi-step custom); reader vs engine per form: completed, wrong fields, model calls, seconds | in progress | |
| 3 | Widened trial entry + eligible pool from production | precise new entry conditions, bounds kept; counts per system and stop shape of parked postings; exact dispatch inputs in docs/AGENT-TRIAL.md | in progress | |
| 4 | Readiness statement | honest verdict for rehearsal / 1-posting sent / broader | pending | |

## Coordination notes
- `chainOf`, `allowedUrl`, `registrable`, `SHARED_HOSTS`, `allowedHost`: signatures and semantics unchanged (the security agent reads them).
- answers.mjs / screening.mjs: called only, never changed.
