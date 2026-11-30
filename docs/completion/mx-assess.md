# mx/assess — assessment execution lane (agent H)

Branch `mx/assess` from main 8f2b1e3. No migration (range 20261201180000–20261201184999 unused).
Lane is OFF by default (`ASSESS_LANE` unset = off); `.github/workflows/assess.yml` is dispatch-only.

| # | Task | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Provider × type research | per provider: what, AI/delegation terms, sign-in/proctoring, verdict | research from the code catalogue + production counts; provider pages NOT fetched (blocked) | WebFetch to hirevue.com, testgorilla.com, criteriacorp.com, candidatesupport.hackerrank.com, codility.com: `getaddrinfo ENOTFOUND` (session network allowlist); table below |
| 2 | Execution engine | outbound-held window; read type/requirements; decide; fill from verified facts (model only for written answers, de-identified); begin_submit; verify; record with evidence; resume; once; STOP; per person | implemented, tested-synthetic (pages + real PostgREST) | `assessexec.mjs` (rules), `assessrun.mjs` (lane + REST db); `assesstest.mjs` 25/25; `assesslane.e2e.mjs` 18/18 on local PostgREST 12 + production structure (cmp_tpl2 + migrations >= 20261129110000) |
| 3 | Synthetic fixtures | questionnaire sent; sensitive left; timed w/o permission (nothing typed); permitted completed; proctored, video, sign-in handed; resume path | tested-synthetic | `node assesstest.mjs` 25 passed: also STOP, off, rehearsal sends nothing, never twice, model sees no identifiers, unconfirmed held, off-site form not pressed, claimed elsewhere left, several-step form handed over, portal test unopened, a hand-off stops the queued job |
| 4 | OFF-by-default lane | env/input switch; bounded rehearsal from a workflow | implemented, not dispatched | `assess.yml` inputs mode=off/rehearse/on (default off), limit<=10, model=off/on; e2e.yml runs the fixtures |
| 5 | Real coverage | per provider/kind: executed / handed off / left, why | production-verified (counts) | `assesscover.mjs` in verify.yml; run 46502792827 (below) |
| 6 | Hand-off | link + deadline in the existing feed | existing assessments card (listAssessments: link, due_at, executor, executor_reason) — no UI change needed | lane writes executor=person + executor_reason; stops a handed-over questionnaire's queued job (status skipped) so the hourly pass keeps it the person's (form_stopped) |

