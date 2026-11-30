# fc-catconv: catalogue conversion and permanent cold storage (agent C)

Branch fc/catconv from main 93d72b5. Reconciles st-catalog.md and mx-catalog.md. No migration.

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Minimise personal data before publish | keep only name, domain, city, state, ZIP3, category, source, licence, id/hash; drop address, phones, emails, socials; drop person-like listings; rule documented, drops counted | tested-synthetic | natcold.py PERSON_RULE + column drop; synthetic 14 rows: 4 person-like dropped (2 given name + credential), businesses kept |
| 2 | Attribution / licence files | NOTICE + CDLA-Permissive-2.0 text in the release | implemented | NOTICE.txt, LICENSE-CDLA-Permissive-2.0.txt written by natcold.py |
| 3 | Restore test | re-download, check, rebuild | tested-synthetic | natcold.py --verify: PASS on written files; FAIL on a corrupted file |
| 4 | Publish dispatch | exact dispatch for the coordinator | pending | |
| 5 | Resolver throughput | cheap probes first, per-host pacing | pending | |
| 6 | Four numbers by region | cold / verified / active / actionable | pending | |
