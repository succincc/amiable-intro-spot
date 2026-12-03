# Vanguard checkpoint 1 (budget: 25 credits)

Scope for this checkpoint only: job-board feasibility and the ZipRecruiter search, inside this draft. No merge, no publish, no production data, no changes to the certified screens.

## Two conflicts that need your ruling first

1. **Who may edit the engine.** The ZipRecruiter search (`zipmcp.mjs`) and the board-routing files are engine files. The project rules say the editor must not rewrite them. To expand ZipRecruiter to every member, I need your permission to edit `zipmcp.mjs`, `boards.mjs` and their tests in this draft only. Without it, I can only write the measurement and the report.
2. **Applying on job boards.** The rules say LinkedIn, Indeed, ZipRecruiter, Monster and Glassdoor are never signed into or applied on. `unit.mjs` fails the build if that comes back. I will keep that rule. "Application coverage" will mean postings sent to the employer's own form, plus the apply-yourself list. It will not mean submitting through the boards themselves.

## What I will build (in this order)

1. **Feasibility record** (no cost, a doc update): check that the official routes listed for each board still exist: the Indeed publisher/partner programme, LinkedIn's Apply Connect for partners only, ZipRecruiter's public search endpoint, and Monster's feeds. Add a short note on Sorce.jobs for comparison. Each point is marked verified (with a source) or assumed. Update `docs/BOARDS.md`.
2. **ZipRecruiter for all members:** remove the owner-only limit and keep each member's own source tick. Keep the full listing (title, company, location, pay, description excerpt, link) wherever the endpoint returns it. The search stays read-only and off by default.
3. **Coverage measurement:** extend `boardreport.mjs` to count, per member and per board, how many postings were found, sent to the employer's form, handed to the person, and left unresolved. All numbers come from the existing tables.
4. **Tests:** unit tests for the per-member gating and for keeping the listing fields, plus a fixture run with no network.

## Checkpoint report

Credits used, what works, the coverage numbers from the draft data, and a stop before the next step (assessment execution).

## Not in this checkpoint

Assessment execution, Phone 2.0, Digital Representative, MCP access, stale-queue recovery and iCIMS work.
