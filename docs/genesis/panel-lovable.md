# GENESIS panel: Lovable prompts (GEN-PANEL, 3 Dec 2026)

Paste each section as its own prompt, in order. The server functions exist on branch `gen/panel` (see
[panel.md](panel.md)); do not change any file under `src/lib`, `supabase/migrations` or the engine. Before section
3, apply migration `supabase/migrations/20261213140000_support_reports.sql` exactly as written.

---

## 1. Settings: "Connected Intelligence" section

> In Settings, add a section titled **Connected Intelligence**, placed after the profile sections. Move the AI
> provider and premium controls out of the "Resumes" card into it (the Resumes card keeps only the resume mode
> choice, or links here). Load it with `getConnectedIntelligence()` from `@/lib/connected.functions`; it returns
> `{ ok, view }` and never a key.
>
> 1. **Providers** list, one row per `view.providers` item: `label`, a "Free" or "Paid by you" badge (`paid`), the
>    `what` sentence, and a status chip: "Connected" when `saved`, "In use" when `inUse`, else "Not connected".
>    Connect: a password-type input and Save calling the existing function for that provider: gemini →
>    `saveAiKey({ key })` (`@/lib/aikey.functions`), groq → `saveBackupKey({ key })`, openai →
>    `saveOpenAiKey({ key })`, anthropic → `saveAnthropicKey({ key })` (`@/lib/resumemode.functions`). Show the
>    returned `message` on failure; clear the input after any attempt. Remove: a "Revoke" button calling
>    `revokeConnection({ provider: id })`, with a confirm dialog. Under the list, a small "Revoke all paid keys"
>    link calling `revokeConnection({ provider: "all_paid" })`.
> 2. **Paid model and limit** (shown only when an OpenAI or Anthropic key is saved): model name input
>    (`view.model`; hint "a claude- model uses your Anthropic key, any other your OpenAI key"; show
>    `view.paidProvider`), input and output price per million tokens (`view.prices`), monthly limit in dollars
>    (`view.limit.monthlyUsd`, 0 to 500). A progress bar "Spent this month $X of $Y" from `view.limit.spentUsd`
>    and `monthlyUsd`, with "$Z left" (`remainingUsd`). If `view.limit.ledgerReadable` is false, show "Usage could
>    not be read, so paid calls are paused" in amber.
> 3. **What your paid key may write** (shown only when `view.workloadsAvailable`): three checkboxes, Answers,
>    Letters, Mail, from `view.workloads.answers|letters|mail.allowed`. Next to a ticked one that is not
>    `ready`, show its `why` in small grey text. Text above them: "Off by default. Used only when every free model
>    has failed or is spent, within your monthly limit. Questions about work authorization, sponsorship,
>    citizenship, prior employment, self-identification and similar are never given to any model."
> 4. **Resume mode**: the existing four choices (`view.resume.mode`) and scope (`view.resume.scope`).
> 5. **Usage this month**: calls and tokens (`view.usage.calls`, `view.usage.tokens`) and a small table from
>    `view.usage.byWorkload` (workload, calls, dollars).
>
> One "Save" button for parts 2 to 4 calling `saveConnectedIntelligence({ workloads, mode, scope, capUsd, model,
> priceIn, priceOut })` with only the fields the person changed; show `message` on failure, then reload. Do not
> store anything in the browser.

---

## 2. Home dashboard

