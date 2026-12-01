// Recruitment mail already received, read again and the statuses it decides
// put right: the reconciler for every class (rejections, interviews, offers),
// with the evidence of each correction recorded.
//
//   node forusers.mjs mailreconcile.mjs            report only (the default)
//   node forusers.mjs mailreconcile.mjs --apply    write what the rules allow
//
// Per person, from their own rows (forusers.mjs signs in as the owner and
// names each person in turn; the database shows that person's rows only):
// every inbound message of the last MAILRECONCILE_DAYS (default 365), read
// again by the reader as it is now, and judged by the one API the live
// reading and the mailbox catch-up also use (src/lib/mailtransition.ts
// decideTransition):
//
//   - rejections and withdrawn jobs: rejectaudit.mjs's plan (placement on
//     firm evidence, the precedence, one move an application), written with
//     --apply through public.mail_reconcile (migration 20261202150000);
//   - interviews and offers an older reader missed (filed as something
//     else, or with no application): a move only with a high-confidence
//     reading, an application named on firm evidence, and the precedence
//     (never an application on file as rejected; never an offer taken back),
//     written with --apply through public.mail_refile (migration
//     20261204150000), which checks all of it again and records the
//     evidence on the move's job_events row;
//   - one status move an application at most (an offer over everything,
//     otherwise the most recent; an interview after a rejection is flagged);
//   - an interview or offer on file that the reader now reads as something
//     else (a receipt, an update, a recruiter's first word): counted, NEVER
//     walked back from here (that takes away an interview the person sees;
//     the owner decides);
//   - everything the evidence does not settle: flagged, by reason, no change.
//
// Without a function on the database it writes nothing of that part and
// says so. A second run plans and writes nothing. Never sends anything,
// never writes to an employer, never marks anything sent, never resubmits.
// Counts only in this log: never an address, a subject or a word of mail.
import "./quiet.mjs";

const inc = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };
const MOVES = new Set(["interview", "offer"]);
const QUIET = new Set(["receipt", "status_update", "recruiter_inquiry", "assessment", "verification_code", "other"]);

/**
 * The whole plan for one person's mail. Pure, given the reading code
 * (`lib`: mailtransition's decideTransition, classifyMessage, oneMoveEach,
 * plus what rejectaudit's planRejections needs) and rejectaudit's plan.
 */
