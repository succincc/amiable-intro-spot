set lock_timeout = '5s';

create table if not exists public.posting_texts (
  url_hash bigint primary key,
  description text not null,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now()
);

alter table public.posting_texts enable row level security;
revoke all on public.posting_texts from anon;
grant select on public.posting_texts to authenticated;
grant all on public.posting_texts to service_role;

create index if not exists idx_jobs_user_url_hash on public.jobs (user_id, public.url_fingerprint(url));

drop policy if exists own_postings on public.posting_texts;
create policy own_postings on public.posting_texts for select to authenticated
  using (
    (select public.is_active_member())
    and exists (
      select 1 from public.jobs j
      where j.user_id = (select public.app_uid())
        and public.url_fingerprint(j.url) = posting_texts.url_hash));

create or replace function public.jobs_share_text()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.description is not null and length(new.description) > 0
     and (tg_op = 'INSERT' or new.description is distinct from old.description)
     and coalesce(current_setting('app.lean_trim', true), '') <> 'on' then
    insert into public.posting_texts as t (url_hash, description)
    values (public.url_fingerprint(new.url), new.description)
    on conflict (url_hash) do update
      set description = excluded.description, last_seen = now()
      where t.description is distinct from excluded.description;
  end if;
  return new;
end;
$$;
revoke all on function public.jobs_share_text() from public, anon, authenticated;

drop trigger if exists trg_jobs_text_shared on public.jobs;
create trigger trg_jobs_text_shared before insert or update of description on public.jobs
  for each row execute function public.jobs_share_text();

insert into public.posting_texts (url_hash, description, first_seen, last_seen)
select distinct on (public.url_fingerprint(j.url))
       public.url_fingerprint(j.url), j.description, coalesce(j.found_at, now()), coalesce(j.found_at, now())
from public.jobs j
where j.description is not null and length(j.description) > 0
order by public.url_fingerprint(j.url), j.found_at desc nulls last
on conflict (url_hash) do nothing;

analyze public.jobs;
analyze public.posting_texts;

create or replace function public.full_description(j public.jobs)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(j.description,
    case when (select auth.role()) = 'service_role'
           or exists (select 1 from public.jobs x where x.id = j.id and x.user_id = (select public.app_uid()) and x.url = j.url)
         then (select t.description from public.posting_texts t where t.url_hash = public.url_fingerprint(j.url))
    end)
$$;
revoke all on function public.full_description(public.jobs) from public, anon;
grant execute on function public.full_description(public.jobs) to authenticated, service_role;