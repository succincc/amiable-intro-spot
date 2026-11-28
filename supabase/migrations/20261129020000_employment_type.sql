-- ============================================================================
-- Employment type: what each posting offers, and what each person wants.
--
--   jobs.employment_type            the posting's types, in employment.mjs's
--                                   words; null = not looked at yet, {} =
--                                   looked at, none stated
--   search_config.employment_types  the person's choices; null or {} = none
--                                   chosen, and then nothing is filtered
--   search_config.employment_unknown  keep postings whose type is not
--                                   stated (default yes)
--
-- Nobody's postings change on applying this: no one has chosen yet. When a
-- person's choices change, what was set aside for its type is looked at
-- again (status back to new), and only that person's.
-- ============================================================================

set lock_timeout = '5s';

alter table public.jobs add column if not exists employment_type text[];
alter table public.search_config add column if not exists employment_types text[];
alter table public.search_config add column if not exists employment_unknown boolean not null default true;

do $$ begin
  alter table public.jobs add constraint jobs_employment_type_known
    check (employment_type is null or employment_type <@ array['full_time','part_time','contract','temporary','seasonal','internship','contract_to_hire','per_diem']::text[]);
exception when duplicate_object then null;
end $$;
do $$ begin
  alter table public.search_config add constraint search_config_employment_types_known
    check (employment_types is null or employment_types <@ array['full_time','part_time','contract','temporary','seasonal','internship','contract_to_hire','per_diem']::text[]);
exception when duplicate_object then null;
end $$;

create or replace function public.employment_changed_reconsider()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.employment_types is distinct from old.employment_types
     or new.employment_unknown is distinct from old.employment_unknown then
    update public.jobs
       set status = 'new', skip_reason = null
     where user_id = new.user_id
       and status = 'skipped'
       and skip_reason like 'employment type%';
  end if;
  return new;
end;
$$;
revoke all on function public.employment_changed_reconsider() from public, anon, authenticated;

drop trigger if exists trg_employment_changed_reconsider on public.search_config;
create trigger trg_employment_changed_reconsider after update on public.search_config
  for each row execute function public.employment_changed_reconsider();
