/**
 * restore.mjs: gradual restoration after the database comes back
 * (docs/RESILIENCE.md). Pure rules; breaker.mjs applies them.
 *
 *   open    the database is unreachable: nothing that needs it runs
 *   canary  it answered again: one round of applying with at most
 *           CANARY_MAX_JOBS postings, and nothing else
 *   lanes   the canary finished healthy: the ordinary lanes (applying,
 *           the quick reader, the writers, the light readers, the mailbox),
 *           not the heavy readers
 *   heavy   the lanes finished healthy: everything, the heavy readers too
 *   closed  the heavy readers finished healthy: as before the outage
 *
 * Each stage moves on only when the runs it started have finished healthy;
 * a stage whose runs failed while the database answers is tried again (the
 * clock starts its round again), never skipped.
 */
export const STAGES = ["open", "canary", "lanes", "heavy", "closed"];
const envNum = (k, d, env = process.env) => (Number(env?.[k]) > 0 ? Number(env[k]) : d);
/** The canary round's size (repository variable RESTORE_CANARY_MAX_JOBS, default 5). */
export const CANARY_MAX_JOBS = envNum("RESTORE_CANARY_MAX_JOBS", 5);
/**
 * Widening needs evidence twice over: the stage's runs finished healthy AND
 * the last HEALTHY_N health measurements in a row said "up" (not degraded,
 * not down). Repository variable RESTORE_HEALTHY_N (default 3: about 15
 * minutes of good answers at one probe every RESTORE_PROBE_S, 300 s).
 */
export const HEALTHY_N = envNum("RESTORE_HEALTHY_N", 3);
export const PROBE_EVERY_S = envNum("RESTORE_PROBE_S", 300);
/** One health measurement taken while restoring: the consecutive "up" count, reset by anything else. */
export function measured(h, health) {
  if (!health) return h | 0;
  return health.state === "up" ? (h | 0) + 1 : 0;
}
/** The heavy readers: many rows read or written a run. */
export const HEAVY = new Set(["sweep.yml", "natcat.yml", "natcold.yml", "resolve.yml", "measure.yml", "storage.yml", "indexes.yml", "crawl.yml", "nearby.yml", "rebuild.yml", "storagebench.yml"]);
/** What a stage's health is judged by: the runs of these, started since the stage began. */
export const JUDGED_BY = { canary: ["apply.yml"], lanes: ["apply.yml"], heavy: ["sweep.yml", "measure.yml", "resolve.yml", "natcat.yml"] };
/** The run each stage starts at once, if none has started since it began. */
export const LEADS = { canary: { wf: "apply.yml", give: `as_scheduled=true,max_jobs=${CANARY_MAX_JOBS}` }, lanes: { wf: "apply.yml", give: "as_scheduled=true,max_jobs=60" } };
/** A heavy stage with nothing to judge closes after this long. */
export const HEAVY_QUIET_MIN = 120;

/**
 * Whether a workflow may run at a stage: { ok, why }. `health` is the last
 * probe's verdict where known: a heavy reader runs only while it is "up"
 * (disk-I/O-aware scheduling: a slow or unwell database is not given a
 * whole-table read on top of its load, whatever the stage).
 */
/** Read-only probes that run at every stage: they are how an outage and a recovery are seen. */
export const ALWAYS = new Set(["health.yml"]);
export function allowed(wf, stage, { maxJobs = null, freshOnly = false, health = null } = {}) {
  if (ALWAYS.has(wf)) return { ok: true, why: "" };
  if ((stage === "closed" || stage === "heavy") && HEAVY.has(wf) && health && health !== "up") {
    return { ok: false, why: `held: the database is ${health}; the heavy readers run only while it answers well` };
  }
  if (stage === "closed" || stage === "heavy") return { ok: true, why: "" };
  if (stage === "open") return { ok: false, why: "suspended: database unreachable" };
  if (stage === "canary") {
    if (wf === "apply.yml" && maxJobs !== null && Number(maxJobs) <= CANARY_MAX_JOBS && !freshOnly) return { ok: true, why: "" };
    return { ok: false, why: `held for restoration: only the canary round (at most ${CANARY_MAX_JOBS} postings) runs until it finishes healthy` };
  }
  if (stage === "lanes") {
    if (HEAVY.has(wf)) return { ok: false, why: "held for restoration: the heavy readers wait until the ordinary lanes finish healthy" };
    return { ok: true, why: "" };
  }
  return { ok: false, why: `unknown stage ${stage}` };
}

/** Whether the mailbox is read at a stage (it needs the database). */
export const mailAt = (stage) => stage === "lanes" || stage === "heavy" || stage === "closed";

/**
 * A stage's runs, judged: "next" (all finished, all healthy, at least one),
 * "wait" (none yet, or one still running), "again" (one failed).
 * runs: [{ status, healthy }]
 */
export function judge(runs) {
  if (!runs.length) return "wait";
  if (runs.some((r) => r.status !== "completed")) return "wait";
  if (runs.some((r) => !r.healthy)) return "again";
  return "next";
}

/** The stage after this one. */
export function after(stage) {
  return stage === "canary" ? "lanes" : stage === "lanes" ? "heavy" : stage === "heavy" ? "closed" : stage;
}

/**
 * Whether a completed run counts as healthy: a success; or, for a round of
 * applying with a lane per portal, its gate passed and at most two lanes
 * failed (one portal's own trouble is not the database's).
 */
export function healthyRun(run, jobs = null) {
  if (run.conclusion === "success") return true;
  if (run.conclusion !== "failure" || !jobs) return false;
  const gate = jobs.find((j) => /^gate$/.test(j.name));
  const lanes = jobs.filter((j) => j.name !== "gate");
  if (!gate || gate.conclusion !== "success" || lanes.length < 3) return false;
  return lanes.filter((j) => j.conclusion === "failure").length <= 2;
}
