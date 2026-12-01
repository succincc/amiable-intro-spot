/**
 * srevidence.mjs: the evidence behind each SmartRecruiters posting not sent
 * (apx/ats, 1 Dec 2026). Report only: it changes nothing.
 *
 * On 27 Nov SmartRecruiters' check met four employers out of four and a
 * system-wide rule set out every posting unopened. Since the owner's
 * decision of 1 Dec ("no platform-wide assumption") that rule runs only with
 * SYSTEM_WALLS=1, which no workflow sets: each posting is opened and held
 * only for a challenge drawn on its own page, and an employer rests (its
 * postings stay queued, untouched) after three challenges seen on its
 * opened postings in three days (apply.mjs CHECKED, claimtrace.mjs).
 *
 * Per posting, this says what evidence exists:
 *   "seen on this posting"      a challenge drawn on this posting's own page
 *   "employer resting"          its employer: three or more seen in three days
 *   "seen at its employer"      its employer: one or more seen in fourteen days, not resting
 *   "set out by the system rule" set out unopened by the old system-wide rule (no evidence of its own)
 *   "none"                      nothing seen on it or at its employer
 * and per employer (employer-xxxxx only), the counts. Pure.
 */
import { sightingKind, ruleOf } from "./ruleheld.mjs";

const lc = (v) => String(v ?? "").toLowerCase().trim();
const t = (v) => { const x = Date.parse(v ?? ""); return Number.isFinite(x) ? x : null; };

/**
 * Challenges seen on opened postings, by employer (lower-cased name):
 * { d3, d14 } counts. rows: captcha rows { company, help_reason, last_error, updated_at }. Pure.
 */
export function seenByEmployer(rows, now = Date.now()) {
  const out = new Map();
  for (const r of rows ?? []) {
    if (sightingKind(r) !== "seen") continue;
    const k = lc(r.company);
    const at = t(r.updated_at);
    if (!k || at == null || at < now - 14 * 86_400_000) continue;
    const e = out.get(k) ?? { d3: 0, d14: 0 };
    e.d14++;
    if (at >= now - 3 * 86_400_000) e.d3++;
    out.set(k, e);
  }
  return out;
}

/** One SmartRecruiters posting's evidence class. Pure. */
export function evidenceOf(j, seen) {
  if (sightingKind(j) === "seen") return "seen on this posting";
  const rule = ruleOf(j);
  const e = seen?.get(lc(j?.company)) ?? { d3: 0, d14: 0 };
  if (e.d3 >= 3) return "employer resting";
  if (e.d14 > 0) return "seen at its employer";
  if (rule === "system-wide" || rule === "system-wide probe hold") return "set out by the system rule";
  return "none";
}

/**
 * Counts over SmartRecruiters postings not sent: by evidence class and
 * status, and per employer (tag(name) gives employer-xxxxx). Pure.
 */
export function evidenceReport(postings, captchaRows, { now = Date.now(), tag = (n) => n } = {}) {
  const seen = seenByEmployer(captchaRows, now);
  const byClass = {};
  const byEmployer = new Map();
  for (const j of postings ?? []) {
    if (lc(j?.ats) !== "smartrecruiters" || j?.applied_at || j?.submitted_at) continue;
    const c = evidenceOf(j, seen);
    const k = `${c} / ${j.status}`;
    byClass[k] = (byClass[k] ?? 0) + 1;
    const name = tag(j.company);
    const e = seen.get(lc(j.company)) ?? { d3: 0, d14: 0 };
    const x = byEmployer.get(name) ?? { postings: 0, seen3: e.d3, seen14: e.d14 };
    x.postings++;
    byEmployer.set(name, x);
  }
  const employers = [...byEmployer.entries()].sort((a, b) => b[1].postings - a[1].postings);
  return {
    byClass,
    employers: employers.length,
    employersWithEvidence: employers.filter(([, x]) => x.seen14 > 0).length,
    employersResting: employers.filter(([, x]) => x.seen3 >= 3).length,
    top: employers.slice(0, 15).map(([n, x]) => `${n} ${x.postings}/${x.seen3}/${x.seen14}`),
  };
}
