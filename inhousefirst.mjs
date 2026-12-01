// In-house-first tailoring for Smart Tailoring (mode B).
//
// Before: every resume was first put to the shared free model (tailor.mjs
// tailorResume, from tailor.yml ahead of time and from the applier at the
// claim), and the in-house writer (resumecraft.mjs) ran only when the model
// could not answer. Resume writing was the largest single use of the shared
// allowance.
//
// Now (owner approval, subject to the comparison in resumecompare.mjs): the
// page is composed in-house first, from the verified record only, and judged
// by the independent judge (resumejudge.mjs). The outside model is asked only
// where the judge finds something on the in-house page a rewrite could
// measurably improve (the rule below, MODEL_RULE), and its page is used only
// where the same judge scores it better by a margin, with no unsupported
// sentence; otherwise the in-house page goes. Mode A (their own resume),
// mode D (their own key) and the arrangement fall-backs are untouched.
//
// RESUME_INHOUSE_FIRST=off (repository variable or environment) returns to
// the model-first path exactly as before. Counts only are kept (INHOUSE).

import { buildRecord } from "./resumerecord.mjs";
import { craftResume } from "./resumecraft.mjs";
import { tailorResume, rolesText } from "./tailor.mjs";
import { judgeResume } from "./resumejudge.mjs";
import { qualificationLines } from "./candidate.mjs";
import { modelRequests } from "./answers.mjs";

/** On unless switched off. */
export const inHouseFirstOn = (env = process.env) => String(env.RESUME_INHOUSE_FIRST ?? "").trim().toLowerCase() !== "off";

/**
 * When the outside model is worth a request, and when its page is used.
 * Fixed here so the comparison, the applier and tailor.yml apply one rule.
 */
export const MODEL_RULE = {
  // Ask only when the in-house page leaves out record-supported essential requirements...
  essentialBelow: 0.9,
  // ...or shows fewer than half of them in its top third (what a screener reads first)...
  topThirdBelow: 0.5,
  // ...or breaks a length/layout rule, or (never expected) fails its own factual check.
  // Use the model's page only when it has no unsupported unit, covers at least as many
  // essential requirements, and scores this many composite points (0-100) higher.
  margin: 3,
};

/** Counts for the run's log and runs.detail: never text. */
export const INHOUSE = { composed: 0, sentInHouse: 0, modelAsked: 0, modelRequests: 0, modelUsed: 0, modelNotBetter: 0, modelFailed: 0, noKey: 0, noRecord: 0 };
export function resetInHouse() { for (const k of Object.keys(INHOUSE)) INHOUSE[k] = 0; }

/** Everything the person's record holds, as text: the judge's source. */
export function recordSource(profile = {}, roleRows = [], confirmed = []) {
  return [
    profile?.resume_text, rolesText(roleRows ?? []), confirmed?.length ? qualificationLines(confirmed) : "",
    profile?.full_name, profile?.email, profile?.phone, profile?.city, profile?.state, profile?.linkedin_url,
  ].filter(Boolean).join("\n");
}

const share = ([a, b]) => (b ? a / b : 1);

/** Whether the judge's reading of the in-house page calls for the model, and why (counts and labels only). */
export function modelWorth(judged) {
  if (!judged) return { ask: true, why: "no in-house page" };
  if (judged.accuracy.unsupported > 0) return { ask: true, why: "the in-house page failed the factual check" };
  if (share(judged.coverage.essential) < MODEL_RULE.essentialBelow) return { ask: true, why: `essential requirements shown ${judged.coverage.essential[0]}/${judged.coverage.essential[1]}` };
  if (share(judged.coverage.topEssential) < MODEL_RULE.topThirdBelow) return { ask: true, why: `essential requirements in the top third ${judged.coverage.topEssential[0]}/${judged.coverage.topEssential[1]}` };
  const fmt = judged.format.problems.filter((p) => !/pages$/.test(p));
  if (fmt.length) return { ask: true, why: `layout: ${fmt[0]}` };
  return { ask: false, why: "the in-house page meets the rule" };
}

/** Whether the model's page measurably improves on the in-house one (same judge, same source). */
export function modelBetter(judgedModel, judgedInHouse) {
  if (!judgedModel) return { better: false, why: "no model page" };
  if (judgedModel.accuracy.unsupported > 0) return { better: false, why: `the model's page has ${judgedModel.accuracy.unsupported} unsupported unit(s)` };
  if (share(judgedModel.coverage.essential) < share(judgedInHouse.coverage.essential)) return { better: false, why: "the model's page shows fewer essential requirements" };
  if (judgedModel.quality < judgedInHouse.quality + MODEL_RULE.margin) return { better: false, why: `not better by ${MODEL_RULE.margin} points (${judgedModel.quality} vs ${judgedInHouse.quality})` };
  return { better: true, why: `better by ${Math.round(10 * (judgedModel.quality - judgedInHouse.quality)) / 10} points` };
}

/**
 * One posting's resume, in-house first. Returns
 *   { text, mode: "inhouse" | "model" | null, why, modelRequests, judged }
 * text null: no in-house page could be made (no roles on the record); the
 * caller goes on as before. Never throws.
 */
export async function tailorFirst({ job, profile, roleRows = [], confirmed = [], roles = "", apiKey = null, model = tailorResume, log = () => {} }) {
  let craft = null;
  try { craft = craftResume(buildRecord(profile, roleRows, confirmed), job, profile); } catch { craft = null; }
  if (!craft?.text) { INHOUSE.noRecord++; return { text: null, mode: null, why: "no in-house page (no roles on the record or no posting text)", modelRequests: 0 }; }
  INHOUSE.composed++;
  const source = recordSource(profile, roleRows, confirmed);
  const h = judgeResume({ text: craft.text, source, job, profile });
  const gate = modelWorth(h);
  const inHouse = (why, requests = 0, extra = {}) => { INHOUSE.sentInHouse++; return { text: craft.text, mode: "inhouse", why, modelRequests: requests, judged: { inHouse: h, ...extra }, craft }; };
  if (!gate.ask) return inHouse(gate.why);
  if (!apiKey) { INHOUSE.noKey++; return inHouse(`${gate.why}; no model key here`); }
  INHOUSE.modelAsked++;
  const before = modelRequests().requests;
  let made;
  try { made = await model({ job, profile, roles, apiKey }); } catch (e) { made = { text: null, why: String(e?.message ?? e).slice(0, 40) }; }
  const used = Math.max(1, modelRequests().requests - before);
  INHOUSE.modelRequests += used;
  if (!made?.text) { INHOUSE.modelFailed++; return inHouse(`${gate.why}; the model gave nothing usable (${made?.why ?? "?"})`, used); }
  const m = judgeResume({ text: made.text, source, job, profile });
  const verdict = modelBetter(m, h);
  log(`    resume: in-house first — the model was asked (${gate.why}); ${verdict.better ? "its page is used" : "the in-house page is kept"}: ${verdict.why}`);
  if (!verdict.better) { INHOUSE.modelNotBetter++; return inHouse(`${gate.why}; ${verdict.why}`, used, { model: m }); }
  INHOUSE.modelUsed++;
  return { text: made.text, mode: "model", why: verdict.why, modelRequests: used, judged: { inHouse: h, model: m }, made };
}
