/* eslint-disable @typescript-eslint/no-explicit-any */
// ============================================================================
// src/lib/mcp/auth.server.ts — Fail-closed authentication, authorization,
// rate limiting, and response redaction for the ApplyNow read-only MCP server.
//
// Security invariants:
// - Every request must carry a valid Supabase Bearer JWT.
// - Token validity is verified live via supabase.auth.getUser(token), so
//   expired, signed-out, banned, or revoked tokens are rejected immediately.
// - Active membership is verified live via the caller's own session calling
//   public.is_active_member(); pending, denied, revoked, or errored checks
//   fail closed (403).
// - Administrator status is verified live via public.is_app_owner() on the
//   caller's own session; any error or non-true value yields isAdmin = false.
// - Per-caller rate limiting bounds request volume and returns 429 + Retry-After.
//   (Note: in-memory isolate limiter on Cloudflare Workers; each isolate enforces
//   its own window because the backend has no shared rate-limiting primitive.)
// ============================================================================

import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { redactInside } from "@/lib/appevidence";

export type McpCaller = {
  userId: string;
  isAdmin: boolean;
  supabase: any;
};

export type McpAuthResult =
  | { ok: true; caller: McpCaller }
  | { ok: false; status: 401 | 403 | 500; code: string; message: string };

export type McpAuthDeps = {
  createUserClient?: (token: string) => any;
  supabaseUrl?: string;
  supabasePublishableKey?: string;
};

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

function createSupabaseFetch(supabaseKey: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
    );
    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    }
    if (isNewSupabaseApiKey(supabaseKey) && headers.get("Authorization") === `Bearer ${supabaseKey}`) {
      headers.delete("Authorization");
    }
    headers.set("apikey", supabaseKey);
    return fetch(input, { ...init, headers });
  };
}

/** Extract and structurally validate a Bearer JWT from an Authorization header. */
export function extractBearerToken(headers: Headers): string | null {
  const raw = headers.get("authorization");
  if (!raw || !raw.startsWith("Bearer ")) return null;
  const token = raw.slice(7).trim();
  if (!token || token.length > 8192) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((p) => p.length === 0)) return null;
  return token;
}

/**
 * Authenticate an incoming MCP request against Supabase Auth and ApplyNow
 * membership/owner RPCs. Always fails closed.
 */
export async function authenticateMcpRequest(
  request: Request,
  deps: McpAuthDeps = {},
): Promise<McpAuthResult> {
  const token = extractBearerToken(request.headers);
  if (!token) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Valid Bearer token required.",
    };
  }

  let supabase: any;
  if (deps.createUserClient) {
    supabase = deps.createUserClient(token);
  } else {
    const url = deps.supabaseUrl ?? process.env["SUPABASE_URL"];
    const key = deps.supabasePublishableKey ?? process.env["SUPABASE_PUBLISHABLE_KEY"];
    if (!url || !key) {
      return {
        ok: false,
        status: 500,
        code: "SERVER_MISCONFIGURED",
        message: "Authentication backend unavailable.",
      };
    }
    supabase = createClient<Database>(url, key, {
      global: {
        fetch: createSupabaseFetch(key),
        headers: { Authorization: `Bearer ${token}` },
      },
      auth: {
        storage: undefined,
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  // Live validation against Supabase Auth rejects expired, revoked, or banned tokens.
  let userId: string | null = null;
  try {
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user?.id) {
      return {
        ok: false,
        status: 401,
        code: "TOKEN_INVALID",
        message: "Authorization token is invalid, expired, or revoked.",
      };
    }
    userId = String(data.user.id);
  } catch {
    return {
      ok: false,
      status: 401,
      code: "TOKEN_INVALID",
      message: "Authorization token could not be verified.",
    };
  }

  // Fail-closed active-member check (mirrors activeperson.server.ts).
  try {
    const active = await supabase.rpc("is_active_member");
    if (active?.error || active?.data !== true) {
      return {
        ok: false,
        status: 403,
        code: "MEMBER_INACTIVE",
        message: "This account is not active.",
      };
    }
  } catch {
    return {
      ok: false,
      status: 403,
      code: "MEMBER_INACTIVE",
      message: "This account is not active.",
    };
  }

  // Fail-closed administrator check: only explicit boolean true grants admin diagnostics.
  let isAdmin = false;
  try {
    const own = await supabase.rpc("is_app_owner");
    isAdmin = !own?.error && own?.data === true;
  } catch {
    isAdmin = false;
  }

  return { ok: true, caller: { userId, isAdmin, supabase } };
}

/** Per-caller sliding-window rate limiter with bounded memory. */
export class McpRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;
  private readonly now: () => number;

  constructor(opts: { maxRequests?: number; windowMs?: number; maxKeys?: number; now?: () => number } = {}) {
    this.maxRequests = opts.maxRequests ?? 60;
    this.windowMs = opts.windowMs ?? 60_000;
    this.maxKeys = opts.maxKeys ?? 500;
    this.now = opts.now ?? (() => Date.now());
  }

  check(key: string): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
    const t = this.now();
    const cutoff = t - this.windowMs;
    const prev = (this.hits.get(key) ?? []).filter((ts) => ts > cutoff);
    if (prev.length >= this.maxRequests) {
      this.hits.set(key, prev);
      const oldest = prev[0] ?? t;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.windowMs - t) / 1000));
      return { allowed: false, remaining: 0, retryAfterSeconds };
    }
    if (!this.hits.has(key) && this.hits.size >= this.maxKeys) {
      const firstKey = this.hits.keys().next().value;
      if (firstKey !== undefined) this.hits.delete(firstKey);
    }
    prev.push(t);
    this.hits.set(key, prev);
    return { allowed: true, remaining: Math.max(0, this.maxRequests - prev.length), retryAfterSeconds: 0 };
  }

  reset(): void {
    this.hits.clear();
  }
}

export const defaultMcpRateLimiter = new McpRateLimiter({ maxRequests: 60, windowMs: 60_000 });

const SECRET_PATTERN =
  /\b(Bearer\s+[A-Za-z0-9._-]{16,}|sb_secret_[A-Za-z0-9_-]+|sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{20,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/g;

/** Strip sensitive identifiers and accidental secret tokens from any text returned by MCP. */
export function sanitizeMcpText(value: unknown, maxLen = 240): string {
  const cleaned = redactInside(String(value ?? ""))
    .replace(SECRET_PATTERN, "[redacted]")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
}