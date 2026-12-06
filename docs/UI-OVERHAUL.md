# The interface overhaul: exact instructions for Lovable

This document is the whole brief for redesigning ApplyNow's interface. It
replaces `docs/UI-PLAN.md` as the plan (that file's three prompts are what the
current interface was built from). It changes no backend: every control named
here already has a real server function, table or column behind it, listed
beside it. Nothing may be shown as working that is not wired to one of them.

The experience, in one line:

> upload resume → connect email → select preferences → confirm necessary
> information → **START** → then only what matters: activity, outcomes,
> questions that need an answer, employers' messages, interviews, offers.

Everything else that exists today (diagnostics, technical switches, manual
runs, lists of every posting) moves to `/advanced`. **Nothing is removed.**
Mobile first.

Contents: 1 Rules · 2 Pages and navigation · 3 Setup (four steps and START) ·
4 Home after START · 5 Questions · 6 Inbox · 7 Interviews and offers ·
8 Settings · 9 Advanced · 10 States every control has · 11 Mobile rules ·
12 Truthful counts · 13 Defects to fix on the way · 14 Inventory of today's
interface (keep / move / merge) · 15 Backend reference · 16 Acceptance checks
· 17 Prompts to paste, in order.

---

## 1. Rules (binding)

1. **Change only interface files**: `src/routes/**` (not `src/routes/api/**`),
   `src/components/**`, `src/hooks/**`, styles. Never edit `src/lib/**`,
   `src/integrations/**`, `src/routes/api/**`, `supabase/**`, `extension/**`,
   any root `*.mjs`, or `.github/**`. If something seems to need a backend
   change, stop and say which, with the exact call you wanted.
2. **No mock, no placeholder, no invented number.** Every figure, list and
   badge comes from the call named for it in this document. While a call is
   loading show a skeleton; when it fails show `ErrorLine` with retry; when it
   returns nothing show the empty text given here; when a feature is not set
   up in the database yet (`ready: false`) show the not-ready text given here.
   Never "coming soon".
3. **One START and one STOP**, and only through
   `setAutopilotRunning` (`@/lib/journey.functions`). No page writes
   `profile.autopilot` itself any more (see 13.2).
4. **Server functions** are called with `useServerFn` + react-query, exactly
   as today. Tables are read with the signed-in `supabase` client (row-level
   security shows each person only their own rows). Never pass a user id.
5. **Employer and email text is plain text.** Never render it as HTML, never
   make a link out of a string unless it starts with `https://` (the
   functions here already return safe links; check anyway, as today).
6. **Never show**: an SSN field, another person's anything, a portal password
   in clear by default (13.6), the words "agent offline" on Home (13.9), or a
   date of birth anywhere but the person's own profile form and the one review
   item that asks for it (13.8).
7. Keep every existing query key (section 15.3) so that the existing
   invalidations keep working.
8. After each prompt in section 17, these must pass (section 16):
   `node uiwiring.mjs` (0 dangling), `node schemacheck.mjs` (0 errors),
   `npx tsc --noEmit -p .`, `npx vitest run`.

---

## 2. Pages and navigation

| Route | Name in the nav | What it is after the overhaul |
|---|---|---|
| `/` | (sign in) | Unchanged: sign in, ask to be let in (`src/routes/index.tsx`) |
| `/dashboard` | **Home** | Setup (section 3) until START; the feed (section 4) after it |
| `/review` | **Questions** | What needs the person's answer (section 5) |
| `/inbox` | **Inbox** | Employers' messages and replies (section 6) |
| `/settings` | **Settings** | The four setup things again, editable (section 8) |
| `/advanced` | **Advanced** | Every technical control and diagnostic (section 9) |
| `/jobs`, `/answers`, `/practice` | (linked from Advanced; `/practice` also from an interview) | Unchanged pages |
| `/admin` | **Admin** (owner only) | Unchanged |
| `/privacy` | (footer link) | Unchanged |

Navigation (`src/components/mission-control/app-shell.tsx`):

- **Mobile (below `md`)**: a fixed bottom bar with four items, each at least
  56 px tall with a label under an icon: **Home**, **Questions**, **Inbox**,
  **More**. "More" opens a sheet with Settings, Advanced, Admin (owner),
  Privacy, Sign out.
- **Desktop**: the existing left rail with Home, Questions, Inbox, Settings,
  Advanced, Admin (owner), Sign out.
- **Badges**: Questions shows `getActivity().counts.question` when it is above
  0; Inbox shows `useEmailStats().unread` (view `v_email_stats.unread`) as
  today. Reuse the `["activity"]` query (same key, same arguments
  `{ days: 14, limit: 100 }`) so no second request is made.
- **Brand**: "ApplyNow" (replace "$ applypilot" in the shell).
- **Remove from the shell**: the "agent online/offline" indicator and the
  `useAgent` / `useAnswersNeedingCount` calls (13.1, 13.9). The agent's state
  stays on `/advanced`.
- A status dot beside the brand: "Running" (green) when
  `getJourney().running`, otherwise "Not started" (muted). Query key
  `["journey"]`.

---

## 3. Setup: four steps, then START

Shown on `/dashboard` while `getJourney().running === false`.

Data: `getJourney()` from `@/lib/journey.functions` (query key `["journey"]`,
refetch every 60 s and on window focus; invalidate after every save below).
It returns:

```
{ steps: JourneyStep[6], complete, preconditions: { key, met, why }[],
  canStart, running, startSays, stopSays }
JourneyStep = { n, key: "account"|"resume"|"email"|"preferences"|"confirm"|"start",
                label, done, current, detail, missing: string[], to }
```

The backend has six steps; the person sees **four numbered steps and START**:

| Shown as | Backend step `key` | Notes |
|---|---|---|
| (not a step) | `account` | Always done inside the panel (the route guard sends anyone not approved back to `/`). If `done` is false show one full-width notice with `step.detail` and a "Check again" button that refetches `["journey"]`; show nothing else |
| 1 Upload your resume | `resume` | |
| 2 Connect your email | `email` | |
| 3 Choose your preferences | `preferences` | |
| 4 Confirm your information | `confirm`, plus precondition `aikey` when present | |
| START | `start` | |

Layout: one column, max width 28 rem, 16 px side padding. At the top "Step
{n} of 4" (n = the first of the four not done; "Ready to start" when all four
are done) and a four-segment progress bar (a segment is filled when its step's
`done` is true, and for step 4 also when precondition `aikey` is absent or
met). One card per step: title = the name above, one line = `step.detail`,
a check when done. The first step not done is expanded; done steps are
collapsed and can be reopened. `step.missing` is listed as short bullets in an
expanded card. A step never shows a number the backend did not return.

For every step: **loading** = a skeleton card; **error** (the `["journey"]`
query failed) = `ErrorLine` with retry in place of all cards.

### Step 1: Upload your resume

Component: the existing `ResumeUpload` (`resume-upload.tsx`), with `open`.

| Control | Backend | States |
|---|---|---|
| "Upload resume" button (file input: .pdf, .docx, .txt) | Reads the text in the browser (`extractResumeText`, `looksScanned` from `@/lib/resume-parse`); uploads the file to storage bucket `artifacts` at `u/{user id}/resume/{sha256}.{ext}`; writes `profile.resume_text`, `resume_word_count`, `resume_file_path`, `resume_file_name`, `resume_error = null`; then calls `afterResume()` (`@/lib/setup.functions`) | busy: "reading {file}…"; ok: "saved {file} · {n} words"; scanned file: the existing message ("Almost no text came out of this file…"); error: the error's message. After success invalidate `["journey"]`, `["settings"]`, `["experience"]`, `["start"]` |
| What was read ("read from your resume: N job titles… and M past jobs…") | Result of `afterResume()`: `{ titles, roles }` | Shown only when either is above 0 |
| Paste box (textarea) + "Save" | `cleanResumeText` then `profile.resume_text`, `profile.resume_word_count` | The `SaveLine` states (saving, saved, error) as today |
| "Send my own resume exactly as uploaded" (checkbox) | `profile.tailor_resumes` (checked = `false`) | Reverts on error, with the message |
| Word count line | Computed from the text | "no resume: scoring and tailoring will not run" when empty |

