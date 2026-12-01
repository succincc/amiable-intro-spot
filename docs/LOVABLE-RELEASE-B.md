# Lovable: release B, the availability card (1 Dec 2026)

One prompt. Release B's engine is already on main (a19985c, hotfix cf45230).
This publish adds its one migration and the card a person answers once.
Do the three parts in order.

## 1. One migration: apply, mirror, regenerate the types

Apply exactly this file, as written. It can safely be applied twice.

1. `supabase/migrations/20261203100000_work_availability.sql`
   - Adds `profile.work_availability` (a JSON object, checked to be one)
     and `profile.work_availability_at` (when the person confirmed it).
   - No function, no trigger, no policy and no grant change. Nothing is
     filled in for anybody: an empty value means "not confirmed yet", and
     the engine then never assumes "any day, any time".

Do NOT apply `supabase/migrations/20261201150000_urgent_notices_live.sql`.

Then:

- Mirror the file into `drizzle/migrations` the way earlier migrations
  were mirrored.
- Regenerate `src/integrations/supabase/types.ts` from the database.
  `node schemacheck.mjs` must say "0 behind" for `profile.work_availability`
  and `profile.work_availability_at`.

## 2. One interface change: "When can you work?"

Do not modify any file in `src/lib`, `src/routes/api`, `supabase/` (apart
from part 1), `extension/` or any `*.mjs`.

On the Questions page (`src/routes/_authenticated/review.tsx`), above the
existing questions card, add a card "When can you work?" in a new
component `src/components/mission-control/availability-card.tsx`.

- Data: `getWorkAvailability()` and `setWorkAvailability(...)` from
  `@/lib/workavailability.functions` through `useServerFn`. Query key
  `["work-availability"]`, no refetch on focus.
- The card shows, with nothing pre-selected:
  - Days: seven toggles, Mon to Sun.
  - Times of day: Morning, Afternoon, Evening, Overnight.
  - Hours a week: two number boxes, "from" and "to" (1-80).
  - Full-time, Part-time, Overtime, Rotating shifts: four Yes / No choices.
  - Travel: None / Some / Frequent.
- A "Confirm" button saves with `setWorkAvailability({ days, shifts,
  hours: { min, max }, full_time, part_time, overtime, rotating, travel })`
  with days as `mon`..`sun`, times as `morning` / `afternoon` / `evening` /
  `overnight` and travel as `none` / `some` / `frequent`. On `ok: false`
  show its `error` under the button; on success refetch
  `["work-availability"]` and show "Confirmed <date>" from `confirmedAt`.
- If `ready` is false, show "This turns on once the owner publishes it." and
  disable Confirm.
- One line under the title: "Applications ask when you can work. ApplyNow
  answers only from what you tick here, and asks you when a form needs
  something you have not said." When `waitingPostings` is above 0, a
  small badge "N applications waiting on this". Under the form, list the
  `does` lines and the `never` lines as two short plain lists.
- Never offer an "Any day / Any time" shortcut: the person ticks what is
  true.
- Loading: a skeleton. Error: the error line with "Try again". Works on a
  phone (stack the groups under 640px).

Change nothing else.

## 3. Before and after publishing

- Run `bun run build`, the application tests, `node unit.mjs`,
  `node uiwiring.mjs` (0 dangling) and `node schemacheck.mjs` (0 errors,
  0 behind).
- Run the security scan. Publish only with zero findings; otherwise copy
  the exact finding into your summary.
- Publish from GitHub main at the commit that contains this file, or later.
- Report separately: the migration applied and mirrored (and 20261201150000
  left unapplied); the types regenerated; the build, test and scan results;
  that the Questions page shows the card with nothing ticked for a person
  who has never confirmed; and that after one Confirm the card shows
  "Confirmed <date>".
