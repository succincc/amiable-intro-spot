# Portability: design (Workstream 18)

How tied the system is to each platform it runs on, what already makes a
move possible, and how each piece would move to another free host if one
had to. A design, not a plan to move: nothing here is built or decided.
Written 1 Dec 2026 from the repository.

## The platforms, and what each is used for

| Platform | Used for | How the code reaches it | Lock-in |
|---|---|---|---|
| **Supabase** (via Lovable Cloud) | Postgres 16; sign-in (GoTrue); the data API (PostgREST); a storage bucket (archive files, resumes) | engine: plain HTTP to `$SUPABASE_URL/rest/v1`, `/auth/v1`, `/storage/v1` with the anonymous key and a person's session; panel: `@supabase/supabase-js` in 11 server files (`from` ×243, `auth` ×14, `rpc` ×2, `storage` ×1) | **low for the data**: the database is ordinary Postgres and the API is PostgREST, both open source; **medium for sign-in** (`auth.uid()` in every row-level policy, GoTrue's token shape) |
| **GitHub Actions** | every engine job (65 jobs in 52 workflows): runners, the clock chain (watch.yml), caches, secrets, the run record the breaker and reports read | `.github/workflows`, `gh api` / REST for the clock, the breaker (health records as annotations), reports | **high in the wiring, low in the work**: every job is `node <script>.mjs` with environment variables; the scheduling and state hand-off are GitHub-specific |
| **Lovable** | hosts the panel (TanStack Start), its server functions and public routes (the clock route, mail sync) | git push to the connected branch; Lovable builds and serves | **medium**: a standard Vite / TanStack Start app; the hosting and the environment (keys) are Lovable's |
| **Free model providers** | answers, resumes, classification (Gemini, Groq, OpenRouter, Mistral, Cloudflare Workers AI) | HTTPS with keys; `answers.mjs` fails over between them | **none**: already several, interchangeable, and the engine works without any (local keyword scorer, questions left for the person) |
| **Gmail API** | each person's mailbox, by their own OAuth | `src/lib/gmail.server.ts` | **per person**: any mailbox with an API could be added beside it |

## What already makes a move possible

1. **The isolated stack is a second host, proved every night.** e2e and
   loadtest run the real engine against plain Postgres 16 in a container,
   the open-source PostgREST binary (pinned, hash-checked: `fetchpin.mjs`),
   and a stand-in sign-in that mints the same token shape
   (`loadtest/e2e/stack.mjs`, `gateway.mjs`). Whole rounds, the outage
   scenario and backup-restore pass there. Moving the database is the same
   as moving to that stack with a real sign-in service.
2. **The schema is in git and rebuilds in seconds** (docs/DR.md: 31
   migrations over the production structure in 2.3 s), with `rebuild.yml`
   keeping the baseline equal to production.
3. **The engine has one seam per service:** `SUPABASE_URL` /
   `SUPABASE_ANON_KEY` for the database and sign-in, `APP_URL` for the
   panel, a key per model provider. No script names a host it cannot be
   given.
4. **Isolation lives in the database,** not in the host: row-level security
   on all 46 tables, `app_uid()`, `is_active_member()`, SECURITY DEFINER
   functions with `search_path = ''`. It moves with a dump (docs/DR.md:
   policies and grants identical after restore, isolation verified through
   PostgREST on the restored copy).

## The tie that matters most: GitHub Actions as the scheduler

GitHub's own schedule is unreliable here (health.yml's cron never fired;
15 scheduled runs repo-wide in 29 hours: docs/CI-AUDIT.md), which is why
watch.yml keeps time by re-dispatching itself every 25 minutes. Everything
time-driven depends on that chain and on GitHub's REST API (the breaker's
state in run titles, health records in annotations, the clock's job list
read from run history).

**To make the clock portable**, separate *what is due* from *who starts
it*:

- `watch.yml`'s list (`jobs_list`) and the breaker (`breaker.mjs`,
  `restore.mjs`) are already pure decisions over (last run, now, health).
  Move the list into a module (`clocklist.mjs`) and give the breaker a state
  store interface: GitHub run titles today, a one-row table or a file
  tomorrow.
- Starting a job is then one function: `gh workflow run` today; on another
  host, a process spawn (`node forusers.mjs <script>`), a container job, or
  the panel's clock route.
- The work itself needs nothing GitHub-specific: Node 20/22, Playwright
  1.63.0 with Chromium, and the environment variables each workflow sets.

## Moving each piece (if it were ever needed)

| Piece | To | Steps | Effort | Risk |
|---|---|---|---|---|
| Database + data API | any Postgres 16 with PostgREST (self-hosted free, or another free Postgres host) | dump (owner) → restore → PostgREST in front → point `SUPABASE_URL` | small | the free host's limits; sign-in (below) |
| Sign-in | another GoTrue, or any issuer of the same JWT shape (`sub`, `role`) | keep `auth.uid()` reading `request.jwt.claim.sub`; move users and password hashes | medium | every person signs in again if hashes cannot move |
| Storage bucket | any S3-compatible free storage | archive files and resumes copied; `archive.mjs` / resume paths behind one base URL | small | none known |
| Engine jobs | another CI with scheduled or long-running jobs, or one small always-on machine | the clock list + breaker state store (above); workflows become a job table | medium | the free runner minutes and the browser's needs |
| Panel | any host for a Vite / TanStack Start app | build and serve; environment keys moved | medium (Lovable owns the interface) | the owner's editing workflow in Lovable |
| Model providers | any | a key | none | none |

## What not to do

- Do not add a second production database or a second free project to
  spread load: the rules forbid extra free projects to dodge quotas.
- Do not move secrets or rows through GitHub (public): a move goes from the
  owner's machine or between the two providers directly.
- Do not change hosts piecemeal under load: the breaker and staged recovery
  assume one database.

## Next steps that pay off without any move

1. `clocklist.mjs`: the clock's list as data, read by watch.yml (removes
   the list's duplication between watch.yml and maintenance.mjs).
2. A breaker state store interface with the GitHub implementation only.
3. The DR recommendations (docs/DR.md): a copy of the rows the owner
   controls is the precondition for any move.
