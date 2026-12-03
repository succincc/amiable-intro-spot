# Lovable: the Assurance deployment, in order (2 Dec 2026)

One file, top to bottom. Each step says what to do, how to verify it, and what it changes. Nothing here needs a
secret pasted into a chat. Do not apply `20261201150000_urgent_notices_live`. `OUTREACH_SEND_KEY` and
`SEAL_UNSEAL_KEY` stay unset.

**Current as of 3 Dec 2026, 00:00 UTC:** Lovable has done steps 1 to 4 and 6 (published; #23, #24, #25 applied, in
that order). What remains is the section "Scan closure" at the end (publish, then #27), step 5 (#26) and the
re-scan. The steps below are kept as they were written.

State when first written: main `3332970`; production has migrations to #22; #23, #24, #25 are on main and not applied;
#26 is on branch `asr/life` and reaches main with it. Certified on the production structure, in this order, each
migration applied twice: columns, functions, policies and triggers identical after the second pass (local, 52
migrations; `loadtest.yml` on the branch: see `docs/completion/asr-life.md`).

## Step 1. Publish main

Publish the current main. Panel sources changed since the last publish: `src/lib/standing.ts` (`future_roles`),
`decideMember`, the sign-in message, and from `asr/life` once merged: `src/lib/outreachgate.ts`,
`src/routes/api/public/email/outreach.ts`, `src/lib/calendar.server.ts`, `src/lib/redraft.server.ts`,
`src/lib/classify.server.ts`.

Verify: the coordinator runs `verify.yml` on main (read-only): "live build equals main".

The panel's Gmail sync must be the published one before step 3 (it files mail with the server client; #24 refuses
mail recorded on a person's own session).

## Step 2. Migration #23, engine identity

Prompt, copied exactly from `docs/completion/cl-sec.md`:

> Apply the database migration in `supabase/migrations/20261208110000_engine_identity.sql` exactly as written (it creates the empty table `public.engine_identity` and replaces `is_engine`, `app_uid`, `is_active_member`, `engine_owner`, `engine_members` and the two catalogue policies; with the table empty nothing behaves differently). Do not change any other file and do not apply `20261201150000_urgent_notices_live`. Then publish.

Verify, copied exactly from `docs/completion/cl-sec.md`:

1. #23 `20261208110000_engine_identity.sql` (section "Activation" step 1 above). Verify: "Run, not as a migration: `select to_regprocedure('public.is_engine()') is not null as engine_fn, (select count(*) from public.engine_identity) as listed;`" expect `true, 0`.

Changes nothing by itself: the list is empty until the owner provisions the engine login (`cl-sec.md`,
"Activation", steps 2 and 3: the owner's, not Lovable's).

## Step 3. Migration #24, trusted evidence (needs #23 first)

Copied exactly from `docs/completion/cl-sec.md`:

2. #24 Lovable prompt: "Apply the database migration in `supabase/migrations/20261209100000_trusted_evidence.sql` exactly as written (it adds the function `ap_trusted_writer` and four BEFORE triggers named `trg_zz_*_trusted`, re-creates `trg_sync_job_from_email` with a WHEN condition, and replaces `route_scored_job` with one added condition; no table, column or row changes). It requires migration 20261208110000 first. Do not apply `20261201150000_urgent_notices_live`. Then publish." Verify (read only): "Run, not as a migration: `select (select count(*) from pg_trigger where tgname in ('trg_zz_emails_trusted','trg_zz_jobs_trusted','trg_zz_evidence_trusted','trg_zz_booking_trusted')) as guards, (select pg_get_triggerdef(oid) like '%ap_trusted_writer%' from pg_trigger where tgname = 'trg_sync_job_from_email') as sync_gated, (select position('score below review threshold'' then' in prosrc) > 0 or position('old.status in (''new'', ''review'', ''queued'')' in prosrc) > 0 from pg_proc where proname = 'route_scored_job') as route_fixed;`" expect `4, true, true`. And that the API signs in as `authenticator` (the guard treats every other database login as a direct, trusted session): `select count(*) > 0 as api_is_authenticator from pg_stat_activity where usename = 'authenticator';` expect `true` (if false, report it before relying on #24).

3. Rollback (#24): "Run once: `drop trigger if exists trg_zz_emails_trusted on public.emails; drop trigger if exists trg_zz_jobs_trusted on public.jobs; drop trigger if exists trg_zz_evidence_trusted on public.application_evidence; drop trigger if exists trg_zz_booking_trusted on public.booking_requests;` and re-create `trg_sync_job_from_email` without its WHEN (20261128010000)." The engine works with or without #24.

## Step 4. Migration #25, the person's own day (independent of #23 and #24)

Prompt:

> Apply the database migration in `supabase/migrations/20261210100000_person_day.sql` exactly as written (it adds the
> function `person_day_start` and replaces `applications_today` with only the start of the day changed; no table, column,
> row, policy or grant changes). Do not apply `20261201150000_urgent_notices_live`. Then publish.

Verify (read only): "Run, not as a migration: `select to_regprocedure('public.person_day_start()') is not null as day_fn, position('person_day_start' in prosrc) > 0 as today_uses_it from pg_proc where proname = 'applications_today' and pronamespace = 'public'::regnamespace;`" expect `true, true`.

## Step 5. Migration #26, the held band's column (independent; inert)

Only once `asr/life` is on main.

Prompt:

> Apply the database migration in `supabase/migrations/20261211100000_send_review_band.sql` exactly as written (it adds one
> nullable column, `search_config.send_review`, and a comment; nothing is set, no function, policy or grant changes). Do not
> apply `20261201150000_urgent_notices_live`. Then publish.

Verify (read only): "Run, not as a migration: `select count(*) = 1 as has_column, (select count(*) from public.search_config where send_review is not null) as chosen from information_schema.columns where table_schema = 'public' and table_name = 'search_config' and column_name = 'send_review';`" expect `true, 0`.

Nobody's behaviour changes: the engine does not read the column until the applier's one-condition hunk is merged
(`docs/completion/asr-life.md`), and then only for a person who has chosen.

## Step 6. Interface: the Review page, "Answer once"

Copied exactly from `docs/completion/ren-int.md`:

> On `src/routes/_authenticated/review.tsx`, add one section at the top titled "Answer once" that every user sees until it is
> empty. Data: call the existing `listReview()` from `@/lib/review.functions` (already used by the review card). Take
> `items` where `source` is `"fact"` or `"statement"`, sorted by `frees` descending, then `blocks` descending. For each item
> show `question`, an input by `kind` (`options` as radio buttons when it has any, otherwise a short text box), and one caption:
> "Holds {blocks} applications; answering this alone sends {frees} back." Never pre-select an answer when `sensitive` or
> `skippable` is true; when `onFile` is not null and the item is not sensitive, show it as "On file: {onFile}" with the choice
> still unselected. Save each sensitive item on its own with `saveReview({ data: { key, answer } })`. For the non-sensitive items
> the user has answered, one button "Confirm these" calls `confirmShownFacts({ data: { items: [{ key, answer }] } })`. After a
> save, show "{reconsidered} applications sent back to the queue" from the result and call `listReview()` again. Above the list
> show "{waitingPostings} applications are waiting on your answers; {requiredToUnblock} answers would release them." A skippable
> item gets a "Leave unanswered" link calling `saveReview({ data: { key, skip: true } })`. No "select all", no default answers,
> no new server functions, no schema changes, no changes to other pages.
>
> In the same section, below the facts, list the standing answers nobody has given yet: call the existing `getStanding()` from
> `@/lib/resolveall.functions` and show every question whose `value` is null, the two consents first: key `ai_screening`
> ("May ApplyNow agree for you that an employer may use an AI or automated tool to review your application?") and key
> `future_roles` ("May ApplyNow agree for you that an employer may keep your application details to consider you for its other
> or future roles?"). Show each `label` with Yes / No buttons (a number box for kind `number`, a text box for kind `text`),
> nothing pre-selected. Save one answer with `setStanding({ data: { answers: { [key]: value } } })` and reload `getStanding()`.
> Caption for the two consents: "Asked once. Until you answer, applications whose form requires this box wait for you."

## Step 7. A fresh deep security scan

Request: "Run the deep security scan on the exact published release (the commit you published in step 1, with
migrations #23 to #26 applied), and give every finding with its id, severity, the table, function or route it
names, and whether it was present in the scan of `6c993ac`." The last deep scan predates the Renaissance release,
#23 and #24.

## Not in this order: only after the owner decides

**The held band's switch (interface; needs #26 and the owner's yes to offering it to members).**

> In `src/components/mission-control/search-essentials.tsx`, directly under the "apply automatically" score slider, add
> two radio buttons under the heading "Postings held for my yes": "Send them without asking me" and "Hold them for my
> yes". They read and write the boolean column `send_review` on the person's own `search_config` row, with the same
> client and pattern the slider's save uses: `supabase.from("search_config").update({ send_review: true | false }).eq("id", 1)`.
> When the stored value is null select neither and show the caption "Not chosen yet." Write nothing until the person
> picks one. No other file, no server function, no schema change.

## What the documents this was copied from do not contain

`docs/completion/cl-sec.md` holds no interface prompt: its two Lovable prompts are the migration prompts of steps 2
and 3. The one interface prompt on record is the Review page's (step 6).

## Scan closure (3 Dec 2026): after the deep scan of `0949b97`, with #23, #24 and #25 applied

Lovable has published the Review interface (live marker `2026-12-02-0e36a008d465`) and applied #23, #24 and #25:
steps 1 to 4 and 6 above are done. This is the next step, in this order. Do not apply
`20261201150000_urgent_notices_live`.

**Step A. Publish first.** Publish main once `asr/life` is on it. The panel's scorer, its mail sync and the three
calling functions now work on the server for an active person only (`src/lib/activeperson.server.ts`), and "I did
it" on an assessment no longer moves the application (`src/lib/assessagent.server.ts`). If the migration went
first, a member's "Run scoring" button would be refused until the publish; nothing else would break.

**Step B. Migration #27.** Prompt:

> Apply the database migration in `supabase/migrations/20261211110000_scan_closure.sql` exactly as written. It adds the
> functions `jobs_score_trusted_guard` and `assessments_trusted_guard`, the BEFORE triggers `trg_zz_jobs_score_trusted`
> on `public.jobs` and `trg_zz_assessments_trusted` on `public.assessments`, three restrictive insert policies named
> `trusted_insert` on `public.emails`, `public.application_evidence` and `public.assessments`, and replaces
> `route_scored_job` with one added condition. No table, column or row changes; nothing is granted to anon. It requires
> migration 20261209100000 (already applied). Do not apply `20261201150000_urgent_notices_live`. Do not change any
> other file. Then publish.

Verify (read only): "Run, not as a migration: `select (select count(*) from pg_trigger where tgname in ('trg_zz_jobs_score_trusted', 'trg_zz_assessments_trusted') and not tgisinternal) as guards, (select count(*) from pg_policy where polname = 'trusted_insert' and not polpermissive and polrelid in ('public.emails'::regclass, 'public.application_evidence'::regclass, 'public.assessments'::regclass)) as policies, (select position('ap_trusted_writer' in prosrc) > 0 from pg_proc where proname = 'route_scored_job' and pronamespace = 'public'::regnamespace) as route_trusted, (select count(*) from pg_trigger where tgname in ('trg_zz_emails_trusted', 'trg_zz_jobs_trusted', 'trg_zz_evidence_trusted', 'trg_zz_booking_trusted') and not tgisinternal) as earlier_guards;`" expect `2, 3, true, 4`.

Rollback: "Run once: `drop trigger if exists trg_zz_jobs_score_trusted on public.jobs; drop trigger if exists trg_zz_assessments_trusted on public.assessments; drop policy if exists trusted_insert on public.emails; drop policy if exists trusted_insert on public.application_evidence; drop policy if exists trusted_insert on public.assessments;`" (`route_scored_job` may stay: it only routes less). The engine works with or without #27.

**Step C. Migration #26** (step 5 above), any time; independent.

**Step D. Scan again.** "Run the deep security scan on the exact published release with migrations #23 to #27
applied, and for each of the six findings of the scan of `0949b97` say whether it is still reported. Read the
BEFORE triggers on `public.jobs`, `public.emails`, `public.application_evidence`, `public.assessments` and
`public.booking_requests` (all named `trg_zz_*`) and the function `public.ap_trusted_writer()` together with the row
level security policies: a member's own API session passes the policy `own_rows` and is then refused by those
triggers." A re-scan is needed: two of the six findings were already closed when the scan ran, and a scanner that
reads policies alone will report them until it reads the triggers.

Interface: one sentence changes. On the assessment card, after "I did it", show the function's own `said` text (it
now reads "Marked done. The application that was waiting on it goes back in the queue once the employer's page or
their mail shows the assessment complete."). If the card already shows `said`, nothing is needed.

## Owner least privilege (3 Dec 2026): migration #28

The owner's decision: equal functionality for every member, not equal authority; the owner administers accounts
and does not read a member's private content. Independent of #26 and #27. **Apply only after `asr/life2` is on
main** (the archive job then names the person it reads for; the hourly rounds do not use these functions).

Prompt:

> Apply the database migration in `supabase/migrations/20261212110000_owner_least_privilege.sql` exactly as written.
> It replaces the functions `archive_rows` and `archive_rows2` with the same bodies and one added condition (the
> caller must be acting for the person whose rows are asked for), and on `storage.objects` it drops the policy
> "app owner manages artifacts" and creates the read-only policy "app owner reads artifacts". The policy "members
> manage own artifacts" is not touched. No table, column or row changes; nothing is granted to anon. Do not apply
> `20261201150000_urgent_notices_live`. Do not change any other file. Then publish.

Verify (read only): "Run, not as a migration: `select (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('archive_rows', 'archive_rows2') and prosrc like '%not acting for this person%') as row_functions, (select count(*) from pg_policy where polrelid = 'storage.objects'::regclass and polname = 'app owner manages artifacts') as old_policy, (select count(*) from pg_policy where polrelid = 'storage.objects'::regclass and polname = 'app owner reads artifacts' and polcmd = 'r') as read_policy, (select count(*) from pg_policy where polrelid = 'storage.objects'::regclass and polname = 'members manage own artifacts') as own_folder;`" expect `2, 0, 1, 1` (today: `0, 1, 0, 1`).

And that nothing of anybody's is open to a signed-in person but their own (read only): "Run, not as a migration: `select count(*) as person_tables, count(*) filter (where not c.relrowsecurity) as without_row_security from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped);`" expect `without_row_security = 0`.

Rollback: "Run once: `drop policy if exists "app owner reads artifacts" on storage.objects; create policy "app owner manages artifacts" on storage.objects for all to authenticated using (bucket_id = 'artifacts' and public.is_app_owner()) with check (bucket_id = 'artifacts' and public.is_app_owner());`" and re-apply `archive_rows` from 20261129070000 and `archive_rows2` from 20261129100000. The engine works with or without #28.

No interface change. The owner's page already shows accounts and counts only (`admin_overview`), and the panel
sends no `x-act-as` (tested).


## LIFE3 prompts (3 Dec 2026): after `asr/life2` is on main

**Questions page, additional to the coordinator's restructure (handoff/lovable-questions-page.txt): reconciled counts
and safe edits of confirmed information.**

> In `src/routes/_authenticated/review.tsx`, on top of the three-section layout, change only this:
> 1. Section A's header: read `listQuestionsPage({ data: { section: "A", limit: 1 } })` from `@/lib/questionspage.functions`
>    (query key ["questions-page-counts"], staleTime 30 s). Show "{counts.uniqueQuestions} questions need you
>    ({counts.facts} about you, {counts.questions} others) · {counts.applications.waiting} applications waiting", and under
>    it, small: "Answering everything shown sends {counts.applications.sentWhenShownAnswered}. {counts.applications.waitingOnReadBack}
>    wait on ApplyNow reading a form again; {counts.applications.waitingOnOther} wait on something else." Keep the
>    "Nothing needs you right now" line when uniqueQuestions is 0.
> 2. Section B's "Edit": when B is opened, load `listQuestionsPage({ data: { section: "B", offset, limit: 50 } })`
>    ("Show more" while page.next is not null). Save an edit with `saveStructuredAnswer({ data: { key: item.key, answer, seen: item.version } })`
>    from `@/lib/oneclick.functions`, and act on result.state: "saved" shows "Saved ✓" and the new value (keep result.version
>    as the item's version); "confirm" shows one button "Confirm: {result.value}" that sends the same call with confirm: true;
>    "conflict" shows "Changed elsewhere: now {result.current}. Press again to replace it." and keeps result.version;
>    "settled" shows "Already settled"; "failed" shows "Couldn't save — Retry" with result.message. Disable the item
>    while saving. After "saved", invalidate ["questions-page-counts"] and the queries the restructure already invalidates.
> No other change; no server file.

**Inbox and Settings: fewer, smaller requests.**

> 1. `src/routes/_authenticated/inbox.tsx`: replace the direct `emails` query with `listInbox` from `@/lib/inbox.functions`
>    (useInfiniteQuery, key ["inbox", category], `{ category, offset, limit: 50 }`, next page from `next`, "Show more"
>    button). Show `pinned` above the list on the first page of "all" and leave those ids out of the rows below. The
>    category buttons' unread numbers come from `counts[category].unread` (if `countsCapped`, add "+"). Opening a message
>    calls `openInboxMessage({ data: { id } })` (key ["inbox-message", id], staleTime 5 min) and shows its `body`
>    ("…cut" when `bodyCut`), draft and reply state from that; it is marked read by that call, so update the row's
>    `is_read` in the cached list instead of invalidating. The reply editor's save keeps its own update, then invalidates
>    ["inbox-message", id] and ["inbox", category] only.
> 2. `src/hooks/use-mission-control.ts` `useRealtimeInvalidate`: invalidate at most once every 5 seconds per table
>    (trailing call), and only while the page is visible; the Inbox passes [["inbox"]].
> 3. `src/components/mission-control/settings-controls.tsx`: the ["settings"] query selects the profile's columns the
>    page shows, not `*` (leave out `resume_text`; the resume card reads its own); after a toggle saves, update the
>    cached value with `setQueryData` instead of invalidating ["settings"]. Give ["settings"], ["sensitive-provenance"],
>    ["site-accounts"], ["company-summary"] a staleTime of 60 s and refetchOnWindowFocus false.
>    `src/routes/_authenticated/settings.tsx`: ["journey"] gets staleTime 30 s and refetchOnWindowFocus false (keep its
>    60 s interval).
> 4. Every server function these two pages call is wrapped so that after 25 s it stops waiting and shows "This is taking
>    too long — Retry" for that block only; each block loads and fails on its own (no block waits for another).
> No server file changes.

**#26, the held band's switch for every approved member.** First the migration, if not yet applied:

> Apply the database migration in `supabase/migrations/20261211100000_send_review_band.sql` exactly as written (one
> nullable column, `search_config.send_review`, and a comment). Do not apply `20261201150000_urgent_notices_live`.
> Then, in `src/components/mission-control/search-essentials.tsx`, directly under the "apply automatically at this match
> or better" slider, add two radio buttons under the heading "Postings held for my yes": "Send them without asking me"
> and "Hold them for my yes". They read and write `send_review` on the person's own `search_config` row (true = send them
> without asking me, false = hold them for my yes), with the client and pattern the slider's save uses:
> `supabase.from("search_config").update({ send_review: true | false }).eq("id", 1)`, with "Saving…", "Saved ✓" or
> "Couldn't save — Retry" beside them. When the stored value is null select neither and show "Not chosen yet." Write
> nothing until the person picks one. Every signed-in member sees it on their own settings (no owner check). No other
> file, no server function. Then publish.

Verify (read only): "Run, not as a migration: `select count(*) = 1 as has_column from information_schema.columns where table_schema = 'public' and table_name = 'search_config' and column_name = 'send_review';`" expect `true`.
