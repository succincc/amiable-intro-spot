import { createFileRoute } from "@tanstack/react-router";

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return null;
}

export async function handleOAuthCallback(
  request: Request,
  deps?: {
    verifyOAuthState?: (state: string | null) => Promise<{ userId: string; provider: string } | null>;
    exchangeOAuthCode?: (provider: string, code: string, verifier: string | null) => Promise<{
      ok: boolean;
      access_token?: string;
      refresh_token?: string | null;
      expires_in?: number | null;
      scope?: string | null;
      error?: string;
    }>;
    resolveUser?: (userId: string, requestUrl: string) => Promise<{ who: string | null; db: unknown }>;
    seal?: (value: string, context: string) => Promise<string>;
  },
): Promise<Response> {
  const url = new URL(request.url);
  const base = url.origin;
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");
  const state = url.searchParams.get("state");

  const back = (ok: boolean, message: string, provider = "") =>
    new Response(null, {
      status: 302,
      headers: {
        Location: `${base}/settings?section=account&ext=${ok ? "connected" : "failed"}${provider ? `&provider=${encodeURIComponent(provider)}` : ""}&detail=${encodeURIComponent(message)}`,
        "Set-Cookie": "apn_ext_oauth=; Path=/api/public/accounts/callback; Max-Age=0; HttpOnly; SameSite=Lax; Secure",
      },
    });

  if (error) {
    const safe = /^[a-z0-9_.-]{1,48}$/i.test(error) ? error : "access_denied";
    return back(false, safe === "access_denied" ? "Connection cancelled." : `Provider refused connection (${safe}).`);
  }
  if (!code || !state) return back(false, "Missing authorization code or state.");

  const rawCookie = readCookie(request.headers.get("cookie"), "apn_ext_oauth");
  let cookieData: { state?: string; verifier?: string | null } | null = null;
  try {
    if (rawCookie) cookieData = JSON.parse(decodeURIComponent(rawCookie));
  } catch {
    cookieData = null;
  }
  if (!cookieData?.state || cookieData.state !== state) {
    return back(false, "This connection was not started from your session, or it expired. Try again.");
  }

  const extMod = deps?.verifyOAuthState && deps?.exchangeOAuthCode ? null : await import("@/lib/external-accounts.server");
  const verifyFn = deps?.verifyOAuthState ?? extMod!.verifyOAuthState;
  const exchangeFn = deps?.exchangeOAuthCode ?? (extMod!.exchangeOAuthCode as NonNullable<NonNullable<typeof deps>["exchangeOAuthCode"]>);

  const verified = await verifyFn(state);
  if (!verified) return back(false, "Connection state expired or invalid. Try again.");

  let who: string | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any = null;
  if (deps?.resolveUser) {
    const resolved = await deps.resolveUser(verified.userId, request.url);
    who = resolved.who;
    db = resolved.db;
  } else {
    const { supabaseAdmin: everybody } = await import("@/integrations/supabase/client.server");
    const { forUser, memberNamed } = await import("@/lib/scope.server");
    // The member named by the HMAC-signed state, already matched to this browser's one-time cookie above.
    who = await memberNamed(everybody, verified.userId);
    if (who) db = forUser(everybody, who);
  }
  if (!who || !db) return back(false, "No active member workspace found.", verified.provider);

  const token = await exchangeFn(verified.provider, code, cookieData.verifier ?? null);
  if (!token.ok || !token.access_token) {
    return back(false, token.error ?? "Token exchange failed.", verified.provider);
  }

  const scopes = String(token.scope ?? "")
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const { detectCapabilities } = await import("@/lib/external-accounts");
  const caps = detectCapabilities(verified.provider as Parameters<typeof detectCapabilities>[0], scopes, false);
  const sealFn = deps?.seal ?? (await import("@/lib/sealed")).seal;

  const nowIso = new Date().toISOString();
  const expiresAt = token.expires_in ? new Date(Date.now() + token.expires_in * 1000).toISOString() : null;

  try {
    const sealedAccess = await sealFn(token.access_token, "external_account_connections.access_token");
    const sealedRefresh = token.refresh_token
      ? await sealFn(token.refresh_token, "external_account_connections.refresh_token")
      : null;

    const result = await db.from("external_account_connections").upsert(
      {
        user_id: who,
        provider: verified.provider,
        status: "connected",
        access_token: sealedAccess,
        ...(sealedRefresh ? { refresh_token: sealedRefresh } : {}),
        token_expires_at: expiresAt,
        scopes,
        search_enabled: caps.searchCapable,
        apply_enabled: false, // unverified application capabilities stay disabled
        last_validated_at: nowIso,
        last_error: null,
        connected_at: nowIso,
        revoked_at: null,
        updated_at: nowIso,
      },
      { onConflict: "user_id,provider" },
    );
    if (result?.error) {
      const codeMsg = typeof result.error?.code === "string" ? ` (${result.error.code})` : "";
      return back(false, `Could not save ${verified.provider} connection${codeMsg}. Please try again.`, verified.provider);
    }
  } catch {
    return back(false, `Could not save ${verified.provider} connection. Please try again.`, verified.provider);
  }

  return back(true, `Connected ${verified.provider}.`, verified.provider);
}

/**
 * Unified OAuth 2.0 callback for per-member external account connections
 * (ZipRecruiter, Indeed, LinkedIn, Monster).
 *
 * Public route because the provider redirects the browser back here.
 * Bound to the initiating member by an HMAC-signed state AND a one-time
 * HttpOnly cookie containing the state and PKCE verifier.
 */
export const Route = createFileRoute("/api/public/accounts/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => handleOAuthCallback(request),
    },
  },
});