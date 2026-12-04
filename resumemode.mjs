// How each person's resumes are made: four modes, one free default, and
// nothing paid without the person's own authorisation and limit.
//
//   A  original   the person's own resume, as uploaded (profile.tailor_resumes = false)
//   B  smart      Smart Tailoring, free, the default: the free model pool
//                 where it has allowance (tailor.mjs), the record-based
//                 arrangement where it does not (resumerecord.mjs) — never blocked
//   C  connected  Advanced AI through an officially supported connected
//                 subscription. Built behind a configuration that is OFF:
//                 no officially documented route has been confirmed for a
//                 hosted multi-person service (docs/completion/st-resume.md),
//                 so C always falls back to B and says why.
//   D  premium    the person's OWN OpenAI API key (sealed, user_keys.openai_key),
//                 or, for a Claude model, their own Anthropic Console key
//                 (sealed, user_keys.anthropic_key; airouter.mjs, NEXUS),
//                 the model they chose, a monthly spending limit they set,
//                 and a choice of every job or only the strongest. Off unless
//                 all of key, limit and prices are set; strict limit checked
//                 before every call against the person's usage ledger
//                 (public.resume_usage); any doubt falls back to B.
//
// Every page, whichever mode wrote it, passes the same checks
// (tailor.mjs checkAgainstSource, resumeverify.mjs) before it is sent.

import { TAILOR_PROMPT, extractObject, checkAgainstSource, renderResume } from "./tailor.mjs";
import { FENCE_RULE, fenced, asInformation } from "./untrusted.mjs";
import { resumeVersion, qualificationCoverage, analyzePosting } from "./resumerecord.mjs";
import { deidentify, reidentify, personalFacts, PLACEHOLDER_RULE } from "./deident.mjs";
import { externalAllowed, anthropicMessage } from "./airouter.mjs";

export const MODES = { original: "A", smart: "B", connected: "C", premium: "D" };

/** Per run: what each application's resume was (kept in the run's detail for cohorts.mjs). */
export const RESUME_RECORDS = new Map();
/** Per run: how the read-back went. */
export const RESUME_CHECK = { passed: 0, failed: 0, unchecked: 0, repaired: 0, own: 0 };

/**
 * The person's resume settings, from the rows the database has (newer
 * columns may be missing: everything missing means the free default).
 */
export function readSettings(profile = {}, keys = {}) {
  const mode = profile?.tailor_resumes === false ? "original" : (["smart", "connected", "premium"].includes(profile?.resume_mode) ? profile.resume_mode : "smart");
  const num = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : 0);
  // A Claude model is written on the person's own Anthropic Console key; any other on their OpenAI key (NEXUS).
  const provider = /^claude[-.]/i.test(String(profile?.premium_model ?? "").trim()) ? "anthropic" : "openai";
  return {
    mode,
    scope: profile?.premium_scope === "strongest" ? "strongest" : "every",
    capUsd: Math.min(500, num(profile?.premium_cap_usd)),
    model: String(profile?.premium_model ?? "").trim().slice(0, 64),
    // Prices are the person's (or owner's) own entry, per million tokens:
    // without them a cap cannot be enforced, so nothing is spent.
    priceIn: num(profile?.premium_price_in),
    priceOut: num(profile?.premium_price_out),
    hasKey: Boolean(provider === "anthropic" ? keys?.anthropic : keys?.openai),
    provider,
  };
}

/** The strongest opportunities: a score at least one above the person's bar. */
export const isStrongest = (job, bar) => bar != null && Number(job?.score) >= Number(bar) + 1;

/** The most one call can cost, in dollars, before it is made. */
export function maxCallCost({ inputChars = 0, maxOutputTokens = 0, priceIn = 0, priceOut = 0 }) {
  // A token is about four characters of English; a quarter more is allowed for safety.
  const tin = Math.ceil((inputChars / 4) * 1.25);
  return (tin * priceIn + maxOutputTokens * priceOut) / 1_000_000;
}

/** What a finished call cost, from the usage the provider reported. */
export const callCost = ({ inputTokens = 0, outputTokens = 0 }, { priceIn = 0, priceOut = 0 }) => (inputTokens * priceIn + outputTokens * priceOut) / 1_000_000;

