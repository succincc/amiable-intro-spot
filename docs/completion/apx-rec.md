# APEX agent REC: recruiter advantage and conversion intelligence

Branch `apx/rec` from main 8c1c978. Inventory areas D (Mail) and E (Resume).
Isolated database prefix `apx_rec_`, PostgREST port 3204. No migration
(range 20261206130000–135959 unused). Everything here is **built and tested
on isolated infrastructure with made-up data** unless a row says otherwise;
nothing here is proven in production.

## Requirements

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Mailbox reconciliation `--apply` readiness (D2) | run twice = same state; never moves another person's row; only evidence-backed moves; exact production dispatch and read-back | **ready; tested-isolated; not run in production** | `loadtest/e2e/mailreconcile2.mjs` (in e2e.yml): report writes nothing (state digest identical), `--apply` writes exactly the plan (8 planned, 8 answered, 0 refused), 5/5 moves with `job_events` evidence, second `--apply` byte-identical, report after: 0 status changes and 0 writes for both people, 0 messages filed under another person's application, person 2's own rejection moved only by person 2's mail; local and CI run 46701184953 PASS. Original `loadtest/e2e/mailreconcile.mjs` still PASS. `loadtest/mail-outcomes.test.sql`, `mail-refile.test.sql` PASS on a fresh `apx_rec_` database; both migrations reapplied cleanly |
| 1a | Writing mode reachable only on purpose | mail.yml `audit: mailreconcile-apply` runs only from main with `confirm: apply-mail-reconcile`; then the report again and the read-back verdict | built | `.github/workflows/mail.yml`; unit "mail.yml: the audit is by hand; its one writing mode…" (replaces "never --apply", which the owner's approval superseded: the only `--apply` allowed is this one, gated) |
| 1b | Read-back verdict | DONE only when every planned write was answered, none refused or held ("held: …", "not found"), the functions present, every person read again, 0 left | built, unit | `mailreconcile.mjs readBack()` / `--readback`; unit "mailreconcile read-back" (6 cases) |
| 1c | Accuracy defect found | an interview already filed under its application, older than that application's rejection, was counted as "flagged for the person" after every apply (noise) | fixed | `mailreconcile.mjs` `pastInterview`; unit "an interview on file … before that application's rejection is history" (after it, or undated: still flagged) |
| 2 | Production resume path uses in-house first (E1) | `RESUME_INHOUSE_FIRST` default on in apply.mjs `ensureTailored` and pretailor.mjs | verified (code read) | `inhousefirst.mjs inHouseFirstOn`, apply.mjs ensureTailored, pretailor.mjs |
| 2a | `resume_submissions` for every attached resume (E3) | every `setInputFiles` of a resume records a row | verified: all three attach paths in `attachResumeOnly` (own file, own text as PDF, tailored PDF/DOCX) record; no other resume upload path exists (agent.mjs only counts file choosers; cover letters are not resumes) | apply.mjs `attachResumeOnly` |
| 2b | Exact version labelled honestly | a page written before this attempt (tailor.yml, or an earlier attempt that saved it) was recorded as `smart-written`, which the job view shows as "written by AI", even when the in-house page was kept | fixed: recorded as `smart-pretailored` (written earlier, author not recorded); exact attribution would need the mode stored with the page (a jobs column: not added) | apply.mjs `ensureTailored` (one line) |
| 2c | Factual checks on held-out pages | no unsupported claim | 9 made-up pages (3 people x 3 postings baited with tools, licences, degrees, numbers the record lacks): 0 bait terms, 0 hard facts outside the record, judge 0/111 units unsupported; 9/9 clean [70.1–100%] (too few for a rate; zero found is the claim). The 68-page comparison (no model) still PASS, in-house 0 unsupported | `resumeheldout.mjs`; unit "resume held-out" |
| 2d | Quality defect found on held-out pages | "Title / Employer / City, ST" order printed the city as the employer and dropped the employer; an "Education" heading after the last role made the school a bullet of that role | fixed (tailor.mjs structureResume: swap only when exactly one of the two lines reads as a place — "City, ST" with a real state code, or Remote/Hybrid; a role stops at a section heading; undated schools read) | unit "resume reader: employer and place apart…" |
| 3 | Lifecycle precision/recall on held-out messages | counts with intervals | H6 (75 made-up messages, committed 4d99900 before any reading; that commit's subject says 74 by a miscount). **First reading**: 68/75 right; interview recall 14/14, precision 14/14 [78.5–100%]; rejection 18/18 both [82.4–100%]; offer 6/6 both [61–100%] (too few to tell); position closed 3/4 (too few); deadlines recall 11/11, precision 11/11 [74.1–100%]; status-moving readings 41, wrong 0 [91.4–100%]. **After fixes**: 71/75; position closed 4/4; receipt 8/8; the 4 left are quiet classes that move no status (documented in mail-corpus.test.ts KNOWN) | `lifecycleaudit.mjs`, `loadtest/mail-corpus6.mjs`; `src/lib/mail-corpus.test.ts` now includes H6 (per-class 95% bar still met over all sets) |
| 3a | Defects fixed | the employer named withdrawing "the X opening"; "your submission for the X position has been received"; "is now being reviewed" | fixed | `src/lib/classify.server.ts` (three rules); the withdrawn-job rule never takes an interview, screen, call or test cancelled "for the X role" (code review caught the first version doing so) — `src/lib/classify-apx.test.ts` |
| 3c | Pre-existing misreading found (not introduced here) | "You have cancelled the job alert for Store Manager roles…" is read as a withdrawn job on main too | **open** | needs a job-alert exclusion in CLOSED; a status moves only when it also names one of the person's applications on firm evidence |
| 3b | Follow-ups and introductions behind owner switches (D7, D8) | complete what is missing behind switches only | **not built**: both are open owner decisions (I3, I4); the existing switches stay OFF; nothing that sends was added | fc-mail2.md section 8 |
| 4 | Conversion cohorts by maturity (E7 workstream 14) | response and interview rates with intervals; "too few to tell"; no rate from an immature cohort | built, unit | `cohorts.mjs maturityOf, maturityLines`; response rate beside the interview rate in every cohort line; unit "cohorts by maturity" |
| 5 | Recruiter visibility opt-in only (D9) | nothing public by default; permissions | verified, no change | `recruiter_visibility.enabled/public_page` default false; anon revoked; RLS own rows + active member; public view needs `PUBLIC_PORTFOLIO_PAGES=1` AND enabled AND public_page AND not revoked; `loadtest/visibility.test.sql` PASS on a fresh `apx_rec_` database; `visibility*.test.ts` |

| 6 | Stale docs D3/D4 | RESILIENCE.md and fc-resilience.md agree with what is built | done | RESILIENCE.md "Gmail during downtime" and the reconciliation bullet; fc-resilience.md second-table rows 10, 11 marked superseded. Production verification of the cursor still open (read one mail.yml run) |
| 7 | Predictive preparation (coordinator directive): the tailored resume prepared before the claim | assess; implement only if small, tested, switch-guarded; measure time-to-press before/after | **assessed, not implemented** (no measurable gain). Already built: `pretailor.mjs` (tailor.yml) prepares ahead and stores every page that needs the shared model (the slow part). The in-house page it does not store is recomposed at the claim in **3.0 ms median, 12.7 ms p95, 51.4 ms max** (81 compositions: 27 made-up pages x 3, compose + judge, local). Storing it ahead would save at most that per claim, and would lose the exact "made in-house" label (the page's author is not stored with it). The PDF is rendered by the claim's own browser and cannot be prepared ahead without storing files somewhere (workflow artifacts are public). Time-to-press on selftest fixtures was **not** measured (no change to measure) | local measurement (scratchpad script over `resumeheldout.mjs` + `resumefixtures3.mjs`) |
| 8 | Can verified outcomes feed ranking yet? | numbers, with intervals | **No: too immature.** 30 days before: 245 sent, interviews 4 = 1.6% [0.6–4.1%], responses 76 = 31.0% [25.6–37.1%], rejections 36 = 14.7% [10.8–19.7%], receipts 176 = 71.8% [65.9–77.1%]. Last 7 days: 42 sent, 0 interviews [0–8.4%], most under 14 days old (immature). With 4 interviews no cohort can be told from another (cohorts.mjs draws no conclusion under 10 interviews, and no cohort rate under 30 judged applications); response rate is the earliest usable signal but split by any cohort it falls under the floor | brief's production figures; `cohorts.mjs wilson` |

## Production slot (for the coordinator; owner approved)

One run, main, after this branch is merged:

- workflow `mail.yml`, ref `main`, inputs `audit=mailreconcile-apply`, `confirm=apply-mail-reconcile`.
- Expected: about 2–4 minutes; per person reads jobs (owner 762), inbound mail of 365 days
  (owner 620), job_events; writes through `mail_reconcile` about 13 rows for the owner
  (11 of them applied → rejected; the rest filed as what they are, no status move), 0 `mail_refile`,
  0 for member 2 (slot 1's report; the counts may have grown with mail since).
- Read-back (same run, last step): `mailreconcile read-back: DONE; … refused 0; left after:
  status changes 0, writes 0`. The step fails (red) on anything else. The flagged count after
  may be lower than the 12 reported before (an interview older than its application's
  rejection is no longer counted as a flag).
- Confirm independently afterwards with the report-only audit: `audit=mailreconcile`
  (0 status changes, 0 writes).

## Not done / continuation

- D7/D8: owner decisions I3/I4; nothing built.
- The model-written arm of the resume comparison still needs a slot (fc-resume3.md).
- H6's four quiet-class misreads (6035, 6036, 6057, 6058) are documented, not fixed.

## Review

`code-review` (medium) on 8c1c978..HEAD: 6 findings, all addressed — the
withdrawn-job rule took cancelled interviews (fixed, tests added); Remote/Hybrid
not read as a place (fixed); a firm's two-letter suffix read as a state (state
codes only now); the read-back counted "held"/"not found" answers as writes
(fixed); the held-out report's clean count was an upper bound (counted per page
now); the "pretailored" label also covers a page saved by an earlier attempt
(comment and this tracker say so).
