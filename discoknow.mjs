// What discovery knows about each employer, kept so that nothing is found
// twice and nothing is retried for ever.
//
// Per employer (and per domain, in the monitor's sealed cache): the method
// that worked, the recognised system, the verified careers page, the posting
// cadence, how an application could be sent, the failure (category, the
// stage it happened at, how sure), how fresh the source is, and the next
// action with its date. In the database it is company_candidates.discovery
// (jsonb, migration 20261202160000_discovery_knowledge; private like the
// row). Until that column exists the same record is read back from the note
// the resolver already writes (knowledgeFromNote), so nothing waits on it.
//
// Reconsideration: each record keeps the discovery methods that were
// available when it was judged (a bitmask) and the systems the applier could
// use then. When a method or a reader/adapter is added, an employer still
// unresolved is looked at again (reconsider): automatically, because the
// running code's capabilities are compared with the record's. A source
// that is gone for good (the domain does not resolve twice, no careers page
// twice, a site policy refusal twice or a robots.txt "no") backs off for good
// (perm) and is not retried, except by a new method that never touches the
// site itself (a hiring system's public API asked by name, a published
// index) and only for what that method can do.
//
// Pure: unit.mjs tests it; resolve.mjs and monitor.mjs use it.

import { failureClass, storedFailure, retryDays } from "./failclass.mjs";

/** Discovery methods, one bit each. `offsite`: never touches the employer's own site. */
export const METHODS = {
  probe: { bit: 1, offsite: false },
  browser: { bit: 2, offsite: false },
  byname: { bit: 4, offsite: true },
  intel: { bit: 8, offsite: false }, // employerintel.mjs (agent U): layered evidence
  sitemap: { bit: 16, offsite: false },
  commoncrawl: { bit: 32, offsite: true },
};
export const maskOf = (names) => (names ?? []).reduce((m, n) => m | (METHODS[n]?.bit ?? 0), 0);

/** Failure categories, with the stage they belong to and whether a repeat makes them permanent. */
export const FAILURES = {
  "domain-gone": { stage: "website", perm: 2 },
  "no-careers-page": { stage: "careers-page", perm: 2 },
  "policy-refusal": { stage: "careers-page", perm: 2 },
  "robots-no": { stage: "careers-page", perm: 1 },
  "bot-wall": { stage: "careers-page", perm: 0 },
  "rate-limited": { stage: "careers-page", perm: 0 },
  timeout: { stage: "careers-page", perm: 0 },
  unreachable: { stage: "website", perm: 0 },
  "no-system": { stage: "platform", perm: 0 },
  "board-empty": { stage: "verification", perm: 0 },
  "board-mismatch": { stage: "verification", perm: 0 },
  "unsupported-system": { stage: "submission", perm: 0 },
  "adapter-pending": { stage: "submission", perm: 0 },
};

/**
 * The record from what the resolver already writes (status, note, ats,
 * resolved_url): the fallback until the column exists, and the start of
 * each new record. Confidence: high where the site or the system said so,
 * medium where a look found nothing, low where time ran out.
 */
export function knowledgeFromNote({ status, note, ats, token, resolved_url, checked_at } = {}) {
  const n = String(note ?? "");
  const k = { v: 1, method: null, system: ats ?? null, page: null, submit: null, fail: null, fresh: checked_at ? String(checked_at).slice(0, 10) : null };
  if (/found by the cheap pass|^probe:|; probe:/.test(n)) k.method = "probe";
  else if (/found with a browser|^browser:/.test(n)) k.method = "browser";
  else if (/asked .* by name|found by asking|^asked:/.test(n)) k.method = "byname";
  const runs = n.match(/runs on ([a-z0-9 _-]+?)(?: at ([^\s,;]+))?(?:,|;|$| read| which| queued)/i);
  if (!k.system && runs) k.system = runs[1].trim().toLowerCase();
  if (status === "ok" && (ats || runs)) {
    k.page = resolved_url ?? null;
    k.submit = ats ? "adapter" : "reader";
    const open = n.match(/\((\d+) openings\)/);
    if (open) k.cadence = { openings: Number(open[1]) };
    return k;
  }
  const fail = (cat, conf) => { k.fail = { cat, stage: FAILURES[cat].stage, conf, n: 1 }; };
  if (/queued for its adapter/.test(n)) { k.submit = "queued-adapter"; fail("adapter-pending", "high"); }
  else if (/does not handle yet/.test(n)) { k.submit = "unsupported"; fail("unsupported-system", "high"); }
  // fc/cov (failclass.mjs): a name that does not resolve is a dead or wrong address, a refused/reset/timed-out
  // connection, a TLS error or a 5xx is temporary, a 404/410 is a careers address gone: none is a refusal,
  // whatever word the resolver used for it ("refused the visit (net::ERR_NAME_NOT_RESOLVED ...)").
  else if (failureClass({ status: "failed", note: n })?.cls === "dns_failure") fail("domain-gone", "high");
  else if (["connection_temporary", "server_error", "tls_error"].includes(failureClass({ status: "failed", note: n })?.cls)) fail("unreachable", "medium");
  else if (failureClass({ status: "failed", note: n })?.cls === "careers_not_found") fail("no-careers-page", "high");
  else if (/refused the visit \(HTTP 429\)/.test(n)) fail("rate-limited", "high");
  else if (/robots\.txt (says|said) no|disallow/i.test(n)) fail("robots-no", "high");
  else if (/refused the visit/.test(n)) fail("policy-refusal", "high");
  else if (/its job feed returned nothing/.test(n)) fail("board-empty", "medium");
  else if (/does not look like this employer/.test(n)) fail("board-mismatch", "medium");
  else if (/did not finish loading in time/.test(n)) fail("timeout", "low");
  else if (/HTTP 40[04]|HTTP 410|no such page|not found/i.test(n)) fail("no-careers-page", "medium");
  else if (/no application system recognised/.test(n)) fail("no-system", "medium");
  // The structured class and its evidence beside the category (failclass.mjs): what the panel counts by.
  if (k.fail && status === "failed") { const sf = storedFailure({ status, note: n, ats }); if (sf) Object.assign(k.fail, { cls: sf.cls, group: sf.group, ev: sf.ev }); }
  if (resolved_url) k.page = resolved_url;
  void token;
  return k;
}

