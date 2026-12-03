# Employer-direct discovery (asr/d2): completion tracker

Branch `asr/d2` from main dcf488b2. Status words: built / tested (isolated)
/ on main / published / proven in production. Synthetic is never
production. No migration.

## Baseline (production logs, counts only; read by the coordinator's brief)

- natcat 47045721364: unsupported-platform losses NJ 670, of which "own
  page, no system recognised" 387; remote 2,030, of which 1,678.
- jobposting.yml 47038154793: JobPosting found on 2 of 104 sites, saved 0;
  45 of the 104 needed a browser.

## Items

| # | Item | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Employer-direct discovery for unrecognised career pages | permitted public sources only (JobPosting JSON-LD and microdata, sitemaps with lastmod, RSS/Atom, career links followed to lists, embedded ATS widgets routed to existing readers, apply-URL resolver); robots, terms, identifying UA, rate limits; zero cost; measured on recorded fixtures by method | in progress | increment 2 |
| 2 | Every filter preserved | eligibility, distance, salary, type, exclusions, samejob duplicates unchanged | in progress | increment 2 |
| 3 | Owner instructions for ZipRecruiter, Adzuna, Jooble, USAJOBS | exact secret/variable names the workflows read, free sign-up, copy-paste commands, the log line that proves each | done (docs) | `docs/FEEDS-ENABLE.md`; names checked against `feeds.yml` (`vars.ZIPRECRUITER`, `secrets.ADZUNA_APP_ID`, `secrets.ADZUNA_APP_KEY`, `secrets.JOOBLE_KEY`), `usajobs.yml` (`secrets.USAJOBS_KEY`, `secrets.USAJOBS_EMAIL`); log lines checked against `feeds.mjs` (skip line, summary `bySource`, `errors:`, zip outcome line) and `usajobs.mjs` (`result:` tally, no-key line); the person's tick against `search-essentials.tsx` (`/advanced`, sources) |
| 4 | Per-platform status for Indeed, LinkedIn, ZipRecruiter, Monster | native integration and employer-direct alternative in separate columns, never conflated | done (docs) | `docs/BOARDS.md` "Status per platform" |

## Owner actions

All four in `docs/FEEDS-ENABLE.md`. None set by any agent.
