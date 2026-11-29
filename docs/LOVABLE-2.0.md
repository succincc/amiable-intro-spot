# Lovable: ApplyNow 2.0 publish

First do everything in `docs/LOVABLE-NEXT.md` if it is not published yet
(its six migrations of 29 Nov and its five UI changes). Then apply these four
migrations, in this order, and regenerate `src/integrations/supabase/types.ts`:

1. `supabase/migrations/20261130110000_board_routes.sql`
2. `supabase/migrations/20261130120000_discovery_rounds.sql`
3. `supabase/migrations/20261130130000_assessment_agent.sql`
4. `supabase/migrations/20261130140000_candidate_knowledge.sql`

After regenerating, `node schemacheck.mjs` should report 0 behind and
`node uiwiring.mjs` should list fewer uncalled server functions as each
change below lands. Do not modify any `src/lib` file. The extension zip
(`public/applypilot-extension.zip`, version 1.4.1) ships as it is.

## 1. Job boards: remove the board logins, add the "Apply yourself" list

In Mission Control, remove the "job board logins (LinkedIn, Indeed,
ZipRecruiter)" card (`board-logins-card.tsx`) and its use. In Settings,
remove the "session cookies JSON for linkedin.com, indeed.com, or
ziprecruiter.com" field and the "Sync Board Sessions" mention. In the sources
list, remove "linkedin" and "indeed". Label "ziprecruiter" as: "ZipRecruiter
search (read-only, no account): finds which employers are hiring; ApplyNow
never applies on ZipRecruiter." Add one line under the sources: "ApplyNow
never signs in to or applies on LinkedIn, Indeed, ZipRecruiter or Monster.
Postings found there are applied to on the employer's own site when
possible, otherwise listed for you to apply yourself."

Add an "Apply yourself (job boards)" list: the person's jobs with
`status = 'needs_help'` and `help_reason = 'apply_yourself'`, joined to
`board_routes` on `job_id` (columns `board`, `handoff`, `opened_at`). Each
row: title, company and the board label; an "Open posting" button that opens
`handoff.open_url` in a new tab and sets `board_routes.opened_at = now()` for
that `job_id`; the tailored resume download when `handoff.resume =
'tailored'`, otherwise "resume on file"; each item of `handoff.ready` as
"question: answer" with a copy button and its `from` label;
`handoff.to_answer` under "You answer these on the board"; `jobs.last_error`
as the explanation. Offer "I applied" / "Not applying" via
`recordHandledMyself` (`@/lib/journey.functions`). Show `help_reason`
`apply_yourself` elsewhere as "Apply on the job board yourself".

## 2. Discovery sources and the discovery card

In Settings add a "Discovery sources" card that lists, adds, edits and
deletes the signed-in person's rows in `discovery_sources` (authenticated
client only). Fields: `url` (must start with https://), `kind` (select: rss,
atom, xml, json), `source_kind` (select: government, association, board,
feed), `label` (optional, 120 characters max), `enabled` (switch), and under
"Advanced" an optional `field_map` JSON editor that must be an object. Show
the database's error text if it refuses a row. Note: "Read every six hours.
Postings are saved only once the owner turns discovery saving on."

On the Dashboard add a "Discovery (last 14 days)" card reading the person's
`discovery_rounds` rows where `started_at` is within 14 days. Sum `by_source`
per key and show one row per source kind with columns: listed, set aside
before a page was fetched (`listed_out`), eligible, merged (same job as
another source), already held (`held`), qualified, saved. Below it the top 10
of the summed `systems` and of `unfamiliar` as name and count. If any row has
`mode = 'report'`, show the badge "Report only: nothing saved yet". If the
table is missing, show "Not set up yet".

## 3. Assessments card and calls

On the dashboard Assessments card (rows from `listAssessments`), per
assessment show: provider (`provider`) and kind (`test_kind`, in plain
words); "Who does it" from `executor`: person = "Yours to take", form_engine
= "Being filled from your verified answers" (never show "agent"); the reason
from `executor_reason` in plain words; from `brief`: `what`, `format`,
`time_limit` with "(from the invitation)" or "(provider's usual)" per
`time_from`, `due`, `steps` as a list, and `employer_says` quotes labelled
"The employer's words"; status, with "Done" plus `completed_by` in plain
words; "Your application was resumed" when `resumed_at` is set. Every new
field is optional; hide what is missing.

In Settings → Calls, add "Where calls are placed" (a select of US state codes
plus "US"), passed as `call_jurisdiction` to `saveCallingKeys`, and show
`callingStatus().jurisdiction`. Under it: "Every call says it is an
automated assistant calling on your behalf and that it is recorded; where
every party must agree, or when this is unset, the employer is invited to say
no." Note: "Phone calls cost money through your own accounts; free: rehearse
calls in the browser, or use the call sheet to phone yourself."

## 4. "What we know about you" in the review card

In `src/components/mission-control/review-card.tsx`, add a section "What we
know about you" inside the existing ReviewCard Section, below the item
groups (no new page or route, no change to how items are listed or saved).
Load `getKnowledge` from `@/lib/knowledge.functions` with useServerFn +
useQuery, queryKey ["knowledge"], staleTime 30_000; after a review item is
saved, refetch ["knowledge"] as ["review"] is refetched. The result is
`{ ready, builtAt, summary, askNow }`:

- If ready is false or summary is null: one muted line "Your summary appears
  after the next applying round." and nothing else.
- Otherwise three collapsible lists, closed by default, each with its count:
  "You told us" = summary.verified; "Worked out from what you told us" =
  summary.derived; "Not known yet" = summary.unknown. Each entry: entry.label
  in medium weight, then ": " + entry.value if present; under it in small
  muted text entry.why if present and each line of entry.evidence as a short
  list. Wrap long text; never truncate.
- Below the lists: "Last read " + builtAt as a relative time (omit when null).
- If askNow is non-empty, one line above the lists: "{askNow.length} fact(s)
  below would let waiting applications go: answer them once in
  "Applications waiting on you"." Do not render askNow items yourself.

Never show summary.missing as inputs; show nothing about date of birth.
Existing styles, mobile first, collapsible triggers at least 44px tall,
buttons with aria-expanded.

## 5. The simplified journey (docs/UI-PLAN.md)

Build the three prompts in `docs/UI-PLAN.md` exactly: the 6-step onboarding
from `getJourney` (reusing the existing resume, Gmail, search and ReviewCard
controls, START disabled until `canStart`, START/STOP through
`setAutopilotRunning`); the mobile-first home after START (`getActivity`
counters and feed, per-kind actions); and the `/advanced` page receiving every
existing technical control, with nothing removed and the extension download
labelled optional.
