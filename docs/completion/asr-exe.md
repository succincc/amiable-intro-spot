# Assurance: agent EXE tracker (continues `ren-exe.md`)

Branch `asr/exe` (from main 3332970). Status words: built / tested (isolated) / on main / proven in production.
Nothing here is on main or proven in production unless a row says so.

## Increment 1: certification runs what production runs

Baseline: 0 jobs in checks.yml ran the unit checks without the browser library; apply.yml's gate does (Node 20,
nothing installed). Rounds 46976072429 and 46976973388 stopped there on 2 Dec on code that was green in checks.yml.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1a | checks.yml job `gate-env` | apply.yml's gate, step for step up to the unit checks: checkout depth 40, Node 20, top-level env, nothing installed, `node --check` on every script, `node unit.mjs`; every other bare environment once | built; CI run below | three environments: Node 20 depth 40 (apply.yml gate), Node 20 depth 1 (successfactors.yml, tailor.yml: unit checks first), Node 22 depth 1 (workflows that run root scripts on Node 22). The gate's first step (the database breaker's gate) reads production and is not run; its script is held to the static check |
| 1a | Probes never skipped where the library is | `UNIT_REQUIRE_PROBES=1` in checks.yml `applier` and `applier-node22` | built | unit "gate-env: the jobs that install the browser library require the applier probes" |
| 1b | A future workflow cannot escape | unit fails when a step runs a root script where nothing is installed on a Node the job does not reproduce, or runs a shared check the job does not, or the job installs something / stops listing | built, tested (unit, 5 mutation cases) | `gateenv.mjs bareSteps/gateCover/uncovered`; 158 such steps in 55 workflows today (Node 20: 105, Node 22: 51, runner's own: 2), 117 distinct scripts, 0 uncovered |
| 1c | Static check | no module reached through static imports from a bare step's script imports a package at top level (or a missing file); offenders listed by module and entry script | built, tested (unit, 6 cases) | `gateenv.mjs offenders`: 0 today; `apply.mjs` is named when asked (imports playwright), as the proof the check sees it |
| 1d | Deployment compatibility | size tests on the realistic form on the production structure WITHOUT #23/#24/#25 | built; e2e run below | `stack.mjs E2E_WITHOUT` (only the newest migrations may be left out), e2e.yml input `without` (size tests only) |

CI (branch `asr/exe`):
- checks 46988299861 on 8a1c777: all 8 jobs passed (gate-env 20/40, 20/1, 22/1; applier and applier-node22 with the
  probes required: 1349 checks on Node 20 against 1348 in gate-env, where the two probes are one "not run here"
  check; fixtures; window; panel). gate-env on Node 20: "no browser library", "unit: all 1348 passed", "gateenv: 0
  uncovered, 0 offender(s)".
- checks 46992385628 on 7c9dd35 (the reader's two review fixes, the e2e switch): gate-env x3, applier,
  applier-node22, panel passed; fixtures and window still running at hand-back (neither commit after 8a1c777
  touches applying code).
- e2e 46988303729 on 8a1c777: FAILED at the size tests on my own rule ("only the newest migrations may be left
  out": #22 is later by timestamp than #23 and is applied). Fixed in 7c9dd35 (left out by name).
- e2e 46989812098 on 7c9dd35, `with_migrations=true`, `without=20261208110000,20261209100000,20261210100000`,
  sizes 2, 5, 10: PASSED. 67 of 70 migrations applied; realistic form; 4/4, 10/10, 20/20 ordinary postings
  applied; sent twice 0; another person's details 0; refused incomplete 0; nothing behind a check or broken
  recorded as sent. Isolated and synthetic: not production.

Limits, said plainly:
- The static check follows imports, not child processes. The 2 Dec defect was a spawned probe; what catches that
  class is the job itself running `node unit.mjs` with nothing installed (it did: reproduced locally in a copy of
  the tree without node_modules, 1368 passed, probes "not run here").
- "Runner's own Node" (2 steps: jobs that set up no Node) cannot be pinned by any job; they are held to the static check only.
- On the bare baseline (no migrations at all) the review's record does not exist, so nobody can be seeded confirmed
  and the realistic form cannot be sent there by design; the compatibility run is production's own state (every
  migration but the three not applied).
- apply.yml (LIFE's) is not edited: its lanes run the unit checks after the install, where the probes run anyway.

Local reproduction for any agent before a push (no shared node_modules touched):
`S=$(mktemp -d); git ls-files | grep -v '^node_modules' | tar -cf - -T - | tar -xf - -C "$S"; (cd "$S"; for f in *.mjs; do node --check "$f"; done; node unit.mjs | tail -2; node gateenv.mjs | tail -1)`

Proof the job sees the defect of 2 Dec: in a copy of the tree with nothing installed, with the hotfix's guard taken
out again, `node unit.mjs` fails on exactly the two checks that stopped the rounds (parity, accuracy: 2 failed, 1367
passed); with the guard, all pass and the probes are named as not run.

Review (code-review skill, on the worktree): 2 findings fixed (a matrix this reader cannot list was dropped, now
"unknown" and reported; a job line with a trailing comment), 1 not a defect (unit.mjs already fails on
`UNIT_REQUIRE_PROBES=1` when the probes are skipped, line 12030).

## Increment 2: read-back stops (investigated; NOT fixed here: handed back after increment 1 as briefed)

What the production record says (public log of the read-only answers audit 46976333790, job 143804763401; counts
only). The brief's "read-back 155 / 115: required fields the gate names empty" is two different things in the record:

| What | Items | What it is | State |
|---|---|---|---|
| Layer "read-back" (backlogclass.mjs `layerOf`) | 155 (stop split (c): 151) | a stop's question **cut short with no whole wording on record**, not an empty control | by what cut it: a label kept to 60: 50; "cut short" (no cause on the note): 46; the note's 300 cap: 37; visibly cut (longer than a question is kept, 300): 15; the portal's own list: 3. By system: greenhouse 103, workday 39, paylocity 8, unknown 3, eightfold 1, lever 1. The 60 cut (Apex), the 300 cap (`fitNote`, ren-exe) are fixed in code: these are old notes, cleared only by a visit (answerback offers each once to be read whole: 60 offered) |
| Stop split (b) "an answer on record not taken" | 102 | the control kinds that stay empty when the engine has an answer | **a profile field the record holds, left empty: 90**; a file left unattached: 5; the record answers it now (a box): 6; a list would not take the answer: 1 |
| The 90 | 90x shape "country country country _" | Greenhouse's phone-country react-select (label, name and id all "country"), required, read empty at the gate | fix on main since the closure release (REFIXED `greenhouse-phone-country`, selftest `readback`); the audit's layer puts these under "recognition" (a profile field read as a question), not "read-back" |
| Paylocity work-history address | 26 + 15 + 11 + 10 + 5 + 4 = 71 | previous employer's address line, postal code, state ("public-candidate-work-history-address-n-...") | not a fill defect: typed only from the person's stored employer addresses (`historyAddresses`, employerhistory.mjs); settled in the pass only under ZB_FIELD_RELEASE (`historyAddressesReady`) |

Not established (needs production, which no round has given since the release: 0 sent on 2 Dec, two rounds stopped
at the gate): whether the phone-country fix holds on the live Greenhouse form, and how many of the 90 have been
visited since. Continuation:
1. Coordinator: after the next timed round on main, re-run the read-only answers audit and read the line
   "answer audit: left for the person, by shape": the count before "personal/legal: country country country _"
   (baseline 90), and "stop split (b)" (baseline 90 / 5 / 6 / 1). In the round's Greenhouse lane read
   "read back before Submit:" (held, repaired) and "fill path:" lines.
2. If the 90 do not fall: fixture the live control from the lane's "fill path" line (screen, control kind, cause),
   fix in `formverify.mjs` / the phone-country helper (apply.mjs ~4221), new REFIXED entry (the old one is spent:
   `reoffered_for` keeps each to once).
3. Files left unattached (5) and boxes (6): too few to fixture from counts alone; same lines name them.
4. ZB_FIELD_RELEASE default: NOT changed. Baseline to state before turning it on: e2e resolve-all-release and
   fresh-person on this branch (last green on ren/exe: 46941023907, 46946432847), then the same two with the default
   flipped in `resolveall.mjs` line 648; the 71 Paylocity address items are the ones it would settle, and only for a
   person whose employer addresses are stored.

## Increments 3 and 4: not started

Continuation exactly as `ren-exe.md` "Open, with exact continuation" (nine postings: holds report 2, 3, 4, 12, 16,
17, 18, 19, 20; iCIMS email step; readLabel's 160; 12 unknowns a screen) and the brief's increment 4 (press to
"applied" to receipt on the realistic form with a mock mailbox).

Rehearsal requests for the coordinator (each `apply.yml` on main, `submit` unchecked = fills and stops, nothing sent;
one at a time; reads the queue, writes parked notes only):
| Class | Inputs | Read in the lane's log |
|---|---|---|
| Greenhouse give-ups / no form / "only N fields" (holds 2, 3, 4, 12) | `ats=greenhouse`, `max_jobs=10`, `quick=true` | "fill path: N action(s)...", "Last step reached", "read back before Submit:" |
| Paylocity give-up | `ats=other` (lanes.mjs has no Paylocity lane: its postings are in "other"), `max_jobs=15`, `quick=true` | the same |
| Oracle no-submit (16, 17) | `ats=oracle`, `max_jobs=5`, `quick=true` | "Last step reached"; marked "the same again": offered only with a registry entry |
| SuccessFactors registration (19, 20) | `ats=successfactors`, `max_jobs=5`, `quick=true` | the same |
| iCIMS email step | `ats=other` (no iCIMS lane either; or the same run as Paylocity), `max_jobs=15`, `quick=true` | "icims: the email step stopped; outbound guard ..." (a refused request to icims.com or a human-check provider is this program's cause; none refused and cookies held is the portal's own check) |
Expected 10 to 25 minutes each. Whether the nine postings themselves are claimed depends on the queue's order; the
log names postings as employer-xxxxx only.
