# asr-un: blocked application routes and execution safety (ASSURANCE, 3 Dec 2026)

Branch `asr/un` from main `dcf488b`. Production evidence: holds audit 47056797581 (owner, read-only, via
docs/OVERDRIVE-FINAL-REPORT.md §7) and the earlier logs named below. Counts only; employers never named.
No migration. No production workflow dispatched by this agent; rehearsal slots requested from the coordinator.

## 1. Why Ashby, BambooHR and JazzHR are handed over (git log -S, docs)

| System | Introduced | Evidence on record | What kind of block |
|---|---|---|---|
| Ashby | e0b5d294 (30 Nov, HOLD_SYSTEMS), 145259cb (HANDOFF_SYSTEMS) | apply runs 46344928532, 46350529657, 46424084263: 8 of 8 presses since 29 Nov answered by reCAPTCHA's picture challenge (`bframe`); 30-day record 3 tried, 1 sent, 0 confirmed. Every Ashby form seen (6 forms, run 46350529657) carried the same **invisible** reCAPTCHA: anchor at `size=invisible`, challenge frame preloaded unseen, `g-recaptcha-response-100000`. That includes the one that went through (docs/completion/eng.md 1f). | Google decides at the press, from the visitor (a GitHub runner). Nothing on the page says beforehand whether the challenge will come. |
| BambooHR | 95aa3403 (30 Nov) | 9 tried, 0 sent: 7 "pressed submit; the portal answered with a captcha challenge", 2 stopped on the person's answers | a challenge after the press |
| JazzHR | 95aa3403 | 3 of 3 stopped on a human check ("please verify.") after the press | a challenge after the press |

Why a whole-system hand-off rather than "press and see": a press that meets the challenge is held as *perhaps
sent* and never sent again, under the coordinator's rule in 145259cb. So each press that met it became an
application of unknown fate. That happened 9 times.

## 2. Supported execution pathways today

| Pathway | Ashby | BambooHR | JazzHR |
|---|---|---|---|
| Public posting API that **accepts applications** without an employer key | **None.** The public job-board API (`api.ashbyhq.com/posting-api/job-board/{org}`) is read-only. Submitting through the API (`applicationForm.submit`) needs the employer's API key. | **None.** The public careers list is read-only. Creating an applicant needs the employer's API key. | **None.** The applicant API needs the employer's key. |
| The employer's own hosted form, where it carries no check | built: HANDOFF_MODE=employer (below), measured per employer by rehearsal | same | same |
| The employer's own career site | held by OWN_SITE_HOLD in timed rounds until outbound protection is certified on the engine's pages (apply.yml). The rehearsal path is open. | same | same |
| The same vacancy on another ATS | alternativesFor (widened, §6) | same | same |
| An email-apply route offered by the posting | none of these three systems' hosted forms offers one. Discovery records an email route where a board gives it (DISC2's area). | same | same |

The public API column is stated from the vendors' public documentation; this session's network blocks those hosts
(proxy 403), so it was not re-probed live. DISC2 reports no licensed BambooHR or JazzHR adapter in any reviewed repository.

## 3. Per-employer execution (built, wired, default on in apply.yml; owner switch)

`empwall.mjs` plus small hooks in apply.mjs (`heldSystem`, the hand-off block, `beforeFinalSubmit`), peek.mjs and apply.yml.

- **HANDOFF_MODE=employer.**
  - A posting of a system in HANDOFF_SYSTEMS is opened and filled as any other.
  - At the Submit gate, after the read-back, outbound protection and the shown-check stop, and before begin_submit, every page of the application is read for check markers: frames, scripts and answer fields of reCAPTCHA, hCaptcha, Turnstile, DataDome, PerimeterX, Arkose, GeeTest and similar.
  - **No marker of any kind:** Submit is pressed under every existing guard.
  - **Any marker, seen or invisible, or the page unreadable:** Submit is not pressed. The posting goes to the person (`captcha`, note "<System>: handed to you at Submit. This employer's own form … nothing was sent"). That employer's queued postings then go over unopened.
