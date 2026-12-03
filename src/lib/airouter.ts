// ============================================================================
// airouter.ts: the panel's copy of the engine's model router guard
// (airouter.mjs, NEXUS 3 Dec 2026), for every model request the panel's
// server makes (gemini.server.ts callGemini, second-model.server.ts
// callSecond). GENESIS (GEN-PANEL, 3 Dec 2026). docs/genesis/panel.md.
//
// The same tiers as the engine:
//   Tier 1  the record / deterministic rules (no model at all)
//   Tier 2  the free models (Gemini on the person's own free key or the
//           shared one, Groq as the second): nothing to pay
//   Tier 3  a provider the MEMBER connected with their own paid key, only for
//           a workload they ticked (profile.ai_workloads), with a model,
//           prices and a monthly limit above zero. The panel itself makes no
//           Tier 3 request today (the engine does, memberai.mjs); the rule is
//           here so that one added later passes the same gate.
//   Tier 4  hand-off to the person: nothing is guessed
//
// The guarded classes (citizenship, work authorization, sponsorship,
// clearance, disability, veteran, criminal, prior employment, termination,
// conflict of interest, non-compete, self-identification, SSN/DOB) are never
// put to a model of any tier. guardOf is held equal to the engine's on one
// shared case list by src/lib/airouter.test.ts (the production wordings of
// 2 Dec and loadtest/airouter-guard-cases.json).
//
// Pure: no network, no database, no environment.
// ============================================================================
import { questionKey } from "./questionnaire.ts";
import { priorEmployment } from "./answerpath.ts";
import { sensitiveQuestion } from "./deident.ts";

export const TIER = Object.freeze({ RECORD: 1, FREE: 2, MEMBER: 3, PERSON: 4 } as const);
export type Tier = (typeof TIER)[keyof typeof TIER];

type Workload = { free: boolean; external: boolean; consequential: boolean };

/** What each workload may use: the engine's table, word for word (airouter.test.ts). */
export const WORKLOADS: Readonly<Record<string, Readonly<Workload>>> = Object.freeze({
  answer: { free: true, external: true, consequential: true },
  tailor: { free: true, external: true, consequential: true },
  cover: { free: true, external: true, consequential: true },
  mail: { free: true, external: true, consequential: true },
  research: { free: true, external: true, consequential: false },
  prep: { free: true, external: true, consequential: false },
  pick: { free: true, external: false, consequential: true },
  ranking: { free: true, external: false, consequential: false },
  diagnose: { free: false, external: false, consequential: false },
});
export type WorkloadName = "answer" | "tailor" | "cover" | "mail" | "research" | "prep" | "pick" | "ranking" | "diagnose";

/** Providers a member may connect with their own paid key (Tier 3): the engine's key shapes. */
export const MEMBER_PROVIDERS = Object.freeze({
  openai: { keyShape: /^sk-[A-Za-z0-9_-]{20,200}$/ },
  anthropic: { keyShape: /^sk-ant-[A-Za-z0-9_-]{20,250}$/ },
});

// --- the guard (legaltopic.mjs + legalguard.mjs, the same expressions) -------

