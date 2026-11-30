# mx-provision: zero technical configuration (agent G)

No one is asked for a key. Every approved person (up to 30) goes through six onboarding steps: account, resume, email, preferences, confirm, START. The engine's shared free keys (Actions secrets) form one pool, and each active person gets a fair share of it. A person's optional key in Advanced Settings is used first, and only for that person. When the pool is spent, the engine carries on without a model.

| # | Task | Acceptance | Status | Tests / evidence |
|---|------|-----------|--------|------------------|
| 1 | Provider research | Official links, quota and data terms per provider | research only | The documentation hosts are unreachable from this sandbox (`ENOTFOUND ai.google.dev`, `openrouter.ai`, `console.groq.com`). The statements below come from the providers' documentation as known, with links, and were not re-fetched today. |
| 2 | Resource manager | Pool, fair share, health from real answers, cool-downs, automatic choice, cache, deterministic fallback, isolation | implemented, tested-synthetic | `provision.mjs`, wired at `answers.mjs` `gemini()` (the one boundary every engine model request passes), `ownkey.mjs` (`markOwn`), `apply.mjs` (`provisionRound` once a round), `forusers.mjs` (`AP_PEOPLE`). unit: 10 provision checks |
| 3 | START without a personal key | No `aikey` precondition for anyone; key optional | implemented, tested-synthetic | `journey.ts` `startPreconditions`, `journey.server.ts` (`mustHaveOwnKey: false`), `start.ts` (key step optional and done), `autonomy.mjs` lifecycle, docs. vitest: journey-server and start tests |
| 4 | De-identification at the model boundary | Identifiers become placeholders and are put back locally; sensitive values cut; sensitive questions never sent | implemented, tested-synthetic | `deident.mjs` (engine), `src/lib/deident.ts` (server copy; a parity test checks both give the same text); engine `gemini()`; server `callGemini`/`callSecond` wrappers; `personal` passed by `draftReply`, scoring and `pretailor`. unit: 4 deident checks + 4 boundary checks; vitest `deident.test.ts` |
| 5 | Owner visibility | Owner-only read; verify reporter with counts only | implemented, tested-synthetic; verify dispatched | `src/lib/provision.functions.ts` `provisionReport` (guarded by `is_app_owner` like `removeMember`), `src/lib/provision.ts`, `provisionreport.mjs`, verify.yml step |
| 6 | Capacity 1/5/10/20/30 | Documented limits and measured calls, plus what degrades | done (below) | Production lane records, 7 days (verify 46487607109) |
| 7 | Tests | Provisioning (n/a: not implemented), quota exhaustion, outage, revoked, isolation, fallback, de-identification round trip, START without a key | tested-synthetic | unit 717 passed (baseline 698); full vitest 860 passed / 32 skipped (baseline 842); tsc clean; eslint clean; selftest "plain form" PASS |

## 1. Provider research (official documentation; not re-fetched today, hosts blocked here)

