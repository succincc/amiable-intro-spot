# Lovable: final completion publish (1 Dec 2026)

One prompt. It replaces `docs/LOVABLE-STRESS.md`, which was never applied,
and it carries your interface commit d3324c4, which is on main but not live.
Do the four parts in order.

## 1. Two migrations: apply, mirror, regenerate the types

Apply exactly these two files, as written, in this order. Each one can
safely be applied twice.

1. `supabase/migrations/20261202130000_fit_rank_order.sql`
   - Opportunity ranking, approved by the owner. It adds the nullable
     `jobs.fit_rank` and changes one line of `claim_next_job`'s ORDER BY.
   - Every claim safeguard is unchanged: the daily cap, never sending twice,
     postings held back or sent, the 3-try limit, and one person's postings
     never claimed for another.
   - `begin_submit` is not touched.
2. `supabase/migrations/20261202140000_resume_modes.sql`
   - The resume settings on `profile` (mode, premium scope, monthly limit,
     model, prices), `user_keys.openai_key` (sealed), and the
     `resume_usage` ledger.
   - The ledger is readable only by its own person, and is removed with
     the login.

Do NOT apply `supabase/migrations/20261201150000_urgent_notices_live.sql`
in this publish. It switches the urgent notices on, and the owner will ask
for it in a separate message once the accuracy check passes on the build
this publish makes live. Until then it stays unapplied and unmirrored.

Then:

- Mirror the two files into `drizzle/migrations` the way earlier
  migrations were mirrored.
- Regenerate `src/integrations/supabase/types.ts` from the database.
  `node schemacheck.mjs` must then say "0 behind". Today it says 2 behind:
  `user_keys.openai_key` and `resume_usage`.

## 2. Publish the server changes (do not edit any of them)

- **Resume modes:** `resumemode.functions.ts`, `resumemode.ts`.
  - `resumeModeStatus()`, `saveResumeMode(...)`, `saveOpenAiKey({ key })`
    and `clearOpenAiKey()`.
  - The key is sealed before it is stored and never returned.
  - Nothing is ever spent unless the person saves a key, both prices and a
    monthly limit above $0.
- **Test accounts held to test sites:** `testfence`.
  - An account on a reserved test domain (`*.test`, `*.example`,
    `*.invalid`, `example.com`) can never email a real address, place a
    call, or reach a real employer or assessment.
- **Removing a person:** `members.functions.ts`, `memberpurge.server.ts`,
  `memberremoval.ts`.
  - Every row and file of that person is removed.
  - The owner can never be removed.
- **Mail reading:** `moments.ts`, `assessagent.ts`, `classify.server.ts`.
  - An "online assessment" email is recorded as an assessment, not an
    interview.
  - An employer's written permission for AI is understood.
- **Facts:** `factgate`, `review.ts`. "Over 18" counts as shown when the
  person's own years of experience are 18 or more.
- **Sensitive answers are never confirmed in bulk:** `bulkconfirm.ts`,
  `review.functions.ts`.
  - `confirmShownFacts` never confirms veteran status, disability, gender
    or race as a group.
  - A new account's veteran column default could otherwise be confirmed
    with one click as if the person had said it.
- **PDF upload fallback:** `resume-parse.ts`. When the PDF worker's address
  cannot be resolved, it falls back to pdf.js's own worker instead of
  failing with "Invalid `workerSrc` type."
- **Calendar test stand-in:** `calendar.server.ts`. It only switches to a
  stand-in on the isolated test stack (`APN_TEST_STACK=1` and a loopback
  address); production is unchanged.

## 3. Nine interface changes

Do not modify any file in `src/lib`, `src/routes/api`, `supabase/`
(apart from part 1), `extension/` or any `*.mjs`.

1. **Status after STOP.** Make the header state read "Stopped", not
   "○ Not started", when the person has turned START off and has any sent
   application.
2. **Member Home once applications are out.** Once any application is sent,
   replace the "Step 4 of 4" setup list on a member's Home with an Activity
   list like the owner's: sent, receipts, interviews, offers and rejections,
   newest first.