export function planReconcile({ jobs = [], mail = [], events = [], own = "", owner = null, lib, planRejections }) {
  const reject = planRejections({ jobs, mail, events, own, lib, classOf: lib.classOf });
  const byId = new Map(jobs.map((j) => [j.id, j]));
  // The reading now, for every message: history is judged on what each message IS, not on how it was once filed.
  const now = new Map(mail.map((m) => [m.message_id, lib.classifyMessage(m.subject, m.body)]));
  const catOf = (m) => now.get(m.message_id)?.category ?? m.category;
  const threadJobs = new Map();
  for (const m of mail) if (m.thread_id && m.job_id) (threadJobs.get(m.thread_id) ?? threadJobs.set(m.thread_id, []).get(m.thread_id)).push(m);
  const historyOf = new Map();
  for (const m of mail) if (m.job_id) (historyOf.get(m.job_id) ?? historyOf.set(m.job_id, []).get(m.job_id)).push({ category: catOf(m), received_at: m.received_at, message_id: m.message_id });
  const lastAt = (kind) => {
    const out = new Map();
    for (const e of events) if (e.kind === kind && (!out.has(e.job_id) || String(e.at) > String(out.get(e.job_id)))) out.set(e.job_id, e.at);
    return out;
  };
  const interviewAt = lastAt("interview");
  const rejectedAt = lastAt("rejected");

  const decisions = [];
  const flags = {};
  const walkBack = {};
  let isolated = 0;
  for (const m of mail) {
    const reading = now.get(m.message_id);
    // On file as an interview or offer, read now as something that decides nothing: counted only.
    if (MOVES.has(m.category) && m.job_id && QUIET.has(reading.cls) && reading.confidence === "high") inc(walkBack, `${m.category} on file, now ${reading.cls}`);
    if (!MOVES.has(reading.cls)) continue;
    const tj = (threadJobs.get(m.thread_id) ?? []).filter((x) => x.message_id !== m.message_id).map((x) => x.job_id);
    const d = lib.decideTransition({
      mail: m,
      apps: jobs,
      owner,
      own,
      threadJobs: tj,
      reading,
      history: [],
      interviewAt: null,
      rejectedAt: null,
    }, "mailreconcile");
    // The application-specific facts, once the application is known.
    const full = d.job_id
      ? lib.decideTransition({ mail: m, apps: jobs, owner, own, threadJobs: tj, reading, history: (historyOf.get(d.job_id) ?? []).filter((h) => h.message_id !== m.message_id), interviewAt: interviewAt.get(d.job_id) ?? null, rejectedAt: rejectedAt.get(d.job_id) ?? null }, "mailreconcile")
      : d;
    isolated = Math.max(isolated, full.isolated);
    // Only what is not already so on file is a change.
    const filed = m.category === reading.category && m.job_id && m.job_id === full.job_id;
    // apx-rec: an interview already on file under its application, older than that application's
    // rejection, is its history (the interview, then the no), not a question for the person.
    const pastInterview = filed && full.reason === "an interview older than (or undated against) the rejection"
      && Date.parse(m.received_at ?? "") < Date.parse(rejectedAt.get(full.job_id) ?? "");
    if (full.action === "flag" && !pastInterview) inc(flags, full.reason);
    if (full.action === "move" && !filed) decisions.push({ ...full, stored: m.category, had: m.job_id ?? null });
  }

  // Rejection transitions in the same shape, so one move an application is chosen across all classes.
  const rejMoves = reject.transitions.map((t) => ({
    message_id: t.message_id,
    action: "move",
    job_id: t.target,
    from: t.ruling.from,
    to: "rejected",
    reason: t.how,
    evidence: { by: "rejectaudit", message_id: t.message_id, class: t.kind === "position_closed" ? "position_closed" : "rejection", mail_at: t.received_at },
    rejection: t,
  }));
  const { moves, flagged } = lib.oneMoveEach([...decisions, ...rejMoves]);
  for (const f of flagged) inc(flags, f.reason);
  const chosen = new Set(moves.map((x) => x.message_id));
  // A rejection that lost to a newer interview or an offer on the same application is not written.
  const rejectWrites = reject.decisions.filter((d) => (d.write || (d.target && d.ruling?.to === "rejected")) && !(d.ruling?.to === "rejected" && !chosen.has(d.message_id)));
  const refiles = moves.filter((x) => x.to !== "rejected");
  for (const r of reject.decisions) {
    if (r.ruling && r.ruling.to === null && (r.ruling.held === "an offer stands" || r.ruling.held.startsWith("a softer wording"))) inc(flags, r.ruling.held);
    if (!r.target && /several applications/.test(r.how)) inc(flags, "several applications at this employer, the message names none");
  }
  return { reject, moves, refiles, rejectWrites, flags, walkBack, isolated, byId };
}

/**
 * brk-req: everything one --apply must write, so the report straight after it plans nothing.
 * Production run 46723334373 answered 15 writes and the next report still planned 2: an application with two
 * rejections on file as something else. Only the newest moves the status, and the older one was left out of the
 * plan until the status had moved, then planned ("filed") by the NEXT run. Here the plan is carried forward on a
 * copy of the rows as the writes leave them (the message filed, the status moved, the move's event), and planned
 * again, until nothing more is planned (4 rounds at most). The database function still checks every write itself.
 * Pure: `args` are planReconcile's; returns the first plan with `follow` = the later rounds' writes, in order.
 */
export function planSettled(args, rounds = 4) {
  const first = planReconcile(args);
  first.follow = { rejectWrites: [], refiles: [] };
  let plan = first;
  let jobs = args.jobs ?? [], mail = args.mail ?? [], events = args.events ?? [];
  const seen = new Set();
  for (let i = 1; i < rounds; i++) {
    const writes = [...plan.rejectWrites.map((d) => `r:${d.message_id}`), ...plan.refiles.map((d) => `f:${d.message_id}`)];
    if (!writes.length || writes.every((w) => seen.has(w))) break;
    for (const w of writes) seen.add(w);
    const at = new Date().toISOString();
    const to = new Map(plan.moves.map((m) => [m.job_id, m.to]));
    const rej = new Map(plan.rejectWrites.map((d) => [d.message_id, d]));
    const ref = new Map(plan.refiles.map((d) => [d.message_id, d]));
    jobs = jobs.map((j) => (to.has(j.id) ? { ...j, status: to.get(j.id) } : j));
    events = [...events, ...plan.moves.map((m) => ({ job_id: m.job_id, kind: m.to, at }))];
    mail = mail.map((m) => {
      const r = rej.get(m.message_id), f = ref.get(m.message_id);
      if (r) return { ...m, category: "rejection", kind: r.kind, job_id: r.had ?? r.target ?? null };
      if (f) return { ...m, category: f.to, job_id: f.job_id };
      return m;
    });
    plan = planReconcile({ ...args, jobs, mail, events });
    first.follow.rejectWrites.push(...plan.rejectWrites.filter((d) => !seen.has(`r:${d.message_id}`)));
    first.follow.refiles.push(...plan.refiles.filter((d) => !seen.has(`f:${d.message_id}`)));
  }
  return first;
}

