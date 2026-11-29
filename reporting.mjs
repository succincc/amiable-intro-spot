// What the read-only reporters share (latency.mjs, conversations.mjs,
// effectiveness.mjs): signing in as verify.mjs does, reading every page of a
// query, and saying a spread of numbers with how many there were.
//
// Reads only. Nothing here writes, and nothing it prints names anyone.

const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

/** The value at a fraction of the way along, nearest rank; null for none. */
export function quantile(xs, q) {
  const s = (xs ?? []).filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const i = Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1));
  return s[i];
}

/** Median the usual way (the middle, or the mean of the two middles); null for none. */
export function median(xs) {
  const s = (xs ?? []).filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** The fewest in a sample before its spread is more than an anecdote. */
export const SMALL = 10;

/** Hours, said briefly: minutes under one hour, hours to one place, days past two. */
export function hours(h) {
  if (!Number.isFinite(h)) return "-";
  if (h < 1) return `${Math.round(h * 60)} min`;
  if (h < 48) return `${h.toFixed(1)} h`;
  return `${(h / 24).toFixed(1)} d`;
}

/** "median 1.2 h, p90 5.0 h, n=34", or "none" — with the sample said small when it is. */
export function spread(xs) {
  const s = (xs ?? []).filter((x) => Number.isFinite(x));
  if (!s.length) return "none (n=0)";
  return `median ${hours(median(s))}, p90 ${hours(quantile(s, 0.9))}, n=${s.length}${s.length < SMALL ? " (small sample)" : ""}`;
}

/** A share as "12% (3 of 25)", or the count alone under `enough`. */
export function share(a, b, enough = 1) {
  if (!b) return "none yet (0 of 0)";
  return b >= enough ? `${Math.round((100 * a) / b)}% (${a} of ${b})` : `${a} of ${b}`;
}

/** Hours between two times given as ISO text or milliseconds, or NaN. */
export function gapH(from, to) {
  const a = typeof from === "number" ? from : Date.parse(from ?? "");
  const b = typeof to === "number" ? to : Date.parse(to ?? "");
  return Number.isFinite(a) && Number.isFinite(b) ? (b - a) / HOUR : NaN;
}

/** Each posting's events, by kind, as lists of times in order. */
export function eventTimes(events) {
  const by = new Map();
  for (const e of events ?? []) {
    const t = Date.parse(e?.at ?? "");
    if (!e?.job_id || !Number.isFinite(t)) continue;
    const one = by.get(e.job_id) ?? {};
    (one[e.kind] ??= []).push(t);
    by.set(e.job_id, one);
  }
  for (const one of by.values()) for (const k of Object.keys(one)) one[k].sort((a, b) => a - b);
  return by;
}

/**
 * Signed in as the runner is (verify.mjs, uncertain.mjs): the owner's login,
 * with AP_ACT_AS naming whose round it is. Returns readers that never throw:
 * a table or column that is not there reads as null, so a reporter says
 * "not there yet" rather than stopping.
 */
export async function signedIn(env = process.env, fetchImpl = fetch) {
  const url = env.SUPABASE_URL;
  const anon = env.SUPABASE_ANON_KEY;
  const actAs = env.AP_ACT_AS ? { "x-act-as": env.AP_ACT_AS } : {};
  const sign = await fetchImpl(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: anon, "Content-Type": "application/json" },
    body: JSON.stringify({ email: env.APPLYPILOT_EMAIL, password: env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: anon, ...actAs, Authorization: `Bearer ${(await sign.json()).access_token}` };
  /** One query's rows, or null when it cannot be read. */
  const rows = async (path) => {
    const res = await fetchImpl(`${url}/rest/v1/${path}`, { headers });
    return res.ok ? res.json() : null;
  };
  /** Every page of a query (it must carry an order), or null when the first cannot be read. */
  const all = async (path, max = 50000) => {
    const out = [];
    for (let from = 0; from < max; from += 1000) {
      const res = await fetchImpl(`${url}/rest/v1/${path}&offset=${from}&limit=1000`, { headers });
      if (!res.ok) return from === 0 ? null : out;
      const page = await res.json();
      out.push(...page);
      if (page.length < 1000) break;
    }
    return out;
  };
  /** The first of several selects that the database answers (newer columns first). */
  const first = async (...paths) => {
    for (const p of paths) {
      const got = await all(p);
      if (got) return got;
    }
    return null;
  };
  return { rows, all, first };
}

/** An ISO time a number of days back, as a query writes it. */
export const since = (days, now = Date.now()) => encodeURIComponent(new Date(now - days * DAY).toISOString());