- **Offered again:** postings handed over unopened by the whole-system rule are re-queued at employers not known to wall. None was ever opened. The write repeats the never-pressed conditions.
- **Tripwire:** a check met after a press (`captcha` with `submitted_at`) at a handed-over system since HANDOFF_EMPLOYER_SINCE returns that system to the whole-system hand-off. The cause would be a check that loads only at the press.
- **Bound:** at most HANDOFF_EMPLOYER_MAX (5) presses per system per lane run. Beyond that the posting is held at the button and returned to the queue unchanged (attempts given back).
- **Rehearsal** (hand-started, submit off): HOLD_SYSTEMS is empty, so these systems are opened. At the dry-run stop each form is measured: `rehearsal measure: <sys> employer-xxxxx human checks on its own form at Submit: none | invisible … | shown …`. Nothing is pressed, as for every rehearsal.
- **Owner's switch back** (apply.yml, the applier step; the peek step mirrors it): `HANDOFF_MODE: "system"`. That restores exactly today's whole-system hand-off. Engine default with the variable unset: "system".

Can it lower sending? No: it only opens postings that are held today. It cannot resend: nothing it hands over was pressed, and begin_submit, submitgate, send_hold, STOP and the cap are unchanged after it.

Baseline → after:

| Test | Before | After |
|---|---|---|
| Ashby selftest (local) | 7 of 7 | 9 of 9 |
| Clean Ashby form in employer mode | — | pressed once, sent |
| Same form with invisible reCAPTCHA | — | not pressed, `captcha` "handed to you at Submit", database gate asked 0 times |

REFIXED: `ashby per employer` and `empwall.mjs` are registered as `none`: the postings come back through the applier's own re-offer, not a retry.

### Shares (before the rehearsals)

| | Ashby | BambooHR | JazzHR |
|---|---|---|---|
| forms seen with no check marker | 0 of 6 forms seen (0%, 95% CI 0-39%; "too few to tell" per employer) | not measured | not measured |
| presses answered by a challenge | 8 of 8 | 7 of 7 that reached the press | 3 of 3 |

