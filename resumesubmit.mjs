// Which exact resume went with each application.
//
// Every time the applier puts a resume into an application's file box, one
// row in resume_submissions (migration 20261204130000): the job, when, the
// SHA-256 of the exact text and of the exact file attached, its kind (pdf,
// docx, own: the person's own uploaded file), size, pages, how it was made
// (mode, generator, model requests), what the read-back found (counts), and
// the text itself — the person's own, under their row-level security, so
// what an employer received can be shown to them exactly. The application's
// own record (jobs.submitted_at) says whether it was then sent; the last row
// before that moment is the version that went.
//
// Feature-detected: on a database without the table nothing is written and
// the run goes on (the hashes are still in runs.detail.resumes). Never holds
// an application back.

import { createHash } from "node:crypto";
import fs from "node:fs";
import nodePath from "node:path";
import { buildDocx, readDocxText } from "./resumedocx.mjs";
import { atsReadBack } from "./resumejudge.mjs";

export const GENERATOR = "resumecraft-v3";
export const SUBMITTED = { recorded: 0, skipped: 0, failed: 0, docx: 0, docxRefused: 0 };
let TABLE = undefined; // undefined: not yet asked; false: not on this database

export const sha256 = (data) => createHash("sha256").update(typeof data === "string" ? data : Buffer.from(data)).digest("hex");
export const fileSha256 = (path) => { try { return sha256(fs.readFileSync(path)); } catch { return null; } };

/** The row for one attached resume (no network). `kept` is the run's resumeRecordOf entry for the job. */
export function submissionRow({ jobId, text, file = null, kind = "pdf", pages = null, kept = null, modelRequests = 0, outcome = null }) {
  let bytes = null;
  try { bytes = file ? fs.statSync(file).size : null; } catch { bytes = null; }
  const body = String(text ?? "");
  return {
    job_id: jobId,
    text_sha256: sha256(body),
    file_sha256: file ? fileSha256(file) : null,
    file_kind: kind,
    file_bytes: bytes,
    pages: Number.isFinite(pages) ? pages : null,
    mode: String(kept?.mode ?? "unknown").slice(0, 32),
    generator: kind === "own" ? null : GENERATOR,
    model_requests: Math.max(0, Math.min(50, Number(modelRequests) || 0)),
    outcome: outcome ?? (kept?.sent ? String(kept.sent).slice(0, 40) : null),
    checks: {
      ...(kept?.ess ? { ess: kept.ess } : {}),
      ...(kept?.all ? { all: kept.all } : {}),
      ...(kept?.read ? { read: { ok: kept.read.ok, words: kept.read.words, claims: kept.read.claims, reader: kept.read.reader } } : {}),
      ...(kept?.family ? { family: String(kept.family).slice(0, 40) } : {}),
      ...(kept?.swap ? { swap: String(kept.swap).slice(0, 60) } : {}),
    },
    body: kind === "own" ? null : body.slice(0, 20000),
  };
}

const missingTable = (e) => /\b(404|PGRST205|42P01)\b|does not exist|Could not find the table/i.test(String(e?.message ?? e));

/** Write one row; never throws. Returns "recorded" | "no-table" | "failed". */
export async function recordSubmission(db, row) {
  if (TABLE === false || process.env.RESUME_SUBMISSIONS === "off") { SUBMITTED.skipped++; return "no-table"; }
  try {
    await db("resume_submissions?on_conflict=user_id,job_id,file_sha256", { method: "POST", headers: { Prefer: "return=minimal,resolution=ignore-duplicates" }, body: JSON.stringify(row) });
    TABLE = true;
    SUBMITTED.recorded++;
    return "recorded";
  } catch (e) {
    if (missingTable(e)) { TABLE = false; SUBMITTED.skipped++; return "no-table"; }
    SUBMITTED.failed++;
    return "failed";
  }
}
export function resetSubmissions() { TABLE = undefined; for (const k of Object.keys(SUBMITTED)) SUBMITTED[k] = 0; }

// The exact file itself, kept unchanged in the person's own folder of the
// private store (migration 20261215100000), at a path that follows from the
// application and the file's own SHA-256 (the row's job_id and file_sha256),
// so no column records it:
//
//   artifacts / u/<person id>/sent/<application id>/<file sha256>.<pdf|docx>
//
// Uploaded once, never replaced (upsert off: the same name again is the same
// bytes). Until the owner applies the storage rule the upload is refused: that
// is counted, nothing more is tried that run, and the application goes on as
// before. Never throws; never holds an application back. SENT_FILES=off: not
// tried at all.
export const SENT_FILES = { kept: 0, already: 0, refused: 0, failed: 0, skipped: 0 };
let SENT_STORE = undefined; // undefined: not yet tried; true: accepted; false: refused on this database
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const SENT_TYPES = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };

