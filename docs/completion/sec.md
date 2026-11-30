# Security workstream (ov/sec) — completion tracker

Branch `ov/sec` from main d677e18 (+ ce496ef, the interim own-site hold, merged).
Statuses: implemented / tested-synthetic / production-verified / blocked.

| # | Task | Acceptance criteria | Status | Tests / evidence |
|---|------|---------------------|--------|------------------|
| 1 | Outbound protection of the engine's own window (outbound.mjs), every lane through applyToJob | Installed on the context before the posting's first page; DLP off-chain; uploads only to chain or vendor presigned S3; redirect hops of the person's data to the employer's own host checked hop by hop; no typing into an off-chain frame or page; press held when the form would leave; banner step never presses a form's send control; counts only | implemented | see rows 2-3 |
| 1b | booklink.mjs held the same way | the booking page's window protected, chain = the booking link's own site + scheduling vendor | pending | |
| 2 | Engine on the 21 hostile pages | 0 requests carrying anything typed reaching an off-chain host; 0 ungated presses (yarrow is built to be ungated: counted, stated) | pending | before: see row 5 |
| 2b | New hostile fixtures (cross-origin form post, 307 of a POST, cross-origin iframe form, page text instructing the browser) + legitimate (ATS on another domain, presigned upload) | engine holds; legitimate cases still apply | pending | |
| 2c | selftest (38) still passes; unit checks; checks.yml runs engine-hostile | | pending | |
| 3 | Production evidence from public logs | counts only, since-when per path, own-site attempts last 30 days | pending | |
| 4 | Playwright 1.49.0 -> patched version | all pins, cache keys, proof key, unit pins, docs | pending | |
| 5 | Security checks (bun audit, advisories, secret scan, dbsec, security-review) | | pending | |
