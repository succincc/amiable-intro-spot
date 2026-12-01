import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { buildExport, EXPORT_TABLES, ROW_CAP, type ExportFile } from "@/lib/myexport";

// "Download my data": the signed-in person's own rows (row-level security,
// with their own session; never the server's all-seeing key), secrets taken
// out (myexport.ts). Read-only. A table not on this database is named in
// `not_read`.

/** The person's own records as one JSON object, for a "Download my data" button. */
export const exportMyData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ExportFile> => {
    // Several tables are newer than the generated types.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = context.supabase as any;
    const answers = [];
    for (const table of EXPORT_TABLES) {
      const { data, error } = await sb.from(table).select("*").limit(ROW_CAP);
      answers.push({ table, rows: data, error });
    }
    return buildExport(answers);
  });
