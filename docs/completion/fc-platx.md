# Platform expansion and employer-history enrichment (fc/platx) — completion tracker

Branch `fc/platx` from fc/int 619b09d, with `origin/fc/plat` (agent P: ADP
pacing, Paylocity's own-address block) merged in, then fc/int d469595 merged
again. Status words: implemented / tested (synthetic) / rehearsed in
production / research / not done. Production evidence is public Actions logs,
counts only, employers as employer-xxxxx, no street address anywhere.

Runs (all dispatched on fc/platx, read-only or `submit=false`):

| Run | Workflow | What |
|---|---|---|
| 46548678006 | icims.yml (`apply=false`, no iCIMS host) | platxprobe part 1: systems counted from the catalogue; ADP myjobs requests by shape; iCIMS in a browser |
| 46549485028 | icims.yml | platxprobe part 2: ADP myjobs list asked again for its next page; iCIMS by plain request; Dayforce/Avature/Cornerstone by shape |
| 46551702681 | icims.yml | platxprobe part 3: an ADP myjobs posting's page by its reqId; Dayforce's page data |
| 46552272806 | icims.yml | adpmyjobs.mjs in production, report only (and platxprobe part 3 again) |
| 46551627621 | apply.yml `ats=paylocity max_jobs=3 submit=false quick=true` | Paylocity rehearsal 1 (enrichment on; showed production's work-history ids) |
| 46553066423 | apply.yml, same inputs | Paylocity rehearsal 2, with production's work-history ids recognised |

## Hiring systems in the catalogue (production, 1 Dec 00:52 UTC)

978 employers carry a resolver note "runs on X" (company_candidates.note;
platxprobe, run 46548678006, counts only): successfactors 157, icims 142,
adp 131, oracle 129, ukg 77, paylocity 37, eightfold 31, taleo 31, dayforce 30,
applitrack 20, paycom 19, avature 14, cornerstone 14, radancy 12, jobvite 12,
bamboohr 11, jibe 11, brassring 11, jazzhr 11, neogov 9, phenom 7, isolved 7,
paradox 6, teamtailor 6, pinpoint 5, rippling 5, usajobs 4, paycor 3,
applicantpro 3, recruitee 3, breezy 3, and 13 systems at 1–2 each. ADP myjobs
addresses in notes: 25.

## Per system: four stages, kept apart

Recognition is never counted as an application adapter. "Production" means a
public run on real sites; "synthetic" means selftest/unit only.

| System | Employers | 1 Recognition | 2 Vacancy extraction | 3 Application compatibility | 4 Submission success |
|---|---|---|---|---|---|
| Paylocity | 37 | yes (production) | yes: boards.mjs, 23 of 23 boards, 290 postings (production, P) | visitor form without account (production probe, P); home address block fixed (production rehearsal 46543365658, P); previous employers' address blocks: typed only from confirmed/resolved data (synthetic, 5 selftests); rehearsals 46551627621 and 46553066423: see below | none in production (0 sent; rehearsals never press Submit); synthetic: 4 forms sent |
| ADP Workforce Now | ~106 of 131 | yes | yes: adp.mjs, 83 read / 0 refused (production, P) | ends at ADP's sign-in or an emailed code that never arrives (production, P): the person's | 0 |
| ADP myjobs | 25 | yes | **new: adpmyjobs.mjs** — the page's own list request (`job-requisitions/apply-custom-filters`, no cookie) asked again by `$skip`: next page answered (production research, 46549485028); a posting's page by its reqId draws the posting (46551702681); reader in production (46552272806, report only): 25 employers, 22 sites, lists seen on 18 (4 pages made no list request), 117 further pages asked, **1,256 postings read**, 89 wanted by title, 59 fresh, 36 fresh and in reach; 0 saved | a posting's page shows "Sign in" and "Apply"; the site has one-time-code sign-in on (`isOtpLoginEnabled`). Apply not pressed: application path not verified; treated as the person's (ADP sign-in) | 0; postings are reported, not queued (ADP_MYJOBS_SAVE=1 to queue) |
| UKG | 77 | yes | yes: ukg.mjs, 54 boards read (production, P) | a signed-in board only (production, P): the person's | 0 |
| iCIMS | 142 | yes | portal search pages: **not readable from a runner** — 3 of 3 in a browser and 6 of 6 plain requests (sitemap, search, intro) answered 405 "confirm you are human" (production research, 46548678006/46549485028). Postings still arrive from employers' own JobPosting pages (44 found, COVERAGE.md) | existing `icimsDoor` email step (synthetic 1 sent; production 6 tried, 0 sent); no guest apply reachable without passing the human check: not built | 0 in production |
| Dayforce | 30 | yes | research: the site is a Next.js page (550 KB) with page data; no JobPosting, no list found in it by shape (46551702681). Not built | not looked at | 0 |
| Paycom | 19 | yes | no "way in" address in the notes to probe. Not built | not looked at | 0 |
| Avature / Cornerstone | 14 / 14 | yes | Avature: careers page with 45 posting links by plain request (research); Cornerstone: script-drawn shell. Not built | not looked at | 0 |
| SuccessFactors / Oracle / Eightfold | 157 / 129 / 31 | yes | yes (existing readers) | existing (tier 3) | production numbers in COVERAGE.md; no change here |

## Employer-history enrichment (Part 5)

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | The person's work history, as they gave it (settings roles with location, resume roles), nothing added | implemented, tested (synthetic) | `employerhistory.mjs rolesFrom`; unit |
| 2 | The employer's published addresses: the employer's own site (home/contact/contact-us/locations/about, robots.txt kept to), schema.org JSON-LD Organization/LocalBusiness/Place → PostalAddress, full US street addresses only (PO box, foreign, non-street lines, broken JSON dropped); site from the catalogue, never a hiring system's host | implemented, tested (synthetic) | `addressesFromHtml`, `findPublished`, apply.mjs `employerSite`/`employerPage`; unit |
| 2b | Overture places (CDLA-Permissive) read at runtime on the runner as a second source | not done | owner decision below |
| 3 | Exact branch only when the person's own town settles it (one published location in that town) → `resolved` | implemented, tested (synthetic) | `resolveBranch`; unit; selftest "exact branch … is typed" PASS |
| 4 | Otherwise asked once, the candidate locations offered (review item like listReview's) | implemented, tested (synthetic) | `rowFor`/`reviewItem`; selftest "ambiguous branch … never typed … waits with the reason" PASS; server functions + vitest |
| 5 | Saved privately per person (RLS own rows, active members, cascades from auth.users) and reused | implemented (migration written, not applied) | `supabase/migrations/20261203100000_employer_addresses.sql` |
| 5a | Feature detection: table missing → every previous-employer address stays the person's | implemented, tested (synthetic) | selftest "address table not there yet" PASS; rehearsals 46551627621, 46553066423 (logged "the private address table is not there yet") |
| 5b | Paylocity work-history address blocks filled only from confirmed/resolved rows; never the home address; never a guess; Country left as drawn; State chosen only by its exact line | implemented, tested (synthetic), rehearsed in production (see below) | paylocity.mjs `historyBlockOf`/`addressKind`/`fillBox`, apply.mjs hook; selftests 5 of 5 PASS |
| 5c | Workday, Oracle, SuccessFactors, iCIMS work-history address fields | not done: no production form of theirs seen asking it; `addressFor` is the shared lookup a hook there would call | — |
| 6 | Stop note names the reason ("A previous employer's street address is the person's to confirm (employer-xxxxx: …)") | implemented, tested (synthetic) | selftest asked/guess cases check the note |
| 7 | Review UI server functions `getEmployerAddresses`, `answerEmployerAddress` | implemented, tested (vitest 7/7) | `src/lib/employer-addresses.functions.ts`, `employeraddresses.server.ts`, `.test.ts` |

What may be typed: a row the person confirmed (an offered location chosen, or
their own address typed and checked for shape) or a row resolved from their
own town. Never an asked or declined row, never an employer their history
does not name, never the home address, never a town other than theirs; with
two confirmed branches of one employer, only the one the form's own block
names.

### Rehearsal (production, `submit=false`)

**Rehearsal 1 — 46551627621 (043a996's parent, 01:13–01:21 UTC).** 3 Paylocity
postings tried, 0 sent (rehearsal: Submit never pressed), 3 needs_help/incomplete
(employer-9c1da, employer-d7233 and one more). Each stopped on exactly 2 kinds of
required item left: the work-history entries' **Address Line 1** and **State**
(P's run 46543365658 stopped on 6 work-history address items; the home block now
fills: Address Line 1 typed and kept, State already chosen, Country left as
drawn). Filled 29, 55 and 58 fields.

What it showed (ids with digits as #, logged by this branch): production's
work-history address boxes are `public-candidate-work-history-address-#-{country,
address-#, city, county, us-state, zip}`, plus education address blocks; the
home block's city/zip/line 2 are `public-site-address-*`. None of them sat beside
an employer box my first reader recognised, so **the general filler handled them
and tried to type the person's home street (an 18-letter answer) and home state
(10 letters) into previous employers' blocks**; both were refused by the widgets,
and its City/Zip boxes may have taken the home city/zip. Nothing was sent, but
that is the guess the owner forbids. Fixed in 043a996: every
`public-candidate-work-history-address-<n>-*` box is a previous employer's block
(the employer read from the same entry's employer box), filled only from a
confirmed or resolved address; education/reference address boxes are never
given the home address; the selftest fixture now uses production's ids.
The private table is not applied in production, so the rehearsal logged
"the private address table is not there yet" and enrichment did not run.

**Rehearsal 2 — 46553066423 (043a996, 01:24–01:28 UTC).** verdict: "0 sent of 2
tried (a rehearsal: nothing is ever sent)", both needs_help/incomplete
(employer-9c1da, two postings). Every work-history entry was recognised by
production's ids, with its employer read from the same entry
(`workHistory.companyName.#`; the entry's other boxes: position,
responsibilities, start/end date, reason for leaving, currently working here).
The private table is not applied, so the engine fell back as designed:
**39 previous-employer address boxes left for the person, 0 typed, 0 attempts
to type the home address** (rehearsal 1 had them), Country left as the page drew
it, education address boxes left as they were. Stop note, as the person and
the review read it: "A previous employer's street address is the person's to
confirm (employer-3e364: no confirmed address on file yet; employer-f96cf: no
confirmed address on file yet). Filled 9 fields, but 12 required items are
still empty …" (the other: 8 filled, 10 empty). The required items left are
exactly the work-history entries' Address Line 1, City, State and Zip.

Filled from confirmed data in production: nothing yet (no confirmed address
exists until the migration is applied and the person answers). Synthetic:
the confirmed and the exactly-resolved address are typed into production's
id shape and the application is sent once (selftests).

What waits for the person: each previous employer's street address (their
history holds 4 roles; the form asked 3 entries), one confirmation each, after
which every Paylocity application reuses it. The County box (seen on 2 of the
entries) is named as an address box in 76c2239, after this rehearsal; here it
was already left empty for the person.

## Migration

`supabase/migrations/20261203100000_employer_addresses.sql` — one table,
additive and idempotent (`create table if not exists`, policies dropped and
re-created), `set lock_timeout`. `user_id` defaults to `public.app_uid()` and
references `auth.users` on delete cascade (the member purge removes the login,
so the rows go with it). RLS: select/insert/update/delete own rows only and
`public.is_active_member()`. Revoked from public and anon; granted to
authenticated and service_role. No functions, no EXECUTE, no temp tables.
Checks: state codes, ZIP shape, a typed row (`resolved`/`confirmed`) must have
street, city and state; `options` an array; unique (user, employer, town).

## Lovable prompt (review/confirmation UI)

Paste into Lovable as one message:

```text
Add an "Employer addresses" card to the Questions page (src/routes/_authenticated/review.tsx), below the existing <ReviewCard mode="questions" />. Put the card in a new component, src/components/mission-control/employer-addresses-card.tsx. Do not change any file in src/lib.

Data (server functions that already exist; import them, do not rewrite them):
- import { getEmployerAddresses, answerEmployerAddress } from "@/lib/employer-addresses.functions";
- getEmployerAddresses() returns { available: boolean, waiting: number, items: Array<{ id: string, employer: string, role_title: string | null, role_city: string | null, role_state: string | null, status: "asked" | "resolved" | "confirmed" | "declined", reason: string | null, options: Array<{ id: string, street: string, city: string, state: string, zip: string, source: string }>, current: { street: string, street2: string | null, city: string, state: string, zip: string | null, source: string | null } | null }> }.
- answerEmployerAddress({ data: { id, choose: optionId } }) or ({ data: { id, own: { street, street2, city, state, zip } } }) or ({ data: { id, decline: true } }) returns { ok: boolean, error?: string }.
Load with TanStack Query (queryKey ["employer-addresses"]); after a successful answer, invalidate that key. Show the returned error text inline under the item when ok is false.

What the card shows:
- Title "Employer addresses". One line under it: "Some applications ask for each previous employer's street address. ApplyNow only types an address you confirm here, or the employer's only published location in the town your history names. Nothing is guessed."
- If available is false: show "This turns on once the owner enables employer addresses." and nothing else.
- If items is empty: "Nothing to confirm yet. Employers from your work history appear here when an application asks for their address."
- If waiting > 0, a small badge "N waiting" next to the title.
- One row per item, waiting ("asked") ones first, as the server already orders them. Row header: employer name, then role_title and "role_city, role_state" in muted text when present.
  - status "asked": show reason in muted text. Show options as a radio list, each line "street, city, state zip" with a small muted tag "from the employer's website" when source is "employer_site" or "public business record" when source is "business_record". Below the options, an "Enter it myself" choice that reveals five inputs: Street (required), Suite/unit (optional), City (required), State (2-letter select of US states, required), ZIP (required, 5 digits). Buttons: "Confirm" (disabled until a choice is made or the own-address fields are filled) and a quiet text button "Don't give an address" (sends decline). If there are no options, show only the own-address inputs and the two buttons.
  - status "resolved": show the current address with the muted note "Found on the employer's website for the town in your history." and two buttons: "Looks right" (sends own with the same values, so it becomes confirmed) and "Change" (reveals the own-address inputs prefilled).
  - status "confirmed": show the current address with a check icon and "Confirmed"; a "Change" text button reveals the prefilled own-address inputs.
  - status "declined": muted "You chose not to give one; applications that require it wait for you." with a "Give an address" text button revealing the inputs and options.
- Never prefill a street from anything except the item's own options or current address. Never auto-select an option.
- Accessible: radio group with a legend naming the employer, labels on every input, buttons with clear text, works on a phone (stack inputs vertically under 640px). Use the existing card, button, input, radio-group and badge components from src/components/ui, matching the look of ReviewCard.
```

## Tests (local, this branch)

- `node unit.mjs`: all 855 passed (fc/int d469595 alone: 843; + P's fc/plat checks; + 12 here: employer history ×9, paylocity address kinds, platxprobe, adpmyjobs).
- `APPLY_SELFTEST=1 SELFTEST_ONLY="paylocity: "`: 10 of 10 PASS (P's 5 unchanged; new: confirmed typed; exact branch typed; ambiguous asked and never typed; never a guess; table not there yet).
- vitest `src/lib/employeraddresses.test.ts`: 7 of 7.
- eslint: engine config clean on every touched .mjs; app config clean on the three new `src/lib` files; `tsc --noEmit` reports nothing in them.
- `node coverage.mjs write`: Paylocity row now selftest 4 sent, 5 ending with the person.

## Owner decisions

1. Apply the migration `20261203100000_employer_addresses.sql`. Until then every previous employer's address on Paylocity stays the person's and those postings wait.
2. Whether an address `resolved` from the person's own town (one published location there) may be typed without the person's tap, as built, or should also wait for a one-time confirmation.
3. Whether to add Overture places (read at runtime on the runner) as a second public source for employers whose own site publishes no schema.org address.
4. Whether to queue ADP myjobs postings (`ADP_MYJOBS_SAVE=1`): they are read, but the application is ADP's sign-in, which stays the person's.
5. iCIMS portal search pages answer every runner with a human check; no iCIMS board reader is possible within the rules. Postings keep coming from employers' own JobPosting pages.
