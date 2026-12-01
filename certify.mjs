/**
 * certify.mjs: the integration-certification record of a candidate release
 * (docs/CERTIFY.md). It writes down what was put together and what proved
 * it, and it refuses the word "certified" unless every suite ran and passed.
 *
 *   node certify.mjs <ref> [--base origin/main] [--accept-not-run "<step>"]... [--out file.md]
 *
 * The record:
 *   branch set     the remote branches whose tips are inside <ref> and not in
 *                  the base, and the merges on <ref>'s first-parent line
 *   merge base     with the base (default origin/main)
 *   migrations     the files <ref> adds under supabase/migrations, in order,
 *                  each one's dependencies on objects another new migration
 *                  creates (they ship together, in that order), and any whose
 *                  timestamp sorts before the base's newest (out of order)
 *   runtimes       Node per job of every suite (from the workflow files at
 *                  <ref>), the Playwright pin, the PostgREST pin, Postgres
 *   suites         checks, e2e and loadtest runs for <ref>'s exact commit:
 *                  each job's conclusion and Node, every step that did not run
 *
 * Refused ("NOT certified", exit 1) when any of: a suite has no completed run
 * for this commit; a job failed, was cancelled, timed out or was skipped; a
 * step was skipped and is not named with --accept-not-run (the record then
 * lists it as accepted, by name); checks' Node 22 job did not run every
 * TypeScript block (it must log "unit: all N passed" and not "not run");
 * a migration is out of order. A skipped test is never counted as passed.
 *
 * Reads git and the GitHub REST API (gh api) only; prints branch, workflow,
 * job and step names and counts; nothing of any person.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import "./quiet.mjs";

export const SUITES = ["checks", "e2e", "loadtest"];
const REPO = process.env.CERTIFY_REPO || "succincc/amiable-intro-spot";

/** Objects a migration creates and the public objects it names. */
export function migrationObjects(sql) {
  const text = String(sql).replace(/--[^\n]*/g, "");
  const creates = new Set();
  for (const m of text.matchAll(/create\s+(?:or\s+replace\s+)?(?:table|view|materialized\s+view|function|type|sequence)\s+(?:if\s+not\s+exists\s+)?public\.([a-z_][a-z0-9_]*)/gi)) creates.add(m[1].toLowerCase());
  for (const m of text.matchAll(/alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?public\.([a-z_][a-z0-9_]*)\s+add\s+column\s+(?:if\s+not\s+exists\s+)?([a-z_][a-z0-9_]*)/gi)) creates.add(`${m[1].toLowerCase()}.${m[2].toLowerCase()}`);
  const names = new Set();
  for (const m of text.matchAll(/public\.([a-z_][a-z0-9_]*)/gi)) names.add(m[1].toLowerCase());
  return { creates, names };
}

/**
 * For new migrations [{ name, sql }] (any order): sorted, each one's
 * dependencies on objects an EARLIER new migration creates, and any that
 * sort before the base's newest migration.
 */
export function migrationPlan(added, baseNewest) {
  const list = [...added].sort((a, b) => a.name.localeCompare(b.name)).map((m) => ({ ...m, ...migrationObjects(m.sql) }));
  return list.map((m, i) => {
    const deps = [];
    for (const prior of list.slice(0, i)) {
      const uses = [...prior.creates].filter((o) => !o.includes(".") && m.names.has(o) && !m.creates.has(o));
      if (uses.length) deps.push({ on: prior.name, objects: uses.sort() });
    }
    return { name: m.name, creates: [...m.creates].sort(), deps, outOfOrder: Boolean(baseNewest) && m.name.localeCompare(baseNewest) < 0 };
  });
}

