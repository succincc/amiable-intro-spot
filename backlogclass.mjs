/**
 * The answer backlog, every blocking question classified (Operation Zero
 * Blockers, agent 1). Read-only.
 *
 *   node forusers.mjs backlogclass.mjs
 *
 * For every posting parked on a question for the person (status needs_help,
 * help_reason incomplete), each question it stopped on goes through the same
 * Resolve All pass the rounds run (resolveall.mjs resolvePosting), and is put
 * in one class:
 *
 *   settled now: on record     the person's own answer on file, taken
 *   settled now: extractable   from the resume or the confirmed profile
 *   settled now: calculable    years and dates over the dated roles
 *   settled now: derivable     from the verified work history (complete-history statement)
 *   settled now: written       professional prose from the posting and the record
 *   settled now: standing      a standing preference the person authorized (incl. self-ID decline, how heard)
 *   on record, not taken       an answer of the person's own on file for the same question, but this list/format did not take it
 *   faulty parsing             cut short, a field id or a search box read as a question, a profile field read as a question
 *   outdated pathway           (per posting) every question settled, yet a guard of an older path holds it
 *   personal: <fact>           genuinely needs new personal information or consent (prior employment without the
 *                              statement, sponsorship, citizenship, criminal, clearance, disability, veteran,
 *                              termination, conflict, non-compete, relatives, age ...)
 *   written, not produced      an open-ended question the in-house writer did not answer
 *   standing, not authorized   a standing preference the person has not authorized
 *   one-off                    anything else, listed one by one by a hash and its kind
 *
 * Then: unique questions, unique underlying facts, per class counts and
 * postings, what each one-time fact would free on its own (a counterfactual:
 * the fact as confirmed, any value; an estimate), and postings filed as a
 * program error over the form's own required questions (another pathway).
 *
 * Counts and hashes only in the report lines: never an answer, an employer
 * or a name. After them, for three classes only (prior employment no reader
 * recognises, one-off, several conditions in one), the distinct wordings an
 * employer's form asks, masked (maskWording): the employer reads "[the
 * employer]", and names, emails, numbers and links are struck. Writes nothing.
 */
import "./quiet.mjs";
import { aliasFor } from "./quiet.mjs";
import { readRecord, resolvePosting, mayRelease, signedIn, loadProse, PROSE } from "./resolveall.mjs";
import { stopsOf, writtenQuestion, leftKind, priorEmployment, priorEmploymentStrict, GROUP_WORDING_AT, BACK_KEY } from "./answerpath.mjs";
import { topicOf } from "./options.mjs";
import { questionKey } from "./normalize.mjs";
import { notApplicationField } from "./formintel.mjs";
import { mayName } from "./employerfamily.mjs";
import { allRows } from "./pages.mjs";
import { legalTopic } from "./legaltopic.mjs";
import { fieldAnswer } from "./fieldanswer.mjs";
import { priorFamilyWhy } from "./priorfamily.mjs";

export const SETTLED = {
  "already answered": "settled now: on record",
  resume: "settled now: extractable",
  "confirmed profile": "settled now: extractable",
  calculation: "settled now: calculable",
  "complete history": "settled now: derivable",
  prose: "settled now: written",
  preference: "settled now: standing",
  "optional declined": "settled now: standing",
};

const PERSONAL_TOPICS = new Set(["selfid", "citizenship", "clearance", "criminal", "prior", "termination", "conflict", "restrictive", "workauth", "sponsorship", "age", "compound"]);
/** A form's own machinery read as a question: field ids, repeated labels, a search box. */
const MACHINE = /\b[a-z]+_[a-z_]+\b|\b[a-z]+(?:-[a-z0-9]+){2,}\b|\bquestion_n\b|\binput-n\b|\[[^\]]*\]$/;
/** A field of the profile read as a question (a name, a date part, a country or state list, a degree). */
const PROFILE_FIELD = /^(first name|last name|middle name|preferred name|full name|legal name|degree|country|state|city|zip|postal code|phone|email|address|address line \w+|(start|end) date( (month|year|day))?|graduation (date|year)|school|field of study|major|gpa|overall result)\b/;
/** A previous employer's own address on the work-history section (Workday "work history address"). */
const WORK_HISTORY_ADDRESS = /\bwork ?history\b.*\baddress\b|\baddress\b.*\bwork ?history\b|\bpublic candidate work history address\b/;

