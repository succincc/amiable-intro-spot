// Why an employer on the shared list failed, as a structured class with its
// evidence (fc/cov; the owner's requirement of 1 Dec: "Failed 3,763").
//
// The resolver wrote one sentence for every failure: "the careers site
// refused the visit (<the browser's error>)". A name that does not resolve
// in DNS (net::ERR_NAME_NOT_RESOLVED, ENOTFOUND) is not a refusal: the
// address is dead or wrong. A refused, reset or timed-out connection or a
// 5xx is temporary and retried with back-off. A TLS error is the site's
// certificate. A 404/410 is a careers address that is gone. Only a 401/403
// (or 429) WITH a challenge or bot-wall page is a genuine restriction, and
// it says what was seen. A recruitment system the applier does not handle
// is named. A note this program cannot read, or a page it misread, is ours
// (a defect item), never the employer's.
//
//   failureClass(row) -> { cls, group, retry, evidence: { code?, http?, system?, wall? }, next }
//
//   group: "dead" (dns, parked, careers gone), "temporary" (connect, 5xx,
//   timeout, rate limit), "restricted" (a wall or challenge with evidence,
//   robots), "unsupported" (a named system), "nothing_found" (no system,
//   no careers page), "ours" (parsing defect, unclassified), "irrelevant".
//
// Pure: reads the row as stored (status, note, ats, discovery, rootcause);
// no network. unit.mjs tests it; failaudit.mjs counts it; resolve.mjs (via
// discoknow.mjs knowledgeFromNote) stores it in company_candidates.discovery.

export const CLASSES = {
  dns_failure: { group: "dead", retry: "re-check DNS in 30 days; twice gone: retire the address" },
  parked_or_for_sale: { group: "dead", retry: "never (not a working employer site); the owner may drop it" },
  careers_not_found: { group: "dead", retry: "the front page once for a new careers link, then 30 days" },
  connection_temporary: { group: "temporary", retry: "back-off: 1, 3, 7 days" },
  server_error: { group: "temporary", retry: "back-off: 1, 3, 7 days" },
  load_timeout: { group: "temporary", retry: "back-off with a longer wait: 3, 7 days" },
  rate_limited: { group: "temporary", retry: "after its Retry-After, at least 1 day" },
  tls_error: { group: "temporary", retry: "14 days (the site's certificate must be fixed; never ignored)" },
  restricted_challenge: { group: "restricted", retry: "30 days; never got round" },
  access_denied: { group: "restricted", retry: "14 days; a 401/403 with no challenge seen is not proof of a wall" },
  robots_disallow: { group: "restricted", retry: "honour robots.txt; 30 days" },
  sign_in_required: { group: "restricted", retry: "none: sign-in walls are not entered for discovery" },
  unsupported_system: { group: "unsupported", retry: "when an adapter for it ships (reconsidered automatically)" },
  board_unconfirmed: { group: "nothing_found", retry: "7 days (the board's list read again)" },
  board_empty: { group: "nothing_found", retry: "14 days" },
  no_system_found: { group: "nothing_found", retry: "a new discovery method (reconsidered automatically)" },
  irrelevant_business: { group: "irrelevant", retry: "never" },
  parsing_defect: { group: "ours", retry: "after the defect is fixed (defect item)" },
  unclassified: { group: "ours", retry: "read the note format (defect item)" },
};

/** The browser's or Node's network error code in a note, or null. */
export function netCode(note) {
  const n = String(note ?? "");
  return (n.match(/\b(ERR_[A-Z0-9_]+)\b/) ?? n.match(/\b(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EPROTO|CERT_[A-Z_]+|UNABLE_TO_VERIFY_LEAF_SIGNATURE|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN)\b/) ?? [])[1] ?? null;
}

