// reconcile.mjs: after an outage, every posting the dead rounds had in hand accounted for, against the
// employer's own receipts (fc-resilience; docs/RESILIENCE.md, "Recovery: nothing lost, nothing sent twice").
//
//   node forusers.mjs reconcile.mjs          (verify.yml: reads only)
//   RECONCILE_SINCE=<ISO time>               the outage's start (default: the last 24 hours)
//
// Reads only. Changes nothing and resends nothing: what is uncertain stays held (send_hold, the
// interrupted rule), and is settled only by a receipt the mailbox files, or by the person through
// reconsiderPosting. Per person:
//
//   in hand now        status applying; past 90 minutes the interrupted rule sets it out (pressed: held as
//                      sent and unconfirmed; never pressed: back in the queue, sent once)
//   held, receipted    uncertain (send_hold, or help_reason unconfirmed / interrupted) with a confirmation
//                      email on file for it: the employer has it
//   held, no word yet  uncertain, no receipt: stays held, never resent
//   resend risk        pressed (submitted_at) yet queued or applying with no hold: must be 0. A nonzero count
//                      fails this run (exit 1): it is the one thing that could send an application twice.
//
// A read that fails makes the run FAILED (exit 1), never "0 in hand". Counts only: this log is public.
import { guardLogs } from "./quiet.mjs";
import { allRows } from "./pages.mjs";

const INTERRUPTED_MIN = 90;

/** The accounting, pure. jobs: rows of jobs; receipted: Set of job ids with a confirmation email on file. */
export function reconcile(jobs, receipted, { now = Date.now(), since = now - 24 * 3_600_000 } = {}) {
  const out = { inHand: 0, inHandPastRule: 0, heldReceipted: 0, heldNoWord: 0, resendRisk: 0, touchedSince: 0, sentSince: 0 };
  for (const j of jobs) {
    const touched = Date.parse(j.updated_at ?? "") || 0;
    if (touched >= since) out.touchedSince++;
    if ((Date.parse(j.applied_at ?? "") || 0) >= since && ["applied", "interview", "offer", "rejected"].includes(j.status)) out.sentSince++;
    const held = j.send_hold === "uncertain" || ["unconfirmed", "interrupted"].includes(j.help_reason ?? "");
    if (j.status === "applying") {
      out.inHand++;
      if (now - touched > INTERRUPTED_MIN * 60_000) out.inHandPastRule++;
    }
    if (held) {
      if (receipted.has(j.id)) out.heldReceipted++;
      else out.heldNoWord++;
    }
    if (j.submitted_at && !held && (j.status === "queued" || (j.status === "applying" && now - touched > INTERRUPTED_MIN * 60_000))) out.resendRisk++;
  }
  return out;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  guardLogs();
  const URL_ = process.env.SUPABASE_URL;
  const ANON = process.env.SUPABASE_ANON_KEY;
  const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
  const fail = (why) => { console.log(`reconcile FAILED: ${why}; nothing is known from this run (not "0 in hand")`); process.exit(1); };
  const sign = await fetch(`${URL_}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  }).catch(() => null);
  if (!sign?.ok) fail(`sign-in ${sign?.status ?? "no answer"}`);
  const headers = { apikey: ANON, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const db = async (p) => {
    const res = await fetch(`${URL_}/rest/v1/${p}`, { headers });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    return res.json();
  };
  const now = Date.now();
  const since = Date.parse(process.env.RECONCILE_SINCE ?? "") || now - 24 * 3_600_000;
  // Only the rows that can be in hand, held or pressed: never the whole table.
  const cols = "id,status,help_reason,send_hold,submitted_at,updated_at,applied_at";
  let jobs;
  try {
    const hand = await allRows(db, `jobs?status=eq.applying&select=${cols}`, 5000);
    const held = await allRows(db, `jobs?or=(send_hold.eq.uncertain,help_reason.in.(unconfirmed,interrupted))&select=${cols}`, 20000);
    const pressedQueued = await allRows(db, `jobs?status=eq.queued&submitted_at=not.is.null&select=${cols}`, 5000);
    const byId = new Map([...hand, ...held, ...pressedQueued].map((j) => [j.id, j]));
    jobs = [...byId.values()];
  } catch (e) {
    // A database without send_hold: the same without it.
    if (!/DB 400/.test(String(e?.message))) fail(`the jobs could not be read (${String(e?.message ?? e).slice(0, 20)})`);
    try {
      const c = "id,status,help_reason,submitted_at,updated_at,applied_at";
      const hand = await allRows(db, `jobs?status=eq.applying&select=${c}`, 5000);
      const held = await allRows(db, `jobs?help_reason=in.(unconfirmed,interrupted)&select=${c}`, 20000);
      jobs = [...new Map([...hand, ...held].map((j) => [j.id, j])).values()];
    } catch (e2) {
      fail(`the jobs could not be read (${String(e2?.message ?? e2).slice(0, 20)})`);
    }
  }
  const receipted = new Set();
  try {
    const ids = jobs.filter((j) => j.send_hold === "uncertain" || ["unconfirmed", "interrupted"].includes(j.help_reason ?? "")).map((j) => j.id);
    for (let i = 0; i < ids.length; i += 80) {
      for (const r of await db(`emails?direction=eq.in&category=eq.confirmation&job_id=in.(${ids.slice(i, i + 80).join(",")})&select=job_id`)) receipted.add(r.job_id);
    }
  } catch (e) {
    fail(`the receipts could not be read (${String(e?.message ?? e).slice(0, 20)})`);
  }
  const r = reconcile(jobs, receipted, { now, since });
  console.log(`reconcile: in hand ${r.inHand} (${r.inHandPastRule} past the ${INTERRUPTED_MIN}-minute rule); held with a receipt ${r.heldReceipted}; held, no word yet ${r.heldNoWord} (stay held, never resent); resend risk ${r.resendRisk}`);
  if (r.resendRisk) {
    console.log(`reconcile FAILED: ${r.resendRisk} posting(s) pressed yet not held; they must be held before any round claims them`);
    process.exit(1);
  }
}
