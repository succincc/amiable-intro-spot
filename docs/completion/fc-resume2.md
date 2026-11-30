# fc-resume2 — Elite resume intelligence, part 2 (in-house tailoring v2)

Branch `fc/resume2` from `st/integrate2` (main f78e4f8 + st/resume). No migration. All numbers SYNTHETIC
(5 fictional people of resumebench.mjs x 10 fictional postings in their family = 50; `node resumebench2.mjs`).

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | In-house tailoring v2 (`resumecraft.mjs craftResume`) | summary from verified facts (title held, years as the person states them, supported strengths, an accomplishment as written, degree when asked, target role); bullets by requirement lines (terms + concept map) greedy, essential first; skills by essentials, named only by the record's own words; headline from true titles; tense/filler only; one page; 0 unsupported claims | implemented, wired (apply.mjs model-unavailable path, before the arranger; `RESUME_CRAFT=off` returns to it), tested-synthetic | unit "resume craft" x5; bench below |
| 2 | Readability + pdfjs read-back of every variant | 1 page; read-back passes | tested-synthetic | 200 PDFs: all 1 page, 50/50 pass per version, 100% words back |
| 3 | Benchmark | claims 0; coverage; alignment; specificity; readability; fidelity; ms; model calls | done (free versions); model-written not run (no provider key here); premium not run (no owner-authorised key; nothing spent) | table below |
| 4 | Repositories | reference only unless clearly better | reference only, nothing vendored (E's audit stands; JSON Resume shape kept; Resume-Matcher's "attested terms only" rule = our byName rule) | — |
| 5 | Throughput | never delays an application | measured: 2.9-3.6 ms mean, 4.8-9 ms p95 per resume (shared CPU), cache hit 0-0.1 ms (record version + posting) | bench |
| 6 | OpenAI | SIWC disabled; own key off without authorisation + caps | unchanged from st-resume (connected mode falls back; premium needs key + prices + cap; PREMIUM_RESUMES=off) | resumemode.mjs |

Semantic alignment (defined in `resumecraft.mjs alignment`): of the posting's requirement lines the RECORD can meet
(by a supported term or an evidenced concept), how well the page shows each, weighted essential 3 / preferred 1.5 /
duty 1 and by position (top third 1.0, falling to 0.4 at the foot). Embedding-free, deterministic, explainable;
it shares the concept map with the generator, so the independent columns (ats.mjs terms in the top third,
quality.mjs named quals) are reported beside it.

Honest reading: content coverage cannot move much without adding facts (the original already shows 98% of the
record-supported essential terms); v2's gain is prominence and specificity: essential terms in the top third
78% -> 98% (pdfjs read-back), summary speaks to 4.7 requirement lines (original 2.5, existing 3.5), a distinct summary per posting
50/50 (existing 45/50, original 5/50), alignment 91.9 -> 99.6. Production effect unmeasured (2 interviews in
~245: too few to tell for weeks).

Deliberate strictness: a posting skill is listed only when the record names it (not by ats.mjs proof alone:
"Trained new hires" is not "Hiring").

| version (pdfjs read-back, 50 postings) | claims | ess. terms | named quals | pref. lines | alignment | ess. terms top third | summary lines | distinct summaries | pages | passes | Flesch | ms mean/p95 | model calls |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| original (A) | 0 | 63/64 | 55/68 | 61/61 | 91.9 | 50/64 (78%) | 2.5 | 5/50 | 1 | 50/50 | 48.2 | 0.1/0.1 | 0 |
| existing arranged | 0 | 63/64 | 55/68 | 61/61 | 93.8 | 59/64 (92%) | 3.5 | 45/50 | 1 | 50/50 | 45.5 | 1.6/4.5 | 0 |
| enhanced free (E, B) | 0 | 64/64 | 56/68 | 60/61 | 93.8 | 59/64 (92%) | 3.5 | 45/50 | 1 | 50/50 | 46.3 | 1.8/3.0 | 0 |
| v2 in-house (this) | 0 | 64/64 | 56/68 | 61/61 | 99.6 | 63/64 (98%) | 4.7 | 50/50 | 1 | 50/50 | 49.9 | 3.6/9.0 | 0 |

Tests: `node unit.mjs` 811 passed (5 new "resume craft" checks); engine eslint clean on touched files;
selftest "ashby: its own form" PASS (`resume read back (pdfjs): passes; sent: chosen`).

Production verification (after integration): in an apply run where the model is busy, lines
`resume: tailored in-house (resumecraft.mjs) for this posting without the model (...)` and the run's
`resume read-back (resumeverify.mjs): N passed, ...` summary; read-back failures should stay 0.