/** pdf or docx, from the attached file's name; null for any other kind of file (an own .doc, a .txt). */
export function sentFileExt(file) {
  const m = String(file ?? "").toLowerCase().match(/\.(pdf|docx)$/);
  return m ? m[1] : null;
}

/** Where the exact file of one application is kept; null unless every part is what the storage rule accepts. */
export function sentFilePath({ personId, jobId, sha, ext }) {
  const p = String(personId ?? "").toLowerCase();
  const j = String(jobId ?? "").toLowerCase();
  const s = String(sha ?? "").toLowerCase();
  const e = String(ext ?? "").toLowerCase();
  if (!UUID_RE.test(p) || !UUID_RE.test(j) || !/^[0-9a-f]{64}$/.test(s) || !Object.hasOwn(SENT_TYPES, e)) return null;
  return `u/${p}/sent/${j}/${s}.${e}`;
}

/**
 * Whose folder: the person the round acts for (x-act-as, as app_uid() reads
 * it), else the signed-in login's own id (the token's subject). Null when
 * neither is an id.
 */
export function roundPerson(actAs, accessToken) {
  const named = String(actAs ?? "").trim().toLowerCase();
  if (named) return UUID_RE.test(named) ? named : null;
  try {
    const sub = String(JSON.parse(Buffer.from(String(accessToken ?? "").split(".")[1] ?? "", "base64url").toString("utf8"))?.sub ?? "").toLowerCase();
    return UUID_RE.test(sub) ? sub : null;
  } catch {
    return null;
  }
}

/** The storage service's answer, in three words: a duplicate is the file already kept; a refusal is no rule (yet). */
export function sentAnswer(status, text) {
  const t = String(text ?? "");
  if (status >= 200 && status < 300) return "kept";
  if (status === 409 || /"statusCode"\s*:\s*"?409|already exists|Duplicate/i.test(t)) return "already";
  if ([401, 403, 404].includes(status) || /row-level security|"statusCode"\s*:\s*"?40[134]|Unauthorized|not found/i.test(t)) return "refused";
  return "failed";
}

/**
 * Keep the exact file attached to an application. `headers` (or a function
 * giving them) carries the round's own sign-in and x-act-as. Returns
 * "kept" | "already" | "refused" | "failed" | "skipped"; never throws.
 */
export async function keepSentFile({ url, headers = {}, personId, jobId, file, fetchImpl = fetch, timeoutMs = 20000 }) {
  if (process.env.SENT_FILES === "off") { SENT_FILES.skipped++; return "skipped"; }
  if (SENT_STORE === false) { SENT_FILES.refused++; return "refused"; }
  try {
    const ext = sentFileExt(file);
    const bytes = ext ? fs.readFileSync(file) : null;
    const path = bytes && bytes.length > 0 && bytes.length <= 20000000 ? sentFilePath({ personId, jobId, sha: sha256(bytes), ext }) : null;
    if (!url || !path) { SENT_FILES.skipped++; return "skipped"; }
    const res = await fetchImpl(`${url}/storage/v1/object/artifacts/${path}`, {
      method: "POST",
      headers: { ...(typeof headers === "function" ? await headers() : headers), "Content-Type": SENT_TYPES[ext], "x-upsert": "false", "cache-control": "max-age=3600" },
      body: bytes,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const said = sentAnswer(res.status, res.ok ? "" : await res.text().catch(() => ""));
    if (said === "kept" || said === "already") SENT_STORE = true;
    if (said === "refused") SENT_STORE = false;
    SENT_FILES[said]++;
    return said;
  } catch {
    SENT_FILES.failed++;
    return "failed";
  }
}
export function resetSentFiles() { SENT_STORE = undefined; for (const k of Object.keys(SENT_FILES)) SENT_FILES[k] = 0; }

/**
 * The same resume as a .docx beside the PDF, for a box that takes Word only,
 * read back and held to the PDF's read-back test first. Returns
 * { path, readBack, check } or null when it does not read back whole.
 */
export async function docxBeside({ text, profile = {}, pdfPath }) {
  try {
    const buf = await buildDocx(text, profile);
    const readBack = await readDocxText(buf);
    const check = atsReadBack(text, readBack, profile);
    if (!check.ok) { SUBMITTED.docxRefused++; return null; }
    const path = String(pdfPath).replace(/\.pdf$/i, "") + ".docx";
    fs.mkdirSync(nodePath.dirname(path), { recursive: true });
    fs.writeFileSync(path, buf);
    SUBMITTED.docx++;
    return { path, readBack, check };
  } catch {
    SUBMITTED.docxRefused++;
    return null;
  }
}
