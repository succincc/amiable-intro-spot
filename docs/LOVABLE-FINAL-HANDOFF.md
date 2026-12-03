# Lovable: the one handoff for the Overdrive release (3 Dec 2026)

Paste the steps in order. Each step is self-contained. Never apply `20261201150000_urgent_notices_live`.

**Status (11:35 UTC, 3 Dec):** steps 1–6 are DONE and verified (Lovable bab3aa72: #29 and #26 identical to the repository
files; the header shows only loaded state). **All Lovable steps (1–10) are DONE** (bab3aa72, 884a882a, 11833b4d). No Lovable step is open.

The exact text of steps 2 to 5 lives in `docs/completion/asr-life3-lovable.md` (agent LIFE3). Lovable can read
that file from the repository. Steps 1 and 6 are below in full.

| Order | Step | Kind |
|---|---|---|
| 1 | Publish the latest main | publish |
| 2 | Migration #29 `20261212110000_owner_least_privilege.sql`, with its verification query (expect `2, 0, 1, 1`) | database |
| 3 | Migration #26 `20261211100000_send_review_band.sql` and the held band's switch for every member | database + interface |
| 4 | Questions page: reconciled counts; safe edits of confirmed information | interface |
| 5 | Inbox and Settings: fewer, smaller requests | interface |
| 6 | The header's status never says "Stopped" when it does not know | interface |
| 7 | "Confirm these once": foundational facts with release counts (Questions page and onboarding) | interface |
| 8 | Publish the latest main again (after step 7) | publish |
| 9 | Member's own Anthropic key: migration + Resumes card field (DONE, 884a882a) | database + interface |
| 10 | Per-workload consent for the member's own key + shared intelligence: migration 20261213120000 + Resumes card checkboxes (DONE, 11833b4d) | database + interface |

Already done tonight:
- migration #28 `20261212100000_employer_address_evidence` (applied; verification all true);
- the three-section Questions page (8a7b07e).

## Step 1

> Publish the latest main. Do not change any file.

## Steps 2 to 5

> Follow `docs/completion/asr-life3-lovable.md` in this repository, steps 2 to 5, exactly as written. Run each
> verification query and paste its result back.

## Step 6. The header's status (owner's live report, 3 Dec)

Why: `app-shell.tsx` shows "Stopped" whenever the journey request has not loaded or has failed (`running` is then
false). On 2 Dec that request took minutes, so the header read "Stopped" while the owner's autopilot was on and
rounds were sending.

> In `src/components/mission-control/app-shell.tsx`, the status label must reflect only loaded data.
> - While `journey` is pending, show "…".
> - If `journey` failed, show "Status unknown — Retry". Tapping it calls `journey.refetch()`.
> - Only when `journey.data` is loaded, use the existing rule:
>   `running ? "● Running" : hasSent ? "Stopped" : "○ Not started"`.
>
> Apply the same rule in `src/components/mission-control/journey-home.tsx` where "Stopped" is rendered (around line
> 280). Never show "Stopped" unless the loaded journey says autopilot is off.
>
> No server file changes. Then publish.

## Step 7. "Confirm these once" (Question Zero, 3 Dec)

Why: one owner statement (employment history complete) alone holds 589 prior-employment answers. Every member should
confirm such one-time facts once, seeing how many applications each one releases. The server side is on main
(`src/lib/foundation.functions.ts getFoundation`, `foundation.test.ts`).

