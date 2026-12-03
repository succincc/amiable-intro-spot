# Genesis GEN-ROLES: Eligible Roles and the onboarding backend

Branch `gen/roles`, cut from main 45eafa76. Owner's priorities 3 (Eligible Roles) and 4 (onboarding).
Everything here is built and tested in isolation: unit checks, vitest, local Postgres 16, and the real
panel driven by Playwright on an isolated stack. Nothing is on main, published or proven in production.
The screens are built in this repository; `docs/genesis/roles-lovable.md` is the UI note.

## A. Eligible Roles

### What it does

For each member, ApplyNow reads the whole resume and the record (jobs held and their dates,
management, business ownership, transferable skills, industry, education, licenses and
certifications, years and seniority). From that it builds a catalog of the roles the person could
realistically be hired for. Each role carries:

- `reason`: a plain sentence naming what the resume shows, with a quoted resume line.
- `evidence`: the resume lines themselves, quoted exactly.
- `level`: entry, mid, senior or lead.
- `credentials`: the licenses or degrees the role needs.
- `meets`: whether the member holds them. Always true for a recommended role, because a role they
  do not meet is withheld.
- `pay`: a typical range, labelled as an estimate and used only as a floor check.
- `status`: suggested, approved, excluded or manual.

The catalog never contains a role that fails a gate. A role that fails one goes into `withheld`
with its reason, so nothing is hidden.

| gate | rule |
|---|---|
| credentials | `src/lib/credgate.ts`: a role needing a license or degree the resume does not name (RN, LPN, CNA, NP, MD/DO, PharmD, PT/OT, RDH, LCSW, LPC, psychologist, CPA, bar admission, PE, architect, teaching license, CDL, electrician, plumber, HVAC/EPA 608, real estate, insurance, Series 7/63/65, EMT, NMLS, bachelor's, master's, doctorate). A job title alone is never a credential: "Nurse Manager" is not an RN license. |
| pay | the role's typical upper pay is below the member's own minimum (the highest of `profile.salary_min`, `search_config.salary_floor` and `profile.salary_expectation`; an hourly figure is counted as 2,080 hours) |
| seniority floor | applies only when no minimum is on file: a senior or lead member is not offered roles two or more levels below them |
| ceiling | a role more than one level above the experience the resume shows |
| remote | a role done only on site, when the member searches remote roles only |
| employment type | a role that is typically part-time, when the member chose full-time only |

Generation is Tier 1: in-house rules, free, deterministic, and no model call. The existing `titles.mjs`,
`titles.server.ts`, `titlerank.ts` and `titlesyn.*` are kept unchanged: they still produce
`afterResume`'s starting titles and the `addEligibleTitles` button. The new catalog sits beside
them and adds the evidence, the gates and the member's controls. The NEXUS router
(`airouter.mjs`) is not called; see the limitations.

### The three modes, and how a role reaches the engine

`member_setup.search_mode` is one of three values:

- `targeted`: the titles the member chose. This is the default, and it is what every member without a
  row has.
- `eligible`: the approved Eligible Roles.
- `both`: the member's own titles followed by the approved roles, each title once.

One pure function, `effectiveTitles(mode, targeted, roles)` in `src/lib/eligible.ts`, decides the
list. `eligible.server.ts` writes its result to `search_config.titles`, the list every reader
already uses:

- discovery: `discover.mjs`, `quick.mjs` (`judgeFor` and wdfresh `wantedTitle`), `feeds.mjs`, `boards.mjs`,
  `crawl.mjs`, `jobposting.mjs`, the ATS readers (`adp`, `icims`, `oracle`, `smartrecruiters`,
  `successfactors`, `ukg`, `usajobs`, `wdfresh`) and `crumbs.mjs`;
- the scorer: `score.server.ts` `localScore` "title matches a target";
- tailoring and application: they act on the postings discovery kept and the scorer ranked.

No reader changed, so the approved roles flow through the same qualification, tailoring and
submission gates as a title the member typed. When the list does not change, nothing is written.

The member's own titles are kept in `member_setup.targeted_titles` while another mode is in use.
`member_setup.written_titles` records what the last mode change wrote. A title the member adds in
Settings (`addTitle`) while Eligible or Both is on becomes one of their own titles
(`reconcileTargeted`). Switching back to Targeted puts their own list back exactly. If Eligible mode
has nothing approved yet, it searches the member's own titles, so nobody searches for nothing.

