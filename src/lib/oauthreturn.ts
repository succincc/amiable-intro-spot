// ============================================================================
// oauthreturn.ts — where the browser goes back to after Google's consent page
// (the first beta tester, 5 Dec 2026: connecting Gmail during onboarding left
// them on Settings instead of the next onboarding step).
//
// The page that pressed "Connect Gmail" names a path on this site
// (gmailAuthUrl({ returnTo })); it is kept in a short HttpOnly cookie on the
// callback's own path next to the connect cookie, and the callback
// (routes/api/public/google/callback.ts) sends the browser there with the
// result. Both ends hold the path to the same rule, so nothing but one of the
// panel's own pages is ever a destination: never another site, never a
// scheme, never "//host" or a backslash a browser would read as a host.
//
// Pure: no imports, nothing read or written.
// ============================================================================

/** The return cookie: set by gmailAuthUrl, read and cleared by the callback. */
export const RETURN_COOKIE = "apn_greturn";

/** Where a connection started from Settings (or from nowhere named) returns. */
export const DEFAULT_RETURN = "/settings";

/** The panel's pages a Google connection may return to: Settings, onboarding, and Home (its setup list). */
const PAGES = new Set(["/settings", "/onboarding", "/dashboard"]);

/**
 * The same-site relative path `v` names, normalised (path and query only),
 * or null when it is not one of the panel's own pages a connection may
 * return to.
 */
export function safeReturnPath(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v;
  if (!t || t.length > 200) return null;
  // A path on this site only: one leading slash, no "//", no backslash, no
  // control characters or spaces (a browser drops some of them and reads a host).
  if (!t.startsWith("/") || t.startsWith("//")) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\\\s\u0000-\u001f\u007f]/.test(t)) return null;
  let u: URL;
  try {
    u = new URL(t, "https://applynow.invalid");
  } catch {
    return null;
  }
  if (u.origin !== "https://applynow.invalid") return null;
  if (!PAGES.has(u.pathname)) return null;
  // The result is the callback's to add; a return path never carries one of its own.
  u.searchParams.delete("gmail");
  u.searchParams.delete("detail");
  const q = u.searchParams.toString();
  return `${u.pathname}${q ? `?${q}` : ""}`;
}

/** The return cookie's path from a Cookie header, checked again, or null. */
export function returnPathFrom(cookieHeader: string | null | undefined): string | null {
  for (const part of String(cookieHeader ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === RETURN_COOKIE) {
      try {
        return safeReturnPath(decodeURIComponent(part.slice(i + 1).trim()));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** The destination with the connection's result added: `gmail=connected|failed&detail=...`. */
export function withResult(path: string | null, ok: boolean, detail: string): string {
  const base = safeReturnPath(path) ?? DEFAULT_RETURN;
  const u = new URL(base, "https://applynow.invalid");
  u.searchParams.set("gmail", ok ? "connected" : "failed");
  u.searchParams.set("detail", detail);
  return `${u.pathname}?${u.searchParams.toString()}`;
}
