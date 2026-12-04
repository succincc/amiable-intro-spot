# Operation Vanguard — Checkpoint 6: Phone 2.0

## Architecture Decision (Reuse + Open-Source-First Evaluation)

Phone 2.0 upgrades ApplyNow's existing calling engine (`src/lib/caller.ts`, `src/lib/dial.ts`, `src/lib/dial.server.ts`) rather than introducing a parallel voice stack.

### Open-Source Evaluation: LiveKit Agents vs Pipecat vs Existing BYOK Adapter

| Option | Source & License | Runtime & Hosting Requirements | Operating Cost | Checkpoint 6 Decision |
|---|---|---|---|---|
| **Existing BYOK ElevenLabs + Twilio adapter** (`dial.server.ts`) | In-repo TypeScript | Runs inside existing TanStack Start / Cloudflare Workers cron tick; zero extra servers | **$0 mandatory cost** to ApplyNow; optional member BYOK billing only when explicitly enabled | **Retained and upgraded.** Eliminates extra infrastructure while closing turn-taking, outcome, suppression, and integration gaps. |
| **LiveKit Agents (`livekit/agents-js`)** | Node.js / TypeScript, Apache-2.0 | Requires a persistent WebSocket/media worker service plus LiveKit telephony (SIP/PSTN) hosting | Framework is OSS; live PSTN telephony, worker compute, and STT/LLM/TTS inference are metered | **Deferred.** Best candidate only if future live acoustic testing proves hosted turn-taking/DTMF insufficient. |
| **Pipecat (`pipecat-ai/pipecat`)** | Python ≥ 3.11, BSD-2-Clause | Requires a separate Python audio service, NumPy/ONNX/WebSocket runtime, and telephony transport | Framework is OSS; requires separate Python hosting plus metered telephony and model inference | **Not adopted.** Larger architectural expansion with no immediate benefit over Node/TS or existing adapter. |

## Implemented Phone 2.0 Upgrades

1. **Natural Conversational Capabilities (`src/lib/caller.ts`, `src/lib/dial.ts`)**:
   - Explicit turn-taking and silence timeouts in `agentConfig()` (`turn_timeout: 7`, `silence_end_call_timeout: 20`, `mode: "turn"`, `disable_first_message_interruptions: true`, `max_duration_seconds: 240`), automatically propagating via `agentVersion()` PATCH.
   - Recruiting/HR/hiring IVR menu prioritization in `menuKey()` ahead of generic operator/customer-service options.
   - In-call context retention (`contactName`, `department`, `transferCount`, `interruptedCount`, `referralEmail`, `referralPhone`, `doNotCall`, `wrongNumber`) so transfers do not repeat the full pitch and barge-ins answer immediately without restarting the opening.
   - Expanded voicemail, wrong-number, recruiting-referral, and do-not-call recognition while preserving strict non-impersonation and automated-representative disclosure.
   - Structured 12-state outcome classification in `readCall()` (`interview_agreed`, `time_suggested_unoffered`, `callback_requested`, `recruiting_referral`, `voicemail`, `spoke_reviewing`, `declined`, `do_not_call`, `no_consent`, `wrong_number`, `no_answer`, `failed`) while keeping backward-compatible `state` values.

2. **Employment Acquisition Integration (`src/lib/dial.server.ts`)**:
   - **Member knowledge**: `verifiedMe()` reads verified non-sensitive facts from `candidate_knowledge` (strictly filtering out SSN, DOB, salary, EEO, bank, and unconfirmed defaults).
   - **Employer intelligence & outreach awareness**: loads matching `companies` (ATS/portal) and prior `outreach` records to enrich `employer_context` without external calls.
   - **Activity & evidence**: records `call_placed` and `call_completed` lifecycle events in `job_events` with structured outcomes.
   - **Follow-up workflow**: notifies the member via Gmail (`sendToSelf`) on recruiting referrals and callback requests (never auto-emailing employers).
   - **Real-time START/STOP & safety**: re-checks `profile.autopilot` and `profile.calls_enabled` before every individual call placement; reserves `call_state: "calling"` before dialing and rolls back to `null` on provider failure; durably suppresses future calls to any phone or company marked `DO_NOT_CALL`, `NO_CONSENT`, or `WRONG_NUMBER`.

## Operating Costs & Zero Mandatory Cost

- ApplyNow's free employment acquisition engine (discovery, tailoring, applying, Question Zero, Gmail sync, scheduling) remains 100% functional with calling turned off ($0 mandatory cost).
- Calling remains opt-in BYOK (member's own ElevenLabs + Twilio accounts billed directly to the member when explicitly connected and enabled).

## Unresolved Blockers / Live Verification Boundary

- No real external phone calls were placed (per Checkpoint 6 authorization). Real acoustic barge-in latency, carrier voicemail detection, live DTMF keypad execution, and live Twilio/ElevenLabs provider traces remain unverified until a controlled, consented live-call authorization is granted.