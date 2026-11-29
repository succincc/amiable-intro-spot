# The simplified panel: plan and Lovable prompts

> The current interface was built from the three prompts below. The full
> redesign that follows it is `docs/UI-OVERHAUL.md`, which is the brief to
> work from now; this file is kept for what was built and why.

The default journey is six steps and one button, followed by a short feed.
Everything technical moves to an **Advanced** area, and nothing is removed.
The backend for this already exists and reads real tables with the person's
own session (`src/lib/journey.functions.ts`, tested in
`src/lib/journey-server.test.ts` and, against the real database with
row-level security, in `src/lib/journey.e2e.test.ts`). The interface is
Lovable's to build, and the prompts below are exact.

## Backend the pages call

All functions are in `@/lib/journey.functions` and are called with
`useServerFn`. Each one reads only the signed-in person's own rows.

| Function | Input | Returns |
|---|---|---|
| `getJourney()` | none | `{ steps: JourneyStep[6], complete, preconditions: { key, met, why }[], canStart, running, startSays, stopSays }` |
| `setAutopilotRunning({ on })` | `on: boolean` | Started: `{ ok: true, running: true, said, backfill }`. Stopped: `{ ok: true, running: false, said }`. Refused: `{ ok: false, running, said, unmet: Precondition[] }`. START is refused until every precondition is met. STOP is never refused |
| `getActivity({ days?, limit? })` | `days` 1–90 (default 14), `limit` ≤ 100 | `{ since, running, counts: { sent, confirmed, question, handoff, uncertain, message, assessment, interview, offer }, byYou: { sent, confirmed }, alreadyThere, applyYourself, booked: { start, end, kind, jobId, title, employer }[], needsYou, items: FeedItem[] }`. `counts.sent` and `counts.confirmed` are ApplyNow's own sends; an application the person made themselves is in `byYou` and never added to them |
| `recordHandledMyself({ jobId, outcome })` | `outcome: "applied" \| "not_applying"` | `{ ok, state, said }`. It changes only the person's own posting that is waiting on a human check, a sign-in, or the Apply-yourself list of job-board postings; "applied" is recorded as the person's own (`jobs.apply_mode = 'by_hand'`) |

`JourneyStep` = `{ n, key: "account"|"resume"|"email"|"preferences"|"confirm"|"start", label, done, current, detail, missing: string[], to }`.

`FeedItem` = `{ kind, by?, needsYou, at, title, employer, jobId, action, link }`
(`by` on a sent or confirmed item: `"applynow"`, `"you"` or `"already"`).
For a `handoff` or an `assessment`, `link` is the posting's or the
invitation's own `https://` address. Otherwise it is a panel page
(`/review`, `/inbox`, `/dashboard`).

These existing functions are reused unchanged:

- `listReview` / `saveReview` (`@/lib/review.functions`, plus `ReviewCard`) for step 5
- `gmailAuthUrl` / `gmailStatus` (`@/lib/engine.functions`) for step 3
- `afterResume` / `addEligibleTitles` (`@/lib/setup.functions`) for steps 2 and 4
- `reconsiderPosting` (`@/lib/reconsider.functions`) for "may already be sent"

`node uiwiring.mjs` lists every server function that no page calls yet. It
fails on a page that imports something that is not there, fetches an address
no route answers, links to a page that does not exist, or names a table or
column that no migration makes.

## Navigation after the change

- **Home** (`/dashboard`): the onboarding until START, and the feed after it.
- **Inbox** (`/inbox`), **Review** (`/review`), **Practice** (`/practice`): kept as they are.
- **Advanced** (`/advanced`): everything else, moved and not removed.

---

## Prompt 1: the six-step onboarding

