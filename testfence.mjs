// Test accounts are held to the test fixtures, by the engine itself.
//
// An account whose sign-in address is on a reserved test domain (RFC 2606 /
// RFC 6761: *.test, *.example, *.invalid, *.localhost, example.com/.net/.org)
// or listed in TEST_ACCOUNT_EMAILS / TEST_ACCOUNT_DOMAINS is a TEST account.
// For one, the engine's browser goes only to fixture hosts (loopback and
// TEST_FIXTURE_HOSTS), presses nothing anywhere else, and opens no
// assessment anywhere else, whatever the page, the database or a lane asks.
// The hold is one-way: once on in a process, nothing switches it off.
//
// Whose round it is comes from forusers.mjs (AP_TEST_ACCOUNT, from the
// member's sign-in address), from the runner's own sign-in address when no
// one else is acted for, and from the profile's address once it is read:
// any one of them on a test domain is enough. Counted, never printed with a
// value (quiet.mjs).

/** Reserved by RFC 2606 / RFC 6761: never a real mailbox or a real site. */
const RESERVED = /(^|\.)(test|example|invalid|localhost)$|^example\.(com|net|org)$/i;

import { ownerRound } from "./enginecreds.mjs";

const listOf = (s) => String(s ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);

/** The domain part of an address ("" where none). */
export function emailDomain(email) {
  const m = /@([^@\s>]+)>?\s*$/.exec(String(email ?? "").trim());
  return m ? m[1].toLowerCase().replace(/\.$/, "") : "";
}

/** Whether a domain is reserved for tests (or listed as a test domain). */
export function isTestDomain(domain, env = process.env) {
  const d = String(domain ?? "").toLowerCase().replace(/\.$/, "");
  if (!d) return false;
  if (RESERVED.test(d)) return true;
  return listOf(env.TEST_ACCOUNT_DOMAINS).some((x) => d === x || d.endsWith(`.${x}`));
}

/** Whether an address is a test address: on a reserved domain, or listed. */
export function isTestEmail(email, env = process.env) {
  const e = String(email ?? "").trim().toLowerCase().replace(/^.*<|>$/g, "");
  if (!e.includes("@")) return false;
  if (listOf(env.TEST_ACCOUNT_EMAILS).includes(e)) return true;
  return isTestDomain(emailDomain(e), env);
}

// The test harness's own name resolver (outbound.mjs resolveForTests, called only by selftest.mjs and
// agentbench.mjs, whose browsers map those names to this machine): a name it sends to loopback is a fixture.
let RESOLVER = null;
export function setFixtureResolver(fn) { RESOLVER = typeof fn === "function" ? fn : null; }

/** Whether an address is a fixture's: loopback, a host named in TEST_FIXTURE_HOSTS, or one the test resolver maps to loopback. Non-network schemes (data:, blob:, about:) are no site at all. */
export function fixtureUrl(url, env = process.env) {
  let u;
  try { u = new URL(String(url)); } catch { return false; }
  if (/^(data|blob|about):$/.test(u.protocol)) return true;
  if (!/^(https?|wss?):$/.test(u.protocol)) return false;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "127.0.0.1" || h === "::1" || h === "localhost" || h.endsWith(".localhost")) return true;
  if (listOf(env.TEST_FIXTURE_HOSTS).some((x) => h === x)) return true;
  try { return RESOLVER ? /^(127\.0\.0\.1|::1)$/.test(String(RESOLVER(h) ?? "")) : false; } catch { return false; }
}

/** Whether this round is a test account's, from what is known of it. */
export function fenceFor({ env = process.env, signInEmail = null, profileEmail = null } = {}) {
  if (env.AP_TEST_ACCOUNT === "1") return true;
  if (isTestEmail(signInEmail, env) || isTestEmail(profileEmail, env)) return true;
  // The runner's own login, when it is the one whose round this is.
  return ownerRound(env) && isTestEmail(env.APPLYPILOT_EMAIL, env);
}

/** The process's hold, and what it refused (counts only). */
export const FENCE = { on: false, refused: 0, by: {} };

/** Hosts the engine itself needs that are no employer's: the database and the free AI providers. */
const SERVICE_HOSTS = /(^|\.)(generativelanguage\.googleapis\.com|api\.groq\.com|openrouter\.ai)$/i;
export function serviceUrl(url, env = process.env) {
  let h;
  try { h = new URL(String(url)).hostname.toLowerCase(); } catch { return false; }
  let db = "";
  try { db = new URL(String(env.SUPABASE_URL ?? "")).hostname.toLowerCase(); } catch { /* none */ }
  return (db && h === db) || SERVICE_HOSTS.test(h);
}

/**
 * The engine's own requests (Node's fetch: hiring systems' APIs, feeds,
 * quick lanes) held the same way as the browser's: a fixture, the database
 * or a free AI provider, nothing else. Installed once, with the hold.
 */
function holdFetch() {
  if (typeof globalThis.fetch !== "function" || globalThis.fetch.__testfence) return;
  const real = globalThis.fetch;
  const held = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input?.url;
    if (FENCE.on && !serviceUrl(url) && fenceRefuses(url, "fetch")) return Promise.reject(new TypeError(`fetch refused: ${FENCE_WHY}`));
    return real(input, init);
  };
  held.__testfence = true;
  globalThis.fetch = held;
}

/** Hold this process to the fixtures. One-way: false never lifts a hold. */
export function holdToFixtures(on) {
  if (on) { FENCE.on = true; holdFetch(); }
  return FENCE.on;
}

/** Whether the hold refuses this address (counted by kind when it does). */
export function fenceRefuses(url, kind = "request", env = process.env) {
  if (!FENCE.on || fixtureUrl(url, env)) return false;
  FENCE.refused++;
  FENCE.by[kind] = (FENCE.by[kind] ?? 0) + 1;
  return true;
}

/** The plain reason a refusal gives. */
export const FENCE_WHY = "This is a test account: it may only reach the test sites; nothing was opened or sent elsewhere.";

/** One log line of counts (never a value). */
export function fenceLine(f = FENCE) {
  if (!f.on) return "";
  const by = Object.entries(f.by).map(([k, v]) => `${k} ${v}`).join(", ");
  return `Test account held to the test sites: ${f.refused} refused${by ? ` (${by})` : ""}.`;
}

// Held from the start where the process's own environment already says so.
holdToFixtures(fenceFor({ env: process.env }));
