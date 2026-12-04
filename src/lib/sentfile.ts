// Where the exact resume file that went with an application is kept, and what
// it is called when the person saves it. Pure: no network, no session.
//
// The engine keeps a copy of the file it attached (resumesubmit.mjs
// keepSentFile, migration 20261215100000) at a path that follows from the
// application and the file's own SHA-256, both on the application's
// resume_submissions row (a row nobody can change through the API), so no
// column records it:
//
//   artifacts / u/<person id>/sent/<application id>/<file sha256>.<pdf|docx>
//
// An application sent with the person's own uploaded file before files were
// kept may still have that file, byte for byte, where the upload put it
// (resume-upload.tsx names it by the same hash): u/<person id>/resume/<sha256>.<ext>.

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA = /^[0-9a-f]{64}$/i;

export type SentExt = "pdf" | "docx";
export const SENT_TYPES: Record<SentExt, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** The kept file's path; null unless every part is what the storage rule accepts (the engine's own rule, resumesubmit.mjs). */
export function sentFilePath(
  personId: unknown,
  jobId: unknown,
  sha: unknown,
  ext: unknown,
): string | null {
  const p = String(personId ?? "").toLowerCase();
  const j = String(jobId ?? "").toLowerCase();
  const s = String(sha ?? "").toLowerCase();
  const e = String(ext ?? "").toLowerCase();
  if (!UUID.test(p) || !UUID.test(j) || !SHA.test(s) || (e !== "pdf" && e !== "docx")) return null;
  return `u/${p}/sent/${j}/${s}.${e}`;
}

export type Candidate = { path: string; dir: string; file: string; ext: SentExt };

/**
 * Where to look, in order, for the file of one recorded version: under the
 * application (its kind's extension; either for the person's own file), then,
 * for the person's own file only, where their upload put it. Only ever inside
 * the person's own folder; none for a version with no file hash.
 */
export function candidatePaths(
  personId: unknown,
  jobId: unknown,
  sha: unknown,
  kind: unknown,
): Candidate[] {
  const exts: SentExt[] =
    kind === "pdf" ? ["pdf"] : kind === "docx" ? ["docx"] : kind === "own" ? ["pdf", "docx"] : [];
  const out: Candidate[] = [];
  for (const ext of exts) {
    const path = sentFilePath(personId, jobId, sha, ext);
    if (path) out.push(split(path, ext));
  }
  if (kind === "own" && out.length) {
    const p = String(personId).toLowerCase();
    const s = String(sha).toLowerCase();
    for (const ext of exts) out.push(split(`u/${p}/resume/${s}.${ext}`, ext));
  }
  return out;
}

function split(path: string, ext: SentExt): Candidate {
  const at = path.lastIndexOf("/");
  return { path, dir: path.slice(0, at), file: path.slice(at + 1), ext };
}

/** The name the saved copy gets: plain, dated by when it was attached. */
export function downloadName(at: unknown, ext: SentExt): string {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(String(at ?? ""))?.[0];
  return `submitted-resume${day ? `-${day}` : ""}.${ext}`;
}

/** Lower-case hex SHA-256 of the bytes (Web Crypto: the same on the server and in the browser). */
export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** How long a link to open or save the file lasts (seconds). */
export const LINK_SECONDS = 120;
