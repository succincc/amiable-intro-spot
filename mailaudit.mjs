// The mail reader, measured: on the labelled fictional corpus, and on each
// person's own stored mail read again by the reader as it is now.
//
//   node mailaudit.mjs corpus [set]           per class, the reader as it is
//                                             against main's (MAILAUDIT_BASE:
//                                             a directory holding main's
//                                             classify.server.ts, maillinks.ts);
//                                             set: tuned (default), heldout,
//                                             heldout2
//   node forusers.mjs mailaudit.mjs           per person, from their own rows
//                                             (MAILAUDIT_DAYS, default 120)
//
// Per person: every inbound message on file read again (classifyEmail,
// emailKind, mailClass) against how it is filed; a table of stored class
// against class now; the rejections missed (filed as something else, or
// filed with no application); the applications whose status the reconciler
// (rejectaudit.mjs) would change, by transition, and the ones it holds back
// by the precedence rules; and the mail matched to no application, by why.
//
// Reads only. Counts only: never an address, a subject, a name or a word of
// any message; the rule labels printed are the reader's own fixed names.
import "./quiet.mjs";

const inc = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };

/** One message's class, from its category and finer kind (classify.server.ts), in the corpus's labels. */
export function classOf(category, kind) {
  switch (String(category ?? "")) {
    case "rejection": return kind === "position_closed" ? "position_closed" : "rejection";
    case "confirmation": return kind === "status_update" ? "status_update" : "receipt";
    case "interview": return kind === "recruiter_inquiry" ? "recruiter_inquiry" : "interview";
    case "offer": return "offer";
    case "action_needed":
      if (kind === "assessment") return "assessment";
      if (kind === "verification_code") return "verification_code";
      if (kind === "acknowledgement") return "receipt";
      if (kind === "status_update") return "status_update";
      return "action_needed";
    default: return kind === "status_update" ? "status_update" : "other";
  }
}

/** The class a reader gives one message (`lib`: classifyEmail, emailKind). */
export function readClass(lib, subject, body) {
  const v = lib.classifyEmail(subject, body);
  return { cls: classOf(v.category, lib.emailKind(v.category, subject, body)), category: v.category, why: v.why };
}

/** Per class: how many, how many read right, and what the rest were read as. */
export function corpusScore(lib, corpus) {
  const per = {};
  let right = 0;
  for (const e of corpus) {
    const got = readClass(lib, e.subject, e.body).cls;
    const p = (per[e.label] ??= { n: 0, right: 0, as: {} });
    p.n++;
    if (got === e.label) { p.right++; right++; } else inc(p.as, got);
  }
  // Precision too: of what was read as each class, how much was that class.
  const said = {};
  for (const e of corpus) { const got = readClass(lib, e.subject, e.body).cls; const s = (said[got] ??= { n: 0, right: 0 }); s.n++; if (got === e.label) s.right++; }
  return { n: corpus.length, right, per, said };
}

const pct = (a, b) => (b ? `${Math.round((1000 * a) / b) / 10}%` : "-");

/** The 95% Wilson score interval of a share (a of b), as [low, high] in 0..1; null for none. */
export function wilson(a, b, z = 1.96) {
  if (!b) return null;
  const p = a / b;
  const d = 1 + (z * z) / b;
  const c = (p + (z * z) / (2 * b)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / b + (z * z) / (4 * b * b))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}
const ci = (a, b) => {
  const w = wilson(a, b);
  return w ? ` [${Math.round(w[0] * 1000) / 10}-${Math.round(w[1] * 1000) / 10}]` : "";
};

export function corpusLines(before, after, labels) {
  const lines = [`corpus: ${after.n} fictional messages; read right before ${before ? pct(before.right, before.n) : "-"}, after ${pct(after.right, after.n)}${ci(after.right, after.n)}`];
  lines.push("  class: n | recall before -> after [95% Wilson] | precision before -> after [95% Wilson] | after, read as instead");
  for (const l of labels) {
    const a = after.per[l] ?? { n: 0, right: 0, as: {} };
    const b = before?.per[l] ?? { n: 0, right: 0 };
    const pa = after.said[l] ?? { n: 0, right: 0 };
    const pb = before?.said[l] ?? { n: 0, right: 0 };
    lines.push(`  ${l}: ${a.n} | ${before ? pct(b.right, b.n) : "-"} -> ${pct(a.right, a.n)}${ci(a.right, a.n)} | ${before ? pct(pb.right, pb.n) : "-"} -> ${pct(pa.right, pa.n)}${ci(pa.right, pa.n)}${Object.keys(a.as).length ? ` | ${JSON.stringify(a.as)}` : ""}`);
  }
  return lines;
}

