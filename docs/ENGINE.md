# The application engine: what it does, and where each part came from

One engine, run for each person in turn by the same START workflow
(`apply.yml` → `forusers.mjs` → `apply.mjs`). Nothing here is a separate
application, and nothing here costs anything to run.

## What it covers

| Asked of an engine | Where it lives |
|---|---|
| Forms it has not seen before | The general filler in `apply.mjs`: every control is read by its label, its kind and what it offers; answers come from the profile, the saved answers, the resume, and last the model |
| Adapters for known systems | Workday, Greenhouse, Oracle, SuccessFactors, Ashby, Lever, Eightfold and others, each as its own steps inside `apply.mjs`; readers in `oracle.mjs`, `successfactors.mjs`, `smartrecruiters.mjs`, `adp.mjs`, `ukg.mjs`, `icims.mjs` |
| More than one page | `advanceStep` walks a form screen by screen and says what stopped it |
| Fields and uploads checked | Required boxes left empty stop the application before it is sent; the resume box is read back after attaching; the PDF itself is read back as text (`quality.mjs`) |
| Resume and answers agree | The latest job is read once (`workHistory`) and every answer about it comes from that one reading; `quality.mjs` holds every figure and credential in the resume against the person's own material |
| Confirmation, and never twice | `confirm_state` on each job; `samejob.mjs` keys a job by role, employer and place |
| A queue that survives a stopped run | The queue is the `jobs` table. A job is only marked when its outcome is known, so a run that dies leaves its jobs queued |
| Failures sorted | Every stop carries a `help_reason` (`captcha`, `login`, `incomplete`, `assessment`, `email_verification`, …) and each run ends with one line per stop |
| A person only where one is needed | Human checks and sign-ins the engine may not get past go to the by-hand list; nothing else waits for anyone |
| Memory of what worked | Saved answers (`answers` table). An answer the model chose from a list is now kept there too, so the same question on the next form is answered without asking again, and is on the Answers page to correct |
| No model where none is needed | The profile, saved answers and the resume's own words are tried first, always; the model is the last resort |
| A model on the machine itself | Optional. See below |
| Postings beyond the systems read | `discover.mjs`: employers' own sites by their maps and JobPosting data, the hiring systems that publish their own lists (`sysread.mjs`), and each person's feeds (government, association, board, education, health, staffing); `terms.mjs` (hosts never read), `robots.mjs`, `jobfeed.mjs`, `postingnorm.mjs`, `prefilter.mjs`, `samejob.mjs` (one row per job across sources), `additional.mjs` (what no other source holds), `atsid.mjs` (which system a page runs on), `discogate.mjs` (whether a kind of source may save). Shipped report-only: `discogate.mjs`, `WHEN_VALIDATED`. See below and `docs/DISCOVERY.md` |
| Recruitment systems by tier | `coverage.mjs`: recognised only, working reader, working application workflow, from the code and from evidence; writes `docs/COVERAGE.md` |

## A local model (optional)

Set `LOCAL_AI_URL` to any server that speaks the chat-completions protocol
on the machine — for Ollama, `http://127.0.0.1:11434/v1` — and
`LOCAL_AI_MODEL` to the model's name.

- With no `GEMINI_API_KEY`, the local model is the only one asked.
- With `LOCAL_AI_FIRST=1`, it is asked first and the free outside models
  only if it gives nothing.
- Otherwise it is the first fall-back when the free allowance runs out.

GitHub's own runners have no such server, so these are read from repository
variables and are empty there. They matter on a self-hosted runner.

## Discovery beyond the known systems

`discover.yml` (every six hours, from `watch.yml`) runs `discover.mjs` for
each person: employers' own sites the resolver could not place (their page,
the list one press further in, their maps and JobPosting data), the hiring
systems that publish their own lists (`sysread.mjs`), and each feed in the
person's `discovery_sources`. Never a host whose terms forbid a program
(`terms.mjs`); the site's robots file first (RFC 9309; a forbidden path is
never fetched, Crawl-delay kept to, no file allows all, no answer allows
nothing; a redirect's target is asked for its own file first); maps, lists
and feeds asked "only if changed" and once for everyone a run reads for;
each listed posting judged on its title, age and place before its page is
fetched (`prefilter.mjs`); at most two requests at once to a host, a second
apart, Retry-After kept to (`cadence.mjs`'s polite client); a run's
requests, its share per host and its bytes capped. No model is asked
anything. Whether a kind of source saves is decided by the gate
(`discogate.mjs`) from the run's own record, and is shipped report-only.
A run's counts go to `discovery_rounds`; `discoreport.mjs` (a step of
`verify.yml`) adds them up per kind of source, with what was additional
(`additional.mjs`), the rules each run kept, the gate, and the unplaced
employers by system. The whole of it, with the production evidence and
what is still to be verified there: `docs/DISCOVERY.md`. Every recruitment
system by tier (recognised, read, applied on): `docs/COVERAGE.md`.

Search engines are not asked. Of the official search APIs, Google's Custom
Search JSON API is closed to new customers and ends on 1 January 2027 (its
own overview page), and Brave's API now bills every request against a
monthly credit with a card on file: neither is a free, lasting source.
Common Crawl's public index is used already (`crawl.mjs`).

