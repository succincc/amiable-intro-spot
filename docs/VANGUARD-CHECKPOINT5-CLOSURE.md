# Vanguard — Checkpoint 5 targeted closure

## Status
Draft-only corrections saved; **not certified as fully closed**. No merge, publication, migration, production writes, or live applications. No interface redesign. Continued from `630c8101`.

## Corrections
- Competency inference now consumes production `experience.details`, supplementary responsibility fields, and the original résumé. Employer names are no longer part of the competency evidence corpus.
- Broad competency evidence does not substitute for named tools or industries. Power BI does not establish SQL or Tableau. All matched competencies must be supported; unknown compound qualifiers, negative wording and numeric thresholds are not answered by this inference shortcut. Existing resolver negation and dated experience rules remain responsible for those questions.
- Dated employee-supervision duties count even without a managerial title. Scheduling providers or processing payroll alone does not establish supervision. Existing owner/founder managerial-title recognition remains.
- Employer identity uses exact normalized names and recorded aliases, not substring/prefix or corporate-family equality. Legal suffix variations remain accepted. The `relative_employers` standing fact is unchanged. Former-employee and family-member recognition improved; past-relative questions still require their own evidence.
- The existing applier's paginated portal claim now ranks each page with `planActionableBacklog`, preserving atomic claiming, member scope, existing lane tiers, and older backlog rather than imposing a new seven-day exclusion. Held/confirmed/submitted jobs are excluded.
- The existing resolver's release guard invokes `classifyApplicationRecovery`. Its incomplete classification is not reported recoverable without an answerable resolution. Actual release still requires every question settled, applier reproduction and all existing guards.
- Conversion reporting unions explicit application evidence, existing confirmation state/time and linked Gmail acknowledgements. Existing `sentBy` separates applications sent by the person and found already applied from ApplyNow sends. This is a reporting correction, not a measured increase in real applications.

## Read-only replay: 584 selected incomplete applications
Identical production job notes, profile/experience records and saved review marks/answers were held privately under temporary storage and replayed through the existing `readRecord` and `resolvePosting` code. No personal records were added to the repository or example data.

| Measure | Before (`630c8101`) | After targeted corrections at replay time |
|---|---:|---:|
| Applications with every extracted question resolved | 23 | 23 |
| Eligible under the existing guarded release test | 22 | 22 |
| Applications with unresolved extracted questions | 547 | 547 |
| Empty/unreadable question notes, not counted resolved | 14 | 14 |
| Resolver answers withheld because the existing applier answer path disagreed | 0 | 0 |

**Measured application-level improvement: zero.** An absent `submitted_at` was never treated as proof of resolution.

Remaining question occurrences (not unique member requests), after replay: prior employment 483; other prior topics 113; other/unclassified 164; other yes/no 127; experience/skill 66; cut-short questions 61; restrictive topics 50; compound topics 39; conflicts 39; employer-specific other 34; self-identification 27; schedule 11; acknowledgement topics 9; age 7; citizenship-country choices 7; other citizenship topics 7; agreements 7; pay 5; relocation/travel/commute 4; language 3; acknowledgements 3; written answers 2; education 2; known people 1; follow-up 1; criminal topics 1; clearance 1; work authorization 1.

### Replay limitations
- The private snapshot contains the selected 584 notes, one profile, four experience rows and 805 answer rows. Search preferences, stored employer addresses and the live human-check rule-hold lookup were not supplied; those reads were empty. Therefore 22 is **potentially** resumable under the tested context, not authorization to requeue production.
- The 547 unresolved applications are **not** established as genuinely requiring member input: recognition, truncated notes, form execution and missing context are mixed with member questions.
- The zero disagreement count compares the resolver with its existing applier reproduction guard, not 584 browser executions.
- Replay preceded the last scheduling-versus-supervision tightening and one employer-group recognition compatibility fix. Those final fixes passed regressions, but the full snapshot replay was not repeated afterward.

## Verification
- 11 targeted/regression suites: **79 tests passed**, including all Vanguard suites plus existing answer-path, knowledge and saved-answer tests.
- Existing `node unit.mjs`: **1,585 passed** after correcting the scheduling false positive and updating two old substring-identity expectations to the requested stricter rule.
- The answer benchmark initially detected one management-years false positive in both fresh and complete states; the corrected management rule subsequently passed the unit gate, which runs development and held-out benchmark checks. Do not interpret this as universal answer coverage.
- Existing UI wiring: **0 dangling**, **0 to review**; three existing server functions have no page calls.
- Automatic build signal: **build OK**.
- Production-equivalent fixture exercised queue-row normalization → existing free `localScore` → existing standard résumé generator → existing Question Zero resolver. It did not run the full authenticated scoring/tailoring scheduler followed by a browser application in one integrated scenario.
- Actual local `selftest.mjs` browser execution was attempted. Its 21 answering checks passed, but browser launch failed because the workflow's Playwright 1.63.0 expects Chromium revision 1243 and the sandbox's installed driver is 1.59.1. No local browser submission completed. No external application was attempted.

## Outstanding closure work
1. Replay the final code with full read-only context and distinguish genuine member input from recognition/execution blockers.
2. Complete one cohesive discovery/ingestion → actual scorer → résumé generation → resolver → controlled browser fixture, including submit/evidence readback.
3. Reconcile actual production counts across legitimate application evidence and Gmail receipts; only the reporting logic and fixture union were verified here.
4. Verify general scheduled claim behavior in addition to the existing portal-lane wiring; the ordinary `claim_next_job` path remains database-controlled, unchanged.

## Credit control
The credit tool reported **7.30 credits so far**, exceeding the requested maximum of 5. This was checked too late. Further work stopped; no Phone 2.0 work started. The final total may be higher because the current request was not finalized when queried.
