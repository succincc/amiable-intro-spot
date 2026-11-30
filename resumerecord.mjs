// The candidate's master record, the posting's analysis, and the free
// tailoring built from both — with no model.
//
// Every resume ApplyNow sends is drawn from one structured record of what
// the person has actually done: their resume as uploaded, the roles they
// entered in settings, the qualifications they confirmed. It is kept in the
// JSON Resume shape (jsonresume.org, MIT) so it can be read by other tools
// and exported, with two additions of ours: each role keeps its title and
// dates EXACTLY as the person gave them (`x_dates`), and each line of work
// carries where it came from (`x_source`), so a claim on any page can be
// traced back to its source line.
//
// The record is the only thing a tailored page may say. The accomplishment
// library is the record's lines, each with a stable id and the named skills
// it evidences; it is built once per record version and reused for every
// posting. The posting's analysis (essential vs preferred, named terms,
// family) is built once per posting. Both are cached, so a hundred postings
// in one family cost one analysis of the record, not a hundred.
//
// Pure: no network, no model. Counts only are ever logged by callers.

import { createHash } from "node:crypto";
import { requirementTerms, isNamedTerm, showsTerm } from "./ats.mjs";
import { GENERIC, postingSections } from "./fitrank.mjs";
import { familyOf } from "./outcomes.mjs";
import { structureResume, arrangeForPosting, renderResume, supportedBy } from "./tailor.mjs";
import { laidOut } from "./cohorts.mjs";

export const RECORD_SCHEMA = "https://raw.githubusercontent.com/jsonresume/resume-schema/v1.0.0/schema.json";

const hash = (x) => createHash("sha256").update(String(x)).digest("hex").slice(0, 12);
const squash = (s) => String(s ?? "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
const MONTHS = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };

/** "Mar 2021" -> "2021-03", "2019" -> "2019"; anything else is left unparsed (null). */
export function isoDate(s) {
  const t = String(s ?? "").trim();
  const m = t.match(/^([A-Za-z]{3})[a-z]*\.?\s+((?:19|20)\d{2})$/);
  if (m && MONTHS[m[1].toLowerCase()]) return `${m[2]}-${MONTHS[m[1].toLowerCase()]}`;
  const y = t.match(/^((?:19|20)\d{2})$/);
  if (y) return y[1];
  const iso = t.match(/^((?:19|20)\d{2})-(\d{2})(?:-\d{2})?$/);
  return iso ? `${iso[1]}-${iso[2]}` : null;
}
const splitDates = (dates) => {
  const [a, b] = String(dates ?? "").split(/\s*(?:-|–|—|to)\s*(?=[A-Za-z]{3}|\d{4}|present|current|now|\?)/i);
  return { startDate: isoDate(a), endDate: /present|current|now/i.test(String(b ?? "")) ? null : isoDate(b) };
};
const linesOf = (details) =>
  String(details ?? "")
    .split(/\r?\n|(?<=[.!?])\s+/)
    .map((b) => b.replace(/^[-•*–·]\s*/, "").trim())
    .filter((b) => b.length > 25 && b.length < 260);

/**
 * What a resume already under headings says outside its experience and
 * skills: the summary, the schools and the certifications, each line as
 * written ("School - Degree (dates)" or the line whole).
 */
export function headedParts(text) {
  const out = { summary: "", education: [], certifications: [] };
  let section = "";
  for (const raw of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const l = raw.trim();
    if (!l) continue;
    if (/^[A-Z][A-Z &/]{2,40}$/.test(l)) { section = /EDUCATION/.test(l) ? "e" : /CERTIF|LICEN/.test(l) ? "c" : /SUMMARY|PROFILE|OBJECTIVE/.test(l) ? "s" : "o"; continue; }
    const dates = (l.match(/\(([^)]*\d{4}[^)]*)\)\s*$/) ?? [])[1] ?? "";
    const head = l.replace(/\s*\([^)]*\d{4}[^)]*\)\s*$/, "").replace(/^[-•*·–]\s*/, "").trim();
    if (section === "e") {
      const [school, ...rest] = head.split(/\s[-–|]\s/);
      out.education.push({ school: school.trim(), degree: rest.join(" - ").trim(), dates });
    } else if (section === "c") out.certifications.push({ name: head, dates });
    else if (section === "s") out.summary = [out.summary, l].filter(Boolean).join(" ");
  }
  return out;
}

/**
 * The master record, JSON Resume–shaped, from the person's own material.
 *
 * `profile` is the profile row (resume_text, full_name, email, phone, city,
 * state, linkedin_url, website, target_role); `bankRows` the roles entered in
 * settings; `confirmed` the qualifications the person confirmed in their own
 * words ([{ term }]). Nothing is inferred: a role is on the record because
 * the resume or the person's own list has it, with its title and dates as
 * they wrote them.
 */
