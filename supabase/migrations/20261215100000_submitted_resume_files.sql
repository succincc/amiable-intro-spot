-- ============================================================================
-- The exact resume file that went with each application, kept unchanged.
--
-- resume_submissions (20261204130000) records which resume went with an
-- application by the SHA-256 of its text and of its file, and keeps the text;
-- the file's bytes were not kept. With this policy the engine keeps a copy of
-- the exact file it attached (PDF or Word, as the form received it) in the
-- person's own folder of the private store, at a path derived from the
-- application and the file's own hash, and the person opens it from the
-- application's details with a short-lived signed link made with their own
-- session (src/lib/sentfile.server.ts):
--
--     artifacts / u/<person id>/sent/<application id>/<file sha256>.<pdf|docx>
--
-- No column is needed: the path follows from resume_submissions.job_id and
-- resume_submissions.file_sha256, a row nobody can change through the API.
--
-- What the engine is allowed, and nothing more (one new INSERT-only policy):
--   * only the owner's login (the engine's path today, acting for a person
--     with x-act-as) or a listed engine login (20261208110000);
--   * only into the folder of the person it is acting for (app_uid()), only
--     under sent/<one of that person's own applications>/, and only a file
--     named by a 64-character hash with the extension pdf or docx;
--   * INSERT only: there is no UPDATE or DELETE policy for it, so a kept file
--     is never replaced or removed by the engine (it uploads with upsert off;
--     the same name twice is refused as a duplicate, which is the same file).
-- Unchanged: the owner's login still only READS a person's files ("app owner
-- reads artifacts", 20261212110000); the owner's own panel session (no
-- x-act-as) still cannot write into a member's folder; a member still manages
-- only their own folder ("members manage own artifacts"); removing a person
-- still removes everything under u/<id>/ (memberpurge.server.ts).
--
-- Without this policy (before the owner applies it) the engine's upload is
-- refused; it counts that, keeps everything else as before and never holds an
-- application back (resumesubmit.mjs keepSentFile); the panel says quietly
-- that no file was kept and shows the text as today.
--
-- Additive and idempotent: one policy, made again if it is there. No table,
-- column, function, grant or row changes; nothing granted to anon; no
-- reference to the managed users table; no dynamic SQL.
-- ============================================================================

set lock_timeout = '5s';

drop policy if exists "engine keeps submitted resume files" on storage.objects;
create policy "engine keeps submitted resume files" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'artifacts'
    and ((select public.is_app_owner()) or (select public.is_engine()))
    and (select public.is_active_member())
    -- u/<person id>/sent/<application id>/<sha256>.<pdf|docx>, lower case, nothing else
    and name ~ '^u/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/sent/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{64}[.](pdf|docx)$'
    -- the folder of the person the request acts for
    and (storage.foldername(name))[2] = (select public.app_uid())::text
    -- one of that person's own applications (never raises: a name that is not an id is no application)
    and exists (
      select 1 from public.jobs j
      where j.user_id = (select public.app_uid())
        and j.id = (case when (storage.foldername(name))[4] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                         then (storage.foldername(name))[4] end)::uuid
    )
  );
