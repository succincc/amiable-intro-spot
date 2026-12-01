# fc-scale: 30 people now, designed for 100, 500 and 1,000

Branch `fc/scale`, from `fc/int` at 619b09d. The full write-up is
`docs/SCALE.md`. Each item says whether it is implemented, tested
(unit or SYNTHETIC) and run on GitHub. No completion percentage is given.

## Items

| Item | Implemented | Tested | Run on GitHub |
| --- | --- | --- | --- |
| Architecture map with evidence (docs/SCALE.md section 1) | yes | - | - |
| Production measurements, read only: database 125.5 MB of 500 (25.1%), `jobs` 14,086 rows for 2 people, file store 0.5 MB | - | - | storage.yml `mode=report` on fc/scale, run 46549675906 (counts and sizes only; nothing changed) |
| Job lengths of today's workflows (sweep 30-47 min a person, measure 237 s, tailor 203 s, discover 301 s, quick 396 s, apply round 9 jobs / 64 job-min) | - | - | read from production runs of 1 Dec (REST, no dispatch) |
| `partition.mjs`: stable FNV-1a part by person id; the owner in part 0; lane splitting | yes | unit (stable, disjoint, complete, even, invalid specs) | through e2e scenario `partition` (runs 46551678791, 46552691400) |
| `forusers.mjs`: approved members a page at a time (a 101st person was never reached) | yes, on | unit (250 read in 3 pages; 30 in the one read as before) | - |
| `forusers.mjs` FORUSERS_SHARD | yes, off | unit, scenario `partition` | scenario runs 46551678791 and 46552691400 |
| apply.yml SCALE_SHARDS (lanes split `lane#i/n` in the gate; the lane's step sets FORUSERS_SHARD) | yes, off (variable unset = 1) | YAML parse; `node partition.mjs lanes` | not dispatched (a real round applies for real) |
| `backpressure.mjs` + FORUSERS_BACKPRESSURE (runner time, database line, model pool) | yes, off | unit (each reason; missing signals never stop); scenario `backpressure` | scenario runs 46551678791 and 46552691400 |
| `fairshare.mjs` + FORUSERS_FAIR (least served first; at-cap not started; allot by least served, own cap, owner's 300) | yes, off | unit; SYNTHETIC benchmark (Jain 0.94 vs 0.51 at 1,000); scenario `fair-order` | bench run 46550352399; scenario runs 46551678791 and 46552691400 |
| `capacity.mjs` + FORUSERS_CAPACITY (number or auto; `capacity.mjs check <n>` for an approval step) | yes, off | unit | - |
| `loadtest/e2e/scale.mjs` (bench.mjs `scale:<sizes>`) at 30/100/500/1,000 | yes | SYNTHETIC: 0 sent twice, 0 over cap, 0 left in hand, 0 rows of another person, 1 request per employer at every size | e2e.yml runs 46550352399 and 46552691400 (the head of the branch: claims 574-925 a second, p95 9-11 ms, every safety check 0) |
| measure.yml: FORUSERS_CAPACITY / FORUSERS_BACKPRESSURE from variables; the job's start for backpressure | yes, off | YAML parse | not dispatched (measure writes to production) |
| watch.yml | unchanged (the clock keeps its own time and its `inputs[link]=true` hand-on) | YAML parse | - |
| Provider-independent model processing | already present (`provision.mjs`, `src/lib/provision.ts`) | - | - |

Final certification on GitHub: e2e.yml run 46552691400 at the branch's head
(c0a8662): the scale benchmark at 30/100/500/1,000 and the three scenarios
passed, as did the run's other steps with every switch off.

Merging with fc/int as it now stands: `unit.mjs` conflicts only where both
sides appended a block before the summary line; keep both blocks.

Unit checks: `node unit.mjs` all 842 passed on this machine (822 before this
work on the same machine, plus 20 new; fc/int's count of 843 is from a runner
with more of the optional tools installed).

## For the other agents

**X (apply.mjs), backpressure inside a turn.** forusers.mjs decides before
each person's turn. A turn already started stops only at its own
RUN_BUDGET_MIN. To stop claiming mid-turn when the database reaches its line,
the patch is, in apply.mjs's claim loop just before
`const claimed = await rpc("claim_next_job");` (about line 16972):

```js
// Backpressure (docs/SCALE.md): no more claims this turn once the database is past its line.
if (process.env.FORUSERS_BACKPRESSURE === "1" && !BACKPRESSURE.checked) {
  BACKPRESSURE.checked = true;
  const r = await rpc("storage_report").catch(() => null);
  const { decide, LIMITS } = await import("./backpressure.mjs");
  const d = decide({ dbBytes: r?.database_bytes }, LIMITS);
  if (!d.claim) BACKPRESSURE.stop = d.reasons.join("; ");
}
if (BACKPRESSURE.stop) { console.log(`backpressure: no more claims this turn; ${BACKPRESSURE.stop}`); break; }
```

with `const BACKPRESSURE = { checked: false, stop: "" };` at module level. It
only ever claims less; the cap, STOP, begin_submit and the fences are
untouched.

**Discovery (U, W).** The per-person sweep (sweep.yml) is the largest cost
that grows with people (232 job-minutes a person a day) and the first cadence
to slip (every ~5 h at 30 people instead of 4). Reading its employers once for
everyone, as quick.mjs does, takes the GitHub concurrency crossing from about
91 people to about 366.

**Whoever owns tailor.yml, discover.yml, quick.yml, sweep.yml.** For
FORUSERS_CAPACITY to hold everywhere, those workflows should carry
`FORUSERS_CAPACITY: ${{ vars.FORUSERS_CAPACITY || '' }}` too (they call
forusers.mjs `others()`; off while unset).

## Owner decisions (none activated)

Supabase Pro ($25 a month) near 39-48 people; more GitHub concurrency (a
self-hosted runner on the owner's own machine, or a paid plan / larger
runners) past ~90 people; Google verification of the Gmail scope (a paid
assessment) or the free Apps Script bridge past 100 mailboxes; a paid model
tier or people's own free keys for more model-written answers. Turning on
SCALE_SHARDS, FORUSERS_FAIR, FORUSERS_BACKPRESSURE, FORUSERS_CAPACITY.