> Rebuild the Home page (`/dashboard`) around one call: `getHomeStats({ range, tzOffsetMinutes: new
> Date().getTimezoneOffset() })` from `@/lib/homestats.functions`. Keep `getJourney`/`setAutopilotRunning` for
> START/STOP and `getActivity` for the feed, as today.
>
> 1. **Top bar**: a large START / STOP toggle bound to `setAutopilotRunning({ on })` (show `said` after a press;
>    when START returns `unmet`, list them with links). A status pill from `stats.running`: "Running" (green),
>    "Stopped" (grey), "Unknown" when null.
> 2. **Range filter**: segmented control Today / 7 days / 30 days / All (`range`: "today" | "7d" | "30d" |
>    "all"), default 7 days, remembered in the URL search params.
> 3. **Tiles** (one row, wraps on phones): Applications sent (`applications.submitted`), Confirmed by employer
>    (`applications.confirmed`), Interviews (`employer.interviews`), Offers (`employer.offers`), Needs your
>    attention (`needsYou.total`, links to the feed's "needs you" section). Under "Applications sent", small grey
>    text: "+N you applied yourself" (`applications.byYou`) and "+N already with the employer"
>    (`applications.alreadyThere`) when non-zero. Show the trend under Applications sent: "▲ N vs previous
>    period" / "▼ N" from `trend.change`, or "too few to tell" when `trend.tooFewToTell`; nothing for All.
> 4. **Chart: applications over time**: a bar chart of `series[].submitted` by `day`, with a line for
>    `series[].confirmed`; interviews and offers as dots on the same days (`series[].interviews`, `offers`). Days
>    with no point are zero. Accessible colours, legend below, tooltip with all five numbers for the day.
> 5. **Outcomes**: a horizontal stacked bar from `outcomes`: No response yet (`noResponse`), Rejected
>    (`rejected`), Interview (`interview`), Offer (`offer`), out of `outcomes.submitted`; "Confirmed by
>    employer: N" beside it (`outcomes.confirmed`).
> 6. **Conversion rates**: four small cards from `rates.confirmed`, `rates.response`, `rates.interview`,
>    `rates.offer`: the percentage (`rate`), "95% range low–high" from `interval`, and "of N applications"
>    (`of`). When `tooFewToTell` is true, show "Too few to tell yet" instead of the percentage.
> 7. **Not counted as applications** (small, muted card): "Attempts: N" (`notApplications.attempts`, hide when
>    null) and "May already be sent, not confirmed: N" (`notApplications.uncertainNow`) with the help text
>    "These are never counted as applications and are never sent twice."
> 8. **Needs your attention** list from `needsYou`: Questions to answer (`questions`, link `/review`),
>    Assessments (`assessments`, link `/inbox`), Sign-ins needed (`signIns`), Human checks (`humanChecks`),
>    Possibly sent (`uncertain`); hide zero rows.
> 9. If `notes` is non-empty, show them in small grey text under the charts.
>
> Remove the Queue watch card from Home (section 4 moves it). Members must see no technical diagnostics on Home.

---

## 3. Beta indicator and "Report a Problem"

> Apply migration `20261213140000_support_reports.sql` first. Then:
>
> 1. **Beta indicator**: a small "Beta" badge next to the app name in the header, on every signed-in page. Clicking
>    it opens the Report a Problem dialog.
> 2. **Report a Problem** dialog (also reachable from the user menu): a line "This goes to the ApplyNow owner, who reads it to fix the problem.", a textarea "What went wrong?" (required,
>    max 2000 characters, live counter), an optional "Attach a screenshot" file input (png, jpg or webp, at most
>    2 MB; refuse larger files in the browser), and Send / Cancel.
>    - If a file is chosen: upload it with the browser Supabase client to bucket `support` at path
>      `${userId}/${crypto.randomUUID()}.${ext}` (ext: png | jpg | webp; `userId` from the session), then pass that
>      path as `screenshotPath`. If the upload fails, offer to send without it.
>    - Call `submitReport({ page: location.pathname, appVersion: import.meta.env.VITE_APP_VERSION ?? "", description,
>      screenshotPath, diag })` from `@/lib/support.functions`, where `diag` is `{ route: location.pathname,
>      userAgent: navigator.userAgent, viewport: `${innerWidth}x${innerHeight}`, recentErrors: the last 5 error
>      messages from the existing error capture (messages only, no stack bodies, no request bodies) }`. Never put
>      cookies, tokens, local storage or headers in `diag` (the server strips them anyway).
>    - On `{ ok: true }` show "Thank you, it was sent." On `{ ok: false, message }` show `message`.
> 3. In Settings, a small "My reports" list from `listMyReports()`: date, page, first line, status.

---

## 4. Owner-only diagnostics and reports (Admin)

> On the Admin page (owner only):
>
> 1. **Diagnostics** section: call `getOwnerDiagnostics()` from `@/lib/ownerdiag.functions`. On `{ ok: true }`
>    render `diagnostics` exactly as the current Queue watch card renders the `getQueueWatch` result (watchdog
>    counts by class and reason, switches, daily figures, maintenance registry). On `{ ok: false }` render
>    nothing. Move `queue-watch-card.tsx` here (delete it from Home), switching it to this function.
> 2. Move the engine run controls and technical counts of `/advanced` (`dashboard-diagnostics.tsx`: run
>    discovery, scoring, applier, sweep) into Admin, below Diagnostics, shown only to the owner. Members keep
>    START/STOP on Home.
> 3. **Beta reports** section: `listReports({ status, limit: 50 })` with a filter Open / Seen / Closed / All;
>    rows show date, page, build, description, a thumbnail linking to `screenshotUrl` (expires in 10 minutes;
>    refetch to renew), and a collapsible `diag` JSON. Status buttons call `setReportStatus({ id, status })`.
>    Show the open count as a badge on the Admin nav item.
>
> Decide visibility with the server's answer (`ok: false` = not the owner), never with a browser-only check.
