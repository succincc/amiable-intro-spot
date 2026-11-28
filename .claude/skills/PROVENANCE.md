# Agent skills kept in this repository

Copied unchanged from their upstream repositories after a security review on
28 Nov 2026, so that every Claude Code session that opens this repository has
them, as reviewed. They are guidance for the agent working on this code; the
application does not load or depend on them.

| Skill | Upstream | Path | Commit reviewed | Licence |
| --- | --- | --- | --- | --- |
| find-skills | github.com/vercel-labs/skills | skills/find-skills | e7fd0e9e52f029fe87729d8185cb8caf7049f678 | MIT (LICENSE, copied) |
| supabase-postgres-best-practices | github.com/supabase/agent-skills | skills/supabase-postgres-best-practices | c9be0e931b7930f7d02126d04774d904c381e7d7 | MIT (LICENSE, copied) |
| vercel-react-best-practices | github.com/vercel-labs/agent-skills | skills/react-best-practices | 5a37a6329fbad3666c3207392a6a7c0110e92efb | MIT (stated in the upstream README) |
| web-design-guidelines | github.com/vercel-labs/agent-skills | skills/web-design-guidelines | 5a37a6329fbad3666c3207392a6a7c0110e92efb | MIT (stated in the upstream README); its bundled rules from github.com/vercel-labs/web-interface-guidelines, MIT (LICENSE-web-interface-guidelines, copied) |
| systematic-debugging | github.com/obra/superpowers | skills/systematic-debugging | 22f0b463e7a5e579904dd6211a520321035526f7 | MIT (LICENSE, copied) |
| security-best-practices | github.com/openai/skills | skills/.curated/security-best-practices | 49f948faa9258a0c61caceaf225e179651397431 | Apache-2.0 (LICENSE.txt, shipped with the skill) |

Files added here and not upstream: each `LICENSE` above (the copied licence,
or a note pointing to the upstream statement), `references/LICENSE-web-interface-guidelines`,
this file and `CHECKSUMS.sha256`.

## What the review found

- Markdown only (one JSON metadata file): no scripts, executables, hooks or
  extra tool permissions; no reads of credentials, `.env` or keys; no text
  addressed to overriding the agent's instructions; no download-and-run.
- `web-design-guidelines` reads only its bundled rules; their SHA-256 matched
  the pin in its SKILL.md.
- `systematic-debugging`: guidance plus one optional script (find-polluter.sh,
  which only reruns local tests when called) and a TypeScript example; no
  network. Chosen for its root-cause-first rule and condition-based waiting.
- `security-best-practices`: Markdown references (React, TypeScript, Next.js,
  Express, general web) and a metadata file for another agent; it asks before
  fixing and follows the project's own commit and test flow.
- `find-skills` suggests installing further skills with `-y` once the person
  wants one. Any skill it finds is reviewed the same way before it is added.

## Keeping them as reviewed

`CHECKSUMS.sha256` holds the SHA-256 of every file here; `node unit.mjs`
checks it, so a changed file is a failing check, not a silent drift. To take
a newer upstream version: copy it, review the change, update the commit
above and regenerate the checksums (`sha256sum` over the files, sorted).
