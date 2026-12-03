import { createFileRoute } from "@tanstack/react-router";
import { EXTERNAL_PROVIDERS, type ExternalProviderId } from "@/lib/external-accounts";

/**
 * Engine-authenticated per-member OAuth bearer token resolver for supported
 * external discovery adapters (e.g., ZipRecruiter read-only search).
 *
 * Secured by `x-engine-key` (ENGINE_API_KEY). Never exposes refresh tokens.
 * Enforces member scope (`x-act-as` or owner), START/STOP (`profile.autopilot`),
 * `status === "connected"`, and `search_enabled === true`.
 */
export const Route = createFileRoute("/api/public/accounts/token")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { engineKeyOk, unauthorized } = await import("@/lib/enginekey.server");
        if (!engineKeyOk(request.headers)) return unauthorized();

        let provider: ExternalProviderId = "ziprecruiter";
        try {
          const body = (await request.json()) as { provider?: string } | null;
          if (body?.provider && body.provider in EXTERNAL_PROVIDERS) {
            provider = body.provider as ExternalProviderId;
          } else if (body?.provider) {
            return Response.json({ ok: false, token: null, reason: "unsupported_provider", scopes: [] }, { status: 400 });
          }
        } catch {
          // Default to ziprecruiter when no JSON body is provided
        }

        const { supabaseAdmin: everybody } = await import("@/integrations/supabase/client.server");
        const { forUser, personFor } = await import("@/lib/scope.server");
        const who = await personFor(everybody, request);
        if (!who) {
          return Response.json({ ok: false, token: null, reason: "no_member", scopes: [] }, { status: 404 });
        }

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const userDb = forUser(everybody, who) as any;
        const { data: prof } = await userDb.from("profile").select("autopilot").limit(1).maybeSingle();
        const autopilotOn = prof?.autopilot === true;

        const { getMemberExternalBearerToken } = await import("@/lib/external-accounts.server");
        const resolved = await getMemberExternalBearerToken(who, provider, {
          autopilotOn,
          dbOverride: everybody,
        });
        return Response.json(
          { ok: resolved.ok, token: resolved.token, reason: resolved.reason, scopes: resolved.scopes },
          { status: 200, headers: { "Cache-Control": "no-store" } },
        );
      },
    },
  },
});