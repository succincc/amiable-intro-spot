/**
 * gateenv.mjs: certification runs what production runs.
 *
 * On 2 Dec 2026 a release stopped two production rounds at the gate (46976072429, 46976973388): apply.yml's gate runs
 * `node --check` on every script and `node unit.mjs` on Node 20 BEFORE the browser library is installed, and two new
 * unit checks loaded apply.mjs, which imports playwright. checks.yml installs the library first, so every push was
 * green. This module reads the workflows as plain text (no library: it runs where nothing is installed) and says:
 *
 *   bare steps     every step of every workflow that runs a root script in a job where no package has been installed
 *                  yet (or ever), with the job's Node version
 *   uncovered      the bare steps that checks.yml's job `gate-env` does not reproduce: another Node version, or one
 *                  of the two shared checks (`node --check` on every script, `node unit.mjs`) it does not run
 *   offenders      root modules reached (through static imports) from a bare step's script that import a package at
 *                  top level: such a script cannot start there
 *
 * Usage: node gateenv.mjs          (the list, the counts; exit 1 on any uncovered step or offender)
 * Prints file names, job names, script names and counts only.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { guardLogs } from "./quiet.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FLOWS = path.join(HERE, ".github", "workflows");
/** The job in checks.yml that reproduces the bare environment. */
export const GATE_JOB = "gate-env";
/** The two shared checks a bare step may run, as the workflows spell them. */
export const SHARED = { parse: 'for f in *.mjs; do node --check "$f"; done', unit: "node unit.mjs" };

/** A step installs packages into the workspace: after it, the job is no longer bare. */
const INSTALLS = /\bnpm (?:install|ci|i)\b|\bbun install\b|\bpnpm install\b|\byarn install\b|ln -sfn [^\n]*node_modules/;

/**
 * The jobs of one workflow file, read by indentation (jobs two spaces in, steps six): each with its Node version
 * (null: the runner's own) and its steps, each step with its script lines (comments left out).
 */
