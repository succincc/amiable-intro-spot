// What is actually happening, per person, in counts: the evidence that a
// deployed change works, kept apart from what was only deployed.
//
//   node forusers.mjs verify.mjs
//
// The mailbox's last reading and its status; mail filed in the last hour
// and day; replies waiting to be drafted (deferred, not failed) and drafts
// marked failed; assessments by status; postings the shared Workday reader
// saved in the last day; portal sign-ins and sessions sealed or not. No
// address, no subject, no employer, no value.
import { signInBody } from "./enginecreds.mjs";
import "./quiet.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};

const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
  body: signInBody(),
});
if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}`, Prefer: "count=exact" };
/** How many rows match, from the count the database gives (no rows read). */
const count = async (path) => {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}${path.includes("?") ? "&" : "?"}limit=1`, { headers: { ...headers, Range: "0-0" } });
  if (!res.ok) return `n/a (${res.status})`;
  return Number(String(res.headers.get("content-range") ?? "").split("/")[1] ?? 0);
};
const rows = async (path) => {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers });
  return res.ok ? res.json() : [];
};
const since = (h) => encodeURIComponent(new Date(Date.now() - h * 3_600_000).toISOString());

const [sync] = await rows("email_sync?id=eq.1&select=last_run_at,last_status,last_error");
const age = sync?.last_run_at ? Math.round((Date.now() - Date.parse(sync.last_run_at)) / 60000) : null;
console.log(`mailbox: last read ${age === null ? "never" : `${age} min ago`}; status "${String(sync?.last_status ?? "none").slice(0, 140)}"; error ${sync?.last_error ? "yes" : "none"}`);
console.log(`mail filed: ${await count(`emails?direction=eq.in&created_at=gte.${since(1)}`)} in the last hour, ${await count(`emails?direction=eq.in&created_at=gte.${since(24)}`)} in the last day`);
console.log(`replies: ${await count("emails?reply_state=eq.draft")} drafted and waiting for the person, ${await count("emails?reply_state=eq.sent")} sent, ${await count("emails?reply_error=eq.no%20draft%20was%20written")} marked "no draft was written"`);
console.log(`  of those marked "no draft", in the last 72 hours (what a limited reset would offer again): ${await count(`emails?reply_error=eq.no%20draft%20was%20written&received_at=gte.${since(72)}`)}`);
{
  const judged = await rows(`emails?reply_error=like.${encodeURIComponent("no reply needed:*")}&select=reply_error&limit=1000`);
  const by = {};
  for (const r of Array.isArray(judged) ? judged : []) { const k = String(r.reply_error).replace(/^no reply needed:\s*/, ""); by[k] = (by[k] ?? 0) + 1; }
  console.log(`  tried once more: ${await count("emails?reply_error=eq.no%20draft%20was%20written%20(retried)")} with no draft again; judged needing no reply ${JSON.stringify(by)}`);
}
// What the retry (redraft.server.ts) selects, exactly, and what it would miss.
{
  const mark = "reply_error=eq.no%20draft%20was%20written";
  console.log(`  the retry's own selection (in, marked, no draft): ${await count(`emails?direction=eq.in&${mark}&reply_draft=is.null`)}; marked but direction not "in": ${await count(`emails?direction=neq.in&${mark}`)}, direction empty: ${await count(`emails?direction=is.null&${mark}`)}`);
  const held = await rows(`emails?${mark}&select=category&limit=1000`);
  const byCat = {};
  for (const r of Array.isArray(held) ? held : []) byCat[r.category ?? "none"] = (byCat[r.category ?? "none"] ?? 0) + 1;
  console.log(`  marked, by category: ${JSON.stringify(byCat)}`);
}
// The shared description catalogue (migration 20261128140000): the field
// readers move to answers, and every posting with text of its own also has
// it through the catalogue, before any own copy is let go (stage 2).
{
  const res = await fetch(`${SUPABASE_URL}/rest/v1/jobs?select=id,description:full_description&limit=1`, { headers });
  if (!res.ok) console.log(`shared descriptions: full_description cannot be read (${res.status})`);
  else {
    const own = await count("jobs?description=not.is.null");
    const page = [];
    for (let from = 0; from < 20000; from += 1000) {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/jobs?select=d:description,f:full_description&description=not.is.null&order=id.asc&offset=${from}&limit=1000`, { headers });
      if (!r.ok) break;
      const rows = await r.json();
      page.push(...rows);
      if (rows.length < 1000) break;
    }
    const same = page.filter((x) => x.f === x.d).length;
    const noOwn = await rows("jobs?description=is.null&select=f:full_description&limit=5000");
    const sent = await count("jobs?status=in.(applied,interview,offer,rejected)");
    const sentOwn = await count("jobs?status=in.(applied,interview,offer,rejected)&description=not.is.null");
    console.log(`shared descriptions: sent applications keeping their own text ${sentOwn} of ${sent}`);
    console.log(`shared descriptions: ${own} postings with their own text, ${same} of ${page.length} read the same through full_description; without their own text ${Array.isArray(noOwn) ? noOwn.length : "?"}, of which ${Array.isArray(noOwn) ? noOwn.filter((x) => x.f).length : "?"} have the catalogue's`);
  }
}
// The event log (migration 20261128090000) against the postings themselves:
// every application sent since a time should have its "sent" event.
{
  const res = await fetch(`${SUPABASE_URL}/rest/v1/job_events?select=at&order=at.desc&limit=1`, { headers });
  if (res.ok) {
    const [last] = await res.json();
    console.log(`event log: ${await count("job_events?select=id")} events, the latest ${last?.at ? `${Math.round((Date.now() - Date.parse(last.at)) / 60000)} min ago` : "none yet"}`);
    for (const h of [2, 24]) {
      // On record as applied, whoever sent it (each has its "sent" event); of
      // those, the ones ApplyNow did not send (jobs.apply_mode, reporting.mjs).
      console.log(`  last ${h} h: applications on record ${await count(`jobs?applied_at=gte.${since(h)}`)} (of which applied by the person themselves ${await count(`jobs?applied_at=gte.${since(h)}&apply_mode=eq.by_hand`)}, found already with the employer ${await count(`jobs?applied_at=gte.${since(h)}&apply_mode=eq.found_applied`)}, with the person at a human check ${await count(`jobs?applied_at=gte.${since(h)}&apply_mode=eq.assisted`)}), "sent" events ${await count(`job_events?kind=eq.sent&at=gte.${since(h)}`)}; postings queued now ${await count(`jobs?status=eq.queued&updated_at=gte.${since(h)}`)}, "qualified" events ${await count(`job_events?kind=eq.qualified&at=gte.${since(h)}`)}`);
    }
  } else console.log(`event log: cannot be read (${res.status})`);
}
// Who sent each application (jobs.apply_mode, reporting.mjs). On record, all
// time; and what was recorded as the person's own before the mark existed,
// told by the note or the address such a record was always given: those
// still read as sent by ApplyNow until they are marked (a decision for the
// owner; nothing is changed from here).
{
  const sent = "status=in.(applied,interview,offer,rejected)";
  const note = encodeURIComponent("Applied by the person in their own browser.");
  console.log(`who sent, all time: applied by the person themselves ${await count(`jobs?${sent}&apply_mode=eq.by_hand`)}, found already with the employer ${await count(`jobs?${sent}&apply_mode=eq.found_applied`)}, with the person at a human check ${await count(`jobs?${sent}&apply_mode=eq.assisted`)}, of ${await count(`jobs?${sent}`)} on record`);
  console.log(`  recorded as the person's own before the mark existed, still unmarked: by "I applied" ${await count(`jobs?${sent}&apply_mode=is.null&last_error=eq.${note}`)}; from a job board's own receipt ${await count(`jobs?${sent}&apply_mode=is.null&url=like.*%23applied-*`)}`);
  // The day's cap (migration 20261130170000): the database's own count of
  // today, against today's applications with and without the person's own.
  // It can be told apart only on a day the person applied to something themselves.
  const day = encodeURIComponent(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  const today = await count(`jobs?applied_at=gte.${day}`);
  const own = await count(`jobs?applied_at=gte.${day}&apply_mode=eq.by_hand`);
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/applications_today`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: "{}" });
  const said = res.ok ? Number(await res.json()) : null;
  console.log(`  the day's cap (migration 20261130170000): applications today ${today}, of which the person's own ${own}; the database counts ${said ?? `n/a (${res.status})`} against the cap: ${said === null || typeof today !== "number" || typeof own !== "number" ? "not read" : own === 0 ? "cannot be told today (none made by the person today)" : said === today - own ? "applied (the person's own are left out)" : said === today ? "not applied yet (the person's own still count, which errs toward fewer sends)" : "neither count (a send in the moment between the two readings)"}`);
}
const assess = await rows("assessments?select=status,kind,due_at,provider,message_id");
if (Array.isArray(assess)) {
  const by = {};
  for (const a of assess) by[a.status] = (by[a.status] ?? 0) + 1;
  console.log(`assessments: ${assess.length} recorded ${JSON.stringify(by)}; with a due date ${assess.filter((a) => a.due_at).length}`);
  // By provider (the testing companies, not employers) and kind, to show which invitations were recorded.
  const byProv = {};
  for (const a of assess) { const k = `${a.provider ?? "unknown provider"} / ${a.kind}`; byProv[k] = (byProv[k] ?? 0) + 1; }
  console.log(`  by provider and kind: ${JSON.stringify(byProv)}`);
  // Where an unnamed one's links lead, by known vendor only: an ATS hosting
  // its own questionnaire, an assessment company, or neither.
  const VENDORS = { workday: /myworkday|workday\.com/, icims: /icims\.com/, taleo: /taleo\.net/, oracle: /oraclecloud\.com/, successfactors: /successfactors\.(com|eu)|sapsf/, greenhouse: /greenhouse\.io/, lever: /lever\.co/, smartrecruiters: /smartrecruiters\.com/, paradox: /paradox\.ai|olivia/, hirevue: /hirevue\.com/, shl: /shl\.com|shlonline/, criteria: /criteriacorp|criteria\.com/, testgorilla: /testgorilla/, harver: /harver\.com/, pymetrics: /pymetrics/, codility: /codility/, hackerrank: /hackerrank/, ukg: /ultipro|ukg\.com|ukg\.net/, adp: /adp\.com|workforcenow/, indeed: /indeed\.com/, ziprecruiter: /ziprecruiter/, linkedin: /linkedin\.com/ };
  const unnamed = assess.filter((a) => !a.provider);
  const where = {};
  for (const a of unnamed) {
    const [mail] = a.message_id ? await rows(`emails?message_id=eq.${encodeURIComponent(a.message_id)}&select=body&limit=1`) : [];
    const hosts = [...String(mail?.body ?? "").matchAll(/https?:\/\/([^\/\s"'<>)]+)/gi)].map((m) => m[1].toLowerCase());
    const named = [...new Set(hosts.map((h) => Object.keys(VENDORS).find((k) => VENDORS[k].test(h)) ?? "unlisted host"))];
    const k = `${a.kind}: ${hosts.length ? named.sort().join("+") : "no link"}`;
    where[k] = (where[k] ?? 0) + 1;
  }
  if (unnamed.length) console.log(`  unnamed, where their links lead: ${JSON.stringify(where)}`);
} else console.log("assessments: the table cannot be read");
{
  // Migration 20261128060000 (the delegation column): the database answers for it, or does not.
  const res = await fetch(`${SUPABASE_URL}/rest/v1/assessments?select=delegation&limit=1`, { headers });
  console.log(`assessments.delegation (migration 060000): ${res.ok ? "applied" : `not applied (${res.status})`}`);
  const rec = await fetch(`${SUPABASE_URL}/rest/v1/profile?select=account_recovery,standing_answers&limit=1`, { headers });
  const [p] = rec.ok ? await rec.json() : [];
  const { recoveryOn } = await import("./standing.mjs");
  console.log(`profile.account_recovery (migration 070000): ${rec.ok ? `applied; this person has it ${recoveryOn(p ?? {}) ? "on" : "off"}` : `not applied (${rec.status})`}`);
  // 29 Nov: the questionnaire's helpers (20261129050000) answer a call that
  // changes nothing; the archive ledger (20261129070000) can be read.
  const qk = await fetch(`${SUPABASE_URL}/rest/v1/rpc/question_key`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ q: "Are you at least 18 years of age?", company: "" }) });
  console.log(`questionnaire helpers (migration 20261129050000): ${qk.ok ? "applied" : `not applied (${qk.status})`}`);
  const led = await fetch(`${SUPABASE_URL}/rest/v1/archive_ledger?select=id&limit=1`, { headers });
  // 29 Nov afternoon: the five that came with the onboarding review.
  for (const [what, path] of [
    ["onboarding review, answers.provenance (20261129110000)", "answers?select=provenance&limit=1"],
    ["onboarding review, review_marks (20261129110000)", "review_marks?select=item&limit=1"],
    ["archive codec, archive_ledger.codec (20261129120000)", "archive_ledger?select=codec&limit=1"],
    ["re-offers, jobs.reoffered_for (20261129130000)", "jobs?select=reoffered_for&limit=1"],
    ["model picks, answer_picks (20261129140000)", "answer_picks?select=pick_key&limit=1"],
    ["outcomes, emails.reply_by (20261129150000)", "emails?select=reply_by&limit=1"],
    ["outcomes, job_events.detail (20261129150000)", "job_events?select=detail&limit=1"],
    ["candidate knowledge, candidate_knowledge (20261130140000)", "candidate_knowledge?select=built_at&limit=1"],
  ]) {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers });
    console.log(`${what}: ${r.ok ? "applied" : `not applied (${r.status})`}`);
  }
  // The security correction (migration 20261130160000), seen from outside,
  // as an anonymous visitor with the public key and no session: before it,
  // app_uid_or_owner() answered (with the owner's id, which is not printed
  // or kept here); after it, the door is shut. And what the audit and the
  // reconsideration hold for this person: every audit row is about a
  // posting of their own, or it is counted.
  {
    const anon = { apikey: ANON_KEY, "Content-Type": "application/json" };
    const door = async (fn, body = {}) => (await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: anon, body: JSON.stringify(body) })).status;
    const [owner, report, audit] = [await door("app_uid_or_owner"), await door("schema_report"), await door("audit_past_applications")];
    console.log(`security correction (migration 20261130160000), as an anonymous visitor: app_uid_or_owner ${owner === 200 ? "ANSWERS (not applied yet)" : `refused (${owner})`}; schema_report ${[401, 403, 404].includes(report) ? `refused at the door (${report})` : `reached the function (${report})`}; audit_past_applications ${[401, 403, 404].includes(audit) ? `refused (${audit})` : `REACHED (${audit})`}`);
    const mine = await rows("past_application_audit?select=job_id&limit=5000");
    if (Array.isArray(mine)) {
      const ids = [...new Set(mine.map((r) => r.job_id))];
      let found = 0;
      for (let i = 0; i < ids.length; i += 80) found += (await rows(`jobs?id=in.(${ids.slice(i, i + 80).join(",")})&select=id`)).length;
      const recon = await rows("posting_reconsiderations?select=uncertain&limit=5000");
      console.log(`  this person's audit rows: ${mine.length}, about postings of their own ${found} of ${ids.length}; deliberate reconsiderations on record: ${Array.isArray(recon) ? recon.length : "n/a"} (of possibly-sent ones ${Array.isArray(recon) ? recon.filter((r) => r.uncertain).length : "n/a"})`);
    }
  }
  console.log(`archive ledger (migration 20261129070000): ${led.ok ? `applied; ${(await led.json()).length ? "has" : "no"} archived years` : `not applied (${led.status})`}`);
}
console.log(`Workday postings saved without a description in the last day (the fresh reader saves none): ${await count(`jobs?source=eq.workday&description=is.null&found_at=gte.${since(24)}`)}`);
const accounts = await rows("site_accounts?select=password,session_state");
if (Array.isArray(accounts)) {
  const sealed = (v) => typeof v === "string" && v.startsWith("sealed:v1:");
  console.log(`portal sign-ins: ${accounts.length}; passwords sealed ${accounts.filter((a) => sealed(a.password)).length}; sessions stored ${accounts.filter((a) => a.session_state != null).length}, sealed ${accounts.filter((a) => sealed(a.session_state)).length}`);
}
