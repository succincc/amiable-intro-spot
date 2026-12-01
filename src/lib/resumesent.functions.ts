import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Which exact resume went with one of the person's applications
// (resume_submissions, migration 20261204130000, written by resumesubmit.mjs
// each time the applier puts a resume in the application's file box). The
// person's own rows only (row-level security). Where the table is not on
// this database yet, `recorded` is false and nothing else is said.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = {
  at: string;
  file_kind: string;
  file_bytes: number | null;
  mode: string;
  generator: string | null;
  model_requests: number;
  text_sha256: string;
  file_sha256: string | null;
  checks: {
    read?: { ok?: boolean; claims?: number; reader?: string };
    ess?: [number, number];
  } | null;
  body: string | null;
};

/** The files attached to this application, oldest first; the last is the version that went where it was sent. */
export const resumeSent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { jobId: string }) => {
    if (!d || typeof d.jobId !== "string" || !UUID.test(d.jobId))
      throw new Error("jobId must be an application's id");
    return { jobId: d.jobId };
  })
  .handler(async ({ context, data }) => {
    // Newer than the generated types.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = context.supabase as any;
    const { data: rows, error } = await sb
      .from("resume_submissions")
      .select(
        "at, file_kind, file_bytes, mode, generator, model_requests, text_sha256, file_sha256, checks, body",
      )
      .eq("job_id", data.jobId)
      .order("at", { ascending: true })
      .limit(20);
    if (error) {
      const missing = /PGRST205|42P01|does not exist|Could not find the table/i.test(
        String(error.message ?? ""),
      );
      return missing
        ? { ok: true as const, recorded: false as const, versions: [], text: null }
        : { ok: false as const, message: String(error.message ?? "could not be read") };
    }
    const list = (rows ?? []) as Row[];
    const versions = list.map((r) => ({
      at: r.at,
      fileKind: r.file_kind,
      bytes: r.file_bytes,
      mode: r.mode,
      generator: r.generator,
      modelRequests: r.model_requests,
      textSha256: r.text_sha256,
      fileSha256: r.file_sha256,
      readBackOk: r.checks?.read?.ok ?? null,
      claimsFound: r.checks?.read?.claims ?? null,
      essentialShown: Array.isArray(r.checks?.ess) ? r.checks!.ess : null,
    }));
    const last = list[list.length - 1];
    return { ok: true as const, recorded: list.length > 0, versions, text: last?.body ?? null };
  });
