/**
 * dbuse.mjs: what one engine process asks of the database, counted, and a
 * ceiling it may not pass (fc/dbeff, Workstream 4 item 7).
 *
 * Preloaded by forusers.mjs into every script it starts (`node --import
 * ./dbuse.mjs`). It wraps fetch for the database's API (SUPABASE_URL /rest/v1
 * and /auth/v1) and nothing else, and at exit prints one line of counts:
 * requests by method, rows answered (Content-Range or the list's length) and
 * bytes both ways, and sign-ins. Counts only, never a path, a value or a body:
 * the log is public.
 *
 * The ceiling, AP_DB_MAX_REQUESTS (none unless set; the workflows set one per
 * job): past it, every further request of the process is refused at once,
 * before it leaves, with "DB_BUDGET", exactly as a database that cannot be
 * reached is met. Every engine script already handles that without losing or
 * repeating anything (the 1 Dec outage: 0 lost, 0 duplicates); the request in
 * flight when the ceiling is reached completes. The line then says the
 * ceiling was reached, so the run's log shows it.
 *
 * fc/resilience's budget.mjs paces requests a minute; it imports that
 * branch's signinretry.mjs (prodFence), which this branch does not have, so
 * it is not copied here. The two compose: this one is a whole-run total.
 */
import "./quiet.mjs";

/** The ceiling from the environment, or Infinity. */
export function ceilingFrom(env = process.env) {
  const n = Number(env.AP_DB_MAX_REQUESTS);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : Infinity;
}

/** The rows a reply answered: from Content-Range ("0-999/*"), else null. */
export function rowsOf(contentRange) {
  const m = /^(\d+)-(\d+)\//.exec(String(contentRange ?? ""));
  return m ? Number(m[2]) - Number(m[1]) + 1 : null;
}

/**
 * The shape of a request, for the line of its heaviest kinds (5 Dec 2026: the database stopped answering twice in one
 * evening, and which reads cost the most was not to be had from the run logs): the method, the table and the NAMES of
 * its filters and options, sorted; never a value. "GET jobs?order,select,status". Pure.
 */
export function shapeOf(method, url, base) {
  try {
    const u = new URL(url);
    const table = u.pathname.replace(/^.*\/rest\/v1\//, "").split("/")[0].replace(/[^a-z0-9_]/gi, "").slice(0, 40) || "?";
    const keys = [...new Set([...u.searchParams.keys()].map((k) => k.replace(/[^a-z0-9_]/gi, "").slice(0, 24)))].filter(Boolean).sort();
    return `${method} ${table}${keys.length ? `?${keys.join(",")}` : ""}`;
  } catch {
    return `${method} ?`;
  }
}

/** The kinds of request that answered the most rows, largest first: "rows×calls shape". Words and numbers only. */
export function heaviestLine(byShape, top = 6) {
  const list = Object.entries(byShape).sort((a, b) => b[1].rows - a[1].rows || b[1].calls - a[1].calls).slice(0, top);
  return list.length ? `database reads by kind (this process, most rows first): ${list.map(([k, v]) => `${v.rows} rows in ${v.calls} call(s) ${k}`).join("; ")}` : "";
}

/** One line of counts, words and numbers only. */
export function useLine(u) {
  const methods = Object.entries(u.byMethod).sort().map(([m, n]) => `${m} ${n}`).join(", ");
  return `database use (this process): ${u.requests} request(s)${methods ? ` (${methods})` : ""}, ${u.rows} row(s) answered, ${Math.round(u.bytesIn / 1024)} KB answered, ${Math.round(u.bytesOut / 1024)} KB sent, ${u.signIns} sign-in(s), ${u.refreshes} refresh(es)${u.refused ? `; ceiling of ${u.ceiling} reached: ${u.refused} further request(s) refused` : ""}`;
}

export function installUse({ env = process.env, target = globalThis, print = (l) => process.stderr.write(`${l}\n`) } = {}) {
  const real = target.fetch;
  const base = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  if (!real || !base || target.__apDbUse) return null;
  const u = { requests: 0, byMethod: {}, byShape: {}, rows: 0, bytesIn: 0, bytesOut: 0, signIns: 0, refreshes: 0, refused: 0, ceiling: ceilingFrom(env) };
  target.fetch = async function useFetch(input, init) {
    const url = typeof input === "string" ? input : input?.url ?? String(input);
    if (!url.startsWith(`${base}/rest/v1/`) && !url.startsWith(`${base}/auth/v1/`)) return real(input, init);
    if (url.startsWith(`${base}/auth/v1/token`)) {
      const res = await real(input, init);
      // Preloaded before session.mjs, so a sign-in it answers from the kept session never reaches here: these are real ones.
      if (/grant_type=password/.test(url)) u.signIns++;
      else if (/grant_type=refresh_token/.test(url)) u.refreshes++;
      return res;
    }
    if (u.requests >= u.ceiling) {
      u.refused++;
      throw new TypeError("fetch failed", { cause: { code: "DB_BUDGET", message: "the run's database request ceiling is reached" } });
    }
    u.requests++;
    const method = String(init?.method || (typeof input === "object" && input?.method) || "GET").toUpperCase();
    u.byMethod[method] = (u.byMethod[method] ?? 0) + 1;
    if (typeof init?.body === "string") u.bytesOut += Buffer.byteLength(init.body);
    const res = await real(input, init);
    const shape = (u.byShape[shapeOf(method, url, base)] ??= { calls: 0, rows: 0 });
    shape.calls++;
    try {
      const cl = res.headers.get("content-length");
      const rows = rowsOf(res.headers.get("content-range"));
      if (rows !== null) { u.rows += rows; shape.rows += rows; }
      if (cl !== null && Number(cl) >= 0) u.bytesIn += Number(cl);
      else {
        // No length given (a chunked reply): read a copy to count it.
        const body = await res.clone().arrayBuffer();
        u.bytesIn += body.byteLength;
        if (rows === null && body.byteLength && new Uint8Array(body)[0] === 0x5b) {
          try { const j = JSON.parse(Buffer.from(body).toString("utf8")); if (Array.isArray(j)) { u.rows += j.length; shape.rows += j.length; } } catch { /* not a list */ }
        }
      }
    } catch { /* counting never fails a request */ }
    return res;
  };
  target.__apDbUse = u;
  process.on("exit", () => {
    if (u.requests || u.refused || u.signIns) print(useLine(u));
    const heavy = heaviestLine(u.byShape);
    if (heavy && u.rows >= 1000) print(heavy);
  });
  return u;
}

if (process.env.AP_DB_USE !== "0") installUse();