async function corpusMain() {
  const sets = await import("./loadtest/mail-corpus.mjs");
  const { LABELS } = sets;
  // node mailaudit.mjs corpus [tuned | heldout | heldout2 | heldout3 | heldout4 | heldout5]: the tuned set by default.
  const which = process.argv[3] ?? "tuned";
  const corpus =
    which === "heldout5" ? (await import("./loadtest/mail-corpus5.mjs")).heldOut5Corpus()
    : which === "heldout4" ? (await import("./loadtest/mail-corpus4.mjs")).heldOut4Corpus()
    : which === "heldout3" ? (await import("./loadtest/mail-corpus3.mjs")).heldOut3Corpus()
    : which === "heldout2" ? sets.heldOut2Corpus() : which === "heldout" ? sets.heldOutCorpus() : sets.mailCorpus();
  const after = corpusScore(await import("./src/lib/classify.server.ts"), corpus);
  let before = null;
  const base = process.env.MAILAUDIT_BASE;
  if (base) {
    const { pathToFileURL } = await import("node:url");
    const path = await import("node:path");
    before = corpusScore(await import(pathToFileURL(path.resolve(base, "classify.server.ts")).href), corpus);
  }
  for (const l of corpusLines(before, after, LABELS)) console.log(l);
}

/** The audit's lines for one person, from the reconciler's plan (rejectaudit.mjs planRejections). */
export function auditLines({ plan, jobs = [], mail = [], lib }) {
  const lines = [];
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const withBody = mail.filter((m) => String(m.body ?? "").trim().length > 0).length;
  lines.push(`mail audit: inbound messages on file ${mail.length} (with their words ${withBody}); applications ${jobs.length}`);
  // Stored class against class now.
  const table = {};
  let changed = 0;
  for (const r of plan.reads) {
    if (r.selfSent) continue;
    (table[r.stored] ??= {})[r.now] = (table[r.stored][r.now] ?? 0) + 1;
    if (r.stored !== r.now) changed++;
  }
  lines.push(`  read again: ${plan.reads.filter((r) => !r.selfSent).length}, class changed ${changed}; stored -> now:`);
  for (const [from, to] of Object.entries(table).sort()) lines.push(`    ${from}: ${JSON.stringify(to)}`);
  // Status-moving changes that are not rejections (reported, never written by the reconciler).
  const moves = {};
  for (const r of plan.reads) {
    if (r.selfSent || !r.job_id || r.stored === r.now) continue;
    if (["interview", "offer"].includes(r.storedCategory) && r.category !== r.storedCategory) inc(moves, `${r.storedCategory} on file, now ${r.now}`);
    if (r.storedCategory === "rejection" && r.category !== "rejection") inc(moves, `rejection on file, now ${r.now}`);
  }
  lines.push(`  with an application, a status-moving reading that changes (report only): ${JSON.stringify(moves)}`);
  // A rejection on file the reader no longer calls one, and its application's state.
  {
    const falseNo = plan.reads.filter((r) => r.storedCategory === "rejection" && r.category !== "rejection" && !r.selfSent);
    const st = {};
    for (const r of falseNo) inc(st, r.job_id ? `application ${byId.get(r.job_id)?.status ?? "not open"}` : "no application");
    lines.push(`  filed as a rejection, read now as something else: ${falseNo.length} ${JSON.stringify(st)}`);
  }
  for (const l of lib.planLines(plan, byId)) lines.push(l);
  // Interview and offer mail moves an application too: how firmly is it filed? (Report only; its placement is unchanged.)
  {
    const firm = {};
    for (const r of plan.reads) {
      if (r.selfSent || !r.job_id || !["interview", "offer"].includes(r.category) || !byId.has(r.job_id)) continue;
      const m = mail.find((x) => x.message_id === r.message_id);
      const p = m ? lib.placeDecisive(m, jobs, mail.filter((x) => x.thread_id && x.thread_id === m.thread_id && x.message_id !== m.message_id).map((x) => x.job_id).filter(Boolean)) : null;
      inc(firm, `${r.category}: ${!p ? "not read" : p.id === r.job_id ? `firm (${p.basis})` : p.id ? "the evidence names another application" : p.candidates > 1 ? "on the employer's name alone, several applications there" : "no firm evidence"}`);
    }
    lines.push(`  interview and offer mail with an application, how firmly filed (report only): ${JSON.stringify(firm)}`);
  }
  // Mail no application holds, by why.
  const loose = {};
  for (const r of plan.reads) {
    if (r.job_id || r.now === "other") continue;
    if (r.selfSent) { inc(loose, "the person's own mail"); continue; }
    if (r.now === "recruiter_inquiry") { inc(loose, "a recruiter's first word, about no application"); continue; }
    if (r.now === "verification_code") { inc(loose, "a code or an activation (not about one application)"); continue; }
    const d = plan.decisions.find((x) => x.message_id === r.message_id);
    if (d) { inc(loose, `${r.now}: ${d.how.replace(/^unmatched: /, "").replace(/^attached: .*/, "placed now")}`); continue; }
    const m = mail.find((x) => x.message_id === r.message_id);
    const p = m ? lib.placeDecisive(m, jobs, []) : null;
    inc(loose, `${r.now}: ${p?.id ? "a matcher places it now" : p?.why ?? "not read"}`);
  }
  lines.push(`  matched to no application, by why: ${JSON.stringify(loose)}`);
  // Rejection timing, for the panel's analytics.
  {
    const days = [];
    for (const d of plan.decisions) {
      const a = byId.get(d.target ?? d.had);
      const sent = Date.parse(String(a?.applied_at ?? a?.submitted_at ?? ""));
      const got = Date.parse(String(d.received_at ?? ""));
      if (Number.isFinite(sent) && Number.isFinite(got) && got >= sent) days.push((got - sent) / 86_400_000);
    }
    days.sort((x, y) => x - y);
    const q = (p) => (days.length ? Math.round(days[Math.min(days.length - 1, Math.floor(p * days.length))] * 10) / 10 : null);
    lines.push(`  days from sending to the rejection: ${days.length} timed; median ${q(0.5)}, 90th ${q(0.9)}`);
  }
  return lines;
}

