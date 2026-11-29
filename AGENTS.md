<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Architecture
- Workspace reset uses fixed user-scoped SQL after owner and target checks; elevated reset access must never execute assembled commands.
- Gmail Settings reads an authenticated metadata-only server function; refresh and access tokens never enter page responses or query caches.
- Dashboard questionnaire UI reads and saves through the existing authenticated questionnaire functions; only user edits initialize answer drafts, so profile facts never silently become selected answers.
- Large-employer imports run sequential authenticated batches from Settings, with database-backed progress and resumable pending rows, to avoid one unbounded server request.
- Employer retry passes use a fixed checked-at cutoff and wait for server completion, so unresolved employers are checked once per pass rather than endlessly retried.
- Discovery and scoring run as TanStack server functions (`src/lib/*.server.ts` via `engine.functions.ts`), not Supabase Edge Functions — keeps everything on one backend with no extra deploy step.
- Scoring uses Gemini only when `GEMINI_API_KEY` is set, otherwise a free local keyword scorer — the user requires zero cost.
- Applying happens only in the Chrome extension (`extension/`, packaged to `public/applypilot-extension.zip`); it signs in with the panel's email/password because RLS allows `authenticated` only. Re-zip after editing it.
- Cloud applying runs in GitHub Actions (`apply.mjs` + `.github/workflows/apply.yml`), triggered by `runApplier` via GITHUB_TOKEN/GITHUB_REPO; it signs in with the panel email/password from repo secrets because no service key exists on Lovable Cloud.
- LinkedIn, Indeed, ZipRecruiter and Monster are never signed in to, read or applied on: none permits a program to apply for a person (`docs/BOARDS.md`). A board posting goes to the employer's own application where its address is on record or the employer's feed has the same role (`boardroute.mjs`, `boardpass.mjs`), otherwise to the person's apply-yourself list; the old board automation (`major-boards*.mjs`) is retired and unreachable, pending removal.
- Pages the engine's own filler cannot read (no form, no button it knows, boxes named only by machine names) go to a fall-back reader, `agent.mjs`, off unless the repository variable `AGENT_FALLBACK` is `1`. Values come only from the answer stack; its model only chooses from a fixed action schema checked in code (contact-fact keys, element numbers), navigation is held to the employer's and its hiring system's domains, and its one final press goes through `begin_submit` (`docs/AGENTS-ARCH.md`, `docs/AGENT-EVAL.md`).
- LinkedIn, Indeed, and ZipRecruiter integrations live in `major-boards-selectors.mjs`, `major-boards-engine.mjs`, and `major-boards.mjs` (wired into `apply.mjs`, `watch.yml`, `apply.yml`, Settings, and Chrome extension cookie sync) so they reuse existing per-user `site_accounts` RLS, zero-cost AI/answer pipelines, and direct employer ATS delegation.

## Who owns what
The owner sets direction. Lovable hosts the app and owns the interface. The engine is built and kept by the engineer working from the repository. Each side leaves the other's files as they are, and asks the owner where a change needs both.

**Interface (Lovable):** `src/routes/**` pages and layout, `src/components/**`, styles, copy, navigation.

**Engine (do not rewrite from the editor):**
- every `*.mjs` at the repository root, and `.github/workflows/**`
- `extension/**` and `public/applypilot-extension.zip` (built from it)
- `src/lib/*.server.ts`, `src/lib/engine.functions.ts`, `src/routes/api/public/**`
- `supabase/migrations/**` — a new table or column the interface needs is added in a new migration, never by editing an old one

**What the interface can rely on:** the `jobs` table's `status` (`new`, `review`, `queued`, `applying`, `applied`, `needs_help`, `interview`, `offer`, `rejected`, `skipped`, `failed`), `help_reason`, `skip_reason`, `last_error`, `ats`, `score`, `distance_miles`, `applied_at`; `runs` for discovery and scoring rounds; `email_sync` for the mailbox; `profile`, `search_config`, `answers`, `user_keys` for settings. Every person-owned table is scoped by `user_id` under row-level security; a page reads only its own person's rows.

**`help_reason` values a page may show:** `captcha` (the portal asks for a human check), `login` (the portal takes applications only signed in), `incomplete` (a required question has no answer on file), `email_verification`, `assessment`, `unconfirmed` (sent, no confirmation seen), `error`, `no_form`, `dry_run`, `private_detail`; `interrupted` (the run working on it stopped before it finished — whether the application was sent is not known, so it is shown to the person and never sent again from here). `apply_yourself`: found on a job board that takes the application only on its own site; the person applies there themselves, with `board_routes.handoff` (migration 20261130110000) holding the link to open, the resume kind and the answers they verified. `submitting` appears only while `status` is `applying`: the final Submit is being pressed (written just before the press, so a run that stops there leaves the posting `unconfirmed`, never `queued`).

**Submit pressed:** `jobs.submitted_at` (migration 20261129090000) is when the final Submit was pressed, written just before the press. A posting with it set is never claimed or put back in the queue by the engine or the database; to send one again on purpose, the same update clears it.

**Automatic replies:** six low-risk kinds (`src/lib/replykind.ts`: acknowledge, scheduling, verified_facts, interview_details, follow_up, offer_details), each the person's own switch in `reply_switches` (migration 20261129160000), all off by default and effective only while `profile.autopilot` and `profile.auto_reply` are on. Read and changed only through `getCommunication` / `setCommunication` (`src/lib/communication.functions.ts`), which also return what each kind will and will never do. `emails.reply_kind` says which kind a reply was written as and `emails.reply_plan` what it rested on (never text); a reply written by a model is always a draft for the person.