/** Spent this calendar month (UTC), from the ledger's rows. */
export function spentThisMonth(rows = [], now = Date.now()) {
  const d = new Date(now);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  return (rows ?? []).filter((r) => Date.parse(r?.at ?? "") >= start).reduce((n, r) => n + (Number(r?.cost_usd) || 0), 0);
}

/**
 * Which mode makes this resume, and why — with the free fallback whenever
 * an optional one cannot be used. Pure.
 *   connected: { enabled, token } — the Sign in with ChatGPT link (off)
 *   spent:     dollars already spent this month on the person's own key
 *   estimate:  the most this call can cost
 */
export function chooseMode({ settings, job = {}, bar = null, spent = 0, estimate = 0, connected = { enabled: false }, ledger = true }) {
  const s = settings ?? readSettings();
  if (s.mode === "original") return { mode: "original", why: "the person sends their own resume" };
  if (s.mode === "connected") {
    if (!connected?.enabled) return { mode: "smart", from: "connected", why: "a connected subscription is not enabled for this service" };
    if (!connected?.token) return { mode: "smart", from: "connected", why: "no subscription connected" };
    return { mode: "connected", why: "the person's connected subscription" };
  }
  if (s.mode === "premium") {
    const down = (why) => ({ mode: "smart", from: "premium", why });
    if (!s.hasKey) return down("no key of the person's own saved");
    if (!s.model) return down("no model chosen");
    if (!(s.capUsd > 0)) return down("no spending limit set");
    if (!(s.priceIn > 0 && s.priceOut > 0)) return down("no prices entered, so the limit could not be enforced");
    if (!ledger) return down("the usage ledger cannot be read, so the limit could not be enforced");
    if (s.scope === "strongest" && !isStrongest(job, bar)) return down("kept for the strongest opportunities");
    if (spent + estimate > s.capUsd) return down("this month's limit is reached");
    return { mode: "premium", why: "the person's own key, within their limit" };
  }
  return { mode: "smart", why: "the free default" };
}

/**
 * One call to the OpenAI Responses API on the person's own key. Returns
 * { text, usage: { inputTokens, outputTokens } }; throws on any failure.
 * The key is sent only to api.openai.com and never printed.
 */
export async function openaiResponse({ key, model, input, maxOutputTokens = 4000, fetchImpl = fetch, timeoutMs = 60_000 }) {
  const res = await fetchImpl("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, input, max_output_tokens: maxOutputTokens, store: false }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`openai ${res.status}`);
  const j = await res.json();
  const text = typeof j?.output_text === "string" ? j.output_text
    : (j?.output ?? []).flatMap((o) => o?.content ?? []).filter((c) => c?.type === "output_text").map((c) => c.text).join("");
  return { text, usage: { inputTokens: Number(j?.usage?.input_tokens) || 0, outputTokens: Number(j?.usage?.output_tokens) || 0 } };
}

/** The prompt the premium writer gets: the same rules as the free writer. */
export function premiumPrompt(job, source) {
  return `${TAILOR_PROMPT}\n\n${FENCE_RULE}\n\nJOB: ${asInformation(job?.title ?? "", 120)} at ${asInformation(job?.company ?? "", 80)}\nPOSTING:\n${fenced("POSTING", job?.description ?? "", 4000)}\n\nCANDIDATE RESUME:\n${source}`;
}

/**
 * The ledger's rows for this month, every page of them (the database answers
 * at most 1,000 rows a request, so one read would undercount a busy month
 * and let the limit be passed: fc/sec). Null where any page cannot be read,
 * or the month holds more than LEDGER_MAX_PAGES pages: then nothing is spent.
 */
export const LEDGER = { broken: false };
export const LEDGER_PAGE = 1000;
export const LEDGER_MAX_PAGES = 50;
export async function readLedger(db, now = Date.now()) {
  const from = encodeURIComponent(new Date(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1)).toISOString());
  const out = [];
  for (let page = 0; page < LEDGER_MAX_PAGES; page++) {
    let rows;
    try { rows = await db(`resume_usage?select=id,at,cost_usd&at=gte.${from}&order=id.asc&limit=${LEDGER_PAGE}&offset=${page * LEDGER_PAGE}`); } catch { return null; }
    if (!Array.isArray(rows)) return null;
    out.push(...rows);
    if (rows.length < LEDGER_PAGE) return out;
  }
  return null;
}

