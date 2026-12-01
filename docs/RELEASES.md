# Releases registry

One row per release of the engine and the panel: what it is made of, what
it needs in the database, how it was certified, how it goes live, how it is
rolled back, and what to check once it is live. Kept by the integration
agent; the coordinator ships. Status words: **built** (on a branch),
**certified** (checks, e2e and loadtest green on the isolated stack),
**released** (on main / published by Lovable), **proven** (measured in
production). Synthetic is never production.

Every release: Lovable applies only the migrations its `docs/LOVABLE-RELEASE-*.md`
names, in order; `20261201150000_urgent_notices_live.sql` is held in every
release until the owner asks for it separately.

## Summary

| Release | Branch / commit | Status (2 Dec, 1:45 AM ET) | Migrations it needs | Lovable prompt |
|---|---|---|---|---|
| B | `fc/relb` a19985c (main + fc/hot), on main with marker 871a653 and hotfix cf45230 | released (engine); migration and card not yet published | 20261203100000 | `docs/LOVABLE-RELEASE-B.md` |
| C | `fc/relc2` (main + `fc/relc` 66cb371) = main 4527777, marker 1d0891e | released (engine); migrations and interface not yet published | 20261203120000, 20261203120500 | `docs/LOVABLE-RELEASE-C.md` |
| E | `fc/rele` (main + `fc/dbeff`) = main fa04cbe, marker 910844a, holdfail.yml 74cb4b1 | released (engine); migrations and panel not yet published | 20261204100000, 20261204100500, 20261204101000 | `docs/LOVABLE-RELEASE-E.md` |
| D | `fc/int2` (this branch; main through 74cb4b1 merged; fc/mail2 359b6ef and fc/cov 297d8c7 folded in) | being certified (see D) | 20261202150000, 20261202151500, 20261202160000, 20261203110000, 20261203110500, 20261203130000, 20261204150000, 20261204151000 | `docs/LOVABLE-RELEASE-D.md` |

Production had, before B: every migration through 20261202140000 (ranking
`jobs.fit_rank`, resume modes), except the held 20261201150000.

## Release B

- **Contents:** Workday sign-in second pass in the same window
  (signinagain.mjs) and its hotfix (on the second pass in the same window,
  ensureAccount never signs in, saves or marks; the posting goes back
  queued/registered); `wallSpentBack`; ruleheld.mjs (evidence-only employer
  rules); claimtrace.mjs; unsent.mjs; signinretry.mjs (bounded sign-in
  retries); availprofile.mjs + the work availability migration.
- **Commits:** a19985c (merge of fc/hot into fc/relb), 871a653 (release
  marker), cf45230 (hotfix = fc/int2 ccb7f2a cherry-picked).
- **Migrations and schema dependencies:** `20261203100000_work_availability`
  adds `profile.work_availability` (jsonb, checked object) and
  `work_availability_at`; no function, trigger, policy or grant. The engine
  reads them with `select=*` and assumes nothing without them.
- **Certification:** checks 46574535592, e2e 46574117490, loadtest
  46574120177 (all success, a19985c). Hotfix: fc/int2 selftest "workday
  sign-in step" 3/3 locally on the merged branch (1 Dec 05:05 UTC).
- **Security:** no new server function, no new policy; the migration is
  additive. Sign-in retries bounded (signinretry.mjs); no third-party sign-in
  pressed (unit).
- **Prerequisites:** none for the engine. The card needs the migration.
- **Live build marker:** panel `public/version.json` release
  `2026-12-01-d5f4043351d3` on main (stamped 04:34 UTC); live panel was
  `2026-12-01-ae48c965417b` at 11 PM ET (`node panelcheck.mjs` compares).
- **Production evidence:** the coordinator's Workday canary (run
  46579476108 on cf45230): the second pass registered at the wall, signed
  in and went on to the application in the same window in several lanes;
  76 parked postings requeued, 14 employer-rule postings re-offered; 0 sent
  of about 15 tried (answers: see release D).
- **Rollback:** revert cf45230 and a19985c on main (engine only; the
  migration is additive and harmless left in place). The hold in watch.yml
  is independent of this release.