### Member controls

| control | server function |
|---|---|
| show the catalog | `getEligibleRoles` |
| choose the mode | `setSearchMode` |
| approve one role | `setEligibleRole({ key, status: "approved" })` |
| exclude one role | `setEligibleRole({ key, status: "excluded" })` |
| approve every suggested role | `setEligibleRole({ key: "all", status: "approved" })` |
| add a role by hand (still credential-gated) | `addEligibleRole` |
| remove a role they added | `removeEligibleRole` |

Changing a role's status in Eligible or Both mode rewrites the engine's list straight away.

**Concurrent saves.** Every save of the member's row is a compare-and-set on `updated_at`. If
another save landed first, the change is read again and redone, up to three times. An approval
made on one device while a resume upload remakes the catalog on another is therefore never
overwritten. This is tested in `eligible.test.ts`.

**Reassessment.** The catalog stores a fingerprint of the resume text and the fields the gates read:
education level, years, minimum pay, salary floor, remote-only and employment types.

- When a resume is saved, `afterResume` remakes the catalog. This is a minimal hunk in
  `setup.functions.ts`.
- Opening the catalog with a changed fingerprint also remakes it.

Approvals, exclusions and manual roles are kept across a remake. An excluded role never comes back.
An approved role that the new resume no longer supports drops out, and the engine's list follows.

### Proof that approved roles reach discovery and the scorer

- `unit.mjs` (Node 22 block; guarded on `process.features.typescript`):
  - Targeted mode returns the member's own list exactly.
  - In Eligible and Both mode, `wdfresh.wantedTitle` and `quick.judgeFor` keep a posting under an
    approved role.
  - In Targeted mode they do not keep it.
  - The benchmark gates hold on every fixture.
