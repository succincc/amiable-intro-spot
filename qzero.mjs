/**
 * qzero.mjs: Question Zero, the answer-intelligence diagnostic (Operation Assurance, agent QZERO, 3 Dec 2026).
 *
 * The owner's objective: the engine answers virtually everything it can, and a new wording of a known question never
 * becomes a new unanswered question. Before changing any rule, this says, for every item the Resolve All pass still
 * leaves open, WHY it is open, in one of eight categories:
 *
 *   1 answerable from existing information  the record (profile, confirmed facts, resume, history) already holds it
 *   2 recognition failure                   the engine did not read what is asked (catch-all, unplaced, cut, a label)
 *   3 previously answered equivalent        the person already answered the same intent in other words
 *   4 researchable                          the program can find it out (a previous employer's address)
 *   5 generatable written answer            prose the record and the posting can ground
 *   6 engine inconsistency                  settled by one reader and not the other, or refused after settling
 *   7 genuine missing personal fact         only the person can say it, and the record does not
 *   8 employer-specific, not safely inferable  about this one employer (worked there, relatives, referral)
 *
 * Every rule here only CLASSIFIES; nothing answers, releases or writes. The classification is a heuristic over the
 * engine's own readers and is labelled so in the log. Public logs: wordings are printed only with every employer
 * masked (wordmask.mjs), and numbers, e-mail addresses, URLs and long digit runs stripped; at most 40 items.
 *
 * Also measured (task 2, engine consistency): whether the live applier, which may ask a free model for a list pick
 * (apply.mjs chooseOptions: a list of at most 40 lines, not a never-infer topic, a resume on file) or write prose
 * (prose.mjs / generateAnswer), would reach an item the pass leaves open because the pass runs without a model.
 * Pure.
 */
import { questionKey } from "./normalize.mjs";
import { maskWording } from "./wordmask.mjs";
import { writtenQuestion, leftKind } from "./answerpath.mjs";
import { protectedAsk } from "./legalguard.mjs";
import { legalTopic, aboutUS } from "./legaltopic.mjs";
import { layerOfAsk } from "./asklayer.mjs";
import { aliasFor } from "./quiet.mjs";

export const CATEGORIES = [
  "answerable from existing information",
  "recognition failure",
  "previously answered equivalent",
  "researchable",
  "generatable written answer",
  "engine inconsistency",
  "genuine missing personal fact",
  "employer-specific, not safely inferable",
];

