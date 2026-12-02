/**
 * wfcheck.mjs: every workflow file read as GitHub reads it, before a push
 * can make one unreadable (docs/CI-AUDIT.md).
 *
 * On 1 Dec a second `concurrency:` key in natcat.yml made the file invalid
 * YAML for GitHub: every start of it became a run named
 * ".github/workflows/natcat.yml" with no jobs, and nothing in the checks
 * said so. This reads each file with a strict YAML parser (a duplicated key
 * is an error, as it is for GitHub) and then checks what GitHub checks
 * before it starts anything (actionlint-style, offline, no download):
 *
 *   shape       top-level keys GitHub knows; `on` and `jobs`; each job has
 *               `runs-on` (or `uses`) and steps; each step one of run/uses
 *   references  `needs` names a job of the file; step ids unique in a job;
 *               `inputs.x` / `github.event.inputs.x` names a declared input
 *   limits      at most 25 workflow_dispatch inputs; cron has five fields;
 *               `${{` and `}}` balanced in every value
 *   rules       no `secrets.` in an `if:` (GitHub refuses it); every action
 *               pinned to a version
 *
 * and this repository's own isolation rules (docs/RESILIENCE.md,
 * "Development isolation"):
 *
 *   fence       a production secret (sign-in, engine key, seal and state
 *               keys) is handed over only to a run from main, except the
 *               read-only verify path
 *   groups      a workflow that holds a production secret waits in dev-prod
 *               when run from a branch, and never cancels a run in progress
 *
 * Usage: node wfcheck.mjs [dir]    (exit 1 when any file fails)
 * Prints file names, rule names and counts only.
 */
import fs from "node:fs";
import path from "node:path";
import { guardLogs } from "./quiet.mjs";

export const PROD_SECRETS = ["APPLYPILOT_EMAIL", "APPLYPILOT_PASSWORD", "ENGINE_EMAIL", "ENGINE_PASSWORD", "ENGINE_API_KEY", "SEAL_KEY", "SEAL_KEY_PREVIOUS", "QUICK_STATE_KEY"];
/** The one workflow a branch run may take production secrets in: read-only (verify.yml's job env). */
export const READ_ONLY_PATHS = ["verify.yml"];
const TOP = new Set(["name", "run-name", "on", "permissions", "env", "defaults", "concurrency", "jobs"]);
const JOB = new Set(["name", "needs", "permissions", "if", "runs-on", "environment", "concurrency", "outputs", "env", "defaults", "steps", "timeout-minutes", "strategy", "continue-on-error", "container", "services", "uses", "with", "secrets", "snapshot"]);
const STEP = new Set(["id", "if", "name", "uses", "run", "working-directory", "shell", "with", "env", "continue-on-error", "timeout-minutes"]);
const MAX_INPUTS = 25;
/**
 * GitHub's limit on one string that carries an expression (a step's whole script counts as one string once it
 * holds a single \${{ }}): past it the file is not read at all, every trigger stops, and a push makes a failed run
 * named after the file (watch.yml on a branch, 2 Dec 2026: 22,235 characters). Kept a little under, for safety.
 */
export const MAX_EXPRESSION_CHARS = 20000;

function* strings(v, at = "") {
  if (typeof v === "string") yield [at, v];
  else if (Array.isArray(v)) for (let i = 0; i < v.length; i++) yield* strings(v[i], `${at}[${i}]`);
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) yield* strings(x, at ? `${at}.${k}` : k);
}

