/**
 * qzreplay.mjs: the read-only Question Zero replay (Vanguard final release verification, owner's authorization of
 * 4 Dec 2026). One person's parked applications, read ONCE per code tree, settled by:
 *
 *   A  main          the certified code (a checkout of main at QZ_BASE_DIR), as production runs it
 *   B  corrections   the reconciled code with the I-9 decision and best fit both off: code corrections alone
 *   C  + I-9         B with the owner's decision of 4 Dec (I-9 ability answered from the stated work authorization)
 *   D  + best fit    C with best fit (bestfit.mjs): the reconciled code as it would run
 *   E  + "none"      D with the standing answer "employers not on your resume" = "none", IN MEMORY ONLY: what one
 *                    answer of the person's would add (hypothetical; never written, never assumed elsewhere)
 *
 * Each through the pass's own counting (resolvePass, dryRun: no release; keep: false: no record of the pass), so the
 * numbers are the scheduled pass's. Reads only: a GET of the person's own rows (as the pass reads them), no database
 * function, no model (the pass asks none); under verify.yml from a branch every table write to production is refused
 * before it leaves the process (budget.mjs readOnlyRefusal). Prints counts only (quiet.mjs guardLogs).
 *
 *   node forusers.mjs qzreplay.mjs        (QZ_BASE_DIR: the main checkout; without it, A is skipped)
 */
import path from "node:path";
import { pathToFileURL } from "node:url";
import { guardLogs } from "./quiet.mjs";

guardLogs();
process.env.RESOLVEALL_IMPORT_ONLY = "1";

const count = (r) => ({ postings: r.postings, questions: r.items, settled: r.resolved, open: r.items - r.resolved, releasable: r.releasable, leftItems: r.remaining.length });
const line = (tag, c) => `qz replay ${tag}: postings ${c.postings}; questions ${c.questions}; settled ${c.settled}; open ${c.open}; postings wholly settled and releasable ${c.releasable}; one-time items left ${c.leftItems}`;
const diff = (a, b) => `settled ${b.settled - a.settled >= 0 ? "+" : ""}${b.settled - a.settled}, releasable ${b.releasable - a.releasable >= 0 ? "+" : ""}${b.releasable - a.releasable}`;

async function withEnv(vars, fn) {
  const before = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  Object.assign(process.env, vars);
  try { return await fn(); } finally { for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
}

async function main() {
  const RA = await import("./resolveall.mjs");
  const db = await RA.signedIn();
  const rules = await RA.ruleHeldOf(db).catch(() => null);
  const ruleHeld = rules?.fixed ?? null;
  // Each pass on its own copy of the record's rows: one reading never changes another's.
  const copy = (r) => ({ ...r, jobs: (r.jobs ?? []).map((j) => ({ ...j })), ctx: { ...r.ctx, profile: { ...(r.ctx?.profile ?? {}) } } });
  const pass = (lib, record, vars) => withEnv(vars, () => lib.resolvePass({ db, record: copy(record), ruleHeld, dryRun: true, keep: false, foundation: false }));
  const out = {};

  // A: main, its own reading of the record, with production's own I-9 setting (the step passes the repository variable).
  const baseDir = process.env.QZ_BASE_DIR ? path.resolve(process.env.QZ_BASE_DIR) : null;
  if (baseDir) {
    try {
      const BASE = await import(pathToFileURL(path.join(baseDir, "resolveall.mjs")).href);
      const recA = await BASE.readRecord(db, {});
      if (recA) out.A = count(await pass(BASE, recA, {}));
    } catch (e) { console.log(`qz replay main: not measured (${String(e?.name ?? "error")})`); }
  }

  const rec = await RA.readRecord(db, {});
  if (!rec) { console.log("qz replay: no profile yet"); return; }
  out.B = count(await pass(RA, rec, { QZ_I9_ABILITY: "0", QZ_BESTFIT: "0" }));
  out.C = count(await pass(RA, rec, { QZ_I9_ABILITY: "1", QZ_BESTFIT: "0" }));
  const D = await pass(RA, rec, { QZ_I9_ABILITY: "1", QZ_BESTFIT: "1" });
  out.D = count(D);
  const bestFitItems = (D.plans ?? []).reduce((n, { plan }) => n + plan.items.filter((i) => i.path === "resolve:bestfit").length, 0);

  // E: one hypothetical answer, in memory only, and only where the person has not said it.
  const said = rec.ctx?.profile?.standing_answers?.unlisted_employers?.value;
  if (!String(said ?? "").trim()) {
    const hyp = { ...rec, ctx: { ...rec.ctx, profile: { ...rec.ctx.profile, standing_answers: { ...(rec.ctx.profile.standing_answers ?? {}), unlisted_employers: { value: "none", at: new Date().toISOString() } } } } };
    out.E = count(await pass(RA, hyp, { QZ_I9_ABILITY: "1", QZ_BESTFIT: "1" }));
  }

  if (out.A) console.log(line("A main (certified)", out.A));
  console.log(line("B reconciled, code corrections only", out.B));
  console.log(line("C + owner's I-9 decision (4 Dec)", out.C));
  console.log(line("D + best fit (reconciled as it would run)", out.D));
  console.log(`qz replay D: best-fit answers ${bestFitItems}`);
  if (out.E) console.log(line("E + hypothetical 'employers not on your resume' = none (memory only)", out.E));
  else console.log(`qz replay E: not run ("employers not on your resume" is already answered)`);
  if (out.A) console.log(`qz replay attribution: code corrections (A->B) ${diff(out.A, out.B)}; I-9 decision (B->C) ${diff(out.B, out.C)}; best fit (C->D) ${diff(out.C, out.D)}${out.E ? `; hypothetical member answer (D->E) ${diff(out.D, out.E)}` : ""}`);
  console.log("qz replay: nothing written (dry run, no pass record; read-only guard in force where the workflow sets it)");
}

main().catch((e) => { console.log(`qz replay: failed (${String(e?.message ?? e).replace(/[^a-z0-9 :()_-]/gi, " ").slice(0, 100)})`); process.exit(1); });
