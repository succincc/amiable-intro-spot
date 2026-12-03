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
import { answerableNow, statementsWithTimes, wordingOffer, wordingKeyFor, stopsOf, BACK_KEY, WORDING_KEY, WORDING_WHOLE_KEY } from "./answerpath.mjs";
import { wordingRows } from "./wording.mjs";
import { allRows } from "./pages.mjs";
import { greenhouseWholeWordings, readJson, waitingRow } from "./ghwording.mjs";
// fc/answers: the same pass as the "Resolve All" button (resolveall.mjs):
// standing answers the person authorized, an unchosen self-identification
// declined where the form offers it, in-house prose, every answer checked again.
import { resolvePosting, mayRelease, loadProse, consolidate, keepPass, sensitiveFacts, readRecord } from "./resolveall.mjs";
import { RecordReadError, readFailedLine } from "./recordread.mjs";
import { selfIdPrefs } from "./selfid.mjs";
import { loadStored } from "./employerhistory.mjs";

/**
 * { db, profile, rawProfile, roles, answers, search, marks, submitColumn, reofferColumn, model,
 * sentPerhaps, mayOfferAgain, used, dryRun }. Returns how many went back.
 * `rawProfile`: the profile row as stored; with it, every sensitive fact is
 * read only where the person said it (M's provenance.mjs confirmedFact).
 */