- `src/lib/eligible.test.ts` (against an in-memory stand-in for the member's client):
  - In Targeted mode, opening or approving roles writes nothing to `search_config`.
  - In Eligible mode, `search_config.titles` becomes the approved roles, and `localScore` reports
    "title matches a target" for them.
  - In Both mode the list is the member's titles plus the approved roles.
  - A manual role and an exclusion update the list.
  - Targeted mode restores the member's own list.
  - A changed resume remakes the catalog and keeps the approvals.
  - Without the migration, nothing is written.

### Benchmark (`node loadtest/roles/bench.mjs`, fictional people only, `loadtest/roles/fixtures.mjs`)

| person | level | floor | catalog | withheld | credential violations | floor violations | must-include missed | must-exclude offered |
|---|---|---|---|---|---|---|---|---|
| cashier → store manager → business owner, $70k minimum | lead | pay | 40 | 42 | 0 | 0 | 0 | 0 |
| licensed RN (BSN), charge nurse, $80k minimum | senior | pay | 21 | 11 | 0 | 0 | 0 | 0 |
| new computer-science graduate, remote only | entry | none | 30 | 5 | 0 | 0 | 0 | 0 |
| warehouse associate / line cook, no minimum | mid | none | 19 | 2 | 0 | 0 | 0 | 0 |
| tutor with a BA and no teaching license | mid | none | 17 | 1 | 0 | 0 | 0 | 0 |
| cashier → owner, no minimum (seniority floor) | lead | seniority | 21 | 61 | 0 | 0 | 0 | 0 |

**Totals.** 6 people. Catalog sizes run from 17 to 40, and 4 of the 6 are inside the 20–60 target.
There are 0 credential violations, 0 floor violations and 0 roles without evidence.

**Examples.**

- The $70k cashier/owner is offered Operations Manager, General Manager, Store Manager, Business
  Development Manager, Purchasing Manager and others. Cashier, Retail Sales Associate and Shift
  Supervisor are withheld as "typically pays up to $36k (estimate), below your minimum of $70k".
- The RN gets nursing roles. Pharmacist and Nurse Practitioner are withheld because they need
  credentials the resume does not show.
- The tutor is offered Tutor, Substitute Teacher (bachelor's only) and Curriculum Developer, never
  Teacher, which needs a teaching license.

**Measurement.** This is a fixture benchmark of 6 fictional people. It is not a measured
production rate. The pay ranges are estimates.

## B. Onboarding backend (the 18 steps)

`src/lib/onboardflow.ts` is pure. `onboardflow.server.ts` handles the member's own client.
`onboardflow.functions.ts` provides `getOnboardingFlow`, `saveOnboardingStep` and `setIntroSeen`.

The 18 steps:

1. welcome
2. contact
3. home
4. resume
5. history
6. background
7. pay
8. employment_types
9. distance
10. search_mode
11. foundation
12. gmail
13. boards (optional)
14. ai (optional)
15. calendar (optional)
16. review (authorization)
17. intro
18. enter

**Progress.** Progress is saved in `member_setup` on every Continue, Back, Skip and Save and Exit,
before the server answers. The saved fields are `onboarding_step`, `onboarding_done`,
`onboarding_skipped`, `onboarding_path`, `onboarding_version` and `onboarding_completed_at`.
Opening the flow on another device lands on the same step. A stale device cannot move a step
that was already moved on from: it is told to reload. Skip works only on the optional steps.

**Writes.** Each step writes only its own plain fields:

- contact: name, preferred name, email, phone;
- home: address;
- background: education level, years;
- pay: minimum pay;
- employment_types: employment types;
- distance: radius, include-remote and remote-only.

Values are typed and bounded. A blank is never written.

**Protected answers.** These are refused by this function: work authorization, sponsorship,
citizenship, age, date of birth, background check, relocation, self-identification, standing
answers, autopilot and the cap. The foundation step uses the existing review (`listReview`,
`saveReview`, `getFoundation`), which records each answer as the member's own and never assumes
one. Voluntary demographics stay optional and have the decline choice. They are not read by the
catalog or the matching.

**Prefill.** Values are prefilled from the record (profile and search settings), never from a
protected field. The resume is parsed by the existing `afterResume` (`rolesFrom`), which also remakes
the Eligible Roles.

**Members who have already set up.** A member who already has a resume, search titles and a name is
never sent through the full flow. Their path is `new_things`: the search mode, then the foundational
questions if any are still open, then enter.

**Introduction.** `member_setup.intro_seen_at` is a one-time flag. `setIntroSeen({ seen: false })`
shows the introduction again from Settings.

**Authorization.** Continuing past the review step requires `{ authorize: true }` from the screen.
START remains the existing `setAutopilotRunning`, with all its preconditions.

## Migration

`supabase/migrations/20261213140000_member_setup.sql` is one new table, `member_setup`:

- it is keyed by `user_id` and references `public.profile (user_id)` on delete cascade;
- grants come before row level security;
- the `own_rows` policy uses `app_uid()` and `is_active_member()`;
- nothing is granted to anon;
- there is no definer function.

It is additive and idempotent: applied twice cleanly on local Postgres 16. The engine does not read
it. Every server function feature-detects it and answers `ready: false` without it.

It is registered in:

- `OWN_TABLES`;
- the export list;
- the removal test seed (removal test passed locally);
- the loadtest partial-state checks;
- the LOVABLE-ACTIVATION list as row 32.

`loadtest/member-setup.test.sql` checks own row only, the three-mode check and that anon is refused.
It passed locally.

## Review

The diff went through `code-review` at medium effort. Its eight findings were fixed:

- a credential named for someone else ("reported to the RN") or still in progress ("pursuing", "expected") is not held;
- technology architect titles, Physician Assistant, Teacher Assistant, apprentice and helper titles, and Nurse Recruiter no longer need the profession's license;
- "Commercial Driver License" is read;
- the short path keeps the foundation step once reached;
- role saves are compare-and-set;
- an empty catalog with a matching fingerprint is not remade on every read;
- "all" accepts only approve.

Each fix has a test.

## Limitations (honest)

- Two of the six fixtures fall below 20 roles (19 and 17). The role table has 201 entries across
  about 25 families. Narrow resumes (warehouse, tutoring) match fewer of them.
- Pay ranges are typical U.S. estimates kept in `eligible.ts`. Where a minimum is set, they decide the
  pay floor. A role whose real local pay differs may be wrongly withheld or kept.
- The NEXUS router (`airouter.mjs`) is not used for generation. The member-authorization path for a
  model-widened catalog is not built: Tier 1 only.
- The credential gate reads the resume's words. A license held but not written on the resume is not
  seen; the member can add it to the resume. A manual role is gated the same way.
- Eligible mode writes up to 60 approved titles plus the member's own. Discovery readers already
  rotate long lists (`feeds.mjs` takes 6 a run), but a very long approved list widens what discovery
  reads. Production effect not measured.
- No production slot was used. Nothing here is proven in production.

## Tracker

| id | requirement | acceptance | status | evidence |
|---|---|---|---|---|
| GN-R1 | Three modes per member, default Targeted, no change until chosen | no row or `targeted` writes nothing to `search_config` | built, tested (isolated) | eligible.test.ts "Targeted (the default)…"; unit.mjs eligible-roles checks |
| GN-R2 | Generation from the whole resume, 20–60 roles, reason + evidence + level + credentials + meets | every role has a quoted resume line; catalog sizes reported | built, tested | bench: 17–40, 0 without evidence; 4 of 6 within 20–60 |
| GN-R3 | Respect minimum pay, seniority, remote, employment type, credentials | 0 credential and 0 floor violations; cashier/owner $70k gets no cashier roles | built, tested | bench totals; eligible.test.ts cashier cases |
| GN-R4 | Reusable pure credential module | `credgate.ts` with no imports; used by the catalog and manual roles | built | src/lib/credgate.ts |
| GN-R5 | Approve, exclude, add, remove; reassessment on a resume or profile change, keeping choices | fingerprint remake keeps approvals and exclusions | built, tested | eligible.test.ts "a changed resume…"; mergeCatalog test |
| GN-R6 | Approved roles feed discovery, qualification, tailoring and application through one function | Eligible: approved title in `search_config.titles`, `wantedTitle`/`judgeFor` keep it, `localScore` title match; Targeted unchanged | built, tested (isolated) | unit.mjs + eligible.test.ts |
| GN-R7 | Benchmark of fictional resumes | cashier/manager/owner $70k, clinical licensed, new grad, plus 3 | built | loadtest/roles/bench.mjs (exit 1 on any violation) |
| GN-R8 | Server-side onboarding progress, resumable across devices | saved on every step; stale device refused | built, tested | onboardflow.test.ts |
| GN-R9 | Back / Continue / Save and Exit / Skip (optional only) | skip refused on required steps | built, tested | onboardflow.test.ts |
| GN-R10 | Prefill from the record; protected answers never assumed or written here | prefill excludes protected fields; protected fields refused | built, tested | onboardflow.test.ts |
| GN-R11 | Existing members: "a few new things" path only | resume, titles and name on file → search_mode (+ foundation if open) → enter | built, tested | onboardflow.test.ts |
| GN-R12 | One-time introduction flag, re-openable | `setIntroSeen` true/false | built, tested | onboardflow.test.ts |
| GN-R13 | Server functions listed in docs/UI-OVERHAUL.md | sync-scripts test green | done | sync-scripts.test.ts passed locally |
| GN-R14 | Migration additive, idempotent, own-row RLS, nothing to anon | applied twice, RLS test, removal test | done (isolated) | loadtest/member-setup.test.sql; removal.test.sql locally |
| GN-R15 | Lovable prompt sections | Eligible Roles screen, mode switch, 18-step flow, existing-member path | written | docs/genesis/roles-lovable.md |
| GN-R16 | Model-widened generation through NEXUS where authorized | — | not built | limitation above |
| GN-R17 | UI: the 18-step onboarding (`/onboarding`): resumable, Back / Continue / Save and exit / Skip on optional steps only, prefill, "Confirm these once", short path for existing members, intro once | the real panel on an isolated stack at 375px and desktop | built, tested (isolated) | `loadtest/e2e/rolesui.mjs`: 24 of 24 checks; screenshots kept out of the repository |
| GN-R18 | UI: Eligible Roles (`/roles`, Settings link, onboarding step 10): mode switch, reasons and evidence, approve / exclude / add, reassessment status | Eligible mode writes the approved role to `search_config.titles`; Targeted restores the member's own list; a role needing a missing license is refused | built, tested (isolated) | `rolesui.mjs` checks on the real panel |
