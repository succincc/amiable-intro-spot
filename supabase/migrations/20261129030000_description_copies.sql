-- ============================================================================
-- The shared description catalogue, stage 2 of 2: the second copies go.
--
-- Every reader reads full_description: the engine since 5f4947d, the
-- dashboard since ce6cfba; verify.mjs showed each posting reads the same
-- through it (2,119 of 2,119 and 4,220 of 4,220, 28 Nov). The calls sheet
-- reads its own copy, which a posting applied to keeps.
--
-- A posting not applied to keeps no copy of its own: its text is the
-- catalogue's. A posting applied to keeps its own copy, taken at the moment
-- it is sent, as the record of what was applied to (the catalogue follows
-- the employer's later edits). Nothing is lost: a copy is let go only where
-- the catalogue holds the same text.
-- ============================================================================

set lock_timeout = '5s';

create or replace function public.jobs_share_text()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  kept text;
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
  if new.status in ('applied', 'interview', 'offer', 'rejected') then
    -- Sent: its own copy, the text as it was when it went.
    if new.description is null then
      select t.description into kept from public.posting_texts t where t.url_hash = public.url_fingerprint(new.url);
      new.description := kept;
    end if;
  elsif new.description is not null then
    -- Not sent: the catalogue holds it.
    new.description := null;
  end if;
  return new;
end;
$$;
revoke all on function public.jobs_share_text() from public, anon, authenticated;

-- Now also on a change of status, so the copy is taken when a posting is sent.
drop trigger if exists trg_jobs_text_shared on public.jobs;
create trigger trg_jobs_text_shared before insert or update of description, status on public.jobs
  for each row execute function public.jobs_share_text();

-- The copies held now, let go where the catalogue holds the same text; not
-- counted as work on the posting (app.lean_trim keeps updated_at).
select set_config('app.lean_trim', 'on', true);
update public.jobs j set description = null
from public.posting_texts t
where t.url_hash = public.url_fingerprint(j.url)
  and j.description is not null
  and j.status not in ('applied', 'interview', 'offer', 'rejected')
  and t.description = j.description;
select set_config('app.lean_trim', '', true);
