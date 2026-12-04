# Operation Vanguard — Checkpoint 8: Native ApplyNow Read-Only MCP Integration

## Overview
Adds a standards-compatible, remotely accessible, strictly read-only Model Context Protocol (MCP) server on ApplyNow's existing TanStack Start / Cloudflare Workers hosting infrastructure with **$0 additional mandatory cost** and no local desktop dependency.

## SDK & Infrastructure Evaluation
- **Adopted**: Official TypeScript MCP SDK (`@modelcontextprotocol/sdk@1.32.2`, MIT license) using `McpServer` and `WebStandardStreamableHTTPServerTransport` (stateless JSON-RPC over Streamable HTTP). Compatible with Cloudflare Workers / Web Standard `Request` and `Response`.
- **Reused**: Existing Supabase Auth (`supabase.auth.getUser(token)`), RLS-scoped per-member queries, `public.is_active_member()`, `public.is_app_owner()`, `readJourney`, `readHomeStats`, `actionableQuestions`, `shapePress` (`appevidence.ts`), and `shapeQueueWatch` (`opswatch.ts`).
- **Endpoint**: `POST /mcp` (`src/routes/mcp.ts`). Non-POST write/session methods (`GET`, `PUT`, `PATCH`, `DELETE`) return `405 Method Not Allowed`.

## Registered Read-Only Tools
All tools enforce `readOnlyHint: true`, `destructiveHint: false`, strict Zod input schemas (`.strict()`), bounded result limits, and output redaction:
1. `get_campaign_status` — Autopilot state, onboarding steps, truthful ApplyNow vs by-you vs employer-confirmed metrics.
2. `get_application_history` — Bounded application list with `confirm_state`, `apply_mode`, `submitted_at`, and redacted `application_evidence` summary counts.
3. `get_pending_and_blockers` — Queued/in-progress applications and blocked items grouped by `help_reason` and `ats`.
4. `get_outstanding_actions` — Actionable Questions count, open assessments, open urgent notices, and manual-attention jobs.
5. `get_interviews_and_offers` — Active interviews, offers, and scheduling `booking_requests`.
6. `get_communication_activity` — Mailbox sync status, email classification counts, and call outcome summaries (metadata only; never raw email bodies or OAuth tokens).
7. `get_engine_diagnostics` *(Administrator-only)* — Registered only when `public.is_app_owner()` returns `true` (and re-checked fail-closed in the handler). Returns `panel_summary` watchdog data and aggregate cross-member counts without member PII or credentials.

## Security & Known Limitations
- **Fail-closed auth**: Every request validates a 3-part Bearer JWT live against Supabase Auth (`getUser`) and verifies `is_active_member()`. Expired, revoked, denied, or errored sessions are rejected (`401`/`403`).
- **Rate limiting**: Per-caller sliding-window limiter (`60 req / 60s`, returning `429` + `Retry-After`). Because Cloudflare Workers isolates do not share in-memory state and the backend has no shared rate-limiting primitive yet, limits are enforced per Worker isolate.
- **No live client connectivity claim**: Protocol compatibility is verified via official `@modelcontextprotocol/sdk` `Client` + `InMemoryTransport` and Streamable HTTP JSON-RPC fixtures. Live external connectivity from ChatGPT or Claude Desktop/Web has **not** been tested (no publish or external calls in this draft).