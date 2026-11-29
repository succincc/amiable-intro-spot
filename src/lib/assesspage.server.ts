// ============================================================================
// assesspage.server.ts — reading an assessment's candidate page, as anyone
// opening the link without signing in would see it.
//
// Only a known provider's page (assessagent.ts PROVIDERS hosts) is fetched,
// over https, at a public name, following at most three redirects that stay
// on such hosts. One GET with no cookies and no script run; nothing is
// pressed, filled or signed in to. A page that asks for a sign-in is read as
// "login" and left there. What comes back is plain text for the rules in
// assessagent.ts to match; it is never handed to a model and never printed.
// ============================================================================

import { PROVIDERS, hostIn } from "@/lib/assessagent";

const MAX_BYTES = 400_000;
const ALLOWED = PROVIDERS.flatMap((p) => p.hosts);

/** Whether this link may be read: https, a public name, a known provider's host. */
export function mayRead(link: string | null | undefined): URL | null {
  let u: URL;
  try {
    u = new URL(String(link ?? ""));
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  if (u.port && u.port !== "443") return null;
  const host = u.hostname.toLowerCase();
  // A name, never an address: no IPv4, no IPv6, nothing local.
  if (/^[\d.]+$/.test(host) || host.includes(":") || host === "localhost" || !host.includes(".")) return null;
  return hostIn(host, ALLOWED) ? u : null;
}

/** The text a person would read on an HTML page: no script, no style, no hidden blocks. */
export function visibleText(html: string): string {
  return String(html ?? "")
    .replace(/<(script|style|noscript|template|svg|head)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+\b(?:hidden|aria-hidden=["']?true|display:\s*none|visibility:\s*hidden)[^>]*>[\s\S]*?<\/[a-z0-9]+>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 30_000);
}

export type PageRead = { ok: true; host: string; text: string } | { ok: false; why: "not_allowed" | "refused" | "not_html" | "failed" };

/** One reading of the page, or why there was none. `fetcher` is for tests. */
export async function readCandidatePage(link: string | null | undefined, fetcher: typeof fetch = fetch): Promise<PageRead> {
  const firstUrl = mayRead(link);
  if (!firstUrl) return { ok: false, why: "not_allowed" };
  let u: URL = firstUrl;
  // One clock for the whole reading, redirects included: it runs inside the
  // mailbox's turn and never holds it past a few seconds.
  const signal = AbortSignal.timeout(6_000);
  try {
    for (let hop = 0; hop < 4; hop++) {
      const res: Response = await fetcher(u.toString(), {
        method: "GET",
        redirect: "manual",
        credentials: "omit",
        headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0 (compatible; candidate page reader)" },
        signal,
      } as RequestInit);
      if (res.status >= 300 && res.status < 400) {
        const next: string | null = res.headers.get("location");
        const to: URL | null = next ? mayRead(new URL(next, u).toString()) : null;
        if (!to) return { ok: false, why: "not_allowed" };
        u = to;
        continue;
      }
      if (!res.ok) return { ok: false, why: "refused" };
      if (!/text\/html|application\/xhtml/i.test(res.headers.get("content-type") ?? "")) return { ok: false, why: "not_html" };
      const body = (await res.text()).slice(0, MAX_BYTES);
      return { ok: true, host: u.hostname.toLowerCase(), text: visibleText(body) };
    }
    return { ok: false, why: "refused" };
  } catch {
    return { ok: false, why: "failed" };
  }
}
