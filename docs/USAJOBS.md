# USAJOBS: federal postings near the person

## The owner's one step

Request the free key at https://developer.usajobs.gov/apirequest/ **with the
same email you sign in to ApplyNow with**; when it arrives by email, paste it
into GitHub: the repository's Settings, Secrets and variables, Actions, New
repository secret, name `USAJOBS_KEY`, value the key. That is all.

(USAJOBS checks the key together with the address it was issued to. That
address is taken from the sign-in email secret already there,
`APPLYPILOT_EMAIL`. Only if the key was requested with a different address,
add a second secret `USAJOBS_EMAIL` with that address. The address goes
only to USAJOBS's own search service, in the `User-Agent` header its
documentation asks for; with a key it does not match, the first ask is
refused and the run stops.)

Nothing else changes. `watch.yml` already starts `usajobs.yml` every 12 hours
with `apply=true`; until the key is set, each run prints "No USAJOBS key is
set" and reads nothing. The first run after it is set reads and saves (the
next 12-hour turn; or the coordinator can start `usajobs.yml` by hand with
`apply=true`).

## What it then does

`usajobs.mjs` (run as `node forusers.mjs usajobs.mjs`, once per approved
person) asks USAJOBS's official search service
(`GET https://data.usajobs.gov/api/search`, headers `User-Agent` = the
email and `Authorization-Key` = the key, as the service documents) for a
dozen of the person's titles a run, within their radius (plus 3 miles) of
their own town, posted in the freshness window. Postings whose title matches
one of the person's titles and none of their excluded titles are saved as
the person's own `jobs` rows (`source` and `ats` `usajobs`, status `new`,
closing date added to the description), never twice (`on_conflict=user_id,url`).
Scoring and the applier take them from there; a federal application goes
through the person's own login.gov sign-in, so the applier files it as
`needs_help` / `owner_signin` with the posting kept for the person to open.

It prints counts only: titles asked, answered, read, wanted, saved, errors
by HTTP status. A refused key (401/403) stops the run after the first ask.

## Proof (synthetic, 30 Nov 2026)

`unit.mjs`, check "usajobs: with a key, ...": `usajobs.mjs` is started
exactly as the workflow starts it, against a stand-in search service and a
stand-in database on this machine (`USAJOBS_API` is honoured only with
`USAJOBS_TEST=1` and only for `http://127.0.0.1:<port>/api/search`, so the
key can never be sent anywhere else). It shows the key and email go only in the two documented
headers; the person's place and radius are in the query; of three answers
one is saved (one excluded title, one unwanted title), as the person's own
row with `source`/`ats` `usajobs`, status `new` and the closing date; a
report-only run writes nothing; no key asks nothing; a refused key is asked
once; nothing printed carries the key, the email, a town or an employer.
Every saved field is a column of `public.jobs` on the production structure
(checked against the template database with every migration applied).

Production: not reading until the owner sets the two secrets (last run
`usajobs.yml` 46419357262: "No USAJOBS key is set").
