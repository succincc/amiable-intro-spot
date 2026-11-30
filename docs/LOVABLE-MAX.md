# Lovable: Operation Maximum Performance publish (30 Nov 2026)

One prompt. The previous one (`docs/LOVABLE-CRON-AUTH.md`) is applied, and
your interface commit 9af8b93 is on main but not yet live. This publish
carries it too.

## 1. No migrations

Do not create, apply or change any file in `supabase/migrations` or
`drizzle/migrations`. `node schemacheck.mjs` must say "0 behind".
`20261201150000_urgent_notices_live.sql` stays unapplied unless the owner
tells you otherwise in a separate message.

## 2. Publish the server changes (do not edit any of them)

- **No AI key needed.** `journey.ts` and `journey.server.ts`: START no
  longer requires a personal key; the shared free allowance is split fairly
  (`provision.ts`, `provision.functions.ts`). Personal details are replaced
  with placeholders before any model call (`deident.ts`).
- **Review.** `review.functions.ts` adds `confirmShownFacts`;
  `answerpath.ts` and `questionnaire.ts` read more prior-employment
  wordings and re-queue a posting once its questions are really answered.
- **Mail.** `receiptmatch.ts` and `email.server.ts` place more employer
  receipts. A receipt only ever confirms; it never resends.

## 3. Three interface changes

Do not modify any file in `src/lib`, `src/routes/api`, `supabase/`,
`extension/` or any `*.mjs`.

1. **Onboarding without an AI key.**
   - In `src/components/mission-control/journey-home.tsx`, remove the
     `aiKeyPre`/`needsAiKey` block and its `<AiKey primaryOnly />` step.
     `getJourney` no longer returns an "aikey" precondition.
   - In `start-card.tsx`, stop passing `mustHaveOwnKey`, and hide any step
     whose `key === "aikey"`.
   - On `/settings`, move `<AiKey />` (both parts) into a collapsed section
     at the bottom titled "Advanced settings", with the heading "Your own AI
     key (optional)" and this line: "Not needed. ApplyNow uses its shared
     free allowance for everyone; a key of your own only adds to your own
     allowance."
   - Remove any wording that says a key is required, "three minutes" or
     "before START".
   - Onboarding is then exactly six steps: Create account, Upload resume,
     Connect email, Choose job preferences, Confirm essential information,
     START.
2. **AI capacity card for the owner.**
   - On `/admin` (owner only), add a card "AI capacity" that calls
     `provisionReport()` from `@/lib/provision.functions`: POST, no input,
     query key `["provision-report"]`, no refetch on focus.
   - If it returns `ok: false`, show the message.
   - Otherwise show one row per provider: its name; a state badge (valid
     green, quota-exhausted amber, outage amber, revoked red, not set grey);
     and `perDay` followed by "/day documented".
   - Below the rows, show the line "Pool: {poolPerDay}/day ·
     {activePeople} people · {sharePerPerson} each · {peopleWithOwnKey} with
     their own key".
   - Then a small table from `capacity`: people; requests each; applications
     with AI help each; what runs without AI.
   - End with "Estimated cost: $0".
   - Never show or ask for a key.
3. **Confirm the assumed facts at once.**
   - In `src/components/mission-control/review-card.tsx`, the group
     "Assumed on your behalf: please confirm" holds items with
     `source === "fact"` and a reason other than `selfid_preference`. Add one
     button above that list, shown only when the group has 2 or more items:
     "These are all correct — confirm all".
   - On press, call `confirmShownFacts` from `@/lib/review.functions` through
     `useServerFn`, with
     `{ data: { items: groupItems.filter(i => (i.onFile ?? "").trim()).map(i => ({ key: i.key, answer: i.onFile })) } }`.
   - On `ok`, show "Confirmed {saved}; {reconsidered} applications back in
     the queue" and refetch the `["review"]` and `["knowledge"]` queries.
   - On `ok: false`, show `message`.
   - Keep every per-item confirm, edit and skip as it is.

Change nothing else.

## 4. Before and after publishing

- Run `bun run build`, the application tests, `node unit.mjs`,
  `node uiwiring.mjs` (0 dangling) and `node schemacheck.mjs` (0 behind).
- Run the security scan. Publish only with zero findings; otherwise copy
  the exact finding into your summary.
- Publish from GitHub main at the commit that contains this file, or later.
- After publishing, sign up as a new test person (not the owner) and check
  that onboarding never asks for an API key. Then delete that test person
  from `/admin`.
- In your summary, report separately: what was built, the test and scan
  results, and the onboarding check.
