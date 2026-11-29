// ZipRecruiter's own published search, for AI assistants and their tools.
//
// ZipRecruiter publishes a search endpoint that speaks the Model Context
// Protocol, with no account and no key: one tool, a job search. This reads
// it as any such client would — says who it is, asks what the tool takes,
// and searches. It is used for one thing: the names of employers hiring for
// the owner's titles near them, which the resolver then looks up on the
// employer's own careers site. Nothing is applied to on ZipRecruiter and no
// ZipRecruiter page is opened.
//
// What the tool takes and gives back is asked of the endpoint itself rather
// than assumed, so a change on their side is met and not guessed at.
//
// This is the one integration with a job board that works (docs/BOARDS.md,
// boardroute.mjs BOARD_INTEGRATIONS), and it is a search. It is not, and
// cannot become, a way of applying: only a tool whose name says search and
// that does not declare itself as changing anything is ever called, and a
// tool that applies, saves or signs in is never called whatever the
// endpoint comes to offer (searchTool below).
//
// A refusal is an answer, not a failure to retry. GitHub's runners were
// refused at this endpoint's front door (HTTP 403) on both tries of
// Nov 2026, so every way a search can end is named (outcomeOf), counted
// (runSearch's answer; feeds.mjs writes it to board_search_log), and
// decides when it is next asked (askAgain): a refusal not for a week.

export const ENDPOINT = "https://api.ziprecruiter.com/mcp";
/** The protocol version asked for; the endpoint's own answer is the one then used. */
export const PROTOCOL = "2025-03-26";

/**
 * How one attempt ended, by its HTTP status (0 for no answer at all):
 *   answered     the endpoint answered
 *   refused      401 or 403: this client, or this machine's address, is not served
 *   limited      429 or 503: asked to slow down
 *   unreachable  no answer (a timeout, a dropped line, no such host)
 *   error        anything else (a 4xx or 5xx, an answer that cannot be read)
 */
export function outcomeOf(status) {
  const s = Number(status) || 0;
  if (s >= 200 && s < 300) return "answered";
  if (s === 401 || s === 403) return "refused";
  if (s === 429 || s === 503) return "limited";
  if (s === 0) return "unreachable";
  return "error";
}

/** A search that did not go through, with how it ended (outcomeOf) and its status; never a retry by itself. */
export class ZipStop extends Error {
  constructor(message, { status = 0, outcome = null, retryAfter = null } = {}) {
    super(message);
    this.name = "ZipStop";
    this.status = status;
    this.outcome = outcome ?? outcomeOf(status);
    this.retryAfter = retryAfter;
  }
}

// How long each ending is left alone before the endpoint is asked again.
export const WAIT_MS = { refused: 7 * 86_400_000, limited: 6 * 3_600_000, no_tool: 86_400_000 };
/** Failures in a row (unreachable, error) after which it is left for a day. */
export const FAILS_IN_A_ROW = 3;

/**
 * Whether to ask now, from the person's own record of earlier asks
 * (board_search_log rows, newest first: { at, outcome }): { ask, why }.
 * A refusal, or having stood aside for one, is not knocked on again for a
 * week; a limit for six hours; three failures in a row for a day. With no
 * record, it is asked.
 */
