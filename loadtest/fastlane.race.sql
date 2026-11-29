-- One worker of the fast lane's race (loadtest.yml runs several at once):
-- claim_next_job until it hands out nothing, each claim its own transaction
-- as each request is for the engine, and each posting sent a moment later.
-- psql -v person=<uuid>
set request.jwt.claim.sub = :'person';
set request.headers = '{}';
set role authenticated;
do $$
declare j uuid; won int := 0;
begin
  loop
    select c.id into j from public.claim_next_job() c;
    commit;
    exit when j is null;
    won := won + 1;
    perform pg_sleep(0.003); -- the application itself
    update public.jobs set status = 'applied', applied_at = now() where id = j;
    commit;
  end loop;
  raise notice 'WON %', won;
end $$;
