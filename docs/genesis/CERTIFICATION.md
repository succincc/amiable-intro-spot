# Release certification: final record (3 Dec 2026, evening)

Live release `2026-12-03-a98ca2a65a89` = main's marker (Lovable published 4d178739 at 20:00 UTC; prodcheck confirms).
Evidence levels: PROVEN (production), TESTED (CI or the isolated stack with synthetic members).

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 1 | Lovable's latest deployment and the live release marker | PROVEN | prodcheck 47194137495 and 47195668968 (both 43/43): live `a98ca2a65a89` equals main's marker; every Genesis and Certification migration answers, incl. `profile.assess_never_show` |
| 2 | All smoke checks on the final candidate | TESTED: 459 of 459 | Full suite on 4d178739: 456/459, every tap-target, label and old-UI check green at 375 and 1440 (fixes: jobs rows, AI checkboxes, call-rehearsal list 44px; Calling labels and Practice copy capitalized). The last 3 were harness errors, corrected and re-run 10/10 (e35bf9df): the counts check now follows the approved two-unit rule; the 1440 Set-aside check expects the 375 Reopen |
| 3 | "Couldn't save" fixed in production | PROVEN | prodcheck 47194137495 on the live site, owner's session: 3 existing answers re-saved (same value) through the Questions editors, 19 server calls, 0 failed, no "Couldn't save"; 56 server calls in the feature pass, 0 failed |
| 4 | Onboarding, question editors, Resolve all, employment history, Eligible Roles, Home counts, assessment settings in production | PROVEN | Same run: onboarding renders without error; Questions title, Needs you, Resolve all, Confirm these once (employment history first); Eligible Roles catalog; Home badge 868 = Needs your attention 868; Settings → Search "Never show me assessments" present and labelled (off) |
| 5 | Mobile and desktop visual inspection vs the approved design | TESTED + PROVEN | Smoke screenshots at 375/1440 (Home, Questions, onboarding): navy gradient, glass cards, Inter Tight, glowing Start, "Let's work"; old-UI detector 23/23 per size. Live: every route renders at 375 and 1440, 0 errors, 0 sideways scroll |
| 6 | Security and member isolation | TESTED + PROVEN | Isolation case (A cannot see B) green at both sizes; shared_intel refuses members in production (403); dependency audit of production packages: 0 vulnerabilities; isolation and multi-member loadtest 47195610763 green (8baf13bc, after adding rollout row 34 that its rollout guard caught); e2e 47191228167 green (fe577126); main CI 47195658687 green (135a6ada) and on the product fixes 4d178739 |
| 7 | One owner checklist | DONE | below |
| 8 | GO / NO-GO | FULL GO | Recommendation below |

Deferred by the owner (not beta scope): MCP integration, expanded assessment automation (live completion of a real
questionnaire is unproven; the beta sets personal assessments aside and fills factual ones only), inbound calling,
iCIMS throughput, stale-queue recovery.

## Owner checklist
1. Questions → Confirm these once: answer "employers not on your resume" first (lets at least 53 applications go).
2. Settings → Search: turn on "Never show me assessments" if you never want to see one.
3. docs/genesis/OWNER-SETUP.md: engine login, ZipRecruiter and free feed keys (optional, more jobs).
4. Optional: in Lovable, run its security scan once before inviting members (its earlier results predate this release).
5. Invite 3–5 members; each presses START after onboarding.
6. Press START.

## Recommendation
FULL GO for a controlled beta of 3–5 members. Every requirement above is met with evidence on the live release
(prodcheck 43/43 twice), the final candidate (smoke 459/459) and main (CI, loadtest, e2e green). Not part of this
certification (deferred by the owner): MCP, expanded assessment automation, inbound calling, iCIMS throughput,
stale-queue recovery. Live applications start only when the owner or a member presses START.
