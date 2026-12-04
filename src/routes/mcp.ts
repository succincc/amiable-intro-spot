import { createFileRoute } from "@tanstack/react-router";

/**
 * Remote read-only ApplyNow MCP endpoint (Streamable HTTP, stateless JSON-RPC).
 *
 * Mounted at /mcp so external MCP clients can reach the standard path on the
 * publicly published app without disturbing /api/public/* engine-key routes.
 * Every request is strictly authenticated inside the handler via live Supabase
 * Bearer JWT validation and active-member RPC verification (fail-closed).
 */
const methodNotAllowed = () =>
  Response.json(
    {
      jsonrpc: "2.0",
      error: { code: -32000, message: "Method Not Allowed. Use POST for stateless read-only MCP." },
      id: null,
    },
    { status: 405, headers: { Allow: "POST, OPTIONS" } },
  );

export const Route = createFileRoute("/mcp")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleMcpHttpRequest } = await import("@/lib/mcp/server.server");
        return handleMcpHttpRequest(request);
      },
      GET: async () => methodNotAllowed(),
      PUT: async () => methodNotAllowed(),
      PATCH: async () => methodNotAllowed(),
      DELETE: async () => methodNotAllowed(),
      OPTIONS: async () =>
        new Response(null, {
          status: 204,
          headers: {
            Allow: "POST, OPTIONS",
            "Access-Control-Allow-Methods": "POST, OPTIONS",
            "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, MCP-Protocol-Version",
          },
        }),
    },
  },
});