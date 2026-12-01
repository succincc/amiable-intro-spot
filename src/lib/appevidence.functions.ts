import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { shapeEvidence, type EvidenceView } from "@/lib/appevidence";

// What the application form held when Submit was pressed, for one of the
// person's applications (application_evidence, migration 20261205120000,
// written by formstate.mjs). Read as the signed-in person: row-level security
// gives their own rows only. Read-only: nobody can change or remove a row
// through the API. Where the table is not on this database yet, `recorded`
// is false and nothing else is said. Secrets are never kept by the engine
// and are dropped again here (appevidence.ts).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Each kept press for this application, oldest first: every visible field by its label and value. */
export const applicationEvidence = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { jobId: string }) => {
    if (!d || typeof d.jobId !== "string" || !UUID.test(d.jobId))
      throw new Error("jobId must be an application's id");
    return { jobId: d.jobId };
  })
  .handler(async ({ context, data }): Promise<EvidenceView> => {
    // Newer than the generated types on some databases.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = context.supabase as any;
    const { data: rows, error } = await sb
      .from("application_evidence")
      .select("at, stage, fields, field_count")
      .eq("job_id", data.jobId)
      .order("at", { ascending: false })
      .limit(10);
    // The newest ten presses (the one that went is among them), shown oldest first.
    return shapeEvidence(Array.isArray(rows) ? [...rows].reverse() : rows, error);
  });