/** Every problem with one workflow file's text, as short rule names with where. */
export function checkWorkflow(file, text, yaml) {
  const errs = [];
  const base = path.basename(file);
  let doc;
  try {
    doc = yaml.load(text, { filename: base });
  } catch (e) {
    const why = String(e?.reason ?? e?.message ?? e);
    const kind = /duplicated mapping key/.test(why) ? "a duplicated key" : /bad indentation/.test(why) ? "bad indentation" : "not valid YAML";
    return [`yaml: ${kind}${e?.mark ? ` (line ${e.mark.line + 1})` : ""}`];
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return ["shape: the file is not a mapping"];
  for (const k of Object.keys(doc)) if (!TOP.has(k)) errs.push(`shape: unknown top-level key "${k}"`);
  if (!("on" in doc)) errs.push("shape: no `on`");
  if (!doc.jobs || typeof doc.jobs !== "object" || !Object.keys(doc.jobs).length) errs.push("shape: no jobs");
  const on = doc.on && typeof doc.on === "object" && !Array.isArray(doc.on) ? doc.on : {};
  const dispatch = on.workflow_dispatch && typeof on.workflow_dispatch === "object" ? on.workflow_dispatch.inputs ?? {} : {};
  const called = on.workflow_call && typeof on.workflow_call === "object" ? on.workflow_call.inputs ?? {} : {};
  const declared = new Set([...Object.keys(dispatch ?? {}), ...Object.keys(called ?? {})]);
  if (Object.keys(dispatch ?? {}).length > MAX_INPUTS) errs.push(`limits: ${Object.keys(dispatch).length} workflow_dispatch inputs (GitHub takes at most ${MAX_INPUTS})`);
  for (const s of [].concat(on.schedule ?? [])) {
    const cron = String(s?.cron ?? "").trim();
    if (cron.split(/\s+/).length !== 5) errs.push(`limits: cron "${cron}" does not have five fields`);
  }
  for (const [at, v] of strings(doc)) {
    const open = (v.match(/\$\{\{/g) ?? []).length;
    const close = (v.match(/\}\}/g) ?? []).length;
    if (open > close) errs.push(`expression: unclosed \${{ at ${at}`);
    if (open > 0 && v.length > MAX_EXPRESSION_CHARS) errs.push(`limits: ${at} is ${v.length} characters and carries an expression (GitHub reads at most 21000; keep it under ${MAX_EXPRESSION_CHARS}, or pass the value through env)`);
    if (declared.size || on.workflow_dispatch !== undefined) {
      for (const m of v.matchAll(/\$\{\{([^}]*)\}\}/g)) {
        for (const r of m[1].matchAll(/(?:github\.event\.inputs|(?<![\w.])inputs)\.([A-Za-z_][\w-]*)/g)) {
          if (!declared.has(r[1])) errs.push(`references: input "${r[1]}" at ${at} is not declared`);
        }
      }
    }
  }
  const jobs = doc.jobs && typeof doc.jobs === "object" ? doc.jobs : {};
  for (const [name, job] of Object.entries(jobs)) {
    if (!job || typeof job !== "object") { errs.push(`shape: job ${name} is not a mapping`); continue; }
    for (const k of Object.keys(job)) if (!JOB.has(k)) errs.push(`shape: job ${name} has unknown key "${k}"`);
    if (!job["runs-on"] && !job.uses) errs.push(`shape: job ${name} has no runs-on`);
    if (!job.uses && !Array.isArray(job.steps)) errs.push(`shape: job ${name} has no steps`);
    for (const n of [].concat(job.needs ?? [])) if (!(n in jobs)) errs.push(`references: job ${name} needs "${n}", which is not a job here`);
    if (typeof job.if === "string" && /\bsecrets\./.test(job.if)) errs.push(`rules: job ${name} reads a secret in its if (GitHub refuses it)`);
    const ids = new Set();
    for (const [i, st] of (Array.isArray(job.steps) ? job.steps : []).entries()) {
      const where = `job ${name} step ${i + 1}`;
      if (!st || typeof st !== "object") { errs.push(`shape: ${where} is not a mapping`); continue; }
      for (const k of Object.keys(st)) if (!STEP.has(k)) errs.push(`shape: ${where} has unknown key "${k}"`);
      if (("run" in st) === ("uses" in st)) errs.push(`shape: ${where} must have exactly one of run and uses`);
      if (st.id) { if (ids.has(st.id)) errs.push(`references: ${where} repeats id "${st.id}"`); ids.add(st.id); }
      if (typeof st.if === "string" && /\bsecrets\./.test(st.if)) errs.push(`rules: ${where} reads a secret in its if (GitHub refuses it)`);
      if (typeof st.uses === "string" && !st.uses.startsWith("./") && !st.uses.startsWith("docker://") && !/@[\w.-]+$/.test(st.uses)) errs.push(`rules: ${where} uses an action with no version`);
    }
  }
  // This repository's isolation rules.
  const prodRefs = [...text.matchAll(/\$\{\{([^}]*\bsecrets\.([A-Z_0-9]+)[^}]*)\}\}/g)].filter((m) => PROD_SECRETS.some((k) => new RegExp(`\\bsecrets\\.${k}\\b`).test(m[1])));
  // apx/sec (1 Dec 2026): fenced means the secret is on the main side of the `&&` only; nothing
  // after the first top-level `||` (the branch side) names a secret.
  const fenced = (e) => {
    const m0 = /^\s*github\.ref == 'refs\/heads\/main' && /.exec(e);
    if (!m0) return false;
    // The main side runs to the first `||` outside brackets; the rest is what a branch run gets.
    const rest = e.slice(m0[0].length);
    let depth = 0, k = 0;
    for (; k < rest.length; k++) {
      if (rest[k] === "(") depth++;
      else if (rest[k] === ")") depth--;
      else if (depth === 0 && rest.startsWith("||", k)) break;
    }
    return !/\bsecrets\./.test(rest.slice(k));
  };
  // apx/sec (1 Dec 2026): on the read-only path only the sign-in may go unfenced;
  // the engine, seal and state keys can write, seal or send mail, so they never do.
  const SIGN_IN_ONLY = ["APPLYPILOT_EMAIL", "APPLYPILOT_PASSWORD"];
  const writeKeys = (m) => PROD_SECRETS.filter((k) => !SIGN_IN_ONLY.includes(k)).some((k) => new RegExp(`\\bsecrets\\.${k}\\b`).test(m[1]));
  if (prodRefs.length && READ_ONLY_PATHS.includes(base)) {
    for (const m of prodRefs.filter(writeKeys)) {
      if (!fenced(m[1])) errs.push(`fence: a production key that can write is handed to branch runs on the read-only path (${m[0].replace(/\s+/g, " ").slice(0, 90)})`);
    }
  }
  if (prodRefs.length && !READ_ONLY_PATHS.includes(base)) {
    for (const m of prodRefs) {
      if (!fenced(m[1])) errs.push(`fence: a production secret is handed to branch runs (${m[0].replace(/\s+/g, " ").slice(0, 90)})`);
    }
  }
  // fin/eng (scoped engine credentials, docs/ENGINE-CREDENTIALS.md): wherever the owner's sign-in is
  // passed, the engine login's two secrets are passed beside it, each main-only (fenced) even on the
  // read-only path, so a job can never sign in with one and lack the other.
  const count = (k) => (text.match(new RegExp(`\\bsecrets\\.${k}\\b`, "g")) ?? []).length;
  const owners = count("APPLYPILOT_PASSWORD");
  if (owners && (count("ENGINE_EMAIL") !== owners || count("ENGINE_PASSWORD") !== owners)) errs.push(`engine: the owner's sign-in is passed ${owners} times, the engine login's ENGINE_EMAIL ${count("ENGINE_EMAIL")} and ENGINE_PASSWORD ${count("ENGINE_PASSWORD")}`);
  if (prodRefs.length) {
    const c = doc.concurrency;
    const group = typeof c === "string" ? c : String(c?.group ?? "");
    if (!/dev-prod/.test(group)) errs.push("groups: holds a production secret but a branch run does not wait in dev-prod");
    if (c && typeof c === "object" && c["cancel-in-progress"] !== false && c["cancel-in-progress"] !== undefined) errs.push("groups: a production workflow must never cancel a run in progress");
  }
  return errs;
}

export async function checkDir(dir) {
  const yaml = (await import("js-yaml")).default;
  const files = fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort();
  const results = files.map((f) => [f, checkWorkflow(f, fs.readFileSync(path.join(dir, f), "utf8"), yaml)]);
  return results;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  guardLogs();
  const dir = process.argv[2] ?? new URL("./.github/workflows/", import.meta.url).pathname;
  const results = await checkDir(dir);
  let bad = 0;
  for (const [f, errs] of results) {
    if (!errs.length) continue;
    bad++;
    for (const e of errs) console.log(`${f}: ${e}`);
  }
  console.log(`wfcheck: ${results.length} workflow files, ${bad} with problems`);
  process.exit(bad ? 1 : 0);
}
