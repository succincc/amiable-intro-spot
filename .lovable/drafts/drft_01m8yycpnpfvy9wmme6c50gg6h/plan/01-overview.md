# Vanguard checkpoint 1 (budget: 25 credits)

Scope for this checkpoint only: job-board feasibility and the ZipRecruiter search, inside this draft. No merge, no publish, no production data, no changes to the certified screens.

## Rulings applied

- You've allowed engine edits in this draft only: `zipmcp.mjs`, `feeds.mjs`, `boards.mjs`, `boardroute.mjs`, `boardpass.mjs`, `boardreport.mjs`, and their tests and settings. I'll edit only the files this checkpoint needs.
- Submitting on a board itself stays separate from sending to the employer's own form. Board submission is used only where the board officially allows it. The record will name each external approval that board access needs.

## What I will build (in this order)

1. **Feasibility research:** for Indeed, LinkedIn, ZipRecruiter and Monster, check their APIs, connectors, publisher and partner programmes, and documented third-party integrations. Find what caused ZipRecruiter's earlier refusal on GitHub's servers (HTTP 403) and what hosting it requires. Check where Sorce.jobs gets its Monster coverage (direct link, third-party feeds or employer sites) and which open-source tools are worth using. Each point is marked verified (with a source) or assumed. All of it goes into a short section of `docs/BOARDS.md`.
2. **ZipRecruiter for all members:** each of the 30 approved members gets their own search, built from their own search settings. The search filters by eligibility, area and distance, employment type, pay, and how fresh the posting is. Duplicates are removed against postings already found. Every listing field the endpoint returns is kept. The search stays read-only and stays behind the existing switches.
3. **Coverage measurement:** extend `boardreport.mjs` to count, per member and per board, how many postings were found, sent to the employer's form, handed to the person, and left unresolved. All numbers come from the existing tables.
4. **Tests:** unit tests for the per-member gating and for keeping the listing fields, plus a fixture run with no network.

## Checkpoint report

Credits used, what works, the coverage numbers from the draft data, and a stop before the next step (assessment execution).

## Not in this checkpoint

Assessment execution, Phone 2.0, Digital Representative, MCP access, stale-queue recovery and iCIMS work.
