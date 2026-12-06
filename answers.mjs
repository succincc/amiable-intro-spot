// ============================================================================
// answers.mjs — writes the open-ended answers, so you never get asked.
//
// "Why do you want to work at Target?" and "Why are you a good fit for this
// specific role?" are the questions that stall an automated application.
// They cannot be answered from a profile field, and a canned paragraph reads
// like one.
//
// THE TRAP THIS FILE EXISTS TO AVOID:
//
// The obvious implementation caches every generated answer and reuses it on
// the next form with a similar question. That quietly puts the Target answer
// on a JPMorgan application — "I have long admired Target's commitment to..."
// submitted to a bank. One wrong paragraph like that is worse than a hundred
// blank fields, because it is visible to a human and unmistakable.
//
// So answers are classified before anything is stored: generic ones are
// cached and reused, employer-specific ones are generated fresh every time
// and never saved.
// ============================================================================

// Google retires these on its own schedule: 2.0-flash went away with the
// message "no longer available. Please update your code to use
// models/gemini-3.8-flash". GEMINI_MODEL overrides this without a code change.
// This file runs standalone in GitHub Actions and cannot import the app's
// TypeScript, so it keeps its own copy of the retry below.
// Everything printed here goes through the nets in quiet.mjs: this log is public.
import { memberActAs } from "./enginecreds.mjs";
import { optionFromReply } from "./normalize.mjs";
import { fenced, asInformation, ordersIn, soundAnswer, FENCE_RULE } from "./untrusted.mjs";
import "./quiet.mjs";
import { AsyncLocalStorage } from "node:async_hooks";
import { recordOutcome, available, outOfService, withinShare, spend, cacheKey, cached, remember, isOwn } from "./provision.mjs";
import { memberKeys, hasMemberKeys, restKey } from "./keychain.mjs"; // owner, 6 Dec 2026: the member's own keys before the shared ones
import { pace } from "./modelpace.mjs"; // apx/perf: each person's part of a shared model's minute (MODEL_PACE=1; off unless set)
import { deidentify, reidentify, personalFacts, sensitiveQuestion, promptQuestion, leftoverPlaceholder, PLACEHOLDER_RULE } from "./deident.mjs";
import { guardOf } from "./airouter.mjs";

// ---------------------------------------------------------------------------
// NEXUS 3: the router's boundary (airouter.mjs). Every model request of the
// engine passes here, so the router's guard is applied here once for all of
// them: a question of a protected class (legalguard.protectedAsk: citizenship,
// work authorization, sponsorship, clearance, criminal, termination, conflict,
// restrictive agreements, self-identification, prior employment) or of a
// sensitive kind (deident.sensitiveQuestion) is never put to a model of any
// tier; the record answers it or the person does. Before this only the
// sensitive kinds were refused here (the protected ones at each call site);
// what the wider check refuses on top is counted, by class, for the log.
// ---------------------------------------------------------------------------
const BOUNDARY = { refused: 0, added: 0, byClass: {} };
/** Whether the boundary refuses this question; counted. */
export function boundaryRefuses(question) {
  const q = String(question ?? "");
  const kind = guardOf(q);
  if (!kind) return false;
  BOUNDARY.refused++;
  BOUNDARY.byClass[kind] = (BOUNDARY.byClass[kind] ?? 0) + 1;
  if (!sensitiveQuestion(q)) BOUNDARY.added++;
  return true;
}
/** Counts only: how many questions the boundary kept from every model, by class, and how many of them only the protected-class check refused. */
export const boundaryCounts = () => ({ refused: BOUNDARY.refused, added: BOUNDARY.added, byClass: { ...BOUNDARY.byClass } });
export const boundaryLine = () => `router boundary: refused ${BOUNDARY.refused} question(s) before any model, by class ${JSON.stringify(BOUNDARY.byClass)}; of them ${BOUNDARY.added} refused only by the protected-class check`;
/** For tests: as at the start of a run. */
export function resetBoundary() { BOUNDARY.refused = 0; BOUNDARY.added = 0; BOUNDARY.byClass = {}; }

// The member's own paid provider (airouter.mjs Tier 3), set once a round by
// memberai.mjs only where the member ticked the workload, saved a key, a
// model, prices and a monthly limit above zero. Asked only when every free
// model has failed or is spent, for a purpose the member allowed; anything
// it returns must state nothing the prompt does not (noNewFacts) and still
// passes every check its caller makes. Unset (the default): nothing changes.
let MEMBER = null;
/** Purposes (asFor) a member may allow, as the router's workloads and the consent's names. */
export const PAID_PURPOSES = Object.freeze({ answer: { workload: "answer", consent: "answers" }, letter: { workload: "cover", consent: "letters" }, mail: { workload: "mail", consent: "mail" } });
/** memberai.mjs: the round's router and what the member allowed; null takes it away. */
export function useMemberRouter(m) {
  MEMBER = m && m.router && m.member && m.consent instanceof Set ? m : null;
}
const memberMay = (purpose) => {
  const p = PAID_PURPOSES[purpose];
  return Boolean(MEMBER && p && MEMBER.consent.has(p.consent));
};
async function memberReply(sent, maxTokens) {
  const purpose = PURPOSE.getStore() ?? "other";
  if (!memberMay(purpose)) return null;
  try {
    const r = await MEMBER.router.route(
      { member: MEMBER.member, workload: PAID_PURPOSES[purpose].workload, question: promptQuestion(sent), input: sent, source: sent, maxOutputTokens: Math.max(300, Math.min(4000, maxTokens)) },
      { validate: (v) => (typeof v === "string" && v.trim() ? v : null) },
    );
    if (r.tier !== 3) return null;
    note("member", "member");
    return String(r.value);
  } catch {
    return null;
  }
}
let MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";

