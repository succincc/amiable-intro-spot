// asr/life (SYSTEM-MAP B13): the printed resume is read back with pdfjs on the applier's own Node.
// pdfjs 6 calls Promise.withResolvers, which Node 20 lacks: in production every read threw, was counted
// as a resume with about ten problems, and the person's own resume replaced the tailored page (30 Nov to
// 2 Dec 2026; 50 of 50 read-backs in four rounds). Nothing certified a real read on Node 20: this does
// (checks.yml's panel job runs on Node 20 with pdfjs installed), and it also takes the method away
// first, so the same failure is reproduced on any Node.
import { describe, expect, it } from "vitest";

const MODULE = "../../resumeverify.mjs";

describe("the resume's read-back really reads", () => {
  it("reads a real file with pdfjs, with Promise.withResolvers taken away first (as on Node 20)", async () => {
    const had = Object.getOwnPropertyDescriptor(Promise, "withResolvers");
    // As Node 20 has it: no such method when the reader is first loaded.
    if (had) delete (Promise as unknown as Record<string, unknown>)["withResolvers"];
    try {
      const rv = await import(/* @vite-ignore */ MODULE);
      const lib = await rv.loadPdfjs();
      expect(lib, "pdfjs-dist is one of this repository's dependencies").toBeTruthy();
      expect(typeof (Promise as unknown as Record<string, unknown>)["withResolvers"]).toBe("function");
      const want = ["Pat Example", "pat@example.test 555-010-0100", "Operations manager with nine years in retail stores", "Led a team of nine and opened two new locations"];
      const got = await rv.extractPdfText(rv.samplePdf(want));
      expect(got.error).toBeUndefined();
      expect(got.reader).toBe("pdfjs");
      expect(got.lines).toEqual(want);
      const verdict = rv.verifyExtracted({
        got,
        expected: want.join("\n"),
        record: { basics: { name: "Pat Example", email: "pat@example.test", phone: "555-010-0100" } },
        profile: {},
      });
      expect(verdict.checked).toBe(true);
      expect(verdict.problems.filter((p: string) => /does not read back|almost no text/.test(p))).toEqual([]);
      expect(await rv.readerCheck()).toMatch(/^resume reader: pdfjs reads a file on v\d+\.\d+\.\d+ \(2 of 2 lines\)$/);
    } finally {
      if (had && !Object.getOwnPropertyDescriptor(Promise, "withResolvers")) Object.defineProperty(Promise, "withResolvers", had);
    }
  });

  it("a reader that breaks leaves the resume unchecked, never failed", async () => {
    const rv = await import(/* @vite-ignore */ MODULE);
    const broken = { getDocument: () => ({ promise: Promise.reject(new Error("Promise.withResolvers is not a function")) }) };
    const got = await rv.extractPdfText(rv.samplePdf(), { pdfjs: broken });
    expect(got).toMatchObject({ reader: null, text: "", error: "pdfjs: Promise.withResolvers is not a function" });
    const verdict = rv.verifyExtracted({ got, expected: "Pat Example", record: {}, profile: {} });
    expect(verdict).toMatchObject({ checked: false, ok: false, problems: ["the PDF reader broke on this machine"] });
  });
});
