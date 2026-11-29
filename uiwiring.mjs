// What the panel's pages reach for, against what is there.
//
// The interface (src/routes, src/components, src/hooks) is Lovable's; the
// server functions, tables and routes it calls are the engine's. A page can
// import a server function that was renamed, read a table no migration
// makes, link to a page that does not exist, or fetch an address no route
// answers, and the build may still pass where the name is only a string.
// This cross-references every such name:
//
//   imports    each name a page imports from "@/…" is exported by that file
//              (a server function in src/lib/*.functions.ts is one made
//              with createServerFn)
//   routes     each fetch("/api/…") has a file under src/routes/api; each
//              fetch("/x") of a file has it under public/; each link
//              (to="/x", and the pages src/lib hands to the UI as to: or
//              link:) is a page under src/routes
//   database   each table, column and function a page names exists in the
//              migrations or the production baseline (schemacheck.mjs)
//   listening  each table a page listens to for live changes (postgres_changes,
//              useRealtimeInvalidate("…")) is one the database publishes
//              (supabase_realtime): where it is not, the page never hears a
//              change and shows what it last read until its own timer. Said,
//              not failed: the page still works, late
//   mocks      words that say a thing is not real (mock, fake, dummy, lorem,
//              coming soon, sample data …) and Math.random in a page:
//              flagged for a look, since nothing may be shown as working that
//              is not wired to the engine
//
// Also listed: server functions no page calls yet (a backend capability with
// no interface), for the plan in docs/UI-PLAN.md.
//
//   node uiwiring.mjs            exit 1 on a dangling name
//   node uiwiring.mjs --strict   also exit 1 on a mock word
import "./quiet.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { check as checkSchema, referencesIn, structureOf } from "./schemacheck.mjs";

const ROOT = path.dirname(fileURLToPath(import.meta.url));

