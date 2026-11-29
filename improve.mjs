// What the engine's own records say should be improved next, with the
// evidence for each: recurring stops this program could clear, lanes that
// take far longer than the rest, model questions that saved answers would
// spare, retries that only ever end the same way, and questions only the
// person can answer. Fixed rules over counts: nothing here writes code or
// changes anything; each recommendation is for a person to review.
//
//   node forusers.mjs improve.mjs
//
// Reads the rounds' lane records (runs.detail.lanes) of the last 14 days and
// the postings waiting for the person. Counts and shapes only.
import { hideNames } from "./quiet.mjs";
process.env.STUCK_IMPORT_ONLY = "1";
const { waitingClass } = await import("./stuck.mjs");

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const DAY = 86_400_000;

/** Recommendations from lane records and waiting postings. Pure, so it is tested. */
export function recommend({ lanes, waiting }, now = Date.now()) {
  const out = [];
  // 1. Recurring stops this program could clear, this week against last.
  const recent = (j, from, to) => { const t = now - Date.parse(j.updated_at); return t >= from * DAY && t < to * DAY; };
  const by = (rows) => {
    const m = {};
    for (const j of rows) {
      const c = waitingClass(j);
      if (c.recover !== "this program") continue;
      const k = `${c.group} | ${c.detail}`;
      m[k] = (m[k] ?? 0) + 1;
    }
    return m;
  };
  const thisWeek = by(waiting.filter((j) => recent(j, 0, 7)));
  const lastWeek = by(waiting.filter((j) => recent(j, 7, 14)));
  for (const [k, n] of Object.entries(thisWeek).sort((a, b) => b[1] - a[1])) {
    if (n < 3) continue;
    const before = lastWeek[k] ?? 0;
    out.push({ kind: "recurring stop", evidence: `${n} this week, ${before} the week before`, what: k, next: "capture one page of this shape as a fixture (selftest.mjs) and fix against it" });
  }
  // 2. Stops that a retry only ever repeats.
  const again = waiting.filter((j) => /the same again after a retry/.test(String(j.last_error ?? ""))).length;
  if (again >= 5) out.push({ kind: "wasted retries", evidence: `${again} postings stopped the same way after a retry`, what: "retrying these spends a browser and the model's allowance for nothing", next: "retry only where the stop's cause changed (a fix shipped, an answer saved)" });
  // 3. Questions only the person can answer.
  const asks = {};
  for (const j of waiting) {
    const c = waitingClass(j);
    if (c.recover === "the person's answer") asks[c.detail] = (asks[c.detail] ?? 0) + 1;
  }
  for (const [k, n] of Object.entries(asks).sort((a, b) => b[1] - a[1]).slice(0, 5)) {
    if (n >= 2) out.push({ kind: "answer to ask for", evidence: `${n} postings waiting`, what: k, next: "ask the person once (the Answers page); every posting waiting on it then goes on" });
  }
  // 4. Lanes far slower per application than the rest, and model use.
  const per = {};
  for (const l of lanes) {
    const k = l.lane;
    const p = (per[k] ??= { secs: 0, tried: 0, sent: 0, model: 0 });
    p.secs += Number(l.secs) || 0;
    p.tried += Number(l.tried) || 0;
    p.sent += Number(l.sent) || 0;
    p.model += (Number(l.parts?.["model asked for an answer"]) || 0) + (Number(l.parts?.["model asked to pick from a list"]) || 0);
  }
  const rates = Object.entries(per).filter(([, p]) => p.tried >= 5).map(([k, p]) => ({ k, s: p.secs / p.tried, p }));
  const sorted = rates.map((r) => r.s).sort((a, b) => a - b);
  const mid = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  for (const r of rates) {
    if (mid && r.s > mid * 2 && r.s > 120) out.push({ kind: "slow lane", evidence: `${Math.round(r.s)} s an application tried against a median of ${Math.round(mid)} s, over ${r.p.tried}`, what: r.k, next: "time its steps in one round's log; look first at fixed waits and pages read twice" });
    if (r.p.sent >= 5 && r.p.model / r.p.sent > 4) out.push({ kind: "model use", evidence: `${(r.p.model / r.p.sent).toFixed(1)} questions to the model an application sent, over ${r.p.sent}`, what: r.k, next: "save confirmed answers as reusable, so the same question is not asked of the model again" });
  }
  // 5. Lanes that tried and sent nothing.
  for (const [k, p] of Object.entries(per)) {
    if (p.tried >= 10 && p.sent === 0) out.push({ kind: "lane sends nothing", evidence: `${p.tried} tried, 0 sent in 14 days`, what: k, next: "read what stopped them (stuck report) before giving the lane more turns" });
  }
  return out;
}

