# Operation Apex: the owner-decision checklist (one list)

Written 1 Dec 2026 by the Apex QA agent from `docs/APEX-INVENTORY.md` section I (I1-I34),
`docs/FINAL-ACTIVATION-REPORT.md` (sections 2, 5, 7, 8), the binding "Owner decisions already
given" in the Apex rules, and the code on main `8c1c978` (each switch was traced to the line that
reads it and the workflow that sets it). Nothing here was dispatched or read from production.

Rules kept: no candidate fact, consent or authorization is inferred. A decision that touches the
person's own facts, money, an employer relationship or another person's data stays with the owner,
whatever default is suggested.

Four groups:

- **(a) Genuinely the owner's.** Only the owner can answer. A recommended default is given only
  where one is safe, and it is the *current* behaviour (nothing changes until the owner answers).
- **(b) Already answered** by a binding decision or by the code itself. The citation is given; no
  owner time needed. Where a residual question remains, it is moved to (a) and named.
- **(c) Safe, reversible engineering defaults.** The default that holds now, and the exact way to
  reverse it. No candidate fact, consent, spend or outside party is involved.
- **(d) Dependent on outside providers.** Nothing the owner or we can do here until the provider
  acts; the owner's part (if any) is named.

Totals: the 34 inventory decisions plus X1 (Final Activation report) and X3 (the equality requirement) = 36:
(a) 15, (b) 9, (c) 8, (d) 4. X2 lists coordinator steps that are sometimes mistaken for owner decisions.

---

## (a) Genuinely require the owner (15)

Ordered by how many postings or people they unblock.

