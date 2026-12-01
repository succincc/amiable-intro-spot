# fc-resume3 — Operation Recruiter Advantage, part 3 (in-house-first tailoring, Workstream 6)

Branch `fc/resume3` (from fc/int2 44a1bf3; merged origin/fc/int2 ccb7f2a and origin/main cf45230).
One migration: `20261204130000_resume_submissions.sql`. Every number below is SYNTHETIC (fictional
people, employers and postings: `resumebench.mjs`, `resumebench2.mjs`, `resumefixtures3.mjs`) unless it
says production. Nothing here is proven in production.

| # | Requirement | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Independent comparison, current path vs in-house first | same fictional resumes x postings; independent checker: term coverage, readability, ATS read-back of the printed PDF, sentence-level factual validation against the record, length/layout | built, tested-isolated; **model-written production arm NOT run** (no shared-model key in this session; spending the shared allowance needs a slot) | `resumecompare.mjs`, `resumejudge.mjs` (shares no code with any writer); table below |
| 2 | Decision rule stated before the run | accuracy at least as good (unsupported units, postings with one, production read-back claims), composite quality within 2 points, essential coverage within 3 points, no fewer clean read-backs or layout passes | PASS against the production path as it can be run here (its model-unavailable fall-back); pending the live arm | `resumecompare.mjs DECISION/decide` |
| 3 | In-house first = Smart Tailoring (mode B) default, flag defaulting ON | `RESUME_INHOUSE_FIRST` unset/anything but `off` = on; `off` restores model-first and the old last look exactly | built, wired (apply.mjs ensureTailored, pretailor.mjs), tested-isolated | `inhousefirst.mjs inHouseFirstOn`; unit "resume comparison" |
| 4 | External AI only where it measurably improves (rule) | ask only when the in-house page shows < 90% of the record-supported essential requirements, < 50% of them in the top third, or breaks a layout/factual rule; use the model page only with 0 unsupported units, no fewer essential requirements, and >= 3 composite points higher | built, tested-isolated | `inhousefirst.mjs MODEL_RULE, modelWorth, modelBetter` |
| 5 | AI calls saved | measured | synthetic: 68 -> 7 resume model requests (-89.7%); production estimate below (not measured) | comparison replay run; tailor.yml logs |
| 6 | Modes A/B/C/D preserved | A own resume unchanged; B free default; C off; D own key, never spends without key + both prices + limit > $0 | unchanged and checked: A returns before any writer, D (premiumIfChosen) runs before in-house first, C still falls back to B (`connectedAvailable: false`) | `apply.mjs ensureTailored`, `resumemode.mjs`; unit "resume modes" (st-resume) |
| 7 | Factual accuracy of the last look | nothing on the page the record does not carry | **fix found by the judge**: the applier's own last look (`ats.mjs alignToPosting`) wrote posting terms the record only implies ("logistics" from "shipping", "Microsoft Excel" from "spreadsheets", "attention to detail" from "audit", "data analysis" from "report") into every version: 12 unsupported units on 9/68 pages (original 16 on 13). With in-house first on, the last look takes a posting term only in the page's own words (`namesTerm`) or as the person confirmed it: 0/68 | unit "resume strict terms"; table |
| 8 | Semantic qualification matching, verified accomplishment selection, job-specific summaries, recruiter readability | from the record only | built earlier (resumecraft v2, fc-resume2), re-measured here through the applier's last look | table: essential 205/207, top third 163/207, summaries distinct 65/68, readability 84.2 |
| 9 | Independent factual validation + PDF text-extraction verification | every unit held to the record; the printed PDF read back | built (judge + resumeverify read-back on pdfjs) | 0 claims by the production read-back in every arm; read back clean 67/68 (below) |
| 10 | ATS-compatible DOCX (zero cost, read back) | one column, no tables/text boxes/headers/images, real bullets, standard headings; read back before it goes | built, wired (only where a file box takes Word and refuses PDF), tested-isolated | `resumedocx.mjs` (node:zlib only: no package, so apply.mjs loads on the applier's runner, which installs only Playwright); 204/204 read back by unzipping AND by pandoc; LibreOffice opens it; selftest "ashby: a resume box that takes only Word files…" PASS |
| 11 | Exact submitted-resume version per application | file / version / hash per application; feature-detected migration | built, wired, tested-isolated (migration applied twice on a local copy; RLS negatives; through PostgREST) | `resumesubmit.mjs`, migration 20261204130000, `src/lib/resumesent.functions.ts resumeSent` |
| 12 | Resume quality + outcome analytics | counts only; never claim effects (4 interviews in 245) | built, report-only | `cohorts.mjs resumeQualityLines`, cohorts "resume file (as sent)", "resume model requests (as sent)"; unit "resume analytics" |
| 13 | OpenAI "Sign in with ChatGPT" / connected subscription | official docs; if approval is needed, owner steps + DISABLED integration; no cookies, no unofficial automation | research done (from official URLs as indexed by search; the hosts do not resolve from this session); approval required; mode C stays disabled | section "OpenAI" |
| 14 | Certification | unit, tsc, eslint, touched vitest, resume selftest fixtures, checks + e2e (with_migrations) + loadtest | see "Certification" | runs listed |

## Comparison (synthetic: 8 fictional people x 68 fictional postings; `RESUMECOMPARE_PANDOC=1 node resumecompare.mjs`)

Each version goes through the applier's own last look (alignToPosting, tidyWriting, the claim and
"own names more" swaps of apply.mjs), is printed by the applier's renderer (`renderResumePdf`), read
back with pdfjs, and judged by `resumejudge.mjs`. "production" here is what production sends when the
shared model gives nothing (its in-house fall-back, resumecraft v2) with today's last look; the
model-written production page is the live arm (slot request below).

