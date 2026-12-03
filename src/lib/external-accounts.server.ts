/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  EXTERNAL_PROVIDERS,
  EXTERNAL_PROVIDER_LIST,
  detectCapabilities,
  needsTokenRefresh,
  type ExternalAccountStatus,
  type ExternalAccountSummary,
  type ExternalProviderId,
} from "@/lib/external-accounts";
import { seal as sealSecret, open as unsealSecret } from "@/lib/sealed";

const enc = (s: string) => new TextEncoder().encode(s);
const b64url = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

export function appBaseUrl(): string {
  return (process.env["APP_URL"] ?? "https://applynow.lol").replace(/\/+$/, "");
}

export function oauthRedirectUri(): string {
  return `${appBaseUrl()}/api/public/accounts/callback`;
}

export function oauthClientMetadataUrl(): string {
  return `${appBaseUrl()}/api/public/oauth-client-metadata`;
}

function stateSecret(): string {
  return (
    process.env["EXTERNAL_OAUTH_STATE_SECRET"] ??
    process.env["GOOGLE_CLIENT_SECRET"] ??
    process.env["SUPABASE_SERVICE_ROLE_KEY"] ??
    "draft-dev-state-secret"
  );
}

async function signHmac(text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    enc(`ext-oauth:${stateSecret()}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return b64url(await crypto.subtle.sign("HMAC", key, enc(text)));
}

export async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const raw = new Uint8Array(32);
  crypto.getRandomValues(raw);
  const verifier = b64url(raw);
  const digest = await crypto.subtle.digest("SHA-256", enc(verifier));
  return { verifier, challenge: b64url(digest) };
}

export async function createOAuthState(userId: string, provider: ExternalProviderId, now = Date.now()): Promise<string> {
  const exp = now + 20 * 60_000;
  const payload = `${userId}.${provider}.${exp}`;
  const sig = await signHmac(payload);
  return `${payload}.${sig}`;
}

export async function verifyOAuthState(
  state: string | null,
  now = Date.now(),
): Promise<{ userId: string; provider: ExternalProviderId } | null> {
  if (!state) return null;
  const parts = state.split(".");
  if (parts.length !== 4) return null;
  const [userId, provider, expStr, sig] = parts;
  if (!userId || !provider || !(provider in EXTERNAL_PROVIDERS) || !expStr || !sig) return null;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < now) return null;
  const expected = await signHmac(`${userId}.${provider}.${expStr}`);
  if (sig !== expected) return null;
  return { userId, provider: provider as ExternalProviderId };
}

export function providerRuntimeConfig(provider: ExternalProviderId): {
  configured: boolean;
  clientId: string | null;
  clientSecret: string | null;
  authEndpoint: string | null;
  tokenEndpoint: string | null;
  revokeEndpoint: string | null;
} {
  const spec = EXTERNAL_PROVIDERS[provider];
  const upper = provider.toUpperCase();
  const envClientId = process.env[`${upper}_OAUTH_CLIENT_ID`] ?? null;
  const envSecret = process.env[`${upper}_OAUTH_CLIENT_SECRET`] ?? null;
  const envAuth = process.env[`${upper}_OAUTH_AUTH_URL`] ?? spec.authEndpoint;
  const envToken = process.env[`${upper}_OAUTH_TOKEN_URL`] ?? spec.tokenEndpoint;
  const envRevoke = process.env[`${upper}_OAUTH_REVOKE_URL`] ?? spec.revokeEndpoint;

  // ZipRecruiter supports Client ID Metadata Document (opt-in via env flag so unapproved deployments stay honest)
  const clientId =
    envClientId ??
    (provider === "ziprecruiter" && process.env["ZIPRECRUITER_OAUTH_ENABLED"] === "on"
      ? oauthClientMetadataUrl()
      : null);

  const configured = Boolean(clientId && envAuth && envToken);
  return {
    configured,
    clientId,
    clientSecret: envSecret,
    authEndpoint: envAuth,
    tokenEndpoint: envToken,
    revokeEndpoint: envRevoke,
  };
}

export async function listMemberExternalAccounts(supabase: any): Promise<ExternalAccountSummary[]> {
  const { data } = await supabase
    .from("external_account_connections")
    .select(
      "provider,status,account_label,token_expires_at,scopes,search_enabled,apply_enabled,respect_autopilot,last_validated_at,last_error,connected_at,revoked_at",
    );
  const byProvider = new Map<string, any>((data ?? []).map((r: any) => [r.provider, r]));

  return EXTERNAL_PROVIDER_LIST.map((spec) => {
    const row = byProvider.get(spec.id);
    const cfg = providerRuntimeConfig(spec.id);
    const scopes: string[] = Array.isArray(row?.scopes) ? row.scopes : [];
    const caps = detectCapabilities(spec.id, scopes, false);
    const rawStatus: ExternalAccountStatus = row?.status
      ? (row.status as ExternalAccountStatus)
      : cfg.configured
        ? "disconnected"
        : "awaiting_approval";

    return {
      provider: spec.id,
      name: spec.name,
      status: rawStatus,
      configured: cfg.configured,
      account_label: row?.account_label ?? null,
      scopes,
      search_enabled: Boolean(row?.search_enabled && caps.searchCapable && rawStatus === "connected"),
      apply_enabled: false, // hard-gated off until provider authorization is verified
      search_capable: caps.searchCapable,
      apply_capable: caps.applyCapable,
      respect_autopilot: row?.respect_autopilot !== false,
      token_expires_at: row?.token_expires_at ?? null,
      last_validated_at: row?.last_validated_at ?? null,
      last_error: row?.last_error ?? null,
      connected_at: row?.connected_at ?? null,
      revoked_at: row?.revoked_at ?? null,
      approval_requirement: spec.approvalRequirement,
      docs_url: spec.docsUrl,
    };
  });
}

export async function buildAuthorizationStart(
  userId: string,
  provider: ExternalProviderId,
): Promise<
  | { ok: true; url: string; cookieHeader: string }
  | { ok: false; status: "awaiting_approval"; reason: string }
> {
  const spec = EXTERNAL_PROVIDERS[provider];
  const cfg = providerRuntimeConfig(provider);
  if (!cfg.configured || !cfg.authEndpoint || !cfg.clientId) {
    return {
      ok: false,
      status: "awaiting_approval",
      reason: `${spec.name} OAuth requires external approval/configuration: ${spec.approvalRequirement}`,
    };
  }
  const state = await createOAuthState(userId, provider);
  const pkce = spec.pkce ? await createPkcePair() : null;
  const url = new URL(cfg.authEndpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", cfg.clientId);
  url.searchParams.set("redirect_uri", oauthRedirectUri());
  url.searchParams.set("state", state);
  if (spec.requestedScopes.length) url.searchParams.set("scope", spec.requestedScopes.join(" "));
  if (pkce) {
    url.searchParams.set("code_challenge", pkce.challenge);
    url.searchParams.set("code_challenge_method", "S256");
  }
  const cookieVal = encodeURIComponent(JSON.stringify({ state, verifier: pkce?.verifier ?? null }));
  const cookieHeader = `apn_ext_oauth=${cookieVal}; Path=/api/public/accounts/callback; Max-Age=1200; HttpOnly; SameSite=Lax; Secure`;
  return { ok: true, url: url.toString(), cookieHeader };
}

export async function exchangeOAuthCode(
  provider: ExternalProviderId,
  code: string,
  codeVerifier: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<{
  ok: boolean;
  access_token?: string;
  refresh_token?: string | null;
  expires_in?: number | null;
  scope?: string | null;
  error?: string;
}> {
  const cfg = providerRuntimeConfig(provider);
  if (!cfg.configured || !cfg.tokenEndpoint || !cfg.clientId) {
    return { ok: false, error: "Provider OAuth is not configured." };
  }
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: cfg.clientId,
    redirect_uri: oauthRedirectUri(),
  });
  if (cfg.clientSecret) body.set("client_secret", cfg.clientSecret);
  if (codeVerifier) body.set("code_verifier", codeVerifier);

  const res = await fetchImpl(cfg.tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: body.toString(),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || !json?.access_token) {
    return { ok: false, error: String(json?.error_description ?? json?.error ?? `HTTP ${res.status}`).slice(0, 180) };
  }
  return {
    ok: true,
    access_token: String(json.access_token),
    refresh_token: typeof json.refresh_token === "string" ? json.refresh_token : null,
    expires_in: Number.isFinite(Number(json.expires_in)) ? Number(json.expires_in) : null,
    scope: typeof json.scope === "string" ? json.scope : null,
  };
}

export async function refreshMemberTokenIfNeeded(
  supabase: any,
  provider: ExternalProviderId,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; refreshed: boolean; status: ExternalAccountStatus; error?: string }> {
  const { data: row } = await supabase
    .from("external_account_connections")
    .select("status,access_token,refresh_token,token_expires_at,scopes")
    .eq("provider", provider)
    .maybeSingle();
  if (!row || row.status !== "connected") {
    return { ok: false, refreshed: false, status: (row?.status as ExternalAccountStatus) ?? "disconnected", error: "Not connected" };
  }
  const nowIso = new Date().toISOString();
  if (!needsTokenRefresh(row.token_expires_at)) {
    await supabase
      .from("external_account_connections")
      .update({ last_validated_at: nowIso, last_error: null, updated_at: nowIso })
      .eq("provider", provider);
    return { ok: true, refreshed: false, status: "connected" };
  }
  const cfg = providerRuntimeConfig(provider);
  if (!row.refresh_token || !cfg.tokenEndpoint || !cfg.clientId) {
    await supabase
      .from("external_account_connections")
      .update({ status: "expired", last_error: "Token expired and cannot be refreshed automatically.", updated_at: nowIso })
      .eq("provider", provider);
    return { ok: false, refreshed: false, status: "expired", error: "Token expired" };
  }
  const plainRefresh = await unsealSecret(row.refresh_token, `external_account_connections.${provider}.refresh_token`);
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: plainRefresh,
    client_id: cfg.clientId,
  });
  if (cfg.clientSecret) body.set("client_secret", cfg.clientSecret);
  const res = await fetchImpl(cfg.tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: body.toString(),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || !json?.access_token) {
    const msg = String(json?.error_description ?? json?.error ?? `Refresh HTTP ${res.status}`).slice(0, 180);
    await supabase
      .from("external_account_connections")
      .update({ status: "expired", last_error: msg, updated_at: nowIso })
      .eq("provider", provider);
    return { ok: false, refreshed: false, status: "expired", error: msg };
  }
  const expiresAt = Number.isFinite(Number(json.expires_in))
    ? new Date(Date.now() + Number(json.expires_in) * 1000).toISOString()
    : null;
  await supabase
    .from("external_account_connections")
    .update({
      status: "connected",
      access_token: await sealSecret(String(json.access_token), `external_account_connections.${provider}.access_token`),
      ...(json.refresh_token
        ? { refresh_token: await sealSecret(String(json.refresh_token), `external_account_connections.${provider}.refresh_token`) }
        : {}),
      token_expires_at: expiresAt,
      last_validated_at: nowIso,
      last_error: null,
      updated_at: nowIso,
    })
    .eq("provider", provider);
  return { ok: true, refreshed: true, status: "connected" };
}

export async function revokeMemberConnection(
  supabase: any,
  provider: ExternalProviderId,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean }> {
  const { data: row } = await supabase
    .from("external_account_connections")
    .select("access_token,refresh_token")
    .eq("provider", provider)
    .maybeSingle();
  const cfg = providerRuntimeConfig(provider);
  if (cfg.revokeEndpoint && cfg.clientId && (row?.refresh_token || row?.access_token)) {
    try {
      const tok = await unsealSecret(
        row.refresh_token ?? row.access_token,
        `external_account_connections.${provider}.${row.refresh_token ? "refresh_token" : "access_token"}`,
      );
      const body = new URLSearchParams({ token: tok, client_id: cfg.clientId });
      if (cfg.clientSecret) body.set("client_secret", cfg.clientSecret);
      await fetchImpl(cfg.revokeEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      });
    } catch {
      /* best-effort upstream revocation; local tokens are always cleared below */
    }
  }
  const nowIso = new Date().toISOString();
  await supabase.from("external_account_connections").upsert(
    {
      provider,
      status: "revoked",
      access_token: null,
      refresh_token: null,
      token_expires_at: null,
      scopes: [],
      search_enabled: false,
      apply_enabled: false,
      revoked_at: nowIso,
      last_error: null,
      updated_at: nowIso,
    },
    { onConflict: "user_id,provider" },
  );
  return { ok: true };
}