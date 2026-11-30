# Completion tracker: Operation Overdrive (30 Nov 2026, deadline 3:00 PM ET)

One row per remaining task. Status words: **open**, **in progress**,
**implemented** (code written), **tested (synthetic)**, **live** (on main and
running in production), **verified (production)** (production evidence
read), **blocked** (with the evidence). Each workstream keeps its own detailed
tracker in `docs/completion/<name>.md` on its branch; this file is the
coordinator's summary and is updated at each integration.

Main at the start: `d677e18` (certified ApplyNow 2.0, the security
correction, LOVABLE-3.0 Part 1 migrations applied and mirrored, and
Lovable's Part 2 and Part 3 interface commits).

| # | Task | Acceptance | Owner | Status |
|---|---|---|---|---|
| 1a | Contain outbound exposure of the engine's own pages | No production round opens a page the engine cannot protect | coordinator | **live** 30 Nov ~8:10 AM ET: own-site and unknown-system postings held (apply.mjs `OWN_SITE_HOLD`, set in apply.yml); known hiring systems go on |
| 1a' | Stop creating uncertain Ashby sends | No Ashby posting pressed while its form answers Submit with a picture challenge | coordinator | **live** ~8:40 AM ET: `HOLD_SYSTEMS=ashby` (production evidence: run 46424084263, "the portal answered with a captcha challenge" after the press; uncertain sends 29 → 37 overnight, 9 of them Ashby) |
| 1a'' | Own-site hold verified | The hold leaves own-site postings queued in a real round | coordinator | **verified (production)**: 8 AM ET round, lane none: "held, not opened: 2" |
| 1b | Outbound data protection on every application path | Engine on hostile pages: 0 typed values off-chain, 0 ungated presses; fixtures still pass | sec | **tested (synthetic)**: outbound.mjs on every lane of applyToJob and booklink; engine on 26 hostile pages: off-site requests 51 → 2 (both carry nothing), carrying typed values 29 → 0; one page built so its send button is indistinguishable from "next" still gets one press, now filed unconfirmed; outboundtest 10/10 incl. presigned S3 and employer 302. Production: not yet run (hold lifted for hand-started rehearsals only) |
| 1b' | The extension's own autopilot loop | No path fills a form outside the protection | coordinator | **implemented**: extension 1.4.3 no longer applies on its own (it sent nothing in 7 days); by-hand helper unchanged (extension-test 3/3) |
| 1c | Evidence about past transmissions | What can and cannot be known | sec | **done**: public logs exist from 29 Nov 14:00 UTC (cleanup deletes older runs); the passive counter saw 19 of 19 own-site postings send a body to another site (13 on one third-party careers site); what those bodies carried was never recorded and cannot be known. 30 days: 14 own-site postings opened for the owner (2 applied), 0 for the other member; no lane had outbound control before 30 Nov |
| 1d | Playwright to a patched version | ≥ 1.55.1 everywhere | sec | **implemented**: 1.63.0 in all 13 installs, cache and proof keys; 1.49.0's high advisory gone |
| 1e | Security checks | Zero unresolved critical findings | sec + coordinator | dbsec ok; bun audit 2 moderate (build tooling only); secret scan of the diff clean; no new migration this sprint |
| 2 | Application engine | Stops fixed with fixtures or documented | eng | **tested (synthetic)**, 47/47 fixtures: Ashby resume field, yes/no buttons and success box; job-board sign-up pages recognised before typing; iCIMS email step; challenge-after-press counted as the portal's check. Ashby answers Submit with reCAPTCHA for this browser (8 of 8 presses): held and handed to the person unopened. SmartRecruiters (DataDome), BambooHR/JazzHR/Lever (check at Submit), UKG (accounts do not persist): real checks, never got round |
| 3 | Universal agent | Reader fills a real form in a rehearsal | uni + coordinator | **tested (synthetic)**: reader 15/15 vs engine 9/15 on 15 system-shaped forms (3 held out: reader 3/3); 22 hostile pages held. Production: no real form reached yet (the 2 eligible postings were behind the own-site hold) |
| 4 | Answer intelligence | Blocked postings measured; 0 wrong | ans + coordinator | **tested (synthetic)**, optioneval 358/358, 0 wrong; production measurement: of 75 postings parked on questions, 0 answerable now, up to 10 after the owner's one-time statements; 73 → 62 items for the person; 48 stops recorded only as Workday's truncated first words |
| 5 | Discovery | Additional eligible counted | disc | **production**: 4 report rounds: owner 47 read, 5 eligible, 3 additional eligible; other member 0. Productive sites re-read every 2–12 h; discovery every 2 h |
| 6 | Job boards | Supported functionality stated | disc + eng | Submitting on LinkedIn/Indeed/ZipRecruiter/Monster/Glassdoor: no supported way; ZipRecruiter's read-only search off (runners refused); USAJOBS needs the owner's free key |
| 7 | Free AI efficiency | Measured | ans + uni | Written answers have a template fallback when every free model is spent; reader 0 model calls on 15 forms; Workday 16.5 model calls per application sent (unchanged) |
| 8 | Assessments | The 15 re-read | comms | **done**: no deadline is stated in any stored invitation (13 open); backfill fills empty links/deadlines from the person's own mail as they arrive |
| 9 | Communication, notices | Notices accurate before switch-on | comms | **fixed**: the recording pass had written 0 rows since 04:40 (one refused row blocked the batch); switch-on migration held until ~24 h of recorded rows pass noticecheck.mjs. Voice reworked (15 transcripts), scheduling and correspondence rules tested end to end |
| 10 | Extension-free, zero cost, 30 users | Headroom stated | comms | DB 97 of 500 MB; egress estimates per person; public repo: Actions minutes free, 20 concurrent jobs the real limit |
| 11 | Lovable UI | Live matches main; wiring sound | coordinator | **verified (production)**: live release marker = main ("published"), extension 1.4.2 served; ui wiring 0 dangling, schema 0 behind |
| 12 | Final certification | Scenarios, sizes, security, sync | coordinator | in progress on ov/integrate 564318c |
