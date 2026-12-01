// What the owner's decisions of 1 Dec would change, per person, in counts
// (docs/completion/fc-setup2.md):
//
//   2. START needs a home the geo code can place (a city with its state),
//      unless the person chose remote only: whether this person has started,
//      whether a placeable home is on file, and so whether they would be
//      shown "add your home city" (their START stays on).
//   4. Self-identification columns still at the default nobody chose become
//      unknown (migration 20261203120500): per column, whether the value on
//      file is the person's (set or confirmed), the former default never
//      confirmed (would be cleared), or already unknown. The rule is the
//      review's and selfid.mjs's own: a value other than the default, or the
//      default confirmed (review_marks fact:<column>), or any standing choice
//      made for the category (review_marks selfid:<category>), is theirs.
//   3. Their saved search titles: how many, and how many of them the new
//      ranking (src/lib/titlerank.ts) would keep, offer or call off-family,
//      from their own resume. Their titles are not changed by anything.
//
//   node forusers.mjs setupcount.mjs
//
// Reads only; changes nothing. Prints counts and column names, never a
// value, a title, a place or a name.
import "./quiet.mjs";
import { selfIdPrefs } from "./selfid.mjs";
import { factOfQuestion } from "./factgate.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};

/** The self-identification columns whose default was pre-filled, with that former default and their category. */
export const SELFID_FORMER_DEFAULTS = {
  // Decision 4b: work authorization and sponsorship, asked only by a question about the United States.
  work_authorized: { default: "Yes", category: null, asked: { test: (k) => factOfQuestion(k) === "work_authorized" } },
  needs_sponsorship: { default: "No", category: null, asked: { test: (k) => factOfQuestion(k) === "needs_sponsorship" } },
  veteran_status: { default: "I am not a protected veteran", category: "veteran", asked: /veteran/i },
  disability_status: { default: "I do not wish to answer", category: "disability", asked: /disab/i },
  gender: { default: "Decline to self-identify", category: "gender", asked: /(gender|\bsex\b)/i },
  race_ethnicity: { default: "Decline to self-identify", category: "race", asked: /(race|ethnic)/i },
};

const blank = (v) => v == null || String(v).trim() === "";
const STATE_IN_CITY = /[,\s]([A-Za-z]{2})\s*$/;

/** Whether the profile holds a home the geo code can place: a city (or a geocoded point) and its state. Pure. */
export function placeableHome(p = {}) {
  const q = p ?? {};
  const city = !blank(q.home_city) || !blank(q.city) || (Number.isFinite(Number(q.home_lat)) && q.home_lat !== null && Number.isFinite(Number(q.home_lon)) && q.home_lon !== null);
  const state = STATE_IN_CITY.test(String(q.home_city ?? "").trim()) || !blank(q.home_state) || !blank(q.state);
  return city && state;
}

/**
 * Per self-identification column: "theirs", "former default, never confirmed"
 * or "unknown" — the same rule as migration 20261203120500. `answers` are the
 * person's own answers on file ({ q_key, answer, provenance }). Pure.
 */
export function selfIdPlan(profile = {}, marks = [], answers = []) {
  const p = profile ?? {};
  const prefs = selfIdPrefs(p, marks ?? []);
  const out = {};
  for (const [field, spec] of Object.entries(SELFID_FORMER_DEFAULTS)) {
    const v = String(p[field] ?? "").trim();
    if (!v) { out[field] = "unknown"; continue; }
    const choice = spec.category ? prefs[spec.category]?.choice ?? null : null;
    const anyMark = (marks ?? []).some((m) => m?.state === "confirmed" && ((spec.category && m?.item === `selfid:${spec.category}`) || (m?.item === `fact:${field}` && String(m?.value ?? "").trim() === v)));
    const answered = (answers ?? []).some((a) => a?.provenance === "person" && spec.asked.test(String(a?.q_key ?? "")) && String(a?.answer ?? "").trim() === v);
    out[field] = v === spec.default && choice === null && !anyMark && !answered ? "former default, never confirmed" : "theirs";
  }
  return out;
}

