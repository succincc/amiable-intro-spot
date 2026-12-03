import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// ============================================================================
// assesspolicy.functions.ts — cert/assess: the member's "Never show me
// assessments" switch, and Applications' "Set aside" list with Reopen. Own
// rows only (forUser over the person's session).
// ============================================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
async function mine(context: { supabase: unknown; userId: string }): Promise<Any> {
  const { forUser } = await import("@/lib/scope.server");
  return forUser(context.supabase, context.userId);
}
/** The person's own rows through the service client, for an ACTIVE person only (activeperson.server.ts): the engine's
 * record (executor, reopening) is a trusted write. Null when the person is not active. */
async function trusted(context: { supabase: unknown; userId: string }): Promise<Any> {
  const { serverClientFor } = await import("@/lib/activeperson.server");
  return serverClientFor(context as { supabase: Any; userId: string });
}
const uuid = (v: unknown) => (/^[0-9a-f-]{36}$/i.test(String(v ?? "")) ? String(v) : null);

/** { ready, on }: ready is false while the column is not in the database yet. */
export const getAssessNeverShow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const sb = await mine(context);
    const { data, error } = await sb
      .from("profile")
      .select("assess_never_show")
      .eq("id", 1)
      .maybeSingle();
    return { ready: !error, on: !error && data?.assess_never_show === true };
  });

/** Turn it on or off. On sets aside what is already waiting on a personal assessment (reopenable). */
export const setAssessNeverShow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { on: boolean }) => ({ on: d?.on === true }))
  .handler(async ({ context, data }) => {
    const sb = await mine(context);
    const { error } = await sb.from("profile").update({ assess_never_show: data.on }).eq("id", 1);
    if (error) return { ok: false as const, message: "This setting is not available yet." };
    if (!data.on) return { ok: true as const, setAside: { applications: 0, invitations: 0 } };
    const { setAsidePass } = await import("@/lib/assesspolicy.server");
    const { data: prof } = await sb.from("profile").select("*").eq("id", 1).maybeSingle();
    const scoped = await trusted(context);
    if (!scoped) return { ok: true as const, setAside: { applications: 0, invitations: 0 } };
    return { ok: true as const, setAside: await setAsidePass(scoped, prof) };
  });

/** Applications' "Set aside" filter: what was set aside at a personal assessment. */
export const listSetAside = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { listSetAside: list } = await import("@/lib/assesspolicy.server");
    return list(await mine(context));
  });

/** Reopen one: { jobId } or { assessmentId }. */
export const reopenSetAside = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { jobId?: string; assessmentId?: string }) => ({
    jobId: uuid(d?.jobId),
    assessmentId: uuid(d?.assessmentId),
  }))
  .handler(async ({ context, data }) => {
    if (!data.jobId && !data.assessmentId) return { ok: false };
    const { reopen } = await import("@/lib/assesspolicy.server");
    const scoped = await trusted(context);
    if (!scoped) return { ok: false };
    return reopen(scoped, data);
  });
