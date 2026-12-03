# Owner decisions and steps: one list (3 Dec 2026)

Everything ApplyNow needs from the owner, in one place. Nothing here is required for the engine to keep running
safely: each item either unlocks more applications or is an optional choice. The release counts come from the
production resolve pass ("question zero foundation" lines) and the holds audit.

## Now (minutes)

| # | What | Why | How |
|---|---|---|---|
| 1 | **STOP or keep running** | You chose "Pause until I say" at 10:40 UTC. Production still read "Autopilot is on" for you at 11:11 UTC (round 47088770905; 2 of 300 sent today). The engine never changes your switch | applynow.lol Home: press STOP. Press START when you want live sending again |
| 2 | **Confirm your one-time facts** ("Confirm these once") | One statement, "my employment history is complete", alone holds 589 prior-employment answers. The card shows how many applications each fact releases | Questions page card (after Lovable step 7). Until then: Questions page, statements |

## Choices (each is off until you say)

| # | Switch | What it changes | Measured effect | How |
|---|---|---|---|---|
| 3 | I-9 ability (`QZ_I9_ABILITY=1`) | "Can you provide verification of your identity and right to work?" (U.S. posting) answered Yes from your two confirmed U.S. facts. Never which documents | About 11 postings in production | GitHub, Settings, Variables, Actions: `QZ_I9_ABILITY` = `1` |
| 4 | Blank employer slot (`QZ_BLANK_FIRM=1`) | "Have you worked for [blank] or any of its subsidiaries?" read as the posting's employer | +6 wordings, +23 postings; the hand labels call these yours | `QZ_BLANK_FIRM` = `1` |
| 5 | Prior employment "No" for the whole corporate group | Your "No" also covers parents, subsidiaries and brands | Part of the 589 | Questions page standing answer |
| 6 | Relatives: past and friends | Whether your standing "No" covers past employees and friends | | Questions page standing answer |
| 7 | Ashby / BambooHR / JazzHR mode | Now `employer`: each form is filled; Submit only where no human check is on the page; at most 5 presses per system per lane. Switch back: `HANDOFF_MODE: "system"` in apply.yml | Record: 8 of 8 Ashby presses met reCAPTCHA; rehearsals R1–R3 measure the share now | Keep (recommended) or switch back |
| 8 | "Press and let reCAPTCHA decide" (not built) | Press even with an invisible check; count as not sent only when nothing left the browser | About 1 in 9 Ashby presses went through on the record | Your decision; it reverses the rule "a check after a press = perhaps sent" |

## Setup (10–15 minutes each)

| # | Step | Unlocks | How |
|---|---|---|---|
| 9 | **Engine login** (scoped service identity) | Rounds stop using your own login | docs/ENGINE-CREDENTIALS.md §4: create `engine@<your domain>` in Lovable Cloud Users (32+ character password; never approve or sign in with it); `insert into public.engine_identity (login_id, note) values ('<id>', 'engine');`; GitHub secrets `ENGINE_EMAIL`, `ENGINE_PASSWORD`. The next round prints "sign-in: engine login" |
| 10 | ZipRecruiter | Employer discovery through its official connector | Variable `ZIPRECRUITER=on`, tick the source (docs/FEEDS-ENABLE.md). The next feeds run prints answered or refused |
| 11 | Adzuna, Jooble, USAJOBS keys (free) | Three more free feeds | docs/FEEDS-ENABLE.md |
| 12 | Lovable step 7, then publish | The "Confirm these once" card for every member | docs/LOVABLE-FINAL-HANDOFF.md |

## Optional

| # | Item | Note |
|---|---|---|
| 13 | OpenAI "Sign in with ChatGPT" interest form: https://openai.com/form/sign-in-with-chatgpt-interest/ (the owner is applying; retrieved by the owner, 3 Dec) | Hosted apps need OpenAI's approval before members' ChatGPT plans can power ApplyNow. After approval: a client id and exact registered callbacks; tokens 1 h / refresh 30 days, rotating; consent before background use; mode C stays disabled until then |
| 14 | Members' own Anthropic (Claude) API key | Built and tested (NEXUS): optional cost billed to the member who chooses it, hard monthly limit, free fallback. To offer it: approve, then Lovable step 9 (migration + Resumes card field). Leave it unapproved and nothing changes |
| 15 | Seed boards | On: up to 200 new ATS boards per saving feeds run from the MIT-licensed openapply list. Off: `SEED_BOARDS=false` |
| 16 | Old public log 47015143821 | Holds a partial employer name; delete the run's logs in GitHub Actions if wanted |
| 17 | `JOBPOSTING_UA` | An identifying contact for the employer-page reader's user agent, if you want one other than the default |

## Not possible (stated so they are not re-asked)

- Indeed, LinkedIn, Monster: no third-party apply or search access without a partnership; automation is against
  their terms. Employer-direct remains the route.
- Indeed's MCP connector is available only inside Claude's own interface; ApplyNow's backend cannot use it.
- Claude subscription linking to power the backend: forbidden for third parties.
- Public submit APIs for Ashby, BambooHR and JazzHR need the employer's own key.