> Rebuild the top of `/dashboard` as a mobile-first onboarding, shown while `getJourney().running` is false. Use `getJourney` from `@/lib/journey.functions` with `useServerFn` and react-query (query key `["journey"]`, refetch every 60 s and on window focus). Do not change any file in `src/lib`, `src/integrations` or `supabase`.
>
> Layout: a single column, max width 28rem, 16 px side padding. At the top, a progress line "Step {current n} of 6" and a 6-segment bar filled for each `step.done`. Below it, one card per step in order, using `step.label` as the title and `step.detail` as one line under it. Mark a done step with a check and collapse it to its title. The `step.current` card is expanded, and the others are collapsed. List `step.missing` as short bullets in the expanded card. Each expanded card holds the existing working control for that step. Reuse the existing components and server functions, and do not write new data logic:
>
> 1. **Your account** (`key "account"`): no control. If not done, show `step.detail` (for example "waiting for the owner's approval") and a "Check again" button that refetches.
> 2. **Upload your resume** (`"resume"`): the resume upload from Settings → resume, moved into a shared component `ResumeUpload` (same `extractResumeText` / `looksScanned` / `cleanResumeText` flow, same save to `profile.resume_text` and the resume file, then call `afterResume`). Settings keeps using the same component.
> 3. **Connect your email** (`"email"`): the existing Gmail connect button (`gmailAuthUrl`, opening Google's consent page) and `gmailStatus`'s `mismatch` message where present.
> 4. **Employment preferences** (`"preferences"`): the job titles list with "Add eligible roles" (`addEligibleTitles`), the home town (`TownField`), the radius, "remote welcome", and `EmploymentTypesField`. These are the same controls and saves as Settings → search, moved into a shared component `SearchEssentials` that Settings also uses.
> 5. **Confirm your information** (`"confirm"`): name, email and phone fields (the same saves as Settings → profile), then the existing `<ReviewCard />` unchanged.
> 6. **START** (`"start"`): list each `getJourney().preconditions` entry with a check or a cross and its `why`. Below the list, one large full-width button "START" (min height 56 px), enabled only when `canStart`. It calls `setAutopilotRunning({ on: true })`. If the result is `ok: false`, show `said` and each `unmet[i].why` in place, without a toast. If `ok: true`, invalidate `["journey"]`, `["activity"]`, `["start"]` and `["autopilot"]`, and the page switches to the home feed (prompt 2). Under the button, show `startSays` in small text.
>
> Each step's "Do this" link may also open `step.to` for the full page. No step shows numbers or claims that the backend has not returned. When `getJourney` fails, show the existing `ErrorLine` with retry. The old `StartCard`, `RecordCard`, `QuestionnaireCard` and `AutopilotCard` leave the home page and move to `/advanced` (prompt 3).

## Prompt 2: the home after START (mobile-first)

> When `getJourney().running` is true, `/dashboard` shows the home feed instead of the onboarding. Use `getActivity` from `@/lib/journey.functions` (query key `["activity"]`, `{ days: 14 }`, refetch every 60 s and on focus; also invalidate it on the existing realtime `jobs` and `emails` changes). Do not change any file in `src/lib`, `src/integrations` or `supabase`.
>
> Top of the page: a status strip "● Running" with one STOP button on the right. STOP calls `setAutopilotRunning({ on: false })` after a confirm sheet that shows `getJourney().stopSays`. Afterwards, invalidate `["journey"]`, `["activity"]` and `["autopilot"]`, and the onboarding's step 6 shows START again.
>
> Then three large counters in one row: "Sent" (`counts.sent`), "Confirmed" (`counts.confirmed`) and "Needs you" (`needsYou`), with "last 14 days" under them. When `needsYou` is 0, show "Nothing needs you. You will get an email for an interview, an assessment or an offer."
>
> Then the feed: `items` in the order returned (what needs the person comes first). Render each item as a full-width row (min height 56 px) with an icon by `kind` (sent, confirmed, question, handoff, uncertain, message, assessment, interview, offer), the `title`, the `employer` under it in muted text, and `at` as a relative time. When `action` is set, the row has a primary button with the `action` text:
>
> - `question`: opens `/review`.
> - `handoff`: opens `link` in a new tab (`target="_blank" rel="noopener noreferrer"`). Below that, two buttons: "I applied" calls `recordHandledMyself({ jobId, outcome: "applied" })`, and "Not applying" calls `recordHandledMyself({ jobId, outcome: "not_applying" })`. Show `said`, then refetch. Add a one-line note: "Pass the check yourself on the employer's site; we never get round it."
> - `uncertain`: opens a sheet that calls `reconsiderPosting({ jobId })` and shows its warning with the `confirmLabel` button, exactly as the dashboard's "needs you" list does today.
> - `message`, `interview`, `offer`: open `/inbox` (the existing inbox handles the reply).
> - `assessment`: opens `link` in a new tab.
>
> Rows with `needsYou: false` (sent, confirmed) have no button. Render employer and email text as plain text, never as HTML. Show 20 rows, then a "Show more" button. No fake data: while loading, show skeleton rows, and when the call fails, show `ErrorLine` with retry.

## Prompt 3: the Advanced area (nothing removed)

> Add a page `/advanced` (in `src/routes/_authenticated/advanced.tsx`) and an "Advanced" entry at the end of the navigation in `app-shell.tsx`. On mobile, it goes in the overflow menu. Move these existing sections there unchanged, as collapsible blocks, each with its current title. Every control keeps working exactly as now, and nothing is deleted:
>
> - From `/dashboard`: "pipeline", "today", "actions" (RUN DISCOVERY / RUN SCORING / RUN APPLY), "needs you" (the full list with reasons), "log", "confirmation gap", `AutopilotCard` (autopilot switch and daily cap), `StartCard` (the detailed switches and health lines), `RecordCard`, `QuestionnaireCard`, `AssessmentsCard`, and the agent status line.
> - From `/settings`: "agent" (the extension download and instructions, labelled "Optional: Chrome extension"), "job board logins", "applying", "experience", "companies", the large-employer import, "writing key", "calling (optional extra)", and the email block's Apps Script bridge.
> - Links to `/jobs`, `/answers` and, for the owner, `/admin`, which stay as pages.
>
> `/settings` keeps only profile, resume (`ResumeUpload`), search essentials (`SearchEssentials`) and email connect, which are the same components the onboarding uses. At the top of `/advanced`, add one line: "Technical controls and diagnostics. Autopilot runs without any of these; START and STOP are on Home." Run `node uiwiring.mjs` after the change. It must report 0 dangling, and `getJourney`, `setAutopilotRunning`, `getActivity` and `recordHandledMyself` must no longer appear under "no page calls yet".

---

## Checks after Lovable publishes

```
node uiwiring.mjs                              # 0 dangling; the journey functions are called
node panelcheck.mjs https://applynow.lol       # "release marker: … published"
```
