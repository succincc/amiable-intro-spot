/* eslint-disable @typescript-eslint/no-explicit-any */
// The exact resume file that went with one of the person's applications:
// whether it was kept, and a short-lived link to open or save it.
//
// Everything is done with the person's own session (bound to the verified
// person, sessionowner.ts): the application's resume_submissions row under
// row-level security (their own rows only), then their own folder of the
// private store under its rules ("members manage own artifacts"). Never a
// server key. The path is derived from the row (sentfile.ts), never taken from
// the caller, and only inside the signed-in person's own folder. Before a link
// is made the file is read back and held to the SHA-256 recorded when it was
// attached: a file that does not match is not offered.

import { ownerOf } from "@/lib/sessionowner";
import {
  candidatePaths,
  downloadName,
  LINK_SECONDS,
  sha256Hex,
  UUID,
  type Candidate,
  type SentExt,
} from "@/lib/sentfile";

export type SentFileOpen = "check" | "view" | "download";

export type SentFileResult =
  | {
      ok: true;
      available: false;
      /** none: nothing recorded for this application; not_kept: recorded, file not kept (older applications); not_matching: a file is there but is not the one recorded. */
      reason: "none" | "not_kept" | "not_matching";
    }
  | {
      ok: true;
      available: true;
      ext: SentExt;
      bytes: number | null;
      sha256: string;
      name: string;
      /** Null for a check; a link valid for `expiresIn` seconds to open or save it otherwise. */
      url: string | null;
      expiresIn: number | null;
    }
  | { ok: false; message: string };

const missingTable = (e: any) =>
  /PGRST205|42P01|does not exist|Could not find the table/i.test(String(e?.message ?? ""));

/** Which of the candidates is there, by listing each folder once (names only). */
async function present(storage: any, candidates: Candidate[]): Promise<Candidate | null> {
  const listed = new Map<string, Set<string>>();
  for (const c of candidates) {
    if (!listed.has(c.dir)) {
      const sha = c.file.replace(/\.[a-z]+$/, "");
      const { data, error } = await storage
        .from("artifacts")
        .list(c.dir, { limit: 10, search: sha });
      listed.set(
        c.dir,
        new Set(
          error
            ? []
            : (data ?? []).filter((f: any) => f?.id != null).map((f: any) => String(f.name)),
        ),
      );
    }
    if (listed.get(c.dir)!.has(c.file)) return c;
  }
  return null;
}

export async function submittedFile(
  db: any,
  jobId: string,
  open: SentFileOpen = "check",
): Promise<SentFileResult> {
  const me = String(ownerOf(db) ?? "").toLowerCase();
  if (!UUID.test(me)) return { ok: false, message: "Sign in again to open this file." };
  if (!UUID.test(String(jobId ?? "")))
    return { ok: false, message: "jobId must be an application's id" };
  // The version that went: the last one attached to this application (the person's own rows only).
  const { data: rows, error } = await db
    .from("resume_submissions")
    .select("user_id, at, file_kind, file_bytes, file_sha256")
    .eq("job_id", jobId)
    .order("at", { ascending: false })
    .limit(1);
  if (error) {
    return missingTable(error)
      ? { ok: true, available: false, reason: "none" }
      : { ok: false, message: String(error.message ?? "could not be read").slice(0, 200) };
  }
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row) return { ok: true, available: false, reason: "none" };
  // Row-level security already gives the person's own rows only; a row of anybody else's is never acted on.
  if (String(row.user_id ?? "").toLowerCase() !== me)
    return { ok: false, message: "This is not one of your applications." };
  const candidates = candidatePaths(me, jobId, row.file_sha256, row.file_kind);
  if (!candidates.length) return { ok: true, available: false, reason: "not_kept" };
  const storage = db.storage;
  if (!storage) return { ok: false, message: "The file store could not be reached." };
  const found = await present(storage, candidates).catch(() => null);
  if (!found) return { ok: true, available: false, reason: "not_kept" };
  const sha = String(row.file_sha256).toLowerCase();
  const name = downloadName(row.at, found.ext);
  const bytes = typeof row.file_bytes === "number" ? row.file_bytes : null;
  if (open === "check")
    return {
      ok: true,
      available: true,
      ext: found.ext,
      bytes,
      sha256: sha,
      name,
      url: null,
      expiresIn: null,
    };
  // Read back and held to the recorded hash before anything is offered.
  const { data: blob, error: readError } = await storage.from("artifacts").download(found.path);
  if (readError || !blob)
    return { ok: false, message: "The file could not be read just now. Try again." };
  if ((await sha256Hex(await blob.arrayBuffer())) !== sha)
    return { ok: true, available: false, reason: "not_matching" };
  const { data: signed, error: signError } = await storage
    .from("artifacts")
    .createSignedUrl(
      found.path,
      LINK_SECONDS,
      open === "download" ? { download: name } : undefined,
    );
  if (signError || !signed?.signedUrl)
    return { ok: false, message: "A link to the file could not be made just now. Try again." };
  return {
    ok: true,
    available: true,
    ext: found.ext,
    bytes,
    sha256: sha,
    name,
    url: String(signed.signedUrl),
    expiresIn: LINK_SECONDS,
  };
}