const DNS = /^(ERR_NAME_NOT_RESOLVED|ERR_NAME_RESOLUTION_FAILED|ERR_ADDRESS_UNREACHABLE|ENOTFOUND)$/;
const DNS_MAYBE = /^EAI_AGAIN$/; // a resolver's own hiccup: temporary, not dead
const TEMP = /^(ERR_CONNECTION_REFUSED|ERR_CONNECTION_RESET|ERR_CONNECTION_CLOSED|ERR_CONNECTION_TIMED_OUT|ERR_TIMED_OUT|ERR_EMPTY_RESPONSE|ERR_NETWORK_CHANGED|ERR_INTERNET_DISCONNECTED|ERR_CONNECTION_ABORTED|ERR_CONNECTION_FAILED|ERR_TUNNEL_CONNECTION_FAILED|ERR_PROXY_CONNECTION_FAILED|ERR_HTTP2_PROTOCOL_ERROR|ERR_QUIC_PROTOCOL_ERROR|ERR_TOO_MANY_REDIRECTS|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EAI_AGAIN)$/;
const TLS = /^(ERR_CERT_[A-Z_]+|ERR_SSL_[A-Z_]+|ERR_BAD_SSL_CLIENT_AUTH_CERT|EPROTO|CERT_[A-Z_]+|UNABLE_TO_VERIFY_LEAF_SIGNATURE|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN)$/;
const WALL = /\b(cloudflare|captcha|challenge|datadome|perimeterx|akamai|incapsula|imperva|sucuri|bot (wall|protection)|access denied page|attention required|just a moment)\b/i;

/**
 * The class of one failed employer, from what is stored. row: { status,
 * note, ats, discovery?, rootcause? }. Returns null for a row that did not
 * fail (status ok / pending).
 */
export function failureClass(row = {}) {
  const status = String(row.status ?? "");
  if (status && status !== "failed") return null;
  const note = String(row.note ?? "");
  const rc = row.rootcause && typeof row.rootcause === "object" ? row.rootcause : null;
  const out = (cls, evidence = {}) => ({ cls, group: CLASSES[cls].group, retry: CLASSES[cls].retry, evidence });
  // A root-cause look (rootcause.mjs, agent U) already made with evidence wins where it is specific.
  const RC = { dns_unresolved: "dns_failure", tls_failure: "tls_error", timeout: "load_timeout", connection_failed: "connection_temporary", parked_or_for_sale: "parked_or_for_sale", rate_limited: "rate_limited", robots_disallow: "robots_disallow", auth_required: "sign_in_required", unsupported_ats: "unsupported_system", no_vacancies_board: "board_empty", board_unconfirmed: "board_unconfirmed" };
  if (rc?.cls && RC[rc.cls]) return out(RC[rc.cls], { from: "rootcause", ...(rc.evidence?.status ? { http: Number(rc.evidence.status) } : {}) });
  if (rc?.cls && /^bot_wall_/.test(rc.cls)) return out("restricted_challenge", { from: "rootcause", wall: rc.cls.replace(/^bot_wall_/, "") });
  const code = netCode(note);
  const http = Number(note.match(/\bHTTP (\d{3})\b/)?.[1] ?? NaN);
  const sys = (note.match(/runs on ([a-z0-9 _-]+?)(?: at [^\s,;]+)?(?:,|;|$| read| which| queued)/i)?.[1] ?? row.ats ?? "").trim().toLowerCase() || null;
  if (code && DNS.test(code)) return out("dns_failure", { code });
  if (code && TLS.test(code)) return out("tls_error", { code });
  if (code && (TEMP.test(code) || DNS_MAYBE.test(code))) return out("connection_temporary", { code });
  if (code === "ERR_ABORTED" || code === "ERR_BLOCKED_BY_CLIENT" || code === "ERR_BLOCKED_BY_RESPONSE") return out("parsing_defect", { code, why: "the page load was cut off by this program's own browser, not the site" });
  if (code) return out("connection_temporary", { code, why: "an unlisted network error, treated as temporary" });
  if (/\bparked\b|for sale|domain (has )?expired/i.test(note)) return out("parked_or_for_sale", {});
  if (/robots\.txt (says|said) no|\bdisallow/i.test(note)) return out("robots_disallow", {});
  if (Number.isFinite(http)) {
    if (http === 404 || http === 410) return out("careers_not_found", { http });
    if (http === 429) return out("rate_limited", { http });
    if (http >= 500) return out("server_error", { http });
    if (http === 401 || http === 403) return WALL.test(note) ? out("restricted_challenge", { http, wall: (note.match(WALL)?.[1] ?? "").toLowerCase() }) : out("access_denied", { http, why: "no challenge page on record: not proof of a wall" });
    if (http >= 400) return out("access_denied", { http });
  }
  if (/did not finish loading|timed? ?out/i.test(note)) return out("load_timeout", {});
  if (/does not handle yet|queued for its adapter/.test(note)) return out("unsupported_system", { system: sys });
  if (/does not look like this employer/.test(note)) return out("board_unconfirmed", { system: sys });
  if (/its job feed returned nothing|answered no openings|\b0 openings\b/.test(note)) return out("board_empty", { system: sys });
  if (/^browser: saw [a-z]+ .*\bbut\b/i.test(note)) return out("board_unconfirmed", { system: sys });
  if (/please (sign|log) in|login required|sign-in wall/i.test(note)) return out("sign_in_required", {});
  if (/not an employer|irrelevant|no website of its own|a directory listing|marketplace listing/i.test(note)) return out("irrelevant_business", {});
  if (/no application system recognised|nothing recognised|no careers page/i.test(note)) return out("no_system_found", {});
  if (/refused the visit/i.test(note)) return out("access_denied", { why: "a refusal with no status or code on record" });
  if (/\b(TypeError|ReferenceError|SyntaxError|Cannot read propert|is not a function|undefined)\b/.test(note)) return out("parsing_defect", { why: "this program's own error in the note" });
  return out("unclassified", {});
}

