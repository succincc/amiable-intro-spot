// ============================================================================
// provision.ts — the shared free-model pool, as the owner sees it.
//
// The engine's side is provision.mjs (shares, provider health, cache) and
// deident.mjs (what leaves for a provider). This is the pure part the panel's
// owner-only report uses: the documented free limits, each person's fair
// share, the capacity at a given number of people, and the report's shape.
// Never a key: only whether one is set, and whether it was accepted.
// ============================================================================

export type Provider = "gemini" | "groq" | "openrouter";

/**
 * The documented free limits for one account (requests a day), for the
 * model class the engine uses. More keys under one account, project or
 * organization do not add to them; the engine never makes more accounts.
 */
export const DOCUMENTED_FREE: Record<Provider, { perDay: number; perMinute: number; models: number; docs: string; dataTerms: string }> = {
  gemini: {
    perDay: 250,
    perMinute: 10,
    models: 2,
    docs: "https://ai.google.dev/gemini-api/docs/rate-limits",
    dataTerms: "https://ai.google.dev/gemini-api/terms",
  },
  groq: {
    perDay: 1000,
    perMinute: 30,
    models: 1,
    docs: "https://console.groq.com/docs/rate-limits",
    dataTerms: "https://console.groq.com/docs/your-data",
  },
  openrouter: {
    perDay: 50,
    perMinute: 20,
    models: 1,
    docs: "https://openrouter.ai/docs/api-reference/limits",
    dataTerms: "https://openrouter.ai/docs/features/privacy-and-logging",
  },
};

/** Measured model requests per application tried (production lane records; see docs/completion/mx-provision.md). */
export const REQUESTS_PER_APPLICATION = 16.5;

/** Requests a day the shared pool documents, given which shared keys are set and accepted. */
export function poolPerDay(present: Partial<Record<Provider, boolean>>): number {
  let n = 0;
  for (const p of Object.keys(DOCUMENTED_FREE) as Provider[]) if (present[p]) n += DOCUMENTED_FREE[p].perDay * DOCUMENTED_FREE[p].models;
  return n;
}

/** Each active person's share of the pool for a day (10% kept for the panel's own writing). */
export function fairShare(perDay: number, people: number, reserve = 0.1): number {
  const n = Math.max(1, Math.floor(people || 1));
  const usable = Math.max(0, Math.floor((perDay || 0) * (1 - reserve)));
  return usable ? Math.max(1, Math.floor(usable / n)) : 0;
}

export type Capacity = {
  people: number;
  sharePerPerson: number;
  /** Applications a day per person the share pays for in full, at the measured requests per application. */
  modelApplicationsPerPerson: number;
  /** What goes on without a model at this size. */
  deterministic: string;
};

/** Capacity at a number of people: the share, the applications it pays for, and what is deterministic. */
export function capacity(perDay: number, people: number, perApplication = REQUESTS_PER_APPLICATION): Capacity {
  const share = fairShare(perDay, people);
  const apps = perApplication > 0 ? Math.floor(share / perApplication) : 0;
  const deterministic =
    apps >= 20
      ? "list and yes/no questions settled by the record first; the model writes open answers and resumes"
      : apps >= 3
        ? "list questions by the record and the list's own lines; the model only for written answers and resume wording, past the share those wait"
        : "almost all deterministic: saved answers, the record and the list's own lines; written answers and tailored resumes wait for the person or the next day";
  return { people, sharePerPerson: share, modelApplicationsPerPerson: apps, deterministic };
}

export type ProviderState = "valid" | "revoked" | "quota-exhausted" | "outage" | "not set" | "unchecked";

/** What a provider's answer to a no-cost check says (a list of its models): never spends allowance. */
export function stateFromCheck(status: number | "timeout" | null): ProviderState {
  if (status === null) return "not set";
  if (status === "timeout") return "outage";
  if (status >= 200 && status < 300) return "valid";
  if (status === 400 || status === 401 || status === 403) return "revoked";
  if (status === 429) return "quota-exhausted";
  if (status >= 500) return "outage";
  return "unchecked";
}

export type ProvisionReport = {
  providers: Array<{ name: Provider; state: ProviderState; perDay: number; docs: string }>;
  poolPerDay: number;
  activePeople: number;
  sharePerPerson: number;
  peopleWithOwnKey: number;
  capacity: Capacity[];
  estimatedCostUsd: 0;
};

/** The owner's report, from counts and states only. */
export function buildReport(states: Partial<Record<Provider, ProviderState>>, activePeople: number, peopleWithOwnKey: number): ProvisionReport {
  const providers = (Object.keys(DOCUMENTED_FREE) as Provider[]).map((name) => ({
    name,
    state: states[name] ?? "not set",
    perDay: DOCUMENTED_FREE[name].perDay * DOCUMENTED_FREE[name].models,
    docs: DOCUMENTED_FREE[name].docs,
  }));
  const present = Object.fromEntries(providers.map((p) => [p.name, p.state === "valid" || p.state === "quota-exhausted" || p.state === "unchecked"])) as Record<Provider, boolean>;
  const pool = poolPerDay(present);
  return {
    providers,
    poolPerDay: pool,
    activePeople: Math.max(1, activePeople),
    sharePerPerson: fairShare(pool, activePeople),
    peopleWithOwnKey,
    capacity: [1, 5, 10, 20, 30].map((n) => capacity(pool, n)),
    // Free tiers only, billing never enabled: nothing is ever charged.
    estimatedCostUsd: 0,
  };
}