Not ready / empty: with no resume on file the card shows only the upload
button, the paste box and `step.detail` ("every application is written from
it"). With a file uploaded but unreadable the backend's `step.detail` says so;
show it as a warning.

### Step 2: Connect your email

Component: the existing `GmailSettings` (`gmail-settings.tsx`).

| Control | Backend | States |
|---|---|---|
| "Connect Gmail" | `gmailAuthUrl()` (`@/lib/engine.functions`): `{ ok: true, url }` → `window.location.assign(url)`; `{ ok: false, message }` → show the message. Optional `{ returnTo }`: the panel page Google's return lands on (onboarding passes `/onboarding?step=<the step after Gmail>`); only `/settings`, `/onboarding` or `/dashboard`, checked by `@/lib/oauthreturn` when connecting and again by the callback, else Settings | busy: "connecting…". Not set up on the server (`ok: false`): show `message` as a warning; the button stays |
| Connected address, connected at, last sync | `gmailStatus()`: `{ connected, email, connected_at, last_sync_at, last_error, mismatch }`. Query key `["gmail-connection"]`, refetch 60 s | loading: `Cursor`; error: `ErrorLine` + retry |
| Mismatch warning | `gmailStatus().mismatch` (a sentence, or null) | Shown as `role="alert"` when not null; step 2 stays not done until it is resolved (the backend says so in `step.detail`) |
| Last error | `gmailStatus().last_error` | Shown as a warning when not null |
| "Sync now" | `gmailSync({})` → `{ ok, message }` | busy: "syncing…"; then show `message` |
| "Catch up · 60 days" | `gmailSync({ query: "in:inbox newer_than:60d", max: 200 })` | busy: "reading 60 days…" |
| "Disconnect" | `gmailDisconnect()` → `{ ok, message }` | **Add a confirm dialog** (13.7). After any of the three: invalidate `["gmail-connection"]`, `["email-sync"]`, `["emails"]`, `["stats"]`, `["journey"]` |

Coming back from Google: the server sends the browser to
`/settings?gmail=connected|failed&detail=…` (this address is fixed on the
server; do not change it). Keep `/settings` reading those two parameters as it
does today, and add: when `getJourney().running` is false, `/settings`
forwards at once to `/dashboard` carrying the same two parameters; `/dashboard`
accepts them in `validateSearch` exactly as `/settings` does, shows the banner
(`role="status"`, success or warning colour, the `detail` text or "Gmail
connected." / "Gmail connection failed.") above step 2, then removes them from
the address with `navigate({ search, replace: true })`.

Under the card, one line of small text: "ApplyNow reads this mailbox for
receipts, verification codes and employers' replies, sends replies you
approve, and checks when you are free. It asks Google for: read, send, your
address, and calendar free/busy."

### Step 3: Choose your preferences

Component: the existing `SearchEssentials` (`search-essentials.tsx`) in its
non-technical form, with `open`.

| Control | Backend | States |
|---|---|---|
| Job titles (tags: type, Enter adds, tap removes) | `search_config.titles` (text[]) | |
| "Add roles from my resume" | `addEligibleTitles()` (`@/lib/setup.functions`) → `{ ok: true, titles, added }` or `{ ok: false, message }` | busy: "reading your resume…"; then "added N roles…" or "every role your resume shows is already on the list." or the message |
| Home town | `TownField` (`searchTowns({ q })`, `zipsFor({ city, state })` from `@/lib/places.functions`) → `profile.home_city`; on change also `profile.home_lat = null`, `home_lon = null` | The field's own loading and no-match states as today |
| Radius (slider 0 to 100 mi; 0 = no limit) | `search_config.radius_miles` | The note under it reads `v_stats.within_25mi` / `within_40mi` (`useStats`) as today; hide the note while those are loading |
| "Include remote jobs" | `search_config.include_remote` | |
| Employment types | `EmploymentTypesField` → `search_config.employment_types` (through `normalizeEmploymentTypes`), `search_config.employment_unknown` | |
| "Save" | One `search_config` update (as `SaveLine` does today, including `daily_cap` unchanged) and the `profile.home_city` update | saving, saved, error. After save invalidate `["journey"]`, `["settings"]`, `["autopilot"]`, `["start"]` |

Remove from this step (they stay in Advanced → Search rules): sources list,
"same state only", "only jobs in my country", "keep jobs whose location can't
be determined", locations, "remote ok", salary floor, daily cap, the two
score sliders, exclude lists, no-go patterns. Note: the save today refuses
with "add at least one location" when `search_config.locations` is empty; in
this simple form, if it is empty, save `["Remote"]` when "Include remote jobs"
is on and otherwise the home town's "City, ST", so the person is never asked
for a field they cannot see.

### Step 4: Confirm your information

Three parts in one card, in this order.

**4a. Contact details.** The existing `ProfileBlock` with `contactOnly`
(`settings-controls.tsx`).

| Control | Backend | States |
|---|---|---|
| Full name, Email, Phone | `profile.full_name`, `profile.email`, `profile.phone` | |
| "Save" | `profile` update of exactly those three; then `syncAnswers()` (`@/lib/engine.functions`) in the background; invalidate `["journey"]` | saving, saved, error |

**4b. What we will say for you.** The existing `<ReviewCard />`
(`review-card.tsx`), unchanged in behaviour: `listReview()` and
`saveReview({ key, answer? , skip? })` from `@/lib/review.functions`. The assumed-facts group may be confirmed in one press with
`confirmShownFacts({ items })`, each item through the same save.

| Control | Backend | States |
|---|---|---|
| Each item (question, what is on file, options or a text box) | `listReview().items[]`: `{ key, source, reason, question, onFile, conflicting, kind, options, sensitive, skippable, blocks, frees }` | loading: `Cursor`; error: `ErrorLine` + retry; empty: "Nothing to confirm. Nothing is assumed for you." |
| "Save answer" / "Keep: {on file}" | `saveReview({ key, answer })` → `{ ok: true, reconsidered }` or `{ ok: false, message }` | saving; `ok: false` → the message in place (`role="alert"`); `ok: true` → "{reconsidered} applications back in the queue"; refetch `["review"]`, `["knowledge"]`, `["questionnaire"]`; invalidate `["journey"]`, `["jobs"]`, `["stats"]`, `["onboarding-status"]`, `["settings"]` |
| "Skip (I prefer not to say)" | `saveReview({ key, skip: true })`; shown only when `item.skippable` and `item.source !== "statement"` | |
| Not ready | `listReview().ready === false` | Items of source `fact`, `statement` and `answer` are disabled (`reviewItemDisabled`), with one line: "This list opens after the next update." |

During setup show only the groups "Assumed on your behalf: please confirm"
(`source: "fact"`), "One answer for every application: please answer"
(`"statement"`) and "Saved answers we can't confirm you gave" (`"answer"`).
The group "Applications waiting on you" (`"question"`) and the "What we know
about you" summary belong to the Questions page (section 5); they do not hold
START.

**4c. Your free writing key** (no longer a step: `preconditions` never
contains `key: "aikey"` now, for anyone; the shared free pool serves
everyone (provision.mjs). The key part lives in Advanced Settings,
optional.) The existing
`<AiKey />` (`ai-key.tsx`), primary key part only (the backup key stays in
Advanced).

| Control | Backend | States |
|---|---|---|
| Saved or not | `aiKeyStatus()` (`@/lib/aikey.functions`) → `{ ok: true, set, backup, since }` or `{ ok: false, message }`. Query key `["ai-key"]` | loading: skeleton; `ok: false`: the message as a warning |
| Key box (password field) + "Save" | `saveAiKey({ key })` → `{ ok }` or `{ ok: false, message }` (the server checks the key before saving) | busy: "checking…"; then "saved…" or the message; invalidate `["ai-key"]`, `["journey"]` |
| "Remove my key" | `clearAiKey()` | Shown only when `set` |
| The four numbered instructions and the link to aistudio.google.com/apikey | Static text, as today | |

**4d. My keys** (owner, 6 Dec 2026: the member's own keys, any number per
provider, used before ApplyNow's shared keys, top to bottom, each until its
allowance is spent). `<MyKeys />` (`ai-key.tsx`), in Advanced Settings under
`<AiKey />`. The page is told a key's provider, its label and its last four
characters, never the key (`@/lib/keylist`).

| Control | Backend | States |
|---|---|---|
| The list, in the order the keys are asked | `listMyKeys()` (`@/lib/aikey.functions`) → `{ ok: true, keys: [{ id, provider, label, tail, added }] }` or `{ ok: false, message }`. Query key `["my-keys"]` | loading: skeleton; empty: "No keys of your own in this list yet." |
| Up / Down beside each | `moveMyKey({ id, dir })` | Up disabled on the first, Down on the last; invalidate `["my-keys"]`, `["journey"]` |
| Remove beside each | `removeMyKey({ id })` | invalidate `["my-keys"]`, `["journey"]` |
| Provider, key (password field), account ID (Cloudflare only), name + "Add key" | `addMyKey({ provider, key, account?, label? })` → `{ ok }` or `{ ok: false, message }` (the shape checked, then the provider asked for its model list, which spends nothing) | busy: "Checking…"; then "Saved…" or the message |

### START

A card below the four steps.

| Control | Backend | States |
|---|---|---|
| Checklist | `getJourney().preconditions[]`: a check or a cross and `why` for each | |
| **START** (full width, at least 56 px tall) | `setAutopilotRunning({ on: true })` → `{ ok: true, running: true, said, backfill }` or `{ ok: false, running, said, unmet: Precondition[] }` | Disabled unless `canStart`. busy: "starting…". Refused (`ok: false`): show `said` and each `unmet[i].why` in place (`role="alert"`), no toast. Started: invalidate `["journey"]`, `["activity"]`, `["start"]`, `["autopilot"]`; the page becomes section 4. A thrown error: its message in place |
| What START does | `getJourney().startSays` in small text under the button | |

Nothing else is on Home during setup: no discovery card, no apply-yourself
list, no diagnostics.

---

## 4. Home after START

Shown on `/dashboard` while `getJourney().running === true`.

Data: `getActivity({ days: 14, limit: 100 })` from `@/lib/journey.functions`,
query key `["activity"]`, refetch every 60 s and on window focus; also
invalidated by the existing realtime listeners on `jobs` and `emails`
(`useRealtimeInvalidate`). It returns:

```
{ since, running,
  counts: { sent, confirmed, question, handoff, uncertain, message,
            assessment, interview, offer },
  byYou: { sent, confirmed },      // applied by the person themselves
  alreadyThere,                    // found already with the employer
  applyYourself,                   // job-board postings on their own list
  booked: { start, end, kind, jobId, title, employer }[],  // interviews with a time
  needsYou,
  items: FeedItem[] }
FeedItem = { kind, by?, needsYou, at, title, employer, jobId, action, link }
kind ∈ sent | confirmed | question | handoff | uncertain | message |
       assessment | interview | offer
by   ∈ "applynow" | "you" | "already"   (on sent and confirmed items)
```

`counts.sent` and `counts.confirmed` are ApplyNow's own sends only (section
12).

While loading: the status strip and three skeleton rows. On error:
`ErrorLine` with retry under the status strip (STOP still works).

### 4.1 Status strip (always first)

| Control | Backend | States |
|---|---|---|
| "● Running" | `getJourney().running` | |
| **STOP** (outline button, right) | Opens a confirm dialog titled "Stop Autopilot?" whose text is `getJourney().stopSays`; "STOP" calls `setAutopilotRunning({ on: false })` → `{ ok: true, running: false, said }` | busy: disabled; then toast `said`; invalidate `["journey"]`, `["activity"]`, `["autopilot"]`. Error: toast the message; the dialog stays open |

### 4.2 Needs you (only when `needsYou > 0`)

Title "Needs you ({needsYou})". The items with `needsYou: true`, in the order
returned. Each is a full-width card (at least 56 px tall): an icon by `kind`,
`title`, `employer` (muted, when not null), `at` as a relative time (when not
null), and one primary button whose text is `action`.

| `kind` | Primary action | Extra controls | Backend |
|---|---|---|---|
| `question` | Opens `/review` | | The count is `counts.question` |
| `handoff` | Opens `link` in a new tab (`target="_blank" rel="noopener noreferrer"`); only when `link` starts with `https://` | "I applied" and "Not applying"; one line: "Pass the check yourself on the employer's site; we never get round it." | `recordHandledMyself({ jobId, outcome: "applied" \| "not_applying" })` → `{ ok, state, said }`; toast `said`; refetch `["activity"]`; invalidate `["jobs"]` |
| `uncertain` | The existing `ReconsiderControl` (label = `action`) | Its dialog: title "This may already have been sent", the server's `warning` text, the tick box "I understand this may send a second application", "Cancel", "Offer it again" (disabled until ticked) | `reconsiderPosting({ jobId })`, then `reconsiderPosting({ jobId, confirm: true })` (`@/lib/reconsider.functions`) → `{ state, warning, confirmLabel, message }` |
| `message` | Opens `/inbox` | | |
| `assessment` | Opens `link` in a new tab when it starts with `https://`; opens `/inbox` when `link` is `/inbox`; no button when `link` is null | One line: "Yours to take." | Details are on Advanced → Assessments (`listAssessments()`) |
| `interview` | Opens `/inbox` | A second, quiet button "Practise" → `/practice` | |
| `offer` | Opens `/inbox` | | |

When `needsYou === 0`: one line, "Nothing needs you. You will get an email
for an interview, an assessment or an offer."

### 4.3 Numbers (one row of three, large)

| Label | Value | Under it |
|---|---|---|
| Sent | `counts.sent` | "by ApplyNow, last 14 days" |
| Confirmed | `counts.confirmed` | "by the employer" |
| Needs you | `needsYou` | |

Under the row, only when above 0, one line each (small, muted):
"You applied yourself: {byYou.sent} ({byYou.confirmed} confirmed)" and
"Already with the employer when we looked: {alreadyThere}". Never add these to
"Sent".

### 4.4 Interviews

Shown when `booked.length > 0` or `counts.interview > 0`.

| Control | Backend | States |
|---|---|---|
| Each booked interview: date and time (the person's own clock), `kind` in words ("in person", "phone", "video"), `title`, `employer` | `getActivity().booked[]` | Empty: the section is not shown |
| "Practise" | Link to `/practice` | |
| Interview requests not yet booked | The `interview` items of 4.2 | |

### 4.5 Offers

Shown when `counts.offer > 0`: the `offer` items (4.2), each opening `/inbox`.
No other control: an offer is the person's to answer.

### 4.6 Apply yourself (collapsed entry)

Shown when `applyYourself > 0`: a row "Job boards: {applyYourself} to apply to
yourself (optional)" that expands the existing `ApplyYourselfCard`
(`apply-yourself-card.tsx`).

| Control | Backend | States |
|---|---|---|
| The list | `jobs` (`id,title,company,tailored_resume,last_error`) where `status = 'needs_help'` and `help_reason = 'apply_yourself'`, with `board_routes!board_routes_job_id_fkey(board,handoff,opened_at)`; 1,000 rows a page | loading: `Cursor`; error: `ErrorLine` + retry; empty: "Nothing to apply to yourself." (add this: today the list is blank) |
| "Open posting" | Opens `handoff.open_url` (only `https://`) in a new tab and sets `board_routes.opened_at = now()` for that `job_id` | Error: toast |
| "Download tailored resume" | From `jobs.tailored_resume`, when `handoff.resume === "tailored"`; otherwise the text "resume on file" | |
| Each prepared answer + "Copy" | `handoff.ready[]` (`question`, `answer`, `from`) | Copy failure: toast "Could not copy." |
| "You answer these on the board" | `handoff.to_answer[]` | |
| "I applied" / "Not applying" | `recordHandledMyself({ jobId, outcome })` → toast `said`; refetch the list; invalidate `["activity"]`, `["jobs"]` | `ok: false`: the same toast (`said` explains) |

### 4.7 Activity (last)

Title "Activity". The items with `needsYou: false` (`sent`, `confirmed`), 20
at a time with "Show more". No buttons. The `title` already says who sent it
("Applied: …", "Applied by you: …", "Already with the employer: …",
"Confirmed by the employer: …"); show it as given. Empty: "Nothing sent yet.
The first round runs within the hour."

Not on Home after the overhaul: the discovery card (moves to Advanced), any
diagnostics, any "agent" wording.

---

## 5. Questions (`/review`)

| Block | Component | Backend | States |
|---|---|---|---|
| Applications waiting on you | `ReviewCard`, group `source: "question"` first | `listReview()`, `saveReview()` (section 3, step 4b) | Empty: "No questions. Nothing is waiting on you." |
| Assumed on your behalf / One answer for every application / Saved answers we can't confirm | `ReviewCard`, the other three groups | The same | Shown only when they have items |
| What we know about you | `KnowledgeSummary` | `getKnowledge()` (`@/lib/knowledge.functions`) → `{ ready, builtAt, summary: { verified, derived, unknown }, askNow }`; query key `["knowledge"]` | `ready: false` or `summary: null`: "Your summary appears after the next applying round."; error: `ErrorLine` + retry. Never render date-of-birth entries (the existing filter stays) |
| Borderline postings (the existing swipe card: PASS / QUEUE IT) | `JobReview` in `review.tsx` | `jobs` where `status = 'review'` (`useJobsByStatus("review", 300)`); QUEUE IT → `reconsiderPosting`; PASS → `jobs.status = 'skipped'`, `skip_reason = 'passed in review'` | Move this block to `/advanced` under "Postings held for your yes" (it is a tuning control, not a question). Empty: "nothing to review." |

---

## 6. Inbox (`/inbox`)

Unchanged in what it does; restyled for mobile.

| Control | Backend | States |
|---|---|---|
| The list (500 newest) | `emails` (`*`) with `jobs(company)`, ordered by `received_at` desc | loading: `Cursor`; error: `ErrorLine` **with retry** (add the retry: today there is none); empty: "No messages from employers yet." |
| Category chips with unread counts | `emails.category` ∈ interview, offer, action_needed, rejection, confirmation, other; unread = `is_read === false` | Labels in plain words: Interviews, Offers, Needs a reply, Not selected, Receipts, Other |
| Open a message | Sets `emails.is_read = true` | |
| Message text | `emails.body ?? emails.snippet`, as plain text in a wrapping block (no `<pre>` that scrolls sideways on a phone) | |
| "Not sent automatically: …" | `emails.reply_error` starting with `held:` | |
| "This may already have been sent; check your Gmail Sent folder" | `emails.reply_state === 'failed'` and `reply_error === 'sending'` | No send button in this state |
| "Reply failed: …" | `reply_state === 'failed'` with any other `reply_error` | |
| Reply draft (textarea) | `emails.reply_draft` | Shown when there is a draft and it is not sent |
| "Send" | `emails` update: `reply_draft`, `reply_state = 'approved'`, `reply_error = null`, `reply_by = 'person'` | busy: disabled; error: `ErrorLine`. Label under an approved draft: "Queued. It is sent by the next mail round, within about half an hour." (replace the wording about a "Gmail bridge" and "5 minutes": the mail round runs about every 25 minutes) |
| "Discard" | `reply_state = 'none'`, `reply_draft = null`, `reply_error = 'discarded'` | |
| "Rewrite" | `reply_draft = null` (the next mail round drafts again) | |
| Reply state chip | `emails.reply_state`: draft → "drafted", approved → "queued", sent → "sent {time}", failed → "failed" | |

---

## 7. Interviews and offers

There is no new page. Interviews and offers appear on Home (4.4, 4.5) and in
the Inbox. `/practice` (unchanged) is reached from an interview's "Practise"
button and from Advanced. Its data: `jobs` (`id,title,company,description,
full_description,status`) with `status` in interview, applied, offer; and
`profile`. It uses the browser's own speech features; where the browser has
none, it shows the words only, as today.

The calendar of interview windows (`InterviewCalendar`) and "when I can
interview, in words" live in Settings (section 8).

---

## 8. Settings (`/settings`)

The same four things as setup, editable at any time, plus how ApplyNow writes
to employers. Each block is the same component the setup uses.

| Block | Component | Backend |
|---|---|---|
| Resume | `ResumeUpload` | Section 3, step 1 |
| Email | `GmailSettings` | Section 3, step 2 |
| Preferences | `SearchEssentials` (non-technical) | Section 3, step 3 |
| Your information | `ProfileBlock` (full form) | `profile` columns: `full_name`, `preferred_name`, `email`, `phone`, `address`, `city` (through `TownField`, which also fills `state`, `country`, `postal_code`), `state`, `postal_code`, `country`, `linkedin_url`, `github_url`, `portfolio_url`, `target_role`, `years_experience`, `education_level`, `earliest_start`, `salary_expectation`, and the selects `work_authorized`, `needs_sponsorship`, `over_18`, `citizenship`, `can_background_check`, `willing_to_relocate`, `veteran_status`, `disability_status`, `gender`, `hispanic_latino`, `race_ethnicity`, and `date_of_birth` with its note (13.8). Save → one `profile` update of those fields, then `syncAnswers()` |
| When you can interview | `InterviewCalendar` + the one-line "in words" field | `profile.availability_slots` (jsonb, through the component's own save), `profile.interview_holds` (read only), `profile.availability` (text, saved on blur) |
| How we write to employers | `CommunicationCard` | `getCommunication()` → `{ ready, autopilot, autoReply, kinds[], calendarReadable, availabilityStated, facts[] }`; `setCommunication({ kind, on })` → `{ ok, error? }`. Query key `["communication"]`. `ready: false`: "Automatic replies are not set up on this account yet." (13.5). loading: `Cursor`; error: `ErrorLine` + retry. A failed switch reverts and toasts `error` |
| Email me | Three switches | `profile.daily_summary`, `profile.notify_moments`, `profile.follow_up` (each its own update; revert on error) |
| Immediate notices | `NoticesCard` (new), directly under "Email me" | `getNotices()`, `setNoticePrefs({...})`, `setNoticeHandled({ id, how })` (`@/lib/notices.functions`). Query key `["notices"]`. Built exactly as `docs/LOVABLE-COMMS.md` prompt 1. `ready: false`: "Immediate notices are not set up on this account yet." |
| Scheduling preferences | `SchedulingCard` (new), directly under "When you can interview"; its "book from scheduling links" sub-switch sits inside `CommunicationCard`'s "Arrange interview times" | `getScheduling()`, `setScheduling({...})` (`@/lib/scheduling.functions`). Query key `["scheduling"]`. Built exactly as `docs/LOVABLE-COMMS.md` prompts 3 and 4. `ready: false`: "Scheduling preferences are not set up on this account yet." |
| Sign out | Button | `supabase.auth.signOut()` then `/` |

Everything else that is on `/settings` today moves to `/advanced` (section
9). The Discovery sources and My archive cards move there too.

---

## 9. Advanced (`/advanced`): everything else, nothing removed

First line, as today: "Technical controls and diagnostics. Autopilot runs
without any of these; START and STOP are on Home." Then collapsible sections
(closed by default, each summary at least 44 px tall), in this order. Each
keeps its current behaviour and backend exactly.

| Section | Component (file) | Backend it uses today |
|---|---|---|
| Status | the status line of `DashboardDiagnostics` | `agent` (`useAgent`), `runs` (`useRuns(60)`), `v_stats` (`useStats`) |
| Start, in detail | `StartCard` | Reads `profile`, `search_config`, `email_sync.last_run_at`, `answers` count, `jobs` count, `google_tokens`, `aiKeyStatus()`. **Its START and "pause" must call `setAutopilotRunning`** (13.2) |
| Autopilot and daily cap | `AutopilotCard` | `profile.autopilot` (read), `search_config.daily_cap` (write), `applications_today()` (rpc). **The checkbox must call `setAutopilotRunning`** (13.2) |
| Your record | `RecordCard` | `onboardingStatus()` |
| Questions holding up applications | `QuestionnaireCard` | `listQuestionnaire()`, `saveQuestionnaireAnswer({ key, answer })` |
| Postings held for your yes | `JobReview` (moved from `/review`) | Section 5 |
| Assessments | `AssessmentsView` (`assessments-view.tsx`, gen/assess: six categories; replaces `AssessmentsCard`) | `listAssessmentCategories()`, `setAssessmentDone({ id, what })` |
| Review past applications | `PastApplicationsCard` | `listPastApplications()`, `markPastApplicationReviewed({ jobId, reviewed })` |
| Pipeline | the grid of counts | `v_stats` |
| Confirmation gap | `ConfirmationCard` | `v_email_stats.applications_sent`, `applications_confirmed` |
| Today | three numbers | `v_stats.applied_today`, `interviews`, `offers`; `v_email_stats` |
| Run now | RUN DISCOVERY, RUN SCORING, RUN APPLY, "dry run" | `runSweep({ only })`, falling back to `runDiscovery()` / `runScoring()`; `runApplier({ max_jobs: 25, dry_run })` |
| Needs you (every reason) | the list with `ReconsiderControl` | `jobs` where `status = 'needs_help'` (`useJobsByStatus("needs_help", 50)`) |
| Log | last ten runs | `runs` |
| Discovery (last 14 days) | `DiscoveryCard` (moved from Home) | `discovery_rounds` |
| Discovery sources | `DiscoverySources` (moved from Settings) | `discovery_sources` (select, insert, update, delete) |
| Call sheet, call rehearsal | `CallSheet`, `CallRehearsal` | `jobs` (`phone`, `call_state`, `call_note`, `call_at`), `profile` |
| Applying: portal accounts | `ApplyingBlock` | `profile.create_accounts`, `profile.account_recovery`, `listSiteAccounts()`, `saveSiteAccount({ host, email, password, note })`, and add `removeSiteAccount({ host })` (13.4) |
| Experience | `ExperienceBlock` | `experience` (select, insert, update, delete) |
| Companies and the large-employer import | `CompaniesBlock`, `LargeEmployerImport` | `companies`, `addCompanyByUrl({ url, name? })`, `v_candidate_stats`, `company_candidates`, `verifyCandidates({ limit, retry, retryBefore })` |
| Search rules | `SearchEssentials` with `technical` | every `search_config` column it shows today |
| Email, in detail | `EmailBlock` | `profile.auto_reply`, `email_sync` (`last_run_at`, `last_status`, `last_error`), the Apps Script bridge text |
| Writing key and backup key | `AiKey` (both parts) | `aiKeyStatus()`, `saveAiKey`, `clearAiKey`, `saveBackupKey`, `clearBackupKey` |
| Calling (optional, paid by the person) | `CallingExtra` | `callingStatus()`, `saveCallingKeys(...)`, `clearCallingKeys()`, `profile.calls_enabled`, `calls_min_score`, `calls_targets_only` |
| Optional: Chrome extension | `AgentBlock` | `agent` (`useAgent`), the file `/applypilot-extension.zip` |
| My archive | `ArchiveCard` (moved from Settings) | `archive_ledger` |
| Links | Jobs, Answers, Practice, Admin (owner) | the unchanged pages |

---

## 10. States every control has

Use the existing building blocks in `async-state.tsx` (`Cursor`, `Empty`,
`ErrorLine`, `Section`, `Btn`).

| State | What to show |
|---|---|
| Loading | A skeleton of the control's own shape (`animate-pulse`), or `Cursor`. Never a zero, never an empty list that looks like "nothing" |
| Empty | The exact sentence given for that control in this document |
| Error | `ErrorLine` with the error's message and a retry that refetches that query only. A failed save shows its message beside the control and puts the control back to what is stored |
| Not ready | Where a function returns `ready: false` (the database has not been given that feature yet): the exact sentence given here, and no controls for it |
| Busy | The pressed button disabled, with its busy word ("saving…", "starting…") |
| Refused | Where a function returns `ok: false` with a `message` / `said` / `error`: that text, in place, as `role="alert"` |
| Offline | The browser's own `online` event already reconnects the realtime listeners (`useRealtimeInvalidate`); no extra banner |

---

## 11. Mobile rules

- Design at 360 px wide first. One column. No horizontal scrolling anywhere,
  including tables (stack rows into cards below `sm`), long words
  (`break-words`) and message text.
- Every button, switch row, chip and list row is at least 44 px tall; START,
  STOP and each bottom-bar item at least 56 px.
- Body text 16 px on mobile (inputs too, so iOS does not zoom); nothing below
  12 px.
- Dialogs become bottom sheets on mobile (`max-h-[90dvh]`, scroll inside).
- The bottom bar never covers content (`pb-24` on the page, safe-area inset).
- Focus is visible; every icon-only control has an `aria-label`; collapsible
  headers have `aria-expanded`; feedback uses `role="status"` or
  `role="alert"`.
- Colour is never the only signal (a check or a word beside every colour).
- Existing palette and tokens only. No emoji.
- Relative times ("5m", "2h") as `relTime` does; dates in the person's own
  locale.

---

## 12. Truthful counts

An application the person made themselves is never shown or counted as one
ApplyNow sent. The backend marks every application with who sent it
(`jobs.apply_mode`: empty = ApplyNow; `by_hand` = the person, through "I
applied" or a job board's own receipt; `found_applied` = the employer's page
said one was already there; `assisted` = the optional extension's by-hand
list).

| Where | Rule |
|---|---|
| Home numbers | "Sent" = `counts.sent`; the person's own are the separate line `byYou.sent` (4.3) |
| Feed rows | Show `title` as returned; it already says "Applied by you" or "Already with the employer" |
| Advanced → Today / Pipeline / Confirmation gap | Label the totals "applications on record" (they include the person's own), and add under them "of which applied by you: N" from `jobs` count where `apply_mode = 'by_hand'` (for Today add `applied_at >= start of today`). `supabase.from("jobs").select("id", { count: "exact", head: true }).eq("apply_mode", "by_hand")` |
| Advanced → Autopilot | "{n} of {cap} sent today" uses `applications_today()`; say "sent by ApplyNow today" |
| Anywhere | Never write "sent automatically" or "without you" beside a number that includes `by_hand` or `assisted` rows |

---

## 13. Defects to fix on the way (each is interface-only)

1. **A listener nobody hears.** `useAnswersNeedingCount`
   (`src/hooks/use-mission-control.ts`) and `/answers` listen for live changes
   to `answers`, which the database does not publish (only `agent`, `emails`,
   `jobs`, `runs` are). Remove both `useRealtimeInvalidate("answers", …)`
   calls; give the `/answers` list `refetchInterval: 60_000`. The shell no
   longer needs the count (section 2).
2. **Two more STARTs that skip the checks.** `StartCard`'s START writes
   `profile` directly (`set({ ...STARTED })`) and its "pause" writes
   `autopilot: false`; `AutopilotCard`'s checkbox writes `profile.autopilot`.
   Replace all three with `setAutopilotRunning({ on })` and show a refusal
   (`ok: false`: `said` and `unmet[].why`) in place. There is no separate
   backfill call: `setAutopilotRunning` already asks for the first reading.
3. **"Skip" on a posting already sent.** In `/jobs`, hide "skip" and "block"'s
   status change when `status` is applied, interview, offer or rejected, or
   when `send_hold` is set, or `help_reason` is unconfirmed or interrupted
   ("block" may still add the employer to `search_config.exclude_companies`).
4. **A portal account cannot be removed.** In Advanced → Applying, add
   "Remove" beside each saved account: confirm dialog, then
   `removeSiteAccount({ host })` (`@/lib/site-accounts.functions`), then
   invalidate `["site-accounts"]`.
5. **"Coming soon", and "five minutes".** `CommunicationCard`'s not-ready
   line becomes "Automatic replies are not set up on this account yet." The
   auto-reply note in `EmailBlock` ("goes out within five minutes") and the
   inbox's queued label become "within about half an hour": the mail round
   runs about every 25 minutes.
6. **Portal passwords in clear.** In Advanced → Applying, show each password
   as dots with a "Show" button (per row, off again on leaving the page).
7. **Disconnect without asking.** `GmailSettings`' DISCONNECT gets a confirm
   dialog: "Disconnect Gmail? Receipts, codes and replies will stop being
   read until you connect again."
8. **Date of birth, in one place only.** The `date_of_birth` field stays in
   Settings → Your information, with this note under it: "Used only to work
   out whether you are 18 or over. Never typed into an employer's form." It
   is not part of setup (`ProfileBlock contactOnly` already leaves it out) and
   is never shown in a summary (the existing filter in `KnowledgeSummary`
   stays).
9. **"Agent offline" on every page.** The shell's indicator reads the
   extension's heartbeat and tells people the system is off when it is not.
   Remove it from the shell; Advanced → Status keeps it, labelled "Last
   applying round" (from `runs`, kind `apply`) and "Optional extension:
   online / not in use" (from `agent`).
10. **Inbox error without retry**; **Apply-yourself list with no empty text**
    (sections 6 and 4.6).
11. **Two dashboards' worth of cards on Home.** `journey-home.tsx` renders
    `ApplyYourselfCard` and `DiscoveryCard` under both the setup and the feed.
    After the overhaul neither is shown during setup; after START only the
    collapsed apply-yourself entry (4.6) is.

---

## 14. Inventory of today's interface: keep, move or merge

Every visible control that exists today, by file, with where it goes. "Keep" =
stays where it is, restyled. "Move" = same control and backend, new place.
"Merge" = folded into another control that does the same job.

### `src/routes/_authenticated/dashboard.tsx` → `journey-home.tsx`

| Control | Backend | Decision |
|---|---|---|
| Six step cards, "Step n of 6", progress bar | `getJourney()` | Merge into the four steps + START (section 3) |
| "Check again" (account) | refetch `["journey"]` | Keep, as the notice in section 3 |
| START, checklist, refusal text | `setAutopilotRunning({ on: true })` | Keep |
| "Do this on the full page" links | `step.to` | Remove the link (each step is complete in place); Settings has the full forms |
| "● Running", STOP, confirm dialog | `setAutopilotRunning({ on: false })` | Keep (4.1) |
| Sent / Confirmed / Needs you | `getActivity()` | Keep, with the by-you line (4.3) |
| Feed rows and per-kind actions | `getActivity().items`, `recordHandledMyself`, `ReconsiderControl` | Keep, split into Needs you / Interviews / Offers / Activity (section 4) |
| "Show more" | client-side | Keep (4.7) |
| `ApplyYourselfCard` | `jobs`, `board_routes`, `recordHandledMyself` | Move into the collapsed entry (4.6) |
| `DiscoveryCard` | `discovery_rounds` | Move to Advanced |

### `src/routes/_authenticated/settings.tsx` → `settings-controls.tsx`

| Control | Backend | Decision |
|---|---|---|
| Gmail result banner (`?gmail=`, `?detail=`) | query string from the server's callback | Keep; forward to Home during setup (section 3, step 2) |
| `ProfileBlock` (full) | `profile`, `syncAnswers()` | Keep in Settings (13.8 for the date of birth's note) |
| `ResumeUpload` | section 3, step 1 | Keep in Settings; also setup step 1 |
| `ResumeBuilder` (inside `ResumeUpload`, "I don't have a resume — build one for me") | `profile`, `experience`, `expandJob()` | Keep: shown while there is no resume; writes one from the jobs entered |
| `SearchEssentials` (simple) | `search_config`, `profile.home_city`, `addEligibleTitles()` | Keep in Settings; also setup step 3 |
| Email block: `GmailSettings` | `gmailStatus`, `gmailAuthUrl`, `gmailSync`, `gmailDisconnect` | Keep in Settings; also setup step 2 |
| `CommunicationCard` | `getCommunication`, `setCommunication` | Keep in Settings |
| `DiscoverySources` | `discovery_sources` | Move to Advanced |
| `ArchiveCard` | `archive_ledger` | Move to Advanced |

### `src/routes/_authenticated/advanced.tsx` (`DashboardDiagnostics` + `SettingsControls advanced`)

| Control | Backend | Decision |
|---|---|---|
| Links: Jobs, Answers, Admin | pages | Keep; add Practice |
| Status line ("cloud agent applying", "agent never run", queue n) | `agent`, `runs`, `v_stats` | Keep, reworded (13.9) |
| "No applications submitted yet…" notice | `agent`, `runs`, `v_stats.applied_today` | Keep |
| `StartCard`: step list, employment types, START, pause, health lines | `profile`, `search_config`, `email_sync`, `answers`, `jobs`, `google_tokens`, `aiKeyStatus()`, `profile.health_state` | Keep; START/pause through `setAutopilotRunning` (13.2) |
| `RecordCard` | `onboardingStatus()` | Keep |
| `QuestionnaireCard` rows, "Save answer" | `listQuestionnaire()`, `saveQuestionnaireAnswer()` | Keep (the same questions are on the Questions page through `ReviewCard`) |
| `CallSheet`: number link, "what to say", five outcome buttons, note | `jobs.phone`, `call_state`, `call_note`, `call_at` | Keep |
| `AssessmentsView`: six categories, prep brief and direct link for the personal ones, I've done it / Not needed | `listAssessmentCategories()`, `setAssessmentDone()` | Replaced `AssessmentsCard` (gen/assess) |
| `AutopilotCard`: checkbox, daily cap | `profile.autopilot`, `search_config.daily_cap`, `applications_today()` | Keep; checkbox through `setAutopilotRunning` (13.2) |
| `ApplyYourselfCard` (second copy) | as above | Merge: remove this copy; the one on Home (4.6) is the list |
| `PastApplicationsCard`: "Show answers", "Mark as looked at" | `listPastApplications()`, `markPastApplicationReviewed()` | Keep |
| Pipeline grid (links to `/jobs?status=`) | `v_stats` | Keep, with section 12's wording |
| `ConfirmationCard` | `v_email_stats` | Keep, with section 12's wording |
| Today's three numbers | `v_stats`, `v_email_stats` | Keep, with section 12's wording |
| RUN DISCOVERY / RUN SCORING / RUN APPLY / dry run, result line | `runSweep`, `runDiscovery`, `runScoring`, `runApplier` | Keep |
| Needs-you list: open, "done" (`ReconsiderControl`) | `jobs` (needs_help), `reconsiderPosting` | Keep |
| Log | `runs` | Keep |
| `AgentBlock`: status, download, instructions | `agent`, `/applypilot-extension.zip` | Keep, last, titled "Optional: Chrome extension" |
| `ApplyingBlock`: two switches, accounts list, add account | `profile.create_accounts`, `profile.account_recovery`, `listSiteAccounts`, `saveSiteAccount` | Keep; add Remove (13.4), mask passwords (13.6) |
| `ExperienceBlock`: list, edit, remove, add, "Expand this job" | `experience`, `expandJob()` | Keep |
| `CompaniesBlock`: enable box, remove, add by URL; `LargeEmployerImport` | `companies`, `addCompanyByUrl`, `v_candidate_stats`, `company_candidates`, `verifyCandidates` | Keep |
| `SearchEssentials technical` | `search_config` | Keep as "Search rules" |
| `EmailBlock`: auto-reply box, `CommunicationCard` (second copy), `InterviewCalendar`, availability words, follow-up, daily summary, notify, bridge status, bridge code + copy | `profile.auto_reply`, `follow_up`, `daily_summary`, `notify_moments`, `availability`, `availability_slots`, `email_sync` | Merge: `CommunicationCard`, `InterviewCalendar`, the availability words and the three "email me" switches live in Settings (section 8) only; Advanced keeps the auto-reply box, the bridge status and the bridge code |
| `AiKey` (key and backup key) | `aiKeyStatus`, `saveAiKey`, `clearAiKey`, `saveBackupKey`, `clearBackupKey` | Keep; the primary key is also setup step 4c |
| `CallingExtra`: five key boxes, jurisdiction, save, disconnect, three rule controls | `callingStatus`, `saveCallingKeys`, `clearCallingKeys`, `profile.calls_enabled`, `profile.calls_min_score`, `profile.calls_targets_only` | Keep |

### Other pages

| Page | Controls | Backend | Decision |
|---|---|---|---|
| `/review` | `ReviewCard`; swipe card PASS / QUEUE IT, expand, keyboard and swipe | `listReview`, `saveReview`, `getKnowledge`; `jobs` (review), `reconsiderPosting` | Keep `ReviewCard` as the Questions page; move the swipe card to Advanced (section 5) |
| `/inbox` | chips, list, reply editor (send, discard, rewrite) | `emails`, `jobs(company)` | Keep (section 6) |
| `/jobs` | text / score / miles filters, sort, status chips, row details, `ReconsiderControl`, skip, open, block, paging | `jobs` (`*, full_description`), `search_config.exclude_companies` | Keep, linked from Advanced; fix 13.3 |
| `/answers` | tabs, search, option buttons, save, delete | `answers` | Keep, linked from Advanced; fix 13.1 |
| `/practice` | job picker, speak, hear again, next, timer, run again | `jobs`, `profile`, the browser's speech | Keep |
| `/admin` | filters, sort, search, approve, deny/suspend, rename, reset to new, remove | `admin_overview()` (rpc), `members`, `resetMember({ user_id })`, `removeMember({ user_id })` | Keep |
| `/` | sign in, ask to be let in | `supabase.auth.signInWithPassword`, `POST /api/public/access/request`, `standing()` | Keep |
| Shell | nav, unread badge, agent indicator, sign out | `v_email_stats`, `agent`, `answers` count | Keep the nav and badge; remove the agent indicator and the answers count (section 2) |

---

## 15. Backend reference

### 15.1 Server functions (all `POST`, all for the signed-in person only)

| Function | File | Input | Returns |
|---|---|---|---|
| `getJourney` | `@/lib/journey.functions` | none | section 3 |
| `setAutopilotRunning` | same | `{ on: boolean }` | section 3 (START), 4.1 (STOP) |
| `getActivity` | same | `{ days?: 1..90, limit?: 1..100 }` | section 4 |
| `recordHandledMyself` | same | `{ jobId, outcome: "applied" \| "not_applying" }` | `{ ok, state: "applied" \| "not_applying" \| "not_waiting", said }`. Works for a posting waiting on a human check, a sign-in, or the apply-yourself list |
| `listReview`, `saveReview` | `@/lib/review.functions` | none; `{ key, answer?, skip? }` | section 3, step 4b |
| `confirmShownFacts` | `@/lib/review.functions` | `{ items: { key, answer }[] }` (at most 12; `fact:` and `statement:` keys only) | section 3, step 4b: "These are all correct — confirm all" over the assumed-facts group |
| `getKnowledge` | `@/lib/knowledge.functions` | none | section 5 |
| `listQuestionnaire`, `saveQuestionnaireAnswer` | `@/lib/questionnaire.functions` | none; `{ key, answer }` | `{ items, waitingPostings, answeredStillWaiting }`; `{ ok, reconsidered }` or `{ ok: false, message }` |
| `reconsiderPosting` | `@/lib/reconsider.functions` | `{ jobId, confirm? }` | `{ state: "warning" \| "requeued" \| "refused" \| "gone", warning, confirmLabel, message, … }` |
| `sendOneApplication`, `cancelOneApplication` | `@/lib/sendone.functions` | `{ jobId }`; `{ jobId }` | `{ ok, pending, said }`. `SendOneControl` (`send-one-control.tsx`) in a posting's details on `/jobs`: "Send this application" sends that one application in the next round even with autopilot off, and nothing else; Cancel or STOP withdraws it, and it lapses after 24 hours. Refused for an application that was or may have been sent, and for systems every round holds |
| `gmailStatus`, `gmailAuthUrl`, `gmailSync`, `gmailDisconnect` | `@/lib/engine.functions` | none; `{ returnTo? }`; `{ query?, max? }`; none | section 3, step 2. `returnTo` (a same-site panel path, `@/lib/oauthreturn`) is where Google's return lands, with `gmail=connected\|failed&detail=…`; Settings where none |
| `afterResume`, `addEligibleTitles` | `@/lib/setup.functions` | none | `{ titles, roles }`; `{ ok: true, titles, added }` or `{ ok: false, message }` |
| `titleSuggestions`, `addTitle` | `@/lib/setup.functions` | none; `{ title }` | the titles offered under job titles (same or neighbouring family of work, ranked by titlerank.ts; off-family titles are never offered); `{ ok, error? }`. One press adds one title (decision 3) |
| `confirmWorkAuthorization`, `sensitiveProvenance` | `@/lib/workauth.functions` | `{ authorized: "Yes" \| "No" }` or `{ sponsorship: "Yes" \| "No" }`; none | `{ ok, error? }` (saved and marked confirmed; postings held on it go back by themselves); for each sensitive fact `user_entered`, `user_confirmed` or `unknown`. The two U.S. questions asked once, separately (decision 4b); never inferred |
| `workAuthState` | `@/lib/workauth.functions` | none | `{ authorized: "Yes" \| "No" \| null, sponsorship: "Yes" \| "No" \| null }` (the person's own confirmed answers only) |
| `saveStructuredAnswer` | `@/lib/oneclick.functions` | `{ key, answer, seen?, confirm? }` (`seen`: the item's version as listed) | exactly one state: saved (`unchanged`, `value`, `version`, `reconsidered`), confirm (sensitive or consent: nothing written until called again with confirm true), conflict (changed elsewhere: `current`, `version`), settled, failed. One click saves; idempotent; compare-and-set; never guessed |
| `listQuestionsPage` | `@/lib/questionspage.functions` | `{ section?: "A" \| "B" \| "C", offset?, limit? }` (limit 1 to 50, default 20) | `{ counts, section, page: { items, total, offset, next } }`: A needs your attention, B confirmed information (collapsed; reads no posting), C what ApplyNow is handling (read-back, recognition, research; collapsed, never the person's questions). Counts reconciled: unique questions, of which facts and questions, and the applications they hold up. Each item carries the version saveStructuredAnswer compares |
| `listInbox`, `openInboxMessage` | `@/lib/inbox.functions` | `{ category?, offset?, limit? }` (limit 1 to 100, default 50); `{ id }` | a page of message headers (no body, no draft) with `counts` per category (total and unread), `countsCapped`, `pinned` (first page of all: newest interviews, offers, needs a reply), `next`; one message opened: body (cut at 60,000 characters, said), draft and reply state, marked read in the same call |
| `getEmployerAddresses`, `answerEmployerAddress` | `@/lib/employer-addresses.functions` | none; `{ id, choose }` or `{ id, own: { street, street2?, city, state, zip } }` or `{ id, decline: true }` | `{ available, waiting, items[] }` (each previous employer an application asked about: asked, resolved, confirmed or declined, with its candidate addresses); `{ ok, error? }`. "Employer addresses" card on the Questions page; only a confirmed or resolved address is ever typed |
| `syncAnswers` | `@/lib/engine.functions` | none | `{ ok, message }` |
| `runSweep`, `runDiscovery`, `runScoring`, `runApplier` | same | `{ only? }`; none; none; `{ max_jobs?, dry_run? }` | `{ ok, message }` |
| `addCompanyByUrl`, `verifyCandidates` | same | `{ url, name? }`; `{ limit?, retry?, retryBefore? }` | `{ ok, message }`; `{ ok, message, stats, … }` |
| `aiKeyStatus`, `saveAiKey`, `clearAiKey`, `saveBackupKey`, `clearBackupKey` | `@/lib/aikey.functions` | none; `{ key }`; none; `{ key }`; none | section 3, step 4c |
| `getCommunication`, `setCommunication` | `@/lib/communication.functions` | none; `{ kind, on }` | section 8 |
| `listAssessments`, `setAssessmentDone` | `@/lib/assessments.functions` | none; `{ id, what: "done" \| "not_needed" }` | `{ rows: AssessmentRow[] }`; `{ ok, said }` (`docs/LOVABLE-COMMS.md` prompt 5) |
| `listAssessmentCategories` | `@/lib/assesscat.functions` | none | `{ ready, counts, labels, items[] }`: six categories (auto_completed, auto_processing, waiting_employer, personal, technical_failure, expired_duplicate); each item `{ ref, what, nature, category, why, provider, kind, due_at, destination: { url, from }, duplicate_of, prep[] }` (`docs/genesis/assess-lovable.md`) |
| `getAssessNeverShow`, `setAssessNeverShow`, `listSetAside`, `reopenSetAside` | `@/lib/assesspolicy.functions` | none; `{ on }`; none; `{ jobId? , assessmentId? }` | `{ ready, on }`; `{ ok, setAside: { applications, invitations } }`; `{ ready, items[] }`; `{ ok }` (cert/assess: "Never show me assessments"; UI: `NeverShowAssessmentsRow` for Settings and `SetAsideApplications` for Applications' "Set aside" filter, in `assess-never-show.tsx`) |
| `listExternalAccounts`, `startExternalAccountOAuth`, `validateExternalAccount`, `disconnectExternalAccount`, `setExternalAccountPrefs` | `@/lib/external-accounts.functions` | none; `{ provider }`; `{ provider }`; `{ provider }`; `{ provider, search_enabled?, respect_autopilot? }` | `ExternalAccountSummary[]`; `{ ok, url }` or a refusal; refresh result; revoke result; update result (Vanguard: job-platform connections through a platform's own authorization, none issued yet; UI: `ConnectedAccountsCard` in `connected-accounts-card.tsx`, shown to the owner only in Settings → Account) |
| `getNotices`, `setNoticePrefs`, `setNoticeHandled` | `@/lib/notices.functions` | none; any of `immediate`, `reminders` (0 to 2), `quiet_from`, `quiet_to`, `assessment_reminders`; `{ id, how: "done" \| "dismiss" }` | `{ ready, live, emails, prefs, says, open[] }`; `{ ok, error? }`; `{ ok, said }` (section 8) |
| `getRejections` | `@/lib/rejections.functions` | none | `{ total, afterInterview, positionsClosed, last7, last30, unplaced, medianDaysAfterApplying, byWeek[], recent[] }` (`docs/completion/fc-mail.md` section 6: the dashboard's Rejections card, the jobs page's rejection date, the inbox's kind labels) |
| `getVisibility`, `setVisibility`, `publishVisibility`, `revokeVisibility`, `authorizeIntroduction`, `getPublicPortfolio` | `@/lib/visibility.functions` | none; any of `enabled`, `fields` (`{ key: true \| false }`), `public_page`, `contact_opt_in`, `portfolio_url`; none; none; `{ draftHash, domain }`; `{ slug }` | `{ ready, pagesOn, enabled, fields, publicPage, slug, published, publishedAt, contactOptIn, portfolioUrl, keywords, revokedAt, choices, never }`; `{ ok, error? }`; `{ ok, error?, published? }`; `{ ok, error? }`; `{ ok, error? }`; `{ page }` (inbound recruiter visibility, all off by default: `docs/completion/fc-mail2.md` Workstream 10 and its Lovable prompt) |
| `getApplicationStage` | `@/lib/lifecycle-stage.functions` | `{ jobId }` | `{ ok, stage }`: `stage` is `{ stage, evidence, lastHeard, next, seen }`; `next.kind` is none, wait, follow_up_eligible (never sent from here) or handoff (`next.what`: choose_time, attend_interview, complete_assessment, decide_offer; `next.due`, `next.link`) (`docs/completion/fc-mail2.md` section 5) |
| `getScheduling`, `setScheduling` | `@/lib/scheduling.functions` | none; any of `earliest_min`, `latest_min`, `days`, `min_notice_hours`, `buffer_min`, `max_per_day`, `timezone`, `book_from_links` | `{ ready, saved, prefs, zone, copy, bookFromLinks }`; `{ ok, error? }` (section 8) |
| `getWorkAvailability`, `setWorkAvailability` | `@/lib/workavailability.functions` | none; `days` (mon..sun) and `shifts` (morning, afternoon, evening, overnight) required, any of `hours {min,max}`, `full_time`, `part_time`, `overtime`, `rotating`, `travel` (none, some, frequent), `times {earliest?, latest?}` (24-hour "HH:MM"); `draft: true` keeps it unconfirmed (days and shifts not yet required) | `{ ready, availability, confirmedAt, complete, waitingPostings, does, never }`; `{ ok, error?, confirmed? }` (the person's work availability, confirmed once; nothing assumed until then). `AvailabilityCard` autosaves: before the first "Confirm my availability" as a draft the applier never reads, after it every change is confirmed; typed hours and times are read by `@/lib/availability-input` ("40 hrs", "730a", "8p", "noon") and never saved while they do not read |
| `resolveAll`, `getResolveStatus`, `getStanding`, `setStanding` | `@/lib/resolveall.functions` | none; none; none; `{ answers: { [key]: value \| null } }` (keys of `STANDING` in `src/lib/standing.ts`) | `{ ready, pending, started, last: { at, resolved, released, remainingCount, remaining }, waitingPostings }` (the Resolve All pass for the person, run by the engine; the same pass runs every round); the same without starting (apx/ans: each `remaining` item is `{ ask, kind, label, options, postings, freesAlone, freesInOrder, freedSoFar, cut }`, already in the order that frees the most applications soonest; `freedSoFar` is the applications freed once this and every item above it are answered, null where no order reaches it; `cut` marks a question only the start of which is on record); `{ ready, questions: [{ key, label, kind, value, at }] }`; `{ ok, error? }` (standing answers the person authorizes once; nothing pre-selected) |
| `getFoundation` | `@/lib/foundation.functions` | none | `{ ready, at, items: [{ ask, label, postings, releases, measured, atLeast, answeredSincePass, universal? }] }`: "Confirm these once" (asr/qz): the one-time statements, facts, standing answers and preferences the person's last Resolve All pass waits on, most applications released first (`releases`: measured by the pass trying an answer without writing it where `measured`, else the applications it alone holds); answered through the existing save functions with their confirm steps; the onboarding checklist for new members |
| `getEligibleRoles`, `setSearchMode`, `setEligibleRole`, `addEligibleRole`, `removeEligibleRole` | `@/lib/eligible.functions` | `{ refresh? }`; `{ mode: "targeted" \| "eligible" \| "both" }`; `{ key, status: "approved" \| "excluded" \| "suggested" }` (`key` "all" approves every suggested role); `{ title }`; `{ key }` | `{ ready, needsResume, mode, roles: [{ key, title, family, level, reason, evidence, credentials, meets, pay, status, source }], withheld: [{ title, why }], level, floor, minPay, targeted, effective, regenerated, generatedAt }`; the others `{ ok, message?, roles?, effective? }`. Eligible Roles (Genesis GEN-ROLES, docs/genesis/roles-lovable.md): the roles the resume shows the person could be hired for, each with its reason and the resume lines that show it; the mode decides the titles the engine searches (`effective`, written to `search_config.titles`); Targeted is the default and changes nothing. Migration 20261213140000 (`member_setup`); without it `ready` is false |
| `getOnboardingFlow`, `saveOnboardingStep`, `setIntroSeen` | `@/lib/onboardflow.functions` | none; `{ step, action: "continue" \| "back" \| "skip" \| "exit" \| "goto", values?, target? }`; `{ seen }` | `{ ready, version, path: "full" \| "new_things", steps: [{ id, title, optional, done, skipped, uses }], current, completedAt, introSeen, prefill, foundationOpen }`; `{ ok, flow }` or `{ ok: false, message }`; `{ ok }`. The 17-step onboarding, saved on every step (another device resumes on the same step); a member who already finished setting up gets only the new things (search mode, the two U.S. questions where either is open, open foundational questions). Protected answers are refused here and go through `confirmWorkAuthorization` (the work authorization step: Continue is refused until both are the person's own) or `saveReview`. A record saved on a retired step (Calendar and calls, the introduction) resumes on review or enter |
| `listPastApplications`, `markPastApplicationReviewed` | `@/lib/pastaudit.functions` | none; `{ jobId, reviewed? }` | `{ ready, counts, items }`; `{ ok, message? }` |
| `onboardingStatus` | `@/lib/onboarding.functions` | none | `{ ready, total, complete, blank, byRule, selfIdBlank, savedAnswers, confirmedAnswers, waitingOnAnswer }` |
| `listSiteAccounts`, `saveSiteAccount`, `removeSiteAccount` | `@/lib/site-accounts.functions` | none; `{ host, email, password, note? }`; `{ host }` | `SiteAccount[]`; `{ ok, message? }` |
| `callingStatus`, `saveCallingKeys`, `clearCallingKeys` | `@/lib/calling.functions` | none; the five keys and `call_jurisdiction`; none | `{ ok, voice, voiceId, phone, number, jurisdiction }`; `{ ok, saved }`; `{ ok }` |
| `searchTowns`, `zipsFor` | `@/lib/places.functions` | `{ q }`; `{ city, state }` | lists of places and postal codes |
| `searchAddresses`, `placeForZip` | `@/lib/places.functions` | `{ q }`; `{ zip }` | street addresses (onboarding "Where you live": choosing one fills town, state, ZIP); a ZIP's town and state |
| `expandJob` | `@/lib/expand.functions` | `{ title, company, location, details }` | "Expand this job": a standard title, the usual duties and skills for a role, from the role library and what Wikipedia says the employer is; suggestions the person keeps or unticks |
| `removeMember` | `@/lib/members.functions` | `{ user_id }` (owner only) | `{ ok, message? }` |
| `resetMember` | `@/lib/members.functions` | `{ user_id }` (owner only; never the owner's own account) | `{ ok, remembered?, files?, message? }` |
| `decideMember` | `@/lib/members.functions` | `{ user_id, status: "approved" \| "denied" }` (owner only) | `{ ok, message? }` |
| `syncAccessHolds` | `@/lib/members.functions` | none (owner only) | `{ ok, held, released, failed, message? }` |
| `provisionReport` | `@/lib/provision.functions` | none (owner only) | `{ ok: true, report: { providers: [{ name, state, perDay, docs }], poolPerDay, activePeople, sharePerPerson, peopleWithOwnKey, capacity, estimatedCostUsd: 0 } }` or `{ ok: false, message }`; never a key |
| `errorLogReport` | `@/lib/errorlog.functions` | none (owner only) | `{ ok: true, log: { since, total, members, byReason, bySystem, top: [{ sig, reason, n, systems, members, last }], blanks: [{ question, n }] } }` or `{ ok: false, message }`; masked, counts only, never a name |
| `resumeModeStatus`, `saveResumeMode`, `saveOpenAiKey`, `clearOpenAiKey` | `@/lib/resumemode.functions` | none; `{ mode, scope?, capUsd?, model?, priceIn?, priceOut? }`; `{ key }`; none | `{ ok: true, mode, scope, capUsd, model, priceIn, priceOut, keySaved, connectedAvailable, ledger, spentThisMonthUsd, callsThisMonth, tokensThisMonth }`; `{ ok, message? }`; never a key. Settings "Resumes" card (docs/completion/st-resume.md) |
| `saveAnthropicKey`, `clearAnthropicKey` | `@/lib/resumemode.functions` | `{ key }`; none | `{ ok, message? }`; never a key. `resumeModeStatus` adds `anthropicKeySaved` and `provider` ("anthropic" for a `claude-` model, else "openai"). Settings "Resumes" card, premium section (docs/NEXUS-INTELLIGENCE-2026-12-03.md) |
| `saveAiWorkloads` | `@/lib/resumemode.functions` | `{ workloads: ("answers" \| "letters" \| "mail")[] }` | `{ ok, message? }`. `resumeModeStatus` adds `aiWorkloads` (none by default) and `aiWorkloadsAvailable` (false before migration 20261213120000). Settings "Resumes" card, premium section (docs/NEXUS-INTELLIGENCE-2026-12-03.md, NEXUS 3) |
| `getCompanySummary`, `listCompanies`, `listFailedEmployers` | `@/lib/companies.functions` | none; `{ q?, filter?: "all" \| "monitored" \| "hiring" \| "paused" \| "errors", after?: { name, id } }`; `{ q?, status?: "failed" \| "pending", failureClass?, after?: { name, id } }` (owner only) | `{ ready, from: "summary" \| "live", asOf, owner, mine, catalogue }` (the catalogue for the owner only; every figure with its `source` and `as_of`); `{ ok, rows, next, total }` (50 a page by name; `total` on the first page); `{ ok, rows, next, total, classFilter }`. The Companies panel's counts and lists without the database's 1,000-row cut (section 18; `@/lib/companylist`) |
| `getQueueWatch` | `@/lib/opswatch.functions` | none | `{ ready, owner, watchdog, daily, maintenance, note }`: why the person's eligible postings are not progressing (the queue watchdog's counts by class and reason, switches, what an existing path would recover, answer loops by kind), the day's figures, and the maintenance registry for the owner only; one `panel_summary` row (`@/lib/opswatch`, docs/MAINTENANCE.md) |
| `resumeSent` | `@/lib/resumesent.functions` | `{ jobId }` | `{ ok: true, recorded, versions: [{ at, fileKind, bytes, mode, generator, modelRequests, textSha256, fileSha256, readBackOk, claimsFound, essentialShown }], text }` (the exact resume sent with one application, the last version; `recorded: false` before migration 20261204130000) or `{ ok: false, message }`; the application's detail (docs/completion/fc-resume3.md) |
| `applicationEvidence` | `@/lib/appevidence.functions` | `{ jobId }` | `{ ok: true, recorded, presses: [{ at, stage, fieldCount, fields: [{ label, value, kind }], withheld }] }` (what the application form held when Submit was pressed, oldest press first, the person's own rows only; secrets dropped again by `@/lib/appevidence`; `recorded: false` before migration 20261205120000 or when nothing was kept) or `{ ok: false, message }`; read-only, in the application's detail under "Resume sent" (docs/LOVABLE-APEX.md step 1) |
| `submittedResumeFile` | `@/lib/sentfile.functions` | `{ jobId, open?: "check" \| "view" \| "download" }` | `{ ok: true, available: true, ext: "pdf" \| "docx", bytes, sha256, name, url, expiresIn }` (the exact file attached to the application, kept unchanged by the engine at `u/<person>/sent/<application>/<sha256>.<ext>` in the person's own folder of `artifacts`, path derived from the last resume_submissions row; a check makes no link; open and save read the file back, hold it to the recorded SHA-256, then make a 120-second signed link with the person's own session, never a server key) or `{ ok: true, available: false, reason: "none" \| "not_kept" \| "not_matching" }` or `{ ok: false, message }`; `JobDetailMeta` (`job-detail-meta.tsx`) shows "View submitted file" (PDF) and "Download" beside "View text", or a quiet note that the file was not kept (older applications, or before migration 20261215100000 is applied) |
| `exportMyData` | `@/lib/myexport.functions` | none | `{ made_at, note, tables: { <table>: rows }, cut_short, not_read }`: the person's own records (row-level security, their own session) with every column that may hold a secret taken out and the secret-only tables never read (`@/lib/myexport`); for a "Download my data" button on the privacy card (docs/LOVABLE-APEX.md step 12) |

| `getHomeStats` | `@/lib/homestats.functions` | `{ range: "today" \| "7d" \| "30d" \| "all", tzOffsetMinutes? }` | `{ range, since, until, running, applications: { submitted, confirmed, byYou, alreadyThere }, notApplications: { attempts, uncertainNow }, employer: { interviews, offers, rejections }, outcomes, rates: { confirmed, response, interview, offer } (each { of, count, rate, interval, tooFewToTell }), series: [{ day, submitted, confirmed, interviews, offers, rejections }], trend, needsYou: { total, questions, assessments, signIns, humanChecks, uncertain }, notes }`: the Home dashboard, the member's own records only; attempts and uncertain sends are never applications (`@/lib/homestats`, docs/genesis/panel.md) |
| `getStartProgress` | `@/lib/startprogress.functions` | `{ tzOffsetMinutes? }` | `{ asOf, window: "start" \| "today", since, catchUp: { status, read, total, left, found, startedAt, endedAt } \| null, applyRound: { status, processed, startedAt, endedAt } \| null, jobs: { found, unscored, review, skipped, queued, applying, sent, needsYou } }`: counts only, for Home's stages while running (`StartProgress`, `start-progress.tsx`); two one-row reads of `runs` and at most eight head-only counts of `jobs`, the member's own session (`@/lib/startprogress`) |
| `getConnectedIntelligence`, `saveConnectedIntelligence`, `revokeConnection` | `@/lib/connected.functions` | none; `{ workloads?, mode?, scope?, capUsd?, model?, priceIn?, priceOut? }`; `{ provider: "gemini" \| "groq" \| "openai" \| "anthropic" \| "all_paid" \| "all" }` | `{ ok: true, view: { providers, paidProvider, model, prices, limit, usage, workloads, workloadsAvailable, resume } }` (never a key); `{ ok, message? }`; `{ ok, removed? }`. The Settings "Connected Intelligence" section; keys are saved with `saveAiKey`, `saveBackupKey`, `saveOpenAiKey`, `saveAnthropicKey` (`@/lib/connected`, docs/genesis/panel.md) |
| `submitReport`, `listMyReports`, `listReports`, `setReportStatus` | `@/lib/support.functions` | `{ page, appVersion, description, screenshotPath?, diag? }`; none; `{ status?, limit? }` (owner only); `{ id, status }` (owner only) | `{ ok: true, id, notified }` or `{ ok: false, message }`; `{ ok, reports }`; `{ ok, reports }` with a ten-minute `screenshotUrl` each; `{ ok, message? }`. Beta "Report a Problem" (migration 20261213140500, `@/lib/support`, docs/genesis/panel.md) |
| `getOwnerDiagnostics` | `@/lib/ownerdiag.functions` | none | `{ ok: true, diagnostics: { ready, owner, watchdog, daily, maintenance, note } }` for the owner only, `{ ok: false, message }` for anyone else: the technical diagnostics moved from Home to owner administration (docs/genesis/panel.md) |

Only `removeSiteAccount` has no control today (13.4 gives it one).

### 15.2 Tables, views and database functions the interface reads or writes directly

`profile`, `search_config`, `jobs` (with the computed column
`full_description`), `emails`, `answers`, `experience`, `companies`,
`company_candidates`, `panel_summary` (read through `getCompanySummary` and `getQueueWatch` only), `runs`, `agent`, `email_sync`, `google_tokens` (read
only, never the tokens), `board_routes`, `discovery_rounds`,
`discovery_sources`, `archive_ledger`, `members` (owner); views `v_stats`,
`v_email_stats`, `v_candidate_stats`; database functions `applications_today`,
`ensure_workspace`, `admin_overview`, `admin_reset_workspace`,
`request_access`; storage bucket `artifacts`; realtime on `jobs`, `emails`,
`runs`, `agent` only.

### 15.3 Query keys (keep them)

`["journey"]`, `["activity"]`, `["settings"]`, `["gmail-connection"]`,
`["review"]`, `["knowledge"]`, `["questionnaire"]`, `["ai-key"]`,
`["communication"]`, `["apply-yourself"]`, `["emails"]`, `["email-stats"]`,
`["jobs", …]`, `["stats"]`, `["autopilot"]`, `["start"]`, `["runs", n]`,
`["agent"]`, `["assessments"]`, `["past-applications"]`,
`["onboarding-status"]`, `["calls"]`, `["calling"]`, `["site-accounts"]`,
`["companies"]`, `["experience"]`, `["candidate-stats"]`,
`["failed-candidates"]`, `["discovery-rounds"]`, `["discovery-sources"]`,
`["my-archive"]`, `["email-sync"]`, `["answers", …]`, `["practice"]`,
`["admin-overview"]`.

---

## 16. Acceptance checks

Run from the repository root after each prompt.

```
npx tsc --noEmit -p .          # no errors
npx vitest run                 # all pass
node uiwiring.mjs              # 0 dangling; no "listens for live changes" line;
                               # "no page calls yet" lists nothing
node schemacheck.mjs           # 0 error(s), 0 behind
node autonomy.mjs              # 0 problem(s)
```

By hand, at 360 px wide and at 1280 px:

1. A new, approved account sees four steps and a disabled START; each step
   can be completed in place; START enables when the checklist is all checks.
2. After START the page is the feed; STOP asks first, and after STOP the
   setup view returns with START enabled.
3. "I applied" on a human-check row and on an apply-yourself row both move
   the row out of "Needs you" / the list, add one to "You applied yourself",
   and leave "Sent" unchanged.
4. With the network off, every block shows its error with a retry, not a zero.
5. No page scrolls sideways; every control can be reached with the keyboard.
6. `/advanced` still has every control listed in section 14.

After publishing: `node panelcheck.mjs https://applynow.lol` prints
"release marker: … published".

---

## 17. Prompts to paste, in order

Each prompt is complete by itself. Paste one, publish nothing until section
16 passes, then the next.

**Prompt A (shell and pages).** "Read `docs/UI-OVERHAUL.md` sections 1, 2, 10
and 11 and follow them exactly. Rebuild `app-shell.tsx` navigation as section
2 says (mobile bottom bar Home, Questions, Inbox, More; desktop rail; badges
from `getActivity().counts.question` and `v_email_stats.unread`; brand
"ApplyNow"; a Running / Not started dot from `getJourney().running`). Remove
the agent indicator and the `useAgent` and `useAnswersNeedingCount` calls from
the shell. Apply defect fixes 13.1 and 13.9. Change no file outside
`src/routes` (not `src/routes/api`), `src/components` and `src/hooks`."

**Prompt B (setup).** "Read `docs/UI-OVERHAUL.md` section 3 and follow it
exactly. In `journey-home.tsx`, replace the six-step onboarding with four
numbered steps and a START card, using the existing components
(`ResumeUpload`, `GmailSettings`, `SearchEssentials`, `ProfileBlock
contactOnly`, `ReviewCard`, `AiKey`) and the controls, calls, states and
invalidations in the tables there. Make `/settings` forward `?gmail=` and
`?detail=` to `/dashboard` while `getJourney().running` is false, and show the
banner above step 2. During setup render no `ApplyYourselfCard` and no
`DiscoveryCard`. Apply defect fix 13.7."

**Prompt C (home after START).** "Read `docs/UI-OVERHAUL.md` sections 4 and 12
and follow them exactly. Rebuild the running view of `journey-home.tsx` as:
status strip with STOP, Needs you, the three numbers with the 'You applied
yourself' and 'Already with the employer' lines from `getActivity().byYou`
and `.alreadyThere`, Interviews from `getActivity().booked` and the interview
items, Offers, the collapsed apply-yourself entry from
`getActivity().applyYourself`, then Activity. Use the per-kind actions in
4.2. Apply defect fixes 13.10 and 13.11."

**Prompt D (questions, inbox, settings).** "Read `docs/UI-OVERHAUL.md`
sections 5, 6, 7 and 8 and follow them exactly: `/review` becomes the
Questions page (move the swipe card to `/advanced`), the Inbox gets plain
labels, a retry on error and wrapping message text, and `/settings` holds
only the blocks in section 8. Apply defect fixes 13.5 and 13.8."

**Prompt E (advanced).** "Read `docs/UI-OVERHAUL.md` sections 9, 12, 13 and 14
and follow them exactly: `/advanced` holds every section in the table of
section 9, in that order, each collapsible and closed by default, with
nothing removed. Apply defect fixes 13.2, 13.3, 13.4 and 13.6, and the
wording of section 12. Then check every row of section 14: each control
listed there must exist in its new place and call the backend named for it."

**Prompt F (what cannot wait, scheduling preferences, assessments).** "Read
`docs/LOVABLE-COMMS.md` and build its prompts 1 to 6 exactly, in the places
`docs/UI-OVERHAUL.md` section 8 gives the two new settings cards: the
immediate-notices card, the 'Needs you now' items at the top of Home (they
arrive first from `getActivity`, marked `urgent`), the scheduling
preferences card and its 'book from scheduling links' sub-switch, the
'I've done it' / 'Not needed' buttons and deadline lines on assessments, and
the one line of copy under 'Where calls are placed'. Where a function
answers `ready: false`, say 'not set up on this account yet', never 'coming
soon'. Change no file in `src/lib`."

## 18. Companies panel: true counts and paged lists (fc/dbeff, 1 Dec 2026)

**What was wrong.** `CompaniesBlock` read `companies` with one list request
and showed its length; `LargeEmployerImport` did the same with the failed
rows of `company_candidates`. The database answers at most 1,000 rows a
request, so the panel said "Companies (1000)" and "Failed employers (1000)"
whatever the true numbers were. ("Resolved 1,861 / Failed 3,763 / Pending
438" come from `v_candidate_stats`, a count, and were right.)

**What the interface uses now** (`@/lib/companies.functions`, helpers in
`@/lib/companylist`):

| Shown | Comes from | Source label shown under it |
|---|---|---|
| companies (N), monitored, hiring, with errors | `getCompanySummary().mine` | `mine.source` and `mine.as_of` ("production measurement"; "(live count)" until the engine's first summary) |
| eligible vacancies, applications submitted | same | same |
| Cold-tier employers (East Coast, NJ; with a website) | `getCompanySummary().catalogue.cold` (owner only) | "published-release manifest", `cold.as_of`; with the note "Cold records are candidates: not verified employers, not actively hiring." |
| Candidates resolved / failed / pending / skipped, verified careers pages, pending never checked / checked before | `catalogue.candidates` (owner only) | "production measurement" |
| Failed by class | `catalogue.failed_by_class` (owner only): `stored` (the structured class), `estimated` (read from the resolver's note), `unclassified` | "production measurement (stored class)" or "estimate (class read from the note)" |
| The companies list | `listCompanies({ q, filter, after })`, 50 a page | "Showing 1–50 of 1,861" (the helper `showingLine`) |
| The failed (or pending) employers list | `listFailedEmployers({ q, status, failureClass, after })`, 50 a page, owner only | "Showing 1–50 of 3,763" |

A figure that is `null` is shown as "—", never as 0. Members see their own
counts only; `catalogue` is null for them.

**Prompt G (Companies panel counts and lists).** "Read `docs/UI-OVERHAUL.md`
section 18 and follow it exactly. In `settings-controls.tsx` `CompaniesBlock`:
remove the `supabase.from("companies").select("*").order("name")` query and
every count taken from a list's length. Call `getCompanySummary` (query key
`["company-summary"]`) for the title `companies (N)` with N =
`mine.employer_records` formatted with thousands separators, and one line under
it: 'monitored N · hiring N · eligible vacancies N · applications submitted N',
then a muted line 'as of <relative time> · <mine.source>'. For the owner only
(`catalogue` not null) add a 'Catalogue' card with the rows of the table in
section 18, each with its source label and time. List companies with
`listCompanies` (query key `["companies", q, filter, page]`): 50 a page, a
search box (debounced 300 ms; back to page 1 on change), filter chips All /
Monitored / Hiring / Paused / Errors, Previous and Next buttons (keep the
cursors of the pages already seen in component state; the first page's cursor
is null; Next is disabled when `next` is null), and under the list
'Showing A–B of T' from the helper `showingLine` in `@/lib/companylist`, with A
= 1 + 50 × the page index and T the `total` the first page returned (keep it
while paging). Keep every row control as it is (enable box, remove) and after
any change invalidate `["companies"]` and `["company-summary"]`. In
`large-employer-import.tsx`: replace the failed list query with
`listFailedEmployers` (owner only; query key `["failed-candidates", q, status,
failureClass, page]`): the same paging, search and 'Showing' line, a Failed /
Pending toggle, and a class dropdown filled from the keys of
`getCompanySummary().catalogue.failed_by_class.stored` (hide it when there are
none, or when the reply's `classFilter` is 'unavailable'). Header 'Failed
employers' followed by the 'Showing' line, never the list's length. Each row:
name, `failure_class` (or 'not classified yet'), the note in muted text, when
it was last checked. Keep the counts in the import's header from
`v_candidate_stats`. Change no file outside `src/components` and
`src/routes/_authenticated`."

## 19. OVERDRIVE interface components

Added by `docs/LOVABLE-OVERDRIVE.md` Part 4: `AvailabilityCard` (`availability-card.tsx`), `WorkAuthQuestions` (`work-auth-questions.tsx`), `ResolveAllCard` (`resolve-all-card.tsx`), `StandingAnswersCard` (`standing-answers-card.tsx`), `EmployerAddressesCard` (`employer-addresses-card.tsx`), `RejectionsCard` (`rejections-card.tsx`), `JobDetailMeta` (`job-detail-meta.tsx`), `VisibilityCard` (`visibility-card.tsx`), and `QueueWatchCard` (`queue-watch-card.tsx`).

## 20. APEX interface pass (apx/ux, 1 Dec 2026)

The review page also includes `RelativesCard` (`relatives-card.tsx`), saving the employer list and the person's explicit None/Not sure choice through the existing standing-answer functions, and the three-section Questions page editors in `questions-editors.tsx` (`ItemStatusLine`, `FactItemEditor`, `StandingItemEditor`, `ConfirmedRow`). Above them, `FoundationCard` (`foundation-card.tsx`, "Confirm these once") lists the person's one-time facts from `getFoundation` with the applications each releases, saving through the same functions; it is also shown in onboarding before START. Resolve All groups remaining items by whose turn it is; only the person's items count as answers needed from them.

Owner's decisions of 5 Dec 2026 (the first beta tester): every member is taken to have given these answers until they change them, and none is asked in onboarding, on the Questions page or in "What we will say for you" (`STANDING_DEFAULTS` in `@/lib/standing`, the engine's `standingdefaults.mjs`; nothing written to the database): the employment history statements (employers not on the resume "none", where relatives and contacts work "unsure"), the consents disclosed in one line where a member asks for an account (AI screening, other roles, interview recording, the accuracy certification: Yes), and how-heard ("Company website"); the age is read from the date of birth while one is on file. Profile shows and changes them in two groups: "Employment history statements" (`EmploymentStatementsCard`, `employment-statements-card.tsx`) and "Standing answers" (`StandingDefaultsCard`, the same file), each saved through `getStanding` / `setStanding` the moment it is chosen. The confirm cards (`ReviewCard`, `FoundationCard`, the `questions-editors.tsx` editors) have no separate save or keep buttons: a choice saves on the click, a typed answer on leaving the box or pressing Enter, with a small "Saved" tick, and the card stays with the answer chosen so a mis-click can be corrected there (`saveReview` takes a second answer to a fact or statement answered on the page).

The control-by-control audit, the journeys driven on an isolated stack and
the ordered prompt are in docs/LOVABLE-APEX.md; the competitive comparison is
in docs/COMPETITIVE-MATRIX.md. New server functions: `applicationEvidence` and `exportMyData`
(section 15.1). Server changes the interface relies on: STOP says "stopped"
only when a row was written (`setAutopilotRunning`); a Resolve All request
whose result never lands stops being pending after 30 minutes and reads
`stalled` (`getResolveStatus`); the applier keeps "I only want remote jobs"
(remoteonly.mjs).


## 21. Genesis consumer interface shell (gen/ui, 3 Dec 2026)

The interface is built in code now (owner decision, 3 Dec). Design brief: docs/genesis/coord-lovable.md
sections 1, 2, 4 to 8 (on the coordinator's branch). One premium dark-blue theme in `src/styles.css`:
the midnight to deep blue to ocean gradient, glass surfaces (the `glass`, `glass-strong` and `glass-card`
utilities), the type scale (`type-title`, `type-section`, `type-body`, `type-caption`), 8px rhythm, and
prefers-reduced-motion stopping all animation. The shared shadcn parts (button, card, input, select,
textarea, dialog, sheet, tabs, switch, badge) and the shared building blocks in `async-state.tsx` and
`settings-primitives.tsx` take the look from the tokens, so every page inherits it with no per-page edit.
Buttons and inputs are 44px tall on phones. The owner's visual reference (3 Dec) is applied in the shared
system: a diagonal navy to ocean gradient (one rounded 28px panel on desktop), translucent white glass,
the blue gradient call to action (`bg-cta`, white text at 4.5:1), display type for the wordmark and heroes
(`font-display`, `type-hero`), and light large numbers for stat tiles (`type-stat`).

Navigation (`app-shell.tsx`, `PRIMARY_NAV`): Home `/dashboard`, Applications `/applications`, Inbox
`/inbox`, Interviews `/interviews`, Profile `/profile`, Settings `/settings`; a bottom bar on phones, a
side rail on desktop. Questions (`/review`) left the bar: it is reached from Home (Needs your attention,
and the Home badge counts its open questions) and Profile, Answers on file. Owner administration is in
Settings, Administration (owner only): `/admin`, `/advanced` (now owner only; it redirects members to
Settings, and every member control it held is in a Settings or Profile section) and `/jobs`. The header
status keeps its rule: only loaded data, an ellipsis while loading, "Status unknown — Retry" on error.

New components and pages:

| Name | File | What it is |
|---|---|---|
| `Wordmark`, `BetaPill`, `PoweredBy`, `AvatarButton` | `brand.tsx` | The lowercase "applynow." wordmark; the round avatar button to Profile (top right); the Beta pill and its sheet (exact Beta text, "Report a problem"); the signature "Powered by Powerhouse-grade technology." (login, welcome, introduction, app footer, About) |
| `ReportProblem` | `report-problem.tsx` | PANEL's form (see the GENESIS Home section); the Beta sheet opens it. Contract: open and onClose props |
| `ConnectedIntelligence` | `connected-intelligence.tsx` | PANEL's component, rendered in Settings, Connected Intelligence. No props |
| `SetupFixes` | `setup-fixes.tsx` | Home's "Before the first application" list (and the running member's "Almost there"): each missing thing on its own line with the one control that resolves it (`@/lib/setupfix`), never a generic Settings page. The two U.S. questions: a dialog with `WorkAuthQuestions` (`workAuthState`, `confirmWorkAuthorization`; closes once both are the person's own). Name, email, phone and home city and state (or remote only): a dialog saving those profile fields. The resume: a dialog with `ResumeUpload`. Gmail, or the wrong mailbox: `gmailAuthUrl({ returnTo: "/dashboard" })`, straight to Google and back to Home. A job title: Eligible Roles (`/roles`). Facts assumed for the person: the Questions page (`/review`). Each save refetches `["journey"]`, so the list shrinks and START is ready at once. "Continue setup" (to `/onboarding`) only while the onboarding is unfinished |
| `ProductIntro` | `product-intro.tsx` | The product introduction: the welcome card ("Welcome to ApplyNow", its line and the smaller credit line, `INTRO_WELCOME` in `@/lib/brand`) then the eight swipeable cards (arrow keys, Next and Back too), Skip on every card, Start or Not yet on the last (one `doneLabel` button where given); never marks itself seen and never presses START (callers do). Shown before the sign-up form on `/` (pressing "Request access", once per browser session; "Continue to sign up" or Skip shows the form); Settings, About, "Watch the introduction" and Help, "Show the introduction again" replay it. No longer an onboarding step |
| `PageHeader` | `page-header.tsx` | A page's title and one plain sentence |
| `SettingsSection` | `settings-controls.tsx` | One group of the existing settings blocks: account, search, notifications, calling, contact, work, resume, interview-availability |
| `/applications` | `applications.tsx` | Applications in words (`@/lib/appstatus`): Sent, awaiting confirmation; Confirmed; Interview; Offer; Not selected; and Needs you listed apart. An attempt is never counted as an application; tiles for sent, confirmed, interviews, offers; each row opens the posting details |
| `/interviews` | `interviews.tsx` | Booked interviews (`getActivity` booked list), interview requests from the inbox (`listInbox`, category interview), when you can interview (availability and `SchedulingCard`), practice |
| `/profile` | `profile.tsx` | Contact details, resume (with the resume mode, `ResumesCard`), work history, Answers on file (to `/review` and `/answers`), preferences |
| `/settings` | `settings.tsx` | Sections: Account, Search preferences, Connected Intelligence, Notifications, Calling, About, Administration (owner only) |
| `/about` | `about.tsx` | About ApplyNow, under the hood: the eleven technology cards and the heritage text from `@/lib/brand`, measured facts only, no multiplier against Advanced DM Bot; public, linked from every footer |

The approved words (signature, Beta text, catalog, heritage, introduction) live in `@/lib/brand` and
brand.test.ts holds them to the brief.
## Genesis GEN-ROLES interface (3 Dec 2026, built in the repository)

Pages:

- `/onboarding`: the 17-step setup, one step per screen (`OnboardingFlow`, src/components/onboarding).
  - The server holds the current step (`getOnboardingFlow`, `saveOnboardingStep`), so another device resumes on the same screen.
  - Buttons: Back, Continue, Save and exit, and Skip on optional steps only.
  - A member who already finished setting up sees only "A few new things".
  - Step 5 reuses `ExperienceBlock` (`settings-controls.tsx`).
  - The foundation step reuses `FoundationCard` and `ReviewCard` (`saveReview` keeps each answer as the person's own; the self-ID choices can be declined).
  - Step 11 (work authorization) asks the two U.S. questions START asks, each on its own with an explicit Yes or No, nothing pre-selected: `workAuthState` shows only the person's own answer, each press is `confirmWorkAuthorization`; Continue waits for both.
  - Step 13 (Gmail): "Connect Gmail" is the main button (`gmailAuthUrl({ returnTo })`), "Connect later in Settings" moves on. Google's return lands on the step after Gmail: the flow starts the first reading once (`gmailSync`) and shows "Gmail successfully connected" with a check; Sync now, Catch up and Disconnect stay in Settings (`GmailSettings`).
  - Step 16 (review) shows what START still needs (`getJourney` preconditions), each with a Fix button to the step that collects it, or "Ready for START".
  - The introduction (`ProductIntro`) is shown before sign-up on `/`, not in onboarding. Calendar and calls are in Settings only (first beta tester, 5 Dec 2026).
- `/roles`: Eligible Roles (`EligibleRoles`, src/components/roles), reached from Settings → search ("Eligible Roles" link in `search-essentials.tsx`) and used as onboarding step 10, where a primary Next also sits above the list of roles. It contains:
  - the Targeted / Eligible / Both switch (`setSearchMode`);
  - each role's reason and the resume lines behind it;
  - Approve, Exclude and Undo (`setEligibleRole`), Add (`addEligibleRole`) and Remove (`removeEligibleRole`);
  - "Not suggested, and why";
  - when the list was last read from the resume, and "Re-read my resume" (`getEligibleRoles`).

Layout: the signed-in layout sends a person whose setup is unfinished to `/onboarding` once per browser session (`OnboardingRedirect`). "Save and exit" means not again in that session.

Settings: "Help → Show the introduction again" (`IntroAgain`, `setIntroSeen`).

## GENESIS: Home, Connected Intelligence, Report a Problem (GEN-PANEL, 3 Dec 2026)

Built in GitHub (the owner's change of 3 Dec: the interface is ours; Lovable applies migrations and publishes).
Home (`/dashboard`, `journey-home.tsx`): once started, `HomeDashboard` (`home-dashboard.tsx`), after the owner's
reference image: the hero, one card with the status in words and a large START/STOP, `HomeTiles` (Applications,
Interviews, Offers), `ProgressCard` (the running total of applications sent as an area chart, with `RangeFilter`:
Today / Last 7 days / Last 30 days / All time; both from `getHomeStats`, `home-stats.tsx`; the chart itself is
`HomeProgressChart`, `home-progress-chart.tsx`, loaded only when there is a period to draw), Needs your attention (the
top three, See all), recent activity in sentences. The signature is the shell's footer. The queue watch moved to Admin
(`QueueWatchCard` with source owner, `getOwnerDiagnostics`), beside `BetaReportsCard` (`beta-reports-card.tsx`,
`listReports`, `setReportStatus`). Settings: `ConnectedIntelligence` (`connected-intelligence.tsx`,
`getConnectedIntelligence`, `saveConnectedIntelligence`, `revokeConnection`). The Beta sheet opens `ReportProblem`
(`report-problem.tsx`, `submitReport`; the screenshot goes to the member's own folder of the `support` bucket).
`listMyReports` has no control yet.

While ApplyNow runs, Home shows what it is doing right now below the Start card: `StartProgress`
(`start-progress.tsx`, `getStartProgress`, acc/prog 5 Dec 2026), three stages, each done, at work or next, with an
estimate worded "about". Finding jobs: the quick reader's catch-up (`runs.kind` `catch_up`: `runs.processed` boards
read, `runs.found` postings saved, boards left and in all in `runs.detail`), with the time left from the pace observed
between refreshes (else the average since it began), or "Watching your employers" with today's new postings, or
"Starting up" before anything is found. Checking fit: postings checked, good fits, held for the person's yes, not a fit,
and waiting (`jobs.status` new). Applying: in progress, sent by ApplyNow (`jobs.applied_at`; never the person's own),
needing the person, lined up. START is not recorded, so the stages count from the catch-up's start while that began
within a day (or still reads), otherwise from the person's midnight; `deriveStages` in `@/lib/startprogress` makes
the words. Live from the shared `runs` and `jobs` feeds, asked again at most once in 15 seconds.

## 22. Genesis polish (gen/polish, 3 Dec 2026, after the owner's review of the live preview)

Applications (`/applications`) lists only postings ApplyNow actually sent, the same definition Home counts
(`@/lib/appstatus`, homestats.ts): Sent, awaiting confirmation; Confirmed; Interview; Offer; Not selected. It
reads through `listApplications` (`@/lib/applications.functions`: paged on the database with exact per-stage
counts, never a slice of the latest rows) and its tiles come from `getHomeStats` with the all-time range, so the
two pages agree. Parked postings that wait on the person are never listed or labelled "Needs you" there: one link
row says how many jobs wait on answers and leads to Questions. `ResolveAllCard` (`resolveAll`, `getResolveStatus`)
is back on Applications and reached from Needs your attention on Home, which now sits right below the Start card
with shortcuts to Resolve all and Confirm these once (`FoundationCard`, restyled in glass, Yes before No, one line
"Answering this lets N applications go"). Home's hero says "Let's work"; Start is a darker blue with a neon glow
(`start-glow`) and stays pressable when setup is incomplete (it leads to what is missing). The resume read-back
result is no longer shown to members in `JobDetailMeta`.

## 23. Certification pass (cert/ui, 3 Dec 2026)

One definition for what needs the person: `needsYouTotal` and `attentionCount` in `@/lib/journey` give the Home nav
badge, the "Needs your attention" heading and `getActivity`'s needsYou; questions count as the Questions page's unique
questions (the same number `ResolveAllCard` and the Questions page show). attention.test.ts feeds one fixture to every
count. A posting that was sent and later held for a question is "Submitted — additional information needed": one
application in `@/lib/appstatus` and homestats.ts (`listApplications` has a chip for it), and one item in Needs your
attention. Home is always the redesigned Home; the setup steps are the "Before the first application" list in the
Start card, each linked to where it is done. Needs your attention buttons carry a short verb with the explanation
above. The Questions page has a title and the order Confirm these once, Needs you, Confirmed, Handled by ApplyNow.
Every older screen follows the design system: sentence case, no all-caps buttons, rounded chips and controls, 44px
tap targets on phones, styled checkboxes, time inputs and selects, the availability calendar in glass with friendly
dates and readable time zones, Inbox with a title and rounded filters that fade at the edge.

## 24. Acceptance polish (acc/ui, 5 Dec 2026)

Home tells now from history. The Start card ends with "Right now": sent today (today's point of `getHomeStats`'
own series, `sentToday` in `home-stats.tsx`, no second request) and waiting on you (the Needs your attention count).
`HomeTiles` is headed "History" with the chosen period (`RangeFilter` in `ProgressCard`) and the period's confirmed
rate (`confirmedRateText`, from `getHomeStats`' rates; "too few for a rate yet" under 20 applications). The Resolve
all and Confirm these once shortcuts show only when something is behind them (`attentionShortcuts` in
`home-dashboard.tsx`): Resolve all while questions wait; Confirm these once while the list `FoundationCard` last
read (`getFoundation`, from the cache only, never fetched by Home; `foundationShown` and `foundationWaiting` in
`@/lib/foundation`) has an unanswered item, else while questions wait. `BetaPill` is a 44px button around the
small pill; the `ProductIntro` dots are 40px wide each. The Google Fonts stylesheet no longer blocks the first
paint: preloaded, applied as print media and switched to all media once loaded (`__root.tsx`), with the system
fonts in `styles.css` meanwhile.

## 25. Error log (owner, 5 Dec 2026)

Admin opens with `ErrorLogCard` (`error-log-card.tsx`, `errorLogReport`): every application that stopped in the last
76 hours across members, grouped by kind of stop (most frequent first, with systems, members reached and last seen),
totals by reason and system, the questions most often left blank, and "Copy report" to paste the whole log as text.
Owner only; emails, links, numbers and digits masked; a member counted, never named.
