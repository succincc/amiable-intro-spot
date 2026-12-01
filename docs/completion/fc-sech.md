# fc-sech: release H = release D (origin/fc/int2 e23bbe6) + the fc/sec fixes

Cherry-picked from fc/sec (no -x lines, so every commit ends with the two attribution lines):
51d48b8 premium ledger limit (S1) -> 98f9b03; 7d5435a Gmail consent bound to the browser (S2) -> 03a6255; 6134d3e mail
header injection (S3) -> 69864bb; 0d27edc per-person isolation SQL test + loadtest step -> 10c6e07 (loadtest.yml: both
steps kept); 6a0f79e board-token SSRF (S4) + mock2 harness -> de3a344; c57b175 public portfolio values (S10) -> 527094b;
f11cd71 mock STOP step + rankcheck -> 188d4d0.

New here:
| # | Item | Status | Evidence |
|---|------|--------|----------|
| S7 | Emailed codes/links (vcode strict path) only when the topmost Authentication-Results (Gmail's, mx.google.com) shows dmarc=pass for a From domain of the portal's or spf=pass for an envelope sender on it | built, tested-isolated (6761e2f) | fixtures: 5 spoofs refused (DMARC fail, no header, sender-written header, pass for another domain, softfail), SPF-only pass accepted; every earlier fixture and both held-out sets unchanged; vcode.test.ts 10/10. The older path (findVerificationCode, used while VCODE_STRICT is off) checks no sender at all. |
| R4 | placeDecisive: among applications with the named title, the one whose employer's full name or place the message also names is placed; two it cannot tell apart stay with none | built, tested-isolated (36adffb) | mailstatus-distinct.test.ts 4/4; every mail/classify/email vitest 268 pass; mock journey: rejections placed 4/4, unplaced 0 (was 0/4 placed) |
| Rule 7 | Mock journey without any standing authorization (6f8a8e4; MOCK_STANDING=1 to compare) | tested-isolated | 10/10 ordinary applications sent and matched on the employer's record without one (fc/sec before c057b28: 0/10) |

## Readiness on release H (isolated stack, the same five fictional candidates)
- mock.mjs (engine), no standing authorization: 10/10 ordinary applications sent and matched on the employer's own
  record, 0 duplicates, 0 to the wrong person, 0 human-check or broken pages sent; rejections placed 4/4 (unplaced 0);
  receipts, interviews, offer, assessment filed; STOP: 3 candidates still present, a fresh queued posting each left
  unopened and unsent by a whole round. exit 0.
- mock2.mjs (panel UI): 85/85 steps ok; gate refusedNonTest 0; removal leaves nothing.
- Unexpected interventions: 10 for 5 people (2 each), down from 19: R1 home city/state or remote only (5) and R2 the two
  U.S. work questions (5), both UI (Lovable prompts in docs/completion/fc-sec.md). R3 (privacy notice) gone with rule 7;
  R4 (rejection unplaced) fixed (36adffb).

## Certification (6f8a8e4)
- Local: unit 1101/1101, tsc 0, engine eslint 0, every mail/classify/email/vcode/reply/urgent/receipt vitest (268 pass,
  14 skipped: need the live stack), google-state, google-callback, gmail-headers, discover-token, visibility-public.
- GitHub: checks 46595845686 success; loadtest 46595849241 success (sec-isolation: 21 ok lines); e2e
  with_migrations=true 46597006682 success.