| # | Decision | Why only the owner | Current behaviour until answered | Source |
|---|---|---|---|---|
| I15 | The owner's own one-time answers: "my resume is complete" statement, U.S. visa sponsorship (unknown today), availability, citizenship as stated, age 21+/18+, veteran (may decline), licences complete, relatives at the employer, years for one skill, background-check and relocation willingness | Legally significant personal facts and statements. Never inferred; provenance must be `user_entered`/`user_confirmed`. | Postings stay parked; 11 items together free 46 postings (audit 46663625085) | FINAL-ACTIVATION-REPORT.md section 5; inventory B1 |
| X1 | SmartRecruiters' 104 queued postings set out by the system-wide rule (`ruleheld.mjs` "system-wide": while an opened posting met a challenge within the week, the rest are set out unopened) | A platform-restriction policy that trades throughput against meeting genuine drawn challenges (8 met in the D round 46612072506) | Rule stays; one probe posting is opened when none met a challenge within the week | FINAL-ACTIVATION-REPORT.md section 7.5; ruleheld.mjs header |
| X3 | Members' stored daily caps of exactly 50 under the new "universal performance equality" requirement (1 Dec): PERF's migration 20261206140000 sets every 50 (the old default) to 300 | The Apex rule "never change ... the cap" protects a cap a person chose; a stored 50 cannot be told apart from the untouched default. Only the owner can say the requirement overrides it (each member can lower it again) | Nothing changed until the migration is applied | APEX-EQUALITY-AUDIT.md E1; apx/perf |
| I8 | Review up to 97 Workday applications in the Workday candidate home ("currently work here" possibly ticked on past roles; upper bound) | Contacting employers or correcting submitted applications is the person's act | Nothing resent, no employer contacted; fix 2b6bdb0 on main | inventory A2; registry slot 6 (46608572391) |
| I9 | Authorise the single controlled UKG account test | Creates an account in the person's name at a third-party portal | `UKG_ACCOUNTS` set only in ukg.yml's dry-run step; off for rounds | fc-platx.md row 6; fc-thru3.md row 5 |
| I29 | Member 2's autopilot (off: 3,560 eligible postings never claimed) | The person's own switch; rules forbid changing a person's preferences | Off | registry slot 4 |
| I14 | Urgent notices switch-on (migration `20261201150000_urgent_notices_live.sql`) | Binding instruction: never apply it; only the owner asks for it, separately, after the gate passes | Unapplied | LOVABLE-OVERDRIVE.md section 0; Apex rules |
| I1 | `VCODE_STRICT=1` (wait for an emailed code, strict DMARC/SPF path) | Reads the person's mailbox for codes during an application (mailbox consent scope) | Off. **Note:** no workflow passes `VCODE_STRICT` to apply.mjs (apply.mjs line ~6316 reads it), so a repository variable alone would NOT turn it on; an apply.yml env line is needed too (see APEX-HISTORY.md, disconnected switches) | fc-mail2.md section 8 |
| I3 | Whether "eligible" follow-ups after silence are ever sent | Sends mail to employers in the person's name | Not sent (no sender) | fc-mail2.md section 8 |
| I4 | Whether to build an introduction sender (`authorizeIntroduction` records only) | Same: outbound mail to third parties | Not built | fc-mail2.md section 8; FINAL-ACTIVATION-REPORT.md section 2 |
| I30 | Apply for the Sign in with ChatGPT partner trial; mode D (own key, prices, limit > $0) | An agreement with OpenAI; mode D is optional spend | Mode C off; mode D off (`PREMIUM_RESUMES` unset) | fc-resume3.md; st-resume.md row 3 |
| I17 | SEC User-Agent contact (a role e-mail address) | A contact identity sent to a third party; never invented | SEC left out (403) | fc-njsrc.md decision 2; fc-njsrc2.md decision 5 |
| I22 | Read all approved people's places (counts by county only) for county demand | Reads every person's search_config across tenants, even as counts | natcat reads only the signed-in person's row | fc-njsrc.md decision 6 |
| I21 | OpenStreetMap (ODbL, share-alike) | Licence obligations on a published file | Not used | fc-njsrc.md decision 5 |
| I18 | Accept "NJ employers with evidence" (vs CBP's 238,000) instead of the original "1M records" target | Changes an owner-set goal (1M is reachable only with nonemployers or paid DORES data) | Reported against both | fc-njsrc.md decision 1 |

## (b) Already answered (9)

| # | Decision | Answered by | Residual owner question |
|---|---|---|---|
| I5 | Website merge policy | Binding: "Keep catalogue merges disabled: website merges, 11.3% false" (Apex rules). Catalogue published with merge=off. | none |
| I6 | `SYSTEM_WALLS` stays off | fc-cov.md "the owner's rule". Code: apply.mjs ~16760 reads `SYSTEM_WALLS === "1"`; no workflow sets it, so it is off everywhere. | none |
| I7 | `FIT_RANK_BATCH` (default 50, +34% WAL) | Binding: "Batched ranking where it saves resources". fitwrite.mjs default 50; `FIT_RANK_BATCH=0` restores one write a posting. | none |
| I10 | iCIMS partner eligibility | Binding: "Investigate an iCIMS partnership" (investigate = research and a written summary). | Signing any partner agreement goes back to (a) |
| I11 | S5 access-request verification | Binding: "Access requests need email verification." Blocked: no mail path on Lovable Cloud and public sign-up is off (FINAL-ACTIVATION-REPORT.md section 2). | none; delivery waits on Lovable Cloud (outside provider) |
| I12 | `SEAL_UNSEAL_KEY` only when a way back is wanted | Binding: "Investigate scoped least-privilege engine credentials"; 4ded796 makes unseal refuse without the key; the key stays unset. | Setting the key (re-opening unseal) is the owner's, only if wanted |
| I16 | Common Crawl terms | Binding: "Common Crawl may be used within its terms." | none (index only; no WARC reading in U's layer) |
| I31 | Extension autopilot loop (close or keep) | Code: extension 1.4.5 `background.js` `loop()` is never started (`running` is never set true; nothing calls `loop`), so the extension does not apply on its own. Agrees with COMPLETION.md 1b' (1.4.3 onwards); sec.md row 6 is stale. Close. The dead loop is listed in APEX-HISTORY.md (dead code). | none |
| I33 | Keep Ashby / BambooHR / JazzHR held and handed off | apply.yml `HOLD_SYSTEMS`/`HANDOFF_SYSTEMS` "ashby,bamboohr,jazzhr" with evidence (8/8 Ashby presses met reCAPTCHA; BambooHR 7/9, JazzHR 3/3 checks); the non-negotiable rule "never bypass CAPTCHA/human checks". | Revisit only if a check-free route appears |
| -  | In-house-first tailoring, self-ID decline, "how did you hear" = discovery source, mailbox reconciliation approved, cap 300/day, recruiter portfolios opt-in only | Binding owner decisions (Apex rules). Not in I1-I34; listed so nobody re-asks. Mailbox reconciliation's `--apply` slot is therefore a coordinator action, not an owner question. | none |

I2 (`PUBLIC_PORTFOLIO_PAGES`) is close to answered ("Recruiter portfolios: opt-in only") but turning
the pages on for anyone is still the owner's, so it is listed under (c) with its default off and the
per-person opt-in kept.

## (c) Safe, reversible engineering defaults (8)

None of these involves a candidate fact, consent, spend or an outside party. Each is reversible by
one variable or one line, and the default is the current behaviour unless stated.

| # | Decision | Default (now) | How to reverse |
|---|---|---|---|
| I2 | `PUBLIC_PORTFOLIO_PAGES` | Off (visibility.server.ts `pagesOn()` reads `=== "1"`); the per-person opt-in stays required when on (binding: opt-in only) | Set the server variable to `1` on the panel host; unset to turn off |
| I13 | Resilience thresholds (`AP_DB_LIMITS`, `RESTORE_HEALTHY_N`, `AP_DB_SLOW_PROBE_MS`) | Code defaults in dblimits.mjs / restore.mjs (evidence in docs/RESILIENCE.md "Thresholds"); every production workflow passes `vars.AP_DB_LIMITS` (empty = defaults) | Coordinator sets the repository variable (e.g. `AP_DB_LIMITS="AP_DB_STOP_P95_MS=6000"`); deleting it restores the defaults |
| I19 | PPP (2020-21) evidence weighting | Kept as a signal, not proof the business operates | One weighting constant in the NJ sources build; rebuild the catalogue |
| I20 | NPPES single practitioners | Dropped (36,218 NJ) | `--nppes-practices` flag on the build |
| I23 | Front-page checks per run | 12,000 employers a run (robots.txt honoured, 1.5 s per host) | The natcold input / constant; lower or raise per run |
| I24 | Form 990 "no employees" not counted as evidence | Not counted (recommended in the tracker) | Rebuild with revenue counted as evidence |
| I25 | "Gone for good after no careers page twice" | Kept; U's layers reconsider them when a new method arrives | Switch to a 180-day look-again in discoknow.mjs |
| I34 | Lift the own-site hold | **Held** (apply.yml `OWN_SITE_HOLD: "1"` on scheduled rounds). A safety gate, not a preference: it is NOT lifted by default. The coordinator lifts it only after a hand-started rehearsal without submit shows outbound protection on real pages (sec.md rows 1-2: 26/26 hostile synthetic pages) | Remove the line from apply.yml; put it back to re-hold |

## (d) Dependent on outside providers (4)

| # | Decision | Provider and blocker | Owner's part |
|---|---|---|---|
| I26 | Platform sitemaps in bulk (Workable, JazzHR, Recruitee, BambooHR) | Each platform's terms must allow it, or the platform asked | Only if a platform requires an agreement |
| I32 | USAJOBS key | USAJOBS issues a free key to a named requester | Request the key (owner's identity) if wanted |
| I27 | Trusted network for runners | GitHub / a cloud provider; option (a) is the owner's own machine (then the owner's) | Only if pursued |
| I28 | Shared board table (~140 MB of copies at 30 people) | Not an outside party: an engineering design (C16) that waits on the scale work; nothing is asked of the owner. Listed here because it cannot be decided before the design exists | none |

I11 (email verification) is answered in (b) but its delivery waits on Lovable Cloud (no mail path).

---

## Count check

- (a) I15, I8, I9, I29, I14, I1, I3, I4, I30, I17, I22, I21, I18 = 13, plus X1 and X3 = 15 rows
- (b) I5, I6, I7, I10, I11, I12, I16, I31, I33 = 9 (plus one row of binding decisions outside I1-I34)
- (c) I2, I13, I19, I20, I23, I24, I25, I34 = 8
- (d) I26, I32, I27, I28 = 4

13 + 9 + 8 + 4 = 34: every inventory decision appears once. X1 comes from FINAL-ACTIVATION-REPORT.md
section 7.5 and X3 from the owner's equality requirement of 1 Dec; neither was in the inventory's list.

## X2: not an owner decision, recorded so nobody asks the owner

- Mailbox reconciliation `--apply` (FINAL-ACTIVATION-REPORT.md section 7.4) is already approved
  ("Accurate, idempotent mailbox reconciliation: approved"). It is a coordinator production slot:
  `mail.yml` reconcile `--apply` once, then the report again showing 0 left.
- Restoring discover, crawl, indexes and nearby (`held_for_db_load` in watch.yml) is the
  coordinator's, one at a time, measured.

## What the owner is asked, in one message (paste-ready)

> Five minutes on the Questions page ("Resolve All"), most useful first: confirm or decline each of
> the 11 one-time items (resume complete; U.S. sponsorship; availability; citizenship as you state
> it; 21+ and 18+; veteran - you may decline; licences complete; relatives at the employer; years
> for one skill; background check; relocation). Nothing is filled in for you.
>
> Separately, yes or no to each: (1) keep SmartRecruiters' system-wide set-out rule (104 postings)?
> (2) review up to 97 Workday applications in your Workday candidate home? (3) one controlled UKG
> account test? (4) turn on the emailed-code wait (VCODE_STRICT)? (5) ever send follow-ups after
> silence, or build an introduction sender? (6) the ChatGPT partner trial or your own model key?
> (7) members whose stored cap is exactly 50 (the old default): raise them to 300 under the equality
> rule, or leave them? (8) a role e-mail for SEC's contact line, or leave SEC out? (9) county counts across all approved
> people? (10) OpenStreetMap under its share-alike licence? (11) accept "NJ employers with evidence"
> as the coverage target in place of 1M records? Member 2's autopilot is member 2's own switch.