| version | unsupported units (judge) | postings with one | claims (production read-back) | essential shown | essential in top third | preferred shown | readability | Flesch | PDF read back clean | layout ok | pages max | composite | distinct summaries | model requests | .docx read back (own / pandoc) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| original (A) | 16 | 13 | 0 | 199/207 (96.1%) | 107/207 (51.7%) | 31/50 | 86.5 | 52.1 | 68/68 | 62/68 | 1 | 88.0 | 8/68 | 0 | 68/68 / 68/68 |
| production today (fall-back) | 12 | 9 | 0 | 206/207 (99.5%) | 163/207 (78.7%) | 50/50 | 84.2 | 54.4 | 67/68 | 68/68 | 1 | 94.8 | 64/68 | 0 here (1 per posting live) | 68/68 / 68/68 |
| in-house first (B, this) | **0** | **0** | 0 | 205/207 (99.0%) | 163/207 (78.7%) | 50/50 | 84.2 | 54.4 | 67/68 | 68/68 | 1 | 94.7 | 65/68 | 0 (7 would ask) | 68/68 / 68/68 |

Paired: in-house first >= production on 67/68; below by more than 2 points on 1 (ops-06: "team
leadership" is no longer written in where the page itself does not say it; 4/5 essential instead of
5/5). The one PDF not read back clean in both arms (health-06) is pdfjs dropping the hyphen of
"ICD-10" and the phone number in Chrome's PDF (pdftotext reads them); a reader artifact, equal in both.

Replay with the model refusing every request (`RESUMECOMPARE_MODEL=replay`, empty cassette): production
68 requests, in-house first 7 (the rule asked on 7 postings: essential below 90% or top third below 50%).

## AI calls saved

- Synthetic: resume model requests 68 -> 7 per 68 postings (-89.7%).
- Production volume (public tailor.yml logs, 24 runs, 30 Nov 04:50 - 1 Dec 04:32 UTC): 175 resumes
  tried ahead of time, 144 written by the shared model, 24 refused at the allowance, 7 failed. At the
  synthetic ask rate (10.3%) about 18 of ~175 daily resume requests would remain: an ESTIMATE of ~155
  shared-model requests a day saved, plus the at-claim writes. Not measured in production; verify with
  the `resume in-house first (inhousefirst.mjs): …` and `standing: resumes this run …` lines after release.

## What remains (slot request) — the live model arm

