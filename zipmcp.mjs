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

import { FRESH_DAYS } from "./fresh.mjs";
import { normalizeEmployment, employmentVerdict } from "./employment.mjs";
import { stateCode, stateName } from "./near.mjs";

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
  put(pick(/employment_?type|job_?type|work_?type/i), want.employmentType);
  put(pick(/^(remote|is_?remote|work_?mode|workplace)$/i, /remote/i), want.remote);
  put(pick(/min_?salary|salary_?min|min_?pay|compensation/i), want.salaryMin);
  return out;
}

const TITLE = /^(title|job_?title|name|position)$/i;
const COMPANY = /^(company|company_?name|hiring_?company|employer|employer_?name|organization)$/i;
const ID_KEY = /^(id|job_?id|listing_?id|posting_?id)$/i;
const LOC_KEY = /^(location|job_?location|where|city_?state|place)$/i;
const URL_KEY = /^(url|job_?url|link|canonical_?url|listing_?url)$/i;
const APPLY_URL_KEY = /^(apply_?url|application_?url|external_?apply_?url|direct_?url)$/i;
const DESC_KEY = /^(snippet|description|job_?description|summary|excerpt)$/i;
const EMP_KEY = /^(employment_?type|job_?type|work_?type|schedule|commitment)$/i;
const REMOTE_KEY = /^(remote|is_?remote|work_?mode|workplace|workplace_?type)$/i;
const SAL_MIN_KEY = /^(salary_?min|min_?salary|compensation_?min|pay_?min)$/i;
const SAL_MAX_KEY = /^(salary_?max|max_?salary|compensation_?max|pay_?max)$/i;
const SAL_TEXT_KEY = /^(salary|salary_?range|compensation|pay|pay_?range|formatted_?salary)$/i;

function readLocation(raw) {
  if (typeof raw === "string") return raw.trim() || null;
  if (raw && typeof raw === "object") {
    if (typeof raw.display_name === "string" && raw.display_name.trim()) return raw.display_name.trim();
    if (typeof raw.name === "string" && raw.name.trim()) return raw.name.trim();
    const parts = [raw.city, raw.state, raw.country].map((x) => String(x ?? "").trim()).filter(Boolean);
    if (parts.length) return parts.join(", ");
  }
  return null;
}

