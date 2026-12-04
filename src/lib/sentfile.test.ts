/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";

// @ts-expect-error plain JavaScript module, no declarations
import * as engine from "../../resumesubmit.mjs";
import { bindUser } from "./sessionowner";
import { candidatePaths, downloadName, LINK_SECONDS, sentFilePath, sha256Hex } from "./sentfile";
import { submittedFile } from "./sentfile.server";

const ME = "0000000a-0000-4000-8000-000000000001";
const OTHER = "0000000b-0000-4000-8000-000000000002";
const JOB = "0000000c-0000-4000-8000-000000000003";

const bytesOf = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
const PDF = bytesOf("%PDF-1.4 a fictional resume");

type Row = {
  user_id: string;
  at: string;
  file_kind: string;
  file_bytes: number | null;
  file_sha256: string | null;
};

/** The person's own session as the server function binds it: rows as row-level security gives them, and their folder. */
function session({
  rows = [] as Row[],
  rowsError = null as { message: string } | null,
  files = {} as Record<string, ArrayBuffer>,
  who = ME as string | null,
} = {}) {
  const calls: string[] = [];
  const db: any = {
    from(table: string) {
      calls.push(`from ${table}`);
      const q: any = {
        select: () => q,
        eq: (col: string, val: string) => {
          calls.push(`eq ${col}=${val}`);
          return q;
        },
        order: () => q,
        limit: () => Promise.resolve({ data: rowsError ? null : rows, error: rowsError }),
      };
      return q;
    },
    storage: {
      from(bucket: string) {
        return {
          list: async (dir: string, opts: { search?: string }) => {
            calls.push(`list ${bucket}/${dir}?${opts?.search ?? ""}`);
            const names = Object.keys(files)
              .filter((p) => p.startsWith(`${dir}/`) && !p.slice(dir.length + 1).includes("/"))
              .map((p) => p.slice(dir.length + 1))
              .filter((n) => !opts?.search || n.startsWith(opts.search));
            return { data: names.map((name) => ({ name, id: `id-${name}` })), error: null };
          },
          download: async (path: string) => {
            calls.push(`download ${bucket}/${path}`);
            const b = files[path];
            return b
              ? { data: new Blob([b]), error: null }
              : { data: null, error: { message: "Object not found" } };
          },
          createSignedUrl: async (path: string, seconds: number, opts?: { download?: string }) => {
            calls.push(
              `sign ${bucket}/${path} ${seconds}${opts?.download ? ` as ${opts.download}` : ""}`,
            );
            return { data: { signedUrl: `https://store.example/sign/${path}?t=x` }, error: null };
          },
        };
      },
    },
  };
  return { db: who ? bindUser(db, who) : db, calls };
}

