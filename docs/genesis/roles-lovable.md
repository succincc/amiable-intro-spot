# Lovable prompts: Eligible Roles and the 18-step onboarding (Genesis GEN-ROLES)

Before using these, apply migration `20261213140000_member_setup.sql` (one new table, `member_setup`).
Until it is applied, every function below returns `ready: false`. In that case the screens should
show "Coming soon" and change nothing.

Paste each section below as its own prompt. Do not edit files under `src/lib`. Use only the server
functions named here.

---

## Prompt 1: Eligible Roles screen and the search-mode switch

```
Add an "Eligible Roles" screen at Settings → Search → Roles, also used as onboarding step 10. Use only these server functions from "@/lib/eligible.functions": getEligibleRoles, setSearchMode, setEligibleRole, addEligibleRole, removeEligibleRole (useServerFn). Do not write to search_config or member_setup directly.

1. On open, call getEligibleRoles({}).
   - If ready is false, show "Eligible Roles are being set up" and stop.
   - If needsResume is true, show "Add your resume first; your roles are read from it", with a button to the resume upload.

2. At the top, show a three-option segmented control bound to `mode`:
   - "Targeted Roles": the titles you chose;
   - "Eligible Roles": the roles your resume qualifies you for that you approved;
   - "Both".
   On change, call setSearchMode({ mode }). Then show the returned `effective` list as "ApplyNow will search for: …" (chips; show the first 12, then "+N more").
   Under the control, add one line: "Targeted is the default; nothing changes until you choose."

3. Show the roles in `roles`, grouped by `level` (Lead, Senior, Mid, Entry). Each role is a card showing:
   - the title, bold;
   - `reason`, as plain text;
   - an expandable "Why" that lists each line of `evidence` as a quote from your resume;
   - `credentials`, if any, as small badges ("You hold: …");
   - `pay`, if present, in muted text as "Typical pay $Xk–$Yk (estimate)";
   - a status pill (suggested / approved / excluded / added by you).

   Each card has two buttons:
   - Approve: setEligibleRole({ key, status: "approved" });
   - Exclude: setEligibleRole({ key, status: "excluded" }).
   An approved or excluded card shows "Undo", which calls setEligibleRole({ key, status: "suggested" }).
   Manual roles (source "manual") show "Remove", which calls removeEligibleRole({ key }).
   Excluded roles go in a collapsed "Excluded" group at the bottom.

4. Add an "Approve all suggested" button that calls setEligibleRole({ key: "all", status: "approved" }).

5. Add an "Add a role" text field with an Add button that calls addEligibleRole({ title }). If the result has ok false, show `message` inline. The message may say a license or degree is needed.

6. Add a collapsed section "Not suggested, and why", listing `withheld` (title and why) read-only. This is where a member sees, for example, that a role is below their minimum pay or needs a license.

7. Add a "Refresh from my resume" link that calls getEligibleRoles({ refresh: true }). If `regenerated` is true, show "Updated from your resume on <generatedAt>".

8. After every mutation, refetch getEligibleRoles. Keep the iPhone-style layout:
   - one column;
   - large tap targets;
   - no horizontal scroll at 375px.
```

---

## Prompt 2: the 18-step onboarding flow

```
Build the onboarding as a full-screen, iPhone-style flow at /onboarding. It has one step per screen, a progress bar (step N of total), and four buttons: Back, Continue, "Save and exit", and Skip (Skip only where the step's optional flag is true).

Use only "@/lib/onboardflow.functions" (getOnboardingFlow, saveOnboardingStep, setIntroSeen), plus the existing functions named per step below.

On load, call getOnboardingFlow():
- If ready is false, fall back to the current onboarding.
- Otherwise render the step whose id is `current`, out of `steps`. Do not keep the step in local state across reloads: the server's `current` is the truth, so another device resumes on the same step.
- Prefill each step's inputs from prefill[stepId].

Buttons:
- Continue: saveOnboardingStep({ step: current, action: "continue", values }).
- Back: saveOnboardingStep({ step: current, action: "back" }).
- Skip: saveOnboardingStep({ step: current, action: "skip" }).
- Save and exit: saveOnboardingStep({ step: current, action: "exit", values }), then navigate to the dashboard.
- Tapping a completed step in the progress bar: saveOnboardingStep({ step: current, action: "goto", target }).

If the result has ok false, show `message` under the button and stay on the step. If the message says the step was moved on from another device, offer "Reload". Otherwise render result.flow.

Steps by id (values are the exact keys to send):

1. welcome: a short welcome. No values.
2. contact: full_name, preferred_name, email, phone.
3. home: address, city, state, postal_code, country.
4. resume: the existing resume upload and parse. After a successful upload, call afterResume() from "@/lib/setup.functions", then Continue. The server refuses Continue until a resume is on file.
5. history: show the parsed jobs with the existing experience editor, and let the member fix titles and dates. No values.
6. background: education_level and years_experience. Show the existing certifications and skills editor on the same screen, with no new fields.
7. pay: salary_min, as a yearly amount in dollars.
8. employment_types: multi-select, sent as employment_types: ["full_time", "part_time", "contract", "temporary", "per_diem"].
9. distance: radius_miles (slider 0–100), include_remote (toggle) and remote_only (toggle).
10. search_mode: embed the Eligible Roles screen (Prompt 1). Continue sends values { mode } with the chosen mode.
11. foundation: the existing review cards from listReview / saveReview and getFoundation ("Confirm these once"). These cover:
    - work authorization, sponsorship, citizenship where asked, availability, relocation, age eligibility, restrictive agreements, background-check preference;
    - a complete employment history.
    Add the voluntary demographics (gender, race/ethnicity, veteran, disability) under the heading "Optional — never used to choose jobs". Each one has "I prefer not to say", and each is saved through the existing review functions.
    Never preselect an answer. Never send these keys to saveOnboardingStep: the server refuses them.
12. gmail: the existing Gmail connect button. Continue is allowed once connected, or after the member reads "You can connect later in Settings".
13. boards: optional. List the existing job-board account options; Skip is allowed.
14. ai: optional. The existing aiKeyStatus / saveAiKey card; Skip is allowed.
15. calendar: optional. The existing calendar and calling settings; Skip is allowed.
16. review: a summary of everything above, read from prefill and getJourney(), with an "I authorize ApplyNow to apply to jobs for me" checkbox. Continue sends values { authorize: true }. Without it the server refuses. START stays the existing setAutopilotRunning, after onboarding.
17. intro: a 3–4 card product introduction. Its Continue also calls setIntroSeen({ seen: true }).
18. enter: an "Enter ApplyNow" button. Continue completes onboarding (completedAt is set), then navigate to the dashboard.
```

---

## Prompt 3: existing members ("a few new things") and the introduction in Settings

```
After sign-in, call getOnboardingFlow() once.
- If ready is true and completedAt is null, route to /onboarding. The server decides the path.
- If path is "new_things", the member already finished setting up. The flow then holds only "search_mode", "foundation" (only when open items remain) and "enter". Title it "A few new things" and do not show the other steps or the 18-step progress bar. Never send an existing member through the whole flow.
- If completedAt is set, do nothing.

In Settings → Help, add "Show the introduction again". It calls setIntroSeen({ seen: false }), then opens the introduction cards. After the last card, call setIntroSeen({ seen: true }).

On the dashboard, when introSeen is false and completedAt is set, show the introduction once.
```
