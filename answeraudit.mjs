// Every item the person is asked, one by one, in counts: what kind of
// question it is, and the exact rule that sent it to them.
//
//   node forusers.mjs answeraudit.mjs
//
// For each person, every question their parked postings stopped on and
// every unverified answer the review shows is run through the answer path
// (answerpath.mjs) as the applier now runs it, with every writing of the
// person's own record a cut-short question may be completed from
// (wording.mjs), and put in one class:
//
//   on file          already answered, compatible with the form's list
//   derivable        from the resume or the verified profile
//   calculable       from dated employment (years, prior employment)
//   written          a written answer from the resume and the posting
//   standing         a one-time standing statement, fact or choice
//   employer         about this employer only, and genuinely unknown
//   personal/legal   only the person may confirm (protected topics, attestations)
//   optional         optional, safely left empty
//   cut short        only the start on record, no whole writing anywhere
//
// with the rule that escalated each one, the sources the cut ones were
// completed from, and the shortest review: one item per underlying fact,
// in the order of the postings each frees. Reads only; counts, classes and
// the program's own rule words only, never a question, an answer or an
// employer.
import "./quiet.mjs";
import { allRows } from "./pages.mjs";
import { planPosting, planAnswer, statementsWithTimes, stopsOf, GROUP_WORDING_AT, PREVIOUS_WORKER, machineStop, fullWording, wordingOffer, leftKind } from "./answerpath.mjs";
import { heldFacts, asVerified, statementsFrom } from "./factgate.mjs";
import { wordingRows } from "./wording.mjs";
import { topicOf } from "./options.mjs";
import { knowledgeAnswer } from "./knowledge.mjs";
import { questionKey } from "./normalize.mjs";
import { shapeOf, stillWaitingWhy } from "./answergap.mjs";
import { greenhouseWholeWordings, readJson, waitingRow } from "./ghwording.mjs";
import { splitStops, splitLines } from "./stopsplit.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};

const SETTLING = { terminated: "No", restrictive_agreement: "No", debarment: "No", resume_complete: "Yes" };
const MORE = { relatives: "No", other_citizenship: "No", licences_complete: "Yes" };
export const CLASSES = ["on file", "derivable", "calculable", "written", "standing", "employer", "personal/legal", "optional", "cut short"];
const PROTECTED = new Set(["compound", "selfid", "workauth", "sponsorship", "citizenship", "clearance", "criminal", "age", "prior", "termination", "conflict", "restrictive", "ack"]);
export const OPTIONAL = /\(optional\)|\boptional\b|^(middle (name|initial)|preferred (first )?name|nickname|address line 2|apartment|suite|twitter|github|portfolio|personal (web ?site|url)|web ?site|other (web ?site|url|links?))\b/;
const DATED = /\byears?\b|\bdated\b|\bwork history\b|\bemployment\b|\bmonths?\b/i;

/**
 * The class of one item of a posting's plan (answerpath.mjs planPosting)
 * and the rule that sent it to the person, or that answered it. Pure.
 */