/** Whether a label reads as the form's machinery or a profile field, not a question: the parsing class. */
export function faultyParse(question, cut = false) {
  if (cut) return "cut short, no whole wording on record";
  const raw = String(question ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  if (!raw || raw.length < 3) return "an empty label";
  if (notApplicationField(raw)) return "a search box or the site's own control";
  if (WORK_HISTORY_ADDRESS.test(raw.replace(/[-_]/g, " "))) return "work history: a previous employer's address";
  const half = raw.slice(0, Math.floor(raw.length / 2)).trim();
  const words = raw.split(" ");
  const k = words.length >= 4 && words.length % 2 === 0 && words.slice(0, words.length / 2).join(" ") === words.slice(words.length / 2).join(" ");
  if (k || (half.length >= 6 && raw.slice(half.length).trim().startsWith(half))) return "a label read twice (field name and label)";
  if (MACHINE.test(raw)) return "a field id read as part of the question";
  if (PROFILE_FIELD.test(raw) && !/\?/.test(raw) && raw.split(" ").length <= 6) return "a profile field read as a question";
  return null;
}

/** The personal fact a question genuinely needs, or null. */
export function personalFact(question, company = "") {
  let t = "other";
  try { t = topicOf(question, company); } catch { t = "other"; }
  const kind = leftKind(question, company, false);
  if (kind === "prior employment" || t === "prior") return "prior employment at this employer";
  if (kind === "relative at the employer") return "a relative at the employer";
  if (kind === "citizenship of listed countries" || t === "citizenship") return "citizenship";
  if (t === "sponsorship") return "U.S. visa sponsorship";
  if (t === "workauth") return "work authorization";
  if (PERSONAL_TOPICS.has(t)) return t === "selfid" ? "voluntary self-identification (no decline line)" : t === "compound" ? "several conditions in one (one of them personal)" : t;
  const k = questionKey(question, company);
  if (/\b(have|had|were|are|did) you\b.*\b(employed|worked|work|employee|contractor|intern)\b.*\b(this employer|our (company|organization|firm)|us)\b/.test(k)) return "prior employment at this employer";
  const lt = legalTopic(question, company);
  if (lt) return { workauth: "work authorization", sponsorship: "U.S. visa sponsorship", citizenship: "citizenship or export-control status (U.S. person)", selfid: "voluntary self-identification (no decline line)" }[lt] ?? lt;
  if (/\b(security clearance|clearance)\b/.test(k)) return "clearance";
  if (/\b(convicted|felony|misdemeanou?r|criminal)\b/.test(k)) return "criminal";
  if (/\b(export control\w*|u ?s person|itar|ear)\b/.test(k)) return "export-control status (U.S. person)";
  return null;
}

/** Why a prior-employment question stayed the person's on this record. */
export function priorWhy(question, company, ctx) {
  const p = ctx?.profile ?? {};
  const said = p?.statements?.resume_complete;
  const at = ctx?.at?.resume_complete ?? null;
  const q = priorEmployment(question, company);
  if (!q) return "the deduction does not read this phrasing";
  // A family wording (priorfamily.mjs): the pass and the applier settle it by one rule since 2 Dec (answerpath.mjs
  // deducePriorFamily, through the one engine), so what is left is the statement, or what that rule leaves to the person.
  if (!priorEmploymentStrict(question, company)) return said === "Yes" ? "a family wording the shared rule leaves to the person (the resume may name the employer, or it asks capacity, dates, an acquisition or a predecessor)" : "the complete-history statement not confirmed (a family wording)";
  if (said !== "Yes") return said ? `the complete-history statement answered ${said === "No" ? "No" : "otherwise"}` : "the complete-history statement not confirmed";
  if (q.group && !(at && Date.parse(at) >= Date.parse(GROUP_WORDING_AT))) return "confirmed before the group wording (asks of its companies)";
  if (q.names.some((n) => mayName(p?.resume_text ?? "", n))) return "the resume may name this employer (doubt: the person's)";
  if (q.followUp) return "a yes would need details (follow-up)";
  return "other (work history names a related company, or a name too short)";
}

/** Words a capital letter does not make a name of: a form's own vocabulary. */
const PLAIN_CAPS = /^(I|Yes|No|N\/A|US|U\.S\.|USA|United|States|America|American|English|Spanish|French|If|Please|Have|Has|Had|Are|Is|Do|Does|Did|Were|Was|Will|Would|Can|Could|What|When|Where|Which|Who|Why|How|The|A|An|And|Or|Not|Select|Choose|Check|List|Describe|Explain|Provide|Enter|Indicate|Company|Employer|Organization|Affiliate|Affiliates|Subsidiary|Subsidiaries|Group|Family|Brands|Inc|LLC|Ltd|Corp|Corporation|Co|Human|Resources|HR|January|February|March|April|May|June|July|August|September|October|November|December|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Employee|Contractor|Intern|Consultant|Temporary|Former|Current|Previous|Previously|Ever|Date|Dates|Location|Position|Title|Manager|Supervisor|Department|Reason|Leaving|Name|ID|Number|Rehire|Eligible|Visa|Sponsorship|Federal|State|Government|EEO|ADA|ITAR|EAR|COVID|SSN)$/;

/**
 * A question's wording as it may be printed in a public log, for the audit
 * that reads the wordings no reader recognises. The employer, however the
 * posting names it, reads "[the employer]"; an email, a phone number, a web
 * address and any run of three or more digits are struck; the person's own
 * names and any other capitalised name inside a sentence read "[name]".
 * What is left is the employer's question as a form asks it of everyone.
 * `names`: the person's own (first, last, preferred), struck wherever they appear.
 */
export function maskWording(question, company = "", names = []) {
  let t = String(question ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
  t = t.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]").replace(/\bhttps?:\/\/\S+|\bwww\.\S+/gi, "[link]");
  t = t.replace(/\(?\+?\d[\d\s().-]{7,}\d/g, "[number]").replace(/\d{3,}/g, "[number]");
  const esc = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const firmWords = String(company ?? "").replace(/[^A-Za-z0-9&' -]+/g, " ").replace(/\b(inc|llc|ltd|corp|corporation|company|co|group|holdings|the)\b\.?/gi, " ").replace(/\s+/g, " ").trim();
  const firms = new Set();
  if (firmWords.length >= 3) firms.add(firmWords);
  const fw = firmWords.split(" ");
  for (let n = fw.length - 1; n >= 2; n--) firms.add(fw.slice(0, n).join(" "));
  const first = fw[0] ?? "";
  if (first.length >= 4 && !PLAIN_CAPS.test(first)) firms.add(first);
  for (const f of [...firms].sort((a, b) => b.length - a.length)) t = t.replace(new RegExp(`\\b${esc(f).replace(/ /g, "[\\s,.'&-]*")}(?:'s|s)?(?:[\\s,]*(?:inc|llc|ltd|corp|corporation|co|company|group|holdings)\\b\\.?)*`, "gi"), "[the employer]");
  for (const n of names) { const w = String(n ?? "").trim(); if (w.length >= 3) t = t.replace(new RegExp(`\\b${esc(w)}\\b`, "gi"), "[name]"); }
  // A capitalised word inside a sentence that is not a form's own vocabulary: a name of someone or somewhere.
  // A label written In Title Case says nothing by its capitals, so it is lowered whole instead.
  const words = t.split(" ");
  const caps = words.filter((w) => /^[A-Z][a-z]/.test(w)).length;
  if (words.length >= 4 && caps / words.length > 0.6) t = words.map((w) => (w.startsWith("[") ? w : w.toLowerCase())).join(" ");
  else {
    t = words.map((w, i) => {
      if (w.startsWith("[")) return w;
      const bare = w.replace(/^[("'“]+|[)"'”,.;:?!]+$/g, "").replace(/'s$/, "");
      const start = i === 0 || /[.?!:]$/.test(words[i - 1]);
      if (!/^[A-Z][A-Za-z'-]+$/.test(bare) || PLAIN_CAPS.test(bare)) return w;
      if (start && /^[A-Z][a-z'-]+$/.test(bare)) return w;
      return w.replace(bare, "[name]");
    }).join(" ");
  }
  t = t.replace(/(\[name\][\s,&]*)+\[name\]/g, "[name]").replace(/(\[the employer\][\s,]*)+\[the employer\]/g, "[the employer]");
  t = t.toLowerCase().replace(/\b(this|our) (company|organization|organisation|firm|business)\b/g, "[the employer]");
  return t.replace(/\s+/g, " ").trim().slice(0, 220);
}

/** The classes whose distinct wordings the audit prints, with how many lines each may take. */
export const WORDING_CLASSES = [
  ["prior employment, no reader recognises the wording", (i) => i.cls.startsWith("personal: prior employment") && i.why === "the deduction does not read this phrasing", 150],
  ["one-off", (i) => i.cls === "one-off", 60],
  ["several conditions in one", (i) => i.cls.includes("several conditions in one"), 60],
  // asr/rec: the read-back layer (a stop whose note kept only the start of the wording, with no whole writing on record):
  // the starts themselves, so the cut can be traced to the control that wrote it and the start to what it asks.
  ["cut short, no whole wording on record", (i) => i.cls === "faulty parsing" && /cut short/.test(String(i.why ?? "")), 80],
];

/** One line per distinct masked wording with its posting count, most postings first; then how many were not shown. */
export function wordingLines(items) {
  const L = [];
  for (const [name, is, max] of WORDING_CLASSES) {
    const m = new Map();
    for (const it of items) { if (!is(it) || !it.wording) continue; (m.get(it.wording) ?? m.set(it.wording, new Set()).get(it.wording)).add(it.jobId); }
    const rows = [...m.entries()].sort((a, b) => b[1].size - a[1].size || (a[0] < b[0] ? -1 : 1));
    L.push(`backlog wordings: ${name}: distinct ${rows.length}, shown ${Math.min(rows.length, max)}, postings ${new Set(rows.flatMap(([, s]) => [...s])).size}`);
    for (const [w, s] of rows.slice(0, max)) L.push(`backlog wording [${name}] on ${s.size}: ${w}`);
  }
  return L;
}

/**
 * The layer at fault for an item left open, so a count is never read as "the person must answer" when the program
 * could not: recognition (no reader knows the wording, or a label that is not a question was read as one), answer
 * (the wording is read, the record or the writer does not settle it), fill (an answer is on file and the form's list
 * or format did not take it), read-back (the note kept only part of the wording), release (settled, and withheld
 * from release), researchable (a previous employer's address: the program researches it), person (genuinely the person's: a fact, a
 * statement or a standing answer nobody gave). Null: settled.
 */
export function layerOf(cls, why = "") {
  const c = String(cls ?? "");
  const w = String(why ?? "");
  if (c.startsWith("settled now")) return null;
  if (c.startsWith("settled") && /release withheld/.test(c)) return "release";
  if (c === "faulty parsing") return /cut short/.test(w) ? "read-back" : "recognition";
  if (c === "on record, not taken") return "fill";
  if (c === "written, not produced") return "answer";
  if (c === "one-off") return "recognition";
  if (c.startsWith("personal: prior employment")) return /does not read this phrasing/.test(w) ? "recognition" : /shared rule leaves/.test(w) ? "answer" : "person";
  if (c.startsWith("personal: several conditions")) return "answer";
  // asr/exe4: a previous employer's address is the program's to research (asklayer.mjs says the same), not the person's.
  if (c === "personal: a previous employer's address") return "researchable";
  return "person";
}

const bump = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };
const list = (o, max = 40) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, max).map(([k, n]) => `${k} ${n}`).join("; ") || "none";
/** A question's public id: a keyed hash of its key, never its words. */
export const qid = (key) => aliasFor(key).replace("employer-", "q-");

/** The person's own answers on file by question key (and by key without the employer). */
function ownAnswers(rec) {
  const m = new Set();
  for (const a of rec?.every ?? []) {
    if (!String(a?.answer ?? "").trim()) continue;
    if (!(a.confirmed === true || a.provenance === "person")) continue;
    if (a.q_key) m.add(String(a.q_key));
    if (a.question) m.add(questionKey(a.question));
  }
  return m;
}

/**
 * Every item of every plan, classified. `plans`: [{ job, plan }] from
 * resolvePosting; `rec`: readRecord's. Pure apart from what it is given.
 */
export function classifyItems(plans, rec) {
  const own = ownAnswers(rec);
  const ctx = rec?.ctx ?? {};
  const own_ = ctx.profile ?? {};
  const names = [own_.first_name, own_.last_name, own_.preferred_name, ...String(own_.full_name ?? "").split(/\s+/)].filter(Boolean);
  const out = [];
  for (const { job, plan } of plans) {
    const company = String(job?.company ?? "");
    for (const i of plan.items) {
      const q = String(i.question ?? "");
      const key = questionKey(q, company);
      let cls;
      let why = null;
      if (i.source !== "person") cls = SETTLED[i.category] ?? (i.cut ? "settled now: derivable" : "settled now: extractable");
      else {
        const parse = faultyParse(q, i.cut);
        const fact = parse ? null : personalFact(q, company);
        const field = fieldAnswer(q, i.options ?? [], { ...(ctx.profile ?? {}) }, ctx.facts ?? {});
        if (i.withheld === "release") { cls = "settled, release withheld (the applier's own call does not reproduce the answer)"; why = String(i.why ?? "").slice(0, 80); }
        else if (field) { cls = "settled by the profile, release withheld (ZB_FIELD_RELEASE off until the controls are proven end to end)"; why = field.why; }
        else if (parse && parse.startsWith("work history")) { cls = "personal: a previous employer's address"; why = parse; }
        else if (parse) { cls = "faulty parsing"; why = parse; }
        else if (own.has(key) || own.has(questionKey(q))) { cls = "on record, not taken"; why = (i.options ?? []).length ? "the employer's list did not take the answer on file" : "the format did not take the answer on file"; }
        else if (fact) { cls = `personal: ${fact}`; why = fact.startsWith("prior employment") ? priorWhy(q, company, ctx) : String(i.why ?? "").replace(/\(.*$/, "").slice(0, 80) || null; }
        else if (!(i.options ?? []).length && writtenQuestion(q)) { cls = "written, not produced"; why = PROSE.write ? (/verification refused/.test(String(i.why ?? "")) ? "the independent check refused the text" : "the in-house writer found the record insufficient") : "the in-house writer is not on this branch"; }
        else if (String(i.ask ?? "").startsWith("standing:") || i.ask === "availability:profile") { cls = "standing, not authorized"; why = String(i.ask); }
        else { cls = "one-off"; why = i.kind ?? leftKind(q, company, false); }
      }
      // For prior employment no reader recognises: the gate of the family reader it fails (priorfamily.mjs), by name only.
      const gate = cls.startsWith("personal: prior employment") && why === "the deduction does not read this phrasing" ? priorFamilyWhy(q, company)?.gate ?? "read by the family reader, not by the deduction" : null;
      const cutShort = cls === "faulty parsing" && /cut short/.test(String(why ?? ""));
      out.push({ ...(cutShort ? { start: leftKind(q, company, false), len: q.length } : {}), jobId: job.id, cls, why, gate, layer: layerOf(cls, why), key, wording: i.source === "person" ? maskWording(q, company, names) : null, ask: i.ask ?? null, options: (i.options ?? []).length, source: i.source, refused: Boolean(i.refused) });
    }
  }
  return out;
}

/** Why a posting whose every question is settled is still held by an older path's guard, or null. */
export function heldWhy(job, ctx = {}) {
  if (mayRelease(job, ctx)) return null;
  const note = String(job?.last_error ?? "");
  if (job?.applied_at || job?.confirm_state || job?.confirmed_at || job?.submitted_at || job?.send_hold) return "pressed, sent or held (never offered again)";
  if (/Submit was pressed|was pressed/i.test(note)) return "the note says Submit was pressed";
  if (/\[waiting on the free model allowance\]/i.test(note)) return "waiting on the free model allowance (older note)";
  if (note.includes("the same again after a retry")) return job?.reoffered_for === BACK_KEY ? "stopped the same way twice, already offered once by the answer path" : "stopped the same way twice, and the re-offer column is not there";
  return "another guard";
}

/** The whole report for one person: lines, counts only. Pure given plans and the record. */
export function reportLines(plans, rec, extra = {}) {
  const items = classifyItems(plans, rec);
  const L = [];
  const jobs = plans.map((x) => x.job);
  const byCls = {};
  const clsPostings = {};
  const clsKeys = {};
  for (const it of items) {
    bump(byCls, it.cls);
    (clsPostings[it.cls] ??= new Set()).add(it.jobId);
    (clsKeys[it.cls] ??= new Set()).add(it.key);
  }
  const left = items.filter((i) => !i.cls.startsWith("settled now"));
  L.push(`backlog: answer-blocked postings ${jobs.length + (extra.noStops ?? 0)}; with questions in the note ${jobs.length}; with none (misfiled) ${extra.noStops ?? 0}; questions ${items.length}; unique questions ${new Set(items.map((i) => i.key)).size}; left for the person ${left.length}, unique ${new Set(left.map((i) => i.key)).size}; unique underlying facts left ${new Set(left.map((i) => i.ask ?? i.key)).size}`);
  for (const c of Object.keys(byCls).sort()) L.push(`backlog class: ${c}: questions ${byCls[c]}, unique ${clsKeys[c].size}, postings ${clsPostings[c].size}`);
  // Each item left open, by the layer at fault (layerOf): what is the program's to fix, and what is the person's.
  const layers = {};
  const layerPostings = {};
  for (const it of left) { bump(layers, it.layer ?? "person"); (layerPostings[it.layer ?? "person"] ??= new Set()).add(it.jobId); }
  L.push(`backlog layers (items left open, by the layer at fault): ${["recognition", "answer", "fill", "read-back", "release", "researchable", "person"].map((k) => `${k} ${layers[k] ?? 0} on ${layerPostings[k]?.size ?? 0} postings`).join("; ")}`);
  // asr/rec: the read-back layer by what the start of each cut wording asks (counts only), and by its length (a cut at a
  // fixed length names the cap that made it: 60 a label, 70 a group's question, 90 a refused screen's label).
  {
    const starts = {};
    const lens = {};
    for (const it of left) {
      if (it.layer !== "read-back") continue;
      bump(starts, it.start ?? "other");
      bump(lens, it.len >= 88 && it.len <= 90 ? "88 to 90" : it.len >= 68 && it.len <= 70 ? "68 to 70" : it.len >= 58 && it.len <= 60 ? "58 to 60" : it.len >= 295 ? "295 or more" : it.len < 58 ? "under 58" : "another length");
    }
    L.push(`backlog read-back (cut short, no whole wording), by what the start asks: ${list(starts)}`);
    L.push(`backlog read-back (cut short, no whole wording), by the length kept: ${list(lens)}`);
  }
  const gates = {};
  for (const it of left) if (it.gate) bump(gates, it.gate);
  L.push(`backlog prior employment no reader recognises, by the gate it fails (priorfamily.mjs): ${list(gates)}`);
  const whyBy = {};
  for (const it of left) if (it.why) bump(whyBy, `${it.cls} / ${it.why}`);
  L.push(`backlog reasons: ${list(whyBy, 60)}`);
  // Postings by what they wait on.
  const per = new Map();
  for (const it of items) (per.get(it.jobId) ?? per.set(it.jobId, []).get(it.jobId)).push(it);
  const postingBy = {};
  const heldBy = {};
  let releasable = 0;
  for (const { job, plan } of plans) {
    const open = new Set((per.get(job.id) ?? []).filter((i) => !i.cls.startsWith("settled now")).map((i) => i.cls));
    if (plan.answerable) {
      const h = heldWhy(job, rec?.ctx ?? {});
      if (h) { bump(postingBy, "outdated pathway (settled, held by a guard)"); bump(heldBy, h); }
      else { bump(postingBy, "every question settled: released on the next pass"); releasable++; }
      continue;
    }
    bump(postingBy, open.size === 1 ? `only ${[...open][0]}` : `several (${[...open].sort().join(" + ")})`);
  }
  L.push(`backlog postings by what they wait on: ${list(postingBy, 60)}`);
  L.push(`backlog outdated pathway, by guard: ${list(heldBy)}`);
  L.push(`backlog: released on the next pass (every question settled, no guard) ${releasable}; still blocked ${plans.length - releasable}`);
  // One-offs, one by one, by hash.
  const one = new Map();
  for (const it of items.filter((i) => i.cls === "one-off")) {
    const e = one.get(it.key) ?? { kind: it.why, options: it.options, postings: new Set() };
    e.postings.add(it.jobId);
    one.set(it.key, e);
  }
  const ones = [...one.entries()].sort((a, b) => b[1].postings.size - a[1].postings.size);
  for (let i = 0; i < ones.length; i += 12) L.push(`backlog one-offs (${i + 1}-${Math.min(i + 12, ones.length)} of ${ones.length}): ${ones.slice(i, i + 12).map(([k, e]) => `${qid(k)} [${e.kind}; ${e.options ? `list of ${e.options}` : "free text"}] on ${e.postings.size}`).join("; ")}`);
  for (const [name, n] of Object.entries(extra.counterfactual ?? {})) L.push(`backlog if confirmed (estimate: the fact as the person would confirm it, any value): ${name} frees ${n}`);
  return { lines: L, items, releasable, blocked: plans.length - releasable };
}

/** The counterfactual contexts: each one-time fact as confirmed (any value), and all of them together. */
export function counterfactuals(ctx, now = new Date().toISOString()) {
  const withSt = (st) => ({ ...ctx, profile: { ...ctx.profile, statements: { ...(ctx.profile?.statements ?? {}), ...st } }, at: { ...(ctx.at ?? {}), ...Object.fromEntries(Object.keys(st).map((k) => [k, now])) } });
  const withFact = (f) => ({ ...ctx, profile: { ...ctx.profile, ...f }, facts: { ...(ctx.facts ?? {}), ...f } });
  const one = {
    "complete-history statement (resume lists every employer, any capacity, incl. the larger company)": withSt({ resume_complete: "Yes" }),
    "U.S. sponsorship now or in the future": withFact({ needs_sponsorship: "No" }),
    "authorized to work in the U.S.": withFact({ work_authorized: "Yes" }),
    "citizenship": withFact({ citizenship: "United States" }),
    "no relative at an employer applied to": withSt({ relatives: "No" }),
  };
  const all = { ...withSt({ resume_complete: "Yes", relatives: "No" }) };
  const facts = { needs_sponsorship: "No", work_authorized: "Yes", citizenship: "United States" };
  all.profile = { ...all.profile, ...facts };
  all.facts = { ...(ctx.facts ?? {}), ...facts };
  return { ...one, "all of the above together": all };
}

async function main() {
  const db = await signedIn();
  const rec = await readRecord(db, {});
  if (!rec) { console.log("backlog: no profile yet"); return; }
  await loadProse();
  const noStops = rec.jobs.filter((j) => !stopsOf(j.last_error).length).length;
  const plans = [];
  let failed = 0;
  for (const job of rec.jobs) {
    if (!stopsOf(job.last_error).length) continue;
    try { plans.push({ job, plan: resolvePosting(job, rec.ctx) }); } catch { failed++; }
  }
  const counterfactual = {};
  const blockedNow = plans.filter((x) => !x.plan.answerable);
  for (const [name, c] of Object.entries(counterfactuals(rec.ctx))) {
    let n = 0;
    for (const { job } of blockedNow) { try { if (resolvePosting(job, c).answerable) n++; } catch { /* not counted */ } }
    counterfactual[name] = n;
  }
  const r = reportLines(plans, rec, { noStops, counterfactual });
  for (const l of r.lines) console.log(l.slice(0, 1800));
  // The wordings themselves (an employer's question, as its form asks everyone), masked: the audit reads these to extend the readers.
  for (const l of wordingLines(r.items)) console.log(l);
  if (failed) console.log(`backlog: postings that could not be read ${failed}`);
  // Another pathway: postings filed as a program error over the form's own required questions (stuck.mjs).
  const errs = (await allRows(db, "jobs?status=eq.needs_help&help_reason=eq.error&select=id,last_error,submitted_at,confirm_state&order=id.asc", 20000).catch(() => [])) ?? [];
  const asked = errs.filter((j) => /\?\s*\*|\* \|/.test(String(j.last_error ?? "")));
  // cl/ans: those whose every notice is a question's own label are read into the Resolve All pass (refusedback.mjs).
  const intoPass = rec.jobs.filter((j) => j.refusedForm === true);
  let settledIn = 0;
  for (const j of intoPass) { try { if (resolvePosting(j, rec.ctx).answerable) settledIn++; } catch { /* not counted */ } }
  console.log(`backlog: filed as a program error over the form's own required questions ${asked.length} (written questions among them ${asked.filter((j) => /\b(why|describe|tell us|explain)\b/i.test(String(j.last_error ?? ""))).length}; Submit pressed or held ${asked.filter((j) => j.submitted_at || j.confirm_state).length}); read into the Resolve All pass ${intoPass.length}, every question settled ${settledIn} (released once, refusedback.mjs; also counted in the classes above); the rest are not readable as questions and stay filed as errors`);
}

if (process.env.BACKLOGCLASS_IMPORT_ONLY !== "1" && /backlogclass\.mjs$/.test(process.argv[1] ?? "")) {
  process.env.RESOLVEALL_IMPORT_ONLY = "1";
  main().catch((e) => { console.error(`backlog: ${String(e?.message ?? e).slice(0, 160)}`); process.exit(1); });
}