async function auditMain() {
  const { signedIn } = await import("./reporting.mjs");
  const days = Math.max(7, Math.min(730, Number(process.env.MAILAUDIT_DAYS || 120) || 120));
  process.env.REJECTAUDIT_DAYS = String(days);
  const reader = await signedIn();
  const ra = await import("./rejectaudit.mjs");
  const jobs = (await reader.all("jobs?select=id,company,title,url,status,ats,applied_at,submitted_at&status=in.(applied,interview,offer,rejected,needs_help)&order=id.asc")) ?? [];
  const mail = await ra.loadMail(reader, days);
  const events = (await reader.all("job_events?select=job_id,kind,at&kind=in.(interview,offer,rejected)&order=id.asc")) ?? [];
  const [profile] = (await reader.rows("profile?select=email&limit=1")) ?? [];
  const lib = { ...(await import("./src/lib/classify.server.ts")), ...(await import("./src/lib/mailstatus.ts")), planLines: ra.planLines };
  const plan = ra.planRejections({ jobs, mail, events, own: profile?.email ?? "", lib, classOf });
  for (const l of auditLines({ plan, jobs, mail, lib })) console.log(l);
}

/**
 * The notices gate's "missed" (noticecheck.mjs): each message the reader as
 * it is now calls urgent, over an hour old, since the pass began, with no
 * row; and why the build that recorded the rows passed it by. `live` is the
 * published build's own urgent.ts (and the classify.server.ts beside it),
 * where it could be found. Labels and counts only.
 */
