# fc-universal: root-cause intelligence and universal employer discovery (agent U)

Branch `fc/universal` from fc/int 619b09d. Operation Limitless Coverage, parts 1, 2 and 9. New files only: `employerintel.mjs`, `ats-apis/endpoints.mjs`, `rootcause.mjs`, `.github/workflows/universal.yml` (+ `.github/universal-run.txt`, the run marker), migration `20261202151500_employer_rootcause.sql`, one block at the end of `unit.mjs`, this file. No other agent's file is changed; the resolver hook W should add is below.

Status words: **implemented** (code on the branch), **tested (synthetic)** (unit.mjs, fixtures, no network), **run on GitHub (report only)** (a run on fc/universal against production rows, nothing written), **not** (not done).

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 | Root-cause intelligence per failed employer (`rootcause.mjs`) | implemented; tested (synthetic); run on GitHub (report only) | universal run 46555657584 (fc/universal b37b69f, 01:44-02:16 UTC, report only): all 352 failed employers of resolver run 46538551295 classified, 0 left unexplained (2 inconclusive: per-employer budget). Evidence per employer: DNS (careers host and its registrable domain), TLS/timeout/connect by error code, HTTP status, Retry-After, bot-wall vendor by signature (Cloudflare, Imperva, Akamai, PerimeterX, DataDome, Sucuri, AWS WAF), robots.txt, parked/for-sale page, redirect to another company's domain, whether the page names the employer, careers page found (and how: link, path, sitemap, archive), script-drawn page, JSON-LD JobPosting count and newest date, RSS/Atom job feed, supported system misclassified, unsupported system recognised, board confirmed empty, "no openings" stated, sign-in wall, alternative sources (archive careers address, sitemap careers address, a hiring system by name). Per employer: exact stage, class, confidence, recovery methods, next action. Public log: counts and employer-xxxxx only |
| 1b | Private per-employer detail | implemented; tested (synthetic); not written (column not yet applied) | `company_candidates.rootcause jsonb` + `rootcause_at`, migration 20261202151500 (additive, idempotent, no function, no dynamic SQL, size-checked). `rootcause.mjs` feature-detects the column and writes only with `ROOTCAUSE_WRITE=1`; statuses and notes are never touched. Writes go through the existing `catalogue_owner` policy (owner only); reads through `catalogue_read` (active members), like the rest of the row. No page text is kept |
| 2 | Universal employer intelligence (`discoverEmployer`) | implemented; tested (synthetic); run on GitHub (report only) | layers below; `resolverSeen()` hands a result to the resolver in its own shape |
| 2b | Licence, access, security, accuracy of the references | done | table below; endpoint knowledge re-implemented with attribution, no code vendored |
| 3 | Acceptance (part 9): the same employers again, cheap pass + discoverEmployer, no statuses written | run on GitHub (report only) | universal run 46555657584: 5 resolved (board verified against its own list), 56 openings on 5 new boards, 5 postings for an approved person; numbers below |
| 4 | Tests | tested (synthetic) | `node unit.mjs`: all pass (853 on this branch, 822 before; the new block adds 31 checks: every layer's parser on fixtures, the polite client, the walk with a fake web, ownership, classification, the hand-over shape, no names in public lines, the migration's shape). Lint: `eslint --no-config-lookup -c eslint.engine.config.mjs "*.mjs"` clean; `ats-apis/endpoints.mjs` clean under the same rules |
| 5 | Actual successful applications | none from this work | the coordinator activates writing after integration |
| 6 | Production hold (02:0x UTC, Supabase 522) | honoured | the re-evaluation (run 46555657584) signed in and read its rows at 01:44, before the hold, and finished at 02:16; nothing was dispatched after the hold. A run with `ROOTCAUSE_WRITE=1` waits for the hold to lift and the migration |

## Layer architecture (`employerintel.mjs`)