/** A public log's copy of a wording: employers masked, then e-mails, URLs and every number taken off; capped. */
export function scrubWording(text, companies = [], max = 300) {
  let s = maskWording(String(text ?? ""), companies);
  s = s.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "<email>");
  s = s.replace(/\bhttps?:\/\/\S+|\bwww\.\S+|\b[a-z0-9-]+\.(com|org|net|io|gov|edu|co|us)(\/\S*)?\b/gi, "<url>");
  // Numbers off, but the aliases and the forms' own visa and form names kept (never personal: "H-1B", "I-9", "W-2").
  s = s.replace(/(employer-[a-z0-9]+)|\b([hfjloe]-?1[ab]?|e-?3|i-?9|w-?2|1099)\b|\d[\d,.:/-]*/gi, (m, alias, form) => alias ?? form ?? "#");
  s = s.replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max)}...` : s;
}

const STOP = new Set("a an the and or of to in on for with by at as is are be been was were you your yours do does did have has had will would can could please this that these those any all if it its from we our us i me my".split(" "));
/** The content words of a question, the employer named as "this employer". */
export function intentTokens(question, company = "") {
  return new Set(questionKey(question, company).split(" ").filter((w) => w && !STOP.has(w)));
}
const jaccard = (a, b) => { if (!a.size || !b.size) return 0; let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n); };

/**
 * A confirmed answer on file asking the same thing in other words (token-set overlap of the content words at or above
 * `min`), never one asked of another employer where the question is about this one. { q, answer } or null.
 */
export function equivalentOnFile(question, company = "", answers = [], min = 0.8) {
  const mine = intentTokens(question, company);
  const aboutEmployer = /\bthis employer\b/.test(questionKey(question, company));
  let best = null;
  let score = 0;
  for (const a of answers ?? []) {
    const q = String(a?.question ?? a?.q_key ?? "");
    if (!q || !String(a?.answer ?? "").trim()) continue;
    const k = questionKey(q, company);
    if (aboutEmployer && !/\bthis employer\b/.test(k)) continue;
    const s = jaccard(mine, intentTokens(q, company));
    if (s >= min && s > score) { best = a; score = s; }
  }
  return best ? { q: best, score } : null;
}

const NEVER_MODEL = /disabilit|veteran|\brace\b|racial|ethnic|hispanic|latin[oax]|gender|\bsex\b|pronoun|orientation|lgbt|transgender|licen[sc]e|clearance|\b(lift|lifting)\b|weekends?|nights?|overtime|holidays?|shifts?|\btravel\b|transportation|drug (test|screen)|background check|salary|pay|compensation|wage/i;

/** Whether the live applier could reach this open item with a free model (a list pick or prose); never a protected topic. */
export function modelReachable(item = {}, company = "", hasResume = true) {
  const q = String(item.question ?? "");
  if (!q || item.cut || protectedAsk(q, company) || NEVER_MODEL.test(q)) return null;
  const n = (item.options ?? []).length;
  if (n > 0 && n <= 40 && hasResume) return "list pick";
  if (!n && writtenQuestion(q)) return "prose";
  return null;
}

/**
 * The category of one item the pass left open, and a short reason (the engine's own words). `ctx`: the pass's
 * context ({ facts, profile, answers }). Pure.
 */
export function categoryOf(item = {}, company = "", ctx = {}) {
  const q = String(item.question ?? "");
  const why = String(item.why ?? "");
  const path = String(item.path ?? "");
  const ask = String(item.ask ?? "");
  if (item.withheld === "release" || path === "pass:release-withheld") return { cat: 6, reason: "settled by the pass, the applier's call does not reproduce it" };
  if (/verification refused|did not take the answer on file|not a line of this list/i.test(why)) return { cat: 6, reason: "settled, then refused by a check or the list" };
  if (item.cut) return { cat: 2, reason: "cut short, no whole wording on record" };
  let layer = "yours";
  try { layer = layerOfAsk({ ask, cut: item.cut, sample: q, why, withheld: item.withheld }, company); } catch { layer = "yours"; }
  if (layer === "researchable") return { cat: 4, reason: "a previous employer's address" };
  let lt = null;
  try { lt = legalTopic(q, company); } catch { lt = null; }
  const facts = ctx.facts ?? {};
  // A U.S. work question while both U.S. facts are on the record: the record holds the answer; the engine did not read it.
  // (U.S. or no country named: the posting's own country; another country named is the person's.)
  const otherCountry = /\b(canada|uk|united kingdom|eu|european|germany|india|mexico|australia|ireland|france|any other country)\b/i.test(q);
  // (Never citizenship or permanent residence, whatever topic its words reach first: the person's.)
  if ((lt === "sponsorship" || lt === "workauth") && !/\b(citizen\w*|permanent resident\w*|green card)\b/i.test(q) && (aboutUS(q, company) || !otherCountry) && facts.work_authorized != null && facts.needs_sponsorship != null)
    return { cat: 1, reason: `${lt}, both U.S. facts on record, not read (${path || "unpathed"})` };
  let prot = null;
  try { prot = protectedAsk(q, company); } catch { prot = null; }
  const onFile = equivalentOnFile(q, company, ctx.answers ?? []);
  if (prot === "prior" || /\s@/.test(ask)) {
    if (onFile) return { cat: 3, reason: `about this employer, the same intent answered for it (overlap ${onFile.score.toFixed(2)})` };
    return { cat: 8, reason: prot === "prior" ? "prior employment at this employer" : "about this employer" };
  }
  if (onFile) return { cat: 3, reason: `the same intent answered in other words (overlap ${onFile.score.toFixed(2)})` };
  if (prot) return { cat: 7, reason: `never guessed: ${prot}` };
  if (/^(fact|statement|standing|selfid|profile|availability):/.test(ask)) {
    const k = ask.split(":")[1] ?? "";
    const v = ctx.profile?.[k];
    if (ask.startsWith("profile:") && v != null && String(v).trim()) return { cat: 1, reason: `${ask} is on the profile` };
    return { cat: 7, reason: `one-time ${ask.split(":")[0]} not given` };
  }
  if (/catchall|topic-compound/.test(path)) return { cat: 2, reason: `catch-all (${path})` };
  if (layer === "recognition") return { cat: 2, reason: "the label was not placed" };
  if (writtenQuestion(q)) return { cat: 5, reason: "written answer" };
  let kind = "other";
  try { kind = leftKind(q, company, false) ?? "other"; } catch { kind = "other"; }
  if (kind === "relative at the employer" || kind === "people the person knows at the employer" || kind === "other, about this employer") return { cat: 8, reason: kind };
  if (kind === "experience or skill" || kind === "education" || kind === "language") return { cat: 1, reason: `${kind}: the resume and history may settle it` };
  if (kind === "other yes or no" || kind === "other") return { cat: 2, reason: `unplaced (${kind})` };
  return { cat: 7, reason: kind };
}

/**
 * The diagnostic over the pass's plans ([{ job, plan }]): items grouped by ask, each with its category, path and
 * postings; postings by the hardest category they wait on; the model-reachability measure. Pure.
 */
export function diagnose(plans = [], ctx = {}, { hasResume = true } = {}) {
  const byAsk = new Map();
  const postingCats = {};
  const itemCats = {};
  const pathCounts = {};
  let waiting = 0;
  let modelAll = 0;
  let modelSome = 0;
  const modelItems = { "list pick": 0, prose: 0 };
  // Hardest first: what only the person can say, then what needs research or writing, then the engine's own failures.
  const HARD = [7, 8, 4, 5, 2, 6, 3, 1];
  for (const { job, plan } of plans) {
    const open = (plan?.items ?? []).filter((i) => i.source === "person");
    if (!open.length) continue;
    waiting++;
    const company = String(job?.company ?? "");
    const cats = new Set();
    let reach = 0;
    for (const i of open) {
      const c = categoryOf(i, company, ctx);
      cats.add(c.cat);
      itemCats[c.cat] = (itemCats[c.cat] ?? 0) + 1;
      const p = String(i.path ?? (i.cut ? "cut" : "unpathed"));
      pathCounts[p] = (pathCounts[p] ?? 0) + 1;
      const m = modelReachable(i, company, hasResume);
      if (m) { reach++; modelItems[m]++; }
      const e = byAsk.get(i.ask) ?? { ask: i.ask, question: i.question ?? "", company, cat: c.cat, reason: c.reason, path: p, postings: 0, options: (i.options ?? []).length, model: m };
      e.postings++;
      byAsk.set(i.ask, e);
    }
    if (reach === open.length) modelAll++;
    if (reach) modelSome++;
    const hardest = HARD.find((h) => cats.has(h));
    postingCats[hardest] = (postingCats[hardest] ?? 0) + 1;
  }
  const items = [...byAsk.values()];
  return { waiting, items, itemCats, postingCats, pathCounts, model: { all: modelAll, some: modelSome, items: modelItems } };
}

/** The log's lines (counts, and at most `cap` masked wordings, the engine's fixable ones first). */
export function diagnosticLines(d, companies = [], cap = 40) {
  const name = (c) => `${c} ${CATEGORIES[c - 1]}`;
  const counts = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${name(Number(k))}: ${n}`).join("; ") || "none";
  const out = [];
  out.push(`question zero: postings waiting on the person ${d.waiting}; by the hardest thing each waits on (heuristic): ${counts(d.postingCats)}`);
  out.push(`question zero: distinct open items ${d.items.length}; open item instances by category: ${counts(d.itemCats)}`);
  out.push(`question zero: open item instances by path (top 20): ${Object.entries(d.pathCounts).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, n]) => `${k} ${n}`).join("; ") || "none"}`);
  out.push(`question zero: the pass runs without a model; the live applier may ask one: postings whose every open item it could reach ${d.model.all}, with at least one ${d.model.some}; items by way ${JSON.stringify(d.model.items)} (never a protected topic)`);
  const FIX = [1, 6, 2, 3, 5, 4, 8, 7];
  const sorted = [...d.items].sort((a, b) => FIX.indexOf(a.cat) - FIX.indexOf(b.cat) || b.postings - a.postings);
  sorted.slice(0, cap).forEach((e, n) => {
    out.push(`question zero item ${n + 1}: [${e.cat} ${CATEGORIES[e.cat - 1]}] on ${e.postings} posting(s); path ${e.path}; ${e.options} line(s)${e.model ? `; applier model: ${e.model}` : ""}; why: ${e.reason}; "${scrubWording(e.question, [...companies, e.company])}"`);
  });
  if (sorted.length > cap) out.push(`question zero: ${sorted.length - cap} further item(s) not printed`);
  return out;
}

