// What a lane of a round records about the questions it answered and the
// requests it made to the free models, by the hiring system of each posting
// it worked (runs.detail.lanes[key].byAts), and under a key of its own.
//
// Two things made the per-portal figures wrong (modeluse.mjs, 29 Nov:
// Greenhouse "45 tried, 0 sent" where the postings themselves said 72
// tried, 50 sent):
//
//  - The key. A shard ("greenhouse@1of2") ran as "greenhouse", and both
//    shards of a portal wrote their entry under "owner:greenhouse": the
//    second written replaced the first. Workday's three shards kept one.
//    The key now carries the shard.
//  - The lane is not the portal. The "other" and "none" lanes work several
//    systems; a board's lane follows a posting to the employer's own
//    system. Each lane now counts per posting's system as well, and the
//    reporter reads those where they are recorded.
//
// Counts only: no question, answer, employer or person. Pure, so unit.mjs
// holds it.

/** The counters about questions and the models, kept per hiring system as well as per lane. */
export const MODEL_PARTS = [
  "model asked for an answer",
  "model asked to pick from a list",
  "model call for list picks",
  "question settled by the record, no model",
  "question settled by a saved answer",
  "question settled by the model",
  "question left for the person",
  "list question the free model could not be asked: every one at its limit",
  "posting waiting on the free model allowance",
  "list pick reused for the same question and the same list",
  "model request",
  "model request answered",
  "model request refused: free limit reached (429)",
  "model request: model busy",
  "model request failed",
  "model request to another free provider",
  "every free model at its limit: a pause",
  "model list read (not a request for an answer)",
  "answer from the meaning of the list's lines, shown by the form as chosen",
  "box for one fact, never written by the model",
  "follow-up box left empty, not written by the model",
  "saved answer about another employer, not used for this one",
  "the person's own answer, used for the same question in other words",
];
const KEPT = new Set(MODEL_PARTS);
const isKept = (what) => KEPT.has(what) || String(what).startsWith("model request for ");

/**
 * The lane's key on the round's record: whose round ("owner", or "other"
 * with the person counted, never named) and the lane as the workflow named
 * it, shard included. `raw` is ATS_ONLY before the shard was taken off it.
 */
export function laneKey(raw, actAs = "") {
  const lane = String(raw || "all").replace(/[^a-z0-9@_-]/gi, "").slice(0, 24) || "all";
  return `${actAs ? "other" : "owner"}:${lane}`;
}

/** A tally per hiring system: tried, sent and the counters above. */
export function perAtsTally() {
  const by = {};
  const of = (ats) => (by[String(ats || "none").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 24) || "none"] ??= { tried: 0, sent: 0, parts: {} });
  return {
    /** A counter reached while working a posting of this system. */
    add(ats, what, n = 1) {
      if (!ats || !isKept(what)) return;
      const p = of(ats).parts;
      p[what] = (p[what] ?? 0) + n;
    },
    /** A posting of this system tried, and whether it went. */
    outcome(ats, sent) {
      const t = of(ats);
      t.tried++;
      if (sent) t.sent++;
    },
    snapshot() {
      return JSON.parse(JSON.stringify(by));
    },
  };
}

/** The counters for one request event from answers.mjs onModelRequest. */
export function requestParts({ event, provider, purpose }) {
  if (event === "request") {
    const out = ["model request", `model request for ${String(purpose || "other").replace(/[^a-z ]/g, "").slice(0, 16)}`];
    if (provider && provider !== "gemini") out.push("model request to another free provider");
    return out;
  }
  if (event === "ok") return ["model request answered"];
  if (event === "429") return ["model request refused: free limit reached (429)"];
  if (event === "busy") return ["model request: model busy"];
  if (event === "failed") return ["model request failed"];
  if (event === "pause") return ["every free model at its limit: a pause"];
  if (event === "list") return ["model list read (not a request for an answer)"];
  return [];
}
