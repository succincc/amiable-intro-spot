// Test accounts, on the server: the same rule as the engine's testfence.mjs.
//
// An account whose sign-in address is on a reserved test domain (RFC 2606 /
// RFC 6761: *.test, *.example, *.invalid, *.localhost, example.com/.net/.org)
// or listed in TEST_ACCOUNT_EMAILS / TEST_ACCOUNT_DOMAINS is a TEST account.
// For one, the server sends no email to a non-test address, places no call
// and dispatches no workflow. Decided here, at the shared send/call/dispatch
// points, so no page can get round it.
//
// The local mail stand-in (loadtest/e2e/gmailstub.mjs) is reached only when
// the server's own environment says this is a test stack (APN_TEST_STACK=1)
// AND the stand-in's address is loopback: never from a request, never a
// remote host, so a real account in production can never be pointed at it.

const RESERVED = /(^|\.)(test|example|invalid|localhost)$|^example\.(com|net|org)$/i;

type Env = Record<string, string | undefined>;
const env = (): Env => (typeof process === "undefined" ? {} : (process.env as Env));
const listOf = (s: string | undefined) =>
  String(s ?? "")
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);

/** The domain part of an address ("" where none). */
export function emailDomain(email: unknown): string {
  const m = /@([^@\s>]+)>?\s*$/.exec(String(email ?? "").trim());
  return m ? m[1]!.toLowerCase().replace(/\.$/, "") : "";
}

/** Whether an address is a test address. */
export function isTestEmail(email: unknown, e: Env = env()): boolean {
  const a = String(email ?? "")
    .trim()
    .toLowerCase()
    .replace(/^.*<|>$/g, "");
  if (!a.includes("@")) return false;
  if (listOf(e["TEST_ACCOUNT_EMAILS"]).includes(a)) return true;
  const d = emailDomain(a);
  if (!d) return false;
  if (RESERVED.test(d)) return true;
  return listOf(e["TEST_ACCOUNT_DOMAINS"]).some((x) => d === x || d.endsWith(`.${x}`));
}

/** Every address in a To/Cc value ("a@x, B <b@y>"). */
export function addressesIn(value: unknown): string[] {
  return String(value ?? "")
    .split(/[,;]/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => (/<([^>]+)>/.exec(x)?.[1] ?? x).trim());
}

/**
 * Whether a test account may send to these recipients: every one a test
 * address. A real account is never asked (always allowed here).
 */
export function testSendAllowed(
  testAccount: boolean,
  recipients: unknown[],
  e: Env = env(),
): boolean {
  if (!testAccount) return true;
  const all = recipients.flatMap((r) => addressesIn(r));
  return all.length > 0 && all.every((a) => isTestEmail(a, e));
}

const loopback = (u: string) => {
  try {
    const h = new URL(u).hostname.toLowerCase().replace(/^\[|\]$/g, "");
    return h === "127.0.0.1" || h === "::1" || h === "localhost";
  } catch {
    return false;
  }
};

/**
 * The base address to use for one of Google's APIs: the real one, unless the
 * server's own environment names a loopback stand-in on a test stack.
 */
export function googleBase(real: string, standInVar: string, e: Env = env()): string {
  const alt = e[standInVar];
  if (e["APN_TEST_STACK"] === "1" && alt && loopback(alt)) return alt.replace(/\/+$/, "");
  return real;
}

/** The plain reason a refusal gives. */
export const TEST_REFUSAL =
  "This is a test account: it only reaches test addresses and test sites. Nothing was sent.";

/** Whether the signed-in person's claims name a test account. */
export function testClaims(claims: unknown, e: Env = env()): boolean {
  const c = (claims ?? {}) as Record<string, unknown>;
  return isTestEmail(c["email"], e);
}
