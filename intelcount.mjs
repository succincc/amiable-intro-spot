// The three former defaults, per person, in counts: what each would come
// to on that person's own record, before and after the switch.
//
//   node forusers.mjs intelcount.mjs
//
// "Do you meet the basic qualifications" (answered Yes for everybody),
// "is this pay acceptable" (Yes) and voluntary self-identification (the
// form's own way of declining) are answered from the record only with the
// repository variable CANDIDATE_INTEL at 1 (intel.mjs, docs/DEFAULTS.md).
// This says, from each person's own rows read with their own session, how
// much rests on the old defaults and what the change would ask of them:
//
//  - the questions forms have put, by kind (the answers table holds each
//    question once however many forms asked it), with how often each was
//    used, and who said the answer on file: the person, or a rule;
//  - the person's standing choice per category of self-identification
//    (their own words, decline, ask each time, none made);
//  - what they said about pay: a floor, a hoped-for figure, neither;
//  - postings now waiting on one of the three.
//
// Reads only; changes nothing. Prints counts and kinds, never a question,
// an answer, a figure or an employer.
import "./quiet.mjs";
import { allRows } from "./pages.mjs";
import { asksQualifications } from "./requirements.mjs";
import { asksPayAcceptable, asksDesiredPay, payPreference, PAY_FLOOR_QUESTION } from "./pay.mjs";
import { selfIdCategory, selfIdPrefs, selfIdItemCategory, SELFID_CATEGORIES } from "./selfid.mjs";
import { questionKey } from "./normalize.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};

const STOPS_AT = /(?:stopped before clicking|refused to move past this screen over|stopped on):\s*(.*)$/is;
const kindOf = (q) => (asksQualifications(q) ? "qualifications" : asksPayAcceptable(q) ? "pay acceptable" : asksDesiredPay(q) ? "pay wanted" : selfIdCategory(q) ? "self-identification" : null);
const said = (a) => a?.provenance === "person" || (a?.provenance == null && /^about you:/i.test(String(a?.question ?? "").trim()));

/**
 * The counts for one person, from their own rows: { questions, choices,
 * pay, waiting }. Pure, so unit.mjs holds it to made-up rows.
 */
export function intelCounts({ profile = {}, answers = [], marks = [], search = null, parked = [] } = {}) {
  const kinds = ["qualifications", "pay acceptable", "pay wanted", "self-identification"];
  const questions = Object.fromEntries(kinds.map((k) => [k, { asked: 0, used: 0, byPerson: 0, byRule: 0, unanswered: 0 }]));
  let floorSaid = null;
  for (const a of answers ?? []) {
    const q = String(a?.question || a?.q_key || "");
    if (questionKey(q) === questionKey(PAY_FLOOR_QUESTION) && said(a) && String(a.answer ?? "").trim()) floorSaid = a.answer;
    if (/^about you:/i.test(q.trim())) continue;
    const k = kindOf(q);
    if (!k) continue;
    const t = questions[k];
    t.asked++;
    t.used += Number(a.times_used) || 0;
    if (String(a.answer ?? "").trim() === "") t.unanswered++;
    else if (said(a)) t.byPerson++;
    else t.byRule++;
  }
  const prefs = selfIdPrefs(profile ?? {}, marks ?? []);
  const choices = { own: 0, decline: 0, ask: 0, none: 0 };
  for (const c of SELFID_CATEGORIES) choices[prefs[c]?.choice ?? "none"]++;
  const pref = payPreference({ profile, search, own: floorSaid });
  const waiting = { postings: 0, qualifications: 0, pay: 0, selfid: 0, choice: 0 };
  for (const j of parked ?? []) {
    const m = String(j?.last_error ?? "").replace(/\s*\[the same again after a retry[^\]]*\]\s*$/i, "").match(STOPS_AT);
    if (!m) continue;
    const items = m[1].split(";").map((s) => s.trim().replace(/ \[[^\][]*\]?$/, "")).filter(Boolean);
    const hit = { qualifications: false, pay: false, selfid: false, choice: false };
    for (const item of items) {
      if (selfIdItemCategory(item)) hit.choice = true;
      else if (asksQualifications(item)) hit.qualifications = true;
      else if (asksPayAcceptable(item) || questionKey(item) === questionKey(PAY_FLOOR_QUESTION) || /^would you accept what .* pays\?$/i.test(item)) hit.pay = true;
      else if (selfIdCategory(item)) hit.selfid = true;
    }
    if (Object.values(hit).some(Boolean)) waiting.postings++;
    for (const k of Object.keys(hit)) if (hit[k]) waiting[k]++;
  }
  return { questions, choices, pay: { floor: pref.floor !== null, floorFrom: pref.floorFrom, hoped: pref.hoped !== null }, waiting };
}

/** The lines printed for one person: counts and kinds only. */
export function intelLines(c, on = false) {
  const out = [];
  out.push(`the three former defaults are answered ${on ? "from the record (CANDIDATE_INTEL is 1 in this step)" : "as before; this is what the change would rest on (CANDIDATE_INTEL is not 1 in this step)"}`);
  for (const [k, t] of Object.entries(c.questions)) {
    out.push(`  ${k}: ${t.asked} question(s) on file, used ${t.used} time(s) on forms; answered by the person ${t.byPerson}, by a rule or a default ${t.byRule}, not answered ${t.unanswered}`);
  }
  out.push(`  self-identification, standing choices of the five categories: their own words ${c.choices.own}, decline ${c.choices.decline}, ask each time ${c.choices.ask}, none made ${c.choices.none}`);
  out.push(`  pay: the least they would accept is ${c.pay.floor ? `on file (${c.pay.floorFrom})` : "not on file"}; a figure they hope for is ${c.pay.hoped ? "on file" : "not on file"}`);
  out.push(`  postings now waiting on one of the three: ${c.waiting.postings} (minimum qualifications ${c.waiting.qualifications}, pay ${c.waiting.pay}, a self-identification question ${c.waiting.selfid}, a standing choice not made ${c.waiting.choice})`);
  return out;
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
  const [profile] = await get("profile?id=eq.1&select=gender,race_ethnicity,veteran_status,disability_status,hispanic_latino,salary_expectation");
  if (!profile) {
    console.log("no profile yet: nothing rests on a default");
    return;
  }
  const provenance = await has("answers?select=provenance&limit=1");
  const answers = await allRows(get, `answers?select=q_key,question,answer,times_used${provenance ? ",provenance" : ""}`, 20000);
  const marks = (await has("review_marks?select=item&limit=1")) ? await allRows(get, "review_marks?select=item,state,value&order=item.asc", 5000) : [];
  const [search] = (await get("search_config?id=eq.1&select=salary_floor").catch(() => [])) ?? [];
  const parked = await allRows(get, "jobs?status=eq.needs_help&help_reason=eq.incomplete&applied_at=is.null&select=last_error", 20000);
  for (const line of intelLines(intelCounts({ profile, answers, marks, search: search ?? null, parked }), String(process.env.CANDIDATE_INTEL ?? "").trim() === "1")) console.log(line);
}

if (process.env.INTELCOUNT_IMPORT_ONLY !== "1") main().catch((err) => { console.error(`intelcount: ${String(err?.message ?? err).slice(0, 120)}`); process.exit(1); });