/**
 * Days until the next look for a failure, by its class and how many times in
 * a row it failed (n), where the class sets its own pace: temporary failures
 * back off 1, 3, 7 days (a slow site 3, 7; a rate limit 1); a TLS error 14; a
 * dead name 30. null: the caller's own pace stands. Pure.
 */
export function retryDays(cls, n = 1) {
  const i = Math.max(0, Math.min(2, (Number(n) || 1) - 1));
  if (cls === "connection_temporary" || cls === "server_error") return [1, 3, 7][i];
  if (cls === "load_timeout") return [3, 7, 7][i];
  if (cls === "rate_limited") return 1;
  if (cls === "tls_error") return 14;
  if (cls === "dns_failure") return 30;
  return null;
}

/** The class to store beside discovery.fail: { cls, group, ev } (compact; no address, no page text). */
export function storedFailure(row) {
  const c = failureClass(row);
  if (!c) return null;
  const ev = {};
  for (const k of ["code", "http", "system", "wall", "from"]) if (c.evidence[k] != null && c.evidence[k] !== "") ev[k] = c.evidence[k];
  return { cls: c.cls, group: c.group, ev };
}

/** Counts by class and group, and the resolver's old word against the new class. rows: failed rows. */
export function failureCounts(rows = []) {
  const by = {};
  const group = {};
  const oldVsNew = {};
  let n = 0;
  for (const r of rows) {
    const c = failureClass(r);
    if (!c) continue;
    n++;
    by[c.cls] = (by[c.cls] ?? 0) + 1;
    group[c.group] = (group[c.group] ?? 0) + 1;
    const old = /refused the visit/i.test(String(r.note ?? "")) ? "refused" : /no application system recognised/.test(String(r.note ?? "")) ? "nothing recognised" : /does not handle yet|queued for its adapter/.test(String(r.note ?? "")) ? "unsupported" : /did not finish loading/.test(String(r.note ?? "")) ? "timeout" : "other";
    ((oldVsNew[old] ??= {})[c.cls] = (oldVsNew[old][c.cls] ?? 0) + 1);
  }
  return { failed: n, by_class: by, by_group: group, old_vs_new: oldVsNew };
}

/** The browser error as stored in a resolver note: its code (or HTTP status) only, never the address it carried. */
export function blockedWords(blocked) {
  const b = String(blocked ?? "");
  const code = netCode(b);
  if (code) return code;
  const http = b.match(/\bHTTP \d{3}\b/)?.[0];
  if (http) return http;
  return b.replace(/https?:\/\/\S+/g, "").replace(/\s+at\s*$/, "").trim().slice(0, 60);
}

/** The resolver's note for a visit that did not get a page: a refusal only where the site answered. */
export function visitFailedNote(blocked) {
  const w = blockedWords(blocked);
  const code = netCode(w);
  if (code && DNS.test(code)) return `browser: the careers site's name does not resolve (${w})`;
  if (code && TLS.test(code)) return `browser: the careers site's secure connection failed (${w})`;
  if (code) return `browser: the careers site could not be reached (${w})`;
  return `browser: the careers site refused the visit (${w})`;
}