export function buildRecord(profile = {}, bankRows = [], confirmed = []) {
  const p = profile ?? {};
  const structured = structureResume(p.resume_text, p);
  const headed = structured ? null : laidOut(p.resume_text);
  const parts = headed ? headedParts(p.resume_text) : null;
  const base = structured ?? (headed ? { ...headed, summary: parts.summary, education: parts.education, certifications: parts.certifications } : null) ?? { experience: [], education: [], skills: {}, certifications: [], summary: "" };
  const work = [];
  for (const e of base.experience ?? []) {
    work.push({ name: e.company, position: e.title, location: e.location ?? undefined, x_dates: e.dates, ...splitDates(e.dates), highlights: [...(e.bullets ?? [])], x_source: "resume" });
  }
  for (const r of bankRows ?? []) {
    if (!r?.company || !r?.title) continue;
    const dates = `${r.start_date || "?"} - ${r.end_date || "Present"}`;
    const same = work.find((w) => squash(w.name) === squash(r.company) && squash(w.position) === squash(r.title));
    const lines = linesOf(r.details);
    if (same) {
      // The person's own notes on a role the resume also has: lines not already there are added to it.
      for (const l of lines) if (!same.highlights.some((h) => squash(h) === squash(l))) same.highlights.push(l);
      same.x_source = "resume+settings";
      continue;
    }
    work.push({ name: r.company, position: r.title, location: r.location ?? undefined, x_dates: dates, startDate: isoDate(r.start_date), endDate: r.end_date ? isoDate(r.end_date) : null, highlights: lines, x_source: "settings" });
  }
  const skills = Object.entries(base.skills ?? {}).map(([name, v]) => ({ name, keywords: String(v ?? "").split(/\s*,\s*/).map((x) => x.trim()).filter(Boolean) }));
  const said = (confirmed ?? []).map((c) => String(c?.term ?? c ?? "").trim()).filter(Boolean);
  if (said.length) skills.push({ name: "Confirmed", keywords: [...new Set(said)], x_source: "confirmed" });
  const record = {
    $schema: RECORD_SCHEMA,
    basics: {
      name: p.full_name ?? "",
      label: p.target_role ?? "",
      email: p.email ?? "",
      phone: p.phone ?? "",
      url: p.website ?? "",
      summary: base.summary ?? "",
      location: { city: p.city ?? "", region: p.state ?? "", postalCode: p.postal_code ?? "" },
      profiles: p.linkedin_url ? [{ network: "LinkedIn", url: p.linkedin_url }] : [],
    },
    work,
    education: (base.education ?? []).map((e) => ({ institution: e.school, studyType: e.degree, x_dates: e.dates, ...splitDates(e.dates) })),
    certificates: (base.certifications ?? []).map((c) => ({ name: c.name, date: c.dates || undefined })),
    skills,
    // The resume exactly as uploaded: the person's own words, which any
    // claim may also be traced to (a layout this reader could not split).
    x_original: String(p.resume_text ?? ""),
  };
  record.meta = { version: hash(JSON.stringify([record.basics, record.work, record.education, record.certificates, record.skills, p.resume_text ?? ""])), lastModified: null };
  return record;
}

/** Every word the record holds, as one text: what any page may be checked against. */
export function recordText(record) {
  const r = record ?? {};
  const b = r.basics ?? {};
  return [
    b.name, b.label, b.email, b.phone, b.url, b.summary, b.location?.city, b.location?.region, b.location?.postalCode, ...(b.profiles ?? []).map((x) => x.url),
    ...(r.work ?? []).flatMap((w) => [w.name, w.position, w.location, w.x_dates, ...(w.highlights ?? [])]),
    ...(r.education ?? []).flatMap((e) => [e.institution, e.studyType, e.x_dates]),
    ...(r.certificates ?? []).flatMap((c) => [c.name, c.date]),
    ...(r.skills ?? []).flatMap((s) => [s.name, ...(s.keywords ?? [])]),
    r.x_original,
  ].filter(Boolean).join("\n");
}

const LIB = new Map();
/**
 * The verified accomplishment library: every line of work on the record with
 * a stable id, the role it belongs to, and the named skills it evidences.
 * Built once per record version and reused for every posting.
 */
