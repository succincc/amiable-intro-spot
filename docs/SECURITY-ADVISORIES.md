# The database advisor's 64 findings (1 Dec 2026)

Lovable's database advisor reports 64 findings in four families. Each was
enumerated on a local copy of the full current structure (production baseline
plus every migration, 20 applied in production) with catalogue queries, and
reproduced exactly: 15 + 2 + 39 + 8.

Status: the one migration below is **built and tested in isolation**. It is
not applied in production until Lovable publishes it.

| Family | Advisor | Real weakness | Intentional and safe | Action |
|---|---|---|---|---|
| Function search path mutable | 15 | 0 exploitable (hygiene) | 15 | 12 pinned by migration; 3 kept on purpose |
| Owner-rights function callable by anonymous | 2 | 0 | 2 | none |
| Owner-rights function callable when signed in | 39 | 0 | 39 | none |
| Row level security on, no rule | 8 | 0 | 8 | none |

After the migration the advisor should show 3 + 2 + 39 + 8 = 52, every one
classified here. `loadtest/advisories.test.sql` (run by loadtest.yml on the
full structure) holds these as facts: a new function or table that adds to
any family without being classified fails the build.

## 1. Function search path mutable (15)

All 15 are plain SQL functions that run with the **caller's** rights (none is
SECURITY DEFINER), and every table they read is written `public.<name>`.
Built-ins are always found first, so nothing in these bodies can be pointed
somewhere else by a session's path. The advisor flags the missing setting,
not an exploit. Every function that runs with its owner's rights (69) already
has a pinned path (`''` or `public, pg_temp`); the test checks that too.

| Function | Verdict | Evidence | Action |
|---|---|---|---|
| `workspaces_ready()` | hygiene | `select true` | pinned `''` |
| `compact_kind_of(...)` | hygiene | fully qualified; has EXISTS sub-selects, so never folded into its caller (no plan change) | pinned `''` |
| `archive_slim_due(jobs)`, `archive_mail_due(emails)` | hygiene | same | pinned `''` |
| `archive_digest(uuid,text)`, `archive_digest2(uuid,text,text,jsonb)`, `archive_next_part(uuid,text,text)` | hygiene | fully qualified aggregates / one lookup | pinned `''` |
| `archive_period_state(text)`, `archive_policy_for(bigint)`, `archive_name_pattern()`, `archive_object_path` (both) | hygiene | no table at all (text and arithmetic) | pinned `''` |
| `archive_set(uuid,text)`, `archive_set2(uuid,text,text,jsonb)` | **kept, on purpose** | not callable through the API (execute: owner role only); fully qualified. The planner folds them into the archive queries (`... join archive_set2(...) s on s.tbl = 'jobs'`): `explain` shows the Append of scans, not a Function Scan. A function with a setting of its own is never folded in, so pinning would make every archive step compute the whole set for all six tables and join it with a fixed 1000-row guess, on the largest maintenance queries of a database that is already load-limited | none; acknowledge in the advisor |
| `archive_period_bounds(text)` | **kept, on purpose** | no table; folded into `archive_set2` to a constant (the plan's "One-Time Filter"); pinned it would become a 1000-row guess inside that query | none; acknowledge |

Migration: `supabase/migrations/20261207100000_advisor_search_paths.sql`.
Only `alter function ... set search_path = ''`; no body, right, owner or
volatility changes; each statement runs only where that function exists;
applied twice cleanly.

Behaviour unchanged, proved locally on the full structure with the migration
applied: `archive.test.sql`, `archive-engine.mjs`, `adaptive.test.sql`,
`adaptive-engine.mjs`, `compact.test.sql`, `sec-isolation.test.sql`,
`removal.test.sql`, `evidence.test.sql`: all pass.

## 2. Owner-rights functions callable by anonymous (2)

| Function | Verdict | Evidence | Action |
|---|---|---|---|
| `app_uid()` | intentional | the identity helper every row rule calls; returns null with no sign-in (first statement), before any header is read | none |
| `is_active_member()` | intentional | same; false with no sign-in | none |

Why not revoke: row rules call them. Some old baseline tables still carry
the platform's default grants to anonymous (finding A3 in
`docs/completion/apx-sec.md`); today an anonymous read of those returns no
rows. With execute revoked, any rule that reaches a helper for anonymous
would raise "permission denied" instead of returning nothing, which is a
behaviour change with no security gain. The test proves both tell anonymous
nothing, also with an `x-act-as` header.

No other owner-rights function is callable by anonymous (catalogue query).

## 3. Owner-rights functions callable when signed in (39)

Each is the panel's or the engine's way to do one thing row rules cannot
express. Every one was read by hand in the earlier audit
(`docs/completion/apx-sec.md`, A2) and re-checked mechanically here: each
body tests the owner, or scopes to the caller (`app_uid()`) and, where it
writes, to an approved member.

| Group | Functions | Guard |
|---|---|---|
| Identity helpers (4) | `app_uid`, `app_uid_or_owner`, `is_active_member`, `is_app_owner` | answer only about the caller |
| Owner only (26) | `admin_overview`, `admin_reset_workspace`, `archive_apply`, `archive_orphans`, `archive_pack_lookup`, `archive_pack_orphans`, `archive_pack_record`, `archive_pack_secret`, `archive_pack_shared`, `archive_path_locked`, `archive_plan`, `archive_policy`, `archive_record`, `archive_record2`, `archive_remove`, `archive_report`, `archive_rows`, `archive_rows2`, `compact_postings`, `posting_texts_gc`, `retention_apply`, `schema_export`, `schema_report`, `storage_detail`, `storage_report`, `storage_usage` | refuse unless the caller is the owner |
| The caller's own rows (9) | `audit_past_applications`, `ensure_workspace`, `full_description`, `mail_reconcile`, `mail_refile`, `reconsider_posting`, `request_access`, `save_panel_summary`, `text_stamps` | scoped to `app_uid()`; writers also require an approved member |

Verdict: intentional. Revoking any of them breaks the panel or the engine.
`sec-isolation.test.sql` proves by behaviour that member B, a pending person
and anonymous get nothing of member A's through them.

Residual, by design until changed: the owner group is reachable by the
owner's login, which is also the engine's login. See
`docs/ENGINE-CREDENTIALS.md`.

## 4. Row level security on, no rule (8)

| Table | Holds | Verdict | Evidence |
|---|---|---|---|
| `access_attempts` | keyed hashes of who asked to join | server only | no grant to anonymous or signed-in roles |
| `archive_pack_entries`, `archive_packs`, `archive_pending`, `archive_pack_secret` | archive bookkeeping and its secret | server only; reached through owner-only functions | same |
| `call_keys` | sealed calling keys | server only | same |
| `heartbeat` | the keep-alive row | server only | same |
| `question_key_memo` | a memo with no person's data | server only | same |

Row level security with no rule means "nobody through the API", which is the
intent: only the service role and owner-rights functions reach them. The
test fails if any of them (or a new such table) is ever granted to a client
role.

## What Lovable should do

1. Publish migration #21 (`20261207100000_advisor_search_paths.sql`).
2. Re-run the advisor: 12 of the 15 search-path findings clear.
3. Mark the remaining 52 as acknowledged, with this document as the reason.