export function classify(item, company = "", p = {}) {
  const q = String(item?.question ?? "");
  const why = String(item?.why ?? "");
  if (item.source === "verified") return { cls: /own answer/.test(why) ? "on file" : "derivable", rule: why || "the record" };
  if (item.source === "derived") return { cls: DATED.test(why) ? "calculable" : "derivable", rule: why || "the record" };
  if (item.source === "deduced") return { cls: /work history/.test(why) ? "calculable" : "standing", rule: why || "a deduction" };
  if (item.source === "generated") return { cls: "written", rule: why || "written" };
  if (item.cut) return { cls: "cut short", rule: "only the start on record (the portal's error list cut it), no whole writing anywhere" };
  const ask = String(item.ask ?? "");
  if (OPTIONAL.test(questionKey(q))) return { cls: "optional", rule: "optional, the form takes it empty" };
  const m = ask.match(/^(statement|fact|selfid|profile):(.+)$/);
  if (m) return { cls: "standing", rule: { statement: `a one-time statement not yet answered (${m[2]})`, fact: `a default fact held until the person confirms it (${m[2]})`, selfid: `a self-identification choice not yet made (${m[2]})`, profile: `a profile fact missing (${m[2]})` }[m[1]] };
  if (/no line of this list/.test(why)) return { cls: "personal/legal", rule: "the record answers it, but no line of this list says so" };
  let t = "other";
  try { t = topicOf(q, company); } catch { t = "other"; }
  if (ask.startsWith("k:")) return { cls: "standing", rule: `a fact the record does not hold, asked once for every wording (${ask.slice(2).split(":")[0]})` };
  if (/ @/.test(ask)) return { cls: "employer", rule: "about this employer: only the person's answer for it" };
  if (PROTECTED.has(t)) return { cls: "personal/legal", rule: `only the person speaks to it (topic ${t})` };
  let rule = "no rule reads this wording";
  try {
    const k = knowledgeAnswer(q, item.options ?? [], { profile: p, company });
    if (k?.rule) rule = `the record: ${String(k.rule).slice(0, 90)}`;
  } catch { /* the default rule */ }
  if (/about this employer/.test(rule)) return { cls: "employer", rule };
  return { cls: item.kind && /availability|relocation|pay|start|driving|physical|language|experience|education|licence/.test(item.kind) ? "standing" : "personal/legal", rule: `${rule}; kind: ${item.kind ?? "other"}` };
}

const bump = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };

/** The kind of an item left for the person, never its words (as answerreach.mjs askKind). */
export function askKind(ask) {
  const a = String(ask ?? "");
  if (/^statement:[a-z_]+$/.test(a) || /^fact:[a-z_0-9]+$/.test(a) || /^selfid:[a-z]+$/.test(a) || /^profile:[a-z_0-9]+$/.test(a)) return a;
  if (a.startsWith("k:")) return `knowledge ${a.slice(2).split(":")[0]}`;
  if (/ @/.test(a)) return "a question about one employer";
  return "a question in its own words";
}

/** Every parked posting's items, classified: { byClass, byRule, byClassRule, recovered, asks: Map(ask -> Set(jobId)), answerable, offered }. Pure. */
export function audit(jobs, ctx) {
  const out = { postings: 0, items: 0, byClass: {}, byRule: {}, byKind: {}, recovered: 0, cutLeft: 0, asks: new Map(), answerable: 0, offered: 0 };
  for (const j of jobs) {
    const plan = planPosting(j, ctx);
    if (!plan.items.length) continue;
    out.postings++;
    if (plan.answerable) out.answerable++;
    else if (wordingOffer(j, { ...ctx, reoffer: true })) out.offered++;
    const p = { ...(ctx.profile ?? {}), posting_company: j.company ?? "" };
    for (const i of plan.items) {
      out.items++;
      if (i.recovered) out.recovered++;
      const c = classify(i, j.company ?? "", p);
      bump(out.byClass, c.cls);
      if (i.source === "person") {
        bump(out.byRule, c.rule);
        // What it is about, in the program's own kinds (a cut one: what its start reads as).
        let kind = "other";
        try { kind = leftKind(i.question ?? "", j.company ?? "", false); } catch { kind = "other"; }
        bump(out.byKind, `${c.cls}: ${kind}`);
        if (i.cut) out.cutLeft++;
        const key = i.ask ?? "?";
        if (!out.asks.has(key)) out.asks.set(key, { postings: new Set(), cls: c.cls });
        out.asks.get(key).postings.add(j.id);
      }
    }
  }
  return out;
}

/** The shortest review: asks in the order of postings freed (greedy), and what answering the first n frees. Pure. */
export function shortestReview(jobs, ctx) {
  const needs = new Map();
  for (const j of jobs) {
    const plan = planPosting(j, ctx);
    if (plan.items.length && plan.asks.length) needs.set(j.id, new Set(plan.asks));
  }
  const counts = new Map();
  for (const s of needs.values()) for (const a of s) counts.set(a, (counts.get(a) ?? 0) + 1);
  const order = [];
  const done = new Set();
  let freed = 0;
  const left = new Map([...needs].map(([k, v]) => [k, new Set(v)]));
  while (left.size) {
    // The ask that frees most postings now (fewest asks left), ties by postings it is on.
    let best = null;
    let bestScore = -1;
    for (const [a, n] of counts) {
      if (done.has(a)) continue;
      let score = 0;
      for (const s of left.values()) if (s.has(a)) score += 1 / s.size;
      if (score > bestScore || (score === bestScore && n > (counts.get(best) ?? 0))) { best = a; bestScore = score; }
    }
    if (!best) break;
    done.add(best);
    let now = 0;
    for (const [id, s] of left) {
      s.delete(best);
      if (!s.size) { left.delete(id); now++; }
    }
    freed += now;
    order.push({ ask: best, on: counts.get(best), frees: now, freedSoFar: freed });
  }
  return order;
}