/** The plan in counts. */
export function reconcileLines(plan) {
  const lines = [];
  const missed = {};
  for (const d of plan.refiles) inc(missed, `${d.to} filed as ${d.stored}${d.had ? "" : ", no application"}`);
  const trans = {};
  for (const d of plan.moves) inc(trans, `${d.from} -> ${d.to}`);
  const evidence = {};
  for (const d of plan.refiles) inc(evidence, `${d.evidence?.basis ?? "?"}/${d.evidence?.confidence ?? "?"}`);
  lines.push(`  rejections and withdrawn jobs read now: ${plan.reject.decisions.length}; filed before as something else: ${plan.reject.decisions.filter((d) => d.storedCategory !== "rejection").length}; filed with no application: ${plan.reject.decisions.filter((d) => !d.had).length}`);
  lines.push(`  interviews and offers missed before: ${plan.refiles.length} ${JSON.stringify(missed)}`);
  lines.push(`  status changes the rules allow (one an application): ${plan.moves.length} ${JSON.stringify(trans)}`);
  lines.push(`  evidence of interview/offer moves (placement/confidence): ${JSON.stringify(evidence)}`);
  const later = plan.follow ?? { rejectWrites: [], refiles: [] };
  lines.push(`  writes with --apply: mail_reconcile ${plan.rejectWrites.length + later.rejectWrites.length}, mail_refile ${plan.refiles.length + later.refiles.length}`);
  if (later.rejectWrites.length + later.refiles.length) lines.push(`  of those, filed only once the first writes are in (a second message on an application whose status another message moves): ${later.rejectWrites.length + later.refiles.length}`);
  lines.push(`  flagged for the person, no change: ${Object.values(plan.flags).reduce((a, b) => a + b, 0)} ${JSON.stringify(plan.flags)}`);
  lines.push(`  interview/offer on file now read as something else (counted only, never walked back here): ${Object.values(plan.walkBack).reduce((a, b) => a + b, 0)} ${JSON.stringify(plan.walkBack)}`);
  lines.push(`  another person's applications set aside: ${plan.isolated}`);
  return lines;
}

/**
 * apx-rec: the read-back of a writing run (mail.yml audit mailreconcile-apply),
 * from the two logs alone (counts only): what --apply answered for every
 * person, and the report run straight after it. Ready means every planned
 * write was answered and none refused or missing a function, and the report
 * after it plans no status change and no write for anyone.
 */