// ---------------------------------------------------------------------------
// What was asked of the providers, counted: every HTTP request to a model,
// apart from the questions it answered. A question put to the model is not
// one request: a page's list questions go in one, a 429 is waited out and
// asked again, a busy model is retried, another model is asked in its
// place. The rounds kept only the questions; this is the rest (apply.mjs
// folds it into each lane's record; modeluse.mjs reads it). Counts only:
// no prompt, reply, key or model name is kept here.
//
// What each request was for: "answer" (a written answer), "pick" (choices
// from lists), "facts" (the latest job read off the resume), "writing"
// (resumes, letters, notes and titles through geminiForTitles).
// ---------------------------------------------------------------------------
const PURPOSE = new AsyncLocalStorage();
const REQUESTS = { requests: 0, ok: 0, refused429: 0, busy: 0, failed: 0, second: 0, spentPauses: 0, lists: 0, byPurpose: {} };
const LISTENERS = new Set();
function note(event, provider) {
  const purpose = PURPOSE.getStore() ?? "other";
  if (event === "request") {
    REQUESTS.requests++;
    REQUESTS.byPurpose[purpose] = (REQUESTS.byPurpose[purpose] ?? 0) + 1;
    if (provider !== "gemini") REQUESTS.second++;
  } else if (event === "ok") REQUESTS.ok++;
  else if (event === "429") REQUESTS.refused429++;
  else if (event === "busy") REQUESTS.busy++;
  else if (event === "failed") REQUESTS.failed++;
  else if (event === "pause") REQUESTS.spentPauses++;
  else if (event === "list") REQUESTS.lists++;
  for (const f of LISTENERS) { try { f({ event, provider, purpose }); } catch { /* a listener never stops a request */ } }
}
/** The counts of this process so far (a copy). */
export function modelRequests() {
  return { ...REQUESTS, byPurpose: { ...REQUESTS.byPurpose } };
}
/** Called with { event, provider, purpose } on each request and each answer to one; returns the way to stop. */
export function onModelRequest(f) {
  LISTENERS.add(f);
  return () => LISTENERS.delete(f);
}
/** For tests: as at the start of a run. */
export function resetModelRequests() {
  Object.assign(REQUESTS, { requests: 0, ok: 0, refused429: 0, busy: 0, failed: 0, second: 0, spentPauses: 0, lists: 0, byPurpose: {} });
}
const asFor = (purpose, f) => PURPOSE.run(purpose, f);

/**
 * A box that wants one fact (a link, a number, a name, a date, an address)
 * and not prose: never written by the model. A paragraph once went into a
 * LinkedIn box; the writer without a model already refused these
 * (ats.mjs composeAnswer), and the model was still asked first. A link, a
 * postcode or pay whatever the wording; a name, a date, a place, a phone,
 * an email or a website only in a short label ("Name", "Start date",
 * "Website"), so that "how would you address a customer's complaint" is
 * still a question.
 */
const ONE_FACT_ALWAYS = /linkedin|github|\bur[li]\b|profile link|\bzip\b|\bpostal\b|\bsalary\b|compensation/;
const ONE_FACT_SHORT = /portfolio|\bwebsite\b|\bphone\b|\be-?mail\b|\bdates?\b|\bname\b|\baddress\b|\bcity\b|\bstate\b|\bcountry\b/;
export function oneFactBox(label) {
  const q = String(label ?? "").toLowerCase();
  if (ONE_FACT_ALWAYS.test(q)) return true;
  return ONE_FACT_SHORT.test(q) && q.split(/\s+/).filter(Boolean).length <= 6;
}

/**
 * Does this question's answer depend on WHICH company is asking?
 *
 * Erring toward "yes" only costs an extra model call. Erring toward "no"
 * sends the wrong company's name to an employer.
 */
export function isEmployerSpecific(question, company) {
  const q = (question || "").toLowerCase();

  if (company) {
    const words = company.toLowerCase()
      .replace(/\b(inc|llc|ltd|corp|corporation|company|co|group|holdings)\b/g, "")
      .split(/[^a-z0-9]+/).filter((w) => w.length > 2);
    if (words.some((w) => q.includes(w))) return true;
  }

  // Phrases that point at the employer asking, rather than at the candidate.
  // Matched as regex so an adjective can sit in the middle: "this role" has
  // to catch "this specific role" and "this particular position" too, which
  // plain substring matching misses.
  const pointsAtEmployer = [
    /\bthis\s+(?:\w+\s+){0,2}(role|position|job|team|company|opportunity|organi[sz]ation|firm)\b/,
    /\bour\s+(?:\w+\s+){0,2}(company|team|mission|values|culture|organi[sz]ation|firm)\b/,
    /\bwork(?:ing)?\s+(?:here|for us|with us)\b/,
    /\bjoin\s+(?:us|our)\b/,
    /\babout\s+us\b/,
    /\bwhy\s+us\b/,
    /\b(interested|drawn|attracted)\s+(?:in|to)\s+this\b/,
    /\bgood\s+fit\s+for\s+this\b/,
    /\bwhy\s+(?:do|are|would)\s+you\b.*\b(here|this|us|our)\b/,
  ];

  return pointsAtEmployer.some((re) => re.test(q));
}

// "The model is overloaded" — Google's own wording — is a 503 that clears on
// its own in a second or two. Without a retry it leaves every open-ended
// question on a form unanswered, which parks the whole application.
const TRANSIENT = new Set([408, 500, 502, 503, 504, 522, 524, 525]);

// Models that have answered 429, and when. A per-minute limit clears in a
// minute, so one is tried again after that; a daily limit will simply say
// 429 again and be set aside again.
const SPENT = new Map();
let OFFERED = null;