async function main() {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const get = async (path) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    return res.json();
  };
  const has = (path) => get(path).then(() => true, () => false);
  const [profileRow] = await get("profile?id=eq.1&select=*");
  if (!profileRow) { console.log("answer audit: no profile yet"); return; }
  const marks = (await has("review_marks?select=item&limit=1")) ? await allRows(get, "review_marks?select=item,state,value,at&order=item.asc", 5000) : [];
  const cols = ["id", "company", "title", "location", "status", "help_reason", "last_error", "applied_at", "confirm_state", "confirmed_at", "url", "apply_url"];
  for (const c of ["submitted_at", "send_hold", "reoffered_for", "ats"]) if (await has(`jobs?select=${c}&limit=1`)) cols.push(c);
  const jobs = await allRows(get, `jobs?status=eq.needs_help&help_reason=eq.incomplete&applied_at=is.null&select=${cols.join(",")}`, 20000);
  const provenance = await has("answers?select=provenance&limit=1");
  const answers = await allRows(get, `answers?select=id,q_key,question,answer,confirmed,options,field_type,generated${provenance ? ",provenance" : ""}`, 20000);
  const roles = (await get("experience?select=company,title,start_date,end_date&limit=40").catch(() => [])) ?? [];
  const [search] = (await get("search_config?select=*&limit=1").catch(() => [])) ?? [];
  const audits = (await has("past_application_audit?select=answers&limit=1")) ? await allRows(get, "past_application_audit?select=answers", 5000).catch(() => []) : [];
  const notes = (await has("posting_reconsiderations?select=before_note&limit=1")) ? (await allRows(get, "posting_reconsiderations?select=before_note", 5000).catch(() => [])).map((r) => r.before_note) : [];
  const descriptions = [];
  for (let i = 0; i < jobs.length; i += 40) {
    const ids = jobs.slice(i, i + 40).map((j) => j.id).join(",");
    const rows = await get(`jobs?id=in.(${ids})&select=id,description:full_description`).catch(() => get(`jobs?id=in.(${ids})&select=id,description`).catch(() => []));
    for (const r of rows ?? []) if (r.description) descriptions.push(r.description);
  }

  const held = heldFacts(profileRow, marks);
  const { said: said0, at } = statementsWithTimes(marks);
  const said = { ...said0, ...statementsFrom(marks) };
  const confirmed = answers.filter((a) => a.confirmed === true);
  const waiting = answers.filter((a) => !String(a.answer ?? "").trim());
  // Earlier notes: the posting reconsiderations kept, and every parked posting's own (another posting may name the same question whole).
  const sources = { answers, audits, notes: [...notes, ...jobs.map((j) => j.last_error)], descriptions };
  const wordings = wordingRows(sources, stopsOf);
  const base = { roles, answers: confirmed, waiting, search: search ?? null, model: false };
  const now = { ...base, profile: { ...asVerified(profileRow, held), statements: said }, at };
  const nowW = { ...now, wordings };
  const all = { ...nowW, profile: { ...profileRow, statements: { ...SETTLING, ...MORE, ...said } }, at: { ...Object.fromEntries(Object.keys(SETTLING).map((k) => [k, GROUP_WORDING_AT])), ...at } };

  // The cut stops: where each source completes them.
  const bySource = {};
  let cutStops = 0;
  for (const j of jobs) {
    for (const st0 of stopsOf(j.last_error)) {
      const item = machineStop(st0.item);
      if (item === PREVIOUS_WORKER || !st0.cut) continue;
      cutStops++;
      if (!fullWording(st0, j.company ?? "", waiting).cut) { bump(bySource, "waiting answers rows"); continue; }
      let found = false;
      for (const from of ["answers", "past applications", "earlier notes", "posting text"]) {
        const rows = wordings.filter((w) => w.from === from);
        if (rows.length && !fullWording(st0, j.company ?? "", rows).cut) { bump(bySource, from); found = true; break; }
      }
      if (!found) bump(bySource, "nowhere");
    }
  }
  console.log(`answer audit: parked postings ${jobs.length}; stops kept cut short ${cutStops}; completed from: ${Object.entries(bySource).map(([k, n]) => `${k} ${n}`).join(", ") || "none"}; wording sources: answers rows ${answers.length}, past application questions ${wordings.filter((w) => w.from === "past applications").length}, earlier notes ${notes.length + jobs.length}, posting texts ${descriptions.length}`);

  // apx/ans: "a required answer missing or not taken", split into the person's (a), an answer on record the
  // form did not take (b) and wording cut short (c) (stopsplit.mjs). Counts and kinds only.
  try { for (const line of splitLines(splitStops(jobs, nowW))) console.log(line); } catch (e) { console.log(`stop split: not finished (${String(e?.name ?? "error").slice(0, 30)})`); }
  // The cut questions on Greenhouse, read whole from the system's own public data (ghwording.mjs): what the answer path records each round.
  const gh = await greenhouseWholeWordings(jobs, { known: [...waiting, ...wordings], fetchJson: readJson, limit: 80 }).catch(() => ({ eligible: 0, fetched: 0, failed: 0, completes: [] }));
  console.log(`answer audit: parked on Greenhouse with a question cut short ${gh.eligible}; read from the system's public data ${gh.fetched} (unread ${gh.failed}); cut questions read whole ${gh.completes.length}`);
  const ghRows = gh.completes.map(waitingRow).filter(Boolean);
  const nowGh = { ...nowW, waiting: [...waiting, ...ghRows] };
  const allGh = { ...all, waiting: [...waiting, ...ghRows] };
  for (const [name, ctx] of [["now (record as it is, every wording source)", nowW], ["after every one-time statement and held fact", all], ["now, with Greenhouse's cut questions read whole", nowGh], ["after every one-time item, with Greenhouse's read whole", allGh]]) {
    const r = audit(jobs, ctx);
    console.log(`${name}: postings ${r.postings}; questions ${r.items}; every question answered ${r.answerable}; offered once to read cut questions whole ${r.offered}; completed from another writing ${r.recovered}`);
    console.log(`${name}: by class: ${CLASSES.map((c) => `${c} ${r.byClass[c] ?? 0}`).join("; ")}`);
    console.log(`${name}: left for the person, by class and what it is about: ${Object.entries(r.byKind).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("; ") || "none"}`);
    console.log(`${name}: escalated by rule: ${Object.entries(r.byRule).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} = ${n}`).join(" | ") || "none"}`);
    const askByClass = {};
    for (const v of r.asks.values()) bump(askByClass, v.cls);
    console.log(`${name}: distinct items for the person ${r.asks.size} (${Object.entries(askByClass).map(([k, n]) => `${k} ${n}`).join(", ")})`);
    const order = shortestReview(jobs, ctx);
    const freedAll = order.length ? order[order.length - 1].freedSoFar : 0;
    const genuine = [...r.asks.entries()].filter(([, v]) => v.cls !== "cut short" && v.cls !== "optional");
    console.log(`${name}: shortest review: ${order.length} item(s) free ${freedAll} posting(s); genuinely the person's (not cut short, not optional) ${genuine.length}`);
    console.log(`${name}: in order: ${order.slice(0, 25).map((o, i) => `${i + 1}. ${askKind(o.ask)} [${r.asks.get(o.ask)?.cls ?? "?"}] on ${o.on}, frees ${o.frees}`).join("; ")}`);
  }

  // What is left for the person, as shapes of the program's own words
  // (answergap.mjs shapeOf: every other word a "_"), by class; the cut
  // ones by hiring system. Never a question, an answer or an employer.
  {
    const shapes = {};
    const cutBySystem = {};
    for (const j of jobs) {
      const plan = planPosting(j, nowW);
      for (const i of plan.items) {
        if (i.source !== "person") continue;
        const c = classify(i, j.company ?? "", { ...(nowW.profile ?? {}), posting_company: j.company ?? "" });
        if (i.cut) bump(cutBySystem, String(j.ats ?? "unknown").replace(/[^a-z0-9_-]/gi, "").slice(0, 20) || "unknown");
        bump(shapes, `${c.cls}${i.cut ? " (cut)" : ""}${i.options?.length ? ` [${i.options.length} lines]` : ""}: ${shapeOf(i.question ?? "", j.company ?? "")}`);
      }
    }
    console.log(`answer audit: cut-short questions left, by hiring system: ${Object.entries(cutBySystem).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", ") || "none"}`);
    const top = Object.entries(shapes).sort((a, b) => b[1] - a[1]);
    for (let i = 0; i < top.length && i < 70; i += 10) console.log(`answer audit: left for the person, by shape (${i + 1}-${Math.min(i + 10, top.length)} of ${top.length}): ${top.slice(i, i + 10).map(([k, n]) => `${n}x ${k}`).join(" | ")}`);
  }
  // The postings the review counts as answered and still waiting: the
  // engine's own condition that keeps each one parked (answergap.mjs).
  try {
    process.removeAllListeners("warning");
    const { forQuestionnaire } = await import("./src/lib/review.ts");
    const { buildQuestionnaire } = await import("./src/lib/questionnaire.ts");
    const qi = forQuestionnaire(profileRow, marks);
    const qn = buildQuestionnaire({ jobs, answers, profile: qi.profile, statements: qi.statements, held: qi.held, statementTimes: qi.statementTimes });
    const blocked = new Set(qn.blocking.map((b) => b.jobId));
    const reoffer = cols.includes("reoffered_for");
    const why = {};
    let n = 0;
    for (const j of jobs) {
      if (blocked.has(j.id) || !stopsOf(j.last_error).length) continue;
      const plan = planPosting(j, nowW);
      if (!plan.items.length) continue;
      n++;
      bump(why, stillWaitingWhy(j, { ...nowW, reoffer }));
    }
    console.log(`answer audit: answered in the review and still waiting ${qn.answeredStillWaiting} (engine reads ${n}); why each is still parked: ${Object.entries(why).map(([k, v]) => `${k} = ${v}`).join(" | ") || "none"}`);
  } catch (err) {
    console.log(`answer audit: answered-and-waiting check not run (${String(err?.message ?? err).slice(0, 80)})`);
  }

  // The review's unverified answers: each by class (the person's own answers only on file).
  const unverified = answers.filter((a) => a.confirmed === true && String(a.answer ?? "").trim() && a.provenance !== "person");
  const cls = {};
  const rules = {};
  for (const a of unverified) {
    const q = String(a.question || a.q_key || "");
    const opts = Array.isArray(a.options) ? a.options.map((o) => String(o?.text ?? o ?? "")) : [];
    const r = planAnswer(q, opts, { ...now, answers: confirmed.filter((x) => x.provenance === "person") });
    let c = classify({ ...r, question: q, options: opts, cut: false, kind: null }, "", now.profile);
    // An answer on file the record does not settle and only the person may
    // confirm stays theirs; any other is on file already (in use, awaiting
    // only the person's look).
    if (r.source === "person" && !/only the person|statement|default fact|self-identification|profile fact|no line/.test(c.rule)) c = { cls: "on file", rule: "on file, in use; awaiting only the person's look" };
    bump(cls, c.cls);
    if (r.source === "person") bump(rules, c.rule);
  }
  console.log(`answer audit: unverified answers on file ${unverified.length}, by class: ${CLASSES.map((c) => `${c} ${cls[c] ?? 0}`).join("; ")}`);
  console.log(`answer audit: unverified answers escalated by rule: ${Object.entries(rules).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, n]) => `${k} = ${n}`).join(" | ") || "none"}`);
}

if (process.env.ANSWERAUDIT_IMPORT_ONLY !== "1") main().catch((err) => { console.error(`answeraudit: ${String(err?.message ?? err).slice(0, 120)}`); process.exit(1); });