const TOPICS: Array<[string, RegExp | ((k: string) => boolean)]> = [
  ["sponsorship", /\bsponsor\w*|\bvisa\b|\bimmigration\b|\bh ?1 ?b\b|\bpetition\w*\b|\bgreen card\b|\b(tn|o ?1|e ?3|opt|cpt|stem opt)\b (status|visa|work)/],
  ["citizenship", /\bcitizen\w*|\bnationality\b|\bnationals?\b|\bpermanent residen\w*|\bu ?s persons?\b|\bitar\b|\bexport (control\w*|administration)|\bdeemed export|\bembargo\w*|\bsanctioned countr/],
  ["workauth", (k: string) => /\b(lawful\w*|legal\w*)\b.{0,40}\b(work|employ\w*|hired?)\b/.test(k)
    || (/\b(authori[sz]\w*|eligib\w*|entitled|permitted)\b.{0,40}\b(work|employ\w*)\b/.test(k) && /\b(us|u s|usa|united states|america|country|any employer)\b/.test(k))
    || /\bright to work\b|\bemployment eligibility\b|\bwork (authori[sz]ation|permit)\b|\bi ?9\b|\be ?verify\b/.test(k)
    || (/\bwithout (any )?restrictions?\b/.test(k) && /\b(work|employ\w*)\b/.test(k))],
  ["criminal", /\bconvict\w*|\bfelon\w*|\bmisdemean\w*|\bcriminal\b|\bguilty\b|\bno contest\b|\bnolo\b|\boffen[cs]es?\b|\barrest\w*|\bpending charges?\b|\bprobation\b|\bparole\b|\bsex offender\b/],
  ["clearance", /\bclearances?\b|\btop secret\b|\bpolygraph\b|\bpublic trust\b/],
  ["termination", /\bterminat\w*|\bdischarg\w*|\bfired\b|\bdismiss\w*|\b(asked|forced) to resign\b|\bresign(ed)? in lieu\b|\binvoluntar\w* separat/],
  ["restrictive", /\bnon ?compet\w*|\bnon ?solicit\w*|\brestrictive covenants?\b|\bnon ?disclosure agreements?\b.*\b(bound|subject|signed|party)\b|\b(bound|subject) (by|to) (any )?(agreements?|obligations?)\b/],
  ["conflict", /\bconflicts? of interest\b|\boutside (business|employment|interests?)\b|\bfinancial interest\b|\bgovernment official\b|\bpolitically exposed\b/],
  ["selfid", /\bveteran\b|\bdisabilit\w*|\bgender\b|\bsex\b|\brace\b|\bethnicit\w*|\bhispanic\b|\blatin[oax]\b|\bsexual orientation\b|\btransgender\b|\bpronouns?\b/],
  ["age", /\byears? (of age|old)\b|\bage of\b|\bdate of birth\b|\bbirth ?date\b|\b(18|21)\b.{0,15}\bolder\b/],
];

/** legaltopic.mjs legalTopic. Pure. */
export function legalTopic(question: unknown, company = ""): string | null {
  const k = questionKey(question, company);
  if (!k) return null;
  for (const [t, re] of TOPICS) if (typeof re === "function" ? re(k) : re.test(k)) return t;
  return null;
}

const NOT_ABOUT_THEM = /\b(may|will|could|shall|can) (result|lead) in\b[^.;]*|\bgrounds for\b[^.;]*|\bwithout regard to\b[^.;]*|\bregardless of\b[^.;]*|\bequal (employment )?opportunity\b[^.;]*|\bdoes not discriminate\b[^.;]*|\bprohibits? discrimination\b[^.;]*/g;

/** legaltopic.mjs factAsked. Pure. */
export function factAsked(label: unknown, company = ""): string | null {
  const raw = String(label ?? "").replace(NOT_ABOUT_THEM, " ");
  const t = legalTopic(raw, company);
  if (!t) return null;
  const k = questionKey(raw, company);
  const asks = /^(are|can|could|do|does|have|has|had|will|would|is|did|were|was|may) you\b|\byou (are|have|were|will|can)\b/.test(k);
  const asserts = /\b(i|that i|i am|i have)\b.{0,12}\b(am|have|was|were|hold|do|did|will|can|never|not|require|need|possess|currently)\b/.test(k) || /\bi (am|have|was|hold|do|will|can|require|need|possess)\b/.test(k);
  return asks || asserts ? t : null;
}

/** legalguard.mjs PROTECTED. */
export const PROTECTED = new Set(["sponsorship", "citizenship", "workauth", "criminal", "clearance", "termination", "restrictive", "conflict", "selfid"]);

const PRIOR_WORDS = /\b(have|had|are|were|was|did) you\b[^?]{0,60}\b(worked|been employed|employed|been an? (employee|contractor|intern)|contracted|interned)\b[^?]{0,30}\b(for|at|by)\b|\b(are|were) you (a |an )?(current |former |previous |prior |past |returning )+[^?]{0,40}\b(employee|associate|team member|worker|contractor|intern)\b|\b(are|were) you (currently |presently |now )?(a|an) [^?]{0,40}\b(employee|associate|team member|contractor|contingent worker|intern)\b|\bworked (here|for us)\b|\bre-?hire\b/i;

/** legalguard.mjs protectedAsk: "prior", a PROTECTED topic, or null. Pure. */
export function protectedAsk(label: unknown, company = ""): string | null {
  const l = String(label ?? "");
  if (!l.trim()) return null;
  let prior: unknown = null;
  try {
    prior = priorEmployment(l, company);
  } catch {
    prior = null;
  }
  if (prior || PRIOR_WORDS.test(l)) return "prior";
  const t = legalTopic(l, company) ?? factAsked(l, company);
  return t && PROTECTED.has(t) ? t : null;
}

