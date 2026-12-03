import { createFileRoute } from "@tanstack/react-router";

/**
 * OAuth 2.0 Client ID Metadata Document (draft-ietf-oauth-client-id-metadata-document)
 * for MCP OAuth providers that advertise `client_id_metadata_document_supported: true`
 * (including ZipRecruiter's https://www.ziprecruiter.com/.well-known/oauth-authorization-server).
 *
 * Public read-only metadata; contains no secrets. Requests read-only search scope only.
 */
export const Route = createFileRoute("/api/public/oauth-client-metadata")({
  server: {
    handlers: {
      GET: async () => {
        const { appBaseUrl, oauthClientMetadataUrl, oauthRedirectUri } = await import("@/lib/external-accounts.server");
        const body = {
          client_id: oauthClientMetadataUrl(),
          client_name: "ApplyNow",
          client_uri: appBaseUrl(),
          redirect_uris: [oauthRedirectUri()],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
          scope: "mcp:search",
        };
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "public, max-age=300",
          },
        });
      },
    },
  },
});