/** The text models this key may call, as Google lists them — never a guess. */
async function offeredModels(apiKey) {
  if (OFFERED) return OFFERED;
  OFFERED = [];
  try {
    // A read of the models offered, not a request for an answer: counted apart.
    note("list", "gemini");
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", {
      headers: { "x-goog-api-key": apiKey },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) {
      const j = await res.json();
      OFFERED = (j.models ?? [])
        .filter((m) => (m.supportedGenerationMethods ?? []).includes("generateContent"))
        .map((m) => String(m.name ?? "").replace(/^models\//, ""))
        // The quick general-purpose ones; not speech, image, embedding or
        // experimental variants.
        .filter((n) => /^gemini-/.test(n) && /flash/.test(n) && !/tts|image|audio|live|embed|vision|exp|thinking|native|robotics|computer/.test(n))
        // Plain "flash" before "flash-lite", newest version first.
        .sort((a, b) => Number(/lite/.test(a)) - Number(/lite/.test(b)) || b.localeCompare(a, undefined, { numeric: true }));
    }
  } catch {
    /* no list; there is nothing to fall back to */
  }
  return OFFERED;
}

async function anotherModel(apiKey) {
  SPENT.set(MODEL, Date.now());
  const list = await offeredModels(apiKey);
  return list.find((m) => !SPENT.has(m) || Date.now() - SPENT.get(m) > 70_000) ?? null;
}

// How many times one request may be handed to another model before it is
// given up. Without a limit, a day when every free model is busy turns into
// a loop: each becomes eligible again after its minute, and the request
// goes round them for ever while the job it belongs to waits.
const MAX_HOPS = 5;

async function geminiOnly(prompt, apiKey, maxTokens = 600, attempt = 0, temperature = 0.6, hops = 0) {
  note("request", "gemini");
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // The key goes in a header, never in the URL. Query strings end up in
        // proxy logs, error reports and the GitHub Actions run log, and this
        // one runs in CI where that log is retained.
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature, maxOutputTokens: maxTokens },
      }),
      // Without a limit a request that never answers is held for five
      // minutes by the runtime's own default, and one such request took five
      // of the twelve minutes an application is allowed.
      signal: AbortSignal.timeout(90_000),
    },
  ).catch((e) => { note("failed", "gemini"); throw e; });
  if (res.status === 429) note("429", "gemini");
  else if (TRANSIENT.has(res.status)) note("busy", "gemini");
  else if (!res.ok) note("failed", "gemini");
  else note("ok", "gemini");
  if (res.status === 429) {
    // The free tier counts each model separately, and a key with no billing
    // on it cannot be charged — past its allowance a model simply answers
    // 429. So when one is used up, ask the next free one instead of giving
    // up: same key, same cost of nothing, and the work still gets done.
    const next = hops < MAX_HOPS ? await anotherModel(apiKey) : null;
    if (next) {
      console.warn(`[answers] ${MODEL} is at its free limit for now; using ${next}.`);
      MODEL = next;
      return geminiOnly(prompt, apiKey, maxTokens, attempt, temperature, hops + 1);
    }
    throw new Error("RATE_LIMIT");
  }

  if (TRANSIENT.has(res.status) && attempt < 3) {
    const wait = 1500 * 2 ** attempt;
    console.warn(`[answers] Gemini ${res.status}; retrying in ${wait}ms.`);
    await new Promise((r) => setTimeout(r, wait));
    return geminiOnly(prompt, apiKey, maxTokens, attempt + 1, temperature, hops);
  }

  // Google's deprecation error names the model to move to, so one retry
  // recovers by itself instead of leaving every open-ended question unanswered
  // until someone reads the run log.
  if (res.status === 404) {
    const detail = await res.clone().text().catch(() => "");
    const next = (detail.match(/models\/([a-z0-9][a-z0-9.\-]*)/g) || [])
      .map((m) => m.replace("models/", ""))
      .find((m) => m !== MODEL);
    if (next) {
      console.warn(
        `[answers] ${MODEL} has been retired; Google suggests ${next}. Retrying — ` +
          `set GEMINI_MODEL=${next} to make this permanent.`,
      );
      // A retired model is not asked again this run, however the list reads.
      SPENT.set(MODEL, Infinity);
      MODEL = next;
      return geminiOnly(prompt, apiKey, maxTokens, attempt, temperature, hops + 1);
    }
  }

  // Still overloaded after the retries: that model is busy, not the service.
  // Another free one is asked before the job goes without.
  if (TRANSIENT.has(res.status)) {
    const next = hops < MAX_HOPS ? await anotherModel(apiKey) : null;
    if (next) {
      console.warn(`[answers] ${MODEL} is still answering ${res.status}; using ${next}.`);
      MODEL = next;
      // One quick retry on the next model, not the full three.
      return geminiOnly(prompt, apiKey, maxTokens, 2, temperature, hops + 1);
    }
  }

  if (!res.ok) {
    // Include the body. A 404 means the model name is wrong or no longer
    // offered on this key's tier, and Google's free-tier model list changes;
    // without the body all you see is "answers stopped working", which looks
    // identical to the quota running out and needs a different fix.
    const detail = await res.text().catch(() => "");

    // One failure is worth naming outright, because the fix is not obvious.
    // AI Studio now issues keys beginning "AQ." instead of the older "AIza",
    // and the generative-language REST endpoint rejects that token type.
    if (/ACCESS_TOKEN_TYPE_UNSUPPORTED/.test(detail)) {
      throw new Error(
        "Gemini rejected the key's TYPE, not its value. Keys beginning \"AQ.\" " +
          "are not accepted by this endpoint. Create an AIza-format key — in " +
          "Google Cloud Console, enable the Generative Language API and make " +
          "an API key there — and replace GEMINI_API_KEY with it.",
      );
    }
    throw new Error(`Gemini HTTP ${res.status} (model=${MODEL}) ${detail.slice(0, 300)}`);
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("empty response");
  return text.trim();
}

// --------------------------------------------------------------------------
// A second free model, for the hours the first has none left to give.
// --------------------------------------------------------------------------
// One night every free Gemini model was at its limit by eleven, and until
// three in the morning every list question on every form went unanswered.
// Groq and OpenRouter each give a free allowance of their own on a key of
// their own, and both speak the same plain chat protocol. Where a key for
// either is set, a request Gemini cannot take is put to it instead: same
// prompt, same checks on the reply afterwards, and still nothing to pay.
// (The fall-back order and the protocol follow billmal071/job-agent, MIT.)
// A model on the machine itself, where one is running: Ollama, llama.cpp's
// server, LM Studio and the like all speak the same chat protocol on a local
// port. LOCAL_AI_URL names it ("http://127.0.0.1:11434/v1" for Ollama) and
// LOCAL_AI_MODEL which model; with LOCAL_AI_FIRST=1 it is asked before
// anything outside, and with no Gemini key at all it is the only one asked.
// Nothing leaves the machine, and there is nothing to pay or run out of.
const LOCAL = {
  name: "the local model",
  key: () => (process.env.LOCAL_AI_URL ? "local" : ""),
  get base() { return String(process.env.LOCAL_AI_URL ?? "").replace(/\/+$/, ""); },
  model: () => process.env.LOCAL_AI_MODEL,
  prefer: /./,
};
// Every caller in this system hands over GEMINI_API_KEY and does nothing
// without one. Where only a local model is set, the stand-in is put there,
// so that none of them needs to know.
if (!process.env.GEMINI_API_KEY && process.env.LOCAL_AI_URL) process.env.GEMINI_API_KEY = "local";
export const localOnly = () => Boolean(process.env.LOCAL_AI_URL) && (process.env.GEMINI_API_KEY === "local" || process.env.LOCAL_AI_FIRST === "1");
/** The key callers hand to this module: Gemini's, or a stand-in where only a local model is set. */
export function modelKey() {
  // "member": no shared Gemini key here, and the member has keys of their own (keychain.mjs), asked first.
  return process.env.GEMINI_API_KEY || (process.env.LOCAL_AI_URL ? "local" : "") || (hasMemberKeys() ? "member" : "");
}

