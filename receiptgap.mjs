// How many applications ApplyNow sent the employer confirmed, by hiring
// system, and why the rest are unconfirmed: the employer sent no receipt, or
// one is on file that was never put with its application.
//
//   node forusers.mjs receiptgap.mjs        (RECEIPTGAP_DAYS, default 90)
//
// Per person, for applications ApplyNow sent (reporting.mjs ours), each in
// one of four states, never mixed:
//   confirmed   the employer's word: a receipt or any reply on record
//   evidenced   the hiring system's own confirmation page was seen at the
//               press; nothing from the employer since
//   uncertain   sent, no confirmation seen (held: never sent again)
//   by you      the person sent it themselves (counted apart, not ApplyNow's)
// and, for each one not confirmed, why: a receipt on file matched to no
// application that the matcher now places (matchJob, or receiptmatch.ts's
// placeReceipt), a receipt filed under another application at the same
// employer, a receipt naming the employer that cannot be told apart, an
// employer that sends receipts but none for this one, or nothing at all from
// the employer (it sends none, as far as the mailbox shows).
//
// Mail the reader filed as neither a receipt nor a job's is not stored
// (email.server.ts), so a receipt read as something else cannot be counted
// here; the counts below are of what is on file.
//
// Reads only. Counts only: never an address, a subject or a word of a message.
import "./quiet.mjs";
import { since, share, sentBy, signedIn } from "./reporting.mjs";

const inc = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };
const t = (iso) => { const x = Date.parse(iso ?? ""); return Number.isFinite(x) ? x : NaN; };
const WINDOW = 45 * 60_000;
const ANSWERS = new Set(["confirmation", "rejection", "interview", "offer", "action_needed"]);

/** Which of the four states an application is in. */
export function stateOf(job, linked = []) {
  const who = sentBy(job, null);
  if (who === "person" || who === "found") return "by you";
  if (job.confirm_state === "confirmed" || ["interview", "offer", "rejected"].includes(String(job.status)) || linked.some((m) => ANSWERS.has(String(m.category)))) return "confirmed";
  if (job.help_reason === "unconfirmed" || job.help_reason === "interrupted" || job.send_hold === "uncertain") return "uncertain";
  if (job.status === "applied") return "evidenced";
  return "other";
}

