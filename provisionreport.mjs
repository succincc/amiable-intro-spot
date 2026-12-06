// The shared free-model pool, in counts: each shared provider's state (from
// a check that spends nothing: a list of the models the key may use), the
// pool's documented requests a day, the people sharing it, this person's
// share and what they used today, whether they saved an optional key of
// their own (yes/no), the capacity at 1 to 30 people, and the cost ($0).
// Read only; changes nothing; never a key, a prompt or a reply.
//
//   node forusers.mjs provisionreport.mjs
//
// The shared keys' states are checked once, in the owner's turn.
import { ownerRound, signInBody } from "./enginecreds.mjs";
import "./quiet.mjs";
import { DOCUMENTED_FREE, poolPerDay, fairShare, usedTodayFromRuns } from "./provision.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const PER_APPLICATION = 16.5; // measured model requests per Workday application (docs/completion/mx-provision.md)

/** What a no-cost check says: valid, revoked, quota-exhausted, outage or not set. */
export function stateOf(status) {
  if (status === null) return "not set";
  if (status === "timeout") return "outage";
  if (status >= 200 && status < 300) return "valid";
  if (status === 400 || status === 401 || status === 403) return "revoked";
  if (status === 429) return "quota-exhausted";
  if (status >= 500) return "outage";
  return `unchecked (${status})`;
}

async function check(name, key) {
  if (!key) return stateOf(null);
  const at = {
    gemini: ["https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { "x-goog-api-key": key }],
    groq: ["https://api.groq.com/openai/v1/models", { Authorization: `Bearer ${key}` }],
    openrouter: ["https://openrouter.ai/api/v1/key", { Authorization: `Bearer ${key}` }],
  }[name];
  try {
    const res = await fetch(at[0], { headers: at[1], signal: AbortSignal.timeout(10_000) });
    return stateOf(res.status);
  } catch {
    return stateOf("timeout");
  }
}

/** The capacity lines for 1, 5, 10, 20 and 30 people. Pure, so it is tested. */
export function capacityLines(perDay, perApplication = PER_APPLICATION) {
  return [1, 5, 10, 20, 30].map((n) => {
    const share = fairShare({ perDay, people: n });
    const apps = Math.floor(share / perApplication);
    return `${n} ${n === 1 ? "person" : "people"}: ${share} request(s) a day each, model help for about ${apps} application(s) each; past that, deterministic only (the record, the list's own lines; written answers wait)`;
  });
}

async function main() {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: signInBody(),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const get = async (path) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers });
    return res.ok ? res.json() : null;
  };
  const people = Math.max(1, Number(process.env.AP_PEOPLE) || 1);
  const present = { gemini: Boolean(process.env.GEMINI_API_KEY), groq: Boolean(process.env.GROQ_API_KEY), openrouter: Boolean(process.env.OPENROUTER_API_KEY), cerebras: Boolean(process.env.CEREBRAS_API_KEY), cloudflare: Boolean(process.env.CLOUDFLARE_AI_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID) };
  const perDay = poolPerDay(present);
  if (ownerRound()) {
    const states = {};
    for (const name of Object.keys(present)) states[name] = await check(name, process.env[`${name.toUpperCase()}_API_KEY`]);
    console.log(`shared free-model pool: ${Object.entries(states).map(([n, s]) => `${n} ${s} (${DOCUMENTED_FREE[n].perDay * DOCUMENTED_FREE[n].models}/day documented)`).join(", ")}; ${perDay} request(s) a day in all; ${people} person(s) sharing it; ${fairShare({ perDay, people })} each; estimated cost $0 (free tiers, billing never enabled)`);
    for (const line of capacityLines(perDay)) console.log(`  capacity: ${line}`);
  }
  const since = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z").toISOString();
  const runs = await get(`runs?select=detail&kind=eq.apply&started_at=gte.${encodeURIComponent(since)}&limit=500`);
  // Whether one is saved, asked without reading the (sealed) key itself.
  const ownGemini = await get("user_keys?select=user_id&gemini_key=not.is.null&limit=1");
  const ownSecond = await get("user_keys?select=user_id&groq_key=not.is.null&limit=1");
  const own = ownGemini === null ? "unknown" : `${ownGemini.length ? "yes" : "no"} (first model), ${ownSecond?.length ? "yes" : "no"} (second model)`;
  const used = runs === null ? "not readable" : String(usedTodayFromRuns(runs, { gemini: Boolean(ownGemini?.length), second: Boolean(ownSecond?.length) }));
  const all = runs === null ? "not readable" : String(usedTodayFromRuns(runs, { gemini: false, second: false }));
  console.log(`this person: share ${fairShare({ perDay, people })} answered request(s) today on the shared keys, used ${used} (answered on every key: ${all}); optional key of their own saved: ${own}`);
}

if (process.env.PROVISIONREPORT_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`provisionreport: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