describe("where the exact submitted file is kept", () => {
  it("is derived from the person, the application and the file's own hash, exactly as the engine keeps it", async () => {
    const sha = await sha256Hex(PDF);
    for (const ext of ["pdf", "docx"]) {
      expect(sentFilePath(ME, JOB, sha, ext)).toBe(`u/${ME}/sent/${JOB}/${sha}.${ext}`);
      expect(sentFilePath(ME, JOB, sha, ext)).toBe(
        engine.sentFilePath({ personId: ME, jobId: JOB, sha, ext }),
      );
    }
    // Upper case in, lower case out (as uuid and hex are written by the database and the engine).
    expect(sentFilePath(ME.toUpperCase(), JOB.toUpperCase(), sha.toUpperCase(), "PDF")).toBe(
      `u/${ME}/sent/${JOB}/${sha}.pdf`,
    );
    // Anything the storage rule would refuse is no path at all, on both sides.
    const bad: Array<[unknown, unknown, unknown, unknown]> = [
      ["../x", JOB, sha, "pdf"],
      [ME, "not-a-job", sha, "pdf"],
      [ME, JOB, "abc", "pdf"],
      [ME, JOB, sha, "doc"],
      [ME, JOB, sha, "txt"],
      [null, JOB, sha, "pdf"],
      [ME, JOB, null, "pdf"],
    ];
    for (const [p, j, s, e] of bad) {
      expect(sentFilePath(p, j, s, e)).toBeNull();
      expect(engine.sentFilePath({ personId: p, jobId: j, sha: s, ext: e })).toBeNull();
    }
    // The engine's hash of the bytes is the panel's.
    expect(engine.sha256(Buffer.from(PDF))).toBe(sha);
  });

  it("looks under the application for its kind, and for the person's own file also where their upload put it", () => {
    const sha = "a".repeat(64);
    expect(candidatePaths(ME, JOB, sha, "pdf").map((c) => c.path)).toEqual([
      `u/${ME}/sent/${JOB}/${sha}.pdf`,
    ]);
    expect(candidatePaths(ME, JOB, sha, "docx").map((c) => c.path)).toEqual([
      `u/${ME}/sent/${JOB}/${sha}.docx`,
    ]);
    expect(candidatePaths(ME, JOB, sha, "own").map((c) => c.path)).toEqual([
      `u/${ME}/sent/${JOB}/${sha}.pdf`,
      `u/${ME}/sent/${JOB}/${sha}.docx`,
      `u/${ME}/resume/${sha}.pdf`,
      `u/${ME}/resume/${sha}.docx`,
    ]);
    expect(candidatePaths(ME, JOB, null, "pdf")).toEqual([]);
    expect(candidatePaths(ME, JOB, sha, "zip")).toEqual([]);
    expect(candidatePaths("../../x", JOB, sha, "own")).toEqual([]);
    expect(downloadName("2026-12-04T15:00:00Z", "pdf")).toBe("submitted-resume-2026-12-04.pdf");
    expect(downloadName(null, "docx")).toBe("submitted-resume.docx");
  });
});

