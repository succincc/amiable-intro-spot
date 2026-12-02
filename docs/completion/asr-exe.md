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

## Increments 2 to 4

See rows added below as each is certified.