- **Post-deploy checks:** one apply round's log shows "going on to the
  application now (once)" at a wall and no "signed in again" on the same
  posting in that window; `node forusers.mjs unsent.mjs` adds up; after the
  card is live, `work_availability_at` set for the person who confirmed it.

## Release C

- **Contents:** decisions 2-4 and 4b of 1 Dec: home city before START
  unless remote only (`search_config.remote_only`); ranked title
  suggestions (`titleSuggestions`, `addTitle`); sensitive facts unknown
  until the person says them (work authorization and sponsorship as two
  separate U.S. questions, `confirmWorkAuthorization`, provenance
  `user_entered` / `user_confirmed` / `unknown`, `sensitiveProvenance`).
- **Commits:** fc/relc 66cb371; fc/relc2 73eca10 (merge), 4527777 (main's
  hotfix merged in).
- **Migrations and schema dependencies:**
  `20261203120000_remote_only_choice` (`search_config.remote_only boolean
  not null default false`); `20261203120500_sensitive_facts_unknown` (drops
  six column defaults on `profile`, clears only an unconfirmed former
  default, keeps `facts_at`, `default_withdrawn` and
  `audit_past_applications`; needs `review_marks` and the questionnaire
  triggers of earlier migrations).
- **Certification:** fc/relc2 checks 46579354940, e2e 46579357884 (4527777);
  checks 46576756425, e2e 46576762155, loadtest 46576759457 (73eca10); all
  success.
- **Security:** two own-row server functions (`requireSupabaseAuth`,
  `forUser`); the migration's trigger pause is for one statement only.
- **Prerequisites:** release B healthy (coordinator's rule).
- **Rollback:** revert the merge on main. The migrations are additive in
  structure; 20261203120500 clears unconfirmed former defaults, which is the
  owner's decision and is not reverted (`default_withdrawn` keeps what was
  cleared, so the audit of past applications stays whole).
- **Post-deploy checks:** `node forusers.mjs setupcount.mjs` (verify.yml on
  main): per person started / placeable home; per sensitive column
  would-clear (0 after) / the person's own / unknown; START for a person
  without home city lists "your home city and state (or choose remote
  only)".

## Release E

- **Contents:** database efficiency (fc/dbeff): one protected batch write
  for fit ranks (`set_fit_ranks`, INVOKER) with fallback, kept-text stamps
  (`text_stamps`, DEFINER, own rows), three measured indexes, a description
  cache (descache.mjs), one round session handed to every child
  (session.mjs, forusers.mjs `roundSession` / `withSession`), the cached
  Companies panel summary (`panel_summary`, `getCompanySummary`,
  `listCompanies`, `listFailedEmployers`); holdfail.yml (read-only audits of
  human-check holds and failed employers, from fc/cov).
- **Commits:** fa04cbe (merge of fc/dbeff into fc/rele), 910844a (marker),
  74cb4b1 (holdfail.yml), on main.
- **Migrations:** 20261204100000_dbe_fit_ranks, 20261204100500_dbe_indexes,
  20261204101000_dbe_panel_summary; each feature-detected by the engine.
- **Certification:** the coordinator's (fc/rele). On fc/int2 after the merge:
  every migration replayed in order on a fresh cmp_tpl2 copy, 0 failures;
  schemacheck 0 errors, 0 behind (`panel_summary` types generated).
- **Rollback:** revert on main; the migrations are additive (set
  `FIT_RANK_BATCH=0` forces the old single updates without a deploy).
- **Post-deploy checks:** one apply round's `dbuse` lines show one sign-in
  per round and batch fit writes; the Companies title equals
  `panel_summary` counts.

## Release D

