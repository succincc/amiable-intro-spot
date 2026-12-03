# Deep scan of 6554374 (published 2026-12-03-5eb2064a7bb0): the two remaining Critical findings

`lov_finding_a7aca6933c199a1a` and `lov_finding_d085e77b3d6b51b9` describe one pathway: a member sets
`jobs.score` and `route_scored_job` queues the posting. **Both are stale.** They read superseded definitions of
`route_scored_job` and the jobs policies, not the BEFORE trigger `trg_zz_jobs_score_trusted` (migration
`20261211110000_scan_closure.sql`, #27) that refuses the write, nor the trusted-writer condition now in
`route_scored_job`. Lovable confirmed both are live in production on 3 Dec.

## Controlled regression (3 Dec 2026, ~00:55 UTC, isolated)

- Database: a fresh local copy of the production structure (`cmp_tpl2`) with every migration from
  `20261129110000` through `20261211110000` applied in file order (53 files; `urgent_notices_live` excluded, as in
  production). No production data, no network, no browser: nothing can reach an employer.
- People and postings: fictional only (`loadtest/scan-closure.test.sql` makes its own).
- Session: a member's own session exactly as the API presents it (`session authorization authenticator`, `role
  authenticated`, the member's id in `request.jwt.claims`).
- Result: `scan-closure.test.sql` passed (6 of 6 summary checks).

| Attempt (member's own session) | Result | Database's own refusal |
|---|---|---|
| score set on a posting waiting on its score | refused | `42501: a posting's score is given by the scorer only` |
| score raised on a posting set aside for its score | refused | same |
| score raised on a posting held for a yes | refused | same |
| rank set (the claim's order) | refused | same |
| score taken off (to be scored again) | refused | same |
| posting added already scored | refused | `42501: a posting is added unscored: the score is the scorer's` |

Legitimate paths, same run:
- the engine scores a posting: allowed;
- the panel's server scores a posting: allowed;
- the person adds a posting unscored: allowed;
- the person queues their own posting by hand: allowed.

Resulting state of the synthetic postings:
- The member-targeted posting is still `new` with no score: nothing was queued by the member's attempt.
- The engine-scored posting is `queued`, as before.

The same run also re-proved the retained mail and sent-state findings closed: 8 of 8 attempts refused, each with
its `42501` message.

## Dependency scan (same day)

`npm audit` on the resolved tree of `package.json` (lockfile generated in a scratch folder; the repository uses
`bun.lock`):
- production dependencies: 0 vulnerabilities;
- all dependencies: 4 moderate, all in the development tool chain (`drizzle-kit` → `@esbuild-kit/*` →
  `esbuild`: its development server may answer cross-site requests). Not shipped to the panel or the engine;
  no high or critical.

## Decision

The working protections are not rewritten to satisfy the outdated reading. The re-scan request asks the scanner to
read the `trg_zz_*` triggers and `ap_trusted_writer()` with the policies. Residual (documented): the owner's own
panel session is a trusted writer until the separate engine login is provisioned.
