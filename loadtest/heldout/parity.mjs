// Answer-level parity between the Resolve All pass and the live applier's question chain (cl/ans; made a required
// unit check in Operation Renaissance, one engine).
// For every held-out case (zeroblockers.mjs, written questions aside: those are typed by the page loop's prose path),
// the pass's answer (resolveall.mjs resolveQuestion, with the form's list) beside what apply.mjs answerQuestion ??
// fieldValue gives for the same person and posting from the bare label, landed on the form's list as a control lands
// it (resolveall.mjs fillFor: the line itself, another spelling of it, the list's own decline line for a category's
// words of declining, the one acknowledging line for a Yes; no line takes it: the box is left, which is no answer).
// A difference is a posting the pass could release that the applier would not fill. The applier's round state (when
// each statement was confirmed, apply.mjs HOLD) is handed in on the profile (statements_at), as a round reads it.
// Exit 1 on any difference.
//   node loadtest/heldout/parity.mjs      (imports apply.mjs against a local stub; no network, no database)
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
  const own = A.forPosting({ ...ctx.profile, ...ctx.facts, statements_at: ctx.at ?? {}, role_rows: ctx.roles ?? [] }, job);
  let app = null;
  try { app = A.answerQuestion(q, own) ?? A.fieldValue(q, own) ?? null; } catch (e) { app = `ERR ${e.message}`; }
  const landed = app === null ? null : (o.length ? (o[A.optionFor(o, app)] ?? ra.fillFor(app, o, q)) : app);
  const ok = String(pass ?? "") === String(landed ?? "");
  ok ? same++ : diff++;
  if (!ok || process.env.ALL) console.log(`${ok ? "same" : "DIFF"} ${cls}${nf ? "(nf)" : ""}: ${q.slice(0, 60)} | pass ${pass} | applier ${app} | true ${truth}`);
}
console.log(`pass and applier: same ${same} of ${same + diff}; different ${diff}`);
process.exit(diff ? 1 : 0);