/** The employer aliases a log may print beside counts (never the names). */
export const aliasOf = (c) => aliasFor(c);

/**
 * What one owner answer would settle, counted only (nothing is answered, kept or released): each waiting posting read
 * again with `patch(ctx)` in place of the record, within `budgetMs`. { postings (waiting before), read, settled (every item then settled),
 * releasable (and its guards allow), items (open before, settled then) }. `resolvePosting` and `mayRelease` are the
 * pass's own. Pure.
 */
export function whatIf(plans = [], ctx = {}, patch = (c) => c, resolvePosting, mayRelease, budgetMs = 90_000) {
  const c2 = patch(ctx);
  const out = { postings: 0, read: 0, settled: 0, releasable: 0, items: 0 };
  const t0 = Date.now();
  for (const { job, plan } of plans) {
    const open = (plan?.items ?? []).filter((i) => i.source === "person");
    if (!open.length) continue;
    out.postings++;
    // A time budget (the job has ten minutes in all): what is not read is said, never guessed.
    if (Date.now() - t0 > budgetMs) continue;
    out.read++;
    let p2;
    try { p2 = resolvePosting(job, c2); } catch { continue; }
    const still = (p2?.items ?? []).filter((i) => i.source === "person").length;
    out.items += Math.max(0, open.length - still);
    if (p2?.answerable) { out.settled++; if (mayRelease(job, c2)) out.releasable++; }
  }
  return out;
}