`discoverEmployer({ name, careers_url }, { fetch, budget, atsFrom, cc, ai, byName, onPage })`, cheapest first, stopping at the first verified result:

1. **Public job APIs** (`ats-apis/endpoints.mjs`): a board the listed address, a page, a sitemap or a feed names, then the systems asked by the employer's own names (its web name, its name run together). Greenhouse, Lever (and its EU host), Ashby, SmartRecruiters, Workable, Recruitee, BambooHR, JazzHR, Breezy, Personio, Teamtailor, Pinpoint, Jobvite, iCIMS (its portal page; iCIMS has no public JSON list), Rippling, Workday CXS (tenant/site from a page only, never guessed). Systems that state their company (Greenhouse via its board record, SmartRecruiters, Workable, Recruitee, JazzHR, Breezy, Personio) are asked by either name; the others only by the employer's own web name where name and address agree.
2. **XML sitemaps** from robots.txt Sitemap lines (an index's job sitemaps first): boards and careers addresses.
3. **The careers page**: its links/frames/scripts/forms (resolve.mjs's `atsFrom`, atsid.mjs's `identify`), JSON-LD JobPosting (careersprobe.mjs's `jobPostingsIn`), a script-drawn page noted.
4. **RSS/Atom job feeds** the page announces (a blog's feed is not one).
5. **Careers links from the front page** (careersprobe.mjs's `careersLinks`).
6. **Common Crawl index** (index.commoncrawl.org CDX API, one look-up per employer, index only, never a WARC, capped per run): the employer's careers addresses the archive has seen, read where the site lets it.
7. **Recognition by a free model**, optional and never required: only the page's shape (hosts its scripts/frames/forms/links reach, the employer's own as `[employer]`, a generator tag), fenced as untrusted data (`untrusted.mjs`), a fixed one-line JSON schema, no tools; the answer is used only if it names a known system shown by a host in the shape. Recognition only; never a verified result. Off unless a model function is handed in.
8. **Hand back to the browser resolver** (`handBack: "browser"`).

Verified = the board's own list answered with at least one opening **and** the board is the employer's (`ownsBoard`): its stated company name agrees (one inside the other, or every significant word of the shorter in the longer; one shared word is not enough), or, unstated, it was named on the employer's own site and is like its name, or it is the employer's own web name and the name agrees. A board answering with none is `empty_board`; a system without a reader is `recognised`, never counted as an adapter.

Rules in code: robots.txt (robots.mjs) on every page of the employer's site; 401/403/429 honoured (Retry-After waited once if at most 120 s, else the host is deferred for the run; a host the cheap pass found refusing is not asked again); one request per 1.5 s per host across all employers (one shared client); honest User-Agent `ApplyNow/1.0 (job search tool; …; respects robots.txt)`; no search engine asked; nothing signed in to; no human check touched; no proxy or identity rotation. Re-used, not copied: boards.mjs readers (BambooHR, Recruitee, JazzHR, Teamtailor, Pinpoint, Jobvite), icims.mjs `rowsIn`, careersprobe.mjs (addresses, careers links, JSON-LD count, sitemap careers), robots.mjs, atsid.mjs, untrusted.mjs, resolve.mjs `atsFrom` (injected).

## Reference review (licence, access, security, accuracy)

| Reference | Licence | What was used | Verdict |
|---|---|---|---|
| github.com/Mersetti/ats-job-board-apis | MIT (LICENSE, 2026 Mersetti); README only, no code | endpoint list cross-checked: Lever EU host (`api.eu.lever.co`), Rippling board API, Personio `.de`/`.com`, Workday CXS limit 20 | use as documentation with attribution (done in `ats-apis/endpoints.mjs`); its Apify actor is a paid wrapper, not used |
| github.com/jobspipe/ats-job-apis | MIT (LICENSE, 2026 JobsPipe); README + a curl check script | accuracy notes adopted: SmartRecruiters answers 200 with `totalFound: 0` for an unknown company (handled: not owned, not "empty"); Personio returns an empty `<workzag-jobs>` for a company without a feed and 404 for an unknown one | use as documentation with attribution; its paid aggregator API not used |
| github.com/lever/postings-api | README has no licence statement; `nodejs/package.json` says "BSD" (no licence file) | the documented public endpoint `GET api.lever.co/v0/postings/{site}?mode=json` (no key) | the API itself is Lever's documented public interface: use it; the example code is not vendored (licence unclear) |
| commoncrawl.org (index.commoncrawl.org) | Common Crawl Terms of Use (not re-read in this session: the sandbox proxy refuses commoncrawl.org; to be confirmed by the owner) | the CDX index API only, one query per employer, capped (`CC_MAX`, default 150 a run), paced 1.5 s; never WARC bulk downloads | used as an index of addresses only; crawl.mjs already reads the same index |

Security: every page is data (no execution, nothing evaluated); the model layer gets a de-identified shape, fenced, with a fixed schema checked in code; nothing from a page is printed; the log prints counts and aliases only and `namesSomething()` drops any line with a domain or address.

## Root cause: old class against new evidence class

Production, universal run 46555657584 (fc/universal b37b69f, 01:44-02:16 UTC, 31.9 runner minutes, report only, nothing written). The resolver run's window (23:39:55-00:30:05 UTC) holds 400 employers: 48 placed (26 verified boards, 22 on systems read by their own job) and 352 failed. The owner's 406 counts the 6 "jobs posted elsewhere" twice (they are inside the other classes). Old class = the resolver's own note (its run tally): "nothing recognised" 199, "refused" 56, "other" 91 (the 113 minus the 22 read by their own job, which the resolver marks found), "board found, list unconfirmed" 6.

| new evidence class | was nothing | was blocked | was other | was unverified | total |
|---|---|---|---|---|---|
| own_site_no_system | 95 | 5 | 0 | 1 | 101 |
| unsupported_ats | 6 | 0 | 82 | 0 | 88 |
| no_careers_page | 37 | 2 | 0 | 0 | 39 |
| access_denied | 11 | 23 | 0 | 1 | 35 |
| redirects_to_another_company | 5 | 2 | 7 | 0 | 14 |
| tls_failure | 1 | 12 | 0 | 0 | 13 |
| timeout | 9 | 2 | 1 | 0 | 12 |
| auth_required | 11 | 0 | 0 | 0 | 11 |
| site_mismatch | 8 | 2 | 0 | 0 | 10 |
| robots_disallow | 5 | 0 | 0 | 1 | 6 |
| resolved_now | 3 | 0 | 1 | 1 | 5 |
| connection_failed | 0 | 4 | 0 | 0 | 4 |
| js_rendered_careers | 3 | 0 | 0 | 0 | 3 |
| inconclusive | 0 | 2 | 0 | 0 | 2 |
| rate_limited | 2 | 0 | 0 | 0 | 2 |
| dns_unresolved | 0 | 2 | 0 | 0 | 2 |
| careers_link_missed | 1 | 0 | 0 | 0 | 1 |
| parked_or_for_sale | 1 | 0 | 0 | 0 | 1 |
| job_feed | 1 | 0 | 0 | 0 | 1 |
| board_unconfirmed | 0 | 0 | 0 | 1 | 1 |
| no_vacancies_board | 0 | 0 | 0 | 1 | 1 |

What the main classes are, by their evidence:
- `own_site_no_system` (101): the employer's careers page answers with a page about work (careers words in its visible text, not a front page served at any path), and neither its links, frames, scripts, forms, JSON-LD, feeds, sitemap, the archive's copy nor any hiring system asked by name shows a hiring system or a posting. Small employers that take applications by email, phone or their own form.
- `unsupported_ats` (88): a system with no application adapter, seen by the resolver's browser (its note) or now: ADP 17, NEOGOV 9, AppliTrack 8, Radancy 7, Paylocity 6, Paycom 6, UKG 6, Jibe 4, Dayforce 3, and 19 others at 1-2. Recognition only.
- `no_careers_page` (39): the site answers and is the employer's; no careers link, path, sitemap entry or archived careers address was found.
- `access_denied` (35), `auth_required` (11), `robots_disallow` (6), `rate_limited` (2): genuine restrictions, honoured (HTTP 403 without a recognised wall signature in this sample; 401 or a sign-in page; robots.txt; 429 with Retry-After).
- `redirects_to_another_company` (14), `site_mismatch` (10), `parked_or_for_sale` (1): the address on record is not (or no longer) the employer's site.
- `tls_failure` (13), `timeout` (12), `connection_failed` (4), `dns_unresolved` (2): infrastructure; 12 of the 13 TLS failures were "refused" in the resolver's words.
- `resolved_now` (5): a board verified against its own list (3 by a hiring system's public API asked by the employer's name, 2 by the cheap pass's page read with the stricter ownership check).
- `js_rendered_careers` (3), `job_feed` (1), `careers_link_missed` (1), `board_unconfirmed` (1), `no_vacancies_board` (1), `inconclusive` (2).

Failure stage: recognition 190, http 48, navigation 40, identity 25, connect 16, tls 13, verification 7, robots 6, render 3, dns 2, budget 2. Confidence: high 118, medium 183, low 51. Next action: owner decision on own-site applications 101, adapter queue 88, browser visit then 30 days 39, defer 30 days after a refusal 37, re-link or drop 14, re-check 14 days 14, re-check 7 days with a longer wait 12, sign-in walls not entered 11, check the address on record 10, robots.txt honoured 6, save after integration 5, and smaller.

Synthetic versus production: the classes above are production measurements; the rules that produce them are tested on made-up fixtures in unit.mjs. Run 2 (46550762238, same employers) reported 60 "boards with no openings": SmartRecruiters answers 200 with nothing for any name, so a guessed name looked like an empty board. Fixed (an empty answer counts only for a board named on the employer's own pages or one that states its company; unit-checked) and run again; 1 remains.

## Acceptance (part 9), report only

Production, universal run 46555657584 (report only; no status, note or row written):

| Measure | Value |
|---|---|
| Employers re-evaluated (the run's failed or pending) | 352 of 400 in the window |
| Resolved now: a board verified against its own list | 5 (3 by a public job API asked by name, 2 by the cheap pass) |
| Previously unrecognised ("nothing recognised") now resolved | 3 |
| Newly verified careers boards (not already read under any name) | 5 |
| Newly recognised hiring systems, recognition only (were "nothing"/"refused") | 6: NEOGOV, Radancy, UKG, PageUp, AppliTrack, Interview Exchange, one each; with a reader here: 0 |
| Systems recognised in all (recognition, not a working adapter) | 88 employers on 28 systems without an adapter |
| Openings on the new boards (their own count) | 56 (42 postings read) |
| Of those read, for an approved person (title and place; jobposting.mjs `wanted`, near.mjs `nearPattern`) | 5 postings for anyone; 3 for each of the two people with a search |
| Boards confirmed with no openings now | 1 |
| Genuine access restrictions remaining | access denied (403) 35, sign-in required 11, robots.txt 6, rate limited (429) 2 |
| Processing time | cheap pass 346 s, discovery 1,549 s, all 1,898 s; 31.9 runner minutes (job 01:44:14-02:16:06) |
| Requests | cheap pass 2,053; discovery 5,751 to 3,165 hosts (1 refusal deferred, 1 Retry-After waited); archive index look-ups 181 |
| Actual successful applications | none from this work |

So the universal layers place 5 of the 352 (1.4%) beyond the resolver's browser, all small boards. The rest of the gap is not recognition: 101 employers have a careers page and no system (a policy question), 88 sit on systems without an adapter (an engineering queue), 52 are genuinely restricted, and 54 are infrastructure or a wrong address on record.

## For W / the coordinator: the call point in resolve.mjs

W leaves a guarded call after the cheap pass and before the browser. The exact patch (3 small hunks):

```js
// 1. top of resolve.mjs, after the careersprobe import
const INTEL = fs.existsSync(new URL("./employerintel.mjs", import.meta.url)) && process.env.INTEL !== "off"
  ? await import("./employerintel.mjs").catch(() => null) : null;
const INTEL_CLIENT = INTEL ? INTEL.makeClient(fetch) : null; // one client a run: pacing per host across employers

// 2. in worker(), right after `if (!seen && pr?.refused) seen = { … blocked: pr.refused };`
//    and before the `askFeedsByName` quick way:
if (!seen && INTEL) {
  const d = await INTEL.discoverEmployer(c, { fetch: INTEL_CLIENT, atsFrom, budget: { requests: 30, ms: 90_000 } }).catch(() => null);
  seen = INTEL.resolverSeen(d, c.careers_url);
  if (seen) tally.intel = (tally.intel ?? 0) + 1;
}

// 3. the note prefix in the "others" branch: name the new way in
//    `${seen.via === "probe" ? "probe" : "browser"}` -> `${seen.via === "probe" || seen.via === "intel" ? seen.via : "browser"}`
//    and in the found branch: `seen.via === "probe" ? "found by the cheap pass" : …` -> add `seen.via === "intel" ? "found by employer intelligence" : …`
```

`resolverSeen` hands over: a Workday/Greenhouse/Lever/Ashby/SmartRecruiters/Workable board as a feed (bestFeed checks it again, as for any page); a board on a system read by its own job (BambooHR, JazzHR, Recruitee, Pinpoint, Teamtailor, iCIMS) or with no reader (Breezy, Personio, Rippling) as that system at its host, so the resolver's existing note (`runs on X at host`) and `READ_SYSTEMS` decide; a refusal as `blocked` (honoured, no browser visit to that host); anything else `null` (the browser goes on as before). The Common Crawl layer is off in this call (`cc` not passed) until the owner confirms its terms; turn on with `cc: { index }` from `collinfo.json`, as rootcause.mjs does.

Lint: `checks.yml` lints `"*.mjs"` at the root only; add `"ats-apis/*.mjs"` to that command and to `eslint.engine.config.mjs`'s `files` (both clean today).

## Owner decisions

1. **Apply migration 20261202151500** (two columns on `company_candidates`, additive) so the per-employer evidence can be kept privately; then run `universal.yml` (or rootcause.mjs) with `ROOTCAUSE_WRITE=1`. Until then nothing is written.
2. **Common Crawl index**: confirm its Terms of Use for this use (index look-ups only, about 150 a run, paced). It is on in the report-only run and off in the resolver hook until confirmed.
3. **Employers with a careers page but no hiring system** (class `own_site_no_system`): apply through their own page's form with the general form-filler, list them for the person, or leave them. A policy choice, not a code gap.
4. **Parked/for-sale and redirected domains** (`parked_or_for_sale`, `redirects_to_another_company`, `site_mismatch`): drop them, or re-link to the acquiring company. Nothing is dropped by this work.
5. **Adapters**: Breezy, Personio and Rippling lists can be read (verified here), but no application adapter exists; the `unsupported_ats` counts above say which systems would place the most employers (ADP, NEOGOV, AppliTrack lead). Recognition is not counted as an adapter anywhere.
6. **Model recognition (layer 7)**: off; turning it on sends only a de-identified page shape to a free model. Optional.
7. **Re-check cadence**: each employer's `next` (defer 30 days after a refusal, 14 days for an empty board, 7 days after a timeout) is for W's scheduler; adopting it is W's and the owner's call.
