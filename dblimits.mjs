/**
 * dblimits.mjs: the database guard's degraded and failed thresholds from one
 * repository variable, AP_DB_LIMITS (docs/RESILIENCE.md, "Thresholds").
 *
 * Every production workflow hands `AP_DB_LIMITS: ${{ vars.AP_DB_LIMITS }}`
 * to its runs (workflow-level env). forusers.mjs expands it at start, so
 * every job it launches inherits the values:
 *
 *   AP_DB_LIMITS="AP_DB_STOP_P95_MS=6000,AP_DB_STOP_ERR=0.2"
 *
 * Only the keys below are taken, only plain non-negative numbers, and a
 * variable already set on its own wins. Unset or empty: the code's defaults
 * (budget.mjs LIMITS, signinretry.mjs caps, dbhealth.mjs PROBE).
 */
export const LIMIT_KEYS = Object.freeze([
  "AP_DB_SLOW_P95_MS", "AP_DB_STOP_P95_MS", "AP_DB_SLOW_ERR", "AP_DB_STOP_ERR",
  "AP_DB_PER_MIN", "AP_DB_ROWS_PER_MIN", "AP_DB_IN_FLIGHT", "AP_DB_PAGE_PAUSE_MS",
  "AP_DB_SLOW_MS", "AP_DB_TRIP", "AP_DB_COOL_MS", "AP_DB_SLOW_PROBE_MS",
  "AP_RETRY_CAP", "AP_REST_RETRY_CAP",
  // fc/dbeff dbuse.mjs: the whole-run request ceiling, where a workflow did not set one for its job.
  "AP_DB_MAX_REQUESTS",
]);

/** The pairs AP_DB_LIMITS names: { key: value } for known keys and numeric values only. */
export function parseLimits(text) {
  const out = {};
  for (const part of String(text ?? "").split(/[,;\s]+/)) {
    const m = part.match(/^([A-Z0-9_]+)=([0-9]+(?:\.[0-9]+)?)$/);
    if (m && LIMIT_KEYS.includes(m[1])) out[m[1]] = m[2];
  }
  return out;
}

/** Sets each named threshold on `env` unless it is already set there; returns the keys set. */
export function expandLimits(env = process.env) {
  const set = [];
  for (const [k, v] of Object.entries(parseLimits(env.AP_DB_LIMITS))) {
    if (env[k] === undefined || env[k] === "") { env[k] = v; set.push(k); }
  }
  return set;
}
