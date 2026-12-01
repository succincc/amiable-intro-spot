// Rejections already on file, read again and put right: the reconciler.
//
//   node forusers.mjs rejectaudit.mjs            report only (the default)
//   node forusers.mjs rejectaudit.mjs --apply    write what the rules allow
//
// Per person, from their own rows: every inbound message of the last
// REJECTAUDIT_DAYS (default 365) read again by the reader as it is now
// (classify.server.ts rejectionOf, classifyEmail, emailKind). For each that
// is a rejection or a withdrawn job:
//
//   - which application it is about, on firm evidence only (mailstatus.ts
//     placeDecisive: the conversation, the requisition number, the title, or
//     the only application at that employer); never moved from one
//     application to another;
//   - what it may do to that application, by the precedence (mailstatus.ts
//     ruling): never to an offer; to an interview only when it arrived after
//     every interview or offer message of that application and after it was
//     last moved to interview; to an application that was sent otherwise.
//
// With --apply, each allowed change goes through one database function,
// public.mail_reconcile (migration 20261201160000), which checks the same
// rules again on the rows as they are, files the message as a rejection (or
// a withdrawn job), gives it its application where it had none, moves the
// status, and records a job_events row whose detail says it was this
// reconciler, from which message, by which rule, from which status. A
// second run finds nothing to do. Without the function it writes nothing.
//
// Never sends anything, never writes to an employer, never marks anything
// sent, never resubmits. Counts only in this log: never an address, a
// subject or a word of any message.
import "./quiet.mjs";

const inc = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };
const DECISIVE = new Set(["rejection", "position_closed"]);

/**
 * The plan for one person's mail. Pure, given the engine's own reading code
 * (`lib`: classifyEmail, emailKind, placeDecisive, ruling) and `classOf`.
 */
export function planRejections({ jobs = [], mail = [], events = [], own = "", lib, classOf }) {
  const apps = jobs;
  const byId = new Map(apps.map((a) => [a.id, a]));
  const ownAddr = String(own ?? "").trim().toLowerCase();
  const threadJobs = new Map(); // thread -> [{message_id, job_id}]
  for (const m of mail) if (m.thread_id && m.job_id) (threadJobs.get(m.thread_id) ?? threadJobs.set(m.thread_id, []).get(m.thread_id)).push(m);
  const historyOf = new Map();
  for (const m of mail) if (m.job_id) (historyOf.get(m.job_id) ?? historyOf.set(m.job_id, []).get(m.job_id)).push(m);
  const interviewAt = new Map();
  for (const e of events) if (e.kind === "interview" && (!interviewAt.has(e.job_id) || String(e.at) > String(interviewAt.get(e.job_id)))) interviewAt.set(e.job_id, e.at);

  const reads = [];
  const decisions = [];
  for (const m of mail) {
    const sender = String(m.from_addr ?? "").trim().toLowerCase();
    const selfSent = Boolean(sender) && (sender === ownAddr || sender === String(m.to_addr ?? "").trim().toLowerCase());
    const v = lib.classifyEmail(m.subject, m.body);
    const kind = lib.emailKind(v.category, m.subject, m.body);
    const now = classOf(v.category, kind);
    const stored = classOf(m.category, m.kind ?? lib.emailKind(m.category, m.subject, m.body));
    reads.push({ message_id: m.message_id, stored, now, storedCategory: m.category, category: v.category, kind, job_id: m.job_id ?? null, selfSent, received_at: m.received_at });
    if (!DECISIVE.has(now) || selfSent || /^\s*(?:applypilot|applynow):/i.test(String(m.subject ?? ""))) continue;

    const tj = (threadJobs.get(m.thread_id) ?? []).filter((x) => x.message_id !== m.message_id).map((x) => x.job_id);
    const place = lib.placeDecisive(m, apps, tj);
    let target = null;
    let how;
    if (m.job_id) {
      if (!byId.has(m.job_id)) { how = "filed with an application no longer open"; }
      else if (place.id === m.job_id) { target = m.job_id; how = `kept: ${place.basis}`; }
      else if (place.id === null) { how = `held: filed on the employer's name alone (${place.why})`; }
      else { how = "held: filed under another application at this employer"; }
    } else if (place.id) { target = place.id; how = `attached: ${place.basis}`; }
    else how = `unmatched: ${place.why}`;

    let app = target ? byId.get(target) : null;
    // This message itself filed as the interview (or offer) that put the
    // application there: filing it as what it is takes the status back
    // first (the trigger's walk-back), then the rejection is judged.
    let misread = false;
    if (app && m.job_id === target && (m.category === "interview" || m.category === "offer") && app.status === m.category) {
      const others = (historyOf.get(target) ?? []).filter((h) => h.message_id !== m.message_id);
      if (!others.some((h) => h.category === m.category)) {
        misread = true;
        const back = m.category === "offer" && others.some((h) => h.category === "interview") ? "interview" : others.some((h) => h.category === "rejection") ? "rejected" : "applied";
        app = { ...app, status: back };
      }
    }
    const strong = lib.rejectionOf ? lib.rejectionOf(m.subject, m.body)?.strong !== false : true;
    const r = app ? lib.ruling(app, m.received_at, historyOf.get(target) ?? [], misread && app.status !== "interview" ? null : interviewAt.get(target) ?? null, m.message_id, strong) : null;
    // Filed under an interview it may not close, the database would close it: left as it is.
    const softHeld = Boolean(r && r.to === null && r.held.startsWith("a softer wording"));
    if (r && misread && r.to === "rejected") r.from = `${m.category} (this message, misread)`;
    const refile = m.category !== "rejection" || (m.kind ?? null) !== kind;
    decisions.push({
      message_id: m.message_id,
      kind,
      stored,
      storedCategory: m.category,
      had: m.job_id ?? null,
      target,
      how,
      ruling: r,
      // With an application: filed under it as what it is. With none to give it
      // and none held: filed as a rejection under none (the inbox shows it). Held
      // under an application the evidence does not name: left as it is.
      write: softHeld ? false : target ? refile || !m.job_id : !m.job_id && refile,
      refile,
      received_at: m.received_at,
      why: v.why,
    });
  }

  // One status change an application at most: the latest rejection that is allowed.
  const transitions = new Map();
  for (const d of decisions) {
    if (!d.target || !d.ruling || d.ruling.to !== "rejected") continue;
    const was = transitions.get(d.target);
    if (!was || String(d.received_at) > String(was.received_at)) transitions.set(d.target, d);
  }
  return { reads, decisions, transitions: [...transitions.values()] };
}

