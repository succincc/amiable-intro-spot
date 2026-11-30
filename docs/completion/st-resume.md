# st-resume — Operation Recruiter Advantage (resume intelligence)

Branch `st/resume` from main 803b0ad. One row per task; numbers below are
production (read-only logs) or synthetic (fictional fixtures), kept apart.

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Open-source audit | licence, deps, security, privacy, perf; vendor only if clearly worth it | research only (nothing vendored) | section "Audit" |
| 2a | Structured master record | JSON Resume shape from resume + settings roles + confirmed quals; titles/dates exact; provenance per line | implemented, tested-synthetic, wired (read-back, free fallback) | `resumerecord.mjs` buildRecord; unit "resume record" |
| 2b | Job analysis, evidence, accomplishment library, caches | essential vs preferred; supported vs unsupported terms; library per record version; analysis per posting; arrangement per family+title+posting | implemented, tested-synthetic | analyzePosting, evidenceFor, accomplishments, smartTailor |
| 2c | Natural keyword alignment from the record only | only record-supported terms; once; visible; never hidden | implemented, tested-synthetic | smartTailor "Relevant to this role"; unit "smart tailoring" |
| 2d | Independent verification of the rendered file | pdfjs (pdftotext fallback) text of the FILE; every figure/credential/named skill/posting term vs record; roles and dates exact; contact; headings in order; roles in order; >=97% words back; no extra words | implemented, wired in apply.mjs attach path, tested-synthetic + 2 selftest fixtures | `resumeverify.mjs`; selftest "ashby: its own form" and "workday: six screens" print `resume read back (pdfjs): passes; sent: chosen` |
| 2e | Bounded repair, strongest validated, fallback, never block | <=2 repairs (remove claim lines only); own resume if none passes; never holds an application | implemented, wired, tested-synthetic | verifiedResume; unit "verified resume" |
| 2f | Scores (internal only) | coverage essential/preferred/all; Flesch; bullet length; never shown as an employer score | implemented | qualificationCoverage, readability |
| 2g | DOCX | only if a small free library is justified | not built (see "What remains") | — |
| 3 | Four modes | A original, B smart (free default), C connected (OFF), D premium (own key, caps, every/strongest); automatic free fallback | A/B wired; C built OFF; D built, off by default (needs migration + key + limit + prices) | `resumemode.mjs`, `src/lib/resumemode.functions.ts`, `src/lib/resumemode.ts`, migration 20261202140000 |
| 4 | OpenAI: Sign in with ChatGPT; own API key | read the three pages; disabled config; own-key path with sealed storage, usage, strict caps | SIWC: BLOCKED (pages unreachable); own key: built, off | section "OpenAI" |
| 5 | Free capacity | production share of model-unavailable fallbacks; less model use | measured (production); deterministic record path added | section "Production" |
| 6 | Recruiter visibility | opt-in, revocable, verified facts only | server-side builder only (recruiterProfile); publishing not built | section "What remains" |
| 7 | Conversion intelligence | per application: version, mode, provider/model, tokens, cost, coverage, extraction; cohorts by mode | implemented; reporter production-verified (verify.yml run 46525231803 on st/resume, success: the three new cohorts print on production, 245 + 9 applications all "not recorded (sent before resume records)", conclusion "none drawn") | unit "cohorts by resume", "conversion record" |
| 8 | Benchmark | fictional only; claims 0 | done (free versions); premium not run (no key authorised) | `resumebench.mjs`; section "Benchmark" |

Tests: `node unit.mjs` 773 passed (baseline 759); vitest
`src/lib/resumemode.test.ts` 4 passed, `src/lib/scope.test.ts` 6 passed;
`tsc --noEmit` clean; engine eslint clean; selftest 2 fixtures passed;
migration applied on a local copy (all migrations >= 20261129110000, then
20261202140000 twice — idempotent).

## Fixes found by the benchmark (all in production paths)

1. `tailor.mjs structureResume`: an employer line ending in "Co.", "Inc.",
   "Corp.", "LLC." etc. was read as a sentence, so its date group was not a
   role and the WHOLE role (title, employer, dates, bullets) was left off the
   standard layout, the arranged resume and the person's-own fallback.
   Fictional fixture: the current role (5 bullets) disappeared.
2. `apply.mjs resumeHtml`: section headings were letter-spaced (1.3pt); pdfjs
   reads them back as "S U M M A RY", so a pdfjs-based parser does not find
   the section. pdftotext (the existing read-back) did not show it. Now 0.
   Before: 2/10 originals failed the read-back (96% of words); after: 10/10.