export async function answerableBack(o) {
  const { db } = o;
  if (!db || o.dryRun) return 0;
  // asr/rec3 (owner's P0, 3 Dec 2026, item 3): the person's record as the pass and the button read it
  // (resolveall.mjs readRecord), so the round's step, the pass and the button decide from one record. A read that
  // fails puts nothing back (recordread.mjs); `o.record: false` keeps the caller's own record (tests).
  let rec = null;
  if (o.record !== false) {
    try {
      rec = o.record ?? (await readRecord(db, { submitColumn: o.submitColumn !== false, reofferColumn: o.reofferColumn !== false, withJobs: false }));
    } catch (e) {
      if (e instanceof RecordReadError) { console.log(readFailedLine(e.what, "no parked posting is put back this round")); return 0; }
      throw e;
    }
    if (!rec) return 0;
  }
  const base = rec?.ctx ?? null;
  const { said, at } = base ? { said: base.profile?.statements ?? {}, at: base.at ?? {} } : statementsWithTimes(o.marks ?? []);
  const facts = base ? base.facts : o.rawProfile ? sensitiveFacts(o.rawProfile, o.marks ?? [], o.answers ?? []) : null;
  const profile = base ? base.profile : { ...(o.profile ?? {}), ...(facts ?? {}), statements: { ...said, ...(o.profile?.statements ?? {}) } };
  const select = `id,company,title,location,distance_miles,remote,status,help_reason,last_error,applied_at,confirm_state,confirmed_at,send_hold,url,apply_url,ats${o.submitColumn ? ",submitted_at" : ""}${o.reofferColumn ? ",reoffered_for" : ""}`;
  const rows = (await allRows(db, `jobs?status=eq.needs_help&help_reason=eq.incomplete&applied_at=is.null&confirm_state=is.null&confirmed_at=is.null&send_hold=is.null${o.submitColumn ? "&submitted_at=is.null" : ""}&select=${select}&order=score.desc.nullslast`, 2000).catch(() => null)) ?? [];
  // The questions whole, as the applier met them, with the form's own lines.
  const waiting = (await allRows(db, "answers?or=(answer.is.null,answer.eq.)&select=q_key,question,options", 4000).catch(() => [])) ?? [];
  // Every writing of the person's own record a question cut short may be completed from (wording.mjs): wording only.
  const everyRow = (await allRows(db, "answers?select=q_key,question,options", 6000).catch(() => [])) ?? [];
  const wordings = wordingRows({ answers: everyRow, notes: rows.map((r) => r.last_error) }, stopsOf);
  // Questions cut short on Greenhouse: read whole from the system's own
  // public data and recorded as waiting for the person (ghwording.mjs), as
  // the applier records one it reads whole on the page. Wording only.
  if (o.greenhouse !== false) {
    const gh = await greenhouseWholeWordings(rows.filter((r) => !(o.sentPerhaps?.(r) ?? false)), { known: [...waiting, ...wordings], fetchJson: o.fetchJson ?? readJson, limit: Number(o.greenhouseLimit ?? 12) }).catch(() => null);
    let recorded = 0;
    for (const c of gh?.completes ?? []) {
      const row = waitingRow(c);
      if (!row) continue;
      const post = (body) => db("answers", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify([body]) }).then(() => true).catch(() => false);
      const ok = (await post(row)) || (row.options ? await post({ q_key: row.q_key, question: row.question, answer: row.answer, field_type: row.field_type, confirmed: row.confirmed }) : false);
      if (ok) recorded++;
      waiting.push(row);
    }
    if (gh?.eligible) console.log(`answer path: parked on Greenhouse with a question cut short ${gh.eligible}; postings read from the system's public data ${gh.fetched} (unread ${gh.failed}); questions read whole ${gh.completes.length}, recorded ${recorded}`);
    if (recorded) o.used?.("cut-short questions read whole from the hiring system's public data", recorded);
  }
  const ctx = { profile, roles: base ? base.roles : (o.roles ?? []), answers: base ? base.answers : (o.answers ?? []), waiting, wordings, search: base ? base.search : (o.search ?? null), at, model: Boolean(o.model), reoffer: Boolean(o.reofferColumn) };
  await loadProse().catch(() => null);
  // Operation Zero Blockers: the person's previous employers' addresses (employerhistory.mjs; null without the table),
  // so a work-history address box settles in the rounds as in the button's pass.
  const employerAddresses = base ? base.employerAddresses : (o.employerAddresses ?? (await loadStored(db).catch(() => null)));
  const rctx = { ...ctx, model: false, selfid: base ? base.selfid : (o.selfid ?? selfIdPrefs(o.rawProfile ?? o.profile ?? {}, o.marks ?? [])), ruleHeld: o.ruleHeld ?? null, employerAddresses, ...(facts ? { facts } : {}), ...(base ? { intel: base.intel } : {}) };
  const plans = [];
  const back = rows
    .filter((r) => !(o.sentPerhaps?.(r) ?? false) && (o.mayOfferAgain?.(r) ?? true))
    .filter((r) => {
      try {
        const plan = resolvePosting(r, rctx);
        plans.push({ job: r, plan });
        return answerableNow(r, ctx) || (plan.answerable && mayRelease(r, rctx));
      } catch { return false; }
    });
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
  // The round's pass, kept for the panel's Resolve All page (resolve_passes; feature-detected).
  {
    const taken = new Set(back.map((r) => r.id));
    const { items: remaining } = consolidate(plans.filter(({ job }) => !taken.has(job.id)));
    const resolved = plans.reduce((t, { plan }) => t + plan.items.filter((i) => i.source !== "person").length, 0);
    const kept = await keepPass(db, { resolved, released: moved, releasable: back.length, remaining, postings: plans.length, items: plans.reduce((t, { plan }) => t + plan.items.length, 0), byCategory: {}, byClass: {} }, "round").catch(() => false);
    console.log(`resolve all: this round settled ${resolved} question(s); items left for the person ${remaining.length}; kept for the panel ${kept ? "yes" : "no"}`);
  }
  if (moved) o.used?.("parked postings put back: every question now answered on the record", moved);
  // Offered once more only to read whole what the note kept the start of
  // (answerpath.mjs wordingOffer): where nothing else waits on the person,
  // and at most a few a round. The same guards, read again by the update.
  let reread = 0;
  if (o.reofferColumn) {
    const taken = new Set(back.map((r) => r.id));
    const once = rows
      .filter((r) => !taken.has(r.id) && !(o.sentPerhaps?.(r) ?? false) && (o.mayOfferAgain?.(r) ?? true))
      .filter((r) => { try { return wordingOffer(r, ctx); } catch { return false; } })
      .slice(0, Number(o.wordingLimit ?? 8));
    // Each under the key its note calls for (answerpath.mjs wordingKeyFor): a note written before items were
    // named whole takes the second key, and may have spent the first one already.
    for (const key of [WORDING_KEY, WORDING_WHOLE_KEY]) {
      const mine = once.filter((r) => wordingKeyFor(r) === key);
      if (!mine.length) continue;
      const spent = key === WORDING_KEY ? `${BACK_KEY},${WORDING_KEY},${WORDING_WHOLE_KEY}` : `${BACK_KEY},${WORDING_WHOLE_KEY}`;
      const ok = await db(`jobs?id=in.(${mine.map((r) => r.id).join(",")})&status=eq.needs_help&help_reason=eq.incomplete&applied_at=is.null&confirm_state=is.null&confirmed_at=is.null&send_hold=is.null${o.submitColumn ? "&submitted_at=is.null" : ""}&or=(reoffered_for.is.null,reoffered_for.not.in.(${spent}))`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ status: "queued", help_reason: null, attempts: 0, updated_at: new Date().toISOString(), reoffered_for: key, reoffered_at: new Date().toISOString() }),
      }).then(() => true).catch(() => false);
      if (ok) reread += mine.length;
    }
    console.log(`answer path: parked only on questions cut short with no whole writing on record: offered once more to read them whole ${reread}`);
    if (reread) o.used?.("parked postings offered once to read cut-short questions whole", reread);
  }
  return moved + reread;
}