- **Contents:** answers A1 (Resolve All & Resume Applying, standing
  answers, the same pass in every round), prose A2 (in-house open-ended
  answers and letters, prose.mjs), mail A4 (rejections, `mail_outcomes`,
  `getRejections`), resume R (resumecraft v2), platform X (Paylocity
  employer addresses), universal discovery (employer root cause), monitor
  (discovery knowledge), the NJ websites merge 73adf3f, and fc/int2's own
  work: form intelligence (formintel.mjs: the owner's thirteen production
  questions), the question backlog cleaner (questionclean.mjs), terms
  accepted only on the person's standing authorization, unchosen
  self-identification declined (owner decision granted), embedded Paylocity
  forms, time zone and contact method from the record, fallbackaudit.mjs;
  and fc/mail2 359b6ef (mail refile and reconciliation, mailtransition,
  verification codes for the engine's own account steps, the lifecycle
  stage, recruiter visibility OFF by default); and fc/cov 297d8c7 (humangate
  drawn-challenge rule, SYSTEM_WALLS off by default, failclass.mjs and
  discovery.fail, holdaudit/failaudit, resolver notes).
- **Commits (fc/int2):** 44a1bf3 (base agents branched from), b7da818
  (merge of release B), ccb7f2a (Workday second-pass fix), c0048be (form
  intelligence), 7354125 (merge of main cf45230), the types commit,
  b5321af (canary fixes, cleaner), e7b187d (slots), 9d7acf3 (case 13 in the
  panel), 515368f (claimed postings' source; e2e terms authorization),
  9ae6034 (self-ID fixtures), e4166c8 (never silent acceptance everywhere),
  0d16e62 (interview recording and AI screening consents), 70ec1d4 (main:
  release C), 0aa533f (fc/mail2), 9289a07 (main: release E), efb14d9
  (fc/cov), and the docs commits.
- **Migrations and schema dependencies (in order):**
  1. `20261202150000_mail_outcomes`: SECURITY DEFINER functions
     `sync_job_from_email`, `mail_reconcile` (empty search_path, caller's
     own rows; needs `emails`, `jobs` and the mail columns of earlier
     migrations).
  2. `20261202151500_employer_rootcause`: `company_candidates.rootcause`,
     `rootcause_at`.
  3. `20261202160000_discovery_knowledge`: `company_candidates.discovery`.
  4. `20261203110000_employer_addresses`: table, own-row policies.
  5. `20261203110500_employer_places`: shared cache after 4 (members read,
     engine adds).
  6. `20261203130000_standing_answers`: `profile.standing_answers`,
     `resolve_passes`.
  7. `20261204150000_mail_refile` (fc-mail2): SECURITY DEFINER
     `public.mail_refile` (empty search_path, own rows, members only); needs 1.
  8. `20261204151000_recruiter_visibility` (fc-mail2): `recruiter_visibility`,
     `recruiter_intro_auth`, own rows, OFF by default.
  Every one feature-detected by the engine: it keeps working without them.
- **Certification (isolated):** local, 1 Dec: the migrations applied in
  order on a copy of `cmp_tpl2` (35 from 20261129110000, 20261201150000
  held) with 0 failures, B's, C's and D's nine applied a second time with 0
  failures; `schemacheck --db` 0 errors, 0 missing, 0 behind; `unit.mjs`
  1045/1045 on Node 22.23.5, of them 10 checks in the three blocks guarded by
  `process.features?.typescript` (receiptgap 1, assessment lane 1, mail 8),
  which Node 20 skips (1034/1034 with `--no-experimental-strip-types`);
  answerbench 0 wrong on every set; optioneval 197/197; the NJ merge
  certified on its own (below). GitHub: see "D certification runs" at the
  end of this file.
- **NJ websites merge 73adf3f, certified independently:** `py_compile` of
  natcold.py, njenrich.py, njsources.py; `njsources.py --selftest` and
  `njenrich.py --selftest` pass; the synthetic pipeline exactly as
  natcold.yml runs it (`natcold.py --synthetic --states NJ,NY,PA,GA
  --shortlist 10 --enrich ...`) exit 0 with "restore test on the files as
  written: PASS (record hashes ok 9, checksums ok 13, personal columns 0)";
  every workflow parses; natcold.yml reads no secret and writes nothing to
  production (report only; natcat's publish stays the coordinator's). Its
  unit checks run in unit.mjs (pass).
- **Security:** see "D security review" below.
- **Prerequisites:** releases C and E healthy; the owner answers, once, the
  held facts (sponsorship, over 18, background check, relocation), the
  statements (resume_complete, relatives, non-compete) and the new standing
  questions (`age_21`, `interview_recording`, `ai_screening`): without them
  the canary's top stops remain, and an application asking consent to
  recorded interviews or an AI tool waits. Owner rule 7 as the coordinator
  set it (2 Dec): routine acknowledgements needed to apply (privacy notice,
  terms of use for applying, accuracy, a notice or policy) are acknowledged
  under START, as on main, with their category counted and the words read
  kept as a hash; beyond applying only on a dated standing answer; arbitration,
  check or test authorization forms, third-party sharing and anything
  financial always the person's; marketing and texts never.
- **Rollback:** revert the merge on main. The six migrations are additive;
  left in place they change nothing for an engine that does not read them.
  `SELFID_DECLINE_UNCHOSEN=0` (repository variable, owner only) turns the
  self-identification decline off without a deploy.
- **Post-deploy checks (counts only):** `audit.yml` with `only=answers`
  (resolve audit, capacity, question clean report); one round's log shows
  "open-ended answer written in-house" and no "wrote an answer ... without
  the model"; `resolve_passes` has a row per person after the first round;
  `node uiwiring.mjs` 0 dangling; `/version.json` matches main
  (`panelcheck.mjs`).

### D security review (fc-int2's own changes)

- No new server function, policy or migration from fc-int2; the types
  commit only adds generated entries.
- Employer page content is data only: labels, terms text and discovery
  never become instructions; terms are classified by fixed rules into
  within applying (acknowledged under START), beyond applying (a dated
  standing answer), the person's (arbitration, waivers, non-competes, check
  or test authorization forms, third-party sharing, money, e-signatures) and
  never (marketing, texts).