3. `tailor.mjs strengthsFor`: a named skill counted as "said" by a bare
   5-letter prefix, so "completed" carried "compliance" into the headline
   and summary of an arranged resume. Now by stem (sourceCarries). Caught by
   the new independent read-back, not by the generator's own check.

## Benchmark (synthetic: 5 fictional people x 2 fictional postings, `node resumebench.mjs`)

Each version printed by the applier's own renderer and read back with pdfjs.
Coverage = of the posting's requirement terms the master record supports,
how many the file shows (this system's estimate, never an employer's score).

| version | unsupported claims (file) | essential shown | all supported shown | named quals (quality.mjs) | min words read back | passes read-back | Flesch | mean bullet words | gen ms | model calls / tokens / cost |
|---|---|---|---|---|---|---|---|---|---|---|
| original (A) | 0 | 35/35 | 48/49 | 14/17 | 100% | 10/10 | 48 | 11 | 0.1 | 0 / 0 / $0 |
| existing arrangement | 0 | 35/35 | 48/49 | 14/17 | 100% | 10/10 | 45 | 11 | 0.8 | 0 / 0 / $0 |
| enhanced free (B, record) | 0 | 35/35 | 49/49 | 14/17 | 100% | 10/10 | 44 | 11 | 2.7 | 0 / 0 / $0 |
| premium (D) | not run: no key authorised by the owner; nothing spent | | | | | | | | | |