**Held sends:** `jobs.send_hold` (migration 20261129171000) is `uncertain` where whether the application reached the employer is not known (sent and unconfirmed, interrupted, or a note that says the page left the form after Submit). A held posting, or one whose `help_reason` is `unconfirmed` or `interrupted`, is never claimed, pressed or moved back to the queue by any update; a page offers a posting again only through `reconsiderPosting` (`src/lib/reconsider.functions.ts`), which warns first where it may already be with the employer and requires the person's explicit confirmation.

**Default facts:** a profile fact still at its column's default and never confirmed by the person is not sent on forms (`factgate.mjs`, `docs/DEFAULTS.md`); the onboarding review (`src/lib/review.functions.ts`) asks it once and its confirmation sends back the postings that waited on it.

**Default journey:** `src/lib/journey.functions.ts`: `getJourney` (six onboarding steps and START's preconditions, each with why), `setAutopilotRunning({ on })` (the one START/STOP; START refused until every precondition is met), `getActivity({ days })` (sent and confirmed by ApplyNow, what the person sent themselves apart in `byYou`, booked interviews, and what needs the person), `recordHandledMyself({ jobId, outcome })` (a posting waiting on a human check, a sign-in, or the Apply-yourself list of job-board postings, applied to by the person in their own browser, on any device). Own session only. The interface brief: `docs/UI-OVERHAUL.md` (held to the code by `src/lib/sync-scripts.test.ts`); what the current interface was built from: `docs/UI-PLAN.md`.

**Who sent an application:** `jobs.apply_mode`, copied by the database into the posting's "sent" event (`job_events.detail`). `by_hand`: the person themselves ("I applied", or a job board's own receipt). `found_applied`: the employer's page said one was already there (the applier sent nothing that round). `assisted`: the optional extension's by-hand list, the person at the human check. Empty: the engine, with nobody at the keyboard. Nothing marked `by_hand` or `found_applied` is ever shown or counted as sent by ApplyNow: the feed says "Applied by you", and every report asks `reporting.mjs` (`sentBy`, `ours`, `autonomous`). A `by_hand` posting carries `submitted_at`, so it is never claimed, pressed or requeued. Migration 20261130170000 leaves `by_hand` out of the day's cap (`applications_today`, `claim_next_job`, `begin_submit`); until it is applied a by-hand application still counts against it.

**Without the extension:** ordinary autopilot needs no device online (`docs/EXTENSION-FREE.md`: the whole lifecycle stage by stage, generated from `LIFECYCLE` in `autonomy.mjs`, which checks every mechanism exists, is timer-started and waits on no extension); the extension is an optional shortcut for the person's own human checks. `loadtest/e2e/noextension.mjs` runs a whole round with no extension heartbeat; `node autonomy.mjs live` and `node forusers.mjs autonomy.mjs person` read production's own record.

**Release marker:** `public/version.json` (written by `release.mjs` from `.github/workflows/release.yml` on every push to main) fingerprints the panel's sources; `panelcheck.mjs` compares the live `/version.json` with main's. `uiwiring.mjs` and `schemacheck.mjs` fail on a page or server query naming something that is not there: a table, a column (a function taking the table's row, such as `full_description(jobs)`, is a computed column), a database function, an embedded table no foreign key reaches, a server function, a page or a route. The structure they check against is the production baseline with the migrations replayed over it.
**Assessments:** `assessments` (migrations 20261128050000, 20261128060000, 20261130130000) is one record per assessment, from an invitation (`source` email) or an application stopped at the employer's own assessment step (`source` portal). The assessment agent (`src/lib/assessagent.ts`, `assessagent.server.ts`, once an hour after the mailbox) sets `provider_key`, `test_kind` (screening_questionnaire, skills_test, cognitive, personality, video_interview, coding, work_sample, written_questions, unknown), `ai_stance` and `delegation` from the employer's written words with `permission_evidence` (where each was read, a hash, the words: the person's own), `executor` (`person` by default; `form_engine` only for a factual screening questionnaire, sent through the application engine and its gates; `agent` refused by the database without both permissions, and never set while no test-taking agent exists) with `executor_reason`, and a preparation `brief`. Completion is `completed_by` (employer_email, provider_email, provider_page, form_engine, with `submission` times for the last); `resumed_at` is when the application waiting on it went back to the queue (never one pressed or held). Read through `listAssessments` (`src/lib/assessments.functions.ts`).
**Candidate knowledge:** what the record knows about the person (`knowledge.mjs`: verified, derived with its evidence, employer-specific, unknown) is asked first by the applier; `knowledgeAnswer(question, options, context)` is its one entry point for any caller. The person's own summary is read only through `getKnowledge` (`src/lib/knowledge.functions.ts`, table `candidate_knowledge`, migration 20261130140000); a fact several waiting wordings come down to is one item of the onboarding review (key `k:...`), saved with `saveReview` like any other.

**Publishing:** a migration is applied only when the owner's publish request names it.

## This repository is public
Its files, and the log of every run, can be read by anybody.

- Nothing that says who the owner is or where they live goes in a file: no town in a comment or an example list, no list of employers near somebody. Places a script needs come from the person's own profile at run time.
- Every script that prints imports `quiet.mjs`, and `forusers.mjs` starts each job with it already in place. What is printed is reduced to words this program's own source uses; anything else — a name, an employer, a town, a code, a key — is struck out before it is written. A value that must never be printed is handed to `secret()`.
- A workflow never prints an answer from outside as it came (`cat` or `head` of a response file): it is piped through `safe`, which is `node quiet.mjs`.
- `unit.mjs` fails the build when a script or a workflow goes round any of this, and its checks try to leak a made-up person by every way of printing.
- The database answers a thousand rows at most per request, whatever `limit` asks for: a list that can be longer is read with `allRows()` from `pages.mjs`.
