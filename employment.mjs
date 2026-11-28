// Employment type: what a posting offers (full-time, part-time, contract,
// temporary, seasonal, internship, contract-to-hire, per diem), in one set
// of words whatever the portal calls it, and whether a person wants it.
//
// The posting's own structured field is preferred (Lever's commitment,
// Ashby's employmentType, SmartRecruiters' typeOfEmployment, a page's
// JobPosting employmentType, Workday's timeType). Without one, only what
// says it plainly: the title ("Part-Time Cashier"), or a line of the
// description that names it ("Employment type: Full time"). A description
// that merely mentions "part-time" somewhere decides nothing.
//
// A person who has chosen no types is never filtered: their postings only
// have their type recorded. The same rules are in src/lib/employment.ts for
// the panel's readers; src/lib/employment.test.ts holds them to each other.
//
//   node forusers.mjs employment.mjs     (records types; sets aside the unwanted)
//
// Counts only.
import "./quiet.mjs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const TYPES = ["full_time", "part_time", "contract", "temporary", "seasonal", "internship", "contract_to_hire", "per_diem"];

// Order matters: contract-to-hire before contract, per diem before others.
const RULES = [
  ["contract_to_hire", /contract[\s_-]*to[\s_-]*(hire|perm(anent)?)|temp[\s_-]*to[\s_-]*(hire|perm(anent)?)|\bc2h\b|right[\s_-]*to[\s_-]*hire/i],
  ["per_diem", /per[\s_-]*diem|\bprn\b|as[\s_-]+needed|on[\s_-]+call\b|\bcasual\b/i],
  ["internship", /\bintern(ship)?s?\b|\bco[\s-]?op\b/i],
  ["seasonal", /\bseasonal\b|\bholiday (help|season)/i],
  ["temporary", /\btemp(orary)?\b|fixed[\s_-]*term/i],
  ["contract", /\bcontract(or|ors)?\b|\bfreelance|\b1099\b/i],
  ["part_time", /part[\s_-]*time|\bparttime\b/i],
  ["full_time", /full[\s_-]*time|\bfulltime\b|\bpermanent\b|\bregular\b/i],
];

/** Every type a piece of wording names, in a fixed order; empty where it names none. */
export function normalizeEmployment(raw) {
  const text = Array.isArray(raw) ? raw.join(", ") : String(raw ?? "");
  if (!text.trim()) return [];
  let rest = text;
  const found = new Set();
  for (const [type, re] of RULES) {
    if (re.test(rest)) {
      found.add(type);
      // "Contract to hire" is not also "contract"; "temp to perm" not also "temporary".
      if (type === "contract_to_hire") rest = rest.replace(new RegExp(re.source, "gi"), " ");
    }
  }
  // A permanent role offered "full time / part time" names both; "regular" alone is full-time.
  return TYPES.filter((t) => found.has(t));
}

const LINE = /(?:^|\n|\.\s|\|\s*)\s*(?:employment|job|position|work|worker)\s*(?:type|status|schedule|category)\s*[:\-–]\s*([^\n.;|]{2,60})/i;

/** The types of a posting: its structured field, else its title, else a line that names it; [] where none says. */
export function employmentOf(p) {
  const structured = normalizeEmployment(p?.employment_raw);
  if (structured.length) return structured;
  // A title names the work as often as its terms: a "Contracts
  // Administrator" or an "On-Call Technician" is not, by that, a contract or
  // a per-diem post; "Internal Auditor" is not an internship.
  const title = String(p?.title ?? "")
    .replace(/\binternal\b|\binternational\b/gi, " ")
    .replace(/\bcontracts?\s+(specialist|manager|administrator|admin|analyst|negotiator|attorney|coordinator|compliance|management|officer|lead|director|associate)\b/gi, " ")
    .replace(/\bon[\s_-]+call\b|\bregular\b/gi, " ");
  const fromTitle = normalizeEmployment(title);
  if (fromTitle.length) return fromTitle;
  const m = String(p?.description ?? "").match(LINE);
  return m ? normalizeEmployment(m[1]) : [];
}

/**
 * Whether a person wants a posting of these types. Null preferences (or an
 * empty list) mean none chosen: always kept. Unknown types follow the
 * person's own choice (kept unless they said otherwise).
 */
