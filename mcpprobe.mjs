// mcpprobe.mjs: read-only protocol test of the official job-board MCP endpoints (beta acceptance, the owner's
// addendum of 4 Dec 2026). For each: initialize, tools/list (every tool, its input schema's fields and read-only
// hints), and one search of its search tool for a common title near a public place. Prints counts and shapes only:
// tool names and fields, how many listings came back, which fields they carry, their age, and where each listing's
// address leads (the board itself, or an employer's own hiring system), never a listing's text. No credential is
// sent or held; an endpoint that asks for sign-in is reported as such and not asked again.
//   node mcpprobe.mjs            (MCP_PROBE_ONLY=dice,jobget to narrow)
import { open, argsFor, jobsIn, searchTool } from "./zipmcp.mjs";
import { guardLogs } from "./quiet.mjs";

guardLogs();

export const ENDPOINTS = {
  ziprecruiter: "https://api.ziprecruiter.com/mcp",
  dice: "https://mcp.dice.com/mcp",
  jobget: "https://platform.jobget.com/jobs-mcp/mcp",
  indeed: "https://mcp.indeed.com/claude/mcp",
};

const ATS = /greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|workday\.com|icims\.com|smartrecruiters\.com|jobvite\.com|taleo\.net|oraclecloud\.com|successfactors|bamboohr\.com|workable\.com|breezy\.hr|rippling|paylocity|ultipro|ukg|adp\.com|dayforce|personio/i;
const BOARD = { ziprecruiter: /ziprecruiter\.com/i, dice: /dice\.com/i, jobget: /jobget\.com|snagajob\.com/i, indeed: /indeed\.com/i };

/** Where a listing's address leads: its own board, an employer's hiring system, another site, or none. Pure. */
export function destinationOf(url, provider) {
  let host = "";
  try { host = new URL(String(url ?? "")).host; } catch { return "none"; }
  if (!host) return "none";
  if (BOARD[provider]?.test(host)) return "board";
  if (ATS.test(host)) return "employer hiring system";
  return "other site";
}

/** The fields of a tool's input schema, with their types and which are required. Pure. */
export function schemaShape(schema) {
  const props = schema?.properties ?? {};
  const req = new Set(schema?.required ?? []);
  return Object.entries(props).map(([k, v]) => `${k}:${v?.type ?? (v?.enum ? "enum" : "?")}${req.has(k) ? "*" : ""}`).join(", ");
}

const bump = (o, k) => { o[k] = (o[k] ?? 0) + 1; };

async function probe(name, endpoint) {
  const t0 = Date.now();
  let mcp;
  try {
    mcp = await open(fetch, { endpoint, timeoutMs: 30_000 });
  } catch (e) {
    console.log(`${name}: no session: ${String(e?.message ?? e).slice(0, 160)}`);
    return;
  }
  console.log(`${name}: session open (protocol ${mcp.version}); tools ${mcp.tools.length}: ${mcp.tools.join(", ")}`);
  // Every tool's fields (tools/list again, for the schemas: open() keeps only the names).
  try {
    const listed = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 99, method: "tools/list", params: {} }) }).then((r) => r.text()).catch(() => "");
    const m = listed.match(/\{[\s\S]*\}/);
    const tools = m ? (JSON.parse(m[0])?.result?.tools ?? []) : [];
    for (const t of tools) console.log(`${name}: tool ${t.name}${t.annotations?.readOnlyHint ? " (read-only)" : ""}: ${schemaShape(t.inputSchema)}`);
  } catch { /* the names above stand */ }
  if (!mcp.tool) { console.log(`${name}: no search tool among those offered`); return; }
  const args = argsFor(mcp.tool.inputSchema, { title: "customer service representative", where: "Trenton, NJ", radius: 40, days: 30, offset: 0 });
  console.log(`${name}: search tool ${mcp.tool.name}; asked with fields ${Object.keys(args).join(", ") || "(none mapped)"}`);
  let result;
  try { result = await mcp.call(args); } catch (e) {
    console.log(`${name}: search refused: ${String(e?.message ?? e).slice(0, 220)}`);
    // Once more with only what a search must have (its required fields, then a place): a wrong optional field is
    // told apart from a refusal.
    const req = new Set(mcp.tool.inputSchema?.required ?? []);
    const slim = Object.fromEntries(Object.entries(args).filter(([k]) => req.has(k) || /location|where|city/i.test(k)));
    try { result = await mcp.call(slim); console.log(`${name}: asked again with ${Object.keys(slim).join(", ")}: answered`); }
    catch (e2) { console.log(`${name}: asked again with ${Object.keys(slim).join(", ")}: ${String(e2?.message ?? e2).slice(0, 220)}`); return; }
  }
  const jobs = jobsIn(result);
  const fields = {}, dest = {}, ages = [];
  for (const j of jobs) {
    for (const k of j.keys ?? []) bump(fields, k);
    bump(dest, destinationOf(j.apply_url || j.url, name));
    const t = Date.parse(String(j.posted ?? ""));
    if (Number.isFinite(t)) ages.push(Math.round((Date.now() - t) / 86_400_000));
  }
  ages.sort((a, b) => a - b);
  const textOnly = !jobs.length && (result?.content ?? []).some((c) => c?.type === "text" && String(c.text).length > 50);
  console.log(`${name}: listings ${jobs.length}${textOnly ? " (the answer is prose, not a list a program can read)" : ""}; with an address ${jobs.filter((j) => j.url || j.apply_url).length}; where the address leads ${JSON.stringify(dest)}; age in days min/median/max ${ages.length ? `${ages[0]}/${ages[Math.floor(ages.length / 2)]}/${ages[ages.length - 1]}` : "unknown"}; ${Date.now() - t0} ms, ${mcp.calls()} requests`);
  console.log(`${name}: listing fields seen ${JSON.stringify(Object.fromEntries(Object.entries(fields).sort((a, b) => b[1] - a[1]).slice(0, 24)))}`);
}

if (/mcpprobe\.mjs$/.test(process.argv[1] ?? "")) {
  const only = String(process.env.MCP_PROBE_ONLY ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  for (const [name, url] of Object.entries(ENDPOINTS)) if (!only.length || only.includes(name)) await probe(name, url);
}
