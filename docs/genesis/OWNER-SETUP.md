# ApplyNow: owner setup checklist (Genesis, 3 Dec 2026)

One list, in order. Nothing here is needed for the engine to stay safe; each item unlocks more. Credentials are
entered only in the places named (GitHub secrets, Lovable Cloud, the panel's own fields), never in chat or logs.

| # | Step | Time | Why | Exactly how |
|---|---|---|---|---|
| 1 | **Confirm these once** | 2 min | The employment-history statement alone holds 191+ applications | applynow.lol → Questions → "Confirm these once". Answer only what is true |
| 2 | **START** (when you want sending) | 10 s | Nothing is sent while stopped | Home → START. STOP works at any time, including mid-application |
| 3 | **Scoped engine login** | 10 min | Rounds stop using your own login | (a) Lovable Cloud → Users → add `engine@<your domain>` with a 32+ character random password; never approve it as a member or sign in with it. (b) SQL editor: `insert into public.engine_identity (login_id, note) values ('<that user id>', 'engine');` then `select count(*) from public.engine_identity;` → 1. (c) GitHub → Settings → Secrets → Actions: `ENGINE_EMAIL`, `ENGINE_PASSWORD`. (d) Next round's log says "sign-in: engine login". Details: docs/ENGINE-CREDENTIALS.md §4 |
| 4 | **ZipRecruiter** | 2 min | Official read-only job feed | GitHub → Settings → Variables → Actions: `ZIPRECRUITER` = `on`; tick ZipRecruiter under sources. The next feeds run prints "answered" or "refused" (it refused GitHub's runners with HTTP 403 on 27 Nov; if refused again it stays off by itself) |
| 5 | Adzuna key (free) | 5 min | More postings | developer.adzuna.com → sign up → GitHub secrets `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` |
| 6 | Jooble key (free) | 3 min | More postings | jooble.org/api/about → request → secret `JOOBLE_KEY` |
| 7 | USAJOBS key (free) | 5 min | Federal postings | developer.usajobs.gov → request → secrets `USAJOBS_KEY` (and `USAJOBS_EMAIL` if issued to another address) |
| 8 | OpenAI partnership | your pace | Members' ChatGPT plans can only power ApplyNow after OpenAI approves a hosted app | https://openai.com/form/sign-in-with-chatgpt-interest/ (you are applying) |
| 9 | Optional switches | 1 min each | See docs/OWNER-DECISIONS-2026-12-03.md items 3–8 | `QZ_I9_ABILITY`, `QZ_BLANK_FIRM`, Ashby mode, seed boards |

Per-member consent that each member gives for themselves (never the owner on their behalf): Gmail connection, own
AI keys and per-task paid help, calling accounts, delegated assessments, voluntary self-identification.
