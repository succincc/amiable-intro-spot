import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { InboxMessage, InboxPage } from "@/lib/inbox.server";

// ============================================================================
// inbox.functions.ts: the Inbox's two reads (inbox.server.ts), with the
// signed-in, active person's own session.
//   listInbox({ category?, offset?, limit? (1..100, default 50) })
//     -> { counts, countsCapped, pinned, rows, offset, next }: headers only.
//   openInboxMessage({ id }) -> the body, draft and reply state; marked read.
// ============================================================================

async function mine(context: { supabase: unknown; userId: string }) {
  const { forUser } = await import("@/lib/scope.server");
  return forUser(context.supabase, context.userId);
}

const CATEGORIES = new Set([
  "interview",
  "offer",
  "action_needed",
  "rejection",
  "confirmation",
  "other",
]);

export const listInbox = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: { category?: string | null; offset?: number; limit?: number } | undefined) => ({
      category: d?.category && CATEGORIES.has(String(d.category)) ? String(d.category) : null,
      offset: Math.max(0, Math.min(Number(d?.offset) || 0, 100_000)),
      limit: Math.max(1, Math.min(Number(d?.limit) || 50, 100)),
    }),
  )
  .handler(async ({ context, data }): Promise<InboxPage> => {
    const db = await mine(context);
    const { inboxPage } = await import("@/lib/inbox.server");
    return inboxPage(db as never, data);
  });

export const openInboxMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: String(d?.id ?? "").slice(0, 64) }))
  .handler(async ({ context, data }): Promise<InboxMessage | null> => {
    if (!/^[0-9a-f-]{36}$/i.test(data.id)) return null;
    const db = await mine(context);
    const { openMessage } = await import("@/lib/inbox.server");
    return openMessage(db as never, data.id);
  });