/** airouter.mjs guardOf: the guarded kind a question is of, or null. Pure. */
export function guardOf(question: unknown, company = ""): string | null {
  const q = String(question ?? "");
  if (!q.trim()) return null;
  let kind: string | null = null;
  try {
    kind = protectedAsk(q, company);
  } catch {
    kind = null;
  }
  if (kind) return kind;
  if (/\b(non-?compete|non-?solicit|restrictive covenant)\b/i.test(q)) return "restrictive";
  return sensitiveQuestion(q) ? "sensitive" : null;
}

/**
 * The questions a message asks (each sentence that ends with a question
 * mark), for a guard on mail and questionnaires: an employer's mail is
 * untrusted data, and a guarded question in it is the person's to answer.
 * Pure.
 */
export function questionsIn(text: unknown, max = 40): string[] {
  const t = String(text ?? "").replace(/\s+/g, " ");
  const out: string[] = [];
  for (const m of t.matchAll(/[^.?!\n]{3,400}\?/g)) {
    out.push(m[0].trim());
    if (out.length >= max) break;
  }
  return out;
}

/** The guarded kinds among `questions` (empty: none guarded). Pure. */
export function guardedAmong(questions: readonly unknown[], company = ""): string[] {
  const kinds: string[] = [];
  for (const q of questions) {
    const g = guardOf(q, company);
    if (g) kinds.push(g);
  }
  return kinds;
}

// --- checks on what a model returns (airouter.mjs noNewFacts) -----------------

const NUM = /\$?\d[\d,]*(?:\.\d+)?%?/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const URL_RE = /\bhttps?:\/\/[^\s)]+/gi;
const PLACEHOLDER = /\[\[[A-Z_]+\d*\]\]/;

/** Whether `text` states no number, e-mail address or link that `source` does not. Pure. */
export function noNewFacts(text: unknown, source: unknown): boolean {
  const t = String(text ?? "");
  const s = String(source ?? "");
  if (!t.trim() || PLACEHOLDER.test(t)) return false;
  const norm = (x: string) => x.replace(/[$,%]/g, "").replace(/\.0+$/, "");
  const have = new Set((s.match(NUM) ?? []).map(norm));
  for (const n of t.match(NUM) ?? []) if (!have.has(norm(n))) return false;
  const low = s.toLowerCase();
  for (const e of t.match(EMAIL) ?? []) if (!low.includes(e.toLowerCase())) return false;
  for (const u of t.match(URL_RE) ?? []) if (!low.includes(u.toLowerCase().replace(/[.,;]+$/, ""))) return false;
  return true;
}

/** airouter.mjs estimateCost: the most one call can cost (dollars). Pure. */
export function estimateCost({ inputChars = 0, maxOutputTokens = 0, priceIn = 0, priceOut = 0 }: { inputChars?: number; maxOutputTokens?: number; priceIn?: number; priceOut?: number }): number {
  return (Math.ceil((inputChars / 4) * 1.25) * priceIn + maxOutputTokens * priceOut) / 1_000_000;
}

/** airouter.mjs externalAllowed: a member provider may be asked for this workload and question. Pure. */
export function externalAllowed({ workload, question = "", company = "" }: { workload: string; question?: string; company?: string }): { ok: boolean; why: string } {
  const w = WORKLOADS[workload];
  if (!w?.external) return { ok: false, why: "this workload stays on the free models" };
  const g = guardOf(question, company);
  if (g) return { ok: false, why: `guarded: ${g}` };
  return { ok: true, why: "" };
}

// --- consent for Tier 3 (memberai.mjs consentOf / ledgerWriter names) ---------

export const CONSENTS = Object.freeze(["answers", "letters", "mail"] as const);
/** The consent a workload needs before a member's own paid key is asked (memberai.mjs ledgerWriter). */
export const CONSENT_OF: Readonly<Record<string, string>> = Object.freeze({ answer: "answers", cover: "letters", mail: "mail" });

/**
 * Whether a member's own paid provider (Tier 3) may be asked for this
 * workload: the workload may use one, the member ticked it, a key of their
 * own is saved for the provider, a model, both prices and a monthly limit
 * above zero are set, the ledger was read, and the most this call can cost
 * still fits under the limit. Off by default for everything. Pure.
 */