/** Comments out of TypeScript, strings and template literals kept as they are. */
export function stripComments(src) {
  let out = "";
  let i = 0;
  const s = String(src);
  while (i < s.length) {
    const c = s[i];
    const n = s[i + 1];
    if (c === "/" && n === "/") {
      while (i < s.length && s[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && n === "*") {
      const end = s.indexOf("*/", i + 2);
      i = end < 0 ? s.length : end + 2;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      const q = c;
      out += c;
      i++;
      while (i < s.length && s[i] !== q) {
        if (s[i] === "\\") {
          out += s[i++];
        }
        out += s[i++] ?? "";
      }
      out += s[i++] ?? "";
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/** Each `import … from "@/…"` in a file: the module and the names (type-only names kept apart). */
export function importsIn(src) {
  const out = [];
  for (const m of String(src).matchAll(/import\s+(type\s+)?([^;"'`]*?)\s+from\s+["'](@\/[^"']+)["']/g)) {
    const typeOnly = Boolean(m[1]);
    const clause = m[2];
    const names = [];
    const braces = clause.match(/\{([\s\S]*)\}/);
    if (braces) {
      for (const part of braces[1].split(",").map((x) => x.trim()).filter(Boolean)) {
        const t = part.startsWith("type ");
        const name = part.replace(/^type\s+/, "").split(/\s+as\s+/)[0].trim();
        if (name) names.push({ name, type: typeOnly || t });
      }
    }
    const lead = clause.replace(/\{[\s\S]*\}/, "").replace(/,\s*$/, "").trim();
    if (lead && !lead.startsWith("*")) names.push({ name: "default", type: typeOnly });
    out.push({ module: m[3], names, line: String(src).slice(0, m.index).split("\n").length });
  }
  return out;
}

/** The names a module exports (and whether it re-exports everything from elsewhere). */
export function exportsOf(src) {
  const s = stripComments(src);
  const names = new Set();
  for (const m of s.matchAll(/export\s+(?:declare\s+)?(?:async\s+)?(?:const|let|var|function\*?|class|type|interface|enum|abstract\s+class)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  for (const m of s.matchAll(/export\s+(?:type\s+)?\{([^}]*)\}/g))
    for (const part of m[1].split(",").map((x) => x.trim()).filter(Boolean)) names.add(part.replace(/^type\s+/, "").split(/\s+as\s+/).pop().trim());
  if (/export\s+default\b/.test(s)) names.add("default");
  const serverFns = new Set([...s.matchAll(/export\s+const\s+([A-Za-z_$][\w$]*)\s*=\s*createServerFn\(/g)].map((m) => m[1]));
  return { names, serverFns, star: /export\s+\*\s+from/.test(s) };
}

/** The file an "@/…" module is, or null. */
export function resolveModule(mod, exists) {
  const base = `src/${mod.slice(2).replace(/\?.*$/, "")}`;
  for (const f of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.mjs`, `${base}/index.ts`, `${base}/index.tsx`]) if (exists(f)) return f;
  return null;
}

/** A page path ("/settings") is a file under src/routes: a page, an index, or one inside a layout folder. */
export function pageExists(to, routeFiles) {
  const clean = String(to).split(/[?#]/)[0].replace(/\/$/, "") || "/";
  const want = clean === "/" ? ["index"] : [clean.slice(1), `${clean.slice(1)}/index`, `${clean.slice(1)}/route`];
  return routeFiles.some((f) => {
    const rel = f.replace(/^src\/routes\//, "").replace(/\.(tsx|ts)$/, "");
    const flat = rel
      .split("/")
      .filter((seg) => !seg.startsWith("_"))
      .join("/")
      .replace(/\$[\w]+/g, ":param") || "index";
    return want.some((w) => w === flat || w === rel);
  });
}

const MOCK = /\b(mock(?:ed)?|fake|dummy|lorem ipsum|coming soon|placeholder data|sample data|demo data|hard-?coded|not (?:yet )?(?:wired|implemented|live))\b/i;

/** Lines of a page that say something is not real (comments left out). */
export function mockLines(src) {
  const lines = stripComments(src).split("\n");
  const out = [];
  lines.forEach((l, i) => {
    const text = l.replace(/placeholder=(["'])[^"']*\1/g, "");
    // Math.random for a made-up number a page shows; not for a name nobody sees.
    if (MOCK.test(text) || (/Math\.random\(/.test(text) && !/Math\.random\(\)\.toString\(36\)/.test(text))) out.push({ line: i + 1, text: text.trim().slice(0, 120) });
  });
  return out;
}

/**
 * The whole check over a set of files: { path: text }. `files` holds every
 * file of the repository the check may need (pages, src/lib, src/routes,
 * and the names of public/ files).
 */
export function crossReference({ files, publicFiles = [], structure = null }) {
  const has = (f) => Object.prototype.hasOwnProperty.call(files, f);
  const exists = (f) => has(f);
  const isUi = (f) => /^src\/(routes\/(?!api\/)|components\/|hooks\/)/.test(f) && /\.(tsx?|jsx?)$/.test(f) && !/\.test\./.test(f) && f !== "src/routeTree.gen.ts";
  const ui = Object.keys(files).filter(isUi).sort();
  const routeFiles = Object.keys(files).filter((f) => /^src\/routes\/.*\.(tsx|ts)$/.test(f) && !/\.test\./.test(f));
  const dangling = [];
  const mocks = [];
  const deaf = []; // a page listening to a table the database does not publish
  const called = new Map(); // functions file -> names used
  for (const f of ui) {
    const src = files[f];
    for (const imp of importsIn(src)) {
      const target = resolveModule(imp.module, exists);
      if (!target) {
        if (/\.(css|svg|png|gs)(\?|$)/.test(imp.module)) continue;
        dangling.push({ file: f, line: imp.line, what: `module ${imp.module}`, why: "no such file" });
        continue;
      }
      if (!/\.(tsx?|jsx?|mjs)$/.test(target)) continue;
      const ex = exportsOf(files[target]);
      for (const { name, type } of imp.names) {
        if (!ex.names.has(name) && !ex.star) dangling.push({ file: f, line: imp.line, what: `${name} from ${imp.module}`, why: "not exported there" });
        else if (/\.functions\.ts$/.test(target) && !type) {
          if (!called.has(target)) called.set(target, new Set());
          called.get(target).add(name);
          if (!ex.serverFns.has(name) && ex.names.has(name) && !/^[A-Z]/.test(name)) {
            // A plain value exported beside the server functions: fine, but not a server function.
          }
        }
      }
    }
    const body = stripComments(src);
    for (const m of body.matchAll(/fetch\(\s*["'`](\/[^"'`$?#]*)/g)) {
      const p = m[1];
      const line = body.slice(0, m.index).split("\n").length;
      if (p.startsWith("/api/")) {
        if (!routeFiles.some((r) => r.replace(/\.(tsx|ts)$/, "") === `src/routes${p.replace(/\/$/, "")}`)) dangling.push({ file: f, line, what: `fetch ${p}`, why: "no route answers it" });
      } else if (!publicFiles.includes(p.slice(1))) dangling.push({ file: f, line, what: `fetch ${p}`, why: "no such file under public/" });
    }
    for (const m of body.matchAll(/\bto(?:=|:\s*)\s*["'](\/[^"']*)["']/g)) {
      if (!pageExists(m[1], routeFiles)) dangling.push({ file: f, line: body.slice(0, m.index).split("\n").length, what: `link ${m[1]}`, why: "no such page" });
    }
    // Live changes: only a published table is ever heard.
    if (structure?.made?.published?.size) {
      for (const m of body.matchAll(/useRealtimeInvalidate\(\s*["']([A-Za-z_]\w*)["']|postgres_changes["'][^)]*?\btable:\s*["']([A-Za-z_]\w*)["']/g)) {
        const table = m[1] ?? m[2];
        if (!structure.made.published.has(table)) deaf.push({ file: f, line: body.slice(0, m.index).split("\n").length, table });
      }
    }
    // The generic building blocks (src/components/ui) show no data of their own.
    if (!f.startsWith("src/components/ui/")) for (const x of mockLines(src)) mocks.push({ file: f, ...x });
  }
  // The pages src/lib hands the interface to link to.
  for (const f of Object.keys(files).filter((x) => /^src\/lib\/[^/]+\.ts$/.test(x) && !/\.test\./.test(x))) {
    const body = stripComments(files[f]);
    for (const m of body.matchAll(/\b(?:to|link):\s*["'](\/[a-z][\w/-]*)["']/g)) {
      if (!pageExists(m[1], routeFiles)) dangling.push({ file: f, line: body.slice(0, m.index).split("\n").length, what: `page ${m[1]}`, why: "no such page" });
    }
  }
  // Database names the pages use.
  let database = { errors: [], behind: [] };
  if (structure) {
    const refs = ui.flatMap((f) => referencesIn(files[f], f));
    database = checkSchema(refs, structure.made, structure.typed);
    for (const e of database.errors) dangling.push({ file: e.file, line: e.line, what: e.fn ? `function ${e.fn}` : `${e.table}${e.column ? `.${e.column}` : ""}`, why: e.why });
  }
  // Server functions no page calls.
  const unused = [];
  for (const f of Object.keys(files).filter((x) => /^src\/lib\/[^/]+\.functions\.ts$/.test(x)).sort()) {
    const { serverFns } = exportsOf(files[f]);
    const used = called.get(f) ?? new Set();
    for (const fn of serverFns) if (!used.has(fn)) unused.push({ file: f, fn });
  }
  return { pages: ui.length, dangling, mocks, unused, deaf, behind: database.behind };
}

function readTree(root = ROOT) {
  const files = {};
  const walk = (d) => {
    const abs = path.join(root, d);
    if (!fs.existsSync(abs)) return;
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      const rel = path.join(d, e.name).replace(/\\/g, "/");
      if (e.isDirectory()) walk(rel);
      else if (/\.(tsx?|jsx?|mjs)$/.test(e.name)) files[rel] = fs.readFileSync(path.join(root, rel), "utf8");
    }
  };
  walk("src");
  const publicFiles = fs.existsSync(path.join(root, "public")) ? fs.readdirSync(path.join(root, "public")) : [];
  return { files, publicFiles };
}

function main(argv) {
  const { files, publicFiles } = readTree();
  const r = crossReference({ files, publicFiles, structure: structureOf() });
  console.log(`ui wiring: ${r.pages} interface files read`);
  for (const d of r.dangling) console.log(`  dangling: ${d.file}:${d.line} ${d.what}: ${d.why}`);
  for (const m of r.mocks) console.log(`  look at: ${m.file}:${m.line} says something may not be real`);
  for (const d of r.deaf) console.log(`  look at: ${d.file}:${d.line} listens for live changes to ${d.table}, which the database does not publish (it is read again only on the page's own timer)`);
  const byFile = new Map();
  for (const u of r.unused) byFile.set(u.file, [...(byFile.get(u.file) ?? []), u.fn]);
  for (const [f, fns] of byFile) console.log(`  no page calls yet: ${f}: ${fns.join(", ")}`);
  console.log(`ui wiring: ${r.dangling.length} dangling, ${r.mocks.length + r.deaf.length} to look at, ${r.unused.length} server function(s) no page calls`);
  return r.dangling.length || (argv.includes("--strict") && r.mocks.length) ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) process.exit(main(process.argv.slice(2)));
