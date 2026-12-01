# fin/run: Final Remediation, agent RUN (Operation Zero Blockers, agent 2)

Branch `fin/run` from main `ee6bd4f`. No migration. States kept apart: built, tested (isolated), on main,
proven in production. Nothing here is on main or proven in production until the coordinator merges it and
runs the report.

## Requirements and status

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Read-only report of every "programming defect" posting (system, masked note, attempts, last try) and every claimable posting with the claim's own verdict per lane | Runs as `audit.yml only=holds`; counts and employer-xxxxx tags only | built, tested (isolated) | `holdreport.mjs`; unit (hold report blocks); stubbed-fetch smoke run; commit 90b3374 "REPORT READY" |
| 2a | Oracle/iCIMS email step refused by the portal's own invisible check classed external, not a programming defect | `stuck.mjs waitingClass` and `apply.mjs originOf` | built, tested | `stoprecovery.mjs unseenCheckRefusal`; unit; an Oracle note with the notice box NOT ticked stays a defect (it may be ours) |
| 2a+ | One employer's identical stops tried over and over in one run | an unseen-check refusal, or a second error at one employer, stalls that employer for the run | built, tested (unit source check) | Oracle lane job in run 46659772891: 8 postings of employer-49a01, the same email-step refusal each (notice box ticked; an invisible recaptcha/hcaptcha field). `apply.mjs ERRORED_AT` -> `STALLED_COMPANIES` |
| 2a- | iCIMS email-step refusals quoting "Please Enable Cookies to Continue" | NOT classed external: the browser's cookies may be the cause | kept as a programming defect | other-lane job 142944954003 (run 46729012098): 6 iCIMS refusals, each quoting iCIMS's cookie message. Continuation: in a rehearsal, read whether the iCIMS frame (a third-party frame on the employer's site) keeps its cookies in Playwright's context; if not, that is the defect (never a bypass of a check) |
| 2b | "TypeError: fetch failed" uncaught in workday@0of3 | Network error does not crash the lane | already fixed on main (no code change) | job 142669941814 (run 46650967558): the throw is budget.mjs's breaker-open `DB_SUSPENDED`; all four runs (46622715523 … 46650967558) ran commits before 71f423b, which made it a "suspended" end (exit 75; the posting in hand goes back by the left-in-hand rule); unit "quiet: the database gone mid-run …" covers it |
| 2c | "Frame was detached" after framegone.mjs | framegone covers frame.$$ on every path | verified, no change | the three runs (46612072506, 46659772891, 46716940210) all ran commits before a2965ab (framegone); `FRAME_GONE` matches "frame.$$: Frame was detached"; both the thrown path and the filed-as-error path in `runOne` are covered for every adapter |
| 2d | Form-parsing stops where the record holds the answer | Fixed at the root with fixtures; never a guess | partly | see "Form-parsing stops" below |
| 2e | Pinpoint `application[process_information]` | classified by its words (owner rule 7) | built, tested | `formintel.mjs termsKind` (machine-named box read by the words beside it); `apply.mjs` terms rule; selftest-pinpoint /job5 (ticked, sent once) and /job6 (marketing, never ticked, nothing sent): `SELFTEST_ONLY=pinpoint` 4/4 |
| 3 | The 68 rule holds against actual settings | each rule maps to an owner setting; stale ones named | built (report section 4); code reading below | |
| A | 94 resting + 42 genuine human checks | rests count only challenges seen on opened postings; expire; false detections recovered | verified from code; report section 3 prints per employer rendered vs not | below |
| B | 12 UKG signed-in only | report only, owner decision | report section 5 | |
| E | Continuous blocker-resolution map | every stop classed with a recovery action | built | `stoprecovery.mjs`; report section 7 |

## Form-parsing stops (verify 46743168142)

| Stop shape | Side | State |
|---|---|---|
| "enter search query q" | page | already on main: `formintel.mjs notApplicationField` drops it (release B); the stored stop clears on the next visit (refixed.mjs requeue once per fix) |
| "how did you hear about us? search source" (5) | answer (AUD) / page | on main: answered from the posting's discovery source (int2/thru); unknown source stays the person's. Report section 6 prints each one's source word and discovery kind, which tells whether the 5 are unknown-source (correctly the person's) or a missed source word |
| "attaching the resume failed: outbound: not typed" | page | reclassified: held by outbound protection (this program), not missing candidate information. The refusal itself is the outbound safeguard (a file box in a frame off the posting's own sites) and is kept |
| "select input-n state", "country united states … public-site-address-country" | page | not changed: the label rules answer both from the record (`fieldValue` state / country), so the stop is the control's operation. Paylocity's country/state pick widgets are paylocity.mjs (release B); the generic drawn list is drawnpick.mjs (release B). Continuation: report section 6 gives system and last try; any dated after release B's publish needs a fixture of that control |
| "degree", "end date month/year end-date-month-n" | answer (AUD) + page | not changed: no rule maps a generic education block's end date to the record (`tailor.mjs structureResume` education `dates`); a month the record does not hold must stay the person's. Continuation: a Greenhouse education-block fixture (school/degree react-select, end-date-month-N select, end-date-year-N), then fill from `structureResume(...).education[N]` only where its dates name the month/year |
| "first name first_name", "middle name" | page | not changed: `fieldValue` answers first name from the record; middle name only from the record (`middleNameAnswer`, never guessed). Continuation: report section 6 shows which system; needs that form's shape |

## Rule holds (task 3), from the code

- "handed over at Submit" (Ashby, JazzHR, BambooHR): written by `apply.mjs` for systems named in
  `HANDOFF_SYSTEMS` (apply.yml, literal `"ashby,bamboohr,jazzhr"`, the owner's setting; `HOLD_SYSTEMS` the
  same). Lifted by removing the name; the applier then offers them again (`HANDED_BEFORE`).
- "system-wide" (SmartRecruiters, 2): the system rule runs only with `SYSTEM_WALLS=1` (apply.mjs 16817,
  16961), which no workflow sets (owner decision I6: off). So these 2 are **stale**, written before; the
  capability `hc2-rules` (humangate.mjs) offers rule set-outs written before 2 Dec 12:00 UTC once more. The
  report names them "stale: SYSTEM_WALLS is off".
- "employer-wide": offered once again while fewer than two challenges were seen in 14 days
  (ruleEvidenceOffers).

## Human checks (A), from the code

- Employer rest (apply.mjs ~16903): counts only `ruleheld.mjs isSeen` rows (a challenge seen on an opened
  posting; a rule's own set-out is never evidence), over a rolling three days of `updated_at`: the rest
  ends by itself when the third-newest sighting is three days old, and a send to the employer that day
  lifts it. The report prints, per resting employer, the sightings rendered (humangate holdClass) vs not,
  and when the rest ends.
- Tried and reverted: requiring `holdClass === "rendered"` in `isSeen`. The unit fixtures (and older
  production notes such as "human check: hcaptcha seen on the application page") are real sightings
  whose wording names no widget kind, so the change would drop real evidence. Decide on the report's
  "not shown rendered" count first.
- False detections: captcha rows with nothing rendered (holdClass "false"/"unknown") are offered once
  more by the `hc2` capability; UKG's script-only stops by `ukg-rendered`.

## Recovery map (E): stoprecovery.mjs

| Class | Stops | Action (existing path) |
|---|---|---|
| never resent | press on record, unconfirmed, interrupted, a check after the press, "page loaded" after Submit | held; the receipt is waited for |
| internal | error, no_form, registration failed, check with nothing rendered, resume refused by outbound protection | requeued once after a code change (refixed.mjs RETRYABLE_PARKED, keyed on the applier's commit: one retry per fix); transient frame/DB: requeued once at once (framegone.mjs, left-in-hand) |
| wait | emailed code, model allowance, "try again later", portal sign-in, rule set-outs with evidence | retried when the wait ends (30 min, 6 h, rest expiry, probe after 7 days) |
| external | a challenge rendered on the posting; the portal's own unseen check refusing its first step; employer refused | handed to the person; never re-attempted unchanged |
| owner setting / decision | HANDOFF_SYSTEMS; signed-in-only boards (UKG_ACCOUNTS) | the owner's |
| person | a question nothing on file answers; an assessment; a job board's posting | the person's, once |

## Production request

`audit.yml`, ref main (after merging fin/run), input `only=holds`. Reads only: per person, the profile,
search settings, eligible postings (paged by id, at most 10 pages of 1,000) and today's sends; writes
nothing. A few minutes. The workflow holds itself while a production round runs.