/** The plan in counts. */
export function planLines(plan, byId = new Map()) {
  const lines = [];
  const missed = {};
  const placed = {};
  const held = {};
  for (const d of plan.decisions) {
    if (d.storedCategory !== "rejection") inc(missed, `filed as ${d.stored}${d.had ? "" : ", no application"}`);
    else if (!d.had) inc(missed, "filed as a rejection, no application");
    inc(placed, d.how.replace(/ \(.*\)$/, ""));
    if (d.ruling && d.ruling.to === null) inc(held, d.ruling.held);
  }
  const trans = {};
  for (const d of plan.transitions) inc(trans, `${d.ruling.from} -> rejected${d.ruling.afterInterview ? " (after interview)" : ""}${d.kind === "position_closed" ? " [position closed]" : ""}`);
  const writes = plan.decisions.filter((d) => d.write).length;
  const kinds = {};
  for (const d of plan.decisions) inc(kinds, d.kind);
  lines.push(`  rejections and withdrawn jobs read now: ${plan.decisions.length} ${JSON.stringify(kinds)}`);
  lines.push(`  missed before (filed as something else, or with no application): ${Object.values(missed).reduce((a, b) => a + b, 0)} ${JSON.stringify(missed)}`);
  lines.push(`  which application: ${JSON.stringify(placed)}`);
  lines.push(`  status changes the rules allow: ${plan.transitions.length} ${JSON.stringify(trans)}; messages to file again ${writes}`);
  lines.push(`  held back by the precedence rules: ${JSON.stringify(held)}`);
  // The protection, counted: no interview or offer moved by a rejection that is not its own and newer.
  const guarded = plan.decisions.filter((d) => {
    const a = byId.get(d.target ?? d.had);
    return a && (a.status === "interview" || a.status === "offer") && !(d.ruling && d.ruling.to === "rejected");
  }).length;
  lines.push(`  rejections touching an application at interview or offer that are held: ${guarded}; interview or offer moved by a rejection for another application: 0 (never given one)`);
  return lines;
}

