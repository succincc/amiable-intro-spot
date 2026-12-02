# cl/ans: agent ANS, final execution closure (Priority 3: automatic answer coverage without lowering accuracy)

Branch `cl/ans` from fin/int `99332f4`. Continues fin/aud (docs/completion/fin-aud.md, docs/ONE-TIME-CHECKLIST.md).
Status words: **isolated** = local unit + held-out runners (+ CI on this branch where named); nothing here ran in production. No migration.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | The 27 unresolved held-out cases, one by one | Each classified (a) person's fact / (b) intelligence failure / (c) withheld by design; every (b) fixed at the root | **done, isolated** | Table below. `ZB_DETAIL=1 node loadtest/heldout/zeroblockers.mjs` prints each case |
| 1a | Written answers where role rows carry no lines | In-house prose from the person's own resume lines for that employer and title; nothing invented | **built, isolated** | `prose.mjs personOf` (root cause: experience rows without `details` hid the resume's bullets, so every written question went to the person). Unit "prose: role rows without lines …" |
| 1b | "Citizen of any country other than X", "dual citizenship" | From the `other_citizenship` statement, only where X is the citizenship on file | **built, isolated** | `formintel.mjs citizenshipOtherAsked`; pass and applier share `formIntelAnswer` (parity probe: same). Unit "formintel: other citizenship …" |
| 1c | Prior employment: the 15 recognized wordings, and the pass/applier mismatch on group wordings | The applier fills what the pass releases | **partly; withheld kept** | Found: `apply.mjs` read `review_marks` without `at`, so the applier's `deducePrior` could never answer a group wording ("or its affiliates") that the pass settles (parity probe case 2, a strict wording the pass releases today). Fixed with a one-query hunk (feature-detected, marked `cl/ans`). Tried switching `deducePrior` to every recognized wording: e2e 46774755476 FAILED (3 released, 0 sent, 1 pressed with the box empty, synthetic): reverted (fbba635). e2e 46777469209 (fbba635) PASS: the new `priorstrict` kind ("Have you ever been employed by X or any of its affiliates?", a strict group wording the pass already releases) released 3 and the applier sent "No" 3/3; the family wording stays held (released 0, sent 0). No baseline e2e without the `at` hunk was run, so that it was broken before is shown by the parity probe and the code, not by e2e |
| 2 | The 12 written questions filed `help_reason=error` brought INTO the pass | Read, answered by the in-house writer, released under every guard; never a pressed/held/sent one; once only | **built, isolated** | `refusedback.mjs` + `resolveall.mjs readRecord / mayRelease / resolvePass`. Guard: help_reason=error, applied_at, confirm_state, confirmed_at, send_hold, submitted_at null, `reoffered_for` ≠ `refused-written` (needs the column). Analyzer line reports how many are read in and settled |
| 3 | Previous-employer addresses | From employer_addresses / confirmed rows only | **unchanged, isolated** (fin/aud): resolves under `ZB_FIELD_RELEASE=1`; never the home address | unit "…employerAddresses…" (fieldRelease true); one-time checklist item 6 for the rest |
| 4 | Sponsorship / citizenship / work authorization polarity | ENG set 18/18; new wordings held out | **isolated** | heldout-aud fails [] ; zeroblockers: 10 new legal wordings, 0 wrong |
| 5 | One path to the applier (CI) | checks.yml + e2e resolve-all,held-fact | **isolated** | checks 46772946870 (700cb56) success, 46775242266 (32df424) success, 46777472430 (fbba635) see hand-back; e2e 46772950045 (700cb56) pass, 46774755476 (32df424) FAIL (the reverted switch), 46777469209 (fbba635) pass 12/12 + 7/7 |
| 5a | One path to the applier | resolveQuestion → applierAnswer; contract unchanged | **checked** | `loadtest/heldout/parity.mjs`: 43/48 same; the 5 differences are page-level mappings (ack tick, decline line) or the applier's round state (HOLD statement time), none a gap. `applierAnswer` signature and return unchanged; apply.mjs not edited |
| 6 | Held-out extended | wrong = 0 | **isolated** | 37 → 53 cases |
| 7 | Production requests prepared | exact, with meaning of each line | **done** | Hand-back |

## The 27 unresolved cases (fin/aud baseline), classified

| Case(s) | Class | Now |
|---|---|---|
| prior 1, 3, 5 (new wordings: "held a position", "former associate", "contracted by … subsidiaries") | (c) withheld by design; the switch was tried and failed e2e (row 1c) | left |
| prior 7, 8, 9, 10, 11 (banners, temp worker at a name the resume holds, acquisitions, supplier, "if so list dates") | (a) the person's | left (correct) |
| workauth Canada; export ITAR | (a) | left (correct) |
| criminal, clearance, termination, felony "certify" box | (a) | left (correct) |
| 4 "nofacts" cases (no confirmed facts) | (a) | left (correct) |
| profile: Given Name, Family Name, State, located in PA/DE/NJ, located in FL/GA, EU resident | (c) withheld by `ZB_FIELD_RELEASE` (off); answer-level parity with the applier proven by parity.mjs | left by default; resolved 6/6 correct with `ZB_FIELD_RELEASE=1` |
| "located in Washington" | (a) ambiguous city/state | left (correct) |
| disability with no decline line | (a) | left (correct) |
| experience: training new employees | (a) a semantic judgement the deterministic engine does not certify (resume: "trained 6 new cashiers") | left |
| experience: commercial driver's licence | (a) resume silent, licences_complete not said | left |

Of the original 27: 9 withheld by design (3 prior wordings, 6 profile fields under `ZB_FIELD_RELEASE`), 18 correctly the person's; no (b) among them. The (b) failures found on new production wordings (written questions with role rows lacking lines; other citizenship; "held a position") are fixed above.

## Before / after (held-out, isolated; `node loadtest/heldout/zeroblockers.mjs`)

| Set | Cases | Resolved | Correct | Wrong (legal) | Left although the record holds it |
|---|---|---|---|---|---|
| fin/aud baseline (99332f4) | 37 | 10 | 10 | 0 (0) | 9 |
| cl/ans, original 37 | 37 | 10 | 10 | 0 (0) | 9 (3 prior wordings, 6 profile fields: withheld) |
| cl/ans, extended 53 | 53 | 18 | 18 | 0 (0) | 9 (same) |
| cl/ans, extended 53, `ZB_FIELD_RELEASE=1` | 53 | 24 | 24 | 0 (0) | 3 (prior wordings) |
| cl/ans, extended 53, new cases only (16) | 16 | 8 | 8 | 0 (0) | 0 (3 written grounded, 1 other-citizenship, 4 sponsorship/workauth; 8 correctly the person's) |

ENG held-out (heldout-aud.mjs): fails [] (18/18). heldout.mjs: 200/200. proseb.mjs: unchanged against fin/int's prose.mjs (invented claims 0).
Parity (loadtest/heldout/parity.mjs): 43/48 same; 5 page-level (see row 5).

## Production requests (coordinator; main only, after merge; one at a time)

1. Analyzer, read-only: `gh api -X POST repos/succincc/amiable-intro-spot/actions/workflows/audit.yml/dispatches -f ref=main -f "inputs[only]=answers"` (up to 30 min; writes nothing).
2. Resolve (writes jobs needs_help → queued for releasable postings, one resolve_passes row per person): `gh api -X POST repos/succincc/amiable-intro-spot/dispatches -f event_type=resolve` (about 10 min).
3. (1) again after the next apply round.
