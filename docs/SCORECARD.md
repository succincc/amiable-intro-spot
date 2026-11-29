# ApplyNow scorecard

Each category has a measure computed from the person's own rows
(`scorecard.mjs`, run as the third step of `verify.yml`), a target, and the
evidence that declares it met. No figure here is a percentage of
"completion": every number is a count or a ratio of counts over a stated
window, taken from the live database, or it says it is not measured and what
would measure it. Baselines are filled from the run named beside them and
are replaced, not edited, when measured again.

| Category | Measure | Target | Evidence that it is met |
|---|---|---|---|
| Discovery speed | median age of a posting when found (posted_at to found_at), 7 days | under 24 h | scorecard line over at least 200 dated postings, two weeks running |
| Fast lane | qualified to sent, postings qualified within 48 h of being put up (event log, 7 days): median hours, and how many within an hour (fastlane.mjs) | median about 1 h | scorecard line over at least 20 such postings; baseline before it, discovery to submission for fresh postings: median 5 h, 14 of 38 within an hour |
| Automation coverage | sent without the person / postings worked on, 7 days | at least 70% | scorecard line, with the stuck report showing the rest by cause |
| Application success | confirmed by the employer / sent, 7 days | at least 60% | receipts matched in the mailbox (never inferred), scorecard line |
| Resume quality | median match to the posting the engine measured before sending | at least 70 | scorecard line over at least 50 applications |
| Communication | replies drafted or sent / messages asking for one, 30 days; median hours to a sent reply | 90%; under 4 h where auto-reply is on | scorecard line; no reply sent to an automated sender (classify tests) |
| Interview conversion | interview or offer / applications, 30 days | 5% or better | statuses set from the employer's own mail |
| Offer conversion | offer / applications, 30 days | measured; no target until 10 interviews | statuses set from the employer's own mail |
| Reliability | rounds with an error / rounds, 7 days; longest gap between watch runs | under 5%; under 45 min | scorecard line; schedule measurement in the backlog |
| Security | portal passwords sealed / stored; isolation tests | 100%; all pass | scorecard line; loadtest multiuser 0 breaches; e2e wrong-person 0 |
| Technical scalability | the 30-person end to end run; projected database size at 30 people | passes; under 350 MB steady state | e2e.yml run; storagebench.yml under the chosen design |
| Cost efficiency | paid services called by default | none | workflows hold no paid key; optional calls off unless switched on |
| Time savings | person-minutes saved | measured | needs timed manual applications to compare against: not measured yet |