3. **Plain words on /jobs.**
   - Show plain labels instead of status words: `needs_help` becomes "Needs
     you", and `interview` becomes "Interview invited".
   - Label the bare score "match".
   - Under each item that needs the person, show its help reason in plain
     words, for example "No application form on this page" or "A human
     check stopped us; apply yourself".
4. **Sign-in when the network fails.** When the sign-in request fails with a
   network error ("Failed to fetch"), show: "Can't reach ApplyNow right now.
   Check your connection and try again."
5. **/answers intro.** Replace the intro with plain sentence case, without
   the words "agent" or "round": "ApplyNow answers from this list first.
   Questions it couldn't answer appear here; answer once and it's reused."
6. **A "Resumes" card in Settings.**
   - Place it directly under the existing resume upload card. Change no
     other card.
   - It calls the functions in `@/lib/resumemode.functions` through
     `useServerFn`: `resumeModeStatus()` on load (query key
     `["resume-mode"]`, no refetch on focus), `saveResumeMode`,
     `saveOpenAiKey` and `clearOpenAiKey`.
   - Show four choices as a radio group:
     - "A — My own resume, unchanged" (`original`);
     - "B — Smart Tailoring (free, recommended)" (`smart`, the default);
     - "C — Advanced AI with a connected subscription" (`connected`).
       Disable it, with the note "Not available yet", while
       `connectedAvailable` is false;
     - "D — Maximum Performance with my own OpenAI API key" (`premium`).
   - Only when D is selected, show:
     - a password field for the key, with Save and Remove buttons. When
       `keySaved` is true, show "Key saved" and never the key;
     - a text field "Model";
     - two number fields: "Price per million input tokens ($)" and "Price
       per million output tokens ($)";
     - a number field "Monthly limit ($, 0–500)";
     - a choice of "Every job" or "Only my strongest opportunities"
       (`scope`: `every` / `strongest`);
     - "This month: $X over N calls", from `spentThisMonthUsd` and
       `callsThisMonth`;
     - this line: "You pay OpenAI directly. Nothing is spent until a key,
       prices and a limit above $0 are saved; when the limit is reached
       Smart Tailoring is used."
   - On save, show the function's `message` when `ok` is false, and
     refetch `["resume-mode"]` on success.
   - Loading: a skeleton. Error: the error line with "Try again".

7. **Sensitive items in the review card.** In
   `src/components/mission-control/review-card.tsx`:
   - Leave items with `item.sensitive === true` out of "These are all
     correct — confirm all": filter them out of `confirmableCount` and out
     of the `confirmAssumedFacts` payload.
   - For sensitive items, do not show the "On file, not sent until you
     confirm: …" line or the "Keep: …" button. Show only the answer options
     and "Skip (I prefer not to say)".
8. **Keep the resume step open after an upload.** In setup step 1
   (`journey-home.tsx` / `resume-upload.tsx`), after a successful upload
   keep the step open until the person presses a "Continue" button, so
   they see "saved {file} · N words" and "read from your resume: N job
   titles… check them below".
9. **Home city first in setup step 3.** In `search-essentials.tsx` inside
   onboarding:
   - Put "home city" first, with the note "On-site jobs are only found near
     where you live."
   - When titles were filled from the resume, show "N titles added from
     your resume — remove any you would not take" above the titles, with a
     "Clear and type my own" button.

Change nothing else.

## 4. Before and after publishing

- Run `bun run build`, the application tests, `node unit.mjs`,
  `node uiwiring.mjs` (0 dangling) and `node schemacheck.mjs` (0 errors,
  0 behind).
- Run the security scan. Publish only with zero findings; otherwise copy
  the exact finding into your summary.
- Publish from GitHub main at the commit that contains this file, or later.
- Report separately:
  - the two migrations applied, and their mirrors (and that
    20261201150000 was left unapplied);
  - the types regenerated;
  - what was built;
  - the test and scan results;
  - that the live site shows no AI-key step in onboarding;
  - that Settings shows the Resumes card with B selected for a person who
    has never chosen.
  - after one real account uploads a PDF resume, that it saves;
  - that "confirm all" leaves veteran, disability, gender and race listed
    for the person to answer.
