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
    if new.description is null then
      select t.description into kept from public.posting_texts t where t.url_hash = public.url_fingerprint(new.url);
      new.description := kept;
    end if;
  elsif new.description is not null then
    new.description := null;
  end if;
  return new;
end;
$$;
revoke all on function public.jobs_share_text() from public, anon, authenticated;

drop trigger if exists trg_jobs_text_shared on public.jobs;
create trigger trg_jobs_text_shared before insert or update of description, status on public.jobs
  for each row execute function public.jobs_share_text();

select set_config('app.lean_trim', 'on', true);
update public.jobs j set description = null
from public.posting_texts t
where t.url_hash = public.url_fingerprint(j.url)
  and j.description is not null
  and j.status not in ('applied', 'interview', 'offer', 'rejected')
  and t.description = j.description;
select set_config('app.lean_trim', '', true);