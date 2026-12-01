# Integration certification

`certify.mjs` writes the record of a candidate release and decides whether
the word "certified" may be used for it. It reads git and the GitHub REST
API only. It is run by whoever integrates (the coordinator), on the exact
commit that would ship.

```
git fetch origin '+refs/heads/*:refs/remotes/origin/*'
node certify.mjs origin/fc/relc2 --out /tmp/relc2-cert.md
node certify.mjs origin/fc/relc2 --accept-not-run "Certification scenarios" --out /tmp/relc2-cert.md
```

Exit 0 and **CERTIFIED** only when all of these hold. Otherwise exit 1 and
**NOT certified**, with each reason listed.

1. `checks`, `e2e` and `loadtest` each have a completed run for this exact
   commit. A run on an earlier commit of the branch does not count: a
   merge after it can change the result (fc/int2 on 1 Dec: e2e and loadtest
   passed at 25c0d75, checks failed there on a merge interaction).
2. Every job of those runs succeeded. Failed, cancelled, timed-out and
   skipped jobs all refuse.
3. Every skipped step is either named with `--accept-not-run "<part of its
   name>"`, and then listed in the record as accepted, or it refuses. This
   is how optional e2e parts (scenarios, benchmarks) are declared as not
   part of this certification, in writing. A skipped step is never counted
   as passed.
4. checks' `applier-node22` job ran and its log shows Node stripping
   TypeScript, `unit: all N passed.`, and no "TypeScript blocks not run".
   The Node 20 job skips the blocks that import the panel's `.ts` files;
   they count only when this job ran them (`UNIT_REQUIRE_TS=1` also fails
   that job by itself if one could not run).
5. No added migration sorts before the base's newest migration.

## What the record holds

- **Branch set**: every remote branch whose tip is inside the candidate and
  not inside the base, and the merges on the candidate's first-parent line
  since the merge base.
- **Merge base** with the base (default `origin/main`).
- **Migrations** the candidate adds, in the order they apply, each with the
  objects it creates and any dependency on an object an earlier added
  migration creates (those must be published together and in that order),
  and the base's newest migration.
- **Runtimes**: Node per job of each suite (from the workflow files at the
  candidate), and the Playwright, PostgREST and Postgres pins.
- **Suites**: run id, each job, its Node, its conclusion.

## First use (1 Dec 2026, about 05:00 UTC)

`node certify.mjs origin/fc/relc` (66cb371): NOT certified. checks passed
on Node 20 only (the commit predates the Node 22 job), and e2e and loadtest
have no run on 66cb371 itself (they ran on earlier commits of the branch).
That is the gap this script closes: from now on such a release is called
"tested on earlier commits", not "certified".
