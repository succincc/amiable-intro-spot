// The answer path over each person's parked postings and review, in counts:
// what the record answers now, what the one-time statements and facts would
// free, and what would still be the person's to say.
//
//   node forusers.mjs answerreach.mjs
//
// From each person's own rows, read with their own session, every posting
// parked "incomplete" (a question nothing on file answered) is run through
// the answer path (answerpath.mjs) as the applier now runs each question:
// the person's own answer, what the record settles, a safe deduction, a
// written answer from the resume and the posting, and otherwise one item
// for the person. Three ways:
//
//  - now: the record as it is;
//  - after the statements and facts: the four one-time statements answered
//    the way that settles (never terminated, no restrictive agreement,
//    never debarred, the resume lists every employer) and the default facts
//    confirmed as they stand: an upper bound, since an answer the other way
//    settles nothing;
//  - and the answer path's own three statements (no relative at an
//    employer applied to, no other citizenship, a resume that lists every
//    licence), the same way.
//
// For each: postings every question of which is answered, by the furthest
// step it needed (verified, derived, deduced, written), the distinct items
// left for the person (by kind), and the model calls the written answers
// would take. And the review's unverified answers on file: how many the
// record now settles without asking.
//
// Reads only; changes nothing. Prints counts and kinds, never a question,
// an answer, a value or an employer.
//
// Runs the panel's TypeScript (the review, for its own count beside these),
// so it needs Node 22.18 or later (verify.yml sets it up for this step).
import "./quiet.mjs";
import { allRows } from "./pages.mjs";
import { planPosting, planAnswer, answerableNow, statementsWithTimes, leftKind, GROUP_WORDING_AT } from "./answerpath.mjs";
import { heldFacts, asVerified, statementsFrom, FACT_DEFAULTS } from "./factgate.mjs";
import { wordingRows } from "./wording.mjs";
import { stopsOf } from "./answerpath.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};

const STEPS = ["verified", "derived", "deduced", "generated"];
const SETTLING = { terminated: "No", restrictive_agreement: "No", debarment: "No", resume_complete: "Yes" };
const MORE = { relatives: "No", other_citizenship: "No", licences_complete: "Yes" };

/** The kind of an item left for the person, never its words. */
export function askKind(ask) {
  const a = String(ask ?? "");
  if (/^statement:[a-z_]+$/.test(a) || /^fact:[a-z_0-9]+$/.test(a) || /^selfid:[a-z]+$/.test(a) || /^profile:[a-z_0-9]+$/.test(a)) return a;
  if (a.startsWith("k:")) return "one fact several wordings come down to (knowledge)";
  if (/ @/.test(a)) return "a question about one employer";
  return "a question in its own words";
}

/**
 * One way of reading the record over the parked postings: { postings,
 * answerable, back, byStep, asks: Map(ask -> postings), askKinds, items,
 * itemsBySource, modelCalls }. Pure, so unit.mjs holds it to made-up rows.
 */
export function reach(jobs, ctx) {
  const out = { postings: 0, answerable: 0, onStems: 0, back: 0, byStep: Object.fromEntries(STEPS.map((s) => [s, 0])), asks: new Map(), askKinds: {}, items: 0, itemsBySource: {}, modelCalls: 0, left: {}, onlyOne: 0 };
  for (const j of jobs) {
    const plan = planPosting(j, ctx);
    if (!plan.items.length) continue;
    out.postings++;
    for (const i of plan.items) {
      out.items++;
      out.itemsBySource[i.source] = (out.itemsBySource[i.source] ?? 0) + 1;
      if (i.source === "person") out.left[i.kind ?? "other"] = (out.left[i.kind ?? "other"] ?? 0) + 1;
    }
    if (plan.asks.length === 1) out.onlyOne++;
    if (plan.answerable) {
      out.answerable++;
      if (plan.onStems) out.onStems++;
      out.modelCalls += plan.modelCalls;
      const furthest = STEPS.filter((s) => plan.items.some((i) => i.source === s)).pop() ?? "verified";
      out.byStep[furthest]++;
      if (answerableNow(j, { ...ctx, reoffer: true })) out.back++;
    }
    for (const a of plan.asks) out.asks.set(a, (out.asks.get(a) ?? 0) + 1);
  }
  for (const a of out.asks.keys()) {
    const k = askKind(a);
    out.askKinds[k] = (out.askKinds[k] ?? 0) + 1;
  }
  return out;
}

