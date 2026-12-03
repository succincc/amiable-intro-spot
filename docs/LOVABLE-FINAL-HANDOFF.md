# Lovable: the one handoff for the Overdrive release (3 Dec 2026)

Paste the steps in order. Each step is self-contained. Never apply `20261201150000_urgent_notices_live`.

The exact text of steps 2 to 5 lives in `docs/completion/asr-life3-lovable.md` (agent LIFE3). Lovable can read
that file from the repository. Steps 1 and 6 are below in full.

| Order | Step | Kind |
|---|---|---|
| 1 | Publish the latest main | publish |
| 2 | Migration #29 `20261212110000_owner_least_privilege.sql`, with its verification query (expect `2, 0, 1, 1`) | database |
| 3 | Migration #26 `20261211100000_send_review_band.sql` and the held band's switch for every member | database + interface |
| 4 | Questions page: reconciled counts; safe edits of confirmed information | interface |
| 5 | Inbox and Settings: fewer, smaller requests | interface |
| 6 | The header's status never says "Stopped" when it does not know | interface |

Already done tonight:
- migration #28 `20261212100000_employer_address_evidence` (applied; verification all true);
- the three-section Questions page (8a7b07e).

## Step 1

> Publish the latest main. Do not change any file.

## Steps 2 to 5

> Follow `docs/completion/asr-life3-lovable.md` in this repository, steps 2 to 5, exactly as written. Run each
> verification query and paste its result back.

## Step 6. The header's status (owner's live report, 3 Dec)

Why: `app-shell.tsx` shows "Stopped" whenever the journey request has not loaded or has failed (`running` is then
false). On 2 Dec that request took minutes, so the header read "Stopped" while the owner's autopilot was on and
rounds were sending.

> In `src/components/mission-control/app-shell.tsx`, the status label must reflect only loaded data.
> - While `journey` is pending, show "…".
> - If `journey` failed, show "Status unknown — Retry". Tapping it calls `journey.refetch()`.
> - Only when `journey.data` is loaded, use the existing rule:
>   `running ? "● Running" : hasSent ? "Stopped" : "○ Not started"`.
>
> Apply the same rule in `src/components/mission-control/journey-home.tsx` where "Stopped" is rendered (around line
> 280). Never show "Stopped" unless the loaded journey says autopilot is off.
>
> No server file changes. Then publish.
