# Autopilot without the extension

Ordinary autopilot does not need the person's computer or phone to be on. The
engine runs on GitHub Actions, the panel's server functions run on Lovable's
host, and the clock is kept by `watch.yml`. The Chrome extension (`extension/`)
is an optional convenience. `autonomy.mjs` checks all of this on every verify
run (`node autonomy.mjs`), and `src/lib/sync-scripts.test.ts` holds it to the
code.

## What the extension does, and where it is done without it

| Extension capability | What it does | Without the extension | Kind |
|---|---|---|---|
| `START` (background loop) | Claims the next queued posting, fills the form, submits, verifies and records the result | `apply.yml` → `forusers.mjs apply.mjs`, every hour for everyone. It uses the same `claim_next_job`, `begin_submit`, daily cap and `send_hold` | server |
| `STOP` | Stops the loop | `profile.autopilot`. `begin_submit` refuses to press Submit once it is off. Panel: `setAutopilotRunning({ on: false })` | server |
| `START_HAND` (by-hand list) | Opens postings behind a human check (`captcha`) or a sign-in (`login`) in the person's own browser | The activity feed (`getActivity`) lists each one with the posting's own link. The person can do it on a phone or any computer, then press "I applied" / "Not applying" (`recordHandledMyself`) | handoff (stays the person's) |
| `STATUS`, `TEST` | Popup counts and a sign-in check | `getActivity` and `getJourney` | server |
| `LOGIN`, `LOGOUT` | The extension's own sign-in | n/a | local |
| `SYNC_SESSIONS` | Copies LinkedIn, Indeed and ZipRecruiter session cookies from Chrome into `site_accounts` | **Not moved.** See "Conflicts with a binding rule" below | retire |
| alarm `hb` | Heartbeat in `agent` | `apply.mjs` writes the same row as `cloud-agent`. The health check reads the last run as well as the heartbeat | server |
| alarm `clock` | Posts to `/api/public/cron/tick` every 10 minutes while the browser is open | Spare only. `watch.yml` asks the same route on every run (six scheduled chances an hour, plus its own chain). The extension's call is not patient, so it can only wake the watch | server |
| content `FILL`, `ATTACH`, `CLICK_APPLY`, `CLICK_NEXT`, `INSPECT`, `STATE` | Reads and fills the open form | `apply.mjs`, `formkit.mjs`, `pageshape.mjs` (Playwright on the runner) | server |
| content `SUBMIT`, `VERIFY` | Presses Submit, reads the confirmation | `submitgate.mjs`, `apply.mjs` | server |
| content `RING` | Highlights an unanswered question in the by-hand tab | The question waits in the review (`listReview` / `saveReview`) and is answered once for every posting | handoff |
| content `BANNER`, `PING` | Plumbing for the tab | n/a | local |

## What keeps running with no device online

| Duty | Done by |
|---|---|
| Find postings | `quick.yml` (hourly), `sweep.yml`, `feeds.yml`, `oracle.yml`, `successfactors.yml`, `icims.yml`, `boards.yml`, `jobposting.yml` (watch rounds) |
| Measure and score | `measure.yml` |
| Write each application's resume | `tailor.yml` |
| Apply within the daily cap, only while autopilot is on | `apply.yml` |
| Read the mailbox: match receipts, draft replies, send cleared replies | clock turn `mail` (`/api/public/cron/tick`, asked by `watch.yml`), `mail.yml` |
| Tell the person about an interview, an assessment or an offer | clock turn `mail` (`tellOwner`) |
| Notice when something has stopped | clock turn `health` |
| Keep the clock | `watch.yml`: its own cron, its chain (`repository_dispatch: tick`), and the clock turn `watch` |
| Follow-ups and the morning summary, where switched on | `outreach.yml`, `summary.yml` |
| Calls, where the person connected their own accounts | clock turn `calls` |

There is no database timer. `pg_cron` was removed in `20261125230000`, and
`autonomy.mjs` fails if a migration leaves one scheduled.

## What still needs the person, and why

- **A human check** (CAPTCHA, "prove you are a person") and **a portal that
  only takes signed-in applications** (UKG, ADP, some boards). This includes
  SmartRecruiters postings that the engine sets aside unopened once a
  system-wide human check has been seen there this week (`walls.mjs`). These
  are never got round. They wait as `needs_help` with `captcha` or `login`.
  The person passes the check in their own browser. That can be any device,
  using the feed's link, or the extension's by-hand list as a shortcut on a
  computer. `recordHandledMyself` then records the result. It changes only a
  posting of theirs that is still waiting for exactly that, was never pressed
  and is not held. When it records "applied", it sets `submitted_at`, so the
  engine never claims that posting again.
- **Assessments** belong to the person unless the employer permits delegation
  in writing. The feed lists them.
- **Uncertain sends** (`send_hold`) are sent again only through
  `reconsiderPosting`, after a warning.

## Conflicts with a binding rule (owner decision)

`SYNC_SESSIONS`, and the signed-in reading in `major-boards.mjs` /
`major-boards.yml`, run on the person's LinkedIn, Indeed or ZipRecruiter
account. `major-boards.yml` is started every 6 hours by `watch.yml`, and it
imports `applyStealth`, `humanDelay` and `humanScroll`. Two binding rules
forbid this: "never automate a person's LinkedIn/Indeed/ZipRecruiter …
account against those platforms' terms" and "no stealth/fingerprint evasion".

None of this was moved to the server. This workstream also did not switch it
off: it spans another owner's scheduled job. The recommended change:

1. Remove `SYNC_SESSIONS` and the "Sync Board Sessions" button from the
   extension.
2. Take `major-boards.yml` out of `watch.yml`'s rounds.
3. Hide the session-cookie field under Settings → job board logins.

Postings from those boards that link to an employer's own ATS are still
reachable through the employer readers.

## Production verification

```
node autonomy.mjs                      # 0 problems
gh run list --workflow watch.yml -L 20 # runs every ~10 min with no browser open
gh run list --workflow apply.yml -L 10 # "apply (timed)" each hour
```

To show that ordinary autopilot ran with no extension: for a person who has
never installed it, `agent.version = 'cloud-agent'` and `jobs.applied_at`
values come from timed rounds (see `verify.mjs`).
