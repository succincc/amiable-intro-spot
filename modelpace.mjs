/**
 * modelpace.mjs: each person's fair share of a shared free model's minute
 * (apx/perf, objective 3; switch MODEL_PACE=1, off unless set).
 *
 * The day's pool is already shared out equally per person (provision.mjs
 * fairShare / withinShare: nobody can spend another's daily share). What is
 * not shared out is the provider's MINUTE: a lane runs up to six people side
 * by side (forusers.mjs), each its own process on the same shared key, and
 * the free limits are per minute too (Gemini 10, Groq 30, OpenRouter 20,
 * provision.mjs FREE). Whoever asks first in a minute takes it, the others
 * meet 429 (17 of 21 Workday model requests refused, B8), wait 13 s, and
 * park questions as "allowance spent": first come, first served inside the
 * lane.
 *
 * With the switch on, each person's process holds itself to its part of the
 * minute: perMinute / (people side by side, AP_SIDE_BY_SIDE), as a minimum
 * spacing between its own requests to that provider. A request is delayed,
 * never dropped and never answered any differently. A person's own key and
 * the machine's own model are never paced. Not coordinated across lanes:
 * each lane is a separate runner (said, not hidden).
 */
import { DOCUMENTED_FREE as FREE } from "./provision.mjs";

const LAST = new Map();

/** The minimum spacing, in ms, for one person's requests to a shared provider: 0 when not paced. */
export function spacingMs(name, { env = process.env, own = false } = {}) {
  if (env.MODEL_PACE !== "1" || own || name === "local") return 0;
  const perMinute = Number(FREE[name]?.perMinute);
  if (!Number.isFinite(perMinute) || perMinute <= 0) return 0;
  const side = Math.max(1, Math.floor(Number(env.AP_SIDE_BY_SIDE) || 1));
  return Math.ceil((60_000 * side) / perMinute);
}

/** How long to wait before the next request to `name`, from the last one this process sent. */
export function waitFor(name, now = Date.now(), opts = {}) {
  const gap = spacingMs(name, opts);
  if (!gap) return 0;
  const last = LAST.get(name);
  return last === undefined ? 0 : Math.max(0, last + gap - now);
}

/** Wait this person's turn, then mark the request as sent. */
export async function pace(name, opts = {}) {
  const gap = spacingMs(name, opts);
  if (!gap) return 0;
  // The slot is taken before waiting: the process's own workers (several at once) queue behind each other.
  const now = Date.now();
  const last = LAST.get(name);
  const at = last === undefined ? now : Math.max(now, last + gap);
  LAST.set(name, at);
  const ms = at - now;
  if (ms > 0) await new Promise((r) => setTimeout(r, ms));
  return ms;
}

/** For tests: as at the start of a run. */
export function resetPace() {
  LAST.clear();
}
