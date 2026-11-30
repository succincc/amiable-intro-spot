// Where an application's own minutes go, phase by phase, measured in the
// round itself: the evidence the database cannot give (its rows say when a
// posting was claimed and sent, not what happened between).
//
//   opened            the claim's window made, to the posting's page loaded
//   resume ready      the posting read and the resume for it made
//   form filled       every screen and question, sign-in included, up to
//                     the final Submit being put on the record
//   Submit returned   the press itself
//   ended             reading what the employer's page said after it
//
// One line at the end of the round (apply.mjs, beside "what this run
// spent"), each phase as a median and a 90th percentile with how many; and
// the whole application by hiring system. Counts and seconds only.
import { median, quantile, SMALL } from "./reporting.mjs";

const ORDER = ["opened", "resume ready", "form filled", "Submit returned", "ended"];
const T = new Map();

/** The clock for one posting's application starts (applyToJob). */
export function phaseStart(id, system = null, now = Date.now()) {
  if (!id) return;
  T.set(String(id), { start: now, system: systemWord(system), marks: {} });
}

/** A phase reached (the first time only: a second way in does not move it). */
export function phase(id, name, now = Date.now()) {
  const t = T.get(String(id ?? ""));
  if (!t || !ORDER.includes(name) || t.marks[name] !== undefined) return;
  t.marks[name] = now;
}

/** How it ended, and the last mark. */
export function phaseEnd(id, status, now = Date.now()) {
  const t = T.get(String(id ?? ""));
  if (!t || t.status !== undefined) return;
  phase(id, "ended", now);
  t.status = String(status ?? "?");
}

const systemWord = (s) => {
  const k = String(s ?? "").toLowerCase().trim();
  return !k ? "own site" : /^[a-z0-9_-]{1,24}$/.test(k) ? k : "other";
};

/** The seconds of each phase, from one application's marks: a phase not reached is left out, and the next is timed from the last mark reached. Pure. */
export function phaseGaps(t) {
  const out = {};
  let prev = t.start;
  for (const name of ORDER) {
    const at = t.marks[name];
    if (at === undefined) continue;
    out[name] = Math.max(0, (at - prev) / 1000);
    prev = at;
  }
  if (t.marks.ended !== undefined) out.whole = Math.max(0, (t.marks.ended - t.start) / 1000);
  return out;
}

/** The round's lines. Pure over the given records (the module's own by default). */
export function phaseSummary(records = [...T.values()]) {
  const done = records.filter((t) => t.marks.ended !== undefined);
  if (!done.length) return [];
  const secs = (xs) => {
    const s = xs.filter(Number.isFinite);
    return s.length ? `median ${Math.round(median(s))}s, p90 ${Math.round(quantile(s, 0.9))}s, n=${s.length}${s.length < SMALL ? "*" : ""}` : "none";
  };
  const by = {};
  for (const t of done) for (const [k, v] of Object.entries(phaseGaps(t))) (by[k] ??= []).push(v);
  const sys = {};
  for (const t of done) (sys[t.system] ??= []).push(phaseGaps(t).whole);
  const sent = done.filter((t) => t.status === "applied");
  return [
    `phases of the ${done.length} application(s) this round (${sent.length} sent): ` + [...ORDER, "whole"].filter((k) => by[k]).map((k) => `${k} ${secs(by[k])}`).join("; "),
    `  whole application by hiring system: ${Object.entries(sys).sort((a, b) => b[1].length - a[1].length).map(([k, v]) => `${k} ${secs(v)}`).join("; ")}`,
    sent.length ? `  of those sent: form filled ${secs(sent.map((t) => phaseGaps(t)["form filled"]))}; whole ${secs(sent.map((t) => phaseGaps(t).whole))}` : "  none sent this round",
    "  (* fewer than ten)",
  ];
}
