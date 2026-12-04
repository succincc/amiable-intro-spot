# Indeed, LinkedIn, ZipRecruiter, Monster: what can legitimately be integrated (4 Dec 2026)

Researched from the providers' own documentation, as search results indexed it on 4 Dec 2026 (this build machine
cannot open the providers' hosts). Nothing here bypasses a sign-in, a CAPTCHA or a platform's terms, and none of it
signs in to or automates a member's board account (the owner's standing rule; each board's terms).

| | ZipRecruiter | Indeed | LinkedIn | Monster |
|---|---|---|---|---|
| **Discovery** a third party may use | Official MCP "Job Search" connector for AI assistants: live listings, search by role, location and pay ([docs](https://www.ziprecruiter.com/partner/documentation/mcp-connector/)). Endpoint `api.ziprecruiter.com/mcp`, OAuth (third-party report). Its public search is **already in the engine** (zipmcp.mjs, employer names only). | Official MCP server, **beta**, read-only (search, job details, company info, links) ([docs](https://docs.indeed.com/mcp)). Its hosted endpoint is per client (`mcp.indeed.com/claude/mcp`): Indeed chooses the platforms. | None for third parties (the job-postings API is the employer/ATS side). | Job Search API (`api.jobs.com`, token) and XML/JSON publisher feeds, by agreement ([partner](https://partner.monster.com/job-search)). No self-serve sign-up found. |
| **Candidate account connection** | OAuth for AI-assistant clients (Claude directory, ChatGPT app) ([Claude](https://claude.com/marketplace/connectors/ziprecruiter), [ChatGPT app](https://www.ziprecruiter.com/blog/chatgpt-app/)). ApplyNow as a client (its Client ID Metadata Document at `/api/public/oauth-client-metadata`): Lovable's attempt was **refused with HTTP 403** (external-accounts.ts note), so ZipRecruiter's approval is required. | OAuth, for Indeed-selected clients only. | None for candidates. | None. |
| **Application for the candidate** | No. The job seeker applies on ZipRecruiter themselves. | No. Indeed Apply / Job Sync are for approved ATS and employer partners (about six weeks after approval; [guide](https://100hires.com/indeed-api.html)). | No. Apply Connect delivers applications into an **ATS** for employers, and needs LinkedIn Talent Solutions partner status ([Apply Connect](https://learn.microsoft.com/en-us/linkedin/talent/apply-connect)). | No. Real Time Posting is employer-side posting. |
| **Authorization needed** | None for the public search (in use). The OAuth connector needs ZipRecruiter to accept ApplyNow as a client. | Indeed would have to add ApplyNow as an MCP client (no public program found). | Talent Solutions partnership, and it is employer-side only. | A Monster partner/publisher agreement. |
| **Engine readiness** | Public search: live (feeds.mjs → zipmcp.mjs, the scheduler). OAuth path: built (external-accounts.*), owner-only, `apply_enabled` impossible by database trigger. | Card entry only. | Card entry only. | Card entry only. |
| **Can it be completed now?** | Public search: **done**. Personal OAuth: only after ZipRecruiter accepts the client (owner test below). | No: needs Indeed's selection. | No candidate-side product exists. | No: needs an agreement. |
| **Strongest employer-direct alternative** | Already built: board postings are routed to the employer's own application (boardpass.mjs). The scheduler's 28k-board MIT ATS catalog widens it. | Same. | Same. | Same. |

## What this means for ApplyNow
- No board permits a third party to apply for a candidate. The board objective closes as **discovery from the boards, and
  application on the employer's own site**. That is already the engine's route, and Vanguard's catalog widens it.
- The one candidate-side connection worth testing is ZipRecruiter's OAuth MCP. It adds personalised search only; the
  public search already gives the employer names.

## Owner actions (only if you want these)
1. **ZipRecruiter OAuth test** (after the reconciled migration 20261214100000 is applied and published): Settings →
   Account → Connected platforms (owner only) → ZipRecruiter → Connect. If ZipRecruiter refuses the client, request
   access through ZipRecruiter's partner documentation page above. Say: "ApplyNow, a job-seeker assistant, requests
   OAuth client access to the Job Search MCP connector for its members' own searches. Read-only; no application
   submission." Give the redirect URL `https://applynow.lol/api/public/accounts/callback` and the client metadata URL
   `https://applynow.lol/api/public/oauth-client-metadata`.
2. **Indeed:** ask Indeed (docs.indeed.com/mcp) to add ApplyNow as an MCP client, with the same read-only description.
   There is no published program; approval is Indeed's choice.
3. **Monster:** ask partner.monster.com for publisher feed access (read-only job search), if wanted for discovery.
4. **LinkedIn:** nothing to request; no candidate-side product exists.
