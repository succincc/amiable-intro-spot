// opswatch.ts: the queue watchdog's kept summary, the maintenance registry
// and the day's figures, shaped for the panel (fc/ops). Pure, so vitest
// checks it. Every part comes from panel_summary (kept by the engine's
// watchdog.mjs and maintreg.mjs); nothing here counts rows.

export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

export type QueueWatch = {
  ready: boolean;
  owner: boolean;
  watchdog: { [k: string]: Json } | null;
  daily: { [k: string]: Json } | null;
  maintenance: { [k: string]: Json } | null;
  note: string;
};

const obj = (v: unknown): { [k: string]: Json } | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as { [k: string]: Json }) : null;

/**
 * The parts the panel shows from one person's panel_summary body. The
 * maintenance registry (system-wide) for the owner only; never an id (the
 * engine keeps none, and any that appear are dropped).
 */
export function shapeQueueWatch(body: unknown, owner: boolean): QueueWatch {
  const b = obj(body);
  const kept = obj(b?.["watchdog"]);
  let watchdog: { [k: string]: Json } | null = null;
  if (kept) {
    const { ids: _ids, ...rest } = kept;
    watchdog = rest;
  }
  const daily = obj(b?.["daily"]);
  const maintenance = owner ? obj(b?.["maintenance"]) : null;
  return {
    ready: Boolean(watchdog),
    owner,
    watchdog,
    daily,
    maintenance,
    note: watchdog
      ? "Counted by the engine's queue watchdog at as_of; production measurement."
      : "Not counted yet: the queue watchdog keeps this once its summary is switched on (WATCHDOG_SAVE).",
  };
}
