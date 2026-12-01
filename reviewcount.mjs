// The one-time onboarding review, per person, in counts.
//
//   node forusers.mjs reviewcount.mjs
//
// From each person's own rows, read with their own session, the review the
// panel shows (src/lib/review.ts, the same code): how many postings wait on
// an answer, how many distinct answers would free them all, how many
// postings each of the first items frees, what is on file by who said it
// (verified, derived, unverified, employer-specific), and which profile
// facts are still the column's default, never confirmed, and sent on forms:
// with the applications sent while they were (an upper bound: those whose
// form asked one) and the postings queued to go with them.
//
// Reads only; changes nothing. Prints counts, kinds and the profile's
// field names, never a question, an answer, a value or an employer.
//
// Runs the panel's TypeScript as it is, so it needs Node 22.18 or later
// (verify.yml sets it up for this step).
import "./quiet.mjs";
import { allRows } from "./pages.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};

/** The counts printed for one person's review (review.ts buildReview), and nothing else. */
export function reviewLines(r, top = 10) {
  const out = [];
  const by = (src) => r.entries.filter((e) => e.source === src);
  out.push(`postings waiting on answers: ${r.waitingPostings}; of those, every answer given and waiting for the applier: ${r.answeredStillWaiting}`);
  out.push(`distinct answers needed to free them all: ${r.requiredToUnblock}`);
  // The review card's headline (review.ts): each posting still waiting on a
  // question in exactly one of the four.
  if (typeof r.unlockedByShown === "number") out.push(`by what the shown answers do: unlocked by them alone ${r.unlockedByShown}, partly (also need something else) ${r.partlyResolvedByShown}, waiting only on cut-short questions ${r.waitingOnCut}, waiting only on things not shown ${r.otherBlockers}`);
  const freeing = by("question").slice().sort((a, b) => b.frees - a.frees || b.blocks - a.blocks);
  freeing.slice(0, top).forEach((e, i) => out.push(`  question ${i + 1}: frees ${e.frees} of the ${e.blocks} posting(s) it holds up (${e.kind}${e.sensitive ? ", sensitive" : ""}${e.employer ? ", one employer" : ""}${e.saveTo === "profile" ? `, a profile fact: ${e.profileField}` : ""})`));
  out.push(`review items: ${r.entries.length} (default facts never confirmed ${by("fact").length}, statements not yet answered ${by("statement").length}, questions postings wait on ${by("question").length}, unverified answers on file ${by("answer").length}; may be skipped ${r.entries.filter((e) => e.skippable).length})`);
  const f = r.counts.facts;
  out.push(`profile facts by who said them: verified ${f.verified}, derived ${f.derived}, unverified ${f.unverified}, missing ${f.missing}`);
  const a = r.counts.answers;
  out.push(`saved answers by who said them: verified ${a.verified}, derived ${a.derived}, unverified ${a.unverified}, employer-specific ${a.employerSpecific}; the model's kept unconfirmed ${a.modelKept}`);
  // Held (factgate.mjs): not sent; a form that asks one waits on it, and
  // the review shows the postings each holds up and frees.
  const holds = (f) => {
    const e = r.entries.find((x) => x.source === "fact" && x.profileField === f);
    return e && e.blocks ? `${f} (holds ${e.blocks}, frees ${e.frees})` : f;
  };
  const st = by("statement").filter((e) => e.blocks).map((e) => `${e.statement} (holds ${e.blocks}, frees ${e.frees})`);
  out.push(`unverified default facts, claiming something (held: not sent, a form that asks one waits): ${r.unverifiedFacts.asserting.map(holds).join(", ") || "none"}; declining to say (sent as they are): ${r.unverifiedFacts.declining.join(", ") || "none"}${st.length ? `; statements postings wait on: ${st.join(", ")}` : ""}`);
  out.push(`saved answers resting on those facts: ${r.answersOnUnverifiedFacts}`);
  return out;
}