/** The record with the employment-history-complete statement confirmed now (the hypothesis only). */
export const historyComplete = (ctx) => ({ ...ctx, profile: { ...(ctx.profile ?? {}), statements: { ...(ctx.profile?.statements ?? {}), resume_complete: "Yes" } }, at: { ...(ctx.at ?? {}), resume_complete: new Date().toISOString() } });

/**
 * The Answers page's waiting rows on U.S. work (sponsorship, authorization) that the engine still leaves to the person,
 * as stored, for the log: only a row a parked posting's note names (its employer is then known and masked), at most
 * `cap`, the wording and its lines masked and stripped like every other. `resolve(question, options, job)` is the
 * pass's own reading. Pure.
 */
export function waitingWorkRows(waiting = [], jobs = [], resolve, legalTopic, cap = 8) {
  const out = [];
  const seen = new Set();
  for (const row of waiting ?? []) {
    const q = String(row?.question ?? "").replace(/\s+/g, " ").trim();
    if (!q || seen.has(q.toLowerCase())) continue;
    let lt = null;
    try { lt = legalTopic(q, ""); } catch { lt = null; }
    if (lt !== "sponsorship" && lt !== "workauth") continue;
    // As the Answers page counts its stops: the wording's words in the note's words, case, spacing and punctuation aside.
    const head = questionKey(q).slice(0, 40);
    const named = (jobs ?? []).filter((j) => questionKey(String(j?.last_error ?? "")).includes(head));
    if (!named.length) continue;
    const options = Array.isArray(row?.options) ? row.options.map(String).filter(Boolean) : [];
    let r = null;
    try { r = resolve(q, options, named[0]); } catch { r = null; }
    if (r && r.source !== "person") continue;
    seen.add(q.toLowerCase());
    out.push({ q, options, path: r?.path ?? "unread", stops: named.length, companies: [...new Set(named.map((j) => String(j?.company ?? "")).filter(Boolean))] });
    if (out.length >= cap) break;
  }
  return out;
}
