# st-resume — Operation Recruiter Advantage (resume intelligence)

Branch `st/resume` from main 803b0ad. Tracker; updated at checkpoint and hand-back.

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 2a | Master record (JSON Resume shape) | built from resume + settings roles + confirmed quals; titles/dates exact; provenance | implemented, tested-synthetic | resumerecord.mjs; unit "resume record" |
| 2b | Independent PDF verification | pdfjs read-back; claims vs record; contact; headings; order; lost/extra text | implemented, wired (apply.mjs attach), tested-synthetic | resumeverify.mjs; unit "resume read-back" |
| 2c | Repair + strongest validated + fallback | bounded repair; own resume when none passes; never blocks | implemented, wired | unit "verified resume" |
| 3 | Modes A-D | A/B wired; C off; D off by default, strict cap | in progress | resumemode.mjs |
| 8 | Benchmark | fictional only | in progress | resumebench.mjs |
