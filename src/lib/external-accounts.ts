// ============================================================================
// external-accounts.ts — browser-safe catalog & pure capability/state rules
// for per-member OAuth external account connectivity (ZipRecruiter, Indeed,
// LinkedIn, Monster).
//
// Rules:
// - Never collects or stores raw third-party passwords or browser cookies.
// - Clearly distinguishes disconnected, awaiting_approval, connected,
//   search_enabled, and apply_enabled states.
// - Unverified application capabilities stay disabled until provider
//   authorization is explicitly verified.
// ============================================================================

export type ExternalProviderId = "ziprecruiter" | "indeed" | "linkedin" | "monster";

export type ExternalAccountStatus =
  | "disconnected"
  | "awaiting_approval"
  | "connected"
  | "expired"
  | "error"
  | "revoked";

export type ExternalProviderSpec = {
  id: ExternalProviderId;
  name: string;
  authEndpoint: string | null;
  tokenEndpoint: string | null;
  revokeEndpoint: string | null;
  pkce: boolean;
  clientIdMetadataSupported: boolean;
  requestedScopes: string[];
  searchScopes: string[];
  /** Scopes advertised by provider metadata for apply — kept disabled until verified. */
  advertisedApplyScopes: string[];
  /** True only when official, verified candidate application submission is authorized. */
  applySupported: boolean;
  approvalRequirement: string;
  docsUrl: string;
};

export const EXTERNAL_PROVIDERS: Record<ExternalProviderId, ExternalProviderSpec> = {
  ziprecruiter: {
    id: "ziprecruiter",
    name: "ZipRecruiter",
    authEndpoint: "https://www.ziprecruiter.com/oauth2/authorize",
    tokenEndpoint: "https://www.ziprecruiter.com/oauth2/token",
    revokeEndpoint: "https://www.ziprecruiter.com/oauth2/revoke",
    pkce: true,
    clientIdMetadataSupported: true,
    requestedScopes: ["mcp:search"],
    searchScopes: ["mcp:search"],
    advertisedApplyScopes: ["mcp:apply"],
    applySupported: false, // mcp:apply is advertised in OAuth metadata but unverified; kept disabled
    approvalRequirement:
      "OAuth 2.0 Client ID Metadata Document at /api/public/oauth-client-metadata + ZipRecruiter client/egress approval to clear HTTP 403.",
    docsUrl: "https://www.ziprecruiter.com/partner/documentation/mcp-connector/",
  },
  indeed: {
    id: "indeed",
    name: "Indeed",
    authEndpoint: null,
    tokenEndpoint: null,
    revokeEndpoint: null,
    pkce: true,
    clientIdMetadataSupported: false,
    requestedScopes: ["job_seeker:search"],
    searchScopes: ["job_seeker:search"],
    advertisedApplyScopes: [],
    applySupported: false,
    approvalRequirement:
      "Indeed Partner Agreement + Permitted AI Connector approval (platform-by-platform; no public apply API).",
    docsUrl: "https://docs.indeed.com/mcp",
  },
  linkedin: {
    id: "linkedin",
    name: "LinkedIn",
    authEndpoint: "https://www.linkedin.com/oauth/v2/authorization",
    tokenEndpoint: "https://www.linkedin.com/oauth/v2/accessToken",
    revokeEndpoint: null,
    pkce: false,
    clientIdMetadataSupported: false,
    requestedScopes: ["openid", "profile", "email"],
    searchScopes: [],
    advertisedApplyScopes: [],
    applySupported: false,
    approvalRequirement:
      "LinkedIn Talent Solutions Partner Program approval (ATS-only) for job/apply APIs; self-serve OAuth covers identity only.",
    docsUrl: "https://learn.microsoft.com/en-us/linkedin/talent/apply-connect",
  },
  monster: {
    id: "monster",
    name: "Monster",
    authEndpoint: null,
    tokenEndpoint: null,
    revokeEndpoint: null,
    pkce: true,
    clientIdMetadataSupported: false,
    requestedScopes: [],
    searchScopes: [],
    advertisedApplyScopes: [],
    applySupported: false,
    approvalRequirement:
      "Monster / BOLD Partner Agreement and partner-issued API token for Job Search API (api.jobs.com) or Easy Apply integration.",
    docsUrl: "https://partner.monster.com/job-search",
  },
};

export const EXTERNAL_PROVIDER_LIST: ExternalProviderSpec[] = [
  EXTERNAL_PROVIDERS.ziprecruiter,
  EXTERNAL_PROVIDERS.indeed,
  EXTERNAL_PROVIDERS.linkedin,
  EXTERNAL_PROVIDERS.monster,
];

export function isExternalProvider(value: unknown): value is ExternalProviderId {
  return typeof value === "string" && value in EXTERNAL_PROVIDERS;
}

/** Pure capability detection from granted scopes + provider authorization status. */
export function detectCapabilities(
  provider: ExternalProviderId,
  scopes: string[],
  verifiedApplyAllowed = false,
): { searchCapable: boolean; applyCapable: boolean } {
  const spec = EXTERNAL_PROVIDERS[provider];
  const set = new Set((scopes ?? []).map((s) => String(s).trim().toLowerCase()).filter(Boolean));
  const searchCapable = spec.searchScopes.length > 0 && spec.searchScopes.some((s) => set.has(s.toLowerCase()));
  const applyCapable =
    spec.applySupported === true &&
    verifiedApplyAllowed === true &&
    spec.advertisedApplyScopes.length > 0 &&
    spec.advertisedApplyScopes.some((s) => set.has(s.toLowerCase()));
  return { searchCapable, applyCapable };
}

/** Whether an access token is expired or within the refresh buffer (default 5 min). */
export function needsTokenRefresh(
  expiresAt: string | null | undefined,
  now = Date.now(),
  bufferMs = 5 * 60_000,
): boolean {
  if (!expiresAt) return false;
  const ts = Date.parse(expiresAt);
  if (!Number.isFinite(ts)) return false;
  return ts - now <= bufferMs;
}

/**
 * START/STOP gate for an external account connection:
 * runs only when connected, the capability is enabled, and (if respect_autopilot is true)
 * the member's autopilot is currently running.
 */
export function canRunForMember(
  row: {
    status?: string | null;
    search_enabled?: boolean | null;
    apply_enabled?: boolean | null;
    respect_autopilot?: boolean | null;
  } | null,
  autopilotRunning: boolean,
  action: "search" | "apply",
): { allowed: boolean; reason: string } {
  if (!row || row.status !== "connected") return { allowed: false, reason: "not_connected" };
  if (row.respect_autopilot !== false && !autopilotRunning) return { allowed: false, reason: "autopilot_stopped" };
  if (action === "search" && row.search_enabled !== true) return { allowed: false, reason: "search_disabled" };
  if (action === "apply" && row.apply_enabled !== true) return { allowed: false, reason: "apply_disabled" };
  return { allowed: true, reason: "ok" };
}

export type ExternalAccountSummary = {
  provider: ExternalProviderId;
  name: string;
  status: ExternalAccountStatus;
  configured: boolean;
  account_label: string | null;
  scopes: string[];
  search_enabled: boolean;
  apply_enabled: boolean;
  search_capable: boolean;
  apply_capable: boolean;
  respect_autopilot: boolean;
  token_expires_at: string | null;
  last_validated_at: string | null;
  last_error: string | null;
  connected_at: string | null;
  revoked_at: string | null;
  approval_requirement: string;
  docs_url: string;
};