/** Node per job from a workflow file's text (setup-node's node-version; "runner default" when none). */
export function nodePerJob(yamlText) {
  const out = {};
  const jobsAt = yamlText.search(/^jobs:\s*$/m);
  if (jobsAt < 0) return out;
  const body = yamlText.slice(jobsAt);
  const parts = body.split(/^ {2}(?=[A-Za-z0-9_-]+:\s*$)/m).slice(1);
  for (const p of parts) {
    const id = p.match(/^([A-Za-z0-9_-]+):/)?.[1];
    if (!id) continue;
    const v = p.match(/node-version:\s*["']?([0-9.x]+)["']?/);
    out[id] = v ? v[1] : "runner default";
  }
  return out;
}

/**
 * The verdict over the suites' evidence:
 * suites: { checks: { run, jobs: [{ name, conclusion, steps: [{ name, conclusion }] }] }, ... }
 * node22: { ran: bool, allTs: bool }   accept: step names whose skip is accepted
 */
export function verdict({ suites, node22, accept = [], plan = [], acceptOrder = [] }) {
  const reasons = [];
  const notRun = [];
  const accepted = [];
  for (const s of SUITES) {
    const ev = suites[s];
    if (!ev?.run) { reasons.push(`${s}: no completed run for this commit`); continue; }
    if (ev.run.conclusion !== "success") reasons.push(`${s}: run ${ev.run.id} ended ${ev.run.conclusion}`);
    for (const j of ev.jobs ?? []) {
      if (j.conclusion !== "success") reasons.push(`${s}/${j.name}: ${j.conclusion ?? "not finished"}`);
      for (const st of j.steps ?? []) {
        if (st.conclusion !== "skipped") continue;
        if (/^(Post |Set up job|Complete job)/.test(st.name)) continue;
        const ok = accept.some((a) => a && st.name.includes(a));
        (ok ? accepted : notRun).push(`${s}/${j.name}: ${st.name}`);
      }
    }
  }
  for (const n of notRun) reasons.push(`not run: ${n}`);
  if (!node22?.ran) reasons.push("checks: the Node 22 job (every TypeScript block) did not run");
  else if (!node22.allTs) reasons.push("checks: the Node 22 job did not run every TypeScript block");
  for (const m of plan) if (m.outOfOrder && !acceptOrder.includes(m.name)) reasons.push(`migration ${m.name} sorts before the base's newest`);
  return { certified: reasons.length === 0, reasons, accepted };
}

function sh(cmd, args) {
  return execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] }).trim();
}
const git = (...a) => sh("git", a);
const ghJson = (path) => JSON.parse(sh("gh", ["api", path]));

function argList(argv) {
  const o = { ref: null, base: "origin/main", accept: [], acceptOrder: [], out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--base") o.base = argv[++i];
    else if (a === "--accept-not-run") o.accept.push(argv[++i]);
    // A migration the base overtook, accepted by name once shown to apply after the base's newer ones (recorded).
    else if (a === "--accept-out-of-order") o.acceptOrder.push(argv[++i]);
    else if (a === "--out") o.out = argv[++i];
    else if (!o.ref) o.ref = a;
  }
  return o;
}

