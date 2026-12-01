-- ============================================================================
-- The person's work availability, confirmed once by them (decision 1 of
-- 1 Dec 2026): the days, the times of day, the hours a week, full-time or
-- part-time, overtime, travel, a rotating schedule. The applier answers a
-- form's availability question only from this, and only once it is
-- confirmed (availprofile.mjs); until then such a form waits for the person.
-- Nothing is assumed for anybody ("Any Day / Any Time" is no longer ticked).
--
-- Two columns on the person's own profile row, under its row-level
-- security as it stands: written by src/lib/workavailability.functions.ts
-- with the person's own session, read by the applier with theirs.
--   work_availability     a JSON object (shape in availprofile.mjs), or null
--   work_availability_at  when the person confirmed it; null = not confirmed
--
-- Additive and idempotent: nullable columns with no default (no table
-- rewrite), a check that the value is an object, added once. No function,
-- no trigger, no grant changed. The applier and the panel feature-detect
-- the columns and behave as before without them (the posting waits).
-- ============================================================================

set lock_timeout = '5s';

alter table public.profile add column if not exists work_availability jsonb;
alter table public.profile add column if not exists work_availability_at timestamptz;

do $$ begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'profile_work_availability_object'
       and conrelid = 'public.profile'::regclass
  ) then
    alter table public.profile
      add constraint profile_work_availability_object
      check (work_availability is null or jsonb_typeof(work_availability) = 'object');
  end if;
end $$;

comment on column public.profile.work_availability is
  'The person''s own work availability (days, shifts, hours, full/part-time, overtime, travel, rotating): availprofile.mjs. Answered from only once work_availability_at is set.';
comment on column public.profile.work_availability_at is
  'When the person confirmed work_availability; null means not confirmed, and forms that ask wait for them.';