What a run costs. In production, the one run on record (29 Nov, 21:00
UTC, before the changes above): 96 and 98 requests for the two people, 5.9
MB of pages each, and 1.46 and 1.81 MB from the database, mostly the list
of employers and sixty days of the queue read for de-duplication. Since
then a run asks the database only for the rows it reads and keeps the
queue as hashes between runs; on the synthetic sites, end to end
(`loadtest/discover/e2e.mjs`), that is 4 KB from the database, and the
second person's round asks the sites nothing. Each run prints its
budgets and its own month's estimate against Supabase's 5 GB free egress.

## What leaves the engine's browser window (outbound.mjs)

Since 30 Nov 2026 every posting's browser context is held to the posting's
own sites — the registrable domains of its own addresses, and the known
hiring systems (agent.mjs `KNOWN_ATS`, plus outbound.mjs `MORE_ATS`) — before
its first page loads (apply.mjs `applyToJob`, booklink.mjs `bookOne`). Each
rule is counted by kind, never with an address, a body or a value.

| What | Rule |
|------|------|
| A request to another site carrying anything of the person (name parts, email, phone digits however written, street, postal code, city, typed answers, a file's name; read through URL-encoding, JSON escapes, + for space, base64) in its address, headers or body | refused |
| A request to another site with a body and nothing of the person | refused, except: analytics beacons, the page's own human-check widget talking to its vendor (never answered or pressed by this program), error telemetry to a known vendor |
| A file to another site | refused, except a presigned upload to Amazon S3 asked for by Greenhouse's, Ashby's or Lever's own page |
| A web socket to another site | refused |
| A request carrying the person's data to the employer's own host | made by the engine hop by hop (Playwright's route is not asked about redirects): a hop that would carry it to another site is refused |
| The page's own navigation to another site | refused with "No Content": the page stays as it was |
| A page that lands on another site anyway (a redirect) | nothing is typed there; after typing on that page, the application stops (needs you, never pressed) |
| Typing into a box in a frame or page of another site | refused at the typing itself, whichever lane types |
| The final press where the form (or a submit control's own address) would send what was typed to another site | held before the gate is asked |
| The cookie-banner step | never presses a form's own send control or a link to another site; a bare "Continue"/"OK" only on something drawn over the page or about cookies |
| Service workers, peer connections, transports over datagrams | taken away from every page |

Residual, stated: a hiring system's own host (KNOWN_ATS) is trusted to follow
its own redirects; a server on the chain that already holds what was sent can
pass it on by itself; the engine's own hop-by-hop requests to an employer's
own host are made by Playwright's request client (its TLS is not Chrome's),
which a site's bot defence may answer differently (counted by status:
`outbound` line at the end of a round). Tests: `node outboundtest.mjs`
(case by case) and `AGENTBENCH_MODES=hostile-engine node agentbench.mjs`
(the 21 hostile pages and five more through the whole engine), both in
checks.yml. The runners install Playwright 1.63.0 (≥ 1.55.1: GHSA-7mvr-c777-76hp).

## What is not done, on purpose

No CAPTCHA is solved or avoided, no proxy or rented browser is used, and
nothing paid is called. A portal that will not take an application without
a person gets a person.

## Measured

The engine's own test forms (`selftest.mjs`), run against the engine as it
stood on the morning of 27 Nov 2026 and as it stands after that day's work:

| Form | Before | After |
|---|---|---|
| Framed form, emailed code | 6 fields, passes, 40s | 6 fields, passes, 40s |
| Plain form, late confirmation | 5 fields, passes, 26s | 5 fields, passes, 26s |
| Board form (one "Name" box, last employer, tick list, radios) | 1 of 6 fields, fails | 6 of 6, passes, 19s |

Rehearsals on real forms the same day, for an account whose profile is
thin (nothing was sent): Greenhouse 5 of 8 → 10 of 12 would submit; Ashby
0 of 8 → 2 of 8, the rest waiting on a LinkedIn address only the person
can supply.

## Other projects looked at

Read for how they approach the same problems. No code is copied from any
of them.

| Project | Licence | Use made of it |
|---|---|---|
| nturl/openapply | MIT | Read in source. Its duplicate check by company and similar title is what `samejob.mjs` already does; nothing to take |
| Partth101/jobrollo | MIT | Read; smaller than this engine in every part compared |
| Liam-Frost/AutoApply | PolyForm Noncommercial | Not used: the licence does not allow use in a product others use |
| Py528/stagehand-local | none stated | Not used: no licence, no right to reuse |
| TheCromazone/Personal-JobPilot | — | Could not be read (private or gone) |
| microsoft/playwright | Apache-2.0 | Already the browser layer, as a dependency |
| browserbase/stagehand, Skyvern-AI/skyvern, browser-use/browser-use | MIT / AGPL-3.0 / MIT | Not adopted. Each drives the page by asking a model at every step; this engine reads the page itself and asks a model last, which is cheaper, repeatable, and does not stop when a free allowance does. Skyvern's licence would also bind this whole codebase. Stagehand 4.5 and browser-use 1.0.9 evaluated again on 29 Nov with playwright-mcp: `docs/AGENT-EVAL.md` |
| microsoft/playwright-mcp | Apache-2.0 | Its accessibility-snapshot reading is already in the Playwright the engine runs; the server itself not used (`docs/AGENT-EVAL.md`). The fall-back reader for unfamiliar pages is `agent.mjs` (`docs/AGENTS-ARCH.md`) |
| ollama/ollama | MIT | Not bundled. Its server is what `LOCAL_AI_URL` can point at |

See also the header of `quality.mjs` for the document checks and their
sources.
