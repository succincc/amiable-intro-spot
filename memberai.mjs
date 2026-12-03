// memberai.mjs: the member's own paid provider for the round, only where
// they allowed it (NEXUS 3). docs/NEXUS-INTELLIGENCE-2026-12-03.md.
//
// Off for every member and every workload by default. On for a workload
// only when ALL of these hold:
//   - the member ticked it (profile.ai_workloads: answers, letters, mail);
//     the resume limit is not consent for any of them;
//   - they saved their own key for the provider their premium model needs
//     (an OpenAI key, or an Anthropic Console key for a claude- model);
//   - a model, both prices and a monthly limit above zero are set;
//   - their usage ledger can be read (the limit is enforced on it before
//     every call, mode D's spending included).
// The key is opened here (sealed, own row) and handed to the router in this
// process's memory only; never printed, never in the environment.

import { makeRouter } from "./airouter.mjs";
import { readSettings, ownOpenAiKey, ownAnthropicKey, readLedger, spentThisMonth } from "./resumemode.mjs";
import { useMemberRouter } from "./answers.mjs";

export const CONSENTS = Object.freeze(["answers", "letters", "mail"]);

/** The workloads the member allowed, from their profile row (missing column or anything else: none). Pure. */
export function consentOf(profile) {
  const raw = Array.isArray(profile?.ai_workloads) ? profile.ai_workloads : [];
  return new Set(raw.filter((w) => CONSENTS.includes(w)));
}

/**
 * Set the round's member router where allowed. `db` is the script's own
 * database call (the member's own rows). Returns { on, why, workloads }
 * (counts and words only, for the log). Never throws.
 */
export async function useMemberAi(db, profile, { member = "member", fetchImpl = fetch, now = () => Date.now() } = {}) {
  useMemberRouter(null);
  try {
    const consent = consentOf(profile);
    if (!consent.size) return { on: false, why: "no workload allowed", workloads: 0 };
    const provider = readSettings(profile).provider;
    const key = provider === "anthropic" ? await ownAnthropicKey(db) : await ownOpenAiKey(db);
    if (!key) return { on: false, why: "no key of their own saved for the chosen model", workloads: 0 };
    const s = readSettings(profile, { [provider]: true });
    const ledger = async () => {
      const rows = await readLedger(db, now());
      return Array.isArray(rows) ? spentThisMonth(rows, now()) : null;
    };
    const spent = await ledger();
    if (spent === null) return { on: false, why: "the usage ledger cannot be read, so the limit could not be enforced", workloads: 0 };
    const record = ledgerWriter(db);
    const router = makeRouter({ fetchImpl, record });
    if (!router.connect(member, { provider, key, model: s.model, limitUsd: s.capUsd, priceIn: s.priceIn, priceOut: s.priceOut, spentUsd: spent, ledger })) {
      return { on: false, why: "model, prices or monthly limit not set", workloads: 0 };
    }
    useMemberRouter({ router, member, consent });
    return { on: true, why: `the member's own ${provider}, within their monthly limit`, workloads: consent.size, router };
  } catch {
    useMemberRouter(null);
    return { on: false, why: "could not be set up", workloads: 0 };
  }
}

/**
 * The router's record hook: one usage row on the member's own ledger, with
 * the workload where the database has the column. Only a missing column is
 * retried without it; any other failure is thrown (the router then stops
 * paid calls for the member: a row that may or may not be there is never
 * written twice).
 */
export function ledgerWriter(db) {
  return async (_m, row) => {
    const consentName = { answer: "answers", cover: "letters", mail: "mail" }[row.workload] ?? null;
    const base = { job_id: null, provider: row.provider, model: row.model, input_tokens: row.input_tokens, output_tokens: row.output_tokens, cost_usd: row.cost_usd };
    try {
      await db("resume_usage", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ ...base, workload: consentName }) });
    } catch (e) {
      if (!/PGRST204|workload|column .* does not exist/i.test(String(e?.message ?? e))) throw e;
      await db("resume_usage", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(base) });
    }
  };
}