export function employmentVerdict(types, chosen, keepUnknown = true) {
  const want = (chosen ?? []).filter((t) => TYPES.includes(t));
  if (!want.length) return { keep: true, why: null };
  if (!types || !types.length) return keepUnknown ? { keep: true, why: null } : { keep: false, why: "employment type not stated (not kept, by the person's choice)" };
  if (types.some((t) => want.includes(t))) return { keep: true, why: null };
  return { keep: false, why: `employment type: ${types.join(", ").replace(/_/g, "-")} (not among the chosen)` };
}

async function main() {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const ANON_KEY = process.env.SUPABASE_ANON_KEY;
  const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}`, "Content-Type": "application/json" };
  const get = async (path) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers });
    if (!res.ok) throw new Error(`DB ${res.status} reading ${path.split("?")[0]}`);
    return res.json();
  };
  const patch = async (ids, body) => {
    for (let i = 0; i < ids.length; i += 100) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/jobs?id=in.(${ids.slice(i, i + 100).join(",")})`, { method: "PATCH", headers: { ...headers, Prefer: "return=minimal" }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error(`DB ${res.status} writing jobs`);
    }
  };
  // Without the columns (migration 20261129020000), nothing to do yet.
  let cfg;
  try {
    [cfg] = await get("search_config?select=employment_types,employment_unknown&limit=1");
  } catch (e) {
    console.log(`employment type: not available yet (${String(e?.message ?? e).slice(0, 60)})`);
    return;
  }
  const chosen = (cfg?.employment_types ?? []).filter((t) => TYPES.includes(t));
  const keepUnknown = cfg?.employment_unknown !== false;

  // 1. Record the type of every open posting not yet looked at ([] = looked, none stated).
  const recorded = Object.fromEntries(TYPES.map((t) => [t, 0]));
  let unknown = 0;
  let looked = 0;
  for (let round = 0; round < 20; round++) {
    const page = await get("jobs?status=in.(new,queued,review)&employment_type=is.null&select=id,title,description:full_description&order=found_at.desc.nullslast&limit=500");
    if (!page.length) break;
    const byValue = new Map();
    for (const j of page) {
      const types = employmentOf(j);
      const k = JSON.stringify(types);
      if (!byValue.has(k)) byValue.set(k, []);
      byValue.get(k).push(j.id);
      for (const t of types) recorded[t]++;
      if (!types.length) unknown++;
    }
    for (const [k, ids] of byValue) await patch(ids, { employment_type: JSON.parse(k) });
    looked += page.length;
    if (page.length < 500) break;
  }

  // 2. Set aside what the person did not choose; nothing where they chose nothing.
  let aside = 0;
  const why = {};
  if (chosen.length) {
    const open = await get("jobs?status=in.(new,queued,review)&select=id,employment_type&limit=20000");
    const byWhy = new Map();
    for (const j of open) {
      const v = employmentVerdict(j.employment_type ?? [], chosen, keepUnknown);
      if (v.keep) continue;
      if (!byWhy.has(v.why)) byWhy.set(v.why, []);
      byWhy.get(v.why).push(j.id);
    }
    for (const [w, ids] of byWhy) {
      await patch(ids, { status: "skipped", skip_reason: w });
      aside += ids.length;
      why[w.replace(/ \(.*$/, "")] = ids.length;
    }
  }
  const named = Object.entries(recorded).filter(([, n]) => n).map(([t, n]) => `${t.replace(/_/g, "-")} ${n}`).join(", ");
  console.log(`employment type: ${looked} open postings looked at (${named || "none named"}; not stated ${unknown}); chosen ${chosen.length ? chosen.join(", ").replace(/_/g, "-") : "none (nothing is filtered)"}, not stated ${keepUnknown ? "kept" : "not kept"}; set aside now ${aside}${aside ? ` ${JSON.stringify(why)}` : ""}`);
}

// Run only when started itself (node employment.mjs, or by forusers), never
// when another script imports the rules (pretailor.mjs).
const started = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href === import.meta.url : false;
if (process.env.EMPLOYMENT_IMPORT_ONLY !== "1" && started) main().catch((e) => { console.error(`employment: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
