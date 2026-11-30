# Discovery and job boards (ov/disc) — completion tracker

Branch `ov/disc` from main d677e18. Status: implemented / tested-synthetic /
production-verified / blocked. Production numbers are from public Actions
logs (counts only); synthetic numbers are from unit.mjs and loadtest.

| # | Task | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Diagnose why the wider source set yields nothing eligible | Cause per production round, by kind of source | in progress | |
| 2 | Known systems with no reader / "nothing listed" made readable | Outcome per site names the reader that covers it, or hands it on | in progress | |
| 3 | Speed: found -> qualified -> submitted latency measured, cadence changed | Numbers from verify logs; exact cadence change written | in progress | |
| 4 | Production measurement | verify.yml on ov/disc (max 3); discover report inputs for the coordinator | in progress | |
| 5 | Job boards: ZipRecruiter value, official integrations, niche feeds; strongest alternative | Research written; BOARD_WIDER evaluated from its counted-only numbers | in progress | |
