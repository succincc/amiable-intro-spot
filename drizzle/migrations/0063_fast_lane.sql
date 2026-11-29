set lock_timeout = '5s';
create or replace function public.claim_next_job()
returns table(id uuid, url text, apply_url text, title text, company text, ats text, score integer, tailored_resume text, description text)
language plpgsql set search_path = public as $$
declare me uuid := public.app_uid(); cap int; bar int; done int; counted int; backlog_turn boolean;
begin
 if me is null then return; end if;
 perform pg_advisory_xact_lock(20261129, hashtext(me::text));
 select daily_cap, auto_apply_score into cap, bar from public.search_config where search_config.user_id = me;
 select count(*) filter (where applied_at::date = current_date), count(*) filter (where applied_at::date = current_date or jobs.status = 'applying') into done, counted from public.jobs where jobs.user_id = me and (applied_at::date = current_date or jobs.status = 'applying');
 if done >= cap then return; end if;
 if counted >= cap then return; end if;
 backlog_turn := (done % 4) = 3;
 return query with picked as (
 select j.id from public.jobs j where j.user_id = me and j.status = 'queued' and j.attempts < 3
 order by case when coalesce(j.posted_at >= now() - interval '48 hours' and j.score >= bar, false) <> backlog_turn then 0 else 1 end, j.score desc nulls last, j.found_at asc
 limit 1 for update skip locked)
 update public.jobs j set status = 'applying', attempts = j.attempts + 1, updated_at = now() from picked where j.id = picked.id
 returning j.id,j.url,j.apply_url,j.title,j.company,j.ats,j.score,j.tailored_resume,j.description;
end $$;