const SECOND = [
  LOCAL,
  { name: "groq", key: () => process.env.GROQ_API_KEY, base: "https://api.groq.com/openai/v1", model: () => process.env.GROQ_MODEL, prefer: /llama.*70b|versatile/i },
  // Cerebras (owner, 6 Dec 2026: one free key per provider, never several of one): OpenAI-shaped, its own free allowance.
  { name: "cerebras", key: () => process.env.CEREBRAS_API_KEY, base: "https://api.cerebras.ai/v1", model: () => process.env.CEREBRAS_MODEL, prefer: /llama-?3\.3-70b|gpt-oss-120b|qwen-3-235b/i },
  // OpenRouter's free models only (its list, filtered to ":free" below). NVIDIA's Nemotron 3 Ultra first (owner, 6 Dec
  // 2026: "can we integrate or use that"): a 550B open model, free there (nvidia/nemotron-3-ultra-550b-a55b:free); its
  // free endpoint logs what it is sent, and nothing that identifies a member is ever sent (the kinds kept back below).
  { name: "openrouter", key: () => process.env.OPENROUTER_API_KEY, base: "https://openrouter.ai/api/v1", model: () => process.env.OPENROUTER_MODEL, prefer: /nemotron-3-ultra/i },
  // Cloudflare Workers AI (owner, 6 Dec 2026): its OpenAI-shaped endpoint under the account
  // (developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility); it lists no models there, so the
  // named one is asked (CLOUDFLARE_MODEL, else Llama 3.3 70B). Both the token and the account are needed.
  {
    name: "cloudflare",
    key: () => (process.env.CLOUDFLARE_AI_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID ? process.env.CLOUDFLARE_AI_TOKEN : ""),
    get base() { return `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(String(process.env.CLOUDFLARE_ACCOUNT_ID ?? "").trim())}/ai/v1`; },
    model: () => process.env.CLOUDFLARE_MODEL || "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    prefer: /llama-3\.3-70b/i,
  },
];
const SECOND_MODELS = new Map();
const SECOND_SPENT = new Map();
// A model of a second provider that answered 429 or could not be used, until when: `${provider} ${model}` -> ms.
const SECOND_MODEL_SPENT = new Map();
// How many of a provider's models are tried for one request at most.
const SECOND_MODELS_MAX = 6;

/**
 * A provider's chat models in the order they are asked (5 Dec 2026: every free Gemini model was at its limit by the
 * afternoon, Groq answered one question on its one model and then refused for the day, and two members' rounds sent
 * 1 of 240 with every employer question left blank). Groq, like Gemini, gives each model an allowance of its own, so
 * a model at its limit hands the request to the next: the large general models first, the small fast ones last.
 * Never a model for speech, safety screening, images or tools. Pure.
 */
export function rankSecondModels(ids = [], prefer = /./) {
  const usable = [...new Set((ids ?? []).map((id) => String(id ?? "")).filter(Boolean))]
    .filter((id) => !/whisper|guard|tts|embed|vision|audio|image|compound|playai|orpheus|allam|safeguard|distil|transcri|speech|moderation/i.test(id));
  const tier = (id) =>
    prefer.test(id) ? 0
      : /kimi|maverick|llama-?4|scout/i.test(id) ? 1
      : /gpt-oss-120b|qwen|deepseek|mistral|gemma|llama/i.test(id) && !/\b8b\b|-8b|instant|1b|3b/i.test(id) ? 2
      : /\b8b\b|-8b|instant/i.test(id) ? 4
      : 3;
  return usable.sort((a, b) => tier(a) - tier(b) || a.localeCompare(b));
}

/** Which of a provider's models to ask, in order: the one named first, then the ones it offers now. */
async function secondModels(p, key = p.key(), base = p.base) {
  if (SECOND_MODELS.has(p.name)) return SECOND_MODELS.get(p.name);
  const named = p.model();
  let offered = [];
  try {
    note("list", p.name === "the local model" ? "local" : "second");
    const res = await fetch(`${base}/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) });
    const ids = ((await res.json())?.data ?? []).map((m) => String(m.id ?? "")).filter(Boolean);
    // OpenRouter lists paid models beside free ones; only a free one is ever chosen there.
    offered = rankSecondModels(p.name === "openrouter" ? ids.filter((id) => /:free$/i.test(id)) : ids, p.prefer);
  } catch {
    /* the list did not come: the named model alone, where there is one */
  }
  const list = [...new Set([...(named ? [named] : []), ...offered])].slice(0, SECOND_MODELS_MAX);
  SECOND_MODELS.set(p.name, list);
  return list;
}

/** A reply's own text, without a reasoning model's thinking (Qwen writes it into the reply between think tags). Pure. */
export function replyText(content) {
  return String(content ?? "").replace(/<think>[\s\S]*?(<\/think>|$)/gi, "").trim();
}

/** Whether a second free model is there to ask at all. */
export function hasSecondModel() {
  return SECOND.some((p) => p.key() || (p.name !== "the local model" && hasMemberKeys(p.name)));
}

/** The keys one provider is asked with in a scope: the member's own (each not resting), or the shared one. */
function keysOf(p, scope) {
  if (scope === "member") {
    if (p.name === "the local model") return [];
    return memberKeys(p.name).map((e) => ({
      id: e.id,
      key: e.key,
      own: true,
      base: p.name === "cloudflare" ? `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(String(e.account ?? ""))}/ai/v1` : p.base,
    }));
  }
  return p.key() ? [{ id: p.name, key: p.key(), own: isOwn(p.name === "the local model" ? "local" : p.name), base: p.base }] : [];
}

async function secondOpinion(prompt, maxTokens, temperature, scope = "shared") {
  for (const p of SECOND) for (const k of keysOf(p, scope)) {
    const member = scope === "member";
    if (Date.now() - (SECOND_SPENT.get(k.id) ?? 0) < 60_000) continue;
    // provision.mjs: a shared key not while revoked or cooling down, and only within the person's share; a member's
    // own key is theirs alone (keychain.mjs rests it when spent).
    const pid = p.name === "the local model" ? "local" : p.name;
    if (!member && (!available(pid) || !withinShare(pid))) continue;
    const models = await secondModels(p, k.key, k.base);
    let refused = 0;
    let longestWaitS = 0;
    for (const model of models) {
      const tag = `${k.id} ${model}`;
      if (Date.now() < (SECOND_MODEL_SPENT.get(tag) ?? 0)) { refused++; continue; }
      try {
        await pace(pid, { own: member || k.own });
        note("request", p.name === "the local model" ? "local" : "second");
        const res = await fetch(`${k.base}/chat/completions`, {
          method: "POST",
          headers: { Authorization: `Bearer ${k.key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }], max_tokens: maxTokens, temperature }),
          signal: AbortSignal.timeout(90_000),
        }).catch((e) => { recordOutcome(pid, "timeout"); throw e; });
        if (res.status === 429) {
          // This model's allowance (by the minute or by the day): rested as long as the provider asks, and the next one asked.
          note("429", "second");
          const waitS = Math.min(Number(res.headers?.get?.("retry-after")) || 60, 6 * 3600);
          longestWaitS = Math.max(longestWaitS, waitS);
          SECOND_MODEL_SPENT.set(tag, Date.now() + Math.max(60, waitS) * 1000);
          refused++;
          continue;
        }
        if (!member) recordOutcome(pid, res.status, { retryAfterS: Number(res.headers?.get?.("retry-after")) || 0 });
        // A member's key refused outright (revoked, wrong): rests a day; the next of theirs, then the shared, answer.
        if (member && (res.status === 401 || res.status === 403)) { restKey(k.id, 24 * 3600); break; }
        if (!res.ok) {
          note(TRANSIENT.has(res.status) ? "busy" : "failed", "second");
          // A model retired, renamed or not for chat is not asked again this run; a busy one in a minute.
          SECOND_MODEL_SPENT.set(tag, TRANSIENT.has(res.status) ? Date.now() + 60_000 : Infinity);
          continue;
        }
        note("ok", "second");
        if (!member) spend(pid);
        const text = replyText((await res.json())?.choices?.[0]?.message?.content);
        if (!text) continue;
        if (!SECOND_SAID.has(k.id)) { SECOND_SAID.add(k.id); console.warn(member ? `[answers] the member's own ${p.name} key is answering.` : localOnly() ? `[answers] ${p.name} is answering.` : `[answers] Gemini has no free allowance left for now; ${p.name} is answering instead.`); }
        if (refused && !SECOND_SAID.has(tag)) { SECOND_SAID.add(tag); console.warn(`[answers] ${p.name}: ${refused} model(s) at their free limit; ${model} answered.`); }
        return text;
      } catch {
        note("failed", "second");
        /* this one did not answer; the next is asked */
      }
    }
    // Every model on this key at its limit: a shared provider rests as long as the shortest of them asked, at least a
    // minute; a member's own key rests as long as its provider asked, and the next key is asked.
    if (models.length && refused >= models.length) {
      if (member) restKey(k.id, Math.max(60, longestWaitS));
      else recordOutcome(pid, 429, { retryAfterS: Math.min(longestWaitS, 3600) });
      SECOND_SPENT.set(k.id, Date.now());
    }
  }
  return null;
}