/** The lines printed for one way of reading. */
export function reachLines(name, r) {
  const steps = STEPS.map((s) => `${s} ${r.byStep[s]}`).join(", ");
  const top = Object.entries(r.askKinds).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => `${k} ${n}`).join("; ");
  const freeing = [...r.asks.entries()].filter(([a]) => /^(statement|fact|selfid|profile):/.test(a)).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([a, n]) => `${a} holds ${n}`).join("; ");
  return [
    `${name}: postings parked on questions ${r.postings}; every question answered ${r.answerable} (furthest step: ${steps}; of them resting on a stop the note kept only the start of, read whole by the applier on the form: ${r.onStems}); the applier's round would put back ${r.back}`,
    `${name}: questions on those postings ${r.items} (${Object.entries(r.itemsBySource).map(([k, n]) => `${k} ${n}`).join(", ")}); distinct items left for the person ${r.asks.size}${top ? ` (${top})` : ""}`,
    ...(freeing ? [`${name}: one-time items and the postings each holds: ${freeing}`] : []),
    `${name}: questions left for the person, by kind: ${Object.entries(r.left).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("; ") || "none"}; postings waiting on one item only ${r.onlyOne}`,
    `${name}: model calls the written answers would take ${r.modelCalls} (${r.answerable ? (r.modelCalls / r.answerable).toFixed(2) : "0.00"} per application answered; a written answer is composed without a model where every free one is at its limit)`,
  ];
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
  const has = (path) => get(path).then(() => true, () => false);

  const [profileRow] = await get("profile?id=eq.1&select=*");
  if (!profileRow) {
    console.log("answer path: no profile yet, nothing to read");
    return;
  }
  const provenance = await has("answers?select=provenance&limit=1");
  const marks = (await has("review_marks?select=item&limit=1")) ? await allRows(get, "review_marks?select=item,state,value,at&order=item.asc", 5000) : [];
  const cols = ["id", "company", "title", "location", "status", "help_reason", "last_error", "applied_at", "confirm_state", "confirmed_at"];
  for (const c of ["submitted_at", "send_hold", "reoffered_for"]) if (await has(`jobs?select=${c}&limit=1`)) cols.push(c);
  const jobs = await allRows(get, `jobs?status=eq.needs_help&help_reason=eq.incomplete&applied_at=is.null&select=${cols.join(",")}`, 20000);
  const answers = await allRows(get, `answers?select=id,q_key,question,answer,confirmed,options,field_type,generated${provenance ? ",provenance" : ""}`, 20000);
  const roles = (await get("experience?select=company,title,start_date,end_date&limit=40").catch(() => [])) ?? [];
  const [search] = (await get("search_config?select=*&limit=1").catch(() => [])) ?? [];

  // The record as the applier reads it: held default facts blank, the statements the person answered.
  const held = heldFacts(profileRow, marks);
  const said = { ...statementsWithTimes(marks).said, ...statementsFrom(marks) };
  const at = statementsWithTimes(marks).at;
  const confirmed = answers.filter((a) => a.confirmed === true);
  // Without a model: what is answered whatever the free models' allowance
  // (a written answer composed from the resume and the posting); with one,
  // counted apart below.
  const waiting = answers.filter((a) => !String(a.answer ?? "").trim());
  // A question cut short is also completed from any other writing of the person's record (wording.mjs): its wording only.
  const base = { roles, answers: confirmed, waiting, wordings: wordingRows({ answers, notes: jobs.map((j) => j.last_error) }, stopsOf), search: search ?? null, model: false };
  const now = { ...base, profile: { ...asVerified(profileRow, held), statements: said }, at };
  const after = { ...base, profile: { ...profileRow, statements: { ...SETTLING, ...said } }, at: { ...Object.fromEntries(Object.keys(SETTLING).map((k) => [k, GROUP_WORDING_AT])), ...at } };
  const all = { ...after, profile: { ...after.profile, statements: { ...MORE, ...after.profile.statements } } };

  console.log(`answer path: default facts held ${held.length} of ${Object.keys(FACT_DEFAULTS).length}; statements answered ${Object.keys(said).length}; work history rows ${roles.length}; answers the person gave ${confirmed.filter((a) => a.provenance === "person").length}`);
  const rNow = reach(jobs, now);
  for (const l of reachLines("now", rNow)) console.log(l);
  const rModel = reach(jobs, { ...now, model: true });
  console.log(`now, with a free model's allowance left: every question answered ${rModel.answerable} (${rModel.answerable - rNow.answerable} more, each written by the model: ${rModel.modelCalls} call(s))`);
  const rAfter = reach(jobs, after);
  for (const l of reachLines("after the four statements and the held facts", rAfter)) console.log(l);
  const rAll = reach(jobs, all);
  for (const l of reachLines("and the answer path's three statements", rAll)) console.log(l);

  // The review's unverified answers on file: what the record settles now, without asking.
  const unverified = answers.filter((a) => a.confirmed === true && String(a.answer ?? "").trim() && a.provenance !== "person");
  const by = {};
  const kinds = {};
  for (const a of unverified) {
    const q = String(a.question || a.q_key || "");
    const opts = Array.isArray(a.options) ? a.options.map((o) => String(o?.text ?? o ?? "")) : [];
    const r = planAnswer(q, opts, { ...now, answers: confirmed.filter((x) => x.provenance === "person") });
    by[r.source] = (by[r.source] ?? 0) + 1;
    if (r.source === "person") { const k = leftKind(q, "", false); kinds[k] = (kinds[k] ?? 0) + 1; }
  }
  console.log(`answer path: answers on file nobody confirmed ${unverified.length}; the record itself settles ${(by.verified ?? 0) + (by.derived ?? 0) + (by.deduced ?? 0)} of them (verified ${by.verified ?? 0}, derived ${by.derived ?? 0}, deduced ${by.deduced ?? 0}), written ${by.generated ?? 0}, the person's ${by.person ?? 0} (${Object.entries(kinds).sort((x, y) => y[1] - x[1]).map(([k, n]) => `${k} ${n}`).join("; ")})`);

  // The review as the panel shows it, for the one count to set these beside.
  try {
    process.removeAllListeners("warning");
    const { buildReview } = await import("./src/lib/review.ts");
    const employers = [...new Set((await allRows(get, "jobs?status=in.(queued,applying,applied,interview,offer,rejected)&select=company", 10000)).map((j) => j.company).filter(Boolean))];
    const rv = buildReview({ profile: profileRow, jobs, answers, marks, employers });
    console.log(`the review as the panel shows it: postings waiting ${rv.waitingPostings}; distinct answers to free them ${rv.requiredToUnblock}; items ${rv.entries.length} (statements ${rv.entries.filter((e) => e.source === "statement").length}, questions ${rv.entries.filter((e) => e.source === "question").length}, unverified answers ${rv.entries.filter((e) => e.source === "answer").length})`);
  } catch (e) {
    console.log(`the review could not be built here: ${String(e?.message ?? e).slice(0, 80)}`);
  }
}

if (process.env.ANSWERREACH_IMPORT_ONLY !== "1") main().catch((err) => { console.error(`answerreach: ${String(err?.message ?? err).slice(0, 120)}`); process.exit(1); });
