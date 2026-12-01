/**
 * The postings this program sets out without opening them, by a rule about
 * a whole employer or a whole hiring system, and what each rule rests on.
 *
 * The owner's question of 1 Dec: "Audit whether our own blanket
 * classification rules are unnecessarily preventing legitimate
 * applications." The rules (apply.mjs):
 *   - employer-wide set-out: an employer with two or more postings filed as
 *     a human check (help_reason captcha) in fourteen days has its queued
 *     postings set out unopened ("This employer's portal asked for a human
 *     check on N applications in the last two weeks…");
 *   - employer-wide rest at the claim: three or more in three days and no
 *     application through that day, its queued postings passed over;
 *   - system-wide (SmartRecruiters, walls.mjs): while an opened posting met
 *     the check within the week, its queued postings are set out unopened;
 *     with none, one is opened as a probe;
 *   - handed over at Submit (HANDOFF_SYSTEMS: ashby, bamboohr, jazzhr).
 * Both employer-wide rules counted every captcha row, the ones they had set
 * out themselves included: once two were on record, each new posting set
 * out added one more, and the rule could hold an employer as long as it had
 * postings, whatever the portal did. Counted here, and by apply.mjs from
 * this module (isSeen), only a challenge seen on a posting that was opened.
 *
 * Pure; every input a posting's own record. Exports for the reports and for
 * the answer audit (A1): ruleOf, sightingKind, isSighting, employerChecks,
 * ruleHeld, auditClass.
 */

/** The rule that set a posting out unopened, from its note, or null. Pure. */
export function ruleOf(job) {
  if (String(job?.help_reason ?? "") !== "captcha") return null;
  const n = String(job?.last_error ?? "");
  if (/asked for a human check on \d+ applications/i.test(n)) return "employer-wide";
  if (/^SmartRecruiters: held while one posting/i.test(n)) return "system-wide probe hold";
  if (/^SmartRecruiters asks an automated visitor/i.test(n)) return "system-wide";
  if (/^[A-Za-z]+: handed to you unopened\./.test(n)) return "handed over at Submit";
  return null;
}

/**
 * What a captcha row is, as evidence about its portal: "seen" (a challenge
 * met on this opened posting), "unproven" (an invisible check's field
 * present, the step refused, the cause not shown), "rule" (set out
 * unopened by a rule: no evidence of its own), "not a check", or "none".
 * As review.mjs stopClass reads it. Pure.
 */
export function sightingKind(job) {
  if (String(job?.help_reason ?? "") !== "captcha") return "none";
  const n = String(job?.last_error ?? "");
  if (ruleOf(job)) return "rule";
  if (/try again later|too many/i.test(n)) return "not a check";
  if (/invisible human check|ran its own human check/i.test(n)) return "unproven";
  if (/human check: [a-z]|human check \([^)]*seen\)|answered with a captcha challenge|frame on an otherwise empty page|prove it is a person before it shows the application|after the email step the portal asks|asked for a human check|This portal asks/i.test(n)) return "seen";
  return "none";
}

/** Whether a captcha row is evidence of a check on an opened posting (seen or unproven), never a rule's own set-out. Pure. */
export const isSighting = (job) => ["seen", "unproven"].includes(sightingKind(job));
/**
 * Whether a captcha row is a challenge seen on an opened posting: what the
 * employer-wide rules count (apply.mjs). An unproven one (a check's field
 * present, the cause not shown) may be this program's own defect, as the
 * door-email-step fix found: it is not evidence enough to set an employer
 * out. Pure.
 */
export const isSeen = (job) => sightingKind(job) === "seen";

/**
 * Per employer (lower-cased name), the captcha rows on record split by what
 * they are: { all, sightings, seen }. rows: { company, help_reason,
 * last_error }. Pure.
 */
export function employerChecks(rows) {
  const out = new Map();
  for (const r of rows ?? []) {
    const k = String(r?.company ?? "").toLowerCase().trim();
    if (!k) continue;
    const e = out.get(k) ?? { all: 0, sightings: 0, seen: 0 };
    e.all++;
    if (isSighting(r)) e.sightings++;
    if (sightingKind(r) === "seen") e.seen++;
    out.set(k, e);
  }
  return out;
}

/**
 * Whether a rule holds this posting now, or would hold it the moment it is
 * queued (for the answer audit: answering its questions alone would not
 * send it). ctx: { checks14 (employerChecks over 14 days), checks3 (over 3
 * days), sentToday (Map company -> n), systemRule ({ smartrecruiters:
 * "set out" | "probe" | "open" }), handoff (Set of systems), held (Set of
 * systems), sightingsOnly (true: the employer rules count sightings only, as
 * fixed) }. Returns the rule's name, or null. Pure.
 */
