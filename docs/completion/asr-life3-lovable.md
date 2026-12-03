# asr/life3: every Lovable and database step, in order (3 Dec 2026)

Branch `asr/life3`; on main through 36fb4a2 (main 49c47d7). Current to main 49c47d7. Nothing below is applied by us; each step is a prompt to paste into
Lovable, after the branch is merged to main. Do not apply `20261201150000_urgent_notices_live` at any step.
Migration numbering follows docs/LOVABLE-ACTIVATION.md: #26 (send_review_band, on main, NOT yet applied: the
generated types have no `send_review`), #29 (owner least privilege, this branch).

| Order | Step | Kind | Needs |
|---|---|---|---|
| 1 | Publish main (49c47d7 or later: it holds archive.mjs `actingFor`, listQuestionsPage, saveStructuredAnswer, listInbox, openInboxMessage) | publish | nothing |
| 2 | Migration #29 owner least privilege | database | step 1 |
| 3 | Migration #26 and the held band's switch | database + interface | nothing (inert until the person picks) |
| 4 | Questions page: reconciled counts, safe edits of confirmed information | interface | step 1 (the two server functions) |
| 5 | Inbox and Settings: fewer, smaller requests | interface | step 1 (listInbox, openInboxMessage) |

## Step 1. Publish

> Publish the latest main. Do not change any file.

## Step 2. Migration #29: owner least privilege

The owner's decision: equal functionality for every member, not equal authority; the owner administers accounts
and does not read a member's private content. Independent of #26 and #27. **Apply after step 1 (archive.mjs `actingFor` is on
main since 2d2766f)** (the archive job names the person it reads for; the hourly rounds do not use these functions).

Prompt:

> Apply the database migration in `supabase/migrations/20261212110000_owner_least_privilege.sql` exactly as written.
> It replaces the functions `archive_rows` and `archive_rows2` with the same bodies and one added condition (the
> caller must be acting for the person whose rows are asked for), and on `storage.objects` it drops the policy
> "app owner manages artifacts" and creates the read-only policy "app owner reads artifacts". The policy "members
> manage own artifacts" is not touched. No table, column or row changes; nothing is granted to anon. Do not apply
> `20261201150000_urgent_notices_live`. Do not change any other file. Then publish.

Verify (read only): "Run, not as a migration: `select (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('archive_rows', 'archive_rows2') and prosrc like '%not acting for this person%') as row_functions, (select count(*) from pg_policy where polrelid = 'storage.objects'::regclass and polname = 'app owner manages artifacts') as old_policy, (select count(*) from pg_policy where polrelid = 'storage.objects'::regclass and polname = 'app owner reads artifacts' and polcmd = 'r') as read_policy, (select count(*) from pg_policy where polrelid = 'storage.objects'::regclass and polname = 'members manage own artifacts') as own_folder;`" expect `2, 0, 1, 1` (today: `0, 1, 0, 1`).

And that nothing of anybody's is open to a signed-in person but their own (read only): "Run, not as a migration: `select count(*) as person_tables, count(*) filter (where not c.relrowsecurity) as without_row_security from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped);`" expect `without_row_security = 0`.

Rollback: "Run once: `drop policy if exists "app owner reads artifacts" on storage.objects; create policy "app owner manages artifacts" on storage.objects for all to authenticated using (bucket_id = 'artifacts' and public.is_app_owner()) with check (bucket_id = 'artifacts' and public.is_app_owner());`" and re-apply `archive_rows` from 20261129070000 and `archive_rows2` from 20261129100000. The engine works with or without #29.

No interface change. The owner's page already shows accounts and counts only (`admin_overview`), and the panel

## Steps 3 to 5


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
