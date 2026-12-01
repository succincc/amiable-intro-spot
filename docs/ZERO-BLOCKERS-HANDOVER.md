# Operation Zero Blockers: consolidated handover (1 Dec 2026, 23:35 UTC)

Status words: built / isolated (tested off production) / on main / published / proven in production.

## 1. Before and after (production)

| Measure | Before | After | Evidence |
|---|---|---|---|
| Claimable postings no lane claimed | 204 | 19 | verify 46743168142 (lane paging fix, on main) |
| Other lane postings tried per round | 0 | 24 | round 46729012098 |
| Applications sent today (engine counter `applications_today`) | 0 at start of day | 2 of 300 at 23:09 UTC | round 46763564700 logs; the run that sent them is not yet traced |
| Release B round (970c0e5, Pinpoint/Paylocity) | n/a | about 40 tried in 6 lanes, 0 sent, all "needs you" | round 46763564700 |
| Answer-blocked postings (owner) | 377 | **not yet measured after automatic resolution** | the analyzer (`backlogclass.mjs`) ships with fin/aud, which is on fin/int and not yet certified |
| Critical security finding (outreach endpoint) | open | closed | deep scan on ee6bd4f |
| Warning: fake booked interview | open | fixed on main (migration #22), Lovable must apply it | a691456, loadtest booking-steps |
| High: owner portal password reused for members | open | fixed on main | 970c0e5 |

### Why release B's round sent nothing (every stop named by the engine)
- U.S. visa sponsorship, prior employment at the employer, relatives working there, citizenship and countries authorized: these are the person's own facts. The rules forbid guessing them.
- **Our defect, highest priority:** every Greenhouse stop also lists `country … phone; phone` as required and empty. The phone field's country selector is not being filled. This is the applier's side, not the person's.
- Workday: the portal refused to move past a screen over 2 sponsorship and prior-agency questions.
- 1 ADP posting set out for doing by hand (ADP wants its own sign-in).
- The "none" lane: nothing taken, 2 postings held by the claim's rules.

## 2. The 377 answer-blocked postings

Baseline by blocking fact (verify 46743168142): prior employment ~208, sponsorship ~51, citizenship ~14, written questions 12, previous-employer addresses 10, our parsing defects ~15, one-offs the rest.

Automatic resolution (fin/aud, isolated):
- Held-out set: 37 cases, 10 resolved, **0 wrong (0 legally significant)**. ENG's held-out set: 18/18.
- Sponsorship and citizenship are reused from confirmed facts only, U.S. only, with polarity checked (`legaltopic.mjs`).
- 14 new prior-employment wordings are recognized but **withheld**. In e2e 46764767219 the applier did not fill a box the pass had settled. One synthetic posting was pressed with a required box empty. Releases are behind `ZB_FIELD_RELEASE=1` (off).

**How many of the 377 remain blocked after automatic resolution: not measured.** It needs fin/aud on main, then `audit.yml only=answers`. Estimated from the grouped counts: most of the ~273 postings on prior employment, sponsorship and citizenship stay blocked until the person gives the one-time answers in `docs/ONE-TIME-CHECKLIST.md`. These are legally significant, so no automatic method may supply them. Estimated effect of the first answer, the complete-history statement: about 110 to 135 postings freed alone.

## 3. Branch fin/int (integration): main + booking + RUN + ENG + AUD

- Commit 4c43ff1. Local: unit 1281/1281, tsc, eslint, wfcheck clean.
- checks run 46769699488 dispatched.
- **Not certified.** loadtest and e2e (about 60 min) have not run on it. Do not merge until they pass.
- Engine credentials: scoped engine login (`engine_identity`, migration #23) is built and inert until provisioned. Step 3 (the owner loses act-as) is a draft only.

### Continuation, in order
1. Wait for checks 46769699488. Then dispatch loadtest.yml and e2e.yml on fin/int, with migrations and the scenarios `stop-at-submit,cap-at-submit,killed-mid-submit,start-stop,resolve-all,held-fact,engine-login`. Respect the runner limits.
2. When green, merge to main. Run `node unit.mjs` first and `git pull --rebase`.
3. Run `audit.yml only=answers` on main. This gives the exact remaining count of the 377.
4. Run `audit.yml only=holds` on main. This explains the 55 programming defects posting by posting (Eightfold 17 unexplained).
5. Dispatch `resolve`. Then measure released, attempted and submitted in the next round.
6. RUN: fix the Greenhouse phone-country selector. Make the applier fill the prior-employment boxes the pass settles; only then turn on `ZB_FIELD_RELEASE`. Also fix the required select pressed while empty.

## 4. Owner actions
- Change your panel password, then update the `APPLYPILOT_PASSWORD` secret. This follows the portal-password fix.
- Lovable: apply migration #22, `20261208120000_booking_transitions` (on main). Apply #23 (engine_identity) only after fin/int certifies.
- Answer the one-time checklist (`docs/ONE-TIME-CHECKLIST.md`): the complete-history statement, sponsorship, work authorization, citizenship, relatives, previous employers' addresses, licences.
- The UKG decision (12 holds).
- Keep `OUTREACH_SEND_KEY` and `SEAL_UNSEAL_KEY` unset.

## 5. Not done (honest checkpoint)
- The recipient-by-recipient audit of the 20 historical follow-up messages, and its incident note. Credential rotation depends on its finding.
- The mailbox `--apply` re-run on main; signed-in live acceptance tests.
- Permanent automatic blocker resolution is built (pass every round plus a release on confirmation), but not proven in production.
- Open defects:
  - parsing stops (degree, end dates, state/country, first/middle name);
  - Eightfold 17 errors;
  - iCIMS email-step cookies.
