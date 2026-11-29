// Questions put to the free models, per portal, over the last 7 days: how
// many an application tried and an application sent, how many calls that
// took, and where the answers came from — the record (fixed rules, the
// meaning of the list's own lines), a saved answer, the model, or the
// person. Read only; changes nothing.
//
//   node forusers.mjs modeluse.mjs
//
// From the rounds' lane records (runs.detail.lanes, written by apply.mjs at
// the end of each lane): the counts the engine keeps of what it reached.
// The same records improve.mjs read for the 12.9 model questions an
// application sent on Workday. Counts only: no question, answer or employer.
//
// Where the answers came from is counted since the change that added it (apply.mjs Q_RULES,
// Q_SAVED, Q_MODEL, Q_PERSON); a round from before says "not recorded".
// The record and saved shares are of list and yes/no questions; the
// model's share adds the answers it wrote; the person's is every question
// left for them.
import "./quiet.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const DAY = 86_400_000;

export const COUNTERS = {
  written: "model asked for an answer",
  picked: "model asked to pick from a list",
  pickCalls: "model call for list picks",
  record: "question settled by the record, no model",
  saved: "question settled by a saved answer",
  model: "question settled by the model",
  person: "question left for the person",
  spent: "list question the free model could not be asked: every one at its limit",
  waiting: "posting waiting on the free model allowance",
  kept: "list pick reused for the same question and the same list",
};
// The saved answers the engine counted before the sources were (improve.mjs).
const SAVED_BEFORE = ["answer kept from before, used again", "answer kept from before, used for the same question written another way", "answer recognised under another spelling"];

/** The portal a lane worked: "owner:workday@1of3" is workday; "owner:all" is every portal at once. */
export function providerOf(lane) {
  const s = String(lane ?? "").split(":").pop() || "all";
  return s.replace(/@.*$/, "") || "all";
}

/**
 * Per portal, from lane records ({ lane, sent, tried, parts, rehearsal }):
 * the figures, as lines. Pure, so it is tested.
 */
export function perProvider(lanes) {
  const by = {};
  const n = (parts, k) => Number(parts?.[k]) || 0;
  for (const l of lanes ?? []) {
    if (!l || l.rehearsal) continue;
    const p = (by[providerOf(l.lane)] ??= { rounds: 0, tried: 0, sent: 0, questions: 0, calls: 0, record: 0, saved: 0, model: 0, person: 0, sourced: 0, spent: 0, waiting: 0, savedBefore: 0, kept: 0 });
    const parts = l.parts ?? {};
    p.rounds++;
    p.tried += Number(l.tried) || 0;
    p.sent += Number(l.sent) || 0;
    const written = n(parts, COUNTERS.written);
    const picked = n(parts, COUNTERS.picked);
    p.questions += written + picked;
    // Before list picks were batched, each was a call of its own.
    p.calls += written + (COUNTERS.pickCalls in parts ? n(parts, COUNTERS.pickCalls) : picked);
    const sourced = [COUNTERS.record, COUNTERS.saved, COUNTERS.model, COUNTERS.person].some((k) => k in parts);
    if (sourced) {
      p.sourced++;
      p.record += n(parts, COUNTERS.record);
      p.saved += n(parts, COUNTERS.saved);
      p.model += n(parts, COUNTERS.model) + written;
      p.person += n(parts, COUNTERS.person);
    }
    p.spent += n(parts, COUNTERS.spent);
    p.waiting += n(parts, COUNTERS.waiting);
    p.kept += n(parts, COUNTERS.kept);
    p.savedBefore += SAVED_BEFORE.reduce((a, k) => a + n(parts, k), 0);
  }
  const per = (a, b) => (b ? (a / b).toFixed(1) : "-");
  const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : "-");
  const lines = [];
  for (const [k, p] of Object.entries(by).sort((a, b) => b[1].tried - a[1].tried || a[0].localeCompare(b[0]))) {
    if (!p.tried && !p.questions) continue;
    const all = p.record + p.saved + p.model + p.person;
    lines.push(
      `${k}: ${p.rounds} round(s), ${p.tried} tried, ${p.sent} sent; model questions ${per(p.questions, p.tried)} an attempt, ${per(p.questions, p.sent)} an application sent (${p.questions}); model calls ${per(p.calls, p.tried)} an attempt, ${per(p.calls, p.sent)} an application sent (${p.calls})` +
        `; answered ${all ? `by the record ${pct(p.record, all)}, saved ${pct(p.saved, all)}, the model ${pct(p.model, all)}, left for the person ${pct(p.person, all)} of ${all}` : "from where: not recorded"}${p.sourced < p.rounds ? ` (sources recorded in ${p.sourced} of ${p.rounds} rounds)` : ""}` +
        `; saved answers against the model as before: ${pct(p.savedBefore, p.savedBefore + p.questions)} of ${p.savedBefore + p.questions}` +
        `${p.kept ? `; picks reused for the same list ${p.kept}` : ""}${p.spent || p.waiting ? `; free models all at their limit: ${p.spent} list question(s) not asked, ${p.waiting} posting(s) waiting on it` : ""}`,
    );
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
  const since = encodeURIComponent(new Date(Date.now() - 7 * DAY).toISOString());
  const runs = [];
  // A thousand rows at most per request, whatever is asked (pages.mjs).
  for (let from = 0; from < 10_000; from += 1000) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/runs?select=detail,started_at&kind=eq.apply&started_at=gte.${since}&order=started_at.desc&offset=${from}&limit=1000`, { headers });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    const page = await res.json();
    runs.push(...page);
    if (page.length < 1000) break;
  }
  const lanes = [];
  for (const r of runs) for (const [lane, v] of Object.entries(r?.detail?.lanes ?? {})) if (v && typeof v === "object") lanes.push({ lane, ...v });
  console.log(`model use, the last 7 days: ${runs.length} applying round(s), ${lanes.filter((l) => !l.rehearsal).length} lane record(s) (rehearsals left out)`);
  const lines = perProvider(lanes);
  if (!lines.length) console.log("  nothing tried in the last 7 days");
  for (const line of lines) console.log(`  ${line}`);
}

if (process.env.MODELUSE_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`modeluse: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
