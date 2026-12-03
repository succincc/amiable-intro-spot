# Operation Assurance: agent NEXUS (connected AI and native platform connections) tracker

Branch `asr/nx` (from main 6522747). Times UTC, 3 Dec 2026. Research increment only; no code, no
migration, no workflow change. Details and quotes: docs/NEXUS-2026-12-03.md.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| N1 | Bring Your Own AI: ChatGPT plan (Sign in with ChatGPT) powering our backend | official docs quoted; qualify or not; cost; token lifetime, refresh, limits | research done: **externally restricted** under open-source self-serve (runtime and token storage must be under the user's control); **needs OpenAI authorization** as a remotely hosted / private client (owner: interest form). Not built (no placeholder) | NEXUS doc "Does ApplyNow qualify", "Token lifetime"; OpenAI hosts unreachable here, quotes second-hand and marked |
| N2 | Claude account linking | official docs quoted | research done: **externally restricted** (read directly on code.claude.com) | NEXUS doc "Claude" |
| N3 | Member's own Anthropic API key | classify | **optional cost**; not built (no new features; mode D already covers an own OpenAI key) | NEXUS doc item 5 |
| N4 | Board connectors through a member's AI account | distinguish AI authentication / inference / connector authorization | research done: **no** supported access for our backend, for ChatGPT or Claude | NEXUS doc "Connectors" table; MCP connector doc read directly |
| N5 | Provider abstraction inventory | no parallel system | done: free models (ownkey/provision/modelpace) then in-house; mode C off (`connectedAvailable: false`), mode D opt-in; unchanged | `resumemode.mjs chooseMode`, `ownkey.mjs`, `resumemode.functions.ts` |
| N6 | Connect/Disconnect, encrypted storage, refresh, fallback, tests, Lovable prompt | only if officially supported | **not built by design** (brief: if restricted, document and stop). Continuation design in the NEXUS doc | n/a |
| N7 | Certification | gate-env green on asr/nx | see hand-back (docs-only diff) | checks.yml run on asr/nx |

## NEXUS 2 (branch asr/nx2): system-wide intelligence

Rows G23 to G32 are in docs/NEXUS-INTELLIGENCE-2026-12-03.md section 8 (router `airouter.mjs`, Anthropic key for mode D, `sharedintel.mjs`, tier map, verdicts).

## NEXUS 3 (branch asr/nx3): router system-wide, shared intelligence persisted

G28–G31 updated in docs/NEXUS-INTELLIGENCE-2026-12-03.md section 8; details in section 9.
