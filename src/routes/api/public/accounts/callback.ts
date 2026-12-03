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
      GET: async ({ request }) => {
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

        const { verifyOAuthState, exchangeOAuthCode } = await import("@/lib/external-accounts.server");
        const verified = await verifyOAuthState(state);
        if (!verified) return back(false, "Connection state expired or invalid. Try again.");

        const { supabaseAdmin: everybody } = await import("@/integrations/supabase/client.server");
        const { forUser, personFor } = await import("@/lib/scope.server");
        const who = await personFor(everybody, new Request(request.url, { headers: { "x-act-as": verified.userId } }));
        if (!who) return back(false, "No active member workspace found.", verified.provider);

        const token = await exchangeOAuthCode(verified.provider, code, cookieData.verifier ?? null);
        if (!token.ok || !token.access_token) {
          return back(false, token.error ?? "Token exchange failed.", verified.provider);
        }

        const scopes = String(token.scope ?? "")
          .split(/[\s,]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        const { detectCapabilities } = await import("@/lib/external-accounts");
        const caps = detectCapabilities(verified.provider, scopes, false);
        const { seal } = await import("@/lib/sealed");

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const db = forUser(everybody, who) as any;
        const nowIso = new Date().toISOString();
        const expiresAt = token.expires_in ? new Date(Date.now() + token.expires_in * 1000).toISOString() : null;

        await db.from("external_account_connections").upsert(
          {
            provider: verified.provider,
            status: "connected",
            access_token: await seal(token.access_token, `external_account_connections.${verified.provider}.access_token`),
            ...(token.refresh_token
              ? { refresh_token: await seal(token.refresh_token, `external_account_connections.${verified.provider}.refresh_token`) }
              : {}),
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

        return back(true, `Connected ${verified.provider}.`, verified.provider);
      },
    },
  },
});