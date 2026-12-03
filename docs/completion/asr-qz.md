# Operation Assurance: agent QZERO (answer intelligence, "Question Zero") tracker

Branch `asr/qz` (from main dcf488b). Times UTC, 3 Dec 2026. Built and tested in isolation unless a row says otherwise.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| Q1 | Data first: why each still-waiting item is open | the resolve pass prints, counts only: postings waiting by the hardest of 8 categories; item instances by category and by path id; the live applier's model reach (task 2's measure); up to 40 items with employer-masked, number/e-mail/URL-stripped wording, category, reason, path id | built, unit-tested; awaiting the production resolve event | `qzero.mjs`; `resolveall.mjs pass()` (one try/catch block, never fails the pass); `resolvePass` returns `plans`/`ctx` as non-enumerable fields (never kept); unit "qzero: ..." (4 checks) |

The categorization is a heuristic over the engine's own readers (legalguard, legaltopic, asklayer, answerpath leftKind,
a token-overlap test for an equivalent answer on file); it only classifies, never answers or releases.