- No new credential path; no third-party sign-in; nothing printed but
  counts (questionclean.mjs and fallbackaudit.mjs print counts and public
  run references only; `quiet.mjs` imported).
- questionclean.mjs `--apply` deletes only waiting answers with no answer,
  `confirmed=false` and not the person's (`provenance` not `person`);
  releases go through the Resolve All pass's own guards (never
  `submitted_at`, `send_hold`, applied, receipted or confirmed).
- The terms rule and the self-identification decline narrow what is sent;
  neither can send anything the person did not authorize.

### D certification runs

Head 50c9458 (= e23bbe6 + the fair-share accounting fix; main 205363a is its ancestor, so D is a fast-forward of main).

| Run | Commit | Result |
|---|---|---|
| checks 46595060294 | e23bbe6 | success (applier, fixtures 4 parts, window, panel) |
| loadtest 46596695867 | e23bbe6 | success |
| e2e 46594287196 (with_migrations=true, scenarios all) | e23bbe6 | 14/15; fair-share failed by its own accounting: a human-check or broken posting taken among the capped person's 2 (fit order random); not a regression (apply.mjs `limit` unchanged since 25 Nov); check corrected and made stricter in 50c9458 |
| e2e 46602684765 (with_migrations=true, scenarios all) | 50c9458 | success, 15/15; fair-share humanCheckOrBrokenTaken [0,1,0,1,0], ordinaryTakenNotSent all 0, capped person 2 ordinary applied |
| e2e 46602688208 (with_migrations=true, scenarios all) | fc/sech 4bb0ca6 (release H, contains D, without 50c9458) | success |
| earlier: checks 46589250226 (b2bf47e), 46587705244 (e4166c8), 46591861367 (efb14d9); e2e 46587702541 (e4166c8, 15/15), 46580047847 (7354125, 15/15) | | success |

Local, on the merged head (Node 22.23.5): unit 1100/1100, 1088/1088 with TypeScript stripping off (12 guarded checks run only on 22, all pass); tsc and eslint clean; all 40 migrations from 20261129110000 replayed in order on a fresh cmp_tpl2 copy, 0 failures, again from 20261203100000, 0 failures; schemacheck 0 errors, 0 behind; uiwiring 0 dangling; optioneval 197/197; answerbench 0 wrong on all six sets; the three "workday sign-in step" fixtures together 3/3.