/**
 * Mode D: write on the person's own key, within their limit, and hold what
 * comes back to the same check as the free writer. `db` is the engine's
 * database call (the person's own rows); `key` the opened key. Returns
 * { text, mode, usage, cost } or { text: null, mode: "smart", why }.
 */
export async function premiumTailor({ job, profile, roles = "", key, settings, bar = null, db, fetchImpl = fetch, now = Date.now() }) {
  const base = String(profile?.resume_text ?? "").trim();
  if (!base || String(job?.description ?? "").trim().length < 200) return { text: null, mode: "smart", why: "nothing to write from" };
  const source = base.slice(0, 8000) + (roles ? `\n\nALL ROLES HELD:\n${roles}` : "");
  // What leaves is not who the person is (deident.mjs), on their own key too:
  // the resume's contact lines never need to reach the writer.
  const hidden = deidentify(premiumPrompt(job, source), personalFacts(profile));
  const input = `${hidden.text}\n\n${PLACEHOLDER_RULE}`;
  const maxOutputTokens = 4000;
  const rows = await readLedger(db, now);
  const spent = spentThisMonth(rows ?? [], now);
  const estimate = maxCallCost({ inputChars: input.length, maxOutputTokens, priceIn: settings.priceIn, priceOut: settings.priceOut });
  const pick = chooseMode({ settings: { ...settings, hasKey: Boolean(key) }, job, bar, spent, estimate, ledger: Array.isArray(rows) && !LEDGER.broken });
  if (pick.mode !== "premium") return { text: null, mode: pick.mode, why: pick.why };
  // airouter.mjs: the one policy every member-paid request passes (NEXUS).
  const gate = externalAllowed({ workload: "tailor" });
  if (!gate.ok) return { text: null, mode: "smart", why: gate.why };
  const record = async (usage, cost) => {
    // Recorded whatever came back: it was spent. A ledger that cannot be
    // written stops the premium writer for the rest of this run (fc/sec):
    // spending it cannot count is spending without a limit.
    try {
      await db("resume_usage", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ job_id: job.id ?? null, provider: settings.provider === "anthropic" ? "anthropic" : "openai", model: settings.model, input_tokens: usage.inputTokens, output_tokens: usage.outputTokens, cost_usd: Math.round(cost * 1e6) / 1e6 }) });
    } catch {
      LEDGER.broken = true;
    }
  };
  let got;
  try {
    got = settings.provider === "anthropic"
      ? await anthropicMessage({ key, model: settings.model, input, maxOutputTokens, fetchImpl })
      : await openaiResponse({ key, model: settings.model, input, maxOutputTokens, fetchImpl });
  } catch (e) {
    // A refusal by status is not billed; a call cut off (timeout, dropped
    // line) may have been: the most it could have cost goes on the ledger.
    if (!/^(openai|anthropic) \d{3}$/.test(String(e?.message ?? ""))) await record({ inputTokens: 0, outputTokens: 0 }, estimate);
    return { text: null, mode: "smart", why: `the premium writer failed: ${String(e?.message ?? e).slice(0, 30)}` };
  }
  // No usage reported for an answer that came back: the most it could have cost.
  const reported = got.usage.inputTokens > 0 || got.usage.outputTokens > 0;
  const cost = reported ? callCost(got.usage, settings) : estimate;
  await record(got.usage, cost);
  const checked = checkAgainstSource(extractObject(reidentify(got.text, hidden.map)), source, job.description ?? "");
  if (!checked) return { text: null, mode: "smart", why: "what the premium writer returned could not be used", usage: got.usage, cost };
  const bullets = checked.data.experience.reduce((n, e) => n + e.bullets.length, 0);
  if (bullets < 3) return { text: null, mode: "smart", why: "too little survived the check against the source", usage: got.usage, cost };
  return { text: renderResume(checked.data, profile), mode: "premium", provider: settings.provider === "anthropic" ? "anthropic" : "openai", usage: got.usage, cost, removed: checked.removed, unsupported: checked.unsupported };
}

