// Questions cut short, read whole from the hiring system itself.
//
// A parked posting's note keeps the start of a question where the note's
// own length cut it (answerpath.mjs stopsOf). On Greenhouse the posting's
// public job board data lists every question of its application form, each
// with its own label and choices (boards-api.greenhouse.io ... ?questions=true,
// the same public data placing.mjs and crawl.mjs read; no sign-in, nothing
// sent). The one label that starts with all of a cut stop is that question
// whole (answerpath.mjs fullWording, the same match as every other writing):
// recorded as a question waiting for the person's answer, as the applier
// records one it reads whole on the page (apply.mjs recordUnknowns,
// wording.mjs), so the answer path reads it whole and the review asks it in
// its own words. Wording and choices only: never an answer.
//
// Voluntary self-identification (the form's compliance and demographic
// sections) is never read: those are the person's standing choices.
import { greenhouseDetailUrl } from "./placing.mjs";
import { stopsOf, fullWording, machineStop, PREVIOUS_WORKER } from "./answerpath.mjs";

const SELF_ID = /\b(gender|race|ethnic\w*|hispanic|latin[oax]|veteran|disabilit\w*|sexual orientation|transgender|pronouns?)\b/i;

/** The questions of one Greenhouse posting's public data, each { question, options, type }. Pure. */
export function greenhouseQuestionRows(json) {
  const out = [];
  for (const q of Array.isArray(json?.questions) ? json.questions : []) {
    const label = String(q?.label ?? "").replace(/\s+/g, " ").trim();
    if (label.length < 10 || label.length > 400 || SELF_ID.test(label)) continue;
    const fields = (Array.isArray(q?.fields) ? q.fields : []).filter((f) => !/hidden|file/.test(String(f?.type ?? "")));
    if (!fields.length) continue;
    const options = fields.flatMap((f) => (Array.isArray(f?.values) ? f.values.map((v) => String(v?.label ?? "").replace(/\s+/g, " ").trim()) : [])).filter(Boolean).slice(0, 40);
    const t = String(fields[0]?.type ?? "");
    out.push({ question: label.slice(0, 300), options, type: /multi_select/.test(t) ? "checkbox" : /single_select/.test(t) ? "select" : t === "textarea" ? "textarea" : "text", from: "hiring system" });
  }
  return out;
}

/** The posting's Greenhouse public data address with its questions, or null. Pure. */
export function greenhouseQuestionsUrl(job) {
  for (const u of [job?.url, job?.apply_url]) {
    const d = u ? greenhouseDetailUrl(String(u)) : null;
    if (d) return `${d}?questions=true`;
  }
  return null;
}

/** The stops of a parked posting cut short with no whole writing in `rows`. Pure. */
export function cutStops(job, rows = []) {
  const company = job?.company ?? "";
  return stopsOf(job?.last_error)
    .map((st) => ({ ...st, item: machineStop(st.item) }))
    .filter((st) => st.cut && st.item !== PREVIOUS_WORKER && fullWording(st, company, rows).cut);
}

/**
 * For each parked posting on Greenhouse with a stop cut short and no whole
 * writing on record, the posting's questions from the system's public data:
 * { rows (every question read, wording only), completes: [{ jobId, question,
 * options, type }] (the ones that are a cut stop whole), fetched, failed }.
 * At most `limit` postings; `fetchJson(url)` reads one address.
 */
export async function greenhouseWholeWordings(jobs = [], { known = [], fetchJson, limit = 12 } = {}) {
  const out = { rows: [], completes: [], fetched: 0, failed: 0, eligible: 0 };
  const todo = (jobs ?? []).filter((j) => greenhouseQuestionsUrl(j) && cutStops(j, known).length);
  out.eligible = todo.length;
  for (const j of todo.slice(0, limit)) {
    let json = null;
    try { json = await fetchJson(greenhouseQuestionsUrl(j)); } catch { json = null; }
    if (!json) { out.failed++; continue; }
    out.fetched++;
    const rows = greenhouseQuestionRows(json);
    out.rows.push(...rows);
    for (const st of cutStops(j, known)) {
      const w = fullWording(st, j.company ?? "", rows);
      if (w.cut) continue;
      const row = rows.find((r) => r.question === w.question) ?? { question: w.question, options: w.options, type: "text" };
      if (!out.completes.some((c) => c.question === row.question)) out.completes.push({ jobId: j.id, question: row.question, options: row.options ?? [], type: row.type ?? "text" });
    }
  }
  return out;
}

/** A public address read as JSON, with a time limit; null on anything but a 200. */
export async function readJson(url, ms = 8000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { accept: "application/json" } });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** One recorded question waiting for the person's answer, as apply.mjs recordUnknowns writes it. Pure. */
export function waitingRow(c) {
  const key = String(c.question).toLowerCase().replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  if (key.length < 4) return null;
  const row = { q_key: key, question: String(c.question).slice(0, 300), answer: "", field_type: c.type ?? "text", confirmed: false };
  return (c.options ?? []).length ? { ...row, options: c.options.slice(0, 40) } : row;
}
