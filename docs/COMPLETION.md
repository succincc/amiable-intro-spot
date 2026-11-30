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
| 1b | Outbound data protection on every application path | Engine on 21+ hostile pages: 0 typed values off-chain, 0 ungated presses; 38/38 fixtures still pass | sec | in progress |
| 1c | Evidence about past transmissions | What can and cannot be known, from counts | sec | in progress |
| 1d | Playwright to a patched version (≥ 1.55.1) | Workflows, cache keys, self-test proof key; fixtures pass | sec | in progress |
| 1e | Database, application, dependency security checks | Zero unresolved critical findings | sec + coordinator | in progress |
| 2 | Application engine: Ashby 6, own-site 2, sign-in stops, tier-2 systems | Each stop fixed with a fixture or documented with the exact restriction; parked postings re-offered | eng | in progress |
| 3 | Universal agent: real forms, benchmark, bounded trial | Reader fills a real form in a rehearsal; 1-posting sent trial only after the owner-visible note checks out | uni + coordinator | in progress |
| 4 | Answer intelligence: questionnaire as last resort | 68 blocked postings measured; recovered postings requeued; 0 wrong in the answer corpus; CANDIDATE_INTEL on after regression | ans + coordinator | in progress |
| 5 | Discovery that finds additional eligible postings | Additional eligible counted in production report rounds | disc | in progress |
| 6 | Job boards: maximum supported functionality | Supported integrations or exact restrictions documented; strongest alternative built | disc | in progress |
| 7 | Free AI efficiency | Model calls per attempt measured; works with every free provider spent | ans + uni | in progress |
| 8 | Assessments | The 15 invitations re-read; deadlines, links, completion | comms | in progress |
| 9 | Communication, scheduling, voice; urgent notices on | Notices accurate and deduplicated on recorded rows before the switch migration | comms | in progress |
| 10 | Extension-free, zero cost, 30 users | Free-tier headroom stated from production numbers | comms + coordinator | in progress |
| 11 | Lovable UI overhaul | Lovable's Part 2/3 commits pass wiring and schema checks; live build matches main | coordinator | Part 2/3 committed by Lovable (edecfc5): ui wiring 0 dangling, schema 0 behind, 773 app tests pass; live check pending |
| 12 | Final certification | 14 scenarios, 2/5/10/20/30 people, security, isolation, sync | coordinator | open |