/** The report's lines. Pure, given the engine's matching code (`lib`: matchJob, placeReceipt, joinedName). */
export function receiptGap({ jobs = [], mail = [], days = 90, lib }) {
  const lines = [];
  const name = (c) => lib.joinedName(c);
  const sentT = (j) => (Number.isFinite(t(j.applied_at)) ? t(j.applied_at) : t(j.submitted_at));
  const linkedOf = new Map();
  for (const m of mail) if (m.job_id) (linkedOf.get(m.job_id) ?? linkedOf.set(m.job_id, []).get(m.job_id)).push(m);
  const rows = jobs.map((j) => ({ j, state: stateOf(j, linkedOf.get(j.id) ?? []) }));
  const ourRows = rows.filter((r) => r.state !== "by you");
  const states = {};
  for (const r of rows) inc(states, r.state);
  lines.push(`receipts, ${days} days: applications ${rows.length}; ${JSON.stringify(states)}`);
  if (!ourRows.length) return lines;

  // Receipts on file that are no application's, and where the matchers would put them now.
  const loose = mail.filter((m) => !m.job_id && m.category === "confirmation");
  const sentApps = ourRows.map((r) => ({ id: r.j.id, company: r.j.company, title: r.j.title, ats: r.j.ats, applied_at: r.j.applied_at, submitted_at: r.j.submitted_at, status: r.j.status }));
  const placedTo = new Map(); // job -> how
  const looseWhy = {};
  for (const m of loose) {
    const old = lib.matchJob(m, sentApps);
    if (old) { inc(looseWhy, "the name matcher places it now"); if (!placedTo.has(old)) placedTo.set(old, "the name matcher, now"); continue; }
    const p = lib.placeReceipt(m, sentApps);
    if (p) { inc(looseWhy, `placed by ${p.how}`); if (!placedTo.has(p.id)) placedTo.set(p.id, p.how); continue; }
    const hay = `${m.subject ?? ""} ${m.body ?? m.snippet ?? ""}`.toLowerCase().replace(/[^a-z0-9]+/g, "");
    const arrived = t(m.received_at);
    const named = sentApps.filter((a) => { const n = name(a.company); return n.length >= 4 && hay.includes(n); });
    const timed = sentApps.filter((a) => { const d = arrived - sentT(a); return d >= -120_000 && d <= WINDOW; });
    if (named.length) inc(looseWhy, "names an employer applied to, more than one application fits");
    else if (timed.length > 1) inc(looseWhy, "names nobody; several applications sent within 45 minutes before it");
    else if (timed.length === 1) inc(looseWhy, "names nobody; one application sent within 45 minutes, through another hiring system");
    else inc(looseWhy, "names no employer applied to, and none sent within 45 minutes (not ours, or the person's own)");
  }
  lines.push(`  receipts on file matched to no application: ${loose.length} ${JSON.stringify(looseWhy)}`);

  // Each employer: does it send receipts at all?
  const byFirm = new Map();
  for (const r of ourRows) { const k = name(r.j.company) || `id ${r.j.id}`; (byFirm.get(k) ?? byFirm.set(k, []).get(k)).push(r); }
  const receiptsOf = (r) => (linkedOf.get(r.j.id) ?? []).filter((m) => m.category === "confirmation");
  const firmSends = new Map();
  for (const [k, list] of byFirm) firmSends.set(k, list.some((r) => receiptsOf(r).length > 0 || placedTo.has(r.j.id)) || loose.some((m) => k.length >= 4 && `${m.subject ?? ""} ${m.body ?? m.snippet ?? ""}`.toLowerCase().replace(/[^a-z0-9]+/g, "").includes(k)));

  const why = (r) => {
    if (placedTo.has(r.j.id)) return "a receipt on file, matched to no application; the matcher places it now";
    const k = name(r.j.company) || `id ${r.j.id}`;
    const sibs = (byFirm.get(k) ?? []).filter((x) => x !== r);
    const mine = sentT(r.j);
    if (sibs.some((x) => receiptsOf(x).length > 1 || receiptsOf(x).some((m) => { const d = t(m.received_at) - mine; return d >= -120_000 && d <= WINDOW; }))) return "a receipt filed under another application at the same employer";
    if (firmSends.get(k)) return "the employer sends receipts; none on file for this one";
    if (sibs.some((x) => (linkedOf.get(x.j.id) ?? []).length)) return "the employer wrote about another application only, no receipts";
    return "nothing on file from this employer (it sends no receipt, as far as the mailbox shows)";
  };

  const bySys = new Map();
  for (const r of ourRows) { const s = String(r.j.ats || "own site"); (bySys.get(s) ?? bySys.set(s, []).get(s)).push(r); }
  const total = { n: 0, conf: 0, sends: 0, sendsConf: 0, after: 0, sendsAfter: 0 };
  lines.push("  by hiring system (confirmed / at employers that send receipts / after placing the receipts on file):");
  for (const [sys, list] of [...bySys.entries()].sort((a, b) => b[1].length - a[1].length)) {
    const st = {};
    for (const r of list) inc(st, r.state);
    const conf = list.filter((r) => r.state === "confirmed").length;
    const sending = list.filter((r) => firmSends.get(name(r.j.company) || `id ${r.j.id}`));
    const sendingConf = sending.filter((r) => r.state === "confirmed").length;
    const after = list.filter((r) => r.state === "confirmed" || placedTo.has(r.j.id)).length;
    const sendingAfter = sending.filter((r) => r.state === "confirmed" || placedTo.has(r.j.id)).length;
    Object.assign(total, { n: total.n + list.length, conf: total.conf + conf, sends: total.sends + sending.length, sendsConf: total.sendsConf + sendingConf, after: total.after + after, sendsAfter: total.sendsAfter + sendingAfter });
    const whyNot = {};
    for (const r of list) if (r.state !== "confirmed") inc(whyNot, why(r));
    lines.push(`    ${sys}: ${list.length} sent ${JSON.stringify(st)}; confirmed ${share(conf, list.length, 20)}; where the employer sends receipts ${share(sendingConf, sending.length, 20)}; after placing ${share(after, list.length, 20)} (where it sends ${share(sendingAfter, sending.length, 20)})`);
    if (Object.keys(whyNot).length) lines.push(`      not confirmed, why: ${JSON.stringify(whyNot)}`);
  }
  // The employer's other mail: put with its application, or not, and what the name matchers place now (never by the clock).
  {
    const kinds = {};
    for (const m of mail) {
      if (m.category === "confirmation") continue;
      const k = (kinds[m.category] ??= { n: 0, matched: 0, now: 0, byName: 0, ours: 0 });
      k.n++;
      if (m.job_id) { k.matched++; continue; }
      if (lib.matchJob(m, sentApps)) { k.now++; continue; }
      if (lib.placeReceipt(m, sentApps, { byNameOnly: true, withinDays: 60 })) k.byName++;
    }
    const said = Object.entries(kinds).map(([c, k]) => `${c} ${k.n}: with its application ${k.matched}, the name matcher places now ${k.now}, placed by the name written another way ${k.byName}, left ${k.n - k.matched - k.now - k.byName}`);
    lines.push(`  the employer's other mail on file: ${said.length ? said.join("; ") : "none"}`);
  }
  lines.push(`  all systems: confirmed ${share(total.conf, total.n, 20)}; where the employer sends receipts ${share(total.sendsConf, total.sends, 20)} (target 90%); after placing the receipts on file ${share(total.after, total.n, 20)} (where it sends ${share(total.sendsAfter, total.sends, 20)})`);
  return lines;
}

