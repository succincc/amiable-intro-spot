/**
 * factkeys.mjs: the underlying fact a question needs (Operation Certification, agent QZERO, Question Zero 2.0).
 *
 * Many wordings ask one fact. This names that fact canonically, with the qualifiers that keep a confirmed answer from
 * being broadened beyond its meaning:
 *   key        the fact's family and name ("employment.prior", "relations.relatives", "age.threshold", "legal.criminal")
 *   employer   "this" (about the posting's employer), "group" (it and its companies), "other" (another named one), or ""
 *   time       "current", "ever", "former", "window" (within the last N), or ""
 *   polarity   "neg" where the question is asked the other way round ("under", "not", "never"), else "pos"
 *   detail     a short qualifier inside the family (an age threshold, a capacity, who is asked about)
 * `factId(f)` is the fact's identity: two wordings share an id only where the same answer is true for both. Reuses the
 * engine's own readers (answerpath, legaltopic, eligibility, options); it decides nothing and answers nothing. Pure.
 */
import { questionKey } from "./normalize.mjs";
import { priorEmployment, asksRelatives, writtenQuestion, leftKind, licenceAsked, citizenshipAsked } from "./answerpath.mjs";
import { legalTopic } from "./legaltopic.mjs";
import { ageThreshold } from "./eligibility.mjs";
import { topicOf } from "./options.mjs";
import { notApplicationField } from "./formintel.mjs";

const TIME_EVER = /\b(ever|previously|formerly|former|in the past|past|before|prior|used to|have you (been|worked)|had worked|has worked)\b/;
const TIME_NOW = /\b(currently|current|now|presently|at present|today)\b/;
const WINDOW = /\b(in|within|during|over) the (last|past|previous) \d+ (months?|years?)\b/;
const GROUP = /\b(subsidiar\w*|affiliat\w*|parent|sister compan\w*|family of (companies|brands|businesses)|its (companies|brands|divisions|entities)|predecessor\w*|legacy|acquired|brands?)\b/;

/** The age-group question ("Which age group are you in?", "What is your age range?"): a range from a list, never a date. */
export const AGE_GROUP = /\b(age (group|range|bracket|band|category)|how old are you|what is your age|your age)\b/;
/** A date-of-birth field or one of its parts: never typed (the owner's standing rule); always the person's. */
export const DOB_FIELD = /\b(date of birth|birth ?date|dob|d o b|birth (day|month|year)|(day|month|year) of birth|born on)\b/;

function relationsOf(k) {
  if (!/\b(relatives?|family members?|immediate family|household|spouse|domestic partner|related to|friends?|acquaintances?|know anyone|know someone|personal (or professional )?relationships?|close personal|professional relationship)\b/.test(k)) return null;
  if (/\b(government|official|board of directors|board member|business partners?|competitor|client|customer|vendor|supplier|financial interest)\b/.test(k)) return { detail: "conflict" };
  const who = [];
  if (/\b(relatives?|family members?|immediate family|household|spouse|domestic partner|related to)\b/.test(k)) who.push("relatives");
  if (/\b(friends?|acquaintances?|know anyone|know someone|personal (or professional )?relationships?|close personal|professional relationship)\b/.test(k)) who.push("contacts");
  return { detail: who.join("+") || "relatives" };
}

