import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { SearchMode } from "@/lib/eligible";

// ============================================================================
// eligible.functions.ts — Eligible Roles for the panel (docs/genesis/roles.md,
// the Lovable brief in docs/genesis/roles-lovable.md). Own session only:
//
//   getEligibleRoles({ refresh? })   the catalog (each role's reason, evidence
//                                    lines, level, credentials, status), what
//                                    was withheld and why, the mode, and the
//                                    titles the engine searches (effective);
//                                    remade first when the resume changed
//   setSearchMode({ mode })          "targeted" | "eligible" | "both"
//   setEligibleRole({ key, status }) "approved" | "excluded" | "suggested";
//                                    key "all" approves every suggested role
//   addEligibleRole({ title })       a role of their own (credential-gated)
//   removeEligibleRole({ key })      one they added
// ============================================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function mine(context: { supabase: unknown; userId: string }): Promise<Any> {
  const { forUser } = await import("@/lib/scope.server");
  return forUser(context.supabase, context.userId);
}

const clean = (v: unknown, n = 80) =>
  String(v ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, n);

export const getEligibleRoles = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { refresh?: boolean } | undefined) => ({ refresh: d?.refresh === true }))
  .handler(async ({ context, data }) => {
    const { getEligible } = await import("@/lib/eligible.server");
    return getEligible(await mine(context), { force: data.refresh });
  });

export const setSearchMode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { mode: SearchMode }) => ({ mode: clean(d?.mode, 10) as SearchMode }))
  .handler(async ({ context, data }) => {
    const { setMode } = await import("@/lib/eligible.server");
    return setMode(await mine(context), data.mode);
  });

export const setEligibleRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { key: string; status: "approved" | "excluded" | "suggested" }) => {
    const status = ["approved", "excluded", "suggested"].includes(String(d?.status))
      ? d.status
      : "suggested";
    return { key: clean(d?.key), status };
  })
  .handler(async ({ context, data }) => {
    const { setRoleStatus } = await import("@/lib/eligible.server");
    return setRoleStatus(await mine(context), data.key, data.status);
  });

export const addEligibleRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { title: string }) => ({ title: clean(d?.title) }))
  .handler(async ({ context, data }) => {
    const { addManualRole } = await import("@/lib/eligible.server");
    return addManualRole(await mine(context), data.title);
  });

export const removeEligibleRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { key: string }) => ({ key: clean(d?.key) }))
  .handler(async ({ context, data }) => {
    const { removeManualRole } = await import("@/lib/eligible.server");
    return removeManualRole(await mine(context), data.key);
  });