export function ruleHeld(job, ctx = {}) {
  const own = ruleOf(job);
  if (own) return own;
  const ats = String(job?.ats ?? "").toLowerCase();
  const co = String(job?.company ?? "").toLowerCase().trim();
  if (job?.reoffered_for) return null;
  if (ctx.handoff?.has(ats)) return "handed over at Submit";
  if (ctx.held?.has(ats)) return "system held by name";
  if (ats === "smartrecruiters" && ctx.systemRule?.smartrecruiters === "set out") return "system-wide";
  // As apply.mjs counts on this branch: challenges seen on opened postings (sightingsOnly), or every captcha row (main before it).
  const count = (m) => { const e = m?.get(co); return e ? (ctx.sightingsOnly ? e.seen : e.all) : 0; };
  if (count(ctx.checks14) >= 2) return "employer-wide";
  if (count(ctx.checks3) >= 3 && !((ctx.sentToday?.get(co) ?? 0) > 0)) return "employer resting at the claim";
  return null;
}

/**
 * The owner's five classes, for one posting a rule set out: (a) a check
 * seen on this very posting; (b) an explicit system-wide restriction, with
 * the evidence it rests on; (c) a failure elsewhere generalised to this
 * posting without enough evidence; (d) not a human check at all (a page
 * misread); (e) a supported route around the rule. ctx: { checks14 (an
 * employerChecks map), systemEvidence ({ smartrecruiters: { seen, latestDays } }) }.
 * Returns { cls, why }. Pure.
 */
export function auditClass(job, ctx = {}) {
  const kind = sightingKind(job);
  if (kind === "seen") return { cls: "a", why: "a challenge was seen on this posting" };
  if (kind === "unproven") return { cls: "d", why: "an invisible check's field present and the step refused, the cause not shown: possibly not a check" };
  if (kind === "not a check") return { cls: "d", why: "the portal's 'try again later', not a human check" };
  const rule = ruleOf(job);
  const co = String(job?.company ?? "").toLowerCase().trim();
  if (rule === "employer-wide") {
    const e = ctx.checks14?.get(co) ?? { all: 0, sightings: 0, seen: 0 };
    if (e.seen >= 2) return { cls: "b", why: `the employer's portal showed a challenge on ${e.seen} opened postings in two weeks` };
    if (e.sightings >= 2) return { cls: "c", why: `rests on ${e.sightings} unproven checks, none seen` };
    return { cls: "c", why: `rests on ${e.sightings} sighting(s) of its own; the rest of the ${e.all} on record are the rule's own set-outs` };
  }
  if (rule === "system-wide" || rule === "system-wide probe hold") {
    const ev = ctx.systemEvidence?.smartrecruiters;
    if (ev && ev.seen > 0 && ev.latestDays != null && ev.latestDays <= 7) return { cls: "b", why: `SmartRecruiters showed a challenge on ${ev.seen} opened posting(s), the latest ${ev.latestDays} day(s) ago (expires after 7 days; then one is opened as a probe)` };
    return { cls: "c", why: "the system-wide rule's evidence is older than a week or not on record" };
  }
  if (rule === "handed over at Submit") return { cls: "b", why: "the system is named in HANDOFF_SYSTEMS (its Submit meets a check): the owner's setting" };
  return { cls: "c", why: "set out with no evidence on record" };
}

/**
 * Of the postings the employer-wide rule set out unopened, those to offer
 * again once: their employer has fewer than two challenges seen on opened
 * postings in the window (seen: Map of trimmed company name -> count, as
 * apply.mjs counts it), never one offered for this before, and never one
 * the guards say may have been sent (sentPerhaps, mayOfferAgain from
 * submitgate.mjs, passed in). Pure.
 */
export function ruleEvidenceOffers(rows, seen, { key = "rule-evidence", sentPerhaps = () => false, mayOfferAgain = () => true, reofferColumn = true } = {}) {
  return (rows ?? [])
    .filter((r) => ruleOf(r) === "employer-wide" && !r.applied_at && !r.confirm_state && !r.submitted_at)
    .filter((r) => (seen?.get(String(r.company ?? "").trim()) ?? 0) < 2)
    .filter((r) => !sentPerhaps(r) && mayOfferAgain(r) && (!reofferColumn || r.reoffered_for !== key))
    .map((r) => r.id);
}
