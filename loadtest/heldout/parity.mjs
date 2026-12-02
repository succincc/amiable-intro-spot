// cl/ans (closure): answer-level parity between the Resolve All pass and the live applier's question chain.
// For every held-out case (zeroblockers.mjs, written questions aside: those are typed by the page loop's prose path),
// the pass's answer (resolveall.mjs resolveQuestion) beside what apply.mjs answerQuestion ?? fieldValue gives for the
// same person and posting, mapped onto the form's list as the applier maps it (optionFor). A difference is a posting
// the pass could release that the applier would not fill. Known, page-level and not a gap: an acknowledgement the
// applier ticks ("Yes" -> the box), a self-identification decline mapped onto the form's own decline line, and the
// group wording of prior employment, whose statement time the applier reads from its round state (HOLD), not set here.
//   node loadtest/heldout/parity.mjs      (imports apply.mjs against a local stub; no network, no database)
// Parity probe: the pass's answer vs what the applier's question chain gives (apply.mjs answerQuestion ?? fieldValue ?? lastResort).
const root = process.argv[2] ?? new URL("../..", import.meta.url).pathname.replace(/\/$/, "");
import http from "node:http";
const server = http.createServer((req, res) => { res.setHeader("content-type", "application/json"); res.end(req.url.includes("/auth/v1/token") ? JSON.stringify({ access_token: "t", refresh_token: "r", expires_in: 3600 }) : "[]"); });
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
Object.assign(process.env, { APPLY_SELFTEST: "1", SUPABASE_URL: base, SUPABASE_ANON_KEY: "x", APPLYPILOT_EMAIL: "x@example.com", APPLYPILOT_PASSWORD: "x", APP_URL: base, ENGINE_API_KEY: "x", DRY_RUN: "true", RESOLVEALL_IMPORT_ONLY: "1" });
const A = await import(`${root}/apply.mjs`);
const zb = await import(`${root}/loadtest/heldout/zeroblockers.mjs`);
const ra = await import(`${root}/resolveall.mjs`);
const { CASES, ctxFor } = zb;
let same = 0, diff = 0;
for (const [cls, , q, o, firm, truth, nf] of CASES) {
  if (cls === "written") continue;
  const ctx = ctxFor(firm, nf === "nofacts");
  const r = ra.resolveQuestion(q, o, { ...ctx, fieldRelease: true });
  const pass = r.source === "person" ? null : r.answer ?? null;
  const job = { company: firm, location: "Trenton, NJ", source: ctx.posting.source, url: ctx.posting.url };
  const own = A.forPosting({ ...ctx.profile, ...ctx.facts }, job);
  let app = null;
  try { app = A.answerQuestion(q, own) ?? A.fieldValue(q, own) ?? null; } catch (e) { app = `ERR ${e.message}`; }
  const ok = String(pass ?? "") === String(app ?? "") || (pass && app && o.length && o[A.optionFor(o, app)] === pass);
  ok ? same++ : diff++;
  if (!ok || process.env.ALL) console.log(`${ok ? "same" : "DIFF"} ${cls}${nf ? "(nf)" : ""}: ${q.slice(0, 60)} | pass ${pass} | applier ${app} | true ${truth}`);
}
console.log({ same, diff });
process.exit(0);
