-- ============================================================================
-- The shared description catalogue, stage 1 of 2.
--
-- The same posting is saved once per person who could apply to it, each
-- copy with its whole description (measured: 77% shared at 30 people of the
-- same trades in one metro; docs/STORAGE.md). The catalogue keeps each
-- posting's text once, keyed by its address's fingerprint (url_fingerprint,
-- 080000), for everybody.
--
-- Stage 1 (this file) changes no reader and no row: every description
-- written to a posting is also written to the catalogue (the latest reading
-- wins), what is there now is copied in, and full_description(job) gives
-- the posting's own text or else the catalogue's. Readers move to
-- full_description; once they have, stage 2 stops keeping a second copy on
-- each person's row, and the space is saved then.
--
-- Who may read an entry: only someone with a posting at that address.
-- A posting's text is public on its employer's site, but which postings
-- the system holds says what other people search for.
-- ============================================================================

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

-- Each person's postings by fingerprint: what the policy below asks, and
-- what stage 2's readers join on.
create index if not exists idx_jobs_user_url_hash on public.jobs (user_id, public.url_fingerprint(url));

drop policy if exists own_postings on public.posting_texts;
create policy own_postings on public.posting_texts for select to authenticated
  using (
    (select public.is_active_member())
    and exists (
      select 1 from public.jobs j
      where j.user_id = (select public.app_uid())
        and public.url_fingerprint(j.url) = posting_texts.url_hash));

-- Every description written is written to the catalogue too. Named to run
-- after trg_jobs_skip_seen, which drops a remembered posting before it is
-- saved: its text is not kept either.
create or replace function public.jobs_share_text()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Not when lean storage cuts an old application's copy (app.lean_trim,
  -- 100000): the catalogue keeps the whole text for whoever still needs it.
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

-- What is there now, once: the most recently found copy of each address.
insert into public.posting_texts (url_hash, description, first_seen, last_seen)
select distinct on (public.url_fingerprint(j.url))
       public.url_fingerprint(j.url), j.description, coalesce(j.found_at, now()), coalesce(j.found_at, now())
from public.jobs j
where j.description is not null and length(j.description) > 0
order by public.url_fingerprint(j.url), j.found_at desc nulls last
on conflict (url_hash) do nothing;

analyze public.jobs;
analyze public.posting_texts;

-- The posting's own text, or the catalogue's. Selected as a column:
--   jobs?select=id,description:full_description
-- A definer, so the catalogue's rule is not asked again for every row; it
-- asks instead, by the posting's key, that the posting is the caller's own
-- (or that the caller is the server), so a made-up row gets nothing.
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