Checks: `node unit.mjs` all 700 passed (lane block runs on Node >= 22.18; the Node 20 gate skips it, as the lane reads the panel's TypeScript); `npx vitest run src/lib/comms-reporters.test.ts src/lib/assessagent.test.ts` 24 passed; engine eslint clean on every changed .mjs.

## Production coverage (owner; verify runs 46502792827 on 26daea4 and 46502945296 on 28ff8ae, counts only)

| Provider / kind | Open | Lane outcome | Why |
|---|---|---|---|
| none known / unknown, from the portal ("Take Assessment" in Workday) | 9 | handed to the person, unopened | the test is inside the person's account on the employer's hiring system (`inside_their_account`); apply's trialpool shows the same 9 as `workday / an assessment` |
| Traitify / personality | 2 | handed to the person, unopened | measures the person (never anyone else's) |
| none known / screening questionnaire | 2 | executable: completed if every question on the page is a fact on file and verified, single page, no walls | `questionnaire`; the form engine's way sent 0 of them so far |
| **Total open** | **13** | **2 executable, 11 handed off, 0 left** | 0 tests of ability; 0 statements of permission in writing (AI/delegation `not stated/not stated` 17 of 17) |

Why the 2 questionnaires were never sent by the form engine (run 46502945296): their job rows (2 ids, 1 row read)
are `{"queued own":1}` — an employer's own site / unknown system, which every timed round holds unopened while
OWN_SITE_HOLD=1 (agent.mjs trialScope). The hand-started lane is the way they get done.

Other member: 0 assessments. Verify 46502792827 ended `failure` on an unrelated step (trialpool: `Sign-in failed 504` for person 2, while two verify runs were in flight); the coverage step succeeded for both people.

## Provider x assessment type (task 1)

Provider candidate pages could not be fetched from this session (DNS refused for every provider host tried:
hirevue.com, testgorilla.com, criteriacorp.com, candidatesupport.hackerrank.com, codility.com). The "terms" column is
the providers' publicly known candidate guidance, NOT re-read today; the verdict does not depend on it, because the
lane only completes a test where the employer or provider permits both AI help and delegation *in writing on the
invitation or the page*, and that writing is read and hashed per assessment.

| Provider | Types | Needs | Candidate terms (known, not fetched today) | Verdict in the lane |
|---|---|---|---|---|
| HireVue / Modern Hire | one-way video, game-based, coding, virtual job tryout | unique link, camera, often identity | answers must be the candidate's own | video/games: person always; coding: only with both permissions and no proctoring |
| Codility | coding | link; optional proctoring (webcam snapshots, tab monitoring), similarity check | solve tasks yourself, no outside help | only with both permissions in writing; proctored -> person |
| HackerRank | coding, MCQ | link or account; proctoring mode (webcam, tab/copy-paste), plagiarism/AI detection | no outside help unless the test enables its AI assistant (AI help is not delegation) | only with both; proctored -> person |
| SHL (Verify, OPQ, SJT) | timed cognitive, personality, SJT | link/account; re-test may be supervised | complete it yourself (honesty statement) | cognitive/SJT only with both; OPQ personality -> person |
| Criteria (CCAT, EPP, typing) | timed cognitive (15 min), personality, typing | link; some employers re-test proctored | take it yourself | only with both; EPP -> person |
| pymetrics / Harver | games; situational, multitasking, typing | link | the candidate's own play | games -> person; Harver SJT/typing only with both |
| Plum | survey + puzzles | link/account | the candidate's own | person (personality) |
| Wonderlic (WonScore) | cognitive + personality | link | take it yourself | cognitive only with both; personality -> person |
| TestGorilla | employer-chosen tests, custom/video answers | link; webcam snapshots, full-screen and copy-paste tracking | no outside help | only with both and no webcam; video -> person |
| eSkill, Mettl, Glider, iMocha, Xobin | skills/aptitude, often proctored | link; webcam frequently | no outside help | only with both and not proctored |
| Vervoe | work samples (written, video, file) | link; AI-answer detection | the candidate's own work | written only with both; video -> person |
| Traitify / Paradox (Olivia) | image personality; chat screening + scheduling | link; SMS code for chat | the candidate's own | person (the catalogue maps paradox.ai to Traitify: hand-off, unopened) |
| Indeed Assessments / Indeed screener questions | MCQ skills tests; employer questions in Indeed Apply | Indeed sign-in | — | never automated (board account rule) |
| Workday / Greenhouse / iCIMS native questionnaires | in-application questions; post-application tasks inside the candidate account | the application form; or the account | — | in-application: apply.mjs answers them as application questions; inside the account: person (`inside_their_account`, unopened) |
| Employer's own screening form (Google/Microsoft Forms, Typeform, Jotform, ATS email forms) | availability, shifts, pay, location, licences, years, education | a link | — | **executed**: verified facts only, sensitive/legal questions or any required unanswerable one -> the whole form is the person's |
| Background (Checkr, HireRight, Sterling...) / references (SkillSurvey, Crosschq...) | consent + identity; referees | link | — | person always |

Rule order in the lane (assessexec.mjs): unopened hand-off (portal account, provider test without both permissions on
record, the person's kinds) -> walls on the page (human check, sign-in, identity, video, proctoring/webcam: hand-off
even with permission) -> page says completed/expired -> kind (page words, provider, a form of nothing but fact
questions = questionnaire) -> questionnaire: facts / sensitive / missing -> test: executorFor(agentLive) + model.

## Wiring (task 4)

Off by default: `assess.yml` (dispatch only, no schedule), input `mode` default `off`. Bounded rehearsal (opens and
reads only what the rules allow opening, types and presses nothing, writes nothing):

    gh api -X POST repos/succincc/amiable-intro-spot/actions/workflows/assess.yml/dispatches -f ref=main -f "inputs[mode]=rehearse" -f "inputs[limit]=3"

Live, bounded (after the rehearsal reads right): `-f "inputs[mode]=on" -f "inputs[limit]=2"` (add `-f "inputs[model]=on"`
for written answers by the free model). Every send goes through begin_submit on the assessment's own job row (STOP,
daily cap, once), after outbound.mjs beforePress.
