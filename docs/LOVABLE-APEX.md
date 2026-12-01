# LOVABLE-APEX: the interface pass of 1 Dec 2026 (apx/ux)

One ordered prompt for Lovable, then the audit it comes from. The interface
(src/routes/_authenticated, src/components, src/hooks) is Lovable's; nothing
there was edited by the engine side. Everything the prompt calls exists on
branch apx/ux (server functions, tests) and reaches main through the
coordinator.

**Migrations: none.** Every table this prompt reads is already in production
(application_evidence is migration 18, 20261205120000, applied and published).
Do not apply 20261201150000_urgent_notices_live.

Status words below: *built* (on apx/ux), *tested isolated* (local Postgres +
PostgREST + the stand-in sign-in, fictional people), *on main*, *published*,
*proven in production*. Nothing here is proven in production yet.

---

## Part 0. Operation Apex: what to send Lovable, in this order (coordinator)

Three messages, in order. Send each only after Lovable has finished and
published the one before.

**Message A: interface only, no migration.** Paste Part 1 below as it is,
and add these four steps to the end of the same message, before Part 1's
last paragraph ("After the change: …"):

> 13. **Daily cap: "Unlimited" or a limit** (engine: apx/perf). In
>     `src/components/mission-control/search-essentials.tsx` (around line
>     226), `src/hooks/use-mission-control.ts` (around line 270, and
>     `parseDailyCap`) and
>     `src/components/mission-control/dashboard-diagnostics.tsx` (around
>     line 391): a `daily_cap` of null means "no personal limit".
>     - Show the cap setting as two choices: "Unlimited (recommended)"
>       (saves `daily_cap = null`) and "Set a daily limit" (a number from 1
>       to 1000, saved as `daily_cap`).
>     - Saving search settings with no cap must succeed and write null. Only
>       a typed number outside 1–1000 is an error.
>     - Remove the `?? 50` fallbacks. Where the cap is null, show
>       "Unlimited".
>     - Under the setting, the copy: "Unlimited means no personal limit. How
>       many applications go out each day still depends on how many relevant
>       openings there are, the accuracy checks every application passes,
>       and a fair share of the engine among everyone."
> 14. **Resolve All order** (engine: apx/ans). In
>     `src/components/mission-control/resolve-all-card.tsx`, the list of
>     `last.remaining` is already in the order that frees the most
>     applications soonest.
>     - Change only the line under each item's label. When
>       `item.freedSoFar` is a number, show "Answer in this order: this
>       frees {item.freesInOrder} application(s); {item.freedSoFar} freed
>       once this and the ones above are answered". Otherwise keep the
>       existing "Answering this frees {item.freesAlone} application(s) (on
>       {item.postings})".
>     - When `item.cut` is true, add a small muted note under the label:
>       "Only the start of this question was recorded; it will be read in
>       full on the next visit."
>     - Do not hide or reorder items.
> 15. **"Prepared ahead" resume label** (engine: apx/rec). In
>     `src/components/mission-control/job-detail-meta.tsx`, where the
>     "Resume sent" line maps `lastVersion.mode`, add:
>     `else if (lastVersion.mode === "smart-pretailored") resumeParts.push("prepared ahead");`
>     (if step 2 above already rewrote that mapping, add the same case
>     there).
> 16. **Sign-up reference** (engine: apx/sec).
>     - On the sign-in page, after a sign-up request is sent, the server's
>       JSON answer now has `message` and `reference` (like "ABCD-2345").
>       Show `message` instead of the fixed "Sign-up request sent…" notice.
>       Below it, show "Your reference: <reference>" in a monospace font,
>       with the line "Keep this; the owner may ask you to read it back."
>       When `reference` is absent, show only `message`.
>     - On /admin, in the list of pending requests, read
>       `supabase.from("members").select("user_id, request_ref").eq("status", "pending")`
>       (if the column is missing, show nothing). Show each one's
>       `request_ref` beside the name, with the hint "Ask the person to read
>       this back before approving."
>     - Do not change approval logic.

**Message B: two migrations, only after Message A is published.** Today's
panel refuses to save settings while `daily_cap` is null, so the cap
control in step 13 must be live first.

