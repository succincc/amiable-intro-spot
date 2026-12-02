/**
 * priorapply.mjs: the applier's answer to prior employment asked in a wording
 * only priorfamily.mjs reads (closure REL, 2 Dec 2026).
 *
 * fin/aud recognised fourteen more wordings of "have you worked here" and the
 * answer pass withholds them (ZB_FIELD_RELEASE off) because the live applier
 * did not enter them: a posting released on one was parked again, or pressed
 * with the box empty (e2e 46764767219). This is the applier's side: the same
 * reading, settled by the same rule the strict reader is settled by
 * (answerpath.mjs deducePrior), asked as the plain question it stands for.
 *
 * "No" only under the person's confirmed complete-history statement (in the
 * group wording only when the statement was given after that wording was
 * introduced) and only where no name of the employer's, or any short form of
 * it, is on the resume; "Yes" only where the work history names the employer,
 * and never where the question limits the capacity or asks for details after
 * a yes. Anything else stays the person's. The press is gated by the form read
 * back (formverify.mjs) whatever this returns. Pure.
 */
import { priorFamily } from "./priorfamily.mjs";
import { priorEmploymentStrict, deducePrior } from "./answerpath.mjs";

/** The plain question a family wording stands for, as the strict reader reads it. Pure. */
export function plainPrior(fam) {
  return fam?.group ? "Have you ever been employed by this employer or any of its companies?" : "Have you ever been employed by this employer?";
}

/**
 * { answer, why } for a family wording the record settles, else null. `p` carries posting_company, resume_text and
 * statements; `roles` the experience rows; `statementAt` when resume_complete was said. Pure.
 */
export function priorFamilyAnswer(label, p = {}, roles = [], statementAt = null) {
  const company = String(p?.posting_company ?? "").trim();
  if (!company) return null;
  // The strict reader's own wordings go its own way (apply.mjs, answerpath.mjs).
  if (priorEmploymentStrict(label, company)) return null;
  const fam = priorFamily(label, company);
  if (!fam) return null;
  const r = deducePrior(plainPrior(fam), p, roles, statementAt);
  if (!r?.answer) return null;
  if (r.answer === "Yes" && (fam.variant === "capacity" || fam.followUp)) return null;
  return { answer: r.answer, why: `${r.why} (read as: ${plainPrior(fam)})` };
}
