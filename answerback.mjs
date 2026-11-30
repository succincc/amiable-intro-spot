/**
 * Postings parked on questions the answer path now answers, back to the
 * queue: once a round, by the lane that leads it (apply.mjs).
 *
 * A posting parked "incomplete" waits on the questions its note names. When
 * the record comes to settle every one of them (answerpath.mjs: a
 * deduction from the person's work history, a statement they answered in
 * the review, what knowledge.mjs reads), nothing else has to happen for it
 * to go: it is put back in the queue with the same guards as every other
 * offer (apply.mjs requeueStaleParked, the review's own reconsider in the
 * database): never one whose Submit was or may have been pressed, sent,
 * receipted, held as uncertain, or marked as stopping the same way twice,
 * and only while it is still parked as it was read.
 *
 * Counts only in the log; never a question, an answer or an employer.
 */
import "./quiet.mjs";
import { answerableNow, statementsWithTimes, BACK_KEY } from "./answerpath.mjs";
import { allRows } from "./pages.mjs";

/**
 * { db, profile, roles, answers, search, marks, submitColumn, reofferColumn, model,
 * sentPerhaps, mayOfferAgain, used, dryRun }. Returns how many went back.
 */
export async function answerableBack(o) {
  const { db } = o;
  if (!db || o.dryRun) return 0;
  const { said, at } = statementsWithTimes(o.marks ?? []);
  const profile = { ...(o.profile ?? {}), statements: { ...said, ...(o.profile?.statements ?? {}) } };
  const select = `id,company,status,help_reason,last_error,applied_at,confirm_state,confirmed_at,send_hold${o.submitColumn ? ",submitted_at" : ""}${o.reofferColumn ? ",reoffered_for" : ""}`;
  const rows = (await allRows(db, `jobs?status=eq.needs_help&help_reason=eq.incomplete&applied_at=is.null&confirm_state=is.null&confirmed_at=is.null&send_hold=is.null${o.submitColumn ? "&submitted_at=is.null" : ""}&select=${select}&order=score.desc.nullslast`, 2000).catch(() => null)) ?? [];
  // The questions whole, as the applier met them, with the form's own lines.
  const waiting = (await allRows(db, "answers?or=(answer.is.null,answer.eq.)&select=q_key,question,options", 4000).catch(() => [])) ?? [];
  const ctx = { profile, roles: o.roles ?? [], answers: o.answers ?? [], waiting, search: o.search ?? null, at, model: Boolean(o.model), reoffer: Boolean(o.reofferColumn) };
  const back = rows
    .filter((r) => !(o.sentPerhaps?.(r) ?? false) && (o.mayOfferAgain?.(r) ?? true))
    .filter((r) => { try { return answerableNow(r, ctx); } catch { return false; } });
  let moved = 0;
  for (let i = 0; i < back.length; i += 50) {
    const ids = back.slice(i, i + 50).map((r) => r.id);
    // Read again by the update itself: still parked as it was read, nothing pressed, sent, receipted or held since.
    const ok = await db(`jobs?id=in.(${ids.join(",")})&status=eq.needs_help&help_reason=eq.incomplete&applied_at=is.null&confirm_state=is.null&confirmed_at=is.null&send_hold=is.null${o.submitColumn ? "&submitted_at=is.null" : ""}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ status: "queued", help_reason: null, attempts: 0, updated_at: new Date().toISOString(), ...(o.reofferColumn ? { reoffered_for: BACK_KEY, reoffered_at: new Date().toISOString() } : {}) }),
    }).then(() => true).catch(() => false);
    if (!ok) break;
    moved += ids.length;
  }
  console.log(`answer path: ${rows.length} posting(s) parked on questions looked at; every question now answered on the record for ${back.length}; put back in the queue: ${moved}`);
  if (moved) o.used?.("parked postings put back: every question now answered on the record", moved);
  return moved;
}
