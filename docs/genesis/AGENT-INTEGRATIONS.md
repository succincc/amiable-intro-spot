# Genesis (optional): ApplyNow tools for AI assistants through Lovable Agent Integrations

Status: DESIGNED. Lovable's announcement (lovable.dev/blog/agent-integrations) could not be read from this session (host not
resolvable), so the platform mechanics below are stated as instructions for Lovable, to be confirmed by Lovable when it
builds them. Nothing is published until the coordinator reviews the generated tool list.

This is NOT ChatGPT plan sharing (still waiting on OpenAI) and NOT job-board access. It lets an assistant the person
authorizes (for example the owner's ChatGPT Dot or Claude) READ that person's own ApplyNow information.

## Principles
1. Every tool runs as the signed-in ApplyNow user who authorized the assistant, through the existing server functions, so
   row-level security and the active-member check apply unchanged. No service-role client, no SQL tool, no generic
   "query the database" tool.
2. Read-only first. No tool sends, saves, deletes, applies, starts or stops anything in this phase.
3. Owner diagnostics are separate tools that refuse unless the caller passes the existing owner check, and they return
   counts and masked employers only.
4. Outputs never contain credentials, tokens, keys, cookies, resume files, full e-mail bodies, or another member's data.
   E-mail content is summarized (sender domain, subject, classification), not quoted.
5. Revocable: the person can disconnect the assistant at any time; tokens are the platform's, never stored by us.
6. A future START/STOP tool would call the existing setAutopilotRunning (STOP honoured before every claim and at
   begin_submit; the daily cap; never resend), require an explicit confirmation in the tool call, and be added only after
   its own review.

## Read-only member tools (each wraps an existing function)

| Tool | Backed by | Returns |
|---|---|---|
| get_status | getJourney | running or stopped, setup readiness, sent today of the daily limit |
| get_stats | getHomeStats (Genesis PANEL) | applications, employer-confirmed, interviews, offers, outcomes, rates for today / 7d / 30d / all |
| list_recent_activity | getActivity | the last N events in plain sentences |
| list_needs_attention | listQuestionsPage + getFoundation + listAssessments (personal only) | what the person must do, with counts released |
| list_interviews | getScheduling + listInbox (interview classification) | interview requests and scheduled interviews (employer, role, time) |
| list_applications | getApplicationStage + appevidence reads | role, employer, status (sent awaiting confirmation / confirmed / rejected / interview / offer), date |

## Owner-only diagnostic tools (refuse for members)

| Tool | Backed by | Returns |
|---|---|---|
| get_engine_health | getQueueWatch (opswatch.functions.ts, owner-checked via is_app_owner) | last round time and result, findings by severity (counts), CI state |
| get_queue_summary | getQueueWatch (owner) | ready, parked by class, held by system (counts) |

## Lovable prompt (paste only after the Genesis UI work is published)

> Using Lovable Agent Integrations, expose an MCP server for the published app with exactly these read-only tools:
> get_status, get_stats, list_recent_activity, list_needs_attention, list_interviews, list_applications (for any active
> member) and get_engine_health, get_queue_summary (owner only). Each tool must call the existing server function named
> in docs/genesis/AGENT-INTEGRATIONS.md as the authenticated user (no service role, no direct table or SQL access) and
> return only the fields listed there. Do not add any tool that writes, sends, starts, stops or deletes. Require the
> user's own sign-in to authorize an assistant, and let the user revoke it in Settings → Connected Intelligence →
> "AI assistants with access". Before publishing, list every generated tool with its input schema and the function it
> calls, and wait for review.

## Review checklist (coordinator, before publication)
- Every tool maps to one listed function; no extra tools.
- A member token cannot read another member (test with two synthetic members).
- Owner tools refuse a member token.
- No output field contains a key, token, cookie, e-mail address other than the member's own, or file contents.
- Revocation stops access immediately.
