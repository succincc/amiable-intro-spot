/**
 * The question backlog, cleaned (fc-int2, 1 Dec 2026): every stored question
 * of one approved member, read again with the form intelligence
 * (formintel.mjs) and the Resolve All pass (resolveall.mjs), in counts.
 *
 *   node forusers.mjs questionclean.mjs           report only (reads)
 *   node forusers.mjs questionclean.mjs --apply   the same, then acts (idempotent)
 *
 * What it reads: the parked postings (needs_help / incomplete, never applied)
 * and their stop notes, and the waiting answers (no answer yet). For each
 * item it says one of:
 *
 *   unnecessary        not part of the application (a site's search bar, a
 *                      newsletter or job-alert box, a cookie banner,
 *                      navigation): never a question
 *   misclassified      a box's machine names in the label ("middle name
 *                      middlename middlename", "acceptTermsAndAgreements"),
 *                      the same question in another writing, or a question
 *                      cut short whose whole wording is stored elsewhere
 *   answerable         settled by the record, a confirmed fact, a standing
 *                      answer, a deduction, the posting's own discovery
 *                      source, an in-house written answer (no model, $0)
 *   required input     only the person can answer it (one item per meaning)
 *
 * With --apply, and only then: a waiting answer that is unnecessary, or a
 * second writing of one already waiting, is deleted (never a row with an
 * answer, never the person's); a waiting answer the pass settles is filled
 * with who settled it (provenance "rule", or "assumed" for a written one)
 * where the database says who; an open question written afresh on every
 * application is taken off the page (the applier writes it per posting, as
 * apply.mjs refreshAnswers does); then the Resolve All pass releases every
 * parked posting each of whose questions is settled, with every guard of
 * the release (never pressed, held, applied, receipted or confirmed), and
 * keeps its record. A second --apply finds nothing more to do.
 *
 * Released is not sent: the rounds send released postings within the day's
 * cap, STOP and the radius; "sent since an earlier release" is counted apart.
 * Counts only; no question, answer, employer or name is printed.
 */
import "./quiet.mjs";
import { cleanLabel, notApplicationField } from "./formintel.mjs";
import { questionKey } from "./normalize.mjs";
import { allRows } from "./pages.mjs";
import { BACK_KEY } from "./answerpath.mjs";

const flat = (t) => String(t ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The stop items as written in a parked posting's note, before any reading (the raw list the Questions page was built from). */
export function rawStops(note) {
  const whole = String(note ?? "").replace(/\s*\[the same again after a retry[^\]]*\]\s*$/i, "");
  const m = whole.match(/(?:stopped before clicking|refused to move past this screen over|stopped on):\s*(.*)$/is);
  if (!m) return [];
  const parts = String(m[1] ?? "").split(";").map((s) => s.trim()).filter(Boolean);
  return parts.map((raw, i) => {
    const bare = raw.replace(/ \[[^\][]*\]?$/, "");
    const item = bare.replace(/^error-\s*/i, "").replace(/\s+the field .+ is required\b.*$/i, "").trim();
    const cut = [59, 60, 69, 70].includes(bare.length) || (i === parts.length - 1 && whole.length >= 299);
    return { item, cut };
  }).filter((s) => s.item);
}

/**
 * One stored question, classified: "unnecessary", "misclassified" (with
 * `why`: label, duplicate, cut), or null (a question as it stands). `seen`
 * holds the keys already met; `whole` the stored wordings (for a cut one).
 * Pure.
 */
export function classify(text, { seen = new Set(), whole = [], cut = false } = {}) {
  const raw = String(text ?? "").trim();
  if (!raw) return { kind: "unnecessary", why: "empty", key: "" };
  if (notApplicationField(raw)) return { kind: "unnecessary", why: "not the application's", key: "" };
  const clean = cleanLabel(raw);
  if (!clean || notApplicationField(clean)) return { kind: "unnecessary", why: "not the application's", key: "" };
  let key = questionKey(clean);
  let fullFrom = null;
  if (cut || clean.length >= 59) {
    const stem = key.replace(/ ?\S*$/, "");
    const full = stem.length >= 30 ? whole.map((w) => questionKey(cleanLabel(w))).filter((w) => w !== key && w.startsWith(`${stem} `)) : [];
    if (new Set(full).size === 1) { fullFrom = full[0]; key = full[0]; }
  }
  if (seen.has(key)) return { kind: "misclassified", why: "duplicate", key };
  seen.add(key);
  if (fullFrom) return { kind: "misclassified", why: "cut", key };
  if (flat(clean) !== flat(raw)) return { kind: "misclassified", why: "label", key };
  return { kind: null, why: null, key };
}

const bump = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };
const list = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("; ") || "none";

