import { createFileRoute } from "@tanstack/react-router";

/**
 * Stored secrets sealed, opened again, or counted. Owner's runner only:
 *   POST /api/public/cron/seal   header  x-engine-key: <ENGINE_API_KEY>
 *   body { "mode": "report" | "seal" | "unseal" | "reseal" }
 *
 * report  counts, per column: empty, plain, sealed with the current key,
 *         sealed with the previous key, sealed with neither. Changes nothing.
 * seal    seals every plain value with SEAL_KEY.
 * unseal  puts every sealed value back as it was (the way back).
 * reseal  after a rotation: opens with either key, seals with the current.
 *
 * Every value written is first opened again in memory and compared with the
 * original; after the write the row is read back and opened. A value that
 * does not round-trip is not written, or is put back as it was. The answer
 * holds counts only: no value, no person, no address.
 */
export const Route = createFileRoute("/api/public/cron/seal")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { engineKeyOk, unauthorized } = await import("@/lib/enginekey.server");
        if (!engineKeyOk(request.headers)) return unauthorized();
        let mode = "report";
        try {
          const body = (await request.json()) as { mode?: string } | null;
          if (body?.mode && ["report", "seal", "unseal", "reseal"].includes(body.mode))
            mode = body.mode;
        } catch {
          /* no body: report */
        }
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { runSeal } = await import("@/lib/seal-all.server");
          const out = await runSeal(supabaseAdmin, mode as "report" | "seal" | "unseal" | "reseal");
          return Response.json(out, { status: out.ok ? 200 : 500 });
        } catch (e) {
          return Response.json(
            { ok: false, error: String((e as Error)?.message ?? e).slice(0, 200) },
            { status: 500 },
          );
        }
      },
    },
  },
});