export function accomplishments(record) {
  const v = record?.meta?.version ?? hash(JSON.stringify(record ?? {}));
  if (LIB.has(v)) return LIB.get(v);
  const out = [];
  (record?.work ?? []).forEach((w, role) => {
    for (const text of w.highlights ?? []) {
      out.push({ id: hash(`${squash(w.name)}|${text}`), role, company: w.name, title: w.position, text, numbers: (text.match(/\d[\d,.]*/g) ?? []).length, source: w.x_source });
    }
  });
  if (LIB.size > 50) LIB.delete(LIB.keys().next().value);
  LIB.set(v, out);
  return out;
}

const ANALYSIS = new Map();
/**
 * What a posting asks for, read once: its family, the terms it screens for
 * split into essential (the requirement section) and preferred, the named
 * skills among them. Cached by the posting's own text.
 */
export function analyzePosting(job = {}) {
  const text = String(job?.description ?? "");
  const key = hash(`${job?.title ?? ""}|${job?.company ?? ""}|${text}`);
  if (ANALYSIS.has(key)) return ANALYSIS.get(key);
  const sections = postingSections(text);
  const ess = sections.essential.join(" \n ").toLowerCase();
  const pref = sections.preferred.join(" \n ").toLowerCase();
  const terms = requirementTerms(text, 60, job?.company ?? "")
    .map((t) => ({ term: String(t.term), weight: t.weight }))
    .filter((t) => !GENERIC.has(t.term.toLowerCase()));
  const where = (t) => (ess.includes(t.toLowerCase()) ? "essential" : pref.includes(t.toLowerCase()) ? "preferred" : "general");
  const out = {
    key,
    family: familyOf(job?.title),
    split: Boolean(ess || pref),
    terms: terms.map((t) => ({ ...t, named: isNamedTerm(t.term), section: where(t.term) })),
  };
  if (ANALYSIS.size > 500) ANALYSIS.delete(ANALYSIS.keys().next().value);
  ANALYSIS.set(key, out);
  return out;
}

/**
 * Which of the posting's terms the record supports, and which it does not.
 * "Supported" is tailor.mjs's own test: a named skill only by its own name
 * or its proof; any other word by the person's own words.
 */
export function evidenceFor(record, analysis) {
  const text = recordText(record);
  const lib = accomplishments(record);
  const out = { supported: [], unsupported: [] };
  for (const t of analysis?.terms ?? []) {
    if (t.weight < 3 && !t.named) continue;
    if (supportedBy(text, t.term)) {
      const lines = lib.filter((a) => supportedBy(a.text, t.term)).map((a) => a.id);
      out.supported.push({ ...t, lines });
    } else {
      out.unsupported.push(t);
    }
  }
  return out;
}

/**
 * Qualification coverage of one page, essential and preferred apart: of the
 * posting's terms the record supports, how many the page shows. Internal
 * only — this system's own estimate, never an employer's ranking.
 */
export function qualificationCoverage(text, analysis, record = null) {
  const page = String(text ?? "");
  const pool = record ? evidenceFor(record, analysis).supported : (analysis?.terms ?? []).filter((t) => t.weight >= 3 || t.named);
  const count = (sec) => {
    const want = pool.filter((t) => (sec ? t.section === sec : true));
    const shown = want.filter((t) => showsTerm(page, t.term) || supportedBy(page, t.term));
    return { total: want.length, shown: shown.length, percent: want.length ? Math.round((100 * shown.length) / want.length) : null, missing: want.filter((t) => !shown.includes(t)).map((t) => t.term) };
  };
  return { essential: count("essential"), preferred: count("preferred"), all: count(null) };
}

/**
 * The record turned back into the arrangement's shape, so the existing
 * arranger (tailor.mjs) can choose and order it.
 */
export function recordAsData(record) {
  const skills = {};
  for (const s of record?.skills ?? []) if (s.x_source !== "confirmed" && s.keywords?.length) skills[s.name] = s.keywords.join(", ");
  return {
    headline: record?.basics?.label ?? "",
    summary: record?.basics?.summary ?? "",
    skills,
    experience: (record?.work ?? []).filter((w) => w.x_source !== "settings").map((w) => ({ company: w.name, title: w.position, dates: w.x_dates, bullets: [...(w.highlights ?? [])] })),
    education: (record?.education ?? []).map((e) => ({ school: e.institution, degree: e.studyType, dates: e.x_dates })),
    certifications: (record?.certificates ?? []).map((c) => ({ name: c.name, dates: c.date ?? "" })),
  };
}

const FAMILY_CACHE = new Map();
/**
 * Smart Tailoring (mode B), free and deterministic.
 *
 * 1. The arranger (tailor.mjs arrangeForPosting) chooses roles and orders
 *    bullets for the posting, essential requirements counting double, from
 *    the record — the resume's roles plus those in settings.
 * 2. Natural keyword alignment: the posting's named skills and requirement
 *    phrases that the RECORD supports but the arranged page does not show
 *    are listed once, in the employer's words, at the head of the skills —
 *    essential first. Nothing the record does not support is ever added; a
 *    term is never repeated; nothing is hidden.
 *
 * Returns { data, text, added, coverage: {before, after}, cached } or null
 * when the resume has no structure to arrange.
 */
