// Backpressure: whether a round should start another person's claims, and
// if not, why, in one line of counts.
//
// Three budgets, each read where it lives:
//   runner time  the job's own minutes (RUN_BUDGET_MIN, apply.yml) less what
//                has gone; a turn that cannot finish in what is left is not
//                started (a turn cut off by the job's timeout leaves a
//                posting in hand, which the recovery then sets out by hand)
//   model quota  the shared free pool's requests left today (provision.mjs:
//                documented free limits, less what today's rounds used).
//                The engine works without a model (deterministic answers,
//                written questions wait for the person), so by default an
//                empty pool is reported and claiming goes on; a run that
//                must have the model (BACKPRESSURE_MODEL=stop) stops instead
//   database     the database's size (storage_report, owner only, read
//                only) against the free plan's 500 MB; at the archival
//                policy's "critical" level (425 MiB, growth.mjs) a round
//                claims nothing more, since every application adds rows
//
// Every safeguard stays where it is: this can only make a round do LESS
// (fewer people's turns), never more. The daily cap, STOP, begin_submit,
// held and uncertain postings are the database's and the applier's.
//
//   FORUSERS_BACKPRESSURE=1   forusers.mjs asks before each person's turn (off when unset)
//
// Pure; no network.

const MiB = 1024 * 1024;

/** Defaults, each from where it is set or measured. */
export const LIMITS = {
  // A turn is never shorter than shareOfTime's floor (forusers.mjs, 8 min).
  minTurnMin: 8,
  // Time kept back at the end of a job for its own wrap-up (the "In short" step, the lane record).
  reserveMin: 5,
  // Model requests one application uses, measured (src/lib/provision.ts REQUESTS_PER_APPLICATION).
  requestsPerApplication: 16.5,
  // The free database (usage.mjs ALLOWANCES) and the archival policy's critical level (growth.mjs LEVELS).
  dbLimitBytes: 500 * MiB,
  dbStopBytes: 425 * MiB,
  dbWarnBytes: 350 * MiB,
};

/**
 * One decision. Inputs (each optional; a missing signal is not a reason to stop):
 *   elapsedMin, budgetMin   minutes gone and the job's whole budget
 *   turnMin                 minutes the next turn is given
 *   modelLeft               shared-pool requests left today (Infinity: a local or own model)
 *   modelPolicy             "carry-on" (default) or "stop"
 *   dbBytes                 the database's size now
 * Returns { claim, reasons: [...], notes: [...], room: { minutes, model, dbBytes } }.
 */
export function decide(s = {}, limits = LIMITS) {
  const reasons = [];
  const notes = [];
  const room = {};
  const num = (x) => (x === undefined || x === null || x === "" ? null : Number(x));
  const elapsed = num(s.elapsedMin);
  const budget = num(s.budgetMin);
  if (elapsed !== null && budget !== null && Number.isFinite(elapsed) && Number.isFinite(budget)) {
    const left = budget - elapsed - limits.reserveMin;
    const need = Math.max(limits.minTurnMin, num(s.turnMin) ?? limits.minTurnMin);
    room.minutes = Math.max(0, Math.floor(left));
    if (left < need) reasons.push(`runner time: ${Math.max(0, Math.floor(left))} min left of ${budget} (after ${limits.reserveMin} kept back), under the ${need} min a turn needs`);
  }
  const model = num(s.modelLeft);
  if (model !== null && !Number.isNaN(model)) {
    room.model = model;
    if (model < limits.requestsPerApplication) {
      if (String(s.modelPolicy || "carry-on") === "stop") reasons.push(`model quota: ${Math.max(0, Math.floor(model))} shared request(s) left today, under the ${limits.requestsPerApplication} one application uses`);
      else notes.push(`model quota: ${Math.max(0, Math.floor(model))} shared request(s) left today; carrying on without a model (saved answers and the record; written answers wait)`);
    }
  }
  const db = num(s.dbBytes);
  if (db !== null && Number.isFinite(db) && db > 0) {
    room.dbBytes = Math.max(0, limits.dbStopBytes - db);
    const mb = (b) => Math.round(b / MiB);
    if (db >= limits.dbStopBytes) reasons.push(`database: ${mb(db)} MB of the free ${mb(limits.dbLimitBytes)} MB, at or past the ${mb(limits.dbStopBytes)} MB line where claiming stops`);
    else if (db >= limits.dbWarnBytes) notes.push(`database: ${mb(db)} MB of the free ${mb(limits.dbLimitBytes)} MB, past the ${mb(limits.dbWarnBytes)} MB target`);
  }
  return { claim: reasons.length === 0, reasons, notes, room };
}

/** The line a round prints when it stops claiming: counts only. */
export function sayStop(d, served, line) {
  return `backpressure: stopped claiming after ${served} of ${line} people's turns; ${d.reasons.join("; ")}`;
}

/** How many more turns of `turnMin` fit in what is left (0 when none). */
export function turnsThatFit({ elapsedMin, budgetMin, turnMin }, limits = LIMITS) {
  const left = Number(budgetMin) - Number(elapsedMin) - limits.reserveMin;
  const each = Math.max(limits.minTurnMin, Number(turnMin) || limits.minTurnMin);
  return Number.isFinite(left) && left > 0 ? Math.floor(left / each) : 0;
}
