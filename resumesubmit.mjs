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
