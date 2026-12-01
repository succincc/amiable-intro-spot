-- booking_requests: one step at a time (1 Dec 2026, deep scan warning
-- lov_finding_77fdff5770e402a1, CLIENT_SIDE_AUTH). The own_rows policy lets a person
-- update their own row, and the guard held times and the press but not the order of
-- states, so a row could go from requested straight to booked and the panel would then
-- tell the person an interview was booked when nothing was. The engine (booklink.mjs)
-- only ever moves a row one step: requested -> holding -> confirming -> booked or
-- uncertain, and to stopped before the press. The guard below is the one from
-- 20261130221000_scheduling_prefs.sql copied exactly, with only the step check added.
-- Idempotent (create or replace); the trigger itself is unchanged.

create or replace function public.booking_requests_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  switched boolean;
begin
  switched :=
    exists (select 1 from public.reply_switches s where s.user_id = new.user_id and s.scheduling)
    and exists (select 1 from public.scheduling_prefs p where p.user_id = new.user_id and p.book_from_links);

  if tg_op = 'INSERT' then
    if not switched then
      raise exception 'booking from links is switched off for this person' using errcode = 'BK001';
    end if;
    if new.state <> 'requested' or new.pressed_at is not null or new.slot_start is not null then
      raise exception 'a booking request starts as requested, with no time chosen and nothing pressed' using errcode = 'BK001';
    end if;
    return new;
  end if;

  if new.user_id is distinct from old.user_id or new.message_id is distinct from old.message_id or new.link is distinct from old.link then
    raise exception 'a booking request keeps its person, its message and its link' using errcode = 'BK001';
  end if;
  if old.state in ('booked', 'cancelled', 'expired', 'uncertain') and new.state is distinct from old.state then
    raise exception 'a booking request that has ended stays as it ended' using errcode = 'BK001';
  end if;
  -- Each step only from the one before it (security finding lov_finding_77fdff5770e402a1):
  -- requested -> holding -> confirming -> booked | uncertain, and stopped, cancelled or
  -- expired only before the confirming press. A person's own write cannot skip to booked.
  if new.state is distinct from old.state and not (
       (old.state = 'requested' and new.state in ('holding', 'stopped', 'cancelled', 'expired'))
    or (old.state = 'holding' and new.state in ('confirming', 'stopped', 'cancelled', 'expired'))
    or (old.state = 'confirming' and new.state in ('booked', 'uncertain'))
  ) then
    raise exception 'a booking request moves one step at a time (% to % is not a step)', old.state, new.state using errcode = 'BK001';
  end if;
  if old.pressed_at is not null then
    if new.pressed_at is distinct from old.pressed_at then
      raise exception 'the confirming press is recorded once' using errcode = 'BK001';
    end if;
    if new.slot_start is distinct from old.slot_start then
      raise exception 'the time of a booking whose confirmation was pressed does not change' using errcode = 'BK001';
    end if;
    if new.state in ('requested', 'holding', 'stopped') then
      raise exception 'a booking whose confirmation was pressed is never tried again' using errcode = 'BK001';
    end if;
  end if;
  -- Choosing a time, and pressing: only while both switches are still on,
  -- only one of the acceptable times, and only while those are fresh.
  if new.state in ('holding', 'confirming') and (new.state is distinct from old.state or new.slot_start is distinct from old.slot_start) then
    if not switched then
      raise exception 'booking from links is switched off for this person' using errcode = 'BK001';
    end if;
    if new.valid_until is null or new.valid_until < now() then
      raise exception 'the acceptable times are stale; they are worked out again first' using errcode = 'BK001';
    end if;
    if new.slot_start is null or not (new.acceptable @> to_jsonb(extract(epoch from new.slot_start)::bigint)) then
      raise exception 'not one of the times this person may be booked into' using errcode = 'BK001';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.booking_requests_guard() from public, anon, authenticated;
