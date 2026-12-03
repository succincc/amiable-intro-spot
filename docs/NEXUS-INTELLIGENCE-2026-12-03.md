# NEXUS: system-wide intelligence (3 Dec 2026)

Agent NEXUS, branch `asr/nx2` (from main 894ed73). This builds on docs/NEXUS-2026-12-03.md (merged as
229a547), which covers board connectors and the first look at Sign in with ChatGPT; that material is not
repeated here.

**Status labels.** "Built": the code exists on asr/nx2. "Tested (isolated)": unit, vitest, or the local
Postgres copy `nx_x`. Nothing here is on main, published or proven in production.

## 1. Verdicts

How sources were read:
- **Read directly:** platform.claude.com and code.claude.com.
- **Not reachable from this session:** developers.openai.com, help.openai.com, learn.chatgpt.com,
  openai.com, ai.google.dev, workos.com and web.archive.org do not resolve here. What these pages say
  is therefore quoted from the search index of the official page, marked **(indexed)**, or from a
  public reproduction, marked **(quoted in #2)**. #2 is GitHub maccavelli/go-llmprovider-sdk#2, which
  quotes the official SIWC pages and the Terms (Wayback snapshot of September/October 2026).
- **Re-verifying:** allow those hosts in the session's network settings and read the pages first-hand.

### 1.1 OpenAI: Sign in with ChatGPT (SIWC) and ChatGPT plan usage

**Question:** does a public open-source repository with a remotely hosted, multi-user backend (GitHub
Actions + Supabase + Lovable panel) qualify for ChatGPT plan usage?

**Interest form (exact URL, retrieved by the owner on 3 Dec; the owner is applying):** https://openai.com/form/sign-in-with-chatgpt-interest/

**Verdict, confirmed unchanged:** not under the self-serve open-source programme. It is possible only
if OpenAI authorizes ApplyNow as a remotely hosted, selected client. The owner would ask through
OpenAI's interest form.

The programme is defined by where requests run and where tokens are kept, not by the licence:
- "Requests must originate from the user's local runtime or a remote runtime only that user
  controls." (SIWC Terms §2, quoted in #2)
- "Any persistent storage of Authentication Tokens must be local and under the user's control"
  (Terms §1, quoted in #2)
- "Obtain express consent before background use." "Another user's activity must not trigger requests
  to the authenticated user's account." (Terms §2, quoted in #2)
- Prohibited: "Using one user's subscription to fulfill another user's requests." and "Pooling,
  transferring, reselling, gifting, or sharing ChatGPT plan usage or Authentication Tokens" (Terms §4,
  quoted in #2)
- Eligibility: "ChatGPT plan usage is available to all open-source partners and selected private
  clients." (/siwc/quickstart, quoted in #2)
- Remotely hosted apps "should complete the interest form before offering it"
  (/siwc/token-sharing-open-source, as cited by Community-Access/glow#175 and the index).
- The open-source flow:
  - redirects to a loopback address ("only the port may vary", "Do not substitute with localhost");
  - registers once per host with `client_id=dynamic_agent_client`;
  - tells VM users to "Complete OAuth locally" (/sign-in and /self-hosted-vms, quoted in #2).
  - A GitHub Actions runner cannot complete that redirect, and Supabase is not storage "local and
    under the user's control" for 29 of the 30 members.

Even with authorization, these limits would apply:
- access tokens last "one hour" and refresh tokens "30 days" and rotate (/token-reference);
- refreshes must be serialised "so two processes do not race a rotating token";
- "For ChatGPT Plus users, the five-hour usage limit is shared across all apps";
- "OpenAI does not silently switch the request to another billing path."
- All four are quoted in #2.

The help article (indexed) says sharing the plan "does not by itself give the app or site access to
your ChatGPT conversations or memories, and it does not share an OpenAI API key".

**Built for ChatGPT plans:** nothing. Mode C stays disabled (`connectedAvailable: false`).

**Supported today:** a member's own OpenAI Platform API key, which is billed to them. This is mode D,
already on main; the router now governs it.

### 1.2 Claude (Anthropic)

**Authorized: a member's own Claude Console key (Developer API key).** Read directly:
- "To use the Claude API, you need: A Claude Console account; A way to authenticate"
  (platform.claude.com/docs/en/api/overview).
- For a server, "On a server with no identity provider or in a tool that asks for a key": a Developer
  API key (/manage-claude/authentication).
- "Call the Claude API from your own back end, not from code that runs in your users' browsers …
  your back end, which holds the credential and calls the Claude API." (same page)
- Spend and rate limits: "Limits are organized into usage tiers … Spend limits: Maximum monthly cost
  for API usage" (API overview).
- The member pays Anthropic directly. This is optional cost, off unless the member saves a key, a
  Claude model, both prices and a monthly limit above $0.

**Official OAuth for third parties: none.** The authentication page lists only these methods:
- "CLI sign-in" ("On your own computer");
- "Workload Identity Federation" (your own organization's service account);
- "App Attest" (iOS/macOS);
- "Developer API key".

None of them lets a third-party web app act for its end users' Console organizations.

**Claude.ai subscription linking: forbidden.** Read directly (code.claude.com legal-and-compliance):
- "Anthropic does not permit third-party developers to offer Claude.ai login into their own
  applications, or to route requests through Free, Pro, Max, or Ultra plan credentials on behalf of
  their users. Moreover, developers may not collect, store, or intermediate Claude.ai credentials or
  session tokens".
- Agent SDK overview: "Unless previously approved, Anthropic does not allow third party developers to
  offer claude.ai login or rate limits for their products".

**Built:** the member's own Anthropic key as a mode D provider. See section 3.

### 1.3 Gemini (Google)

**A member's own Google AI Studio key: already built and on main.** `ownkey.mjs` and
`aikey.functions.ts` handle it, with a Groq key as backup. It is Tier 2 because it is free on the
member's own allowance.

**Free-tier data use (indexed: ai.google.dev Gemini API Additional Terms, archived versions 04/2025
to 10/2025; the current live text could not be read):**
- On "Unpaid Services", Google uses submitted content and responses "to provide, improve, and
  develop" its products.
- Human reviewers may read, annotate and process inputs and outputs.
- Users are told not to submit "sensitive, confidential, or personal information".
- Paid quota is not used to improve products.
- Turning on a Cloud Billing account makes all use a "Paid Service" for data-use purposes.

What this means for ApplyNow:
- What leaves already passes the de-identification boundary (`deident.mjs`): name, e-mail, phone,
  address, postcode and links are replaced.
- Sensitive questions are never sent.
- The rest of the resume and the posting are sent.
- The Settings key card does not tell members this today; the Lovable prompt in section 6 adds one
  sentence.

**OAuth for consumer Gemini plans (Google AI Pro/Ultra): none offered to third parties.**
- Google's "Google AI plans" page (indexed) limits the plan's daily quota to the Google AI Studio web
  interface.
- A Google AI Developers Forum answer (indexed) says there is "no official way" for a third-party app
  to use a member's subscription quota.
- Gemini CLI's terms (indexed) call third-party use of its OAuth a violation.

**Verdict:** externally restricted. Nothing built.

### 1.4 ChatGPT Dots

Sources, all indexed only:
- help.openai.com 20001530 "Getting started with your dot";
- learn.chatgpt.com/docs/dots/getting-started;
- openai.com/index/introducing-dots.

What they say:
- A dot is a personal assistant inside ChatGPT: web at chatgpt.com/dots, the desktop app, and the
  iOS/Android apps (not mobile web).
- It starts from ChatGPT memory, connects the person's apps (e-mail, calendar, files), can be paused,
  and hands tasks to Codex or ChatGPT Work.
- Conversations with a dot do not count toward usage limits; tasks it hands off do.
- Eligibility is reported inconsistently (Pro and Business Premium; Business Standard and Premium;
  Plus in press reports).
- Setup "may require a personal 1Password account".
- **No API, webhook or server integration for dots is documented anywhere we could see.**

| Use | Verdict |
|---|---|
| Development help for the owner: research, reading this public repository, drafting, Codex delegation, an owner-scheduled check of public CI results | **Supported development use**, inside the owner's own ChatGPT account and terms. It is not part of ApplyNow and needs nothing from us |
| Production supervision, regression monitoring, GitHub auditing as part of the service | **No documented production integration.** At most the owner's personal watcher, reading the public repository and Actions pages. It must never be a runtime dependency: the service's own monitors stay authoritative (monitor.yml, gate-env, checks.yml) |
| Acting on members' data or applications | **Not supported** (another user's activity; consent; no API). Never |

Nothing is built for dots.

### 1.5 Board connectors through an AI account

Unchanged from docs/NEXUS-2026-12-03.md: **no** for ChatGPT and for Claude.

## 2. Audit: every model call, by tier

- **Tier 1:** the record and deterministic rules.
- **Tier 2:** free (shared free models, the member's own free Gemini or Groq key, a local model, the
  in-house writer).
- **Tier 3:** the member's own paid key, within their limit.
- **Tier 4:** the person.

| Call site | What it does | Tier today | Guard at the call | Notes |
|---|---|---|---|---|
| `knowledge.mjs knowledgeAnswer`, `answerpath.mjs`, `legalguard.mjs`, `selfid.mjs`, `requirements.mjs`, `pay.mjs` | screening answers from the record | 1 | n/a (they ARE the guard) | Guarded classes are answered only here or by the person |
| `answers.mjs generateAnswer` (apply.mjs, prose.mjs, assessrun.mjs) | open-ended answers | 2 → 4 | `oneFactBox`, `sensitiveQuestion`, boundary `deidentify` | Never Tier 3 today |
| `answers.mjs chooseOption(s)` (apply.mjs lines 9684 and 16748) | list picks | 2 → 4 | Upstream: `fallbackMay`/`protectedAsk`, `NEVER_INFER`, a 40-option cap | Router policy: `pick` never Tier 3 |
| `answers.mjs askForAgent` (apply.mjs 11445, agent.mjs) | reading a screen for the fall-back agent | 2 | Reply checked against the page; nothing typed from it | |
| `answers.mjs resumeFacts` (`facts`) | reading the resume | 2 | boundary | |
| `tailor.mjs tailorResume`, `pretailor.mjs` | tailored resume | 2 (in-house `resumecraft.mjs` first; free model) → mode D (3) | `checkAgainstSource`, `resumeverify.mjs` | Mode D is the only Tier 3 path; it now passes `airouter.externalAllowed` |
| `resumemode.mjs premiumTailor` | mode D | 3 | limit, ledger, prices, the same checks, **router gate** | OpenAI or (new) Anthropic |
| `coverletter.mjs` | cover letters | 2 | fence, de-identification | |
| `outreach.mjs` | recruiter mail drafts (never sent without the owner's switches) | 2 | fence | |
| `suggest-titles.mjs` | title suggestions | 2 | | |
| `src/lib/gemini.server.ts callGemini` ← `classify.server.ts`, `score.server.ts`, `moments.server.ts`, `deident.ts`; `second-model.server.ts` (Groq) | panel: reply sorting and drafts, scoring, owner notices | 2 | `deident.ts`, `reply-fence` | Panel side; no Tier 3 |
| `employerresearch.mjs`, `employerprep.mjs`, `fitrank.mjs`, `cohorts.mjs`, `outcomes.mjs`, `careersprobe.mjs`, `employerintel.mjs` | research, interview prep, ranking, analysis | 1 | n/a | No model call at all |
| Applying, submit gate, receipts, STOP, cap, geography | consequential actions | 1 | the safeguards | No model ever decides these |
| The person's Questions page | anything left | 4 | | |

**Gap found:** the free boundary in `answers.mjs gemini()` refuses `sensitiveQuestion` classes only
(self-ID, criminal, visa/immigration status, SSN/DOB). Sponsorship, work authorization, clearance,
prior employment, termination, conflict and restrictive agreements are kept from the model at each
call site (`fallbackMay`, `NEVER_INFER`, `knowledgeAnswer`) rather than at the boundary.

I did not add `protectedAsk` at the free boundary in this increment. It is a production Tier 2
behaviour change and would need a baseline first: how many boundary prompts carry a protected
question, measured as counts in an apply round. The router enforces the full guard set for every
request routed through it, and mode D now passes it.

**Recommended next step:** a counts-only measurement, then the boundary check.

## 3. What was built (asr/nx2; tested in isolation)

**`airouter.mjs`**: one router, one policy.
- **Order:**
  - Tier 1 is always tried first, so guarded questions can still be answered from the record.
  - Then the guard runs: `guardOf` = `legalguard.protectedAsk` (citizenship, work authorization,
    sponsorship, clearance, criminal, termination, restrictive, conflict, self-ID, prior employment)
    plus non-compete wording plus `deident.sensitiveQuestion` (disability, veteran, race and gender,
    SSN, DOB…).
  - A guarded question goes to Tier 4 before any model of any tier.
  - Then Tier 2 (free), then Tier 3, then Tier 4.
- **Workloads:**
  - `answer`, `tailor`, `cover`, `mail`, `research`, `prep` may use Tier 3;
  - `pick` and `ranking` may not;
  - `diagnose` uses no model.
  - Unknown workloads go to Tier 4.
- **Tier 3 runs only when all of these hold:**
  - the member connected their own key (`connect` refuses a wrong key shape, an unknown provider, no
    model, no limit and no prices);
  - spent this month + used this run + the estimate for this call is at or under the limit;
  - the model was not detected as unavailable (`detect` uses the provider's free models list);
  - the connection is not revoked: a 401/403 revokes it for the run and erases the key from memory;
  - the ledger is writable: a failed ledger write stops Tier 3 for that member.
  - A consequential workload must also have a validator or a source.
- **Every model reply passes `noNewFacts`** against the source given: no new number, e-mail address,
  link or placeholder. It then passes the workload's own validator. A reply that fails is dropped
  and the request falls through to Tier 4.
- **Isolation:**
  - connections are keyed by member;
  - a request uses only its own member's connection, checked again at call time;
  - other members are never charged.
- **Accounting:**
  - per member: calls, tokens and cost (`usageFor`, private);
  - a `record(memberId, row)` hook writes the member's own ledger (`resume_usage` in the engine);
  - `publicSummary()` is counts only: no member, key, model, cost or text.
- **Errors** name the provider and status only (`anthropic 500`). Keys are never in an error, a log
  or a return value.
- **No automatic paid call, no credit purchase:** without the member's key, limit and prices,
  nothing paid is called.

**Mode D extended to Anthropic** (`resumemode.mjs`):
- a `claude-` model is written on the member's own Anthropic Console key;
- the key is sealed in `user_keys.anthropic_key` and opened by `ownAnthropicKey`, feature-detected
  (null where the column is missing);
- the call goes through `airouter.anthropicMessage`;
- every other model keeps using the OpenAI key;
- the same limit, ledger (`provider: 'anthropic'`) and `checkAgainstSource` apply;
- `premiumTailor` now passes `airouter.externalAllowed({ workload: "tailor" })` before it spends.

**Server functions** (`src/lib/resumemode.functions.ts`):
- `saveAnthropicKey`: checks the key's shape, then Anthropic's `/v1/models`, which spends nothing.
  It refuses on 401/403, seals the key bound to the column, and upserts only the member's own row.
- `clearAnthropicKey`.
- `resumeModeStatus` adds `anthropicKeySaved` and `provider`; the newer column is read separately so
  an older database still answers.
- Pure helpers `premiumProvider` and `anthropicKeyShape` (`src/lib/resumemode.ts`).
- Listed in docs/UI-OVERHAUL.md.

**Migration `20261213100000_member_anthropic_key.sql`:**
- adds `user_keys.anthropic_key`;
- allows `resume_usage.provider` to be `'anthropic'`;
- creates no table and grants nothing; the existing own-row RLS applies;
- applied twice cleanly on the local copy `nx_x`.
- RLS test on `nx_x` as `authenticated`:
  - member B sees 0 of A's keys and 0 of A's usage rows;
  - B's update of A's key changes 0 rows, and A's key is intact;
  - anon sees 0 rows.
- The engine works without the migration: the column read is feature-detected; a ledger write
  refused by the old check marks the ledger broken, which stops Tier 3 and falls back to free.

**`sharedintel.mjs`**: reusable, validated, non-personal intelligence. There are three kinds; none
of them stores an answer, and guarded kinds stay the person's.

| Kind | What it maps | Rules |
|---|---|---|
| `field` | normal label → a record field name | value from a fixed list |
| `wording` | normal question → canonical question key | a key only, never an answer |
| `employer` | the employer's own domain → `careers_url` / `ats` / `ats_board` | must be read on that domain |

`shareable` refuses:
- an e-mail address, a phone number, an SSN shape or a date;
- answer words in a value;
- any of the teaching person's identifiers;
- anything else outside the schema.

Reuse rules:
- `confirm` counts independent sources; a disagreement quarantines the key;
- `reusable` needs two agreeing sources, or one page on the employer's own domain for an employer
  fact.

**Built but not wired, and with no persistence yet.** The store interface is in memory. A shared
table (service-role only, written through a definer function) and the hooks into `formintel.mjs` and
the answer path are designed, not built (section 5).

### Tests (isolated)

- **`unit.mjs`:** 14 new checks, all passing. They cover:
  - the guard classes;
  - tier order;
  - a guarded question with no model asked;
  - the public line carrying counts only;
  - isolation;
  - revocation;
  - the hard limit, and falling through to the member's next provider;
  - invented figures;
  - the validator requirement;
  - excluded and unknown workloads;
  - connect refusals;
  - Anthropic model detection and call shape;
  - errors free of keys;
  - `noNewFacts`;
  - `externalAllowed`;
  - mode D on Anthropic end to end with a mocked API (provider, check, ledger row);
  - `sharedintel` shareability and reuse.
- **Totals:** main 1510 → 1524.
- **vitest:** `resumemode.test.ts` (2 new), `sync-scripts.test.ts`, `scope.test.ts` and
  `correspondence-rules.test.ts` pass.
- **SQL on `nx_x`:** migration applied twice, plus the RLS test above.
- All external endpoints are mocked; no real provider was called.

### Baseline and production effect

- Production behaviour is unchanged for every member who has not chosen mode D with a Claude model
  and saved an Anthropic key. Nobody can save one until the migration is applied and the Lovable UI
  exists.
- Mode D on OpenAI is unchanged; the new gate always allows `tailor`.
- Nothing can lower sending: no new withholding, and every Tier 3 failure falls back to the free
  method exactly as before.

## 4. Enhancement areas

| Area | Today | Router | Status |
|---|---|---|---|
| Form intelligence | Tier 1 (`formintel.mjs`) + Tier 2 picks | shared `field` and `wording` entries would cut model picks | sharedintel built; persistence and wiring designed |
| Complex questions | Tier 2 → 4 | Tier 3 only with the member's consent for answers (a new per-workload switch; the resume limit is not consent for answers) | designed, not built |
| Grounded tailoring | in-house → free → mode D | mode D via router gate; Anthropic added | **built** |
| Cover letters | Tier 2 | Tier 3 needs its own consent switch | designed |
| Employer research | Tier 1 (`employerresearch.mjs`) | shared `employer` facts | sharedintel built; not wired |
| Ranking | Tier 1 (`fitrank.mjs`) | stays Tier 1/2 (policy: no Tier 3) | n/a |
| Failure diagnosis | Tier 1 (qzero, rootcause) | `diagnose`: no model | n/a |
| Recruiter mail | Tier 2 drafts, owner switches | Tier 3 designed; sending never by a model | designed |
| Interview / assessment prep | Tier 1 (`employerprep.mjs`) + `assessrun.mjs` (Tier 2) | `prep` may use Tier 3 | designed |
| Career intelligence, outcome analysis | Tier 1 (`cohorts.mjs`, `outcomes.mjs`) | no model needed; "too few to tell" rules stay | n/a |
| Job-board discovery | readers; ZipRecruiter built and off | AI accounts give no board access | restricted |

## 5. Designed, not built (continuation)

1. **Consent per workload for Tier 3.** Add `profile.ai_workloads text[]` (default empty); the router
   reads it, and the member ticks answers, cover letters, mail drafts and prep separately. The
   monthly limit is shared across all of them.
2. **Route the free calls through the router.** Wrap `answers.mjs` `asFor` purposes with
   `router.route` (`record` = knowledge, `free` = the existing client). First measure (counts only)
   how many boundary prompts carry a `protectedAsk` class, then add it at the boundary.
3. **Persist shared intelligence.** Add `public.shared_intel(kind, key, value, sources text[],
   quarantined)`, service_role only, with a SECURITY DEFINER `shared_intel_note` (search_path '',
   `is_active_member()`, sources hashed per member and posting). Read it in `formintel.mjs` before a
   model pick.
4. **Seal rotation.** Add `openai_key` and `anthropic_key` to `SEALED_COLUMNS` once both columns are
   on every database. Today neither is covered by `seal-all`/rotation; this is the existing
   `openai_key` behaviour, kept.
5. **SIWC.** Only after OpenAI grants a hosted client id: connect/disconnect, sealed refresh token,
   locked refresh, mode C on. See docs/NEXUS-2026-12-03.md.

## 6. Lovable prompt (only UI that can be connected legitimately)

> In Settings → the "Resumes" card (src/components/mission-control/resumes-card.tsx), premium
> section, directly under the existing OpenAI key field, add an "Anthropic (Claude) API key" field
> that works the same way:
> - a password input with Save, which calls `saveAnthropicKey({ data: { key } })` from
>   `@/lib/resumemode.functions` and shows its `message` on `ok: false`;
> - a Remove button, which calls `clearAnthropicKey()`;
> - a status line from `resumeModeStatus`: "Saved" when `anthropicKeySaved`, otherwise "Not saved".
>   Never show or prefill a key.
> - Help text: "Optional, and billed to your own Anthropic account. Create a key on the API keys page
>   of the Claude Console (platform.claude.com). Used only when your premium model name starts with
>   claude-, within the monthly limit above. A Claude.ai subscription cannot be used."
> - When `provider` is "anthropic" and `anthropicKeySaved` is false, show under the model field: "This
>   is a Claude model: save an Anthropic key, or the free method is used."
> - When `provider` is "openai" and `keySaved` is false, show the same sentence with "OpenAI".
> - Refresh the status query after Save and after Remove.
>
> In the free key card (src/components/mission-control/ai-key.tsx), under the Google steps, add one
> sentence: "On a free key, Google may use what is sent to improve its products, and people at Google
> may read it. ApplyNow replaces your name, e-mail, phone, address and links before anything is sent."
>
> Do not add buttons for ChatGPT plans, Claude.ai sign-in, Gemini plans or dots: none of them can be
> connected.

## 7. External restrictions and unverified assumptions

- Every OpenAI, Google and dots statement is second-hand until those hosts are allowed and read live.
  The SIWC Terms text is a Wayback snapshot quoted by a third party.
- I assumed that Anthropic's `x-api-key` header and `anthropic-version: 2023-06-01` are still
  accepted. The current docs list `Authorization: Bearer <key>` as primary and `x-api-key` as "Legacy
  fallback"; both work today. I did not call the real API.
- Anthropic and OpenAI prices are entered by the member; the router does not look prices up.
  Estimates use four characters per token plus 25%.
- ChatGPT dots eligibility differs between sources; no API is documented.

## 8. Tracker rows (G23 onward)

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| G23 | SIWC for a public open-source, remotely hosted, multi-user backend | quoted verdict | confirmed: not self-serve; OpenAI authorization needed (owner: interest form) | §1.1 (second-hand, marked) |
| G24 | Claude: authorized options | quoted | member Console key = supported (optional cost); no third-party OAuth; Claude.ai linking forbidden | §1.2 (read directly) |
| G25 | Gemini: own key, free tier, data terms, consumer-plan OAuth | quoted | own key built (main); free-tier data used to improve products (indexed); no consumer-plan OAuth | §1.3 |
| G26 | ChatGPT dots | dev vs production | development help only; no production integration; never a runtime dependency | §1.4 (indexed) |
| G27 | Audit and tier map | every call site mapped | done; boundary gap documented | §2 |
| G28 | Unified router | tiers, isolation, accounting, hard limits, availability, fallback, central guard | built; on main (246b09d); NEXUS 3 adds a per-call ledger re-read (mode D's spending included) | `airouter.mjs`; unit "airouter: …" |
| G29 | Member provider connection (Anthropic) | connect, test, revoke via server functions; sealed; RLS | on main; owner approved migration 20261213100000 + Lovable UI; not yet applied | `resumemode.functions.ts`, migration 20261213100000 |
| G30 | Shared non-personal intelligence | validated; never personal; confirmed before reuse; persisted; read as hints | **employer facts: built end to end (asr/nx3)**: table + 2 definer functions (migration 20261213120000), written only from own-page discovery layers after the board's own list answered, read in resolve.mjs as a hint bestFeed must accept, counts line. **field / wording kinds: persisted and validated, not read in the applier** (§9.4: unsafe without the answer path's validators) | `sharedintel.mjs`, `resolve.mjs`, `loadtest/shared-intel.test.sql`; unit "shared intelligence: …" |
| G31 | Router wired system-wide | every engine model call through the router's guard; paid tier only per-workload consent | **built (asr/nx3)**: guard at the engine's single model boundary (answers.mjs: answers, list picks, the agent's reads, resume and letter writing, mail, assessments) with a counts line; member tier for answers / letters / mail, off by default; mode D gated (NEXUS 2). Panel-side model calls (gemini.server.ts) not routed (§9.4) | `answers.mjs`, `memberai.mjs`, `apply.mjs`; unit "router boundary: …", "member tier …", "memberai: …" |
| G32 | Enhancement areas | assessed | §4; rest designed | §4, §5 |

## 9. NEXUS 3 (branch asr/nx3): the router wired system-wide; shared intelligence persisted

### 9.1 The router at the engine's one model boundary

Every engine model request passes `answers.mjs gemini()`: open answers, list picks, the fall-back agent's
reads, resume writing (`tailor.mjs`), cover letters, recruiter mail and assessment answers
(`assessrun.mjs`). The router is applied there once, for all of them.

**Guard: closes the gap found in §2.** `boundaryRefuses` = `airouter.guardOf`:
- `legalguard.protectedAsk`: citizenship, work authorization, sponsorship, clearance, criminal,
  termination, conflict, restrictive agreements, self-ID, prior employment;
- non-compete wording;
- `deident.sensitiveQuestion`.

It replaces the four `sensitiveQuestion` checks in `gemini()`, `generateAnswer`, `chooseOption` and
`chooseOptions`. In `chooseOptions` the check is per item: a protected item gets no pick and the rest
of the page still goes. Each round logs a counts-only line:

`router boundary: refused N question(s) before any model, by class {...}; of them M refused only by the protected-class check`

**Measured effect on the 145 masked production wordings** (`loadtest/heldout/boundary.mjs`, a unit
check):

| Measure | Wordings | By class |
|---|---|---|
| Of a protected class | 86 | prior 61, sponsorship 22, workauth 2, citizenship 1 |
| Refused only by the new check | 82 | |
| The most it can change past the applier's own list-pick filter (`NEVER_INFER`) | 27 | prior employment 25, work authorization 2 |

I read those 27 and all of them are true positives. They are exactly the questions the rules say a
model must never answer.

**Accuracy is unchanged.** Before and after outputs are byte-identical (`diff`):
- accuracy: 163 cases; pass 81/81 correct, applier 79/79 correct; 0 wrong; agreement 163/163;
- parity: 48/48;
- held-out: 200/200;
- production benchmark: 44 of 145 wordings settled, 118 of 308 postings, 0 wrong.

These probes run without a model, so they show that the record path is untouched. The production
counts line shows the boundary's effect on model calls.

**Member tier (Tier 3), per workload.**
- Consent is stored in `profile.ai_workloads`: `answers`, `letters`, `mail`. It is empty by default
  for every member.
- The resume limit is not consent: mode D stays the resume consent.
- The router's paid tier is asked only when all of these hold:
  - the purpose of the current request (`answer` → answers, `letter` → letters, `mail` → mail) was
    allowed;
  - every free model failed, or all are spent within the pause;
  - the member saved their own key for their premium model's provider, plus a model, prices and a
    monthly limit above zero (`memberai.mjs`, once a round in `apply.mjs`).
- Its reply must pass `noNewFacts` against the de-identified prompt, and then every check its caller
  already makes.
- The limit is enforced on the ledger, re-read before each call, so mode D's spending counts too.
- Rows record `workload`. The engine falls back to writing a row without it on a database that lacks
  the migration.
- A protected question never reaches it, because the guard runs first.
- Picks, the agent's reads, resume facts and titles are never paid.

### 9.2 Shared intelligence persisted (migration `20261213120000_ai_consent_shared_intel.sql`)

**The table `public.shared_intel(kind, key, value, sources, official, quarantined)`:**
- service-role only: no grant to anon or authenticated; grants come before RLS; RLS is on with no
  policy;
- reached only through two definer functions (`search_path = ''`, membership checked, revoked from
  public and anon).

**`shared_intel_note` re-validates every entry in SQL:**
- the kind; that the value is a record field name, a canonical key, or `careers_url` / `ats` /
  `ats_board`;
- no `@`, no phone-like run of digits;
- an employer fact's source page must be on the employer's own domain;
- any other source must be a 64-hex digest made of the posting, never a member id.
- Sources are stored as md5 of that.
- A different value quarantines the key for good.

**`shared_intel_get` returns only usable entries:** two agreeing sources, or one own-domain page for an
employer fact; never a quarantined entry.

**Local copy `nx_x`** (`loadtest/shared-intel.test.sql`):
- applied twice cleanly;
- add, one source not usable, the same source kept, a second source confirmed and usable;
- a disagreement quarantines it;
- an answer, an e-mail address, a member id as source, an unknown field, and an employer fact read
  off-domain are all refused;
- the table itself is refused to `authenticated`;
- a non-member is refused and reads 0;
- anon is refused the function.

**Employer facts, wired** (`resolve.mjs`):
- **Read:** before the by-name requests, a shared `ats_board=<ats>:<token>` for the employer's own
  domain is only a hint. `bestFeed` (the board's own list must answer for this employer) still has to
  accept it, as for any feed.
- **Write:** only when discovery found the board on the employer's own pages (sitemap, careers page,
  feed, navigation; never a guess by name or a board host) and the board's own list answered.
- Each run logs `shared intelligence: reused N, added M, confirmed C, quarantined K, refused R`.

### 9.3 Production effect and baseline

- Unit: main 1557 → 1565 (8 new checks).
- Nothing paid runs for anyone until a member ticks a workload in the new UI, with key, model,
  prices and limit.
- The boundary refuses at most the 27 protected wordings above, which pass the applier's list filter,
  from model calls. Their items stay with the person (Tier 4).
  - **This can lower sending** for postings where a model would have guessed prior employment or work
    authorization.
  - **To restore it, the person answers once** on the Questions page: "Have you worked for <employer>
    before?" and the U.S. work authorization fact.
- Shared employer facts can only replace a by-name request with a check of the same kind. They never
  add a board that its own list does not confirm.

### 9.4 Not built, and why

- **`field` / `wording` hints in the applier's fill loop (`formintel.mjs`).**
  - The only signal to learn from is a value equal to a record field, e.g. a person's own answer.
    That does not prove the label's meaning: a "City of birth" answered with one's own city would
    teach `city of birth → city`.
  - Two agreeing sources lower that risk but do not remove it, and the result would be a wrong answer
    sent under another member's name.
  - The kinds are persisted and validated, ready for the answer path's own validators. That path is
    `answerpath.mjs`, which QZ is editing now and I did not touch.
- **Panel-side model calls** (`gemini.server.ts`: reply sorting and drafts, scoring, notices) are not
  routed. They need a TS twin of the guard; the panel has no Tier 3.

### 9.5 Lovable prompt (consent; after the Anthropic prompt in §6)

> In Settings → the "Resumes" card (src/components/mission-control/resumes-card.tsx), premium
> section, below the keys, add "Also let my own key write, only when the free models cannot". Show it
> only when `resumeModeStatus` returns `aiWorkloadsAvailable: true`.
> - Three checkboxes, all unchecked unless `aiWorkloads` contains them:
>   - "Answers to open questions on applications" (`answers`);
>   - "Cover letters" (`letters`);
>   - "Recruiter e-mail drafts" (`mail`).
> - Saving calls `saveAiWorkloads({ data: { workloads } })` from `@/lib/resumemode.functions`, shows
>   its `message` on `ok: false`, and refreshes the status.
> - Help text: "Uses the key, model, prices and monthly limit above, and only when the free models
>   have failed or are used up. Nothing is spent without all four. Questions about citizenship, work
>   authorization, sponsorship, clearance, disability, veteran status, criminal history, past
>   employment with the employer, termination, conflicts or non-competes never go to any model."
> - Do not show the section when `aiWorkloadsAvailable` is false.

### 9.6 Migration steps (owner approved 20261213100000; 20261213120000 is new)

1. Apply `20261213100000_member_anthropic_key.sql`, then send the Lovable prompt in §6.
2. Apply `20261213120000_ai_consent_shared_intel.sql`, then send the prompt in §9.5. Both are additive
   and idempotent.
3. The engine feature-detects both:
   - without them, the consent is empty, so nothing is paid;
   - shared intelligence answers 404 once and is off for the run;
   - ledger rows are written without `workload`.

### 9.7 OpenAI interest form

These hosts are still not reachable from this session: `developers.openai.com`, `help.openai.com`,
`openai.com`.

- **URL (indexed):** localized copies are at `openai.com/<locale>/form/sign-in-with-chatgpt-interest/`,
  for example `https://openai.com/es-419/form/sign-in-with-chatgpt-interest/`. The English path is
  inferred, not confirmed: `https://openai.com/form/sign-in-with-chatgpt-interest/`.
- **Fields:** press coverage (indexed) says the form asks for:
  - the app's user base;
  - how the company charges for AI features;
  - whether it uses the OpenAI API.
  - I could not read the exact field list.
- **Related:** the help center article help.openai.com/articles/20001410 also points integrators to
  the form (indexed).