export function noticeMissLines({ notices = [], emails = [], own = "", zone = "America/New_York", now = Date.now(), lib, live = null }) {
  const HOUR = 3_600_000;
  const t = (iso) => { const x = Date.parse(iso ?? ""); return Number.isFinite(x) ? x : null; };
  const lines = [];
  const per = new Set(notices.map((n) => String(n.message_id)));
  const firstRow = Math.min(...notices.map((n) => t(n.recorded_at) ?? Infinity));
  if (!Number.isFinite(firstRow)) return ["notices diagnosis: no rows recorded"];
  const from = firstRow - 72 * HOUR;
  let urgentNow = 0;
  const misses = [];
  for (const e of emails) {
    const got = t(e.received_at);
    if (got === null || got < from || now - got < HOUR || e.direction === "out") continue;
    if (!["interview", "offer", "action_needed"].includes(String(e.category))) continue;
    const u = lib.urgentOf(e, zone, new Date(got), own);
    if (!u) continue;
    urgentNow++;
    if (!per.has(String(e.message_id))) misses.push({ e, u });
  }
  lines.push(`notices diagnosis: urgent by the reader now ${urgentNow}; with no row ${misses.length}; rows ${notices.length}; pass began ${new Date(firstRow).toISOString().slice(0, 16)}Z`);
  for (const { e, u } of misses) {
    const got = t(e.received_at);
    const stored = t(e.created_at);
    const nowRead = lib.classifyEmail(e.subject, e.body);
    const liveRead = live ? live.classifyEmail(e.subject, e.body) : null;
    const liveU = live ? live.urgentOf(e, zone, new Date(got), own) : undefined;
    const sameThread = notices.filter((n) => n.thread_id && n.thread_id === e.thread_id).map((n) => `${n.kind}/${n.state}`);
    lines.push(`  miss: now ${u.kind}; on file ${e.category}/${e.kind ?? "-"} (${/^[a-z ,()'-]{1,80}$/i.test(String(e.classify_why ?? "")) ? e.classify_why : "-"}); reader now ${nowRead.category} (${nowRead.why}); recording build ${liveRead ? `${liveRead.category} (${liveRead.why}), its urgentOf ${liveU ? liveU.kind : "nothing"}` : "not found"}; arrived ${got !== null ? Math.round((got - firstRow) / HOUR) : "?"} h from the pass's start, ${got !== null ? Math.round((now - got) / HOUR) : "?"} h ago (past the 72 h a reading judges: ${got !== null && now - got > 72 * HOUR ? "yes, only the daily catch-up records it" : "no, the next reading judges it again"}); stored ${stored !== null && got !== null ? Math.round((stored - got) / 60_000) : "?"} min after arriving; link ${u.link ? "yes" : "no"}; due ${u.dueAt ? "stated" : "none"}; replyable ${lib.isReplyable(e.from_addr) ? "yes" : "no"}; notices in its conversation ${JSON.stringify(sameThread)}`);
  }
  return lines;
}

async function noticesMain() {
  const { signedIn, since } = await import("./reporting.mjs");
  const { all, rows, first } = await signedIn();
  const notices = (await all(`urgent_notices?select=message_id,thread_id,job_id,kind,mode,state,recorded_at&received_at=gte.${since(14)}&order=id.asc`)) ?? [];
  const cols = "message_id,thread_id,job_id,direction,category,confidence,from_addr,subject,body,received_at,classify_why";
  const emails = (await first(`emails?select=${cols},kind,created_at&received_at=gte.${since(18)}&category=in.(interview,offer,action_needed)&order=id.asc`, `emails?select=${cols}&received_at=gte.${since(18)}&category=in.(interview,offer,action_needed)&order=id.asc`)) ?? [];
  const [profile] = (await rows("profile?select=email&limit=1")) ?? [];
  const [sched] = (await rows("scheduling_prefs?select=timezone&limit=1")) ?? [];
  const lib = { ...(await import("./src/lib/classify.server.ts")), ...(await import("./src/lib/urgent.ts")) };
  let live = null;
  if (process.env.MAILAUDIT_LIVE) {
    try {
      const { pathToFileURL } = await import("node:url");
      const path = await import("node:path");
      const at = (f) => pathToFileURL(path.resolve(process.env.MAILAUDIT_LIVE, f)).href;
      live = { ...(await import(at("classify.server.ts"))), ...(await import(at("urgent.ts"))) };
    } catch (e) {
      console.log(`  the published build's reader could not be loaded: ${String(e?.message ?? e).slice(0, 80)}`);
    }
  }
  const own = String(profile?.email ?? "").trim().toLowerCase();
  for (const l of noticeMissLines({ notices, emails, own, zone: String(sched?.timezone ?? "").trim() || "America/New_York", lib, live })) console.log(l);
}

if (process.argv[1]?.endsWith("mailaudit.mjs")) {
  const run = process.argv[2] === "corpus" ? corpusMain : process.argv[2] === "notices" ? noticesMain : auditMain;
  run().catch((e) => { console.error(`mailaudit: ${String(e?.message ?? e).slice(0, 160)}`); process.exit(1); });
}