export function smartTailor(record, job, profile = {}, { bankRows = [], maxAdded = 8 } = {}) {
  const data = recordAsData(record);
  if (!data.experience.length) return null;
  const analysis = analyzePosting(job);
  // Similar-job reuse: the same record and the same posting family and title
  // arrange the same way, so the arrangement is cached by both.
  const famKey = `${record?.meta?.version}|${analysis.family}|${squash(job?.title)}|${analysis.key}`;
  if (FAMILY_CACHE.has(famKey)) return { ...FAMILY_CACHE.get(famKey), cached: true };
  const arranged = arrangeForPosting(data, job, bankRows) ?? { data, moved: 0, dropped: 0, leftOff: 0 };
  const page0 = renderResume(arranged.data, profile);
  const before = qualificationCoverage(renderResume(data, profile), analysis, record);
  const ev = evidenceFor(record, analysis);
  const shown = (t) => showsTerm(page0, t) || supportedBy(page0, t);
  const order = { essential: 0, preferred: 1, general: 2 };
  const add = ev.supported
    .filter((t) => (t.named || t.term.includes(" ")) && !shown(t.term))
    .sort((a, b) => order[a.section] - order[b.section] || b.weight - a.weight)
    .map((t) => t.term)
    .filter((t, i, all) => all.findIndex((x) => x.toLowerCase() === t.toLowerCase()) === i)
    .slice(0, maxAdded);
  const out = { ...arranged.data, skills: { ...arranged.data.skills } };
  if (add.length) {
    const nice = add.map((t) => (/[A-Z]/.test(t) ? t : t.replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\b(And|Of|For|In|With)\b/g, (w) => w.toLowerCase())));
    out.skills = { "Relevant to this role": nice.join(", "), ...out.skills };
  }
  const text = renderResume(out, profile);
  const result = { data: out, text, added: add, moved: arranged.moved ?? 0, leftOff: arranged.leftOff ?? 0, coverage: { before, after: qualificationCoverage(text, analysis, record) }, family: analysis.family, cached: false };
  if (FAMILY_CACHE.size > 300) FAMILY_CACHE.delete(FAMILY_CACHE.keys().next().value);
  FAMILY_CACHE.set(famKey, result);
  return result;
}

/** A short, stable id for one page's exact text: the version recorded with an application. */
export const resumeVersion = (text) => hash(String(text ?? "").replace(/\s+/g, " ").trim());

export function resetRecordCaches() {
  LIB.clear();
  ANALYSIS.clear();
  FAMILY_CACHE.clear();
}

/**
 * A professional profile recruiters can find, from the record's verified
 * facts only — and only when the person has opted in. Nothing is published
 * here: this builds the text; where it is shown, and its revocation, is the
 * panel's (docs/completion/st-resume.md). Contact details, employers and
 * place appear only where the person chose to show them; titles are the
 * ones they held, as written, which is how recruiters search.
 */
export function recruiterProfile(record, prefs = {}) {
  if (prefs?.opt_in !== true) return null;
  const work = (record?.work ?? []).filter((w) => w.position);
  const titles = [...new Set(work.map((w) => String(w.position).trim()))];
  const skills = [...new Set((record?.skills ?? []).flatMap((s) => s.keywords ?? []).map((k) => String(k).trim()).filter((k) => k && k.length <= 40))].slice(0, 20);
  const b = record?.basics ?? {};
  const place = [b.location?.city, b.location?.region].filter(Boolean).join(", ");
  return {
    headline: [titles[0], skills.slice(0, 3).join(" · ")].filter(Boolean).join(" | ").slice(0, 120),
    summary: String(b.summary ?? "").slice(0, 600),
    titles,
    skills,
    experience: work.map((w) => ({ title: w.position, ...(prefs.show_employers ? { employer: w.name } : {}), dates: w.x_dates })),
    education: (record?.education ?? []).map((e) => ({ ...(prefs.show_schools ? { school: e.institution } : {}), degree: e.studyType })),
    ...(prefs.show_location && place ? { location: place } : {}),
    ...(prefs.show_contact ? { contact: { email: b.email || undefined, linkedin: b.profiles?.[0]?.url } } : {}),
    open_to: Array.isArray(prefs.open_to) ? prefs.open_to.slice(0, 5) : [],
    source: "verified record",
  };
}
