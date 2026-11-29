set lock_timeout = '5s';
create table if not exists public.reply_switches (
 user_id uuid primary key default public.app_uid(),
 acknowledge boolean not null default false, scheduling boolean not null default false,
 verified_facts boolean not null default false, interview_details boolean not null default false,
 follow_up boolean not null default false, offer_details boolean not null default false,
 updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.reply_switches to authenticated;
grant all on public.reply_switches to service_role;
alter table public.reply_switches enable row level security;
drop policy if exists own_rows on public.reply_switches;
create policy own_rows on public.reply_switches for all to authenticated using (user_id = (select public.app_uid()) and (select public.is_active_member())) with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.reply_switches from anon;
create or replace function public.reply_switches_touch() returns trigger language plpgsql set search_path = public as $$ begin new.updated_at := now(); return new; end; $$;
revoke all on function public.reply_switches_touch() from public, anon, authenticated;
drop trigger if exists trg_reply_switches_touch on public.reply_switches;
create trigger trg_reply_switches_touch before insert or update on public.reply_switches for each row execute function public.reply_switches_touch();
create or replace function public.reply_switches_profile_gone() returns trigger language plpgsql security definer set search_path = public as $$ begin delete from public.reply_switches where user_id = old.user_id; return null; end; $$;
revoke all on function public.reply_switches_profile_gone() from public, anon, authenticated;
drop trigger if exists trg_reply_switches_profile_gone on public.profile;
create trigger trg_reply_switches_profile_gone after delete on public.profile for each row execute function public.reply_switches_profile_gone();
alter table public.emails add column if not exists reply_kind text;
alter table public.emails drop constraint if exists emails_reply_kind_check;
alter table public.emails add constraint emails_reply_kind_check check (reply_kind is null or reply_kind in ('acknowledge','scheduling','verified_facts','interview_details','follow_up','offer_details'));
alter table public.emails add column if not exists reply_plan jsonb;