export function readBack(applyText = "", afterText = "") {
  const planned = [...applyText.matchAll(/writes with --apply: mail_reconcile (\d+), mail_refile (\d+)/g)].reduce((a, m) => a + Number(m[1]) + Number(m[2]), 0);
  const answers = [...applyText.matchAll(/^ {2}applied: (\{.*\})$/gm)].map((m) => { try { return JSON.parse(m[1]); } catch { return { unreadable: 1 }; } });
  const written = {};
  for (const o of answers) for (const [k, n] of Object.entries(o)) inc(written, k, Number(n) || 0);
  const answered = Object.values(written).reduce((a, b) => a + b, 0);
  // A function that answered "held: ..." or "not found" wrote nothing: not a write.
  const refused = Object.entries(written).filter(([k]) => /refused|not on the database|unreadable|held|not found/.test(k)).reduce((a, [, n]) => a + n, 0);
  const peopleApplied = (applyText.match(/^mailreconcile, \d+ days, APPLY:/gm) ?? []).length;
  const peopleAfter = (afterText.match(/^mailreconcile, \d+ days, report only:/gm) ?? []).length;
  const leftMoves = [...afterText.matchAll(/status changes the rules allow \(one an application\): (\d+)/g)].reduce((a, m) => a + Number(m[1]), 0);
  const leftWrites = [...afterText.matchAll(/writes with --apply: mail_reconcile (\d+), mail_refile (\d+)/g)].reduce((a, m) => a + Number(m[1]) + Number(m[2]), 0);
  const otherPerson = [...`${applyText}\n${afterText}`.matchAll(/another person's applications set aside: (\d+)/g)].reduce((a, m) => a + Number(m[1]), 0);
  const ok = peopleApplied > 0 && peopleAfter === peopleApplied && answers.length === peopleApplied && planned === answered && refused === 0 && leftMoves === 0 && leftWrites === 0;
  return { ok, people: peopleApplied, planned, answered, written, refused, leftMoves, leftWrites, otherPerson };
}

/** The reading code, from the engine's own sources. */
export async function libs() {
  return {
    ...(await import("./src/lib/classify.server.ts")),
    ...(await import("./src/lib/mailstatus.ts")),
    ...(await import("./src/lib/mailtransition.ts")),
  };
}

async function main() {
  const apply = process.argv.includes("--apply");
  const days = Math.max(7, Math.min(730, Number(process.env.MAILRECONCILE_DAYS || 365) || 365));
  const { signedIn } = await import("./reporting.mjs");
  const { loadMail, planRejections } = await import("./rejectaudit.mjs");
  const reader = await signedIn();
  const jobs = (await reader.all("jobs?select=id,user_id,company,title,url,status,ats,applied_at,submitted_at&status=in.(applied,interview,offer,rejected,needs_help)&order=id.asc")) ?? [];
  const mail = await loadMail(reader, days);
  const events = (await reader.all("job_events?select=job_id,kind,at&kind=in.(interview,offer,rejected)&order=id.asc")) ?? [];
  const [profile] = (await reader.rows("profile?select=email,user_id&limit=1")) ?? [];
  const lib = await libs();
  const plan = planSettled({ jobs, mail, events, own: profile?.email ?? "", owner: profile?.user_id ?? null, lib, planRejections });
  console.log(`mailreconcile, ${days} days, ${apply ? "APPLY" : "report only"}: applications ${jobs.length}, inbound messages ${mail.length}`);
  for (const l of reconcileLines(plan)) console.log(l);
  if (!apply) return;

  const url = process.env.SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY;
  const sign = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: anon, "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }) });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: anon, "Content-Type": "application/json", Authorization: `Bearer ${(await sign.json()).access_token}`, ...(process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {}) };
  const rpc = (fn, body) => fetch(`${url}/rest/v1/rpc/${fn}`, { method: "POST", headers, body: JSON.stringify(body) });
  const said = {};
  const later = plan.follow ?? { rejectWrites: [], refiles: [] };
  const writeRejection = async (d) => {
    const res = await rpc("mail_reconcile", { p_message_id: d.message_id, p_kind: d.kind, p_job: d.had ? null : d.target, p_rule: `mailreconcile: ${d.why}; ${d.how}` });
    if (res.status === 404) { inc(said, "mail_reconcile not on the database: nothing written"); return false; }
    const out = res.ok ? await res.json().catch(() => null) : null;
    inc(said, `rejection ${res.ok ? String(out?.result ?? "ok") : `refused ${res.status}`}`);
    return true;
  };
  const writeRefile = async (d) => {
    const ev = d.evidence ?? {};
    const res = await rpc("mail_refile", { p_message_id: d.message_id, p_category: d.to, p_job: d.job_id, p_evidence: { class: ev.class, kind: ev.kind, rule: ev.rule, basis: ev.basis, confidence: ev.confidence } });
    if (res.status === 404) { inc(said, "mail_refile not on the database (migration 20261204150000): nothing written"); return false; }
    const out = res.ok ? await res.json().catch(() => null) : null;
    inc(said, `${d.to} ${res.ok ? String(out?.result ?? "ok") : `refused ${res.status}`}`);
    return true;
  };
  // The first round's writes, then the ones that follow from them, each kind stopping where its function is missing.
  // In the order planned: a later write is planned on the rows as the first round leaves them.
  let rejections = true, refiles = true;
  for (const [list, write] of [[plan.rejectWrites, writeRejection], [plan.refiles, writeRefile], [later.rejectWrites, writeRejection], [later.refiles, writeRefile]]) {
    for (const d of list) {
      if (write === writeRejection ? !rejections : !refiles) break;
      if (!(await write(d))) { if (write === writeRejection) rejections = false; else refiles = false; }
    }
  }
  console.log(`  applied: ${JSON.stringify(said)}`);
}

// apx-rec: `node mailreconcile.mjs --readback <apply log> <report log>`: the verdict in counts; exit 1 unless ready.
if (process.argv[1]?.endsWith("mailreconcile.mjs") && process.argv[2] === "--readback") {
  const fs = await import("node:fs");
  const rd = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } };
  const v = readBack(rd(process.argv[3]), rd(process.argv[4]));
  console.log(`mailreconcile read-back: ${v.ok ? "DONE" : "NOT DONE"}; people ${v.people}; writes planned ${v.planned}, answered ${v.answered} ${JSON.stringify(v.written)}, refused ${v.refused}; left after: status changes ${v.leftMoves}, writes ${v.leftWrites}; another person's applications set aside ${v.otherPerson}`);
  process.exit(v.ok ? 0 : 1);
} else if (process.argv[1]?.endsWith("mailreconcile.mjs")) main().catch((e) => { console.error(`mailreconcile: ${String(e?.message ?? e).slice(0, 160)}`); process.exit(1); });