| Provider | Programmatic key provisioning | Do more keys raise quota? | Free-tier data terms |
|---|---|---|---|
| Gemini API (AI Studio) | Keys are made by hand in AI Studio (https://aistudio.google.com/apikey). The programmatic route is the Cloud API Keys API (https://cloud.google.com/api-keys/docs/reference/rest, `projects.locations.keys.create`). It needs a Google Cloud project, the Generative Language API enabled in it, and OAuth scope `https://www.googleapis.com/auth/cloud-platform`. That scope covers the whole Cloud account, and an app asking for it must pass Google's OAuth verification. | **No.** "Rate limits are applied per project, not per API key" (https://ai.google.dev/gemini-api/docs/rate-limits). Making extra projects to get more quota would be circumvention, which we never do. | "Unpaid Services" (https://ai.google.dev/gemini-api/terms): Google may use what is sent, and the responses, to improve its products. Human reviewers may read inputs and outputs. "Do not submit sensitive, confidential, or personal information to the Unpaid Services." The terms also give users in the EEA, Switzerland and the UK the paid-services data terms. |
| Groq | Keys are made in the console (https://console.groq.com/keys). No public key-provisioning API is documented. | **No.** Limits apply per organization, not per key or user (https://console.groq.com/docs/rate-limits). A 429 comes with `retry-after`. | https://console.groq.com/docs/your-data: inference inputs and outputs are not kept by default and are not used for training. Some features keep data. |
| OpenRouter | A provisioning (management) key creates, lists and deletes API keys under **one account** (https://openrouter.ai/docs/features/provisioning-api-keys). Those keys share the account's credits and limits. OAuth PKCE (https://openrouter.ai/docs/use-cases/oauth-pkce) is a one-click flow: the person signs in on OpenRouter and the app receives a key on **their own** account. | **No.** For `:free` models: 20 requests a minute; 50 a day on an account that has bought less than 10 credits, 1000 a day with 10 or more. "Making additional accounts or API keys will not affect your rate limits" (https://openrouter.ai/docs/api-reference/limits). Buying credits is paid, so it is never done. | https://openrouter.ai/docs/features/privacy-and-logging: OpenRouter keeps no prompts unless logging is switched on. Many free endpoints' providers may log or train on inputs, and the account's privacy settings decide whether those endpoints are used. |
| Local model (`LOCAL_AI_URL`, already supported) | None needed. | No outside limit. | Nothing leaves the machine. Only works on a self-hosted runner. |

Per-person consent provisioning:
- **Gemini:** not simple or safe. A one-click flow would ask each person for the `cloud-platform` scope over their whole Google Cloud account (verification plus a security assessment). Then it would create a project, enable the API and make a key in it. **Not implemented.** It stays a documented optional path.
- **OpenRouter:** OAuth PKCE is official and simple. It would need a callback route, a sealed `user_keys.openrouter_key` column (a migration) and `ownkey.mjs` support. A no-credit account gets only 50 free requests a day, and free endpoints may train on inputs. **Not implemented today.** It is documented as the optional path if the owner wants it. Even then, all candidate data goes through the de-identification boundary.
- A person's **own** key on their **own** account (Advanced Settings, optional) legitimately adds to that person's own allowance. It is never shared with anyone else.

## 2. Resource manager (`provision.mjs`)

- **Pool:** the shared keys present (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, as Actions secrets), plus the person's optional own keys (sealed `user_keys`, opened by `ownkey.mjs` in that person's process only).
- **Fair share (counted in answered requests on shared keys; a 429 spends nothing):** a per-person daily share = 90% of the pool's requests a day (10% kept for the panel) ÷ active people (`AP_PEOPLE` from `forusers.mjs`: the owner plus approved people with START on). The pool comes from `MODEL_POOL_PER_DAY` (apply.yml reads `vars.MODEL_POOL_PER_DAY`; it is empty until the owner sets it) or else the documented limits. Use today is read back from the person's own `runs.detail.lanes[*].parts["model request"]` under their RLS, so the share holds across hourly rounds. Own keys and the local model are never held to the share. The owner's 300/day application cap is untouched.
- **Health:** recorded from real answers. 401/403 = revoked: that provider is not asked again this round. 429 = quota: Retry-After or 60 s; Gemini's own move to another model and its 5-minute pause are kept as they were. 5xx or no answer = outage from the third failure in a row: 30 s, doubling. A good answer clears the state.
- **Selection:** own key → shared Gemini (within share, not revoked or in outage) → next free provider (Groq, OpenRouter; healthy and within share) → none. With none, the request is refused with `RATE_LIMIT`, and the existing deterministic paths take over: the record, saved answers, the meaning of the list's own lines (`options.mjs`), one-fact boxes, the model-free resume writer, the word scorer. Written answers wait for the person and are never guessed.
- **Cache:** identical requests (same person, prompt, settings, temperature ≤ 0.3: picks, facts, agent) are answered once per round. The key is a sha256 that includes the person. Employer-specific written answers (temperature 0.6) are never cached, so the "Target answer on a JPMorgan form" trap stays closed.
- **Batching:** this already exists. `chooseOptions` puts a page's list questions in one request (modeluse shows 1.6 questions per request on Workday). Nothing new was needed.
- **Credentials:** only in the existing secrets and sealed `user_keys`. Nothing new is stored, and keys are never printed.

## 4. Privacy audit of every model call

| Call (where) | Fields sent | De-identification |
|---|---|---|
| `generateAnswer` (answers.mjs, "answer") | company, role, posting text, resume, question, length rule | name, first and last name, email, phone, street address, postcode and profile links become `[[…]]` placeholders; any other email, phone or link too; SSN and DOB values cut; a question of a sensitive kind is refused before sending |
| `chooseOption(s)` ("pick") | question(s), option lists, resume | same |
| `resumeFacts` ("facts") | resume | same |
| `geminiForTitles` ("writing": tailor.mjs, pretailor.mjs, outreach.mjs, suggest-titles.mjs) | posting, resume, job title, company | same (pretailor now registers the person's identifiers) |
| `askForAgent` ("agent", agent.mjs) | the screen's words and controls | agent.mjs already redacts the person's values and refuses a prompt that still holds one; the boundary applies on top |
| `draftReply` (classify.server.ts) | thread (fenced, links removed), resume (2500 chars) | server `callGemini`/`callSecond` wrapper, with the person's profile passed |
| scoring (score.server.ts) | resume (8000), all roles held, posting list | wrapper, profile passed |
| moments.server.ts | mailbox moments text | wrapper (regex identifiers: email, phone, links, SSN, DOB) |
| Never sent | self-identification, health or disability, veteran, criminal record, immigration specifics, SSN, DOB | selfid.mjs and factgate.mjs route these deterministically; the boundary refuses any QUESTION of these kinds (`SENSITIVE`) |

Still sent, because the task needs them: employer names, job titles, dates, skills, education and city/state. Together these can be identifying. That is the residual risk on free tiers whose terms allow human review.

## 6. Capacity (production evidence vs documented limits)

Production, 7 days of lane records (verify run 46487607109, 30 Nov):
- 1,213 model requests and 774 refused at the free limit (64%), so about **63 answered requests a day** in practice, almost all for the owner.
- 65 applications sent, so about 18.7 requests per application sent overall. Workday: 12.6 per sent (an earlier measurement gave 16.5).
- Today's six apply runs (16:00–19:00 UTC) logged 45 "every free model is at its limit" pauses across 39 job logs. Groq answered instead 9 times.

Verify run 46500425125 on this branch (30 Nov), the new reporter, counts only:
- Shared pool: gemini valid. Groq and OpenRouter are not set as shared secrets; the Groq answers in the apply logs come from a person's own key.
- 500 documented requests a day, 2 people sharing them, a share of 225 each.
- The owner had made 1,023 model requests today (every key, 429s included). The owner has an optional key of their own saved. The other member had made 0.

After that run, the share was changed to count only requests that were answered on the shared keys. A 429 spends nothing, and own-key requests are left out. The reporter now prints both figures.

Verify run 46502085085 (after the change):
- The owner had 367 answered requests on the shared Gemini key today and 410 on every key; the other 43 were on the owner's own second-model (Groq) key.
- The other member: 0.
- With 2 people the share would be 225, so the owner would have been held from shared Gemini after 225 today. "Active people" now counts the owner plus approved people with START (autopilot) on, the only people the shared key is spent on (allowance.ts). A member with START off no longer halves the owner's share.

Shares are 90% of the pool, split evenly; "applications helped" is the share divided by 16.5 requests per application.

Production's shared pool is the Gemini key alone: verify shows Groq and OpenRouter are not set as shared secrets. Its documented ceiling is 500 a day (the reporter's figures), and today it answered 367 for the owner. The 7-day average of answered requests (≈63 a day, all keys) is the lower bound.

| People (with START on) | Shared Gemini, documented 500/day: share each / applications helped (at 16.5 requests each) | 7-day measured ≈63 answered/day: share each / applications helped | What runs without a model |
|---|---|---|---|
| 1 | 450 / 27 | 56 / 3 | list questions by the record first; the model writes open answers and tailors resumes |
| 5 | 90 / 5 | 11 / 0 | after about 5 applications a day each: list questions by the record and the list's own lines; written answers wait |
| 10 | 45 / 2 | 5 / 0 | written answers mostly wait for the person; resumes go untailored (model-free writer) |
| 20 | 22 / 1 | 2 / 0 | almost everything deterministic; scoring by the word scorer |
| 30 | 15 / 0 | 1 / 0 | everything deterministic except a few requests a person a day; an optional key of one's own is what adds model help |

The documented figures were not re-checked today (hosts blocked here). Adding shared Groq and OpenRouter keys would add their documented 1000 and 50 a day; it is legitimate, as these are separate providers, not extra accounts on one.

## Owner decisions

1. `MODEL_POOL_PER_DAY` (repository variable, read by apply.yml): leave it unset to use the documented 500 a day for the shared Gemini key (today it answered 367 for the owner). Set it lower only if 429s dominate. Optionally add shared `GROQ_API_KEY` and `OPENROUTER_API_KEY` secrets: separate free providers on the owner's own accounts, not quota circumvention.
2. Whether to offer OpenRouter OAuth PKCE as a one-click optional key. It needs a migration, its free tier is 50 a day, and its free endpoints may train on inputs.
3. Optional: a self-hosted runner with `LOCAL_AI_URL`. It costs nothing on the owner's own machine, has no quota and keeps everything private.

## Review

The `security-review` skill could not run here: it needs `origin/HEAD`, which this worktree lacks. The diff was reviewed by hand instead:
- The new log lines are counts only.
- Keys only go to their own provider's no-cost check, in headers.
- The owner report is guarded by `is_app_owner` and returns states and counts.
- The verify reporter asks whether a key is saved without reading the sealed key.
- The cache key is a hash that includes the person, and there is one process per person.
- The regexes are linear (bounded quantifiers only).

## Lovable prompt

In the hand-back.