False positives of the read-back on the page as the applier attaches it
(each version through `alignToPosting` + `tidyWriting`, which adds the
"CORE COMPETENCIES" line in the employer's words): 26 of 26 pass.

Before the three fixes (same fixtures, first pdfjs run): original 8/10
passed (96% words), the ops fixture's current role missing from original
and existing; enhanced had 1 unsupported claim ("compliance"). Honest
reading: on these fixtures the free record path adds little coverage over
the existing arrangement (+1 of 49); its value is that resumes already
under headings (2 of 5 fixtures; the existing arranger returns null for
them) are now arranged too, and every file is verified. The model-written
path (Gemini) was not benchmarked here (no key in this session).

## Production (read-only Actions logs, counts only)

Window: tailor.yml 25 runs 29 Nov 22:00 – 30 Nov 21:25 UTC; apply.yml 39
runs (205 job logs) 30 Nov 02:45 – 21:13 UTC.
- Written ahead (tailor.yml): 160 tried, 135 written, 17 refused at the
  allowance (10.6%, 95% 6.7–16.4%), 8 failed; 4 of 25 runs stopped on the
  allowance.
- At the applier ("standing" lines): 149 resumes — 94 already written ahead,
  32 written at the claim, 23 arranged without the model, 0 general. Arranged
  share 15.4% (95% 10.5–22.1%).
- Why arranged (29 log lines): 23 RATE_LIMIT (quota), 3 timeout, 2 unusable
  output, 1 too little survived the check. Quota is the dominant cause.
- Existing read-back: PDFs read back 112/112 (pdftotext); 8 sent as the
  person's own because it named more requirements; 0 because of a claim.
Reduction in model use from this branch: the arranged path no longer
depends on the date-line layout (record path), arrangements are cached per
record/family/title/posting, and analysis is per posting. Not yet measured
in production.

## Audit (research only; cloned shallow into an isolated directory; nothing installed into the repo)

| Repo | Licence | Stack / deps | What is worth taking | Decision |
|---|---|---|---|---|
| srbhr/Resume-Matcher | Apache-2.0 | Python FastAPI, litellm, markitdown, pdfminer, Playwright; Next.js | `validate_master_alignment` (fabricated skill/cert/company violations) and keyword placement only with explicit "I have this" attestation — the same principle as ours (record-only terms, confirmed quals) | reference only (Python, heavy deps) |
| VeriWorkly/ats-engine | MIT | TS, deps libphonenumber-js, zod; browser/edge safe | published deterministic rubric incl. integrity deductions (hidden text, prompt injection, keyword stuffing, homoglyphs, invisible chars), role completeness, contact position | best candidate to vendor later as an extra check (MIT, 2 deps); not vendored now — our read-back covers hidden/extra text, roles, contact; owner decision |
| artbyjazi/simply-apply | AGPL-3.0 | Python backend + frontend | guardrail.check(base, tailored) — structured no-fabrication check, fallback on fabrication | reference only — AGPL is not compatible with vendoring into this service |
| jsonresume/jsonresume.org | MIT | pnpm monorepo (ats, ats-validator, converters…) | the JSON Resume schema itself | adopted as the master record's shape (our extensions `x_dates`, `x_source`, `x_original`) |
| ki11e6/resume-jd-tailor | MIT | Python google-adk, litellm, pypdf | multi-agent JD→tailor pipeline; eval harness idea | reference only |

Privacy: no data was sent to any of them; none of their code was run.
GitHub API access to these repos is not enabled for this session; they were
read through a shallow public clone.

## OpenAI

- developers.openai.com/siwc, /siwc/quickstart, /siwc/request-client-id:
  NOT READ — the host does not resolve from this session (WebFetch
  ENOTFOUND; curl 000; platform.openai.com the same). Eligibility of a
  hosted, approved-user service for "Sign in with ChatGPT" subscription
  sharing, its OAuth flow, Responses API access, refresh/revocation and
  usage controls are therefore UNDETERMINED here; no claim is made, and no
  ChatGPT Pro API-credit benefit is asserted.
- Built behind a disabled configuration: mode C (`connected`) always falls
  back to B with "a connected subscription is not enabled for this service";
  `connectedAvailable: false` in resumeModeStatus. No cookies, no
  chatgpt.com automation, no Codex credentials.
- Own API key (mode D), built and off by default: key sealed in
  `user_keys.openai_key` (sealed.ts), validated by listing models (spends
  nothing); Responses API call with `store: false`; prices per million
  tokens entered by the person/owner (no prices → nothing spent, because a
  cap cannot be enforced); monthly cap <= $500 checked before EVERY call
  against the `resume_usage` ledger (ledger unreadable → nothing spent);
  every call recorded; "every job" or "strongest only" (score >= bar + 1);
  the output held to the same checkAgainstSource and read-back as the free
  writer. `PREMIUM_RESUMES=off` turns it off for the whole runner. The
  person's identifiers (name, email, phone, links) are replaced by
  placeholders before the prompt leaves (deident.mjs), on their own key
  too, and put back locally (unit-tested: none of them in the request).

## What remains / owner steps

1. Apply migration `20261202140000_resume_modes.sql` (after integration).
   Engine works without it (features detected; premium stays off).
2. To decide C: allow developers.openai.com for a session (or read the three
   pages), confirm whether a hosted multi-person service is eligible, request
   a client id if so. Until then C stays off.
3. To try D: the person saves their own key, model, prices and a limit in
   the panel (Lovable prompt below); the coordinator runs one hand-started
   rehearsal and checks `resume_usage` and the run's `resume read back` lines.
4. Recruiter visibility: only `recruiterProfile()` (opt-in, verified facts,
   no contact/employers unless chosen). Not built: storage of the opt-in,
   a public page, revocation, search-engine exposure. No outreach.
5. DOCX: not built. No small free library is in the repo; the PDF path is
   verified end to end; adding one is an owner decision once a portal is
   seen to require Word files.
6. Not done: `SEALED_COLUMNS` does not list `user_keys.openai_key` (seal-all
   would query a column production does not have before the migration); add
   it after the migration is applied. Member purge (memberpurge.server.ts,
   another agent's area) should also delete `resume_usage` rows.
7. Production verification after integration: in an apply run's log, the
   lines `resume read back (pdfjs|pdftotext): …` per application and the
   summary `resume read-back (resumeverify.mjs): N passed, …`; in the run's
   detail, `resumes` and `resume_check`; `node forusers.mjs cohorts.mjs`
   prints the three new cohorts (too few to tell for weeks).

## Lovable prompt

In Settings, add a "Resumes" card (do not change any other card). It calls
the server functions in `src/lib/resumemode.functions.ts`:
`resumeModeStatus()` on load; `saveResumeMode({ mode, scope, capUsd, model,
priceIn, priceOut })`; `saveOpenAiKey({ key })`; `clearOpenAiKey()`.
Show four choices as a radio group: "A — My own resume, unchanged"
(original), "B — Smart Tailoring (free, recommended)" (smart, default),
"C — Advanced AI with a connected subscription" (connected; disabled with
the note "Not available yet" when `connectedAvailable` is false), "D —
Maximum Performance with my own OpenAI API key" (premium). Only when D is
selected show: a password field for the key with Save/Remove (show "Key
saved" when `keySaved`, never the key), a text field "Model", two number
fields "Price per million input tokens ($)" and "Price per million output
tokens ($)", a number field "Monthly limit ($, 0–500)", and a choice "Every
job" / "Only my strongest opportunities". Show "This month: $X over N
calls" from `spentThisMonthUsd` and `callsThisMonth`. Under D, one line:
"You pay OpenAI directly. Nothing is spent until a key, prices and a limit
above $0 are saved; when the limit is reached Smart Tailoring is used." On
save, show the function's `message` when `ok` is false.