The comparison's production column must carry the shared model's own pages before the owner's condition
is fully met. Requested dispatch (reads no database, sends nothing of any person; fictional pages only):

    gh api -X POST repos/succincc/amiable-intro-spot/actions/workflows/localai.yml/dispatches \
      -f ref=fc/resume3 -f 'inputs[resumecompare]=true'

One job (`resumecompare`), ~10-15 min, at most 80 shared-model requests (68 production + up to 7
in-house-first asks, one every 4 s), 0 database rows read or written. Pass: the printed `decision …`
line says PASS (and "the model wrote N/68"); fail: it names the exact criterion (more unsupported units,
quality below by more than 2, coverage below by more than 3, fewer clean read-backs or layout passes).
If it fails, set `RESUME_INHOUSE_FIRST=off` (or do not release this branch); nothing else changes.

## OpenAI (research only; mode C stays DISABLED)

developers.openai.com and help.openai.com do not resolve from this session (the hosts need allowing in
the session's network settings); what follows is from the official pages as indexed by web search
(developers.openai.com/siwc/quickstart, /siwc/token-sharing-open-source, /siwc/token-sharing-open-source/
models-and-inference, /cookbook/articles/sign-in-with-chatgpt, help.openai.com 20001410, 20001542,
20001626, developers.openai.com/api/docs/guides/chatgpt-api-credits):

- Sign in with ChatGPT for a commercial, hosted product is a limited trial for selected commercial
  partners; others request access through OpenAI's interest form (help center) or their OpenAI
  representative. A client id (`oaiapp_…`) and an exact registered callback URL per environment are
  required. ChatGPT plan usage ("token sharing") is open to open-source partners and selected private
  clients; it needs separate Responses API scopes the user authorises (identity sign-in alone grants no
  plan usage); requests go to the public Responses API with `store: false` and `stream: true`; plan
  eligibility and usage limits apply; the app gets no conversations, memories or API key.
- Separate benefit: ChatGPT Pro (100/200/500) and eligible Business seats can claim monthly API credits
  ($100/$200/$500 Pro; Business $20/$100 per seat, $500 cap) into an API organisation they own (Settings
  -> Billing, or API Platform Billing); Plus does not qualify; credits do not roll over.

Owner steps: (1) for mode C, submit OpenAI's Sign in with ChatGPT interest form as a commercial partner
and wait for a client id; nothing is built to call it until then (`connectedAvailable: false`). (2) The
route that works today without approval is mode D: if the owner holds Pro, claim the API credits into an
API organisation they own, create a key there, and save it in Settings -> Resumes with the model, both
prices and a monthly limit > $0 (the engine spends nothing without all four). No session cookies, no
chatgpt.com automation, no Codex credentials.

## Migration 20261204130000_resume_submissions (to publish with the owner's request)

One new table; RLS: read own rows; insert own rows only against one of the person's own jobs; no
update/delete for anyone but service_role; anon nothing. Indexes: unique (user_id, job_id, file_sha256)
(ON CONFLICT target), (user_id, at desc), (job_id). Tested on a local copy of the production structure
(cmp_tpl2 + every migration >= 20261129110000): applied twice (idempotent); member A inserts on own job
(ok), on member B's job (refused), as B (refused), update/delete (denied), B reads 0 of A's rows, anon
denied; through PostgREST: first insert recorded, same file again ignored, B's job refused, a missing
table detected once and not asked again that run. Engine works without it (feature-detected).

## Certification

- Local: `node unit.mjs` all 1046 passed (Node 22); `npx tsc --noEmit -p .` clean; engine eslint clean;
  vitest `src/lib/scope.test.ts`, `src/lib/resumemode.test.ts`, `src/lib/sync-scripts.test.ts` 38 passed;
  selftest "ashby: its own form" PASS, "workday: six screens" PASS, "ashby: a resume box that takes only
  Word files…" PASS (`the file box takes Word, not PDF: the resume as a .docx (read back: passes)`);
  `node uiwiring.mjs` 0 dangling; `node schemacheck.mjs` 0 errors.
- GitHub (fc/resume3, isolated stacks only):
  - checks.yml 46581421510 on c0bb06c: applier, fixtures (full selftest incl. the new docx fixture), window, panel: all success
    (the earlier run 46579591137 on 76ff7c9 failed only the panel's `scope.test.ts`: resume_submissions was not in OWN_TABLES; fixed in 3cfaa77).
  - e2e.yml with_migrations=true 46586276958 on 38a7e07 (final): success (also 46580642425 on 3cfaa77, second attempt after a
    PostgREST download error 618 on the first: success).
  - loadtest.yml 46583986843 on 38a7e07: success.
  - checks.yml 46591761994 on c86c9ab (final code; docs-only after it): applier, fixtures, window, panel: all success.
- Security review: the `security-review` skill could not run here (it looks for origin/HEAD in another directory);
  reviewed by hand: RLS (own rows; insert only against the person's own job; no update/delete; anon none), no resume
  text or hashes printed in any log, workflow inputs used only in `if:` (no script injection), the live comparison job
  holds model keys only in that step's environment and prints counts, the .docx reader only ever reads the engine's own
  buffer, `resumeSent` validates its id and reads under RLS.

## Lovable prompt (optional, after the migration is published)

In the application detail drawer (the one that opens from a row of the jobs list), add a small "Resume
sent" line under the status. Call `resumeSent({ jobId })` from `src/lib/resumesent.functions.ts` when the
drawer opens. If `recorded` is false, show nothing. Otherwise show: the last version's `fileKind` in
capitals (PDF / DOCX / OWN), "made in-house" when `mode` is "smart-inhouse", "written by AI" when
"smart-written", "your own resume" when "original" or `fileKind` is "own", and "read back: passed" when
`readBackOk` is true. Add a "View" button that opens a read-only, scrollable monospace panel with `text`
(hide the button when `text` is null). Do not change anything else.

## Extended (Workstreams 14 and 13): design only, nothing switched on

Reconciled with what exists (mx-outcome, st-resume): `cohorts.mjs` (last step of verify.yml) already
associates each sent application with its hiring system (platform), title family, industry, seniority,
posting age when applied, hour and weekday (timing), resume (mode, read-back, essential coverage, and
now the exact file kind and whether the shared model was asked), pay against the floor, score against
the bar, qualification match (alignment), applications to the same employer, and discovery source; per
cohort: sent, receipts, responses, rejections, interviews, offers, too young (< 14 d, < 30 d), and an
interview rate with a 95% Wilson interval only over >= 30 applications at least 14 days old, otherwise
"too few to tell". Nothing in it, or here, excludes, demotes or reorders a posting.

Workstream 14, what is left (not built tonight; primary objectives first):
- Answers per application: count, by provenance (user_entered / user_confirmed / standing / record /
  left for the person), as a cohort "answers from the person vs from the record"; needs the applier to
  put the counts (never the answers) in `runs.detail` beside `resumes`. No migration.
- Method: `jobs.apply_mode` (engine / assisted) as a cohort, `by_hand` and `found_applied` kept out as
  today (`reporting.mjs ours`).
- Mature comparable cohorts: compare two cohorts only when both have >= 30 applications at least 14 days
  old in the same weeks (same hiring systems mix reported beside them); otherwise print the counts and
  "too few to tell". With 4 interviews in 245, every cohort is "too few to tell" for weeks.
- Guard, written down for whoever builds on it: no statistic from these cohorts may skip, hold or
  down-rank a posting that meets the person's minimum qualifications and preferences; at most an
  owner-read report line.

Workstream 13 (continuous-improvement records), design:
- One record per change that claims an effect: what changed (commit, flag), the metric it should move
  (from the lists above), the before window and after window (dates), counts in each, and the reading
  ("too few to tell" until both windows mature). Storage, feature-detected and preferring no migration:
  a generated `docs/IMPROVEMENTS.md` table from a small `improvements.mjs` list kept in the repository
  (public: counts only), read back by `cohorts.mjs` to print the before/after counts for each open
  record. First records this branch would add: in-house-first default (metric: shared-model resume
  requests per application; read-back failures; essential coverage of sent resumes), strict last look
  (metric: claims found by the read-back; "own resume sent instead").