> On the Questions page, above everything else, add a card titled "Confirm these once". Load it with
> `getFoundation()` from `@/lib/foundation.functions` (no arguments). Show each item of `items` in the order given:
> its `label`, and "releases N applications" with N = `releases` (when `measured` is false write "at least N").
> If `answeredSincePass` is true, show "Saved, applying on the next pass" instead of the answer controls. Answer
> each with the save that already exists for its kind, keeping that control's own confirm step and wording:
> `standing:<key>` with `setStanding` (as the standing answers section does), `statement:<id>` and `fact:<field>`
> with the review confirm used on the Review page (consents and legal statements keep their explicit confirm, never
> pre-selected), `availability:profile` with `setWorkAvailability`, `profile:<field>` by linking to the profile field.
> Never pre-fill an answer. Hide the card when `items` is empty. In onboarding, before the START step, show the same
> card (same function, same saves) so a new member confirms these facts once before applying begins. Do not change
> any other page, server function or table. Then publish.

Verification: the card lists items with counts for the owner after the next resolve pass; saving one shows "Saved,
applying on the next pass".

## Step 9 (OPTIONAL, owner approval first). Member's own Anthropic key (NEXUS)

> In Settings → the "Resumes" card (src/components/mission-control/resumes-card.tsx), premium
> section, directly under the existing OpenAI key field, add an "Anthropic (Claude) API key" field
> that works the same way:
> - a password input with Save, which calls `saveAnthropicKey({ data: { key } })` from
>   `@/lib/resumemode.functions` and shows its `message` on `ok: false`;
> - a Remove button, which calls `clearAnthropicKey()`;
> - a status line from `resumeModeStatus`: "Saved" when `anthropicKeySaved`, otherwise "Not saved".
>   Never show or prefill a key.
> - Help text: "Optional, and billed to your own Anthropic account. Create a key on the API keys page
>   of the Claude Console (platform.claude.com). Used only when your premium model name starts with
>   claude-, within the monthly limit above. A Claude.ai subscription cannot be used."
> - When `provider` is "anthropic" and `anthropicKeySaved` is false, show under the model field: "This
>   is a Claude model: save an Anthropic key, or the free method is used."
> - When `provider` is "openai" and `keySaved` is false, show the same sentence with "OpenAI".
> - Refresh the status query after Save and after Remove.
>
> In the free key card (src/components/mission-control/ai-key.tsx), under the Google steps, add one
> sentence: "On a free key, Google may use what is sent to improve its products, and people at Google
> may read it. ApplyNow replaces your name, e-mail, phone, address and links before anything is sent."
>
> Do not add buttons for ChatGPT plans, Claude.ai sign-in, Gemini plans or dots: none of them can be
> connected.

Before the prompt: apply migration `20261213100000_member_anthropic_key.sql` (additive; own-row RLS). Optional cost billed to the member who chooses it; off until a member saves a key.

## Step 10. Per-workload consent and shared intelligence (NEXUS 3, owner-approved scope)

First apply migration `20261213120000_ai_consent_shared_intel.sql` (additive, idempotent; service-role-only table; definer
functions revoked from anon). Then:

> In Settings → the "Resumes" card (src/components/mission-control/resumes-card.tsx), premium section, below the keys, add
> "Also let my own key write, only when the free models cannot", shown only when resumeModeStatus returns
> aiWorkloadsAvailable: true. Three checkboxes, unchecked unless aiWorkloads contains them: "Answers to open questions on
> applications" (answers), "Cover letters" (letters), "Recruiter e-mail drafts" (mail). Saving calls
> saveAiWorkloads({ data: { workloads } }) from @/lib/resumemode.functions, shows its message on ok: false, and refreshes
> the status. Help text: "Uses the key, model, prices and monthly limit above, and only when the free models have failed
> or are used up. Nothing is spent without all four. Questions about citizenship, work authorization, sponsorship,
> clearance, disability, veteran status, criminal history, past employment with the employer, termination, conflicts or
> non-competes never go to any model." Do not show the section when aiWorkloadsAvailable is false. Then publish.

## Not a Lovable step (noted for completeness)

- Seed boards undo, only if the owner asks: `delete from public.companies where careers_url like '%#seed:openapply';`
- The panel's sweep reads at most 1,000 enabled employers per run, least recently read first, and stamps each one it
  reads; successive runs rotate through all rows, so no change is needed.