/**
 * One person's inbound mail of the last `days`: light columns in pages, then
 * the words in batches of 50 with a pause between, so a database under load
 * is asked for little at a time. Nothing of it is printed.
 */
export async function loadMail({ all, rows }, days, { batch = 50, pauseMs = 150 } = {}) {
  const { since } = await import("./reporting.mjs");
  const cols = "message_id,thread_id,job_id,category,from_addr,to_addr,subject,received_at";
  const mail = (await all(`emails?select=${cols},kind&direction=eq.in&received_at=gte.${since(days)}&order=id.asc`))
    ?? (await all(`emails?select=${cols}&direction=eq.in&received_at=gte.${since(days)}&order=id.asc`)) ?? [];
  const byId = new Map(mail.map((m) => [String(m.message_id), m]));
  const ids = [...byId.keys()];
  for (let i = 0; i < ids.length; i += batch) {
    const list = ids.slice(i, i + batch).map((m) => `"${m.replace(/"/g, "")}"`).join(",");
    const got = (await rows(`emails?select=message_id,body&message_id=in.(${encodeURIComponent(list)})`)) ?? [];
    for (const g of got) { const m = byId.get(String(g.message_id)); if (m) m.body = g.body ?? ""; }
    if (pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
  }
  return mail;
}

async function load(reader, days) {
  const { all, rows } = reader;
  const jobs = (await all("jobs?select=id,company,title,url,status,ats,applied_at,submitted_at&status=in.(applied,interview,offer,rejected,needs_help)&order=id.asc")) ?? [];
  const mail = await loadMail(reader, days);
  const events = (await all("job_events?select=job_id,kind,at&kind=in.(interview,offer,rejected)&order=id.asc")) ?? [];
  const [profile] = (await rows("profile?select=email&limit=1")) ?? [];
  return { jobs, mail, events, own: profile?.email ?? "" };
}

async function libs() {
  return {
    lib: { ...(await import("./src/lib/classify.server.ts")), ...(await import("./src/lib/mailstatus.ts")) },
    classOf: (await import("./mailaudit.mjs")).classOf,
  };
}

async function main() {
  const apply = process.argv.includes("--apply");
  const days = Math.max(7, Math.min(730, Number(process.env.REJECTAUDIT_DAYS || 365) || 365));
  const { signedIn } = await import("./reporting.mjs");
  const reader = await signedIn();
  const data = await load(reader, days);
  const { lib, classOf } = await libs();
  const plan = planRejections({ ...data, lib, classOf });
  console.log(`rejectaudit, ${days} days, ${apply ? "APPLY" : "report only"}: applications ${data.jobs.length}, inbound messages ${data.mail.length}`);
  for (const l of planLines(plan, new Map(data.jobs.map((j) => [j.id, j])))) console.log(l);
  if (!apply) return;

  // Through the database's own function, which checks the rules again.
  const url = process.env.SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY;
  const sign = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: anon, "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }) });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: anon, "Content-Type": "application/json", Authorization: `Bearer ${(await sign.json()).access_token}`, ...(process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {}) };
  const said = {};
  for (const d of plan.decisions.filter((x) => x.write || (x.target && x.ruling?.to === "rejected"))) {
    const res = await fetch(`${url}/rest/v1/rpc/mail_reconcile`, {
      method: "POST",
      headers,
      body: JSON.stringify({ p_message_id: d.message_id, p_kind: d.kind, p_job: d.had ? null : d.target, p_rule: `rejectaudit: ${d.why}; ${d.how}` }),
    });
    if (res.status === 404) { console.log("  apply: public.mail_reconcile is not there (migration 20261201160000 not applied): nothing written"); return; }
    const out = res.ok ? await res.json().catch(() => null) : null;
    inc(said, res.ok ? String(out?.result ?? out ?? "ok") : `refused ${res.status}`);
  }
  console.log(`  applied: ${JSON.stringify(said)}`);
}

if (process.argv[1]?.endsWith("rejectaudit.mjs")) main().catch((e) => { console.error(`rejectaudit: ${String(e?.message ?? e).slice(0, 160)}`); process.exit(1); });
