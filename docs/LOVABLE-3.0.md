# Lovable: publish after the security correction (30 Nov sprint)

Everything in `docs/LOVABLE-SECURITY.md` is already applied (migration
`20261130160000`, mirrored as `0084`). This file is what comes next. Do the
three parts in order. Do not modify any file in `src/lib`, `src/routes/api`,
`supabase/migrations`, `extension/` or any `*.mjs`.

Parts 1 and 2 may be published as soon as they are done; Part 3 is larger and
may follow in its own publish.

## Part 1: migrations (apply, mirror, regenerate types, rescan)

Apply these eight, in this order, exactly as they are:

1. `supabase/migrations/20261130161000_audit_leaves_out_by_hand.sql`
2. `supabase/migrations/20261130170000_sent_by.sql`
3. `supabase/migrations/20261130190000_discovery_source_kinds.sql`
4. `supabase/migrations/20261130200000_board_credentials_removed.sql`
5. `supabase/migrations/20261130200500_board_routes_wider.sql`
6. `supabase/migrations/20261130220000_urgent_notices.sql`
7. `supabase/migrations/20261130221000_scheduling_prefs.sql`
8. `supabase/migrations/20261130222000_assessment_deadlines.sql`

Number 4 is **destructive and cannot be undone**: it deletes every stored
job-board sign-in (rows of `site_accounts` whose host is LinkedIn, Indeed,
ZipRecruiter, Monster or Glassdoor), for every person, and adds a check that
refuses new ones. The owner approved exactly this on 29 Nov 2026. It touches
no other row; an employer's own portal sign-in is kept. Copy the one NOTICE
line it raises ("job board sign-ins removed: N row(s) …", counts only) into
your summary.

The other seven add columns, tables, checks and functions and change no
existing row. Each of the eight can be applied twice without harm.

Then:

- Mirror all eight into `drizzle/migrations` the way `0084` was mirrored.
- Regenerate `src/integrations/supabase/types.ts`. It must then include the
  tables `board_search_log`, `urgent_notices`, `notice_prefs`,
  `scheduling_prefs`, `booking_requests`; the columns
  `assessments.final_reminded_at`, `nudges`, `nudged_at`, `due_from`,
  `closed_reason`; and the functions `is_board_host` and
  `urgent_notices_live`. `node schemacheck.mjs` should then say "0 behind".
- Run the security scan. Every function these migrations make follows the
  rule the last finding set: no dynamic SQL (`EXECUTE`), no temporary
  tables, a fixed `search_path`, nothing open to anonymous visitors. If the
  scan reports anything about a database function or a table's access, do
  not publish; copy the exact text of the finding into your summary.

What the eight do, in one line each:

1. The private "review past applications" list leaves out applications the
   person made themselves.
2. An application the person made themselves is not counted against the
   daily cap, and is never claimed or sent by ApplyNow.
3. Discovery sources may be of three more kinds (education, health, staffing).
4. Stored job-board sign-ins removed and refused from now on (see above).
5. Glassdoor is treated as a job board like the other four; a small log of
   how ZipRecruiter's read-only search answered (counts only).
6. A record of employer messages that cannot wait, and each person's notice
   settings. Nothing is sent or shown yet: `urgent_notices_live()` answers
   false until a later migration switches it on.
7. Each person's scheduling preferences, and booking requests guarded by the
   database. Booking from links is off.
8. Assessment deadlines, two more kinds that are always the person's own
   (background check, reference check), and "done by me".

## Part 2: small fixes to what is there today

Build each of these as written, in this order.

1. **Job boards (three prompts).** `docs/BOARDS.md`, section "For Lovable
   (the interface; exact prompts)": prompts 1, 2 and 3 (Glassdoor's label and
   the "opened" mark on the apply-yourself card; the sentence in
   `search-essentials.tsx`; the line under the saved-account form).
2. **Discovery (two prompts).** `docs/DISCOVERY.md`, section "Lovable
   prompts": the discovery card's new columns, and the three new source
   kinds with the warning for addresses that are never read.
3. **Voluntary self-identification in the review card (one prompt).**
   `docs/DEFAULTS.md`, "Lovable prompt (review card)": items whose `reason`
   is `selfid_preference` shown in their own group, never pre-selected.
4. **What cannot wait, scheduling and assessments (six prompts).**
   `docs/LOVABLE-COMMS.md`, prompts 1 to 6.

5. **A sent application's note is not an error (one prompt).** "In
   `src/routes/_authenticated/jobs.tsx`, where a job's `last_error` is
   rendered: when `j.status` is `applied`, `interview`, `offer` or
   `rejected`, use `text-muted-foreground break-words` instead of
   `text-destructive`. On a sent application it is a note about how it was
   sent, not a failure. No other change."

After these, `node uiwiring.mjs` should say "0 dangling" and list at most
`removeSiteAccount` as a server function no page calls (Part 3 gives it its
button).

## Part 3: the interface overhaul

`docs/UI-OVERHAUL.md` is the whole brief: upload a resume, connect email,
choose preferences, confirm information, press START; a home that shows what
needs the person first; every diagnostic moved to Advanced with nothing
removed; every control tied to the backend named for it; phone first.

Paste its prompts A, B, C, D, E and F (section 17), one at a time, in that
order. After each, check section 16 (acceptance) for the pages it touched.
The eleven defects in section 13 are fixed on the way by the prompts that
name them. Two of them matter most for truthfulness:

- Home and Advanced must never show an application the person made
  themselves as one ApplyNow sent (section 12).
- No text may say "coming soon": where a server function answers
  `ready: false`, say it is not set up on this account yet.

The extension download (`public/applypilot-extension.zip`, version 1.4.2)
ships as it is and stays labelled optional.

## When you are done

Run `bun run build`, the application tests and `node unit.mjs`. Publish from
GitHub main at the commit that contains this file (or later). In your
summary say, separately: which migrations were applied and mirrored; the
NOTICE line of migration 4; the security scan's result; which prompts of
Parts 2 and 3 were built; and whether the live site was checked after
publishing.