/**
 * What one application's resume was, for the outcome comparison: its exact
 * version (a hash of the text, never the text), mode, provider, tokens,
 * cost, coverage and how it read back. Counts and labels only.
 */
export function resumeRecordOf({ text, outcome = "", verification = {}, job = {}, record = null, mode = null, provider = null, tokens = null, cost = null }) {
  const cov = verification?.coverage ?? (job?.description ? qualificationCoverage(text, analyzePosting(job), record) : null);
  return {
    v: resumeVersion(text),
    mode: mode ?? job?.resume_mode ?? (job?.resume_arranged ? "smart-arranged" : job?.tailored_resume ? "smart-written" : "original"),
    provider: provider ?? job?.resume_provider ?? null,
    tokens: tokens ?? null,
    cost: cost ?? null,
    sent: outcome || null,
    ess: cov?.essential?.total ? [cov.essential.shown, cov.essential.total] : null,
    all: cov?.all?.total ? [cov.all.shown, cov.all.total] : null,
    read: verification?.checked ? { ok: verification.ok, words: verification.extraction?.wordShare ?? null, claims: verification.claims?.length ?? 0, reader: verification.extraction?.reader ?? null } : null,
    family: analyzePosting(job ?? {}).family,
  };
}

/** The run's records, bounded, for runs.detail.resumes. */
export function recordsForRun(limit = 300) {
  return Object.fromEntries([...RESUME_RECORDS.entries()].slice(-limit));
}

/** The person's bar and own key for this run, set once by the runner. */
export const PERSON = { bar: null };

let OPENAI_KEY;
/**
 * The person's own OpenAI key, opened from user_keys.openai_key (sealed).
 * Held here only — never put in the environment, never printed. Null where
 * the column is not there yet or nothing is saved.
 */
export async function ownOpenAiKey(db) {
  if (OPENAI_KEY !== undefined) return OPENAI_KEY;
  try {
    const { openOrNull } = await import("./sealed.mjs");
    const rows = await db("user_keys?select=openai_key&limit=1");
    const key = String((await openOrNull(rows?.[0]?.openai_key, "user_keys.openai_key")) ?? "").trim();
    OPENAI_KEY = /^sk-[A-Za-z0-9_-]{20,200}$/.test(key) ? key : null;
  } catch {
    OPENAI_KEY = null;
  }
  return OPENAI_KEY;
}

let ANTHROPIC_KEY;
/**
 * The person's own Anthropic Console key, opened from user_keys.anthropic_key
 * (sealed; migration 20261213100000). Held here only, never printed. Null
 * where the column is not there yet or nothing is saved.
 */
export async function ownAnthropicKey(db) {
  if (ANTHROPIC_KEY !== undefined) return ANTHROPIC_KEY;
  try {
    const { openOrNull } = await import("./sealed.mjs");
    const rows = await db("user_keys?select=anthropic_key&limit=1");
    const key = String((await openOrNull(rows?.[0]?.anthropic_key, "user_keys.anthropic_key")) ?? "").trim();
    ANTHROPIC_KEY = /^sk-ant-[A-Za-z0-9_-]{20,250}$/.test(key) ? key : null;
  } catch {
    ANTHROPIC_KEY = null;
  }
  return ANTHROPIC_KEY;
}

/**
 * Mode D for one job, when the person has chosen it; null otherwise (and
 * then the free method runs exactly as before). Never throws.
 */
export async function premiumIfChosen({ job, profile, roles = "", db, log = () => {} }) {
  if (profile?.tailor_resumes === false || profile?.resume_mode !== "premium" || process.env.PREMIUM_RESUMES === "off") return null;
  try {
    const provider = readSettings(profile).provider;
    const key = provider === "anthropic" ? await ownAnthropicKey(db) : await ownOpenAiKey(db);
    const settings = readSettings(profile, { [provider]: Boolean(key) });
    const made = await premiumTailor({ job, profile, roles, key, settings, bar: PERSON.bar, db });
    if (!made.text) log(`    resume: the premium writer was not used (${made.why}); the free method instead`);
    return made.text ? made : null;
  } catch (e) {
    log(`    resume: the premium writer was not used (${String(e?.message ?? e).slice(0, 40)}); the free method instead`);
    return null;
  }
}