> Apply, in this order, each exactly as written (each can safely be applied
> twice), from GitHub main:
> 1. `supabase/migrations/20261206140000_daily_cap_optional.sql`
> 2. `supabase/migrations/20261206150000_access_gate.sql`
>
> Then:
> - mirror both into `drizzle/migrations`;
> - regenerate `src/integrations/supabase/types.ts` in full;
> - run `bun run build`, the application tests, `node unit.mjs`,
>   `node uiwiring.mjs` and `node schemacheck.mjs` (0 errors, 0 behind);
> - run the security scan, and publish only with zero findings.
>
> Never apply `20261201150000_urgent_notices_live.sql`. Leave
> `SEAL_UNSEAL_KEY` unset. Report each migration, the types, the results,
> and the live build marker.

**Message C: the deep security scan.** Use the exact request text in
docs/completion/apx-sec.md §5 ("Please run your full (deep) security
scan…").

After A and B: re-run the signed-in journeys (Part 3) and the 9 security
checks (apx-sec.md §5) on the published panel.

---

## Part 1. The prompt (paste as one message)

> Interface-only changes, in this order. Do not change any server function,
> migration, table or the generated types; do not apply any migration. Keep
> every existing control and safety text unless a step says otherwise. Never
> show passwords, tokens or keys.
>
> 1. **Submission evidence in the application's detail.** In
>    `src/components/mission-control/job-detail-meta.tsx`, call
>    `applicationEvidence` from `@/lib/appevidence.functions` with
>    `{ data: { jobId } }` (react-query key `["app-evidence", jobId]`,
>    `refetchOnWindowFocus: false`). When the result has `ok && recorded`,
>    show under "Resume sent" a collapsed section titled
>    **"What the form held when Submit was pressed"** (a `<details>` or the
>    shadcn Collapsible; closed by default). For each press (newest first if
>    there is more than one, with its date and time from `at`), list each
>    field as **label** then value on the next line (value in `whitespace-pre-wrap
>    break-words`, an empty value shown as "(left empty)"), with `kind` as a
>    small muted tag. If `withheld > 0`, add one muted line: "N field(s) not
>    kept: passwords, files and identity or bank numbers are never stored."
>    Read-only: no edit, copy-all or delete control. When `ok` is false show
>    the muted line "The submission evidence could not be read." When
>    `recorded` is false show nothing. Keep the component's early return so the
>    block also shows when only evidence exists (`if (!stage && !lastVersion &&
>    !evidence) return null`).
>
> 2. **"Resume sent" labels.** In the same file, label `mode` values
>    `smart-arranged` as "arranged from your resume" and any value starting with
>    `premium` as "written by your connected AI"; when `readBackOk === false`
>    show "read back: failed" (in the warning colour) instead of hiding it.
>
> 3. **Resolve All feedback.** In
>    `src/components/mission-control/resolve-all-card.tsx` `onResolve`: when the
>    result has `started === false` and `pending` is false, show (role
>    "status") "Could not start a pass just now. The same pass runs at the start
>    of every round; your saved answers are used there." When the status has
>    `stalled === true`, show under the button "The last pass you asked for did
>    not finish. You can ask again." The button stays disabled only while
>    `pending` is true (unchanged).
>
> 4. **STOP that did not stop.** In
>    `src/components/mission-control/journey-home.tsx` `stopNow`: if
>    `result.ok` is false, show `toast.error(result.said)` and keep the dialog
>    open; only close it and say `result.said` when `result.ok` is true.
>
> 5. **Why START is unavailable after STOP.** In `ActivityHome` (same file),
>    when the START button is disabled because `journey.canStart` is false,
>    list the unmet `journey.preconditions` (each `why`, same markup as the
>    onboarding START section) under the button, with a link to `/settings`.
>
> 6. **Activity empty text.** In `ActivityHome`, replace "Nothing sent yet. The
>    first round runs within the hour." with: running → "Nothing sent in the
>    last 14 days yet. Rounds run every hour."; stopped → "Nothing sent in the
>    last 14 days. Autopilot is stopped."
>
> 7. **Remote only, said truthfully.** In
>    `src/components/mission-control/search-essentials.tsx`, change the home
>    city note when remote only is on to: "Only remote postings are applied to
>    while this is on. Turn it off to include on-site jobs near your home
>    city." (The applier now keeps this choice.)
>
> 8. **Pasted resume vs uploaded file.** In
>    `src/components/mission-control/resume-upload.tsx` SaveLine: when the
>    saved text differs from the text last read off the uploaded file and
>    `resume_file_path` is set, also set `resume_file_path: null,
>    resume_file_name: null` in the same update, and show "Your pasted text
>    now replaces the uploaded file." (Otherwise "send my own resume exactly as
>    uploaded" sends the old file while every answer uses the new text.)
>
> 9. **Errors that were swallowed.** Show an inline error (or `toast.error`)
>    instead of failing silently in: `src/routes/_authenticated/jobs.tsx`
>    `act` (skip) and `block`; `settings-controls.tsx` company enable checkbox
>    and company remove button (and give that "x" button
>    `aria-label="Remove {name}"`); `search-essentials.tsx` "+ title"
>    suggestion when `res.ok` is false (show `res.message` if present).
>
> 10. **Jobs empty text.** In `jobs.tsx` replace "no jobs match. run discovery
>     from the dashboard." with "No jobs match these filters. ApplyNow looks for
>     new postings every round." (There is no discovery control on Home.)
>
> 11. **Privacy page.** In `src/routes/privacy.tsx` (body and both meta
>     descriptions) replace "a private, single-user job application tool" and
>     "the owner's" with "a private job application service for a small group
>     of approved people" and "each person's"; replace "No data is shared with
>     third parties and nothing is sold." with "Nothing is sold. Your
>     application details go only to the employers you apply to. Resume text
>     and questions may be processed by the free AI providers ApplyNow uses
>     (such as Google Gemini and Groq) to write answers; they are not given your
>     passwords. Each person's data is visible only to them and the owner."
>     Keep the Lovable analytics and contact sections.
>
> 12. **Download my data.** On `/advanced`, in the "Recruiter visibility"
>     area's section (or a new "Your data" block right after it), add a button
>     "Download my data" that calls `exportMyData` from
>     `@/lib/myexport.functions` and saves the result as
>     `applynow-my-data-YYYY-MM-DD.json` (a Blob download; nothing is shown on
>     screen). Under it, in muted text: "Your own records as one file.
>     Passwords, tokens, keys and sign-in sessions are never included." If
>     `cut_short` or `not_read` is not empty, say which tables after the
>     download. Disable the button while it runs.
>
> After the change: run the type check and the build, and tell me the files
> changed and any step you could not do as written.

---

## Part 2. What each step fixes (the audit, file:line on main 8c1c978)

How it was checked: `node uiwiring.mjs` (109 interface files, 0 dangling, 0
mock words; the one uncalled function `authorizeIntroduction` waits on owner
decision I4); every control's handler read against the server function or
table it calls; `npx vite build` (exit 0); and the journeys of Part 3 driven
with Playwright 1.63.0 against a local panel.

| # | Control (file:line) | What is wrong | Severity | Fixed by |
|---|---|---|---|---|
| 1 | "I only want remote jobs" (search-essentials.tsx:67-74, note :84) | The engine never read `search_config.remote_only`: only START's home-city precondition did. A remote-only person with a home city (or no distance limit) could have an on-site posting applied to. | high (geography) | **engine: remoteonly.mjs + small hook in apply.mjs (built, unit-tested): on-site set aside, remote unknown parked for the person (never guessed), an unreadable choice applies nothing that round**; copy: step 7 |
| 2 | STOP (journey-home.tsx:216; server src/lib/journey.server.ts setRunning) | The server said "stopped" even when the update matched no row; the page closes the dialog whatever the result. | medium (safety wording) | **server: STOP now checks a row was written (built, tested)**; page: step 4 |
| 3 | Resolve All (resolve-all-card.tsx:52-61, :97, :103) | Pressing with no dispatch available changes nothing on the page (seen in the journey: "no visible change"); a request whose run never lands left the button disabled and "Working through your questions..." forever. | medium | **server: `stalled` after 30 min (built, tested)**; page: step 3 |
| 4 | Application detail (job-detail-meta.tsx) | application_evidence (migration 18) had no reader and no interface. | requirement | **server: `applicationEvidence` (built, tested, RLS checked)**; page: step 1 |
| 5 | "Resume sent" (job-detail-meta.tsx:54-58) | `smart-arranged` and premium modes show no label; a failed read-back is hidden (only "passed" is shown). | low (misleading by omission) | step 2 |
| 6 | START after STOP (journey-home.tsx:270) | Disabled with no reason once a person has any sent application (the onboarding reasons are not shown on Home). Seen in the journey. | medium | step 5 |
| 7 | Activity empty text (journey-home.tsx:485) | "The first round runs within the hour" also when stopped. | low | step 6 |
| 8 | Resume SAVE of pasted text (resume-upload.tsx:105-113) | Keeps `resume_file_path`; with "send my own resume exactly as uploaded" the old file goes out (apply.mjs ownResumeFile) while resume_submissions records the new text's hash with the old file. | medium (evidence accuracy) | step 8 |
| 9 | jobs.tsx:103-108 skip, :111-115 block; settings-controls.tsx:512-514 enable, :520-523 remove ("x", no label); search-essentials.tsx:127-135 "+ title" | Errors swallowed: a refused write looks like success. | low | step 9 |
| 10 | jobs.tsx:143 | Points to "run discovery from the dashboard": no such control on Home (it is in Advanced, diagnostics). | low | step 10 |
| 11 | /privacy (privacy.tsx:10, :16, body) | Says single-user / "the owner's", and "No data is shared with third parties": employers receive applications and free AI providers process resume text. | medium (truthfulness) | step 11 |
| 12 | Queue watch note (src/lib/opswatch.ts:43) | Showed the environment variable name `WATCHDOG_SAVE` to people. | low | **server text fixed (built)** |

Checked and working as labelled (handler read, server function or table
exists and does what the label says): onboarding steps and progress, resume
upload (private storage path per person), Gmail connect / sync / catch-up /
disconnect (with confirm), "+ ADD ELIGIBLE ROLES", radius, employment types
(saved immediately on the start card, with SAVE in search), U.S. work
authorization and sponsorship Yes/No (separate questions, U.S. only), START
preconditions, standing answers Yes/No/Save/Clear with the authorization
date, availability (days, times, hours, travel), Resolve All item "Answer"
scroll targets (ids exist), employer addresses, notices Done/Dismiss,
assessments "I've done it" / "Not needed", "I applied" / "Not applying",
reconsider (with warning confirm), recruiter visibility switches / Publish /
Revoke (confirm), portal accounts Show/Remove (confirm; the person's own
sealed passwords), Companies paging and add by URL, sign out.

Not covered by a person-facing control (backend capability without UI,
APEX-INVENTORY area H): `authorizeIntroduction` (owner decision I4, kept
off); a person's own data export (now `exportMyData`, step 12) and a
deletion request (none; the owner's `removeMember` removes a person). Both are listed in
docs/COMPETITIVE-MATRIX.md with how to build them.

## Part 3. Journeys driven (isolated, fictional)

Stack: local Postgres database `apx_ux_p` (production structure: template
`cmp_tpl2` plus every migration from 20261129110000, urgent notices
excluded), PostgREST on 3207, the e2e stand-in sign-in
(loadtest/e2e/gateway.mjs), the panel under `vite dev`, Playwright 1.63.0
headless. Three fictional people from loadtest/e2e/seed.mjs plus one new
person with nothing set up. No request left 127.0.0.1 (recorded).

| Journey | Step | Result | Evidence (database after the click) |
|---|---|---|---|
| onboarding | paste resume, SAVE | pass | resume_word_count=25 |
| onboarding | home city + remote only + Full-time + SAVE | pass | remote_only=true, employment_types={full_time}, home_city="Edison, NJ" |
| onboarding | U.S. work Yes / sponsorship No | pass | work_authorized=Yes, needs_sponsorship=No |
| onboarding | START with email not connected | pass (disabled, reasons listed) | |
| running | STOP in the dialog | pass | autopilot=false, auto_reply=false |
| running | START again after STOP | **finding 6** | button disabled, no reason shown |
| running | Resolve All | **finding 3** | no visible change; no request recorded (no dispatch in isolation) |
| running | standing answer Yes | pass | `{"drug_screen":{"value":"Yes","at":…}}` |
| running | availability Mon + Morning, confirm | pass | days=[mon], shifts=[morning], confirmed at set |
| running | application detail | **finding 4** (no evidence shown; SSN test value never reached the page) | |
| running | queue watch card | pass, with finding 12 (jargon) | |
| both | uncaught page errors | 0 | the only console errors were the realtime websocket the stand-in does not serve |

Evidence row-level security, checked twice: in SQL as `authenticated`
(person A reads 1 own row, 0 of B's; update and delete refused; insert for
B's posting refused by policy; anon refused) and through the API with each
person's token (person2 sees 1 row, person3 sees `[]`, PATCH 403 for both,
anon 401).

Scripts: kept in the session scratchpad (`uxpw/journeys.mjs`,
`uxpw/explore.mjs`); they need the stand-in stack above and are not part of
CI. The same journeys can run against the published panel after Lovable
applies the prompt (H8).
