# Lovable: clock-route authentication, assessments and review counts (30 Nov 2026)

One prompt. Resolves findings lov_finding_a60b2f5b076a4f37,
lov_finding_2e81c174b460ac73_3be70c29, lov_finding_8df9e9eadd71cc4d and
lov_finding_9bc57afb8afac59e (`src/routes/api/public/cron/tick.ts`), and the
assessments PGRST201 error.

## 1. No migrations

Do not create or change any file in `supabase/migrations` or
`drizzle/migrations`. `node schemacheck.mjs` must say "0 behind".

## 2. Publish the server changes (do not edit any of them)

- `src/routes/api/public/cron/tick.ts`: GET and POST answer 401 unless the
  request carries the engine's key in the `x-engine-key` header. The check
  runs before any database read, mailbox reading or GitHub dispatch.
- `src/lib/enginekey.server.ts`: the constant-time key check. The eight
  other engine routes under `src/routes/api/public` (seal, sweep, ingest,
  outreach, summary, sync, verify-code, verify-link) use it as well.
- The key is the existing server secret `ENGINE_API_KEY`. It is already
  set, because the seal and summary routes answer the engine with it today.
  Do not create, rotate, print or log it.
- `src/routes/api/public/google/callback.ts`: only Google's short error
  code is passed back to Settings, never free text from the address.
- `src/lib/assessments-read.ts` and `assessments.functions.ts`: the
  assessments list names its foreign key (`assessments_job_id_fkey`), so
  PGRST201 is gone. A real database error is shown, not swallowed.
- `src/lib/journey.ts`: each assessment appears once in the feed (by
  `assessmentId`).
- `src/lib/review.ts`, `questionnaire.ts` and `review.functions.ts`: four
  new counts from `listReview`, which are `unlockedByShown`,
  `partlyResolvedByShown`, `waitingOnCut` and `otherBlockers`.
- `src/lib/journey.server.ts`: START asks for the first full reading only
  when it actually switches autopilot on.
- `public/applypilot-extension.zip` is now version 1.4.4. The extension no
  longer calls the clock route. It ships as it is.

The GitHub callers (`watch.yml`, `mail.yml`, `crumbs.yml`) already send the
key, so the clock keeps running through this publish.

## 3. Four interface changes

Do not modify any file in `src/lib`, `src/routes/api`, `supabase/`,
`extension/` or any `*.mjs`.

1. **Review card headline.** In
   `src/components/mission-control/review-card.tsx`, replace the headline
   `{main.length} answers would send {q.data.waitingPostings} applications`
   with one built from the new fields. Let N = `main.length`,
   M = `unlockedByShown`, K = `partlyResolvedByShown`, C = `waitingOnCut`
   and O = `otherBlockers`.
   - Headline: if M > 0, "Answering these N would send M application(s)
     now". Otherwise, "Answering these N sends no application on its own
     yet". When K > 0, append "; K more also need something else first".
   - Below it, only when C > 0 or O > 0, one muted line:
     "C wait only on questions the form cut short (ApplyNow re-reads them)"
     and/or "O wait on things not listed here (a question you skipped, a
     sign-in or a human check)", joined by "; ".
   - Use the singular or plural as each number needs. If
     `unlockedByShown` is not a number, show only "N answers to give".
   - Do not use `waitingPostings` in the headline. Do not change which
     items are shown, their order, the cut-short section or the "frees"
     badges.
2. **Feed keys.** In `src/components/mission-control/journey-home.tsx`,
   both feed `<article>` keys should become
   `${item.kind}-${item.assessmentId ?? item.noticeId ?? item.jobId ?? index}`.
3. **Do not end a session over a failed check.** In `src/routes/index.tsx`
   (`enter()`) and `src/routes/_authenticated/route.tsx` (`beforeLoad`):
   - When `standing()` returns `"unknown"`, do not sign out. Show
     `standingMessage("unknown")` with a "Try again" button that runs the
     check again.
   - Only `"pending"` and `"denied"` sign out, and then with
     `supabase.auth.signOut({ scope: "local" })`.
   - Every "Sign out" button (`app-shell.tsx`, `settings-controls.tsx`, the
     layout's) also uses `{ scope: "local" }`.

   Today a single failed access check signs the person out everywhere,
   because the default scope is global and ends every session that person
   has, on every device.
4. Change nothing else.

## 4. Before and after publishing

- Before publishing, run `bun run build`, the application tests,
  `node unit.mjs`, `node uiwiring.mjs` (0 dangling) and
  `node schemacheck.mjs` (0 behind).
- Run the security scan. Publish only when the four findings above are
  resolved and no new finding appears; otherwise copy the exact finding
  text into your summary.
- Publish from GitHub main at the commit that contains this file, or later.
- After publishing, make one request with no header:
  `curl -s -o /dev/null -w '%{http_code}' https://applynow.lol/api/public/cron/tick`.
  It must print 401. Do not call it with the key.
- In your summary, report separately: what was built, the test and scan
  results, and the 401 check.