/**
 * Questions put to the model per application sent, by lane, for rounds
 * before and after a time (the answer-reuse fix, d079c18, 28 Nov 20:18 UTC):
 * the measure the 19.4 baseline was taken with. Also how many answers the
 * model wrote before were loaded for reuse. Lane records carry startedAt.
 */
export function modelUse(lanes, cut) {
  const at = Date.parse(cut);
  const side = { before: {}, after: {} };
  for (const l of lanes) {
    const t = Date.parse(l.startedAt ?? "");
    if (!Number.isFinite(t)) continue;
    const s = side[t >= at ? "after" : "before"];
    const p = (s[l.lane] ??= { sent: 0, tried: 0, model: 0, reused: 0, rounds: 0, hits: 0 });
    p.rounds++;
    p.sent += Number(l.sent) || 0;
    p.tried += Number(l.tried) || 0;
    p.model += (Number(l.parts?.["model asked for an answer"]) || 0) + (Number(l.parts?.["model asked to pick from a list"]) || 0);
    p.reused += Number(l.parts?.["answers the model wrote before, kept for reuse"]) || 0;
    // A question answered from what was saved, as against put to the model.
    p.near = (p.near ?? 0) + (Number(l.parts?.["model asked though a closely similar saved answer existed"]) || 0);
    p.newq = (p.newq ?? 0) + (Number(l.parts?.["model asked a question with no similar saved answer"]) || 0);
    p.hits += ["answer kept from before, used again", "answer kept from before, used for the same question written another way", "answer recognised under another spelling"].reduce((a, k) => a + (Number(l.parts?.[k]) || 0), 0);
  }
  const lines = [];
  for (const lane of [...new Set([...Object.keys(side.before), ...Object.keys(side.after)])].sort()) {
    const say = (p) => (p ? `${p.sent ? (p.model / p.sent).toFixed(1) : "-"} an application sent (${p.model} questions, ${p.sent} sent, ${p.tried} tried, ${p.rounds} rounds${p.reused ? `, ${p.reused} reusable answers loaded` : ""}${p.hits + p.model ? `, answered from saved ${Math.round((100 * p.hits) / (p.hits + p.model))}% of ${p.hits + p.model} questions` : ""}${p.tried ? `, ${(p.model / p.tried).toFixed(1)} model questions an attempt` : ""}${p.near || p.newq ? `; of those put to the model, a similar saved answer existed for ${p.near}, none for ${p.newq}` : ""})` : "no rounds");
    if ((side.before[lane]?.tried ?? 0) + (side.after[lane]?.tried ?? 0) === 0) continue;
    lines.push(`${lane}: before ${say(side.before[lane])}; after ${say(side.after[lane])}`);
  }
  return lines;
}

async function main() {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const get = async (path) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    return res.json();
  };
  const since = encodeURIComponent(new Date(Date.now() - 14 * DAY).toISOString());
  const runs = await get(`runs?select=detail,started_at&started_at=gte.${since}&order=started_at.desc&limit=500`);
  const lanes = [];
  for (const r of runs) for (const [lane, v] of Object.entries(r?.detail?.lanes ?? {})) if (v && typeof v === "object" && !v.rehearsal) lanes.push({ lane, ...v, startedAt: r.started_at });
  const waiting = await get("jobs?status=eq.needs_help&select=ats,company,help_reason,last_error,updated_at&limit=5000");
  hideNames(waiting.map((w) => w.company).filter(Boolean));
  const recs = recommend({ lanes, waiting });
  console.log(`read: ${runs.length} rounds (${lanes.length} lane records) and ${waiting.length} waiting postings, the last 14 days`);
  if (!recs.length) console.log("no recommendation: nothing recurs often enough to act on");
  for (const r of recs) console.log(`- ${r.kind}: ${r.what} [${r.evidence}] -> ${r.next}`);
  const cut = process.env.MODEL_USE_SINCE || "2026-11-28T20:18:47Z";
  console.log(`model questions, rounds before and after ${cut} (answer reuse):`);
  for (const line of modelUse(lanes, cut)) console.log(`  ${line}`);
}

if (process.env.IMPROVE_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`improve: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