export function askAgain(rows, now = Date.now()) {
  const list = (rows ?? []).filter((r) => r && Number.isFinite(Date.parse(r.at))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const last = list[0];
  if (!last) return { ask: true, why: "never asked before" };
  const age = now - Date.parse(last.at);
  const o = last.outcome === "not_asked_refused" ? "refused" : last.outcome;
  if (WAIT_MS[o] && age < WAIT_MS[o]) return { ask: false, why: o === "refused" ? "refused at the door within the last week" : o === "limited" ? "asked to slow down within the last six hours" : "no search tool offered within the last day" };
  let fails = 0;
  for (const r of list) { if (r.outcome === "unreachable" || r.outcome === "error") fails++; else break; }
  if (fails >= FAILS_IN_A_ROW && age < 86_400_000) return { ask: false, why: "no answer three times in a row within the last day" };
  return { ask: true, why: "due" };
}

/** One reply, whether it came as plain JSON or as an event stream. */
export function readReply(text, contentType = "") {
  const t = String(text ?? "");
  if (!/event-stream/i.test(contentType) && !/^\s*(event|data):/m.test(t)) {
    try { return JSON.parse(t); } catch { return null; }
  }
  let last = null;
  for (const block of t.split(/\r?\n\r?\n/)) {
    const data = block.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("\n");
    if (!data) continue;
    try {
      const j = JSON.parse(data);
      if (j && (j.result !== undefined || j.error !== undefined)) last = j;
    } catch { /* a keep-alive or a partial line */ }
  }
  return last;
}

/**
 * The search, in the tool's own parameter names. Only names the tool
 * declares are sent; a value it has no place for is left out.
 */
export function argsFor(schema, want) {
  const props = schema?.properties ?? {};
  const names = Object.keys(props);
  const pick = (...res) => names.find((n) => res.some((re) => re.test(n)));
  const out = {};
  const put = (name, value) => {
    if (!name || value === null || value === undefined || value === "") return;
    const type = props[name]?.type;
    const allowed = Array.isArray(props[name]?.enum) ? props[name].enum : null;
    let v = type === "integer" || type === "number" ? Number(value) : type === "string" ? String(value) : value;
    if (allowed && !allowed.includes(v)) return;
    // A number the tool sets bounds on is kept within them, or left out.
    if (typeof v === "number") {
      if (!Number.isFinite(v)) return;
      const lo = props[name]?.minimum;
      const hi = props[name]?.maximum;
      if (Number.isFinite(lo) && v < lo) return;
      if (Number.isFinite(hi) && v > hi) v = name.match(/offset|page|start/i) ? null : hi;
      if (v === null) return;
    }
    out[name] = v;
  };
  put(pick(/^(search|query|q|keywords?|what|job_?title|title)$/i, /keyword|search|query/i), want.title);
  put(pick(/^(location|where|city)$/i, /location/i), want.where);
  put(pick(/radius|distance/i), want.radius);
  put(pick(/days|recency|posted|age|fresh/i), want.days);
  put(pick(/^(offset|page|start)$/i, /offset/i), want.offset);
  return out;
}

const TITLE = /^(title|job_?title|name|position)$/i;
const COMPANY = /^(company|company_?name|hiring_?company|employer|employer_?name|organization)$/i;

/** The postings in a tool's answer, wherever in it they sit: title and employer. */
export function jobsIn(result) {
  const found = [];
  const seen = new Set();
  const walk = (v, depth) => {
    if (depth > 6 || v === null || typeof v !== "object") return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
    const keys = Object.keys(v);
    const tk = keys.find((k) => TITLE.test(k));
    const ck = keys.find((k) => COMPANY.test(k));
    if (tk && ck) {
      const company = typeof v[ck] === "object" && v[ck] ? v[ck].name ?? v[ck].display_name : v[ck];
      if (typeof v[tk] === "string" && typeof company === "string" && company.trim()) {
        const key = `${v[tk]}|${company}`;
        if (!seen.has(key)) {
          seen.add(key);
          const posted = keys.find((k) => /posted|date|created/i.test(k));
          found.push({ title: v[tk], company: company.trim(), posted: posted ? v[posted] : null, keys });
        }
        return;
      }
    }
    for (const k of keys) walk(v[k], depth + 1);
  };
  walk(result?.structuredContent, 0);
  for (const c of result?.content ?? []) {
    if (c?.type !== "text" || typeof c.text !== "string") continue;
    try { walk(JSON.parse(c.text), 0); } catch { /* prose, not a list */ }
  }
  return found;
}

// A tool that would do more than read: never called, whatever it is named beside.
const WRITES = /appl(y|ication)|submit|send|save|creat|updat|delet|remov|sign|log ?in|auth|upload|register|message|contact/i;

/**
 * The one tool this reads with, among those the endpoint offers: its name
 * says search (or find, or list) and nothing of applying, saving or signing
 * in, and it does not declare that it changes anything. Null where there is
 * none: nothing else is ever called.
 */
export function searchTool(tools) {
  return (tools ?? []).find((t) => t && typeof t.name === "string" && /search|find|list/i.test(t.name) && !WRITES.test(t.name)
    && t.annotations?.readOnlyHint !== false && t.annotations?.destructiveHint !== true) ?? null;
}

/**
 * A session with the endpoint: who is asking, what the tool is, and a way
 * to call it. Throws ZipStop, with how it ended, where the endpoint does
 * not answer; a refusal (401, 403) and a limit (429, 503) are never asked
 * a second time here, and a line that dropped is asked once more.
 */
export async function open(fetchImpl = fetch, { timeoutMs = 30_000, pause = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let session = null;
  let version = null;
  let id = 0;
  let calls = 0;
  const post = async (method, params, notify) => {
    calls++;
    let res;
    try {
      res = await fetchImpl(ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "User-Agent": "ApplyNow",
          ...(session ? { "Mcp-Session-Id": session } : {}),
          ...(version ? { "MCP-Protocol-Version": version } : {}),
        },
        body: JSON.stringify(notify ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id: ++id, method, params }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new ZipStop(`no answer: ${String(e?.name ?? e?.message ?? e).slice(0, 40)}`, { status: 0 });
    }
    session = res.headers.get("mcp-session-id") ?? session;
    return res;
  };
  const send = async (method, params, notify = false) => {
    let res;
    try {
      res = await post(method, params, notify);
    } catch (e) {
      // A dropped line, once more after a moment; nothing else is retried.
      if (!(e instanceof ZipStop) || e.outcome !== "unreachable") throw e;
      await pause(1500);
      res = await post(method, params, notify);
    }
    if (notify) { await res.arrayBuffer?.().catch(() => null); return null; }
    if (!res.ok) {
      // What the refusal itself says, so it can be told apart: a key that is
      // wanted, a client that is not known, or an address that is not served.
      const said = (await res.text().catch(() => "")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 140);
      const retryAfter = Number(res.headers.get("retry-after")) || null;
      throw new ZipStop(`HTTP ${res.status}${res.headers.get("www-authenticate") ? " (asks for sign-in)" : ""}${res.headers.get("server") ? ` from ${res.headers.get("server")}` : ""}: ${said}`, { status: res.status, retryAfter });
    }
    const reply = readReply(await res.text(), res.headers.get("content-type") ?? "");
    if (!reply) throw new ZipStop("no answer that could be read", { status: res.status, outcome: "error" });
    if (reply.error) throw new ZipStop(`refused: ${String(reply.error.message ?? reply.error.code).slice(0, 60)}`, { status: res.status, outcome: "error" });
    return reply.result;
  };
  const hello = async () => {
    session = null;
    version = null;
    const init = await send("initialize", { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "ApplyNow", version: "1.0" } });
    version = typeof init?.protocolVersion === "string" ? init.protocolVersion : PROTOCOL;
    await send("notifications/initialized", {}, true).catch(() => {});
  };
  await hello();
  const listed = await send("tools/list", {});
  const tools = listed?.tools ?? [];
  const tool = searchTool(tools);
  const call = async (args) => {
    if (!tool) throw new ZipStop("no search tool offered", { status: 200, outcome: "no_tool" });
    const ask = () => send("tools/call", { name: tool.name, arguments: args });
    let result;
    try {
      result = await ask();
    } catch (e) {
      // A session the endpoint has let go (404 with a session id): opened again, once.
      if (!(e instanceof ZipStop) || e.status !== 404 || !session) throw e;
      await hello();
      result = await ask();
    }
    if (result?.isError) throw new ZipStop("the tool answered with an error", { status: 200, outcome: "error" });
    return result;
  };
  return { tool, tools: tools.map((t) => String(t?.name ?? "")), version, call, calls: () => calls };
}

/**
 * The whole search for one person, start to finish, never throwing:
 * { outcome, http_status, calls, postings, hits, ms, tool, tools, said }.
 * `hits` are { title, company, posted } for the caller to keep what it
 * wants of them. `titles` are asked in turn, `pages` offsets each, with a
 * pause between calls; the first refusal or limit ends it (whatever was
 * read before it is kept, and the ending is the refusal's).
 */
export async function runSearch({ titles = [], where = "", radius = 40, days = 30, pages = [0, 5], perPage = 5, maxCalls = 12, fetchImpl = fetch, pause = (ms) => new Promise((r) => setTimeout(r, ms)), pauseMs = 1200, timeoutMs = 30_000, onSchema = null } = {}) {
  const t0 = Date.now();
  const out = { outcome: "answered", http_status: 200, calls: 0, postings: 0, hits: [], ms: 0, tool: null, tools: [], said: null };
  const end = (e) => {
    out.outcome = e instanceof ZipStop ? e.outcome : "error";
    out.http_status = e instanceof ZipStop ? e.status : 0;
    out.said = String(e?.message ?? e).slice(0, 220);
  };
  let mcp = null;
  try {
    mcp = await open(fetchImpl, { timeoutMs, pause });
    out.tool = mcp.tool?.name ?? null;
    out.tools = mcp.tools;
    if (!mcp.tool) throw new ZipStop("no search tool offered", { status: 200, outcome: "no_tool" });
    let asked = 0;
    let failed = 0;
    let shown = false;
    search: for (const title of titles) {
      for (const offset of pages) {
        if (asked >= maxCalls) break search;
        asked++;
        let result;
        try {
          result = await mcp.call(argsFor(mcp.tool.inputSchema, { title, where, radius, days, offset }));
        } catch (e) {
          // A refusal or a limit ends the search; one title's own error does not.
          if (e instanceof ZipStop && (e.outcome === "refused" || e.outcome === "limited" || e.outcome === "unreachable")) { end(e); break search; }
          failed++;
          out.said = String(e?.message ?? e).slice(0, 220);
          break;
        }
        const rows = jobsIn(result);
        if (!shown && onSchema) { shown = true; onSchema(mcp.tool, result, rows); }
        out.postings += rows.length;
        out.hits.push(...rows.map((r) => ({ title: r.title, company: r.company, posted: r.posted })));
        if (rows.length < perPage) break;
        await pause(pauseMs);
      }
      await pause(Math.round(pauseMs * 0.75));
    }
    // Every call failing in its own way is no answer.
    if (out.outcome === "answered" && asked > 0 && failed === asked) { out.outcome = "error"; out.http_status = 200; }
  } catch (e) {
    end(e);
  }
  out.calls = mcp?.calls?.() ?? 1;
  out.ms = Date.now() - t0;
  return out;
}