/** The canonical fact a question asks, or a recognition key where no reader places it. Pure. */
export function factOf(question, company = "", options = []) {
  const q = String(question ?? "").trim();
  const k = questionKey(q, company);
  const employer = /\bthis employer\b/.test(k) ? (GROUP.test(k) ? "group" : "this") : "";
  const time = WINDOW.test(k) ? "window" : TIME_NOW.test(k) && TIME_EVER.test(k) ? "ever" : TIME_EVER.test(k) ? (/\bformer\b/.test(k) ? "former" : "ever") : TIME_NOW.test(k) || /\b(works?|working|is employed|are employed)\b/.test(k) ? "current" : "";
  const polarity = /\b(not|never|under|younger than|below|without)\b/.test(k) ? "neg" : "pos";
  const mk = (key, detail = "", emp = employer) => ({ key, employer: emp, time, polarity, detail });
  if (!q || !k) return mk("recognition.empty");
  if (notApplicationField(q)) return mk("recognition.not-a-question");
  if (DOB_FIELD.test(k)) return mk("age.dob-field");
  {
    const a = ageThreshold(q);
    if (a) return { key: "age.threshold", employer: "", time: "", polarity: a.under ? "neg" : "pos", detail: String(a.n) };
    if (AGE_GROUP.test(k) && !/\b(experience|years of|children|dependents)\b/.test(k)) return mk("age.range", (options ?? []).length ? "list" : "free");
  }
  let prior = null;
  try { prior = priorEmployment(q, company); } catch { prior = null; }
  if (prior) return mk("employment.prior", /\b(contract\w*|contingent|temporary|intern\w*|consultant)\b/.test(k) ? "any capacity" : "", employer || "this");
  if (/\b(applied|interviewed)\b/.test(k) && /\b(previously|before|ever|in the past|past)\b/.test(k)) return mk("employment.applied-before", /\binterview/.test(k) ? "interviewed" : "applied", employer || "this");
  let rel = null;
  try { rel = asksRelatives(q, company) ? { detail: "relatives" } : relationsOf(k); } catch { rel = relationsOf(k); }
  if (rel) return mk(rel.detail === "conflict" ? "legal.conflict" : "relations.at-employer", rel.detail, employer || (/\b(works? here|work here)\b/.test(k) ? "this" : employer));
  let lt = null;
  try { lt = legalTopic(q, company); } catch { lt = null; }
  if (lt) return mk(`legal.${lt}`);
  try { if (citizenshipAsked(q)) return mk("legal.citizenship"); } catch { /* below */ }
  try { if (licenceAsked(q)) return mk("qualification.licence"); } catch { /* below */ }
  if (writtenQuestion(q)) return mk("written.prose");
  let t = "other";
  try { t = topicOf(q, company); } catch { t = "other"; }
  // Prior employment the strict reader did not place (an employer under another name, a group, a capacity, a notice
  // after it): still the prior-employment fact, about the employer named (or one the label does not name).
  const priorWords = /^(have|had|are|were|was|do|did) you\b/.test(k) && /\b(employed|worked|work for|work at|employee|contractor|contingent|intern(ed)?|provided services|performed services)\b/.test(k) && /\b(by|for|at|with|of)\b/.test(k) && !/\b(experience|years|relatives?|family|friends?|household)\b/.test(k);
  if (t === "prior" || (t === "other" && priorWords)) return mk("employment.prior", /\b(contract\w*|contingent|temporary|intern\w*|consultant)\b/.test(k) ? "any capacity" : "", employer || "unnamed");
  if (t !== "other") return mk(`topic.${t}`);
  let kind = "other";
  try { kind = leftKind(q, company, false) ?? "other"; } catch { kind = "other"; }
  const FAM = {
    "licence, registration or certificate": "qualification.licence", "availability or schedule": "availability.schedule", pay: "preference.pay", start: "availability.start",
    "people the person knows at the employer": "relations.at-employer", acknowledgement: "consent.acknowledgement", "relocation, travel or commute": "location.relocation-travel",
    "driving or transport": "qualification.driving", physical: "qualification.physical", language: "qualification.language", "experience or skill": /\bhow many years\b/.test(k) ? "experience.years" : "experience.skill",
    education: "education.level", agreements: "legal.restrictive", "other, about this employer": "employer.other", "other yes or no": "recognition.unplaced-yes-no", other: "recognition.unplaced",
  };
  if (/\b(github|linkedin|portfolio|website)\b/.test(k)) return mk("profile.link");
  if (/\b(legal|full|birth|maiden|preferred|former) name\b/.test(k)) return mk("profile.name");
  if (/\b(address|city|state|zip|postal|country|located|reside|live|commut\w*|miles)\b/.test(k)) return mk("location.residence");
  return mk(FAM[kind] ?? `recognition.${kind}`);
}

/** The fact's identity: the same id only where one answer is true for every wording that has it. */
export const factId = (f, companyAlias = "") => [f.key, f.employer ? `${f.employer}:${companyAlias}` : "", f.time, f.polarity, f.detail].join("|");

/** Whether the fact is one the person can give once for every employer (not about one employer). */
export const universal = (f) => !f.employer && !/^recognition\.|^written\.|^employer\./.test(f.key);

/**
 * The pass's plans grouped by underlying fact: { instances, settled, open, distinctFacts, openFacts, universalOpen,
 * employerOpen, byFamily: { family: { instances, settled, open, facts } } }. `alias(company)` names an employer. Pure.
 */
export function factInventory(plans = [], alias = (c) => c) {
  const by = {};
  const openIds = new Set();
  const allIds = new Set();
  const universalIds = new Set();
  const employerIds = new Set();
  let instances = 0;
  let settled = 0;
  for (const { job, plan } of plans) {
    const company = String(job?.company ?? "");
    for (const i of plan?.items ?? []) {
      instances++;
      let f;
      try { f = i.cut ? { key: "recognition.cut", employer: "", time: "", polarity: "pos", detail: "" } : factOf(i.question ?? "", company, i.options ?? []); } catch { f = { key: "recognition.error", employer: "", time: "", polarity: "pos", detail: "" }; }
      const fam = f.key.split(".")[0];
      const e = (by[fam] ??= { instances: 0, settled: 0, open: 0, facts: new Set() });
      e.instances++;
      const id = factId(f, f.employer ? alias(company) : "");
      allIds.add(id);
      if (i.source !== "person") { settled++; e.settled++; continue; }
      e.open++;
      e.facts.add(id);
      openIds.add(id);
      (universal(f) ? universalIds : employerIds).add(id);
    }
  }
  const byFamily = Object.fromEntries(Object.entries(by).map(([k, v]) => [k, { instances: v.instances, settled: v.settled, open: v.open, facts: v.facts.size }]));
  return { instances, settled, open: instances - settled, distinctFacts: allIds.size, openFacts: openIds.size, universalOpen: universalIds.size, employerOpen: employerIds.size, byFamily };
}