export function workflowJobs(text) {
  const lines = String(text).split("\n");
  const jobs = [];
  let inJobs = false, job = null, step = null;
  for (const line of lines) {
    if (/^jobs:\s*$/.test(line)) { inJobs = true; continue; }
    if (!inJobs) continue;
    if (/^\S/.test(line)) { inJobs = false; job = null; step = null; continue; }
    const j = line.match(/^ {2}([A-Za-z0-9_-]+):\s*(?:#.*)?$/);
    if (j) { job = { name: j[1], node: null, matrixNode: [], steps: [] }; jobs.push(job); step = null; continue; }
    if (!job) continue;
    if (/^ {6}- /.test(line)) { step = { name: "", lines: [] }; job.steps.push(step); }
    const v = line.match(/^\s*node-version:\s*(.+?)\s*$/);
    // any expression (a matrix under whatever name) is "from the matrix"; one this reader cannot list is "unknown" below
    if (v) job.node = /\$\{\{/.test(v[1]) ? "matrix.node" : v[1].replace(/^["']|["']$/g, "");
    const m = line.match(/^\s*node:\s*\[([^\]]*)\]/);
    if (m) job.matrixNode = m[1].split(",").map((x) => x.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
    // a matrix written out entry by entry (`include:` with `- node: "20"`)
    const mi = line.match(/^\s*(?:- )?node:\s*["']?(\d+)["']?\s*$/);
    if (mi && !job.matrixNode.includes(mi[1])) job.matrixNode.push(mi[1]);
    if (!step) continue;
    const n = line.match(/^ {6}- name:\s*(.+?)\s*$/) ?? line.match(/^ {8}name:\s*(.+?)\s*$/);
    if (n) step.name = n[1].replace(/^["']|["']$/g, "");
    if (/^\s*#/.test(line)) continue;
    step.lines.push(line);
  }
  return jobs;
}

/** The root scripts one step runs: every root `*.mjs` its commands name (a script handed to another counts too). */
export function stepScripts(step) {
  const body = step.lines.join("\n");
  if (!/\bnode\b/.test(body)) return [];
  const out = new Set();
  for (const m of body.matchAll(/(?<![\w./-])(?:\.\/)?([A-Za-z0-9_-]+\.mjs)\b/g)) out.add(m[1]);
  return [...out];
}

/** Which shared checks a step runs. */
export function stepShared(step) {
  const body = step.lines.join("\n");
  return Object.entries(SHARED).filter(([, cmd]) => body.includes(cmd)).map(([k]) => k);
}

/**
 * The bare steps of one workflow: a root script run in a job before any step installed packages.
 * @returns {{file:string, job:string, node:string, step:string, scripts:string[], shared:string[]}[]}
 */
export function bareSteps(file, text) {
  const out = [];
  for (const job of workflowJobs(text)) {
    if (path.basename(file) === "checks.yml" && job.name === GATE_JOB) continue;
    // A matrix this reader cannot list is "unknown", which no job reproduces: reported, never dropped.
    const nodes = job.node === "matrix.node" ? (job.matrixNode.length ? job.matrixNode : ["unknown"]) : [job.node ?? "runner"];
    for (const step of job.steps) {
      if (INSTALLS.test(step.lines.join("\n"))) break;
      const scripts = stepScripts(step), shared = stepShared(step);
      if (!scripts.length && !shared.length) continue;
      for (const node of nodes) out.push({ file: path.basename(file), job: job.name, node, step: step.name, scripts, shared });
    }
  }
  return out;
}

/** What the gate-env job reproduces, read from checks.yml's own text. */
export function gateCover(checksText) {
  const job = workflowJobs(checksText).find((j) => j.name === GATE_JOB);
  if (!job) return { nodes: [], shared: [], bare: false, lists: false };
  const nodes = job.node === "matrix.node" ? job.matrixNode : job.node ? [job.node] : [];
  const bodies = job.steps.map((s) => s.lines.join("\n"));
  return {
    nodes,
    shared: Object.entries(SHARED).filter(([, cmd]) => bodies.some((b) => b.includes(cmd))).map(([k]) => k),
    // nothing installed anywhere in the job, and it runs this file (the static check, on that Node)
    bare: !bodies.some((b) => INSTALLS.test(b)),
    lists: bodies.some((b) => /\bnode gateenv\.mjs\b/.test(b)),
  };
}

/** The bare steps the gate-env job does not reproduce, each with why. */
export function uncovered(steps, cover) {
  const out = [];
  if (!cover.bare) out.push({ why: `${GATE_JOB} is missing or installs a package` });
  if (!cover.lists) out.push({ why: `${GATE_JOB} does not run gateenv.mjs` });
  for (const s of steps) {
    // "runner": a job that sets up no Node runs the runner's own, which no job can pin; it is held to the static check.
    if (s.node !== "runner" && !cover.nodes.includes(s.node)) out.push({ ...s, why: `Node ${s.node} is not in ${GATE_JOB}` });
    for (const k of s.shared) if (!cover.shared.includes(k)) out.push({ ...s, why: `${GATE_JOB} does not run "${SHARED[k]}"` });
  }
  return out;
}

/** Source with comments and template/regex noise left alone but block and line comments removed (enough for import lines). */
function uncommented(src) {
  return String(src).replace(/^\s*\/\*[\s\S]*?\*\//gm, "").replace(/^\s*\/\/.*$/gm, "");
}

/**
 * The imports one module makes when it is loaded: static imports and re-exports anywhere, and a dynamic import
 * awaited at the left margin (top level, outside any try). `bare` are packages, `local` are files.
 */
export function loadImports(src) {
  const text = uncommented(src);
  const specs = new Set();
  for (const m of text.matchAll(/^\s*(?:import|export)\s+(?:[^"';]*?\sfrom\s*)?["']([^"']+)["']/gm)) specs.add(m[1]);
  for (const m of text.matchAll(/^(?:(?:const|let|var)\s+[^=\n]+=\s*)?await import\(\s*["']([^"']+)["']\s*\)/gm)) specs.add(m[1]);
  const bare = [], local = [];
  for (const s of specs) {
    if (s.startsWith("node:")) continue;
    if (s.startsWith(".") || s.startsWith("/")) local.push(s);
    else bare.push(s);
  }
  return { bare, local };
}

/** Node's own modules, importable without the `node:` prefix. */
const BUILTIN = new Set(["fs", "path", "url", "os", "crypto", "http", "https", "child_process", "util", "zlib", "stream", "events", "assert", "net", "tls", "dns", "readline", "worker_threads", "buffer", "process", "timers", "perf_hooks", "module", "vm", "string_decoder", "querystring"]);

/**
 * Every offender reached from the given root scripts: a module that imports a package when loaded, or a local file
 * that does not exist. `read(file)` returns the source or null (for tests).
 * @returns {{module:string, imports:string, via:string}[]}
 */
export function offenders(scripts, read = (f) => { try { return fs.readFileSync(path.join(HERE, f), "utf8"); } catch { return null; } }) {
  const out = [], seen = new Map();
  const walk = (file, via) => {
    if (seen.has(file)) return;
    seen.set(file, via);
    const src = read(file);
    if (src == null) { out.push({ module: file, imports: "(missing file)", via }); return; }
    const { bare, local } = loadImports(src);
    for (const b of bare) if (!BUILTIN.has(b.split("/")[0])) out.push({ module: file, imports: b, via });
    for (const l of local) {
      const next = path.posix.normalize(path.posix.join(path.posix.dirname(file), l));
      if (/\.(mjs|js)$/.test(next)) walk(next, via);
      else if (read(next) == null) out.push({ module: next, imports: "(missing file)", via });
    }
  };
  for (const s of scripts) walk(s, s);
  return out;
}

/** Everything at once, from the repository's own files. */
export function survey(dir = FLOWS) {
  const files = fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort();
  const steps = files.flatMap((f) => bareSteps(f, fs.readFileSync(path.join(dir, f), "utf8")));
  const cover = gateCover(fs.readFileSync(path.join(dir, "checks.yml"), "utf8"));
  const scripts = [...new Set(steps.flatMap((s) => s.scripts))].sort();
  // `node --check` on every script reads no import; `node unit.mjs` loads unit.mjs, which is in `scripts` by name.
  return { files: files.length, steps, cover, scripts, uncovered: uncovered(steps, cover), offenders: offenders(scripts) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  guardLogs();
  const s = survey();
  const envs = new Map();
  for (const st of s.steps) envs.set(`Node ${st.node}`, (envs.get(`Node ${st.node}`) ?? 0) + 1);
  console.log(`gateenv: ${s.files} workflows; ${s.steps.length} step(s) run a root script where nothing is installed, ${s.scripts.length} distinct script(s); environments: ${[...envs].map(([k, n]) => `${k} (${n})`).join(", ")}`);
  for (const st of s.steps.filter((x) => x.shared.length)) console.log(`  shared checks before any install: ${st.file} job ${st.job} (Node ${st.node}): ${st.shared.join(", ")}`);
  console.log(`gateenv: ${GATE_JOB} reproduces Node ${s.cover.nodes.join(", ") || "none"}; shared checks ${s.cover.shared.join(", ") || "none"}; this Node ${process.versions.node}`);
  for (const u of s.uncovered) console.log(`  NOT COVERED: ${u.file ? `${u.file} job ${u.job}, step "${u.step}": ` : ""}${u.why}`);
  for (const o of s.offenders) console.log(`  OFFENDER: ${o.module} imports ${o.imports} when loaded (reached from ${o.via}, which runs where nothing is installed)`);
  console.log(`gateenv: ${s.uncovered.length} uncovered, ${s.offenders.length} offender(s)`);
  process.exit(s.uncovered.length || s.offenders.length ? 1 : 0);
}