/**
 * The member's own keys, every one, before any shared key (keychain.mjs; owner, 6 Dec 2026): their Gemini keys in
 * their order, then their keys of the other providers. A key spent or refused rests and the next is asked. Null where
 * the member has none, or none answered: the shared keys then, as before.
 */
async function memberFirst(prompt, maxTokens, temperature) {
  if (!hasMemberKeys()) return null;
  for (const k of memberKeys("gemini")) {
    try {
      await pace("gemini", { own: true });
      return await geminiOnly(prompt, k.key, maxTokens, 0, temperature, 0);
    } catch (e) {
      const why = String(e?.message ?? e);
      restKey(k.id, /RATE_LIMIT|\b429\b/.test(why) ? 3600 : /HTTP 40[13]\b|API key not valid|PERMISSION_DENIED/i.test(why) ? 24 * 3600 : 120);
    }
  }
  return await secondOpinion(prompt, maxTokens, temperature, "member");
}
const SECOND_SAID = new Set();
/** For tests: the second providers' model lists and rests, as at the start of a run. */
export function resetSecond() {
  SECOND_MODELS.clear(); SECOND_SPENT.clear(); SECOND_MODEL_SPENT.clear(); SECOND_SAID.clear();
}

// Every free model spent: Gemini's, and the second ones where their keys are
// set, each answered 429. Until the pause is over, nothing more is put to
// any of them in this run: each question would only wait its 13 seconds and
// be refused again, and a form with twenty list questions spent minutes on
// it. A question that needed the model is then left unanswered, never
// guessed, and its application waits (apply.mjs AI_SPENT_MARK).
let SPENT_UNTIL = 0;
const SPENT_PAUSE_MS = () => Math.max(60_000, Number(process.env.AI_SPENT_PAUSE_MS) || 5 * 60_000);
/** Whether every free model was at its limit within the pause. */
export function modelSpent(now = Date.now()) {
  return now < SPENT_UNTIL;
}
export function markSpent() {
  if (!modelSpent()) note("pause", "all");
  if (!modelSpent()) console.warn(`[answers] every free model is at its limit; nothing more is asked of them for ${Math.round(SPENT_PAUSE_MS() / 60_000)} min, and questions that need one are left for later.`);
  SPENT_UNTIL = Date.now() + SPENT_PAUSE_MS();
}
/** For tests: as at the start of a run. */
export function resetSpent() {
  SPENT_UNTIL = 0;
}

// ---------------------------------------------------------------------------
// The boundary every model request passes (provision.mjs, deident.mjs).
// ---------------------------------------------------------------------------
let FACTS = [];
/** apply.mjs, once a round: the person's identifiers, kept here to be replaced before anything leaves. */
export function usePersonalFacts(profile) {
  FACTS = personalFacts(profile);
  return FACTS.length;
}
const PRIVACY = { deidentified: 0, replaced: 0, cut: 0, sensitiveRefused: 0, cacheHits: 0, unrestorable: 0 };
/** Counts of what the boundary did this round (never a value). */
export const privacyCounts = () => ({ ...PRIVACY });