async function main() {
  const o = argList(process.argv.slice(2));
  if (!o.ref) { console.error("usage: node certify.mjs <ref> [--base origin/main] [--accept-not-run <step>]... [--out file.md]"); process.exit(2); }
  const sha = git("rev-parse", o.ref);
  const base = git("merge-base", sha, o.base);
  // Branch set: remote branch tips inside <ref> and not inside the base.
  const tips = git("for-each-ref", "--format=%(refname:short) %(objectname)", "refs/remotes/origin").split("\n").filter(Boolean).map((l) => l.split(" "));
  const inside = (a, b) => { try { execFileSync("git", ["merge-base", "--is-ancestor", a, b], { stdio: "ignore" }); return true; } catch { return false; } };
  const branches = tips.filter(([name, t]) => !/\/HEAD$/.test(name) && name !== o.base && inside(t, sha) && !inside(t, o.base)).map(([name, t]) => `${name} ${t.slice(0, 7)}`);
  const merges = git("log", "--merges", "--first-parent", "--format=%h %s", `${base}..${sha}`).split("\n").filter(Boolean).map((l) => l.slice(0, 120));
  // Migrations.
  // Added: in the candidate and not in the base's tip (the base may have taken some of the candidate's since the merge base).
  const migsAt = (ref) => git("ls-tree", "--name-only", ref, "supabase/migrations/").split("\n").filter((f) => f.endsWith(".sql"));
  const baseMigs = migsAt(o.base).map((f) => f.split("/").pop()).sort();
  const added = migsAt(sha).filter((f) => !baseMigs.includes(f.split("/").pop()));
  const plan = migrationPlan(added.map((f) => ({ name: f.split("/").pop(), sql: git("show", `${sha}:${f}`) })), baseMigs.at(-1));
  // Runtimes per suite, from the workflow files at <ref>.
  const runtimes = {};
  for (const s of SUITES) {
    try { runtimes[s] = nodePerJob(git("show", `${sha}:.github/workflows/${s}.yml`)); } catch { runtimes[s] = {}; }
  }
  const pins = {};
  const e2e = (() => { try { return git("show", `${sha}:.github/workflows/e2e.yml`); } catch { return ""; } })();
  pins.playwright = (e2e.match(/playwright@([0-9.]+)/) ?? [])[1] ?? "?";
  pins.postgrest = (e2e.match(/postgrest\/releases\/download\/(v[0-9.]+)/) ?? [])[1] ?? "?";
  pins.postgres = (e2e.match(/image:\s*postgres:([0-9.]+)/) ?? [])[1] ?? "?";
  // Suites for this exact commit: the newest completed run of each.
  const runs = ghJson(`repos/${REPO}/actions/runs?head_sha=${sha}&per_page=100`).workflow_runs ?? [];
  const suites = {};
  let node22 = { ran: false, allTs: false };
  for (const s of SUITES) {
    // Every completed run of the suite on this commit counts (a scenarios-only e2e beside a sizes one):
    // any run that did not succeed refuses; a step counts as run when it succeeded in any of them,
    // failed when it failed in any, and not run only when every run skipped it.
    const all = runs.filter((r) => r.path === `.github/workflows/${s}.yml` && r.status === "completed").sort((a, b) => b.created_at.localeCompare(a.created_at));
    if (!all.length) { suites[s] = { run: null }; continue; }
    const byName = new Map();
    for (const r of all) {
      for (const j of ghJson(`repos/${REPO}/actions/runs/${r.id}/jobs?per_page=100`).jobs ?? []) {
        const cur = byName.get(j.name) ?? { id: j.id, name: j.name, conclusion: "success", steps: new Map() };
        if (j.conclusion !== "success") cur.conclusion = j.conclusion ?? "not finished";
        for (const st of j.steps ?? []) {
          const was = cur.steps.get(st.name);
          const rank = (c) => (c === "failure" || c === "cancelled" ? 3 : c === "success" ? 2 : 1);
          if (!was || rank(st.conclusion) > rank(was)) cur.steps.set(st.name, st.conclusion);
        }
        byName.set(j.name, cur);
      }
    }
    const jobs = [...byName.values()].map((j) => ({ ...j, steps: [...j.steps].map(([name, conclusion]) => ({ name, conclusion })) }));
    const bad = all.find((r) => r.conclusion !== "success");
    const run = { id: all.map((r) => r.id).join("+"), conclusion: bad ? bad.conclusion : "success", created: all[0].created_at };
    suites[s] = { run, jobs };
    if (s === "checks") {
      const j22 = jobs.find((j) => j.name === "applier-node22");
      if (j22?.conclusion === "success") {
        const log = sh("gh", ["api", `repos/${REPO}/actions/jobs/${j22.id}/logs`]);
        node22 = { ran: true, allTs: /unit: all \d+ passed\./.test(log) && !/TypeScript blocks not run/.test(log) && /typescript strip/.test(log) };
      }
    }
  }
  const v = verdict({ suites, node22, accept: o.accept, plan, acceptOrder: o.acceptOrder });
  const L = [];
  L.push(`# Integration certification: ${o.ref} (${sha.slice(0, 7)})`, "");
  L.push(`**${v.certified ? "CERTIFIED" : "NOT certified"}**${v.certified ? "" : `: ${v.reasons.length} reason(s)`}`, "");
  for (const r of v.reasons) L.push(`- ${r}`);
  if (v.reasons.length) L.push("");
  L.push(`Base ${o.base}, merge base ${base.slice(0, 7)}.`, "", "## Branch set", "");
  for (const b of branches.length ? branches : ["(none beyond the base)"]) L.push(`- ${b}`);
  L.push("", "Merges on the first-parent line since the merge base:", "");
  for (const m of merges.length ? merges : ["(none)"]) L.push(`- ${m}`);
  L.push("", "## Migrations added (in the order they apply)", "");
  if (!plan.length) L.push("- none");
  for (const m of plan) L.push(`- ${m.name}${m.outOfOrder ? (o.acceptOrder.includes(m.name) ? " (out of order: accepted by name, applies after the base's newer migrations)" : " (OUT OF ORDER)") : ""}${m.deps.length ? `; needs ${m.deps.map((d) => `${d.on} (${d.objects.join(", ")})`).join("; ")}` : ""}`);
  L.push("", `Base's newest migration: ${baseMigs.at(-1) ?? "?"}.`, "", "## Runtimes", "");
  L.push(`Playwright ${pins.playwright}, PostgREST ${pins.postgrest}, Postgres ${pins.postgres}.`, "");
  L.push("| Suite | Run | Job | Node | Conclusion |", "|---|---|---|---|---|");
  for (const s of SUITES) {
    const ev = suites[s];
    if (!ev.run) { L.push(`| ${s} | none | | | not run |`); continue; }
    for (const j of ev.jobs) L.push(`| ${s} | ${ev.run.id} | ${j.name} | ${runtimes[s][j.name.split(" ")[0]] ?? runtimes[s][j.name] ?? "?"} | ${j.conclusion} |`);
  }
  L.push("", `TypeScript blocks on Node 22: ${node22.ran ? (node22.allTs ? "every one ran and passed" : "NOT all ran") : "job not run"}.`);
  if (v.accepted.length) {
    L.push("", "## Steps not run, accepted by name for this record", "");
    for (const a of v.accepted) L.push(`- ${a}`);
  }
  const text = `${L.join("\n")}\n`;
  if (o.out) fs.writeFileSync(o.out, text);
  process.stdout.write(text);
  process.exit(v.certified ? 0 : 1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