async function main() {
  const days = Math.max(7, Math.min(365, Number(process.env.RECEIPTGAP_DAYS || 90) || 90));
  const { first } = await signedIn();
  const from = since(days);
  const cols = "id,status,company,title,ats,applied_at,confirmed_at,help_reason,apply_mode";
  const jobs = (await first(
    `jobs?select=${cols},submitted_at,confirm_state,send_hold&or=(applied_at.gte.${from},submitted_at.gte.${from})&order=id.asc`,
    `jobs?select=${cols},submitted_at,confirm_state&or=(applied_at.gte.${from},submitted_at.gte.${from})&order=id.asc`,
    `jobs?select=${cols}&applied_at=gte.${from}&order=id.asc`,
  )) ?? [];
  const mail = (await first(`emails?select=message_id,job_id,category,from_addr,subject,snippet,received_at&direction=eq.in&received_at=gte.${from}&category=in.(confirmation,rejection,interview,offer,action_needed)&order=id.asc`)) ?? [];
  // The whole words only of the mail no application holds (the matchers read them; nothing of them is printed).
  const loose = mail.filter((m) => !m.job_id).map((m) => String(m.message_id));
  for (let i = 0; i < loose.length && i < 600; i += 40) {
    const ids = loose.slice(i, i + 40).map((m) => `"${m.replace(/"/g, "")}"`).join(",");
    const got = (await first(`emails?select=message_id,body&message_id=in.(${encodeURIComponent(ids)})&order=id.asc`)) ?? [];
    const bodyOf = new Map(got.map((g) => [String(g.message_id), g.body]));
    for (const m of mail) if (bodyOf.has(String(m.message_id))) m.body = bodyOf.get(String(m.message_id));
  }
  const lib = { ...(await import("./src/lib/classify.server.ts")), ...(await import("./src/lib/receiptmatch.ts")) };
  for (const line of receiptGap({ jobs, mail, days, lib })) console.log(line);
}

if (process.argv[1]?.endsWith("receiptgap.mjs")) main().catch((e) => { console.error(`receiptgap: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
