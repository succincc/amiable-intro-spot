# Lovable: release C, home city, remote only, titles and the two U.S. work questions (1 Dec 2026)

One prompt, for the publish after release B is healthy. Release C is the
branch `fc/relc2` (main + `fc/relc`); the coordinator merges it to main
before this is pasted. Do the four parts in order.

## 1. Two migrations: apply, mirror, regenerate the types

Apply exactly these two files, as written, in this order. Each one can
safely be applied twice.

1. `supabase/migrations/20261203120000_remote_only_choice.sql`
   - Adds `search_config.remote_only boolean not null default false`: the
     person's explicit choice of remote work only. `remote_ok` (remote
     welcome) is NOT remote only, and nothing is changed for anybody.
2. `supabase/migrations/20261203120500_sensitive_facts_unknown.sql`
   - Sensitive facts are unknown until the person says them: drops the
     defaults of work authorization, sponsorship and the four
     self-identification columns, and clears only a former default that
     nobody confirmed (never a value the person gave or confirmed).
   - It keeps the record of past applications whole
     (`default_withdrawn`, `audit_past_applications`). The profile's
     confirmation trigger is paused for that one statement only.
   - People already started keep running; only postings that ask an
     unknown fact wait, and they go back to the queue as soon as the person
     answers.

Do NOT apply `supabase/migrations/20261201150000_urgent_notices_live.sql`.

Then mirror both into `drizzle/migrations` and regenerate
`src/integrations/supabase/types.ts`; `node schemacheck.mjs` must say
"0 behind" (`search_config.remote_only`).

## 2. Publish the server changes (do not edit any of them)

- `src/lib/journey.ts`, `journey.server.ts`: START needs a home city and
  state the search can place, or the remote-only choice; and the two U.S.
  work questions answered by the person.
- `src/lib/setup.functions.ts`: `titleSuggestions()` and `addTitle({ title })`.
- `src/lib/workauth.functions.ts`: `confirmWorkAuthorization({ authorized,
  sponsorship })` and `sensitiveProvenance()`.
- `src/lib/titlerank.ts`, `titles.server.ts`, `provenance.ts`, `review.ts`.

## 3. Five interface changes

Do not modify any file in `src/lib`, `src/routes/api`, `supabase/` (apart
from part 1), `extension/` or any `*.mjs`.

1. **Home city first (setup step 3, `search-essentials.tsx`).** If it is
   not already live from the completion publish: put "Home city" first,
   with the note "On-site jobs are only found near where you live."
2. **Remote only.** Directly under the home city, a switch "I only want
   remote jobs" saved to `search_config.remote_only` with the existing
   search-settings save (it is the person's own row). Off by default. When
   it is on, the home city stops being required and the note reads "Only
   remote jobs will be searched; add a home city to see on-site jobs too."
   Show the same switch in Settings, beside the radius. "Remote welcome"
   (`remote_ok`) stays as it is and is a different setting.
3. **Title suggestions (setup step 3 and Settings, under the titles).**
   - Call `titleSuggestions()` from `@/lib/setup.functions` (query key
     `["title-suggestions"]`). When it returns titles, show "More titles
     that match your resume" and one chip per title with a "+"; pressing a
     chip calls `addTitle({ title })`, then refetches the titles and
     `["title-suggestions"]`. Nothing is added without a press.
   - When it returns none, show nothing.
4. **The two U.S. work questions, asked separately (START and Settings).**
   - When `getJourney()` lists either question among START's missing items,
     show them as two separate Yes / No questions, never combined and with
     nothing pre-selected:
     "Are you currently authorized to work in the United States?" and
     "Will you now or in the future require employer sponsorship for
     employment authorization?"
   - Each press calls `confirmWorkAuthorization({ authorized })` or
     `confirmWorkAuthorization({ sponsorship })` with "Yes" or "No"; on
     `ok: false` show its `message`; on success refetch the journey.
   - Under them, one line: "Asked only about the United States. A question
     about another country is always asked separately."
5. **Who said each sensitive fact (Settings, beside each of work
   authorization, sponsorship, citizenship, veteran status, disability,
   gender, race).** Call `sensitiveProvenance()` (query key
   `["sensitive-provenance"]`) and show a small muted label from its
   `provenance[field]`: `user_entered` "You entered this", `user_confirmed`
   "You confirmed this", `unknown` "Not confirmed yet: forms that ask
   wait for you". Never show a value as confirmed when the label is
   `unknown`.

Change nothing else.

## 4. Before and after publishing

- Run `bun run build`, the application tests, `node unit.mjs`,
  `node uiwiring.mjs` (0 dangling) and `node schemacheck.mjs` (0 errors,
  0 behind).
- Run the security scan. Publish only with zero findings; otherwise copy
  the exact finding into your summary.
- Publish from GitHub main at the commit that contains this file, or later.
- Report separately: the two migrations applied and mirrored (and
  20261201150000 left unapplied); the types regenerated; the build, test
  and scan results; that START for a person with no home city and remote
  only off lists "your home city and state (or choose remote only)"; that
  the two U.S. questions appear as two questions with nothing selected for a
  person who never answered them; and that Settings shows "Not confirmed
  yet" beside each sensitive fact nobody confirmed.