/**
 * The record after this look: the previous one carried forward (a repeated
 * failure counted; a repeat past its category's limit makes it permanent),
 * with the methods and systems of the code that judged it.
 *   caps { mask, systems: [...] }   today: ISO date
 */
export function nextKnowledge(prev, now, { caps, today, nextDays = null } = {}) {
  const k = { ...now, v: 1, fresh: today ?? now.fresh ?? null, tried: (prev?.tried ?? 0) | (caps?.mask ?? 0), sys: (caps?.systems ?? []).length ? capsHash(caps) : prev?.sys ?? null };
  if (now.fail) {
    const same = prev?.fail?.cat === now.fail.cat;
    const n = same ? (prev.fail.n ?? 1) + 1 : 1;
    const limit = FAILURES[now.fail.cat]?.perm ?? 0;
    k.fail = { ...now.fail, n };
    k.perm = limit > 0 && n >= limit;
  } else {
    k.perm = false;
  }
  if (k.perm) k.next = { action: "none (gone for good; a new off-site method may reconsider it)", at: null };
  else if (nextDays != null && today) k.next = { action: k.fail ? "look again" : "read its list", at: addDays(today, (k.fail?.cls && retryDays(k.fail.cls, k.fail.n)) || nextDays) };
  return k;
}

const addDays = (iso, d) => new Date(Date.parse(`${iso}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
/** A short, stable fingerprint of the systems the applier can use. */
export function capsHash(caps) {
  let h = 0;
  for (const ch of [...(caps?.systems ?? [])].sort().join(",")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h.toString(36);
}

/**
 * Whether an unresolved employer is looked at again because something new
 * can help: a system it runs on is now one the applier reads or applies on,
 * or a discovery method it was never tried with is now available (for a
 * site that refused or said no in robots.txt, only a method that never
 * touches the site). Returns { yes, why }.
 *   caps { mask, systems }   (the running code's)
 */
export function reconsider(k, caps) {
  if (!k || (!k.fail && !k.perm)) return { yes: false, why: null };
  const sys = String(k.system ?? "").toLowerCase();
  if (sys && ["adapter-pending", "unsupported-system"].includes(k.fail?.cat) && (caps?.systems ?? []).includes(sys)) return { yes: true, why: "its system is now supported" };
  const fresh = (caps?.mask ?? 0) & ~(k.tried ?? 0);
  if (!fresh) return { yes: false, why: null };
  const siteSaidNo = ["policy-refusal", "robots-no", "bot-wall", "rate-limited"].includes(k.fail?.cat);
  const usable = Object.entries(METHODS).filter(([, m]) => fresh & m.bit && (!siteSaidNo || m.offsite)).map(([n]) => n);
  if (!usable.length) return { yes: false, why: null };
  if (k.fail?.cat === "domain-gone" && !usable.some((n) => METHODS[n].offsite)) return { yes: false, why: null };
  return { yes: true, why: `a new method: ${usable.join(", ")}`, offsite: siteSaidNo };
}

/** Whether the resolver should look at a failed employer now: not when gone for good, unless reconsidered. */
export function worthALook(k, caps) {
  if (!k?.perm) return true;
  return reconsider(k, caps).yes;
}

/**
 * Days a failed employer is left before the browser looks again, by what
 * failed and how many times in a row (apx-cov): a system the applier does
 * not handle, or a board waiting for its adapter, does not change week to
 * week (reconsider brings it back the day its system is supported); a site
 * where nothing was recognised, or whose board did not match, is looked at
 * after one week, then two, then four. Everything else keeps the weekly look
 * (and failclass.mjs retryDays where it says sooner). null: no rule here.
 */
export const RELOOK_DAYS = {
  "unsupported-system": [60, 60, 60],
  "adapter-pending": [60, 60, 60],
  "no-system": [7, 14, 28],
  "board-mismatch": [7, 14, 28],
  "board-empty": [7, 14, 28],
};

/**
 * Whether a failed employer is due a browser look today: gone for good only
 * when reconsidered (worthALook); a new method or a newly supported system
 * always; otherwise once its category's days (RELOOK_DAYS) have passed since
 * it was last judged. No record (the column not there): due, as before.
 */
export function dueForLook(k, caps, today) {
  if (!k) return true;
  if (k.perm) return reconsider(k, caps).yes;
  if (reconsider(k, caps).yes) return true;
  const steps = RELOOK_DAYS[k.fail?.cat];
  if (!steps || !k.fresh || !today) return true;
  const n = Math.max(1, Math.min(steps.length, Number(k.fail?.n) || 1));
  return Date.parse(`${today}T00:00:00Z`) >= Date.parse(`${k.fresh}T00:00:00Z`) + steps[n - 1] * 86_400_000;
}
