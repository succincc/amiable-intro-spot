# Genesis: communications, calendar and the experimental representative (status, 3 Dec 2026)

All of this is optional, member-paid where it costs anything, and OFF until the member turns it on.

## ApplyNow Phone
- **Today (built, existing):** outbound calls through the member's own ElevenLabs Conversational AI account on the member's
  own Twilio number (src/lib/dial.server.ts, calling.functions.ts). Billed by those services to the member. The agent
  states only confirmed facts and offers only free calendar windows; one call per application, quiet hours respected.
- **Inbound (designed, NOT built today):** ElevenLabs agents can answer calls on an imported Twilio number, so the same
  number can take inbound calls. Needed: a post-call webhook route (signed), employer/vacancy matching from the caller's
  number and words, a per-member summary e-mail (who, position, purpose, questions and answers, interview requested?,
  next action, contact, transcript where permitted), spam filtering, voicemail fallback, missed-call notice, and a
  spending limit. Disclosure is mandatory: the agent says it is the member's authorized AI assistant. Recording and
  transcription only with the notice required where the caller is (two-party-consent states included).
- **Voice personalization:** ElevenLabs voice cloning exists; it needs the member's explicit, recorded consent and a
  disclosure on every call. Not built; off.
- Reason not built by noon: it handles real employer calls in the member's name; it needs its own certification (synthetic
  calls, consent notices, cost limits) before any member uses it.

## Calendar and interviews
- **Today (built):** calendar connection with free/busy only, offered windows held per employer, interview times added only
  when they match an offered window (calendar.server.ts, dial.server.ts).
- **Designed:** interview type recognition (phone, video, in person, recruiter screen, assessment invitation) from the
  inbox classifier, conflict detection, a preparation brief from the posting + employer page + verified resume, reminders.
  Not fabricating availability or commitments is already enforced by the offered-window rule.

## Experimental digital career representative
- Not built. Kept out of beta. Any future version: consented enrollment of voice/appearance, disclosed as AI, never used in
  interviews or assessments that require the candidate personally, disabled by default.