/** The report (and, with apply, the work) for one member's own rows. `db` as resolveall.mjs's. */
export async function clean(db, { apply = false, log = console.log } = {}) {
  const ra = await import("./resolveall.mjs");
  const rec = await ra.readRecord(db, {});
  if (!rec) { log("question clean: no profile yet"); return null; }
  await ra.loadProse();
  const known = await db("answers?select=provenance&limit=1").then(() => true, () => false);
  const waitingRows = (await allRows(db, `answers?confirmed=eq.false&select=id,question,options,answer${known ? ",provenance" : ""}&order=id.asc`, 20000).catch(() => [])) ?? [];
  const waiting = waitingRows.filter((r) => !String(r.answer ?? "").trim() && r.provenance !== "person" && !/^about you:/i.test(String(r.question ?? "")));
  const whole = [...rec.every.map((a) => a.question ?? ""), ...rec.jobs.flatMap((j) => rawStops(j.last_error).filter((s) => !s.cut).map((s) => s.item))];

  // 1. The parked postings' stop items, as the Questions page read them before (one per meaning across postings).
  const seenStops = new Set();
  const stopKinds = {};
  const stopWhy = {};
  let stopItems = 0;
  for (const j of rec.jobs) for (const s of rawStops(j.last_error)) {
    stopItems++;
    const c = classify(s.item, { seen: seenStops, whole, cut: s.cut });
    if (c.why === "duplicate") continue; // the same item on another posting: counted once
    bump(stopKinds, c.kind ?? "question");
    if (c.why) bump(stopWhy, c.why);
  }

  // 2. The waiting answers.
  const seen = new Set();
  const out = { unnecessary: [], duplicate: [], label: 0, cut: 0, answerable: [], written: [], required: 0 };
  for (const row of waiting) {
    const options = Array.isArray(row.options) ? row.options.map(String).filter(Boolean) : [];
    const c = classify(row.question, { seen, whole });
    if (c.kind === "unnecessary") { out.unnecessary.push(row.id); continue; }
    if (c.why === "duplicate") { out.duplicate.push(row.id); continue; }
    if (c.why === "label") out.label++;
    if (c.why === "cut") out.cut++;
    let r = null;
    try { r = ra.resolveQuestion(row.question, options, { ...rec.ctx, posting: null }); } catch { r = null; }
    if (r && r.source !== "person" && String(r.answer ?? "").trim() && r.verified !== false) {
      if (r.source === "generated" && !options.length) out.written.push(row.id);
      else out.answerable.push({ id: row.id, answer: String(r.answer).trim(), assumed: r.source === "generated" });
    } else out.required++;
  }

  // 3. The parked postings through the pass, without writing.
  const dry = await ra.resolvePass({ db, record: rec, dryRun: true });
  const sentSince = rec.columns?.reoffered_for ? ((await allRows(db, `jobs?reoffered_for=eq.${encodeURIComponent(BACK_KEY)}&applied_at=not.is.null&select=id`, 20000).catch(() => [])) ?? []).length : null;

  log(`question clean: parked postings ${rec.jobs.length}; stop items ${stopItems}, distinct ${Object.values(stopKinds).reduce((a, b) => a + b, 0)}: ${list(stopKinds)} (misclassified as: ${list(stopWhy)})`);
  log(`question clean: waiting answers ${waiting.length}: unnecessary ${out.unnecessary.length}; misclassified ${out.duplicate.length + out.label + out.cut} (duplicate ${out.duplicate.length}, machine names in the label ${out.label}, cut short with the whole wording stored ${out.cut}); automatically answerable ${out.answerable.length + out.written.length} (from the record, facts, standing answers, deductions ${out.answerable.length}; written in-house each time, no model ${out.written.length}); genuinely required input ${out.required}`);
  log(`question clean: the pass over the parked postings: questions ${dry.items}, settled ${dry.resolved}; releasable ${dry.releasable} of ${dry.postings}; items left for the person, one per meaning, ${dry.remaining.length}`);
  log(`question clean: released earlier by Resolve All and sent since ${sentSince === null ? "not known (no reoffered_for column)" : sentSince}`);
  if (!apply) { log("question clean: report only (--apply to act)"); return { stopKinds, stopWhy, out, dry, sentSince }; }

  let deleted = 0, filled = 0;
  const del = [...out.unnecessary, ...out.duplicate, ...out.written];
  for (let i = 0; i < del.length; i += 50) {
    const ids = del.slice(i, i + 50);
    const ok = await db(`answers?id=in.(${ids.join(",")})&confirmed=eq.false&${known ? "and=(or(answer.is.null,answer.eq.),or(provenance.is.null,provenance.neq.person))" : "or=(answer.is.null,answer.eq.)"}`, { method: "DELETE", headers: { Prefer: "return=minimal" } }).then(() => true, () => false);
    if (!ok) break;
    deleted += ids.length;
  }
  for (const a of out.answerable) {
    const ok = await db(`answers?id=eq.${a.id}&confirmed=eq.false&${known ? "and=(or(answer.is.null,answer.eq.),or(provenance.is.null,provenance.neq.person))" : "or=(answer.is.null,answer.eq.)"}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ answer: a.answer, confirmed: true, ...(a.assumed ? { generated: true } : {}), ...(known ? { provenance: a.assumed ? "assumed" : "rule" } : {}) }),
    }).then(() => true, () => false);
    if (ok) filled++;
  }
  // The human-check rules as the Resolve All pass reads them (ruleheld.mjs, where present): a posting they would hold once queued stays.
  const rules = await ra.ruleHeldOf(db).catch(() => null);
  const r = await ra.resolvePass({ db, keep: true, source: "button", ruleHeld: rules?.fixed ?? null });
  log(`question clean --apply: waiting answers deleted ${deleted} (unnecessary, duplicate, written each time), filled ${filled}; postings released ${r.released} of ${r.releasable} releasable; items left for the person ${r.remaining.length}`);
  return { stopKinds, stopWhy, out, dry, sentSince, deleted, filled, released: r.released };
}

if (process.env.QUESTIONCLEAN_IMPORT_ONLY !== "1" && /questionclean\.mjs$/.test(process.argv[1] ?? "")) {
  const apply = process.argv.includes("--apply");
  (async () => {
    const ra = await import("./resolveall.mjs");
    const db = await ra.signedIn();
    await clean(db, { apply });
  })().catch((err) => { console.error(`question clean: ${String(err?.message ?? err).slice(0, 120)}`); process.exit(1); });
}
