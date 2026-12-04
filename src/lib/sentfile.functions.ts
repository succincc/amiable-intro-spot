import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { bindUser } from "@/lib/sessionowner";
import { UUID } from "@/lib/sentfile";
import type { SentFileOpen } from "@/lib/sentfile.server";

// The exact resume file that went with one of the person's applications
// (sentfile.server.ts): whether it was kept, and a two-minute link to open or
// save it, made with the person's own session bound to the verified person
// (sessionowner.ts). Only the application's id and what to do come from the
// caller; the file's path is derived from the person's own row.

const OPEN: readonly SentFileOpen[] = ["check", "view", "download"];

export const submittedResumeFile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { jobId: string; open?: SentFileOpen }) => {
    if (!d || typeof d.jobId !== "string" || !UUID.test(d.jobId))
      throw new Error("jobId must be an application's id");
    const open = d.open ?? "check";
    if (!OPEN.includes(open)) throw new Error("open must be check, view or download");
    return { jobId: d.jobId, open };
  })
  .handler(async ({ context, data }) => {
    const { submittedFile } = await import("@/lib/sentfile.server");
    return submittedFile(bindUser(context.supabase, context.userId), data.jobId, data.open);
  });