function readNumber(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number(v.replace(/[$,\s]/g, ""));
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

function readSalary(obj, keys) {
  let min = null;
  let max = null;
  let text = null;
  const minK = keys.find((k) => SAL_MIN_KEY.test(k));
  const maxK = keys.find((k) => SAL_MAX_KEY.test(k));
  const txtK = keys.find((k) => SAL_TEXT_KEY.test(k));
  if (minK) min = readNumber(obj[minK]);
  if (maxK) max = readNumber(obj[maxK]);
  if (txtK) {
    const raw = obj[txtK];
    if (typeof raw === "string" && raw.trim()) {
      text = raw.trim().slice(0, 120);
    } else if (raw && typeof raw === "object") {
      min ??= readNumber(raw.min ?? raw.minimum ?? raw.min_annual ?? raw.from);
      max ??= readNumber(raw.max ?? raw.maximum ?? raw.max_annual ?? raw.to);
      if (typeof raw.formatted === "string") text = raw.formatted.trim().slice(0, 120);
      else if (typeof raw.text === "string") text = raw.text.trim().slice(0, 120);
    }
  }
  // Convert hourly figures (< 500) to approximate annualized USD for floor checks.
  const annualize = (n, hint) => {
    if (n === null) return null;
    if (n < 500 && /hour|hr|\/h/i.test(String(hint ?? ""))) return Math.round(n * 2080);
    return n;
  };
  const hint = text ?? (txtK && typeof obj[txtK] === "object" ? obj[txtK]?.interval ?? obj[txtK]?.period : "");
  return { salary_min: annualize(min, hint), salary_max: annualize(max, hint), salary_text: text };
}

function readRemote(obj, keys, title, location) {
  const rk = keys.find((k) => REMOTE_KEY.test(k));
  if (rk) {
    const v = obj[rk];
    if (typeof v === "boolean") return v;
    if (typeof v === "string") {
      if (/\b(remote|telecommute|work from home|wfh)\b/i.test(v)) return true;
      if (/\b(on[- ]?site|in[- ]?person)\b/i.test(v)) return false;
    }
  }
  return /\bremote\b/i.test(`${title ?? ""} ${location ?? ""}`);
}

const cleanText = (v, max = 1200) => (typeof v === "string" ? v.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, max) || null : null);
const cleanUrl = (v) => (typeof v === "string" && /^https?:\/\//i.test(v.trim()) ? v.trim().slice(0, 500) : null);

/** The postings in a tool's answer, preserving all available listing metadata. */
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
        const locK = keys.find((k) => LOC_KEY.test(k));
        const location = locK ? readLocation(v[locK]) : null;
        const idK = keys.find((k) => ID_KEY.test(k));
        const id = idK && v[idK] !== null && v[idK] !== undefined && String(v[idK]).trim() ? String(v[idK]).trim() : null;
        const key = id ? `id:${id}` : `${v[tk].trim().toLowerCase()}|${company.trim().toLowerCase()}|${String(location ?? "").toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          const posted = keys.find((k) => /posted|date|created/i.test(k));
          const urlK = keys.find((k) => URL_KEY.test(k));
          const applyUrlK = keys.find((k) => APPLY_URL_KEY.test(k));
          const descK = keys.find((k) => DESC_KEY.test(k));
          const empK = keys.find((k) => EMP_KEY.test(k));
          const sal = readSalary(v, keys);
          found.push({
            id,
            title: v[tk],
            company: company.trim(),
            posted: posted ? v[posted] : null,
            location,
            remote: readRemote(v, keys, v[tk], location),
            employment_type: empK ? (Array.isArray(v[empK]) ? v[empK].join(", ") : String(v[empK] ?? "").trim() || null) : null,
            ...sal,
            description: descK ? cleanText(v[descK]) : null,
            url: urlK ? cleanUrl(v[urlK]) : null,
            apply_url: applyUrlK ? cleanUrl(v[applyUrlK]) : null,
            keys,
          });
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

/** Canonical duplicate key for a listing: external id when present, else normalized company|title|location. */
export function listingDedupeKey(hit) {
  if (hit?.id) return `id:${String(hit.id).trim().toLowerCase()}`;
  const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return `${norm(hit?.company)}|${norm(hit?.title)}|${norm(hit?.location)}`;
}

const NON_US_COUNTRIES = /\b(canada|united kingdom|uk|england|germany|france|india|australia|ireland|netherlands|spain|italy|poland|brazil|mexico|singapore|philippines|japan|ontario|quebec|british columbia|alberta|toronto|vancouver|montreal|london|berlin|paris|dublin|sydney|melbourne|bangalore|bengaluru)\b/i;

/**
 * Per-member eligibility, geo, employment-type, salary, freshness and duplicate filter
 * for a ZipRecruiter listing. Pure; never mutates prefs.
 */
export function filterZipListing(hit, prefs = {}, { now = Date.now(), seenKeys = null, titleOk = null } = {}) {
  const dedupeKey = listingDedupeKey(hit);
  if (!hit || !String(hit.title ?? "").trim() || !String(hit.company ?? "").trim()) {
    return { keep: false, reason: "incomplete", dedupeKey };
  }
  if (seenKeys?.has(dedupeKey)) return { keep: false, reason: "duplicate", dedupeKey };

  // 1. Freshness
  const maxDays = Number.isFinite(Number(prefs.fresh_days)) && Number(prefs.fresh_days) > 0 ? Number(prefs.fresh_days) : FRESH_DAYS;
  if (hit.posted) {
    const ts = Date.parse(hit.posted);
    if (Number.isFinite(ts) && now - ts > maxDays * 86_400_000) return { keep: false, reason: "stale", dedupeKey };
  }

  // 2. Excluded companies & no-go patterns
  const compLow = String(hit.company).toLowerCase();
  const exCompanies = (prefs.exclude_companies ?? []).map((x) => String(x ?? "").trim().toLowerCase()).filter(Boolean);
  if (exCompanies.some((x) => compLow.includes(x))) return { keep: false, reason: "excluded_company", dedupeKey };

  const hay = `${hit.title ?? ""} ${hit.description ?? ""}`.toLowerCase();
  const noGo = (prefs.no_go_patterns ?? []).map((x) => String(x ?? "").trim().toLowerCase()).filter(Boolean);
  if (noGo.some((p) => hay.includes(p))) return { keep: false, reason: "no_go", dedupeKey };

  // 3. Title eligibility
  if (typeof titleOk === "function" && !titleOk(hit.title)) return { keep: false, reason: "title", dedupeKey };

  // 4. Geographic restrictions
  const isRemote = hit.remote === true || /\bremote\b/i.test(`${hit.title ?? ""} ${hit.location ?? ""}`);
  const loc = String(hit.location ?? "").trim();
  if (prefs.remote_only === true && !isRemote) return { keep: false, reason: "not_remote", dedupeKey };
  if (prefs.include_remote === false && isRemote && !loc.replace(/\bremote\b/gi, "").trim()) {
    return { keep: false, reason: "remote_excluded", dedupeKey };
  }
  if (prefs.include_unknown_location === false && !isRemote && !loc) {
    return { keep: false, reason: "unknown_location", dedupeKey };
  }
  if (prefs.same_country_only !== false && loc && NON_US_COUNTRIES.test(loc) && !/\b(usa|united states|u\.s\.)\b/i.test(loc)) {
    return { keep: false, reason: "country", dedupeKey };
  }
  if (prefs.same_state_only === true && !isRemote && prefs.state) {
    const code = stateCode(prefs.state);
    const name = stateName(prefs.state);
    if (code && loc) {
      const codeRe = new RegExp(`(?:^|[,\\s])${code}(?:\\b|\\s|$)`, "i");
      const nameRe = name ? new RegExp(`\\b${name}\\b`, "i") : null;
      if (!codeRe.test(loc) && !(nameRe && nameRe.test(loc))) {
        return { keep: false, reason: "state", dedupeKey };
      }
    }
  }

  // 5. Employment type
  if (Array.isArray(prefs.employment_types) && prefs.employment_types.length > 0) {
    const detected = normalizeEmployment([hit.employment_type, hit.title].filter(Boolean).join(" "));
    const verdict = employmentVerdict(detected, prefs.employment_types, prefs.employment_unknown !== false);
    if (!verdict.keep) return { keep: false, reason: "employment_type", dedupeKey };
  }

  // 6. Salary floor (only rejects when listing gives a pay ceiling below floor)
  const floor = Number(prefs.salary_floor) || 0;
  if (floor > 0) {
    const ceiling = hit.salary_max ?? hit.salary_min ?? null;
    if (typeof ceiling === "number" && Number.isFinite(ceiling) && ceiling > 0 && ceiling < floor) {
      return { keep: false, reason: "salary", dedupeKey };
    }
  }

  seenKeys?.add(dedupeKey);
  return { keep: true, reason: null, dedupeKey };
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
export async function open(fetchImpl = fetch, { timeoutMs = 30_000, pause = (ms) => new Promise((r) => setTimeout(r, ms)), bearerToken = null, endpoint = ENDPOINT } = {}) {
  let session = null;
  let version = null;
  let id = 0;
  let calls = 0;
  const post = async (method, params, notify) => {
    calls++;
    let res;
    try {
      res = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "User-Agent": "ApplyNow",
          ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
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
    if (result?.isError) {
      // What the tool itself said (its first words), so a wrong field can be told from a refusal.
      const said = (result?.content ?? []).filter((c) => c?.type === "text").map((c) => String(c.text)).join(" ").replace(/\s+/g, " ").trim().slice(0, 160);
      throw new ZipStop(`the tool answered with an error${said ? `: ${said}` : ""}`, { status: 200, outcome: "error" });
    }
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
export async function runSearch({ titles = [], where = "", radius = 40, days = 30, employmentType = null, remote = null, salaryMin = null, pages = [0, 5], perPage = 5, maxCalls = 12, bearerToken = null, fetchImpl = fetch, pause = (ms) => new Promise((r) => setTimeout(r, ms)), pauseMs = 1200, timeoutMs = 30_000, onSchema = null } = {}) {
  const t0 = Date.now();
  const out = { outcome: "answered", http_status: 200, calls: 0, postings: 0, hits: [], ms: 0, tool: null, tools: [], said: null, auth_mode: bearerToken ? "member_oauth" : "unauthenticated" };
  const end = (e) => {
    out.outcome = e instanceof ZipStop ? e.outcome : "error";
    out.http_status = e instanceof ZipStop ? e.status : 0;
    out.said = String(e?.message ?? e).slice(0, 220);
  };
  let mcp = null;
  try {
    mcp = await open(fetchImpl, { timeoutMs, pause, bearerToken });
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
          result = await mcp.call(argsFor(mcp.tool.inputSchema, { title, where, radius, days, offset, employmentType, remote, salaryMin }));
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
        out.hits.push(...rows.map((r) => ({
          id: r.id ?? null,
          title: r.title,
          company: r.company,
          posted: r.posted ?? null,
          location: r.location ?? null,
          remote: r.remote ?? false,
          employment_type: r.employment_type ?? null,
          salary_min: r.salary_min ?? null,
          salary_max: r.salary_max ?? null,
          salary_text: r.salary_text ?? null,
          description: r.description ?? null,
          url: r.url ?? null,
          apply_url: r.apply_url ?? null,
        })));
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
