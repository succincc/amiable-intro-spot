/**
 * The save gate: what any discovery script saves to the queue passes the two tests every source must apply and not
 * every source did (owner, 6 Dec 2026: "during discovery, we should only hold and queue those and then score from
 * there", and "I'm not applying to a job in like China"):
 *
 *   abroad  a posting whose place is plainly another country (screening.mjs postingCountry) is never saved: a town
 *           the U.S. gazetteer could not place was kept as "unknown", and Shanghai, London and Toronto came through
 *   type    a posting of an employment type the member did not choose (employment.mjs, the member's own
 *           search_config.employment_types and employment_unknown) is never saved: part-time for a full-time search
 *
 * The title and the distance stay each source's own (they already apply them). Preloaded by forusers.mjs for every
 * script it starts (and by name where a workflow starts one itself); it wraps fetch, and only a POST of rows to the
 * jobs table is read. The member's settings are read once per sign-in with the request's own headers (their own row,
 * under their own access). Anything in doubt keeps the posting (no settings read: the type test is not applied).
 * Counts only, at exit.
 */
import "./quiet.mjs";
import { postingCountry } from "./screening.mjs";
import { employmentOf, employmentVerdict } from "./employment.mjs";

/** The rows kept, and how many were set aside by each test. Pure. */
export function gateRows(rows, cfg = null) {
  const dropped = { abroad: 0, type: 0 };
  if (!Array.isArray(rows)) return { keep: rows, dropped };
  const types = Array.isArray(cfg?.employment_types) ? cfg.employment_types : null;
  const keepUnknown = cfg?.employment_unknown !== false;
  const keep = rows.filter((r) => {
    if (!r || typeof r !== "object") return true;
    let abroad = null;
    try { abroad = postingCountry(String(r.location ?? "")); } catch { abroad = null; }
    if (abroad) { dropped.abroad++; return false; }
    if (types && types.length) {
      let t = [];
      try { t = employmentOf({ employment_raw: r.employment_type ?? r.employment_raw ?? null, title: r.title ?? "", description: r.description ?? "" }); } catch { t = []; }
      if (!employmentVerdict(t, types, keepUnknown).keep) { dropped.type++; return false; }
    }
    return true;
  });
  return { keep, dropped };
}

/** Whether a request is a save of rows to the jobs table. Pure. */
export function isJobsSave(url, method, base) {
  if (String(method ?? "GET").toUpperCase() !== "POST") return false;
  const u = String(url ?? "");
  return Boolean(base) && u.startsWith(`${base}/rest/v1/jobs?`) && /[?&]on_conflict=/.test(u);
}

export function installSaveGate({ env = process.env, target = globalThis } = {}) {
  if (target.__apSaveGate) return target.__apSaveGate;
  const base = String(env.SUPABASE_URL ?? "").replace(/\/+$/, "");
  const real = target.fetch;
  const state = { abroad: 0, type: 0, saved: 0 };
  target.__apSaveGate = state;
  if (!base || typeof real !== "function" || env.AP_SAVE_GATE === "0") return state;
  const settings = new Map();
  const header = (init, name) => {
    const h = init?.headers;
    if (!h) return "";
    if (typeof h.get === "function") return h.get(name) ?? "";
    const k = Object.keys(h).find((x) => x.toLowerCase() === name.toLowerCase());
    return k ? String(h[k]) : "";
  };
  const settingsFor = async (init) => {
    const who = `${header(init, "authorization")}|${header(init, "x-act-as")}`;
    if (settings.has(who)) return settings.get(who);
    const p = (async () => {
      try {
        const headers = { apikey: header(init, "apikey"), Authorization: header(init, "authorization") };
        const act = header(init, "x-act-as");
        if (act) headers["x-act-as"] = act;
        const res = await real(`${base}/rest/v1/search_config?select=employment_types,employment_unknown&limit=1`, { headers });
        if (!res.ok) return null;
        const rows = await res.json();
        return Array.isArray(rows) && rows[0] ? rows[0] : null;
      } catch { return null; }
    })();
    settings.set(who, p);
    return p;
  };
  target.fetch = async function saveGatedFetch(input, init = {}) {
    const url = typeof input === "string" ? input : input?.url ?? String(input);
    const method = init?.method ?? (typeof input === "object" ? input?.method : undefined) ?? "GET";
    if (!isJobsSave(url, method, base) || typeof init?.body !== "string") return real(input, init);
    let rows;
    try { rows = JSON.parse(init.body); } catch { return real(input, init); }
    if (!Array.isArray(rows)) rows = [rows];
    const { keep, dropped } = gateRows(rows, await settingsFor(init));
    state.abroad += dropped.abroad;
    state.type += dropped.type;
    state.saved += keep.length;
    if (!keep.length) return new Response("[]", { status: 201, headers: { "content-type": "application/json" } });
    if (keep.length === rows.length) return real(input, init);
    return real(input, { ...init, body: JSON.stringify(keep) });
  };
  process.on("exit", () => {
    if (state.abroad || state.type) console.log(`save gate: set aside before saving ${state.abroad} posting(s) outside the United States, ${state.type} of an employment type not chosen; ${state.saved} saved through it`);
  });
  return state;
}

if (process.env.SAVEGATE_IMPORT_ONLY !== "1") installSaveGate();