/** The counts for one person: { started, placeable, remoteOnly, attention, selfid, titles }. Pure. */
export function setupCounts({ profile = null, search = null, marks = [], answers = [], titleRank = null } = {}) {
  const p = profile ?? {};
  const started = p.autopilot === true;
  const placeable = placeableHome(p);
  const remoteOnly = search && "remote_only" in search ? search.remote_only === true : null;
  return {
    started,
    placeable,
    remoteOnly,
    // Shown "add your home city" (START stays on) / refused START until it is added.
    attention: started && !placeable && remoteOnly !== true,
    refusedNow: !started && !placeable && remoteOnly !== true,
    selfid: selfIdPlan(p, marks, answers),
    titles: titleRank,
  };
}

/** The lines printed for one person: counts and column names only. */
export function setupLines(c) {
  const out = [];
  out.push(`START ${c.started ? "on" : "off"}; a home the geo code can place: ${c.placeable ? "on file" : "not on file"}; remote only: ${c.remoteOnly === null ? "no such choice in this database yet (migration 20261203120000)" : c.remoteOnly ? "chosen" : "not chosen"}`);
  if (c.attention) out.push("  would be shown \"add your home city\" (already started: START stays on)");
  if (c.refusedNow) out.push("  START would wait for a home city (or the remote-only choice)");
  const by = { theirs: [], "former default, never confirmed": [], unknown: [] };
  for (const [f, k] of Object.entries(c.selfid)) by[k].push(f);
  out.push(`  sensitive columns (work authorization, sponsorship, self-identification): would be cleared (former default, never confirmed) ${by["former default, never confirmed"].length}${by["former default, never confirmed"].length ? ` (${by["former default, never confirmed"].join(", ")})` : ""}; the person's own (kept) ${by.theirs.length}; already unknown ${by.unknown.length}`);
  if (c.titles) out.push(`  search titles saved ${c.titles.saved}; of those, the new ranking would keep ${c.titles.kept}, offer ${c.titles.offered}, call off-family ${c.titles.off}; resume on file: ${c.titles.resume ? "yes" : "no"}`);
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
  const [profile] = (await get("profile?id=eq.1&select=*").catch(() => [])) ?? [];
  if (!profile) { console.log("no profile yet"); return; }
  const [search] = (await get("search_config?id=eq.1&select=*").catch(() => [])) ?? [];
  const marks = (await get("review_marks?select=item,state,value&or=(item.like.fact:*,item.like.selfid:*)&limit=500").catch(() => [])) ?? [];
  const answers = (await get("answers?select=q_key,answer,provenance&provenance=eq.person&limit=2000").catch(() => [])) ?? [];
  let titleRank = null;
  try {
    const { rankTitles, heldTitles } = await import("./src/lib/titlerank.ts");
    const { rolesFrom } = await import("./src/lib/roles.ts");
    const saved = (search?.titles ?? []).filter((t) => !blank(t));
    const resume = String(profile.resume_text ?? "");
    // Their saved titles ranked as a generated list would be, against what they hold or held.
    const r = rankTitles({ resume, typed: [], held: heldTitles(rolesFrom(resume).map((x) => x.title)), candidates: saved, targetRole: profile.target_role ?? null });
    titleRank = { saved: saved.length, kept: r.kept.length, offered: r.offered.length, off: r.off.length, resume: resume.trim().length >= 200 };
  } catch {
    titleRank = null;
  }
  for (const line of setupLines(setupCounts({ profile, search: search ?? null, marks, answers, titleRank }))) console.log(line);
}

if (process.env.SETUPCOUNT_IMPORT_ONLY !== "1") main().catch((err) => { console.error(`setupcount: ${String(err?.message ?? err).slice(0, 120)}`); process.exit(1); });