async function gemini(prompt, apiKey, maxTokens = 600, attempt = 0, temperature = 0.6, hops = 0) {
  // A question of a sensitive kind is the person's to answer: never sent.
  if (boundaryRefuses(promptQuestion(prompt))) {
    PRIVACY.sensitiveRefused++;
    throw new Error("SENSITIVE: left for the person");
  }
  const d = deidentify(prompt, FACTS);
  if (d.replaced || d.cut) { PRIVACY.deidentified++; PRIVACY.replaced += d.replaced; PRIVACY.cut += d.cut; }
  const sent = d.replaced ? `${PLACEHOLDER_RULE}\n\n${d.text}` : d.text;
  // The same request with the same settings, in this person's round, is answered once.
  const key = temperature <= 0.3 ? cacheKey(memberActAs() || "owner", sent, maxTokens, temperature) : null;
  const hit = key ? cached(key) : null;
  if (hit !== null) { PRIVACY.cacheHits++; return reidentify(hit, d.map); }
  let reply;
  // Every free model spent within the pause: only the member's own provider, where they allowed it.
  if (modelSpent() && memberMay(PURPOSE.getStore())) {
    reply = await memberReply(sent, maxTokens);
    if (reply === null) throw new Error("RATE_LIMIT");
  } else {
    try {
      reply = await geminiRouted(sent, apiKey, maxTokens, attempt, temperature, hops);
    } catch (e) {
      // The free ones could not answer: the member's own provider, where allowed; else as before.
      const paid = await memberReply(sent, maxTokens);
      if (paid === null) throw e;
      reply = paid;
    }
  }
  const back = reidentify(reply, d.map);
  if (leftoverPlaceholder(back)) {
    PRIVACY.unrestorable++;
    throw new Error("the reply kept a placeholder that is not the person's");
  }
  if (key) remember(key, reply);
  return back;
}

async function geminiRouted(prompt, apiKey, maxTokens = 600, attempt = 0, temperature = 0.6, hops = 0) {
  // The member's own keys first, every one (keychain.mjs), then the shared ones below, as before.
  {
    const mine = await memberFirst(prompt, maxTokens, temperature);
    if (mine !== null) return mine;
  }
  // No shared Gemini key here, only the member's (all spent above): the shared second providers, if any.
  if (apiKey === "member") {
    const other = await secondOpinion(prompt, maxTokens, temperature);
    if (other === null) throw new Error("RATE_LIMIT");
    return other;
  }
  // The machine's own model first, where that is what has been asked for;
  // only if it gives nothing is anything outside asked, and only with a key.
  if (localOnly()) {
    const own = await secondOpinion(prompt, maxTokens, temperature);
    if (own !== null) return own;
    if (process.env.GEMINI_API_KEY === "local" || apiKey === "local") throw new Error("the local model gave no answer");
  }
  // provision.mjs: Gemini is skipped while revoked or cooling down, and its
  // shared key past the person's share; the next free provider is asked.
  const skipped = apiKey !== "local" && (outOfService("gemini") || !withinShare("gemini"));
  try {
    if (skipped) throw new Error("RATE_LIMIT");
    if (apiKey !== "local") await pace("gemini", { own: isOwn("gemini") });
    const text = await geminiOnly(prompt, apiKey, maxTokens, attempt, temperature, hops);
    if (apiKey !== "local") { recordOutcome("gemini", 200); spend("gemini"); }
    return text;
  } catch (e) {
    // Only where Gemini is spent or not answering — a reply it did give is
    // never swapped for another model's.
    const why = String(e?.message ?? e);
    // What Gemini's real answer said about it (never our own skip): 401/403 revoked, 429 quota, 5xx or none an outage.
    if (apiKey !== "local" && !skipped) {
      const status = /HTTP (40[13])\b/.exec(why)?.[1] ?? (/RATE_LIMIT/.test(why) ? 429 : /HTTP (5\d\d)\b/.exec(why)?.[1] ?? (/timeout|aborted|fetch failed|ECONN|ENOTFOUND|socket/i.test(why) ? "timeout" : 0));
      if (status) recordOutcome("gemini", status);
    }
    if (!hasSecondModel() || !/RATE_LIMIT|\b(429|500|502|503|504)\b|HTTP 40[13]\b|timeout|aborted/i.test(why)) throw e;
    const other = await secondOpinion(prompt, maxTokens, temperature);
    if (other === null) throw e;
    return other;
  }
}


const PROMPT = `You are answering one question on a job application, as the candidate.

RULES
- Write in first person, as the candidate. Never mention being an AI.
- Use ONLY facts present in the resume. Never invent an employer, a job title,
  a date, a degree, a certification, a metric or a skill.
- Be specific to THIS job: name something real from the posting and connect it
  to something real from the resume.
- Plain prose. No bullet points, no headings, no markdown, no placeholders
  like [Company] — write the actual name.
- No throat-clearing. Do not open with "I am excited" or "I am passionate".
  Start with substance.
- {LENGTH}
- {FENCE}

Return ONLY the answer text. Nothing before or after it.

COMPANY: {COMPANY}
ROLE: {TITLE}

JOB POSTING:
{POSTING}

CANDIDATE RESUME:
{RESUME}

QUESTION:
{QUESTION}`;

/** Rough length guidance from the form's own field limit. */
function lengthRule(maxLength) {
  if (maxLength && maxLength < 300) return "Two sentences at most. The field is short.";
  if (maxLength && maxLength < 800) return "Three or four sentences.";
  return "Four to six sentences. One tight paragraph.";
}

/**
 * Produce an answer for one open-ended question.
 *
 * Returns { answer, cacheable } or null if it could not be generated.
 * Caching is the caller's job, but `cacheable` tells it whether storing this
 * answer would be safe.
 */
