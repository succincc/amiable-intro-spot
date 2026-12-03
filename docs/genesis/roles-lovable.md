# Eligible Roles and onboarding: UI note (Genesis GEN-ROLES)

The interface is now built in this repository, not in Lovable. Lovable's only part is to apply migration
`20261213140000_member_setup.sql` and publish. Until the migration is applied, every screen below says
it is not set up yet and changes nothing.

## Onboarding: `/onboarding`

Built from `OnboardingFlow` in `src/components/onboarding/onboarding-flow.tsx`.

- **Layout and progress.** Each of the 18 steps is its own full-screen, iPhone-style screen. Progress is
  held on the server through `getOnboardingFlow` and `saveOnboardingStep`, so the flow resumes on the
  same step after a reload or on another device.
- **Buttons.** Back, Continue, and Save and exit appear on every step. Skip appears only on the optional
  steps: job boards, own AI, and calendar.
- **Prefill.** Each step is prefilled from the record.
- **Resume and work history.** The resume step uses the existing upload and parser (`afterResume`).
  Work history uses the existing experience editor.
- **Step 10.** This step is the Eligible Roles screen.
- **Step 11, "Confirm these once".** This step shows `FoundationCard` and `ReviewCard`. The self-ID
  questions in it are voluntary and can be declined. Protected answers are never written by the flow.
- **Step 16.** Continuing past this step needs the authorization checkbox.
- **Step 17.** This step shows `ProductIntro`, then marks it seen. That component is a stand-in written
  to the agreed contract; UI-SHELL's version replaces it at merge.
- **Members who already set up.** A member who already finished setup sees "A few new things" only:
  the search mode, any foundational questions still open, then Enter.
- **Redirect.** `OnboardingRedirect` in the signed-in layout sends a person whose setup is unfinished to
  `/onboarding`. It does this once per browser session, and "Save and exit" counts.

## Eligible Roles: `/roles`

Built from `EligibleRoles` in `src/components/roles/eligible-roles.tsx`. It is reached from Settings
(the search section's "Eligible Roles" link) and from onboarding step 10. The screen has:

- the Targeted / Eligible / Both switch, with the titles ApplyNow will search for;
- the roles grouped by level, each with its reason and "Why" (the quoted resume lines), the
  credentials it needs, and a typical pay estimate;
- Approve, Exclude and Undo for each role;
- "Approve all suggested", and adding or removing a role of your own;
- an "Excluded" list, and "Not suggested, and why";
- when the list was last read from the resume, and "Re-read my resume".

## Settings

**Help → Show the introduction again** (`IntroAgain`).

## Edits to files other agents own (minimal hunks)

- `src/routes/_authenticated/route.tsx`: mounts `<OnboardingRedirect />`.
- `src/components/mission-control/settings-controls.tsx`: `ExperienceBlock` is exported, and a Help
  block holds `IntroAgain`.
- `src/components/mission-control/search-essentials.tsx`: one link to `/roles`.
