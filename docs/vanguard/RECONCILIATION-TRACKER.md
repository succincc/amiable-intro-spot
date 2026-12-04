# Vanguard reconciliation: acceptance tracker (4 Dec 2026)

- **Branch:** `vanguard-reconciliation`, from Vanguard `e7aaa2b4`.
- **Untouched:** main `be1b9932` and `thr_dgnbrwh8qtvz`.
- **Nothing done in production:** no merge, publish, production migration, production write, application, e-mail
  or call.

**Evidence classes:**
- **BROWSER**: a real browser on the isolated local stack.
- **LOCAL-DB**: real Postgres with every migration applied.
- **PROD-RO**: a production read-only observation (logs of scheduled main-code runs, anonymous status probes).
- **UNIT**: tests and fixtures with mocks.
- **SIM**: a simulation or replay.

## Defects found and corrected
| # | Defect (evidence) | Correction | Verified by |
|---|---|---|---|
| D1 | The `external_account_connections` table is absent in production (PROD-RO probe 404). It existed only as unapplied drizzle drafts, referenced `auth.users`, and its token columns were missing from key rotation. | One additive migration `20261214100000`: references `profile(user_id)`; grants before RLS; members read non-secret columns only; writes by the trusted server only; `apply_enabled` impossible. Tokens registered in `SEALED_COLUMNS`, with standard seal labels. | LOCAL-DB: applied on the full chain and twice; 16 isolation checks (`loadtest/vanguard-tables.test.sql`). UNIT. |
| D2 | The OAuth callback fabricated the owner's act-as header. Two public routes had no proof the guard recognizes (5 security-guard failures). | `memberNamed()` in scope.server.ts, after the HMAC state and the one-time cookie; constant-time signature compare; both routes recorded in the guard with tests of their own proofs. No assertion removed. | UNIT: enginekey and owner-boundary, 32/32 |
| D3 | Phone 2.0 and the representative wrote to `job_events`, which refuses those writes (no `detail` column, 8 fixed kinds): no follow-up was ever recorded and no callback ever ran. They also read the absent `companies.domain`. | Additive `communication_actions` table (`20261214100500`) with unique (job, kind, key), plus `commactions.server.ts`: reserve before send, settle done/failed/uncertain, never retried when uncertain. The dialer claims due callbacks exactly once and places them under every existing safeguard. An unreadable record holds every action. | LOCAL-DB isolation; UNIT: 9 new tests, phone2 and representative 23/23 |
| D3b | Call restrictions failed open when their records could not be read. | Unknown counts as suppressed, so no call is placed. | UNIT |
| D3c | An autonomous referral e-mail accepted an employer name likeness ("acme" ~ acmecareers-jobs.com). | It now needs the address's site to be on record for the employer (careers site, or mail the employer sent); otherwise the member decides. | UNIT |
| D3d | Résumé attachments were a plain-text dump. | The member's own uploaded file (PDF/DOCX), read from their own row and only inside `u/<id>/resume/` (proven before reading; guard test). Without a file, the reply waits for the member. | UNIT: per-member isolation across 30 members, a cross-folder path refused |
| D4 | No CI had ever run on the Vanguard branch. | checks, loadtest and e2e run on this branch's pushes. Secrets stay main-only. | CI |
| D5 | The interface inventory was missing the new functions and component. | Added. | UNIT: sync-scripts 28/28 |
| D6 | The board-connection card showed members controls that cannot work: no platform issues candidate OAuth (Lovable's ZipRecruiter attempt got HTTP 403). | Owner-only. | UNIT, BROWSER (smoke) |
| Q1 | "Employment agreements and/or post-employment restrictions" was held although the restrictive-agreement statement settles it. | Recognized. | UNIT; accuracy 195 cases, 0 wrong |

## Question Zero: the same 584 applications (PROD-RO, scheduled pass 47202143479, certified main code, 21:01 UTC 3 Dec)
| Measure | Value |
|---|---|
| Applications read / questions / settled | 584 / 1,518 / 245 |
| Released now | 0 |
| Waiting on the person (by hardest blocker) | 547: employer-specific not safely inferable 359; genuine missing personal fact 94; recognition 76; researchable 13; previously answered 3; answerable from information on file 2 |
| Prior-employment instances | 547 (path `topic-prior`), all waiting on one unanswered item |
| **The one lever** | `standing:unlisted_employers` ("employers not on your resume") on 323 postings: answered "none" settles **at least 146 items and releases at least 62 applications** (only 162 of 323 read within the time budget) |
| Next owner items | gender 13 postings (2 release); citizenship 10 (2); contact employers 10 (1); race 6; date of birth 4; relatives' former employers 3; orientation 3 |
| I-9 document questions (11 postings) | Held by the owner's 3 Dec rule; `QZ_I9_ABILITY=1` answers them from the stated work authorization. Owner's decision. |

- **Propagation is verified (UNIT):** with the history confirmed, every plain prior-employment wording resolves "No"
  through `deduce`, the call the applier also makes. With "No" on record and nothing confirmed, every one stays the
  person's.
- **Reverted on purpose:** a change answering "…? If yes, please provide …" was undone when the held-out corpus
  produced a wrong answer. Such questions stay the person's under the established rule.
- **Not done:** the after-replay of the reconciled code on the 584 production records. A branch cannot read
  production; it needs the owner's authorization for one read-only run (see the report).

## Throughput (PROD-RO, apply round 47245340485, 01:39 UTC 4 Dec)
- 2 people in production; **autopilot is off for both**. Every lane printed "Autopilot is off — nothing will be
  applied to" (22 times).
- Rounds run hourly and end at once.
- The queued backlog is waiting for START, not stalled. Per-lane capacity and completion rates cannot be measured
  until START is pressed.

## Platforms (docs/vanguard/PLATFORMS.md)
- No board permits applying for a candidate.
- ZipRecruiter's public search: live in the engine.
- ZipRecruiter OAuth, Indeed MCP and the Monster feed: provider approval needed (requests prepared).
- LinkedIn: no candidate-side product.

## MCP (UNIT, review)
- Member tools use the caller's own token (RLS).
- Admin diagnostics run only after an owner check: aggregate counts and run status only.
- Live validation, rate limiting and redaction are present; suite 7/7.
- **Not established:** live ChatGPT/Claude connectivity. External clients need an OAuth authorization flow to obtain
  a member token.

## Certification runs (final head `8060025a`)
| Gate | Where / run | Class | Result |
|---|---|---|---|
| checks (panel, fixtures, applier on Node 20 and 22, gate-env ×3, window) | CI 47276210479 | UNIT | 8/8 jobs green |
| loadtest (every migration on real Postgres, 30-member isolation, the vanguard tables) | CI 47276210508 | LOCAL-DB | green |
| e2e (mail pipeline, assessments, applier against fixture sites) | CI 47276210416 | LOCAL-DB + SIM | green |
| Earlier heads | CI 47252498806 / 47252498871, 47267489206 / 47267489220 | UNIT, LOCAL-DB | green |
| vitest | local | UNIT | 1,411 passed |
| unit.mjs | local | UNIT | 1,586/1,586 |
| tsc / vite build | local | — | 0 errors / OK |
| accuracy.mjs | local | UNIT | 195 cases, 0 wrong |
| Production-wordings held-out corpus | local | SIM | 46 of 145 settled (was 44), 0 wrong |
| assesstest | local | BROWSER (fixture site) | 31/31 |
| vanguard-tables.test.sql | local Postgres | LOCAL-DB | 16/16 |
| smoke-ui / startcert | local stack, `f05381a9` | BROWSER | 459/459, 18/18 |
| Anonymous schema probe | production | PROD-RO | both new tables absent until Lovable applies the migrations |

- **Known and not caused by this branch:** e2e prints `FAILED` lines for owner-least-privilege `archive_rows`/`archive_rows2`. These are non-fatal and appear identically on main (runs 47191228167, 47260192015). Check migration #29 (`20261212110000`) with Lovable's verification query; the expected result is `2, 0, 1, 1`.
- **Fixed:** the e2e HireVue test hard-coded "December 3". It became stale after that date and failed on main too. It now uses a relative date.
- **Merge:** not done. The fast-forward of main (`be1b9932` → `8060025a`, 31 commits) is ready, but pushing to main was refused by this session's permission rules. It is left to the owner.