async function main() {
  // The panel's own code, as TypeScript: Node 22.18 or later reads it.
  process.removeAllListeners("warning");
  const { buildReview } = await import("./src/lib/review.ts");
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
  const count = async (path) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { method: "HEAD", headers: { ...headers, Prefer: "count=exact" } });
    return res.ok ? Number(String(res.headers.get("content-range") ?? "").split("/")[1]) || 0 : 0;
  };

  const [profile] = await get("profile?id=eq.1&select=*");
  if (!profile) {
    console.log("no profile yet: nothing to review");
    return;
  }
  const provenance = await has("answers?select=provenance&limit=1");
  const marksThere = await has("review_marks?select=item&limit=1");
  console.log(provenance && marksThere
    ? "review: who said each answer is on record"
    : "review: the database does not say yet who said each answer (migration 20261129110000): read as its backfill would");
  const jobs = await allRows(get, "jobs?status=eq.needs_help&help_reason=eq.incomplete&applied_at=is.null&select=id,company,last_error,status,help_reason,applied_at,confirm_state", 20000);
  const answers = await allRows(get, `answers?select=id,q_key,question,answer,confirmed,options,field_type,generated,reusable,times_used${provenance ? ",provenance" : ""}`, 20000);
  const marks = marksThere ? await allRows(get, "review_marks?select=item,state,value,at&order=item.asc", 5000) : [];
  const employers = [...new Set((await allRows(get, "jobs?status=in.(queued,applying,applied,interview,offer,rejected)&select=company", 10000)).map((j) => j.company).filter(Boolean))];
  const r = buildReview({ profile, jobs, answers, marks, employers });
  for (const line of reviewLines(r)) console.log(line);
  // The smallest set of one-time confirmations, most freeing first (reviewplan.ts): kinds and counts only.
  {
    const { greedyConfirmations } = await import("./src/lib/reviewplan.ts");
    const g = greedyConfirmations(r.plan, 25);
    const label = (st) => (st.source === "statement" || st.source === "fact" ? st.key.replace(/^(statement|fact):/, `${st.source} `) : `${st.source}${st.reason === "selfid_preference" ? " (self-identification choice)" : ""}${st.sensitive ? ", sensitive" : ""}`);
    console.log(`one-time confirmations, most freeing first: postings waiting ${g.waiting}; freeable by answers at all ${g.freeable}`);
    g.steps.forEach((st, i) => console.log(`  ${i + 1}. ${label(st)}: frees ${st.frees} more (${st.freedSoFar} in all), holds up ${st.blocks}`));
  }

  // What rests on facts nobody confirmed. No form's answers are kept per
  // application, so an application counts as resting on one where it was
  // sent while the fact was unverified: an upper bound.
  const unverified = [...r.unverifiedFacts.asserting, ...r.unverifiedFacts.declining];
  const sent = await count("jobs?applied_at=not.is.null&select=id");
  const queued = await count("jobs?status=eq.queued&select=id");
  console.log(`applications sent while a claiming default fact was unverified (upper bound): ${r.unverifiedFacts.asserting.length ? sent : 0}; queued to go with them: ${r.unverifiedFacts.asserting.length ? queued : 0}`);
  // Facts the person has since confirmed: what was sent before they did.
  for (const m of marks.filter((x) => x.state === "confirmed" && /^fact:/.test(x.item) && !unverified.includes(x.item.slice(5)))) {
    const at = encodeURIComponent(String(m.at ?? ""));
    console.log(`  ${m.item.slice(5)}: confirmed; applications sent before it was: ${at ? await count(`jobs?applied_at=lt.${at}&select=id`) : 0}`);
  }
}

if (process.env.REVIEWCOUNT_IMPORT_ONLY !== "1") main().catch((err) => { console.error(`reviewcount: ${String(err?.message ?? err).slice(0, 120)}`); process.exit(1); });
