# Lovable: Operation Stress Test publish (30 Nov 2026) — SUPERSEDED by docs/LOVABLE-COMPLETION.md; do not apply this one

One prompt. Your interface commit d3324c4 (no AI-key step, the AI capacity
card, "confirm all") is on main but not live yet, so this publish carries it
as well.

## 1. One migration: apply it, mirror it, rescan

Apply exactly this file, as written:

- `supabase/migrations/20261201150000_urgent_notices_live.sql`

It switches on the urgent notices: an email to the person when an employer
needs them, such as an interview time or an assessment deadline. Nothing is
ever sent to an employer. Its accuracy and duplicate checks pass on every
row recorded so far, and the first reading sends at most 2 emails.

- Mirror it into `drizzle/migrations` the way earlier migrations were.
- `src/integrations/supabase/types.ts` does not change.

The opportunity-ranking migration is held in
`docs/completion/20261202130000_fit_rank_order.sql` for the owner's separate
approval: do not apply or move it.

## 2. Publish the server changes (do not edit any of them)

- **Test accounts held to test sites (`testfence`).** An account on a
  reserved test domain (`*.test`, `*.example`, `*.invalid`, `example.com`)
  can never email a real address, place a call, or reach a real employer or
  assessment.
- **Removing a person (`members.functions.ts`, `memberpurge.server.ts`,
  `memberremoval.ts`).** Every row and file of that person is removed, and
  the owner can never be removed.
- **Mail reading (`moments.ts`, `assessagent.ts`, `classify.server.ts`).** An
  "online assessment" email is recorded as an assessment, not an interview,
  and an employer's written permission for AI is understood.
- **Facts (`factgate`, `review.ts`).** "Over 18" counts as shown when the
  person's own years of experience are 18 or more.

## 3. Five interface changes

Do not modify any file in `src/lib`, `src/routes/api`, `supabase/`,
`extension/` or any `*.mjs`.

1. **Status after STOP.** Make the header state read "Stopped", not
   "○ Not started", when the person has turned START off and has any sent
   application.
2. **Member Home once applications are out.** Once any application is sent,
   replace the "Step 4 of 4" setup list on a member's Home with an Activity
   list like the owner's: sent, receipts, interviews, offers and rejections,
   newest first.
3. **Plain words on /jobs.**
   - Show plain labels instead of status words: `needs_help` becomes
     "Needs you", and `interview` becomes "Interview invited".
   - Label the bare score "match".
   - Under each item that needs the person, show its help reason in plain
     words, for example "No application form on this page" or "A human
     check stopped us; apply yourself".
4. **Sign-in when the network fails.** When the sign-in request fails with a
   network error ("Failed to fetch"), show: "Can't reach ApplyNow right now.
   Check your connection and try again."
5. **/answers intro.** Replace the intro with plain sentence case, without
   the words "agent" or "round": "ApplyNow answers from this list first.
   Questions it couldn't answer appear here; answer once and it's reused."

Change nothing else.

## 4. Before and after publishing

- Run `bun run build`, the application tests, `node unit.mjs`,
  `node uiwiring.mjs` (0 dangling) and `node schemacheck.mjs` (0 behind).
- Run the security scan. Publish only with zero findings; otherwise copy the
  exact finding into your summary.
- Publish from GitHub main at the commit that contains this file, or later.
- Report separately:
  - the migration applied, and its mirror;
  - what was built;
  - the test and scan results;
  - that the live site shows no AI-key step in onboarding.
