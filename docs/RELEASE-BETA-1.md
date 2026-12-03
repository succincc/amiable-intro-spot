# Certified beta baseline: `beta-1` (3 Dec 2026)

FULL GO for a controlled beta of 3–5 members. The evidence is in docs/genesis/CERTIFICATION.md.

## What is certified

| Part | Version | Where |
|---|---|---|
| Rollback point | branch `release/beta-1` → 70121677 (pushed); tag `beta-1-certified` on the same commit (owner creates it: GitHub → Releases → Draft a new release → tag `beta-1-certified`, target `release/beta-1`; this session's proxy cannot create tags) | the certified tree |
| Frontend (panel) | release marker `2026-12-03-a98ca2a65a89` | published by Lovable at 20:00 UTC from 4d178739 (marker commit fe577126). The panel sources at the tag are byte-identical: the marker is a hash of them |
| Backend (panel server functions) | same tree as the frontend | `src/lib/*.functions.ts`, deployed with the panel |
| Database | 133 migrations, the last `20261213141500_assess_never_show.sql` | all applied in production (prodcheck 43/43); rollout list docs/LOVABLE-ACTIVATION.md rows 1–34 |
| Engine | the root `*.mjs` and `.github/workflows/*.yml` at the tag | GitHub Actions; Node 22. Note: scheduled workflows run whatever is on `main` |

Commits after fe577126 up to the tag change only test tooling (prodcheck.mjs, loadtest/e2e/smoke-ui.mjs, prodcheck.yml)
and documents: nothing a member or the engine runs.

## Evidence (kept, not to be deleted)
- prodcheck runs 47194137495 and 47195668968: 43/43 on the live site (logs in GitHub Actions; artifacts expire after 3 days, the log
  text is the record).
- Smoke 459/459: loadtest/e2e/smoke-ui.mjs on 4d178739 (456/459, then the 3 harness errors fixed and re-run 10/10 at e35bf9df).
- Main CI 47195658687 (135a6ada), CI on 4d178739, loadtest 47195610763 (8baf13bc), e2e 47191228167 (fe577126).
- START certification loadtest/e2e/startcert.mjs (18/18); docs/genesis/CERTIFICATION.md, GENESIS-TRACKER.md, docs/ACCEPTANCE-TRACKER.md.

## Keeping the baseline safe during Vanguard
1. **Main is production.** Lovable publishes from `main`, and the engine's scheduled workflows run `main`. Anything merged
   to `main` reaches members on the next engine run, and on the next publish for the panel.
2. **Vanguard work happens off main**: on `vanguard/<module>` branches (Lovable: switch the project's GitHub branch before
   starting, or work in a duplicate project). A change reaches `main` only after CI, loadtest, e2e, the smoke suite and
   prodcheck pass, with the feature OFF by default.
3. **Database changes stay additive and idempotent** (no drop, rename or type change of a certified column). That keeps a
   rollback of code safe without a database rollback.
4. Hotfixes to the beta go on `release/beta-1` first, then merge to `main`.
5. Owner step (needs repository admin; Settings → Rules → Rulesets): protect `release/*` branches and `beta-*` tags from
   deletion and force-push. Optional: require the `checks` workflow on `main`.

## Rollback procedure
1. **Panel**: in Lovable, restore the version published at 20:00 UTC on 3 Dec 2026, or put the tag's tree back on `main`:
   `git checkout main && git rm -r -q . && git checkout release/beta-1 -- . && git commit -m "Roll back to beta-1" && git push`
   (the `git rm` also removes files added after the tag),
   then ask Lovable to publish. Confirm: `prodcheck` (Actions → prodcheck → Run, saves=1) shows the live marker
   `2026-12-03-a98ca2a65a89` and 43/43.
2. **Engine**: the same commit on `main` rolls it back; the next scheduled run uses it. To stop everything at once first,
   press STOP on Home (autopilot off), or disable the `apply` workflow in Actions.
3. **Database**: nothing to do while migrations stay additive (the certified code ignores columns it does not know).
   A Vanguard migration that is not additive must ship with its own written reverse script, tested in loadtest first.
4. Re-run prodcheck and the smoke suite; record the result in docs/genesis/CERTIFICATION.md.

## Housekeeping (identified, nothing deleted)
- **Remote branches:** about 150 finished agent branches (apx/, asr/, brk/, cert/, cl/, ef/, fc/, fin/, fx/, gen/, mx/,
  ov/, ren/, st/, v2/, v3/). Every one is merged or superseded; they are the history behind the evidence. They are safe to
  delete after Vanguard starts. Keep `backup/*`, `rollback-before-deps-2026-11-28` and `release/beta-1`.
- **Test-only workflows** (by hand, harmless): prodcheck.yml, loadtest.yml, e2e.yml, endurance.yml, storagebench.yml,
  localai.yml, measure.yml. Keep them: they are the certification tools.
- **Owner setup, one list:** docs/genesis/CERTIFICATION.md → "Owner checklist" (details in docs/genesis/OWNER-SETUP.md).
- **Documents that describe production:** docs/genesis/CERTIFICATION.md (final), GENESIS-TRACKER.md (updated),
  OWNER-SETUP.md, COMMS.md (phone: outbound built, inbound designed), AGENT-INTEGRATIONS.md (deferred). Older operation
  reports under docs/ are history, dated, and not edited.
