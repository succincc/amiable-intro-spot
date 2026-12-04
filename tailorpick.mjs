// The tailored page never shows less than the person's own (beta acceptance, the real-postings benchmark of 4 Dec 2026:
// on 150 of the owner's postings the in-house page showed fewer essential qualifications than the original on 5, and
// scored lower on 13). Of the tailored candidates, in the order the applier prefers them, the first that shows at least
// every essential and preferred qualification the original shows; none, and the original is sent. Pure.
import { qualificationCoverage, analyzePosting } from "./resumerecord.mjs";
import { requirementReport } from "./quality.mjs";
import { alignment } from "./resumecraft.mjs";

/** A measure that cannot be taken on this text is no reason to refuse it. */
const safe = (f) => { try { const v = f(); return Number.isFinite(v) ? v : null; } catch { return null; } };

/** Whether `candidate` shows at least what `base` shows of the posting's essential and preferred qualifications. */
export function keepsCoverage(candidate, base, record, job) {
  if (!candidate) return false;
  if (!base) return true;
  const a = analyzePosting(job);
  const c = qualificationCoverage(candidate, a, record);
  const b = qualificationCoverage(base, a, record);
  if (!(c.essential.shown >= b.essential.shown && c.preferred.shown >= b.preferred.shown)) return false;
  // Nor fewer of the qualifications the posting names, nor a lower alignment with it (tailorbench 47440864922: 10 of 150).
  const named = (t) => safe(() => requirementReport(t, job?.description ?? "", job?.company ?? "").named.covered);
  const [cn, bn] = [named(candidate), named(base)];
  if (cn !== null && bn !== null && cn < bn) return false;
  const al = (t) => safe(() => alignment(t, record, job).score);
  const [ca, ba] = [al(candidate), al(base)];
  if (ca !== null && ba !== null && ca < ba) return false;
  return true;
}

/** The first candidate (each { text, … } or null) that loses nothing against `base`, or null. */
export function pickTailored(candidates, base, record, job) {
  for (const c of candidates) if (c?.text && keepsCoverage(c.text, base, record, job)) return c;
  return null;
}