Of the 253 genuine (a) (owner's record):

| Share | Count | Where it stands |
|---|---|---|
| ApplyNow's own setting (ii) | 180 (71%): Ashby 158, JazzHR 18, BambooHR 4 | judged per employer under this change. The executable share is unknown until R1-R3; the prior record suggests close to 0 for Ashby. |
| External restriction rendered on the employer's own page or account (i) | 73 (29%): SmartRecruiters 35, Workday 4, and others | never got round |
| Further legitimate integration (iii) | the member's 34 ADP (separate record) | ADP's own sign-in/registration with the member's own account is not built (pageshape.mjs ADP_SIGNIN_NOTE). Reclassified from (i) to (iii). |

Owner option, not built: "press and let reCAPTCHA decide". A press is what any visitor does; it bypasses nothing. A challenge would then stop the attempt. The application would be counted not sent only when leftafter.mjs shows no request carrying it left the browser. That would recover about 1 in 9 Ashby presses on the record (11%, 95% CI 2-44%). It reverses the coordinator's 145259cb rule (a check after a press = perhaps sent), so it is the owner's and the coordinator's decision.

## 4. Blocks by whose they are (owner, 3 Dec)

Built: `blockclass.mjs ownerClass/ownerAudit`, printed by the holds audit (audit.yml only=holds runs blockclass.mjs).
"Other" blocks are counted by fixed note families (`otherFamily`), never by their words.

| Class | From the owner's record (47056797581, mapped) | Notes |
|---|---|---|
| (i) external restriction rendered on that employer's page | 73 parked | needs S1 to confirm per row |
| (ii) ApplyNow's own configuration | 180 parked + 1,480 queued Ashby (held by name) + 159 queued own-site/unknown (OWN_SITE_HOLD) | employer mode addresses the Ashby/JazzHR/BambooHR part; OWN_SITE_HOLD waits on outbound certification |
| (iii) incomplete integration | technical 30 + session 3 + other 35 (until classified) + member ADP 34 | b/c/d are offered again, bounded (THRU's requeueRecoverable) |
| (iv) overly conservative | form failure filed as a check 12 + SmartRecruiters resting 102 (queued; 7 employers) | THRU T4 dates the rest by the event log; S1 shows whether the 102 come free |
| person / pressed | 605 / 60 | person: answers (QZERO); pressed: never resent |

## 5. STOP / START audit

| Moment STOP is recorded | What happens (code) | Isolated proof |
|---|---|---|
| between claims (mid-round) | the claim loop re-reads `profile.autopilot` before every claim; what is in hand finishes and nothing more is taken (apply.mjs, "Autopilot was switched off during this round") | e2e `start-stop` |
| mid-form, before Submit | `begin_submit` re-reads the switch under the person's lock: held, not pressed, back to the queue (`prevented by STOP`). The per-employer gate sits before it and only withholds. | e2e `stop-at-submit` |
| after Submit, before confirmation | the press is written (`submitted_at`) before it is made; with no confirmation the posting is `unconfirmed` (send_hold uncertain) and never offered again | e2e `uncertain-after-submit`, `killed-mid-submit`, `signal-at-submit` |
| cap reached at Submit | `begin_submit` cap verdict: not pressed | e2e `cap-at-submit` |

e2e 47091091608 on 81bfe192 (with migrations, size 2, the six scenarios above): see the hand-back. No gap was found in
the code read. The new gate adds no press path, and its held outcome returns the posting unpressed.

## 6. Same-vacancy alternatives

alternativesFor found 1 of 253 because it needs the exact key: role, employer and place. Widened (`looseMatch`),
used only where the exact key finds nothing:
- same role key (two words or more);
- same employer, by name or by its hosted board's slug (`boardSlug`: Ashby, Greenhouse, Lever, SmartRecruiters, Workable, Jobvite paths; BambooHR, JazzHR applytojob, Breezy, Recruitee, Teamtailor and Pinpoint subdomains), spaces ignored;
- the place equal, or unsaid / remote / "United States" on one side.

A route is taken only when exactly one such posting is open. Two candidates, or a different town on both sides, are
taken as none. A sent one still ends it (no second application). Unit-tested. Production effect: the holds audit
prints it (S1). Expected to stay small: discovery already merges the same vacancy into one row.

## 7. Production slot requests

- R1-R3 (rehearsals, after asr/un is on main): apply.yml ref=main, submit=false, quick=true.
  - R1: ats=ashby, max_jobs=12.
  - R2: ats=bamboohr, max_jobs=6.
  - R3: ats=jazzhr, max_jobs=6.
  - About 10-15 min each. Writes only rehearsal claim/requeue marks. Read the `rehearsal measure:` lines.
- S1 (read-only): audit.yml ref=main only=holds. About 20 min, writes nothing. Read `blocked applications by whose they are …`, `… not classified ("other") …` and the `genuine (a) …` line.
- The next timed round (nothing to dispatch). Read from the ashby lane:
  - `handed-over systems judged per employer …`;
  - `<sys> per employer (employer-xxxxx): pressed|not pressed …`;
  - `handed over unopened by the whole-system rule, offered again …`.

## 8. Open, with continuation

- The executable share per employer is unknown until R1-R3 run. If R1 shows every Ashby form with an invisible reCAPTCHA, the owner can either keep employer mode (one fill per employer, then the hand-off) or switch back with `HANDOFF_MODE: "system"` to save runner time.
- DISC2 relay: Ashby stores answers server-side (ApiSetFormValue), and overlapping saves can drop each other. A press on a clean form could then be refused for a "missing" field (formRefused: can be put right, not resent). Not built here. It does not explain the 158 + 11: the 158 were never opened, and the 11 met reCAPTCHA after the press.
- ADP (member 34): ADP's own sign-in with the member's account is an integration to build (iii), off by design today.
- The 35 "other": classified by family once S1 runs; fixes follow from the families.
