import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { bindUser } from "@/lib/sessionowner";

// "Send this application" (sendone.ts, sendone.server.ts): the person's own session, bound to the verified person
// (sessionowner.ts); only the application's id comes from the caller.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const input = (d: { jobId: string }) => {
  if (!d || typeof d.jobId !== "string" || !UUID.test(d.jobId))
    throw new Error("jobId must be an application's id");
  return { jobId: d.jobId };
};
type Db = Parameters<typeof import("@/lib/sendone.server").authorizeOne>[0];
const session = (context: { supabase: unknown; userId?: unknown }) =>
  bindUser(context.supabase, context.userId) as unknown as Db;

export const sendOneApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input)
  .handler(async ({ context, data }) => {
    const { authorizeOne } = await import("@/lib/sendone.server");
    return authorizeOne(session(context), data.jobId);
  });

export const cancelOneApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input)
  .handler(async ({ context, data }) => {
    const { cancelOne } = await import("@/lib/sendone.server");
    return cancelOne(session(context), data.jobId);
  });