export function memberTierAllowed(a: {
  workload: string;
  aiWorkloads?: readonly unknown[] | null;
  keySaved?: boolean;
  model?: string | null;
  capUsd?: number;
  priceIn?: number;
  priceOut?: number;
  spentUsd?: number | null;
  inputChars?: number;
  maxOutputTokens?: number;
  question?: string;
  company?: string;
}): { ok: boolean; why: string } {
  const ext = externalAllowed({ workload: a.workload, question: a.question ?? "", company: a.company ?? "" });
  if (!ext.ok) return ext;
  const consent = CONSENT_OF[a.workload];
  const ticked = new Set((Array.isArray(a.aiWorkloads) ? a.aiWorkloads : []).filter((w) => (CONSENTS as readonly unknown[]).includes(w)));
  if (!consent || !ticked.has(consent)) return { ok: false, why: "the member did not allow this workload" };
  if (!a.keySaved) return { ok: false, why: "no key of their own saved" };
  if (!/^[A-Za-z0-9._:-]{1,64}$/.test(String(a.model ?? ""))) return { ok: false, why: "no model set" };
  const cap = Number(a.capUsd) || 0;
  const pin = Number(a.priceIn) || 0;
  const pout = Number(a.priceOut) || 0;
  if (!(cap > 0) || !(pin > 0) || !(pout > 0)) return { ok: false, why: "model, prices or monthly limit not set" };
  if (typeof a.spentUsd !== "number" || !(a.spentUsd >= 0)) return { ok: false, why: "the usage ledger could not be read" };
  const est = estimateCost({ inputChars: a.inputChars ?? 0, maxOutputTokens: a.maxOutputTokens ?? 1500, priceIn: pin, priceOut: pout });
  if (a.spentUsd + est > Math.min(500, cap)) return { ok: false, why: "over the member's monthly limit" };
  return { ok: true, why: "" };
}

// --- the panel gate -----------------------------------------------------------

/** Thrown by the panel gate: the request is never put to a model. Callers fall back to the record or the person. */
export class GuardedRequest extends Error {
  readonly kind: "guarded" | "workload";
  constructor(message: string, kind: "guarded" | "workload") {
    super(message);
    this.name = "GuardedRequest";
    this.kind = kind;
  }
}

const COUNTS: Record<string, number> = {};
const count = (k: string) => {
  COUNTS[k] = (COUNTS[k] ?? 0) + 1;
};
/** Counts only (no text, no person): how many panel requests each workload made at each tier, and how many were refused. */
export const panelRouterCounts = (): Record<string, number> => ({ ...COUNTS });
export const resetPanelRouterCounts = () => {
  for (const k of Object.keys(COUNTS)) delete COUNTS[k];
};

/**
 * The gate every panel model request passes (callGemini, callSecond) before
 * anything leaves: a free-model request (Tier 2) for a workload that may use
 * the free models, asking no guarded question. Throws GuardedRequest
 * otherwise. `questions`: the questions the request puts to the model
 * (an employer's written questions, the questions a mail asks).
 */
export function panelGate(req: { workload: WorkloadName; questions?: readonly unknown[]; company?: string; tier?: 2 | 3 }): void {
  const w = WORKLOADS[req.workload];
  const tier = req.tier ?? 2;
  if (!w || (tier === 2 && !w.free) || (tier === 3 && !w.external)) {
    count(`${req.workload}:refused-workload`);
    throw new GuardedRequest(`the ${req.workload} workload may not use this tier`, "workload");
  }
  const kinds = guardedAmong(req.questions ?? [], req.company ?? "");
  if (kinds.length) {
    count(`${req.workload}:guarded`);
    throw new GuardedRequest(`guarded: ${[...new Set(kinds)].join(", ")}`, "guarded");
  }
  count(`${req.workload}:tier${tier}`);
}

/**
 * Every place the panel's server asks a model, its tier and whether the
 * guard applies (docs/genesis/panel.md). airouter.test.ts holds the list to
 * the source: each named file calls the model with this workload.
 */
export const PANEL_CALL_SITES = Object.freeze([
  { site: "classify.server.ts draftReply (recruiter correspondence / reply drafts)", file: "src/lib/classify.server.ts", workload: "mail", tiers: "1 (plainReply) -> 2 (Gemini, then Groq) -> 4", guarded: true },
  { site: "score.server.ts gemini() / scoreInPieces (job scoring)", file: "src/lib/score.server.ts", workload: "ranking", tiers: "2 (Gemini, then Groq) -> 1 (keyword scorer)", guarded: true },
  { site: "moments.server.ts written-question drafts (assessment / questionnaire)", file: "src/lib/moments.server.ts", workload: "answer", tiers: "2 (Gemini) -> 4 (the person writes)", guarded: true },
] as const);
