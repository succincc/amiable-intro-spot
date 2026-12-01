-- Between two runs of the benchmark (fc/dbeff): what a few hours of a working
-- record change, the same every time (deterministic picks by hash).
--   * scoring moves 120 new postings a person into the queue
--   * 40 of the owner's queued postings get a changed text (their catalogue
--     text is shared, so some of the member's change with them)
--   * 60 queued postings a person are sent
--   * time passes for 300 queued postings (posted a day earlier, with no
--     write to the row: as the clock moving on does)
begin;
update public.jobs set status = 'queued', score = 8
 where id in (select id from public.jobs where status = 'new' order by md5(id::text) limit 240);
update public.jobs j set description = (select t.description from public.posting_texts t where t.url_hash = public.url_fingerprint(j.url)) || E'\n- Must have experience with SAP and Power BI.'
 where j.id in (select id from public.jobs where status = 'queued' and user_id = '00000000-0000-4000-8000-0000000000d1' and url ~ '/p/[0-9]+$' order by md5(id::text || 'text') limit 40);
update public.jobs set status = 'applied', applied_at = now(), submitted_at = now()
 where id in (select id from public.jobs where status = 'queued' order by md5(id::text || 'sent') limit 120);
set local session_replication_role = replica;
update public.jobs set posted_at = posted_at - interval '1 day'
 where id in (select id from public.jobs where status = 'queued' order by md5(id::text || 'time') limit 300);
commit;