describe("opening the exact submitted file (submittedResumeFile)", () => {
  it("offers the kept file: a check makes no link; open and save make a two-minute link in the person's own folder, after the bytes match the record", async () => {
    const sha = await sha256Hex(PDF);
    const path = `u/${ME}/sent/${JOB}/${sha}.pdf`;
    const rows = [
      {
        user_id: ME,
        at: "2026-12-04T15:00:00Z",
        file_kind: "pdf",
        file_bytes: 27,
        file_sha256: sha,
      },
    ];

    const c = session({ rows, files: { [path]: PDF } });
    expect(await submittedFile(c.db, JOB, "check")).toEqual({
      ok: true,
      available: true,
      ext: "pdf",
      bytes: 27,
      sha256: sha,
      name: "submitted-resume-2026-12-04.pdf",
      url: null,
      expiresIn: null,
    });
    expect(c.calls.filter((x) => /^(download|sign)/.test(x))).toEqual([]);

    const v = session({ rows, files: { [path]: PDF } });
    const viewed = await submittedFile(v.db, JOB, "view");
    expect(viewed).toMatchObject({
      ok: true,
      available: true,
      url: `https://store.example/sign/${path}?t=x`,
      expiresIn: LINK_SECONDS,
    });
    expect(v.calls).toEqual([
      "from resume_submissions",
      `eq job_id=${JOB}`,
      `list artifacts/u/${ME}/sent/${JOB}?${sha}`,
      `download artifacts/${path}`,
      `sign artifacts/${path} 120`,
    ]);

    const d = session({ rows, files: { [path]: PDF } });
    await submittedFile(d.db, JOB, "download");
    expect(d.calls.at(-1)).toBe(`sign artifacts/${path} 120 as submitted-resume-2026-12-04.pdf`);
  });

  it("refuses another person's application: nothing recorded under the person's own rows, and nothing in the store is touched", async () => {
    // Row-level security gives no row of another person's application.
    const s = session({ rows: [] });
    expect(await submittedFile(s.db, JOB, "view")).toEqual({
      ok: true,
      available: false,
      reason: "none",
    });
    expect(s.calls.some((x) => /^(list|download|sign)/.test(x))).toBe(false);
    // And a row that is somebody else's is never acted on, even if one came back.
    const sha = await sha256Hex(PDF);
    const t = session({
      rows: [
        {
          user_id: OTHER,
          at: "2026-12-04T15:00:00Z",
          file_kind: "pdf",
          file_bytes: 27,
          file_sha256: sha,
        },
      ],
      files: { [`u/${OTHER}/sent/${JOB}/${sha}.pdf`]: PDF },
    });
    expect(await submittedFile(t.db, JOB, "view")).toEqual({
      ok: false,
      message: "This is not one of your applications.",
    });
    expect(t.calls.some((x) => /^(list|download|sign)/.test(x))).toBe(false);
    // No verified person on the session: nothing is read.
    const u = session({ who: null });
    expect((await submittedFile(u.db, JOB, "view")).ok).toBe(false);
    expect(u.calls).toEqual([]);
  });

  it("says quietly that no file was kept (older applications, or the storage rule not applied yet); the text view stays", async () => {
    const sha = await sha256Hex(PDF);
    const rows = [
      {
        user_id: ME,
        at: "2026-12-01T09:00:00Z",
        file_kind: "pdf",
        file_bytes: 27,
        file_sha256: sha,
      },
    ];
    const s = session({ rows, files: {} });
    expect(await submittedFile(s.db, JOB, "view")).toEqual({
      ok: true,
      available: false,
      reason: "not_kept",
    });
    expect(s.calls.some((x) => /^(download|sign)/.test(x))).toBe(false);
    // A version recorded with no file hash.
    const n = session({ rows: [{ ...rows[0]!, file_sha256: null }] });
    expect(await submittedFile(n.db, JOB, "check")).toEqual({
      ok: true,
      available: false,
      reason: "not_kept",
    });
    // A database without the table.
    const m = session({
      rowsError: { message: "Could not find the table 'public.resume_submissions' (PGRST205)" },
    });
    expect(await submittedFile(m.db, JOB, "check")).toEqual({
      ok: true,
      available: false,
      reason: "none",
    });
  });

  it("never offers a file whose bytes are not the ones recorded when it was sent", async () => {
    const sha = await sha256Hex(PDF);
    const path = `u/${ME}/sent/${JOB}/${sha}.pdf`;
    const s = session({
      rows: [
        {
          user_id: ME,
          at: "2026-12-04T15:00:00Z",
          file_kind: "pdf",
          file_bytes: 27,
          file_sha256: sha,
        },
      ],
      files: { [path]: bytesOf("%PDF-1.4 something else") },
    });
    expect(await submittedFile(s.db, JOB, "download")).toEqual({
      ok: true,
      available: false,
      reason: "not_matching",
    });
    expect(s.calls.some((x) => x.startsWith("sign"))).toBe(false);
  });

  it("finds the person's own uploaded file for an application sent before files were kept, by the same hash", async () => {
    const own = bytesOf("PK fictional docx bytes");
    const sha = await sha256Hex(own);
    const s = session({
      rows: [
        {
          user_id: ME,
          at: "2026-11-30T10:00:00Z",
          file_kind: "own",
          file_bytes: 23,
          file_sha256: sha,
        },
      ],
      files: { [`u/${ME}/resume/${sha}.docx`]: own },
    });
    expect(await submittedFile(s.db, JOB, "download")).toMatchObject({
      ok: true,
      available: true,
      ext: "docx",
      name: "submitted-resume-2026-11-30.docx",
    });
    expect(s.calls.at(-1)).toBe(
      `sign artifacts/u/${ME}/resume/${sha}.docx 120 as submitted-resume-2026-11-30.docx`,
    );
  });
});
