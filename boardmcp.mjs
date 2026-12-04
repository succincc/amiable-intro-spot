// boardmcp.mjs: job boards' own official MCP search tools (Dice, JobGet/Snagajob) as employer discovery, the way
// ZipRecruiter's is read (zipmcp.mjs): a listing gives an employer's name, the resolver finds that employer's own
// hiring system, and the application goes there, through the one engine. Nothing is applied to on a board, no board
// account is used, and no model is asked: the tools are called directly with a person's own titles and place.
//
// Off unless switched on, each by its repository variable (DICE=on, JOBGET=on): both answer without sign-in, but
// neither's terms say whether recurring automated use by an outside service is allowed, so the owner decides after
// reading them (beta acceptance, MCP addendum of 4 Dec 2026). A refusal or a limit stops that board for the run.
// Bounded: at most MAX_CALLS searches per board per run.
import { open, jobsIn } from "./zipmcp.mjs";

export const BOARDS = {
  dice: {
    endpoint: "https://mcp.dice.com/mcp",
    // Dice wants radius and radius_unit together (its own validation error, 4 Dec); the place alone is enough.
    args: ({ title, where }) => ({ keyword: title, ...(where ? { location: where } : {}), jobs_per_page: 50 }),
  },
  jobget: {
    endpoint: "https://platform.jobget.com/jobs-mcp/mcp",
    // JobGet requires a place.
    args: ({ title, where, radius }) => (where ? { query: title, location: where, radius_miles: radius, limit: 50 } : null),
  },
};
export const MAX_CALLS = 6;

/** Whether a board is switched on for this run. Pure. */
export function boardOn(board, env = process.env) {
  return String(env?.[board.toUpperCase()] ?? "").trim().toLowerCase() === "on";
}

/**
 * The employers a board's listings name, for one person's titles: wanted titles only, posted within `days` where a
 * date is given, one entry per employer. { name, source } each (as zipSearch answers). Pure.
 */
export function employersFrom(board, listings, { titleOk = () => true, days = 14, now = Date.now() } = {}) {
  const out = [];
  const seen = new Set();
  for (const l of listings ?? []) {
    const name = String(l?.company ?? "").trim();
    if (!name || !titleOk(String(l?.title ?? ""))) continue;
    const t = Date.parse(String(l?.posted ?? ""));
    if (Number.isFinite(t) && now - t > days * 86_400_000) continue;
    const k = name.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ name, source: board });
  }
  return out;
}

/**
 * One board's search for a person's titles near their place. Answers null where it is switched off, else
 * { employers, calls, listings, outcome }. Never throws. `openImpl` is zipmcp's open (a stand-in in tests).
 */
export async function boardSearch(board, { titles = [], where = "", radius = 40, titleOk = () => true, env = process.env, openImpl = open, now = Date.now() } = {}) {
  if (!BOARDS[board] || !boardOn(board, env)) return null;
  const spec = BOARDS[board];
  const out = { employers: [], calls: 0, listings: 0, outcome: "answered" };
  let mcp;
  try { mcp = await openImpl(fetch, { endpoint: spec.endpoint, timeoutMs: 30_000 }); } catch (e) { out.outcome = `no session: ${String(e?.message ?? e).slice(0, 60)}`; return out; }
  const seen = new Set();
  for (const title of [...new Set(titles.map((t) => String(t ?? "").trim()).filter(Boolean))]) {
    if (out.calls >= MAX_CALLS) break;
    const args = spec.args({ title, where, radius });
    if (!args) { out.outcome = "no place to search near"; break; }
    let result;
    try { out.calls++; result = await mcp.call(args); } catch (e) { out.outcome = `stopped: ${String(e?.message ?? e).slice(0, 60)}`; break; }
    const listings = jobsIn(result);
    out.listings += listings.length;
    for (const e of employersFrom(board, listings, { titleOk, now })) if (!seen.has(e.name.toLowerCase())) { seen.add(e.name.toLowerCase()); out.employers.push(e); }
  }
  return out;
}
