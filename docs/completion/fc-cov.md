# fc-cov: human-check intelligence, failed employers, NJ certification (agent COV, Overdrive)

Branch fc/cov from fc/int2 44a1bf3, origin/main (release B + hotfix cf45230) merged in at 065fe1a. Resumed after the 23:45 ET interruption: the predecessor's uncommitted work (humangate.mjs, its apply.mjs hooks, the UKGSCRIPT selftest) reviewed, kept, finished and committed (5240277).

Status words: **built** = code on the branch; **tested-isolated** = unit, selftest, made-up pages or a synthetic run with no production data; **run on GitHub** = measured on a runner with public data only; **production-verified** = measured in production; **awaiting-owner** = needs an owner decision. Nothing here has run against the production database.

## Priority 1: human-check intelligence

| # | Requirement (acceptance) | Status | Evidence |
|---|---|---|---|
| 1.1 | A hold needs an observed, rendered, blocking challenge on THAT posting, with evidence | built, tested-isolated | `humangate.mjs challengeFrom/screenSnapshot` (frame or widget drawn, unsolved, on-screen, or a server's challenge response); `humancheck.mjs blockingCaptcha` for every stop before a press (iCIMS email step, Oracle first screen and after Next, the posting before any form); a widget box with no frame drawn and a widget that passed by itself are no longer challenges. `humangatebench.mjs` 17/17 (checks.yml step). Before: the old detector held 2 of the 12 false-positive pages (empty widget box, passed Turnstile); UKG's old detector stopped on any check script / sitekey |
| 1.2 | Not a challenge: sign-in form, password box, email-verification step, "verify your email", emailed-code box, cookie banner, unfired reCAPTCHA script, invisible widget/badge, words alone | built, tested-isolated | one made-up page per pattern (humangatebench.mjs, 12 patterns); unit "humangate: NOT a human check" (12 cases); UKG selftest UKGSCRIPT (script tag + invisible widget + cookie banner + code step: account made, sent once) PASS |
| 1.3 | iCIMS "captcha" and Oracle invisible-check refusals | built, tested-isolated (unit) | the email step refused with only an invisible check's answer field present is filed `help_reason=error` with the evidence, not `captcha` (apply.mjs icimsDoor/oracleStart) |
| 1.4 | No platform-wide or employer-wide assumption from history (SmartRecruiters 122, employer-wide 14) | built, tested-isolated (unit) | SmartRecruiters' system rule and the employer-wide set-out run only with `SYSTEM_WALLS=1`; by default each posting is opened and judged on its own page; the 122 set out unopened are offered back (none was ever opened, so none can have been sent). `HANDOFF_SYSTEMS` (owner's setting) untouched |
| 1.5 | Ordinary auth controls recognised; authorised routes preferred (guest > own account with the candidate's email where allowed > held account > emailed code); never Google/LinkedIn/Apple/SSO | built, tested-isolated | `authSignals/authRoute/neverPress` (unit: 8 SSO labels refused, 3 ordinary allowed); bench pages "guest route beside a sign-in" -> guest, sign-in -> person (accounts off). The applier's own flows (Workday ensureAccount, UKG ukgAccount) keep their existing guards |
| 1.6 | Holds re-offered once when the capability that caused them improves (capability version on the hold; never uncertain/confirmed) | built, tested-isolated (unit) | `CAPABILITIES` hc2 / hc2-rules / ukg-rendered; `capabilityOffer` refuses applied/confirmed/submitted/send_hold/unconfirmed/interrupted/sentPerhaps/!mayOfferAgain; every new human-check stop carries the mark `[hc2]` so it is not re-offered for the same version; `jobs.reoffered_for` written where present (feature-detected). requeueStaleParked step, at most 300 a round |
| 1.7 | Genuine challenge: everything filled kept; minimal handoff (link + "everything else is filled; complete the check and press Continue") | built | Submit-time stop note now carries the direct link and "Everything else is filled"; `handoffNote` (unit). Answers and the tailored resume stay on the job's record as before |
| 1.8 | Resume automatically once completion is detected by page state | built, NOT wired | `checkCleared(before, after)` (unit: the challenge gone AND the page moved on). No autonomous runner has a person at its browser; the place to wire it is the extension's assisted path (extension/, not touched tonight) |
| 1.9 | Agent MAIL's awaitCode via a feature-detected import, only for an account step the engine started | built, tested-isolated (unit) | `awaitEmailedCode` -> `vcode.mjs` (fc/mail2) when present; without it, nothing looser is tried. MAIL's own wiring of `waitForVerificationCode` (VCODE_STRICT) arrives with fc/mail2 |
| 1.10 | Benchmark before/after: (a) removed as false, (b) recovered and actually sent (production only), (c) genuine remaining with evidence; a regression fixture per false-positive pattern | built; (a)-(c) need a production read slot | `holdaudit.mjs` (unit-tested benchmark) behind `holdfail.yml mode=holds`. Fixtures: humangatebench.mjs (12 patterns), unit, UKGSCRIPT |

## Priority 2: failed employers

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 2.1 | ERR_NAME_NOT_RESOLVED / ENOTFOUND = DNS failure, not a refusal; refused/timed out/reset/5xx temporary (back-off); TLS; 404/410; parked; 401/403 a restriction only with a challenge page; robots; irrelevant; unsupported (named); our parsing defects | built, tested-isolated (unit, 22 cases) | `failclass.mjs failureClass` (19 classes in 7 groups); the resolver now writes "name does not resolve / could not be reached / secure connection failed (CODE)" and keeps "refused the visit" for a site that answered; the browser's address no longer goes into the note |
| 2.2 | Structured failure class + evidence stored (feature-detected) | built, tested-isolated | `discoknow.mjs knowledgeFromNote` puts `{cls, group, ev}` on `discovery.fail` (migration 20261202160000, feature-detected by resolve.mjs); a dead name is `domain-gone` (permanent after two), a dropped connection/5xx/TLS `unreachable` (never permanent), a 404 `no-careers-page` (was policy-refusal). Reports (supply, review, atsid, rootcause) count the new notes |
| 2.3 | Report-only production slot reclassifying the 3,763 from stored notes, no network | prepared | `holdfail.yml mode=failures` (below) |
| 2.4 | Optional budgeted slot re-checking only DNS/temporary classes politely | prepared | `holdfail.yml mode=failures-recheck budget=300`: DNS lookups and one robots.txt GET a host, 2 at once; nothing written |

## Priority 3

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 3.1 | Certify the NJ website merge independently (precision on a hand-checkable sample, false merges, no private data) | finds CERTIFIED; merges NOT certified | Sealed sample of run 46575143131 opened in the scratchpad only. Finds: 148/150 the employer's own site (98.7%, Wilson 95% CI 95.3-99.6); merges: 71/80 same organisation or its affiliate (88.8%, CI 80.0-94.0), 62/80 strictly the same entity, 9/80 false (11.3%, CI 6.0-20.0: a fire company into its borough, a township into its sewerage authority, a booster club's site, a business-improvement district into a taco shop's record). Merge audit (counts): 1,945 merges, 116 into another state, 419 with no distinctive word shared, 0 hubs. Private data: PERSON_RULE + sole-proprietor/individual filters; no individual's name among the 230 records read |
| 3.2 | Publish the sanitized catalogue only to a NEW release tag; verify restore; prefer employers with evidence | dispatched (natcold #2 of 2) | `natcold.yml` run 46581258838 on 10d0cc6: `enrich=...;cache=46575143131;merge=off` (no merge: the merge policy is the owner's open decision), `publish=tag:catalogue-cold-east-20261201`; the publish job refuses an existing tag and restores the release afterwards. `catalogue-cold` untouched |
| 3.3 | Conversion pipeline, NJ-first 60/20/15/5 adapting to demand, shared monitoring, ordered budgeted activation | built (predecessor, e94f3cc) | `convert.mjs` (unit) |
| 3.4 | ADP / Paylocity / UKG on synthetic fixtures; Workday/Greenhouse/Oracle/SuccessFactors/Eightfold fixtures no regression | tested-isolated: UKG 8/8 locally; the rest via checks.yml on GitHub | platform work itself is agent PLATX's (fc-platx.md); this branch changes only the human-check judgement they share |
| 3.5 | Employer-history addresses never the candidate's home address | built, tested (predecessor e94f3cc, unit `isHome`) | |
| 3.6 | The authorised single UKG account-creation test as an exact dispatch | prepared (PLATX's dispatch, unchanged) | `ukg.yml account_test=true` on the shipping branch; with this branch the "human check: stop" in that flow is judged by a rendered challenge |
| 3.7 | iCIMS partner eligibility | research only, awaiting-owner (STILL OPEN decision) | not pursued tonight |
| X | Workstream 15 opportunity expansion | not started | time |

## Production slots requested (one at a time, coordinator's grant)

1. **Failed employers, report only.** `gh api -X POST repos/succincc/amiable-intro-spot/actions/workflows/holdfail.yml/dispatches -f ref=fc/cov -f "inputs[mode]=failures"`. Reads `company_candidates?status=eq.failed` (about 3,763 rows, 4 pages of 1,000, plus 2 one-row column probes); writes nothing; contacts no employer; ~1 min. Prints counts by class/group, the old word against the class, named unsupported systems.
2. **Human-check holds benchmark (before).** `... -f "inputs[mode]=holds"`. Per person (forusers): `jobs?status=eq.needs_help&help_reason=in.(captcha,login)` (≈200 rows for the owner) and `jobs?reoffered_for=like.hc2*`; writes nothing; ~1-2 min. Run once before this ships and again a day after (the "after": (b) recovered and actually sent).
3. Optional, after 1: **re-check DNS/temporary classes.** `... -f "inputs[mode]=failures-recheck" -f "inputs[budget]=300"`: the same reads, then ≤300 DNS lookups / robots.txt GETs (2 at once, 0.5 s apart; ~3-5 min); writes nothing.
4. Optional, once migration 20261202160000 is in production: `mode=failures-write`: one PATCH per failed employer (≤3,763, 5 a second, ~13 min) setting `discovery.fail.{cls,group,ev}` only.

## Owner decisions needed

- Website merge policy (STILL OPEN): merges measured at 88.8% same-organisation-or-affiliate with 11.3% false; the published candidate is built with `merge=off`. Recommend: keep merges off, or allow only same-state merges with a distinctive shared word AND the same kind of organisation, then re-sample.
- `SYSTEM_WALLS`: off by default on this branch (the owner's rule); setting it to 1 restores the old system/employer-wide set-outs.