export async function generateAnswer({
  question, job, resume, profile, apiKey, maxLength,
}) {
  if (!apiKey) return null;
  if (!question || question.length < 5) return null;
  // A box for one fact is never given prose, by the model or anyone.
  if (oneFactBox(question)) return null;
  // A question of a sensitive or protected kind is the person's own, never a model's (deident.mjs, airouter.mjs).
  if (boundaryRefuses(question)) return null;
  // Every free model spent within the pause: the caller writes one without (unless the member allowed their own provider for answers).
  if (modelSpent() && !memberMay("answer")) return null;

  const specific = isEmployerSpecific(question, job?.company);

  const prompt = PROMPT
    .replace("{LENGTH}", lengthRule(maxLength))
    .replace("{FENCE}", FENCE_RULE)
    .replace("{COMPANY}", () => asInformation(job?.company || "the company", 80))
    .replace("{TITLE}", () => asInformation(job?.title || "this role", 120))
    // The posting and the question are somebody else's words: fenced, and
    // with anything addressed to a program taken out (untrusted.mjs).
    .replace("{POSTING}", () => fenced("POSTING", job?.description || "No posting text available.", 3000))
    .replace("{RESUME}", () => (resume || "").slice(0, 4000))
    .replace("{QUESTION}", () => fenced("QUESTION", question, 600));
  if (ordersIn(job?.description) || ordersIn(question)) console.warn("[answers] the posting or the question carries words addressed to a program; they were left out of what the model reads.");

  let text;
  try {
    text = await asFor("answer", () => gemini(prompt, apiKey, maxLength && maxLength < 400 ? 300 : 700));
  } catch (e) {
    // Returning null is right — the field is left for a human rather than
    // filled with something invented. But say why, once per failure, in the
    // run log. Silence here is indistinguishable from "no open-ended
    // questions on this form", and the two need completely different fixes:
    // a daily quota runs out and recovers tomorrow, a wrong model name never
    // recovers at all.
    const why = String(e?.message ?? e);
    if (why === "RATE_LIMIT") markSpent();
    console.warn(
      why === "RATE_LIMIT"
        ? "[answers] Gemini daily quota reached — leaving this question for a human."
        : `[answers] could not write an answer: ${why}`,
    );
    return null;
  }

  // Strip anything that reads as a model preamble or markdown leaking through.
  let answer = text
    .replace(/^(here'?s?|here is|sure[,!]?|certainly[,!]?)[^\n]*\n+/i, "")
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/\*\*/g, "")
    .replace(/^#+\s*/gm, "")
    .trim();

  if (maxLength && answer.length > maxLength) {
    // Cut at a sentence boundary rather than mid-word.
    const cut = answer.slice(0, maxLength);
    const lastStop = Math.max(cut.lastIndexOf("."), cut.lastIndexOf("!"), cut.lastIndexOf("?"));
    answer = lastStop > maxLength * 0.5 ? cut.slice(0, lastStop + 1) : cut.trim();
  }

  if (answer.length < 20) return null;

  // A fabrication guard that is cheap and catches the common case: if the
  // model named a company that is neither the employer nor in the resume,
  // something was invented.
  const named = answer.match(/\b[A-Z][a-zA-Z]{2,}(?:\s+[A-Z][a-zA-Z]{2,})?\b/g) || [];
  const resumeLower = (resume || "").toLowerCase();
  const companyLower = (job?.company || "").toLowerCase();
  const suspicious = named.filter((n) => {
    const l = n.toLowerCase();
    if (l.length < 4) return false;
    if (companyLower.includes(l) || l.includes(companyLower)) return false;
    if (resumeLower.includes(l)) return false;
    if ((job?.title || "").toLowerCase().includes(l)) return false;
    return /\b(Inc|LLC|Corp|Technologies|Solutions|Systems|Group)\b/.test(n);
  });
  if (suspicious.length) return null;   // let a human handle it rather than risk it
  // An address, a link or a number that is not the candidate's own, or an
  // answer about prompts and instructions: not used.
  if (!soundAnswer(answer, `${resume || ""} ${JSON.stringify(profile ?? {})}`)) return null;

  return { answer, cacheable: !specific };
}

// The rules a model picks by, the same for one question and for several.
// Never a default about the person: where the resume does not show it, a
// fact about them (an employer they worked for, a relative, a conflict, an
// agreement, a dismissal) and anything they want or are willing to do is
// UNKNOWN, and the question goes to the person.
const PICK_RULES =
  `1. If the resume states the answer, use it.\n` +
  `2. If the question asks whether the candidate holds a specific licence, ` +
  `certification or degree and the resume does not show it, choose the ` +
  `answer that says they do not.\n` +
  `3. If the question asks for a level or an amount (years, team size, ` +
  `proficiency) and the resume gives no figure, choose the most modest ` +
  `answer the resume can support.\n` +
  `4. If the question concerns race, ethnicity, gender, sexual orientation, ` +
  `disability, veteran status, religion, age, criminal history, ` +
  `immigration status, a security clearance, whether the candidate worked ` +
  `for or with an organisation before, a relative or relationship, a ` +
  `conflict of interest, a non-compete or other agreement, being dismissed ` +
  `or asked to resign, or a willingness or preference of the candidate, ` +
  `answer UNKNOWN.\n` +
  `5. If you are not sure, answer UNKNOWN.\n\n`;

/**
 * Choose one of the employer's own options, grounded in the resume.
 *
 * Constrained on purpose: the model is given the list and told to answer
 * with one of them or with UNKNOWN, and the caller then checks the reply
 * really is one of them. A free-text answer here would be a fabrication
 * going to an employer under someone's name; a wrong pick from a list the
 * employer wrote is at least an answer to the question they asked.
 */
export async function chooseOption({ question, options, resume, apiKey }) {
  if (!apiKey || !question || !options?.length || !resume) return null;
  if (boundaryRefuses(question)) return null; // never a model's to pick (deident.mjs, airouter.mjs)
  if (modelSpent()) throw new Error("RATE_LIMIT");

  const list = options.slice(0, 30).map((o, i) => `${i + 1}. ${o}`).join("\n");
  // One call that reads the answer off the resume or applies the ordinary
  // rule for the kind of question it is (PICK_RULES): never a default about
  // the person, which is theirs to give.
  const prompt =
    `You are filling in a job application form on behalf of the candidate ` +
    `whose resume appears below. Choose the answer the candidate would ` +
    `truthfully give.\n\n` +
    `${FENCE_RULE}\n\n` +
    `Question:\n${fenced("QUESTION", question, 600)}\n\n` +
    `Allowed answers:\n${list}\n\n` +
    `Rules, in order:\n` +
    PICK_RULES +
    `Reply with exactly one of the allowed answers, copied word for word, or ` +
    `UNKNOWN. Do not explain. Do not add anything else.\n\n` +
    `RESUME:\n${String(resume).slice(0, 6000)}`;

  // Room to answer: a model that thinks before it writes spends part of this
  // on the thinking, and sixty tokens left some replies empty.
  let text;
  try {
    text = await asFor("pick", () => gemini(prompt, apiKey, 512, 0, 0));
  } catch (e) {
    // The free tier is a few requests a minute and four applications fill in
    // side by side. One wait is cheaper than an unanswered question.
    if (String(e?.message ?? e) !== "RATE_LIMIT") throw e;
    await new Promise((r) => setTimeout(r, 13_000));
    text = await asFor("pick", () => gemini(prompt, apiKey, 512, 0, 0)).catch((again) => {
      if (String(again?.message ?? again) === "RATE_LIMIT") markSpent();
      throw again;
    });
  }
  const reply = String(text ?? "").trim().replace(/^["']|["']$/g, "").replace(/^\d+\.\s*/, "");
  if (!reply || /^unknown\b/i.test(reply)) return null;
  // As one of the list's own lines where the reply plainly names one
  // ("5+" for "5+ years"); otherwise as it came, for the caller to refuse.
  return optionFromReply(options.slice(0, 30), reply) ?? reply;
}

/**
 * Several pick-one questions of one page, in one call: the same rules as
 * chooseOption, each question with its own numbered list, one reply line a
 * question ("2: Bachelor's Degree" or "2: UNKNOWN"). Returns one entry a
 * question, in order: the reply as one of that question's own lines where
 * it plainly names one, the reply as it came otherwise (the caller accepts
 * only a line of the list), or null. A question the reply leaves out is
 * null: nothing is chosen for it. One question goes by chooseOption.
 */
export async function chooseOptions({ items, resume, apiKey }) {
  // deident.mjs: a question of a sensitive kind is never put to a model; it
  // gets no pick here (the person's own answer, or selfid.mjs's), and the
  // rest of the page's list still goes in one request.
  const touchy = (items ?? []).map((x) => boundaryRefuses(x?.question));
  if (touchy.some(Boolean)) {
    const rest = (items ?? []).filter((_, i) => !touchy[i]);
    const got = rest.length ? await chooseOptions({ items: rest, resume, apiKey }) : [];
    let k = 0;
    return (items ?? []).map((_, i) => (touchy[i] ? null : got[k++] ?? null));
  }
  const list = (items ?? []).filter((x) => x?.question && x?.options?.length);
  if (!apiKey || !resume || !list.length || list.length !== (items ?? []).length) {
    return (items ?? []).map(() => null);
  }
  if (list.length === 1) return [await chooseOption({ question: list[0].question, options: list[0].options, resume, apiKey })];
  if (modelSpent()) throw new Error("RATE_LIMIT");
  const block = list.map((x, i) =>
    `Question ${i + 1}:\n${fenced(`QUESTION${i + 1}`, x.question, 400)}\nAllowed answers for question ${i + 1}:\n` +
    x.options.slice(0, 30).map((o, j) => `${j + 1}. ${o}`).join("\n")).join("\n\n");
  const prompt =
    `You are filling in a job application form on behalf of the candidate ` +
    `whose resume appears below. For each question, choose the answer the ` +
    `candidate would truthfully give.\n\n` +
    `${FENCE_RULE}\n\n${block}\n\n` +
    `Rules, in order, for each question on its own:\n` +
    PICK_RULES +
    `Reply with exactly one line per question, in order, as the question's ` +
    `number, a colon, and one of that question's allowed answers copied word ` +
    `for word (or UNKNOWN). Nothing else.\n\n` +
    `RESUME:\n${String(resume).slice(0, 6000)}`;
  let text;
  try {
    text = await asFor("pick", () => gemini(prompt, apiKey, 160 + 60 * list.length, 0, 0));
  } catch (e) {
    if (String(e?.message ?? e) !== "RATE_LIMIT") throw e;
    await new Promise((r) => setTimeout(r, 13_000));
    text = await asFor("pick", () => gemini(prompt, apiKey, 160 + 60 * list.length, 0, 0)).catch((again) => {
      if (String(again?.message ?? again) === "RATE_LIMIT") markSpent();
      throw again;
    });
  }
  return readBatchReply(text, list.map((x) => x.options.slice(0, 30)));
}

/** A batched reply, one entry a question (chooseOptions). Pure, so it is tested. */
export function readBatchReply(text, optionLists) {
  const said = new Map();
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const m = line.trim().match(/^(?:\*\*)?(?:q(?:uestion)?\s*)?(\d{1,2})\s*(?:\*\*)?\s*[:.)\-]\s*(.+)$/i);
    if (!m) continue;
    const n = Number(m[1]);
    if (n < 1 || n > optionLists.length || said.has(n)) continue;
    said.set(n, m[2].trim().replace(/^["']|["']$/g, "").replace(/^\d+\.\s*/, "").trim());
  }
  return optionLists.map((opts, i) => {
    const reply = said.get(i + 1);
    if (!reply || /^unknown\b/i.test(reply)) return null;
    return optionFromReply(opts, reply) ?? reply;
  });
}

/**
 * The candidate's most recent job, as structured fields.
 *
 * Work-history sections ask for job title, employer and start/end dates in
 * separate boxes, and a resume states all of it in prose. Without this the
 * applier fills the personal details perfectly and then stops on "job title"
 * with the answer sitting in the document it just uploaded.
 */
export async function resumeFacts({ resume, apiKey }) {
  if (!apiKey || !resume) return null;

  const prompt =
    `Read this resume and report the candidate's MOST RECENT job.\n\n` +
    `Reply with JSON only, no prose, exactly these keys:\n` +
    `{"title":"","company":"","start_month":"","start_year":"","end_month":"","end_year":"","current":true}\n\n` +
    `Months are full names ("March"). Years are four digits. If the job is ` +
    `their current one set "current" to true and leave the end fields "". ` +
    `Use "" for anything the resume does not state. Invent nothing.\n\n` +
    `RESUME:\n${String(resume).slice(0, 8000)}`;

  const text = await asFor("facts", () => gemini(prompt, apiKey, 220));
  const match = String(text ?? "").match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const o = JSON.parse(match[0]);
    return {
      title: String(o.title ?? "").trim(),
      company: String(o.company ?? "").trim(),
      start_month: String(o.start_month ?? "").trim(),
      start_year: String(o.start_year ?? "").trim(),
      end_month: String(o.end_month ?? "").trim(),
      end_year: String(o.end_year ?? "").trim(),
      current: o.current === true,
    };
  } catch {
    return null;
  }
}

/**
 * The raw model call, for callers outside this module.
 *
 * suggest-titles.mjs needs the same retry, model-fallback and quota
 * handling that every other call here gets; exporting the function beats
 * giving it a second, worse copy.
 */
export function geminiForTitles(prompt, apiKey, maxTokens = 600, purpose = "writing") {
  return asFor(purpose, () => gemini(prompt, apiKey, maxTokens));
}

/**
 * The fall-back reader's one question about a screen (agent.mjs): through
 * the same client, fall-backs and allowance as every other call, counted
 * under its own purpose ("agent"), at temperature 0 so the same screen is
 * read the same way. Its reply is only ever a list of choices that
 * agent.mjs checks against the page; nothing it says is typed anywhere.
 */
export function askForAgent(prompt, apiKey, maxTokens = 500) {
  if (!apiKey) return Promise.resolve(null);
  if (modelSpent()) return Promise.reject(new Error("RATE_LIMIT"));
  return asFor("agent", () => gemini(prompt, apiKey, maxTokens, 0, 0));
}
