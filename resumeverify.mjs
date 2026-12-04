// The rendered resume, read back independently and held against the record.
//
// quality.mjs reads the printed PDF back with pdftotext and reports. This
// goes further and decides: it extracts the file's own text with pdfjs (the
// reader most browser-based screeners use), or pdftotext where pdfjs is not
// installed, and checks the FILE — not the text that was meant to go into
// it — for:
//   - claims: every figure, credential, degree and named skill on the page
//     must be in the master record (resumerecord.mjs); every employer, title
//     and date range must be one of the record's roles exactly;
//   - the contact line: name, email and phone read back;
//   - section headings: each heading meant to be there reads back, in order;
//   - reading order: the roles read back in the order they were laid out;
//   - lost text: the words meant to be there read back (97% or more), and
//     nothing reads back that was not meant to be there (no hidden text).
// It also scores the page for this system's own use: qualification coverage
// (essential and preferred apart) and readability. These are estimates for
// choosing between versions and are never presented as an employer's score.
//
// A page that fails is repaired a bounded number of times (the lines that
// carry an unsupported claim are taken out), and otherwise the strongest
// version that passes is sent; where none passes, the person's own resume
// goes as it is. Nothing here ever holds an application back.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import nodePath from "node:path";
import { pathToFileURL } from "node:url";
import { unsupportedClaims, linesReadBack } from "./quality.mjs";
import { NAMED_TERMS, showsTerm, withoutPostingNames } from "./ats.mjs";
import { supportedBy, sourceCarries } from "./tailor.mjs";
import { recordText, qualificationCoverage, analyzePosting } from "./resumerecord.mjs";

const squash = (s) => String(s ?? "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
const words = (s) => (String(s ?? "").toLowerCase().replace(/&/g, " and ").match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 1);

/**
 * pdfjs 6 calls Promise.withResolvers, which Node 20 does not have (Node 22 does). The applier runs on
 * Node 20: there every read failed with "Promise.withResolvers is not a function", was counted as a
 * resume that does not read back, and the person's own resume replaced the tailored page on every
 * application from 30 Nov to 2 Dec 2026 (50 of 50 read-backs in four rounds of 2 Dec, none passing).
 * The standard's own definition, added only where it is missing.
 */
export function ensureWithResolvers(P = Promise) {
  if (typeof P.withResolvers !== "function") {
    Object.defineProperty(P, "withResolvers", {
      configurable: true,
      writable: true,
      value: function withResolvers() {
        let resolve;
        let reject;
        const promise = new this((a, b) => { resolve = a; reject = b; });
        return { promise, resolve, reject };
      },
    });
  }
  return P;
}

/**
 * A one-page PDF written by hand (no browser, no library): the given lines in a standard font. For
 * the reader's own check (readerCheck below, unit.mjs, src/lib/resume-readback.test.ts).
 */
export function samplePdf(lines = ["Pat Example", "pat@example.test 555-010-0100"]) {
  const stream = `BT /F1 12 Tf 72 720 Td ${lines.map((l, i) => `${i ? "0 -18 Td " : ""}(${String(l).replace(/[()\\]/g, "\\$&")}) Tj`).join(" ")} ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

/**
 * Whether the resume reader on this machine really reads: one line, for a round's log (apply.yml,
 * after the reader is installed). Counts and a version only.
 */
export async function readerCheck() {
  const lib = await loadPdfjs();
  if (!lib) return `resume reader: pdfjs is not installed on this machine (${process.version}); pdftotext reads the resume back where it is there`;
  const want = ["Pat Example", "pat@example.test 555-010-0100"];
  const got = await extractPdfText(samplePdf(want));
  const ok = got.reader === "pdfjs" && got.lines.join("|") === want.join("|");
  return ok ? `resume reader: pdfjs reads a file on ${process.version} (2 of 2 lines)` : `resume reader: pdfjs does NOT read on ${process.version} (${got.error ?? `${got.lines.length} of 2 lines`}): every resume goes unchecked until it does`;
}

let PDFJS;
/** pdfjs, from the repository's own dependencies or the runner's side install; null where neither is there. */
export async function loadPdfjs() {
  if (PDFJS !== undefined) return PDFJS;
  ensureWithResolvers();
  const tries = ["pdfjs-dist/legacy/build/pdf.mjs", nodePath.join(os.homedir(), "pdfjs", "node_modules", "pdfjs-dist", "legacy", "build", "pdf.mjs")];
  for (const t of tries) {
    try {
      if (t.startsWith("/") && !existsSync(t)) continue;
      PDFJS = await import(t.startsWith("/") ? pathToFileURL(t).href : t);
      return PDFJS;
    } catch { /* the next */ }
  }
  PDFJS = null;
  return PDFJS;
}

/**
 * The file's text, line by line in reading order, and which reader read it.
 * Lines are rebuilt from pdfjs's positioned runs: same baseline, left to
 * right; baselines top to bottom, page by page.
 */
export async function extractPdfText(bufferOrPath, { pdfjs: given } = {}) {
  const pdfjs = given === undefined ? await loadPdfjs() : given;
  // A reader that breaks says nothing about the file: the next reader is asked, and with none left
  // the file is "not checked" (reader null), never a resume with ten things wrong.
  let broke = null;
  if (pdfjs) {
    try {
      const data = typeof bufferOrPath === "string" ? new Uint8Array((await import("node:fs")).readFileSync(bufferOrPath)) : new Uint8Array(bufferOrPath);
      const task = pdfjs.getDocument({ data, disableFontFace: true, useSystemFonts: false, isEvalSupported: false, verbosity: 0 });
      const doc = await task.promise;
      const lines = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        const tc = await page.getTextContent();
        const rows = [];
        for (const it of tc.items) {
          if (!("str" in it) || !it.str) continue;
          const y = Math.round(it.transform[5]);
          const x = it.transform[4];
          let row = rows.find((r) => Math.abs(r.y - y) <= 2);
          if (!row) rows.push((row = { y, runs: [] }));
          row.runs.push({ x, s: it.str });
        }
        rows.sort((a, b) => b.y - a.y);
        for (const r of rows) lines.push(r.runs.sort((a, b) => a.x - b.x).map((x) => x.s).join(" ").replace(/\s+/g, " ").trim());
      }
      await Promise.resolve(task.destroy?.()).catch(() => {});
      return { reader: "pdfjs", pages: doc.numPages, lines: lines.filter(Boolean), text: lines.filter(Boolean).join("\n") };
    } catch (e) {
      broke = `pdfjs: ${String(e?.message ?? e).slice(0, 80)}`;
    }
  }
  const unread = { reader: null, lines: [], text: "", ...(broke ? { error: broke } : {}) };
  if (typeof bufferOrPath !== "string") return unread;
  try {
    const out = execFileSync("pdftotext", ["-enc", "UTF-8", bufferOrPath, "-"], { encoding: "utf8", timeout: 20_000, maxBuffer: 8_000_000, stdio: ["ignore", "pipe", "ignore"] });
    const lines = out.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
    return { reader: "pdftotext", pages: (out.match(/\f/g) ?? []).length || 1, lines, text: lines.join("\n") };
  } catch {
    return unread;
  }
}

/** The posting terms a page may not carry without the record's support. */
export function postingClaimTerms(job) {
  if (!job?.description) return [];
  const a = analyzePosting(job);
  const named = new Set(NAMED_TERMS.map((t) => t.toLowerCase()));
  return [...new Set(a.terms.filter((t) => t.weight >= 3 && (a.split ? t.section !== "general" : true) && !named.has(t.term.toLowerCase())).map((t) => t.term))];
}

/** The layout renderResume() writes, read back into its parts. */
export function parseLayout(text) {
  const lines = String(text ?? "").split("\n").map((l) => l.trim());
  const headings = [];
  const roles = [];
  const schools = [];
  let section = "";
  for (const l of lines) {
    if (/^[A-Z][A-Z &]{2,}$/.test(l)) {
      section = l;
      headings.push(l);
      continue;
    }
    if (!l) continue;
    if (section === "EXPERIENCE" && !l.startsWith("- ")) {
      const m = l.match(/^(.*?)\s+-\s+(.*?)(?:\s+\(([^()]*)\))?$/);
      if (m) roles.push({ company: m[1], title: m[2], dates: m[3] ?? "" });
      else roles.push({ company: l, title: "", dates: "" });
    }
    if (section === "EDUCATION") {
      const m = l.match(/^(.*?)(?:\s+-\s+(.*?))?(?:\s+\(([^()]*)\))?$/);
      if (m) schools.push({ school: m[1], degree: m[2] ?? "", dates: m[3] ?? "" });
    }
  }
  return { headings, roles, schools };
}

const SYL = (w) => Math.max(1, (w.toLowerCase().replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "").match(/[aeiouy]{1,2}/g) ?? []).length);
/**
 * Readability, for this system's own comparison: Flesch reading ease over
 * the bullets and summary, the mean bullet length in words, and how many
 * bullets are over 30 words. Not an employer's measure.
 */
export function readability(text) {
  const lines = String(text ?? "").split("\n").map((l) => l.trim());
  const bullets = lines.filter((l) => l.startsWith("- ")).map((l) => l.slice(2));
  const prose = [...bullets, ...lines.filter((l) => l.length > 90 && !l.startsWith("- "))];
  const sentences = prose.reduce((n, l) => n + Math.max(1, (l.match(/[.!?](\s|$)/g) ?? []).length), 0);
  const ws = prose.flatMap((l) => l.match(/[A-Za-z]+/g) ?? []);
  const syl = ws.reduce((n, w) => n + SYL(w), 0);
  const flesch = ws.length ? Math.round(206.835 - 1.015 * (ws.length / Math.max(1, sentences)) - 84.6 * (syl / ws.length)) : null;
  const lens = bullets.map((b) => (b.match(/\S+/g) ?? []).length);
  return { flesch, bullets: bullets.length, meanBulletWords: lens.length ? Math.round(lens.reduce((a, b) => a + b, 0) / lens.length) : 0, longBullets: lens.filter((n) => n > 30).length };
}

/**
 * Check the rendered file. `expected` is the text that was rendered, `record`
 * the master record, `job` the posting (for coverage). Returns
 * { ok, problems[], claims[], extraction{}, coverage, readability }.
 */
export async function verifyResumePdf({ pdf, expected, record, job = null, profile = {} }) {
  const got = await extractPdfText(pdf);
  return verifyExtracted({ got, expected, record, job, profile });
}

/** The same check on text already extracted (pure, so it is unit-tested). */
export function verifyExtracted({ got, expected, record, job = null, profile = {} }) {
  const problems = [];
  const claims = [];
  // The posting's own title and employer may be named on the page ("the
  // Payroll Specialist role at ..."): naming them claims nothing.
  const source = [recordText(record), job?.title, job?.company].filter(Boolean).join("\n");
  const flatGot = squash(got?.text);
  if (!got?.reader) return { ok: false, checked: false, problems: [got?.error ? "the PDF reader broke on this machine" : "no PDF reader on this machine"], claims, extraction: { reader: null, ...(got?.error ? { error: got.error } : {}) } };
  if (!got.text || flatGot.length < 80) problems.push("almost no text can be read out of it");
  if (/\(cid:\d+\)/.test(got.text) || (got.text.match(/�/g) ?? []).length > 5) problems.push("its letters read back as codes");

  // Contact line.
  const b = record?.basics ?? {};
  const name = b.name || profile.full_name;
  const email = b.email || profile.email;
  if (name && !flatGot.includes(squash(name))) problems.push("the name does not read back");
  if (email && !flatGot.includes(squash(email))) problems.push("the email does not read back");
  const tail = String(b.phone || profile.phone || "").replace(/\D/g, "").slice(-10);
  if (tail.length === 10 && !String(got.text).replace(/\D/g, "").includes(tail)) problems.push("the phone number does not read back");

  // Claims, read off the file itself.
  for (const c of unsupportedClaims(got.text, source)) claims.push(`figure or credential: ${c}`);
  // A skill or a posting term is held against the record alone as well. The
  // posting's title and employer, where the page names the role, claim
  // nothing — and support nothing: "Partner Account Manager" in the title had
  // let "account management" through as the person's own skill. (Each test
  // is also taken as before, so nothing refused before passes now.)
  const own = recordText(record);
  const page = withoutPostingNames(got.text, { title: job?.title, company: job?.company });
  const named = (text, t) => showsTerm(text, t) && new RegExp(`(^|[^a-z0-9])${t.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(text.toLowerCase());
  for (const t of NAMED_TERMS) {
    if (t.length < 3) continue;
    if ((named(page, t) && !supportedBy(own, t)) || (named(got.text, t) && !supportedBy(source, t))) claims.push(`skill: ${t}`);
  }
  // The posting's own requirement terms (essential and preferred, or all of
  // weight where it marks none apart): one on the page that the record does
  // not support is a keyword put in that the person never claimed.
  for (const t of postingClaimTerms(job)) if (((sourceCarries(page, t) && !supportedBy(own, t)) || (sourceCarries(got.text, t) && !supportedBy(source, t))) && !claims.includes(`skill: ${t}`)) claims.push(`term: ${t}`);
  const layout = parseLayout(expected);
  const work = record?.work ?? [];
  const flatRecord = squash(recordText(record));
  for (const r of layout.roles) {
    const match = work.find((w) => squash(w.name) === squash(r.company) && (!r.title || squash(w.position) === squash(r.title)));
    if (!match && flatRecord.includes(squash(r.company)) && flatRecord.includes(squash(r.title))) continue;
    if (!match) claims.push(`role not on the record: employer-${squash(r.company).slice(0, 5)}`);
    else if (r.dates && squash(match.x_dates) !== squash(r.dates)) claims.push(`dates changed: employer-${squash(r.company).slice(0, 5)}`);
  }
  for (const s of layout.schools) if (s.school && !flatRecord.includes(squash(s.school))) claims.push("school not on the record");

  // Headings and reading order.
  const gotLines = got.lines ?? [];
  const at = (needle) => gotLines.findIndex((l) => squash(l) === squash(needle) || squash(l).startsWith(squash(needle)));
  let last = -1;
  for (const h of layout.headings) {
    const i = at(h);
    if (i < 0) problems.push(`the heading ${h} does not read back`);
    else if (i < last) problems.push(`the heading ${h} reads back out of order`);
    else last = i;
  }
  let lastRole = -1;
  for (const r of layout.roles) {
    const i = gotLines.findIndex((l) => squash(l).includes(squash(r.company)));
    if (i >= 0 && i < lastRole) { problems.push("the roles read back out of order"); break; }
    if (i >= 0) lastRole = i;
  }

  // Lost text and extra text.
  const meant = words(expected);
  const bag = new Map();
  for (const w of words(got.text)) bag.set(w, (bag.get(w) ?? 0) + 1);
  let kept = 0;
  for (const w of meant) if ((bag.get(w) ?? 0) > 0) { kept++; bag.set(w, bag.get(w) - 1); }
  const wordShare = meant.length ? Math.round((1000 * kept) / meant.length) / 10 : 100;
  const meantSet = new Set(meant);
  const extra = words(got.text).filter((w) => !meantSet.has(w) && !/^\d+$/.test(w));
  const lineShare = linesReadBack(got.text, expected).share;
  if (wordShare < 97) problems.push(`only ${wordShare}% of its words read back`);
  if (extra.length > Math.max(3, meant.length * 0.02)) problems.push(`${extra.length} word(s) read back that were not meant to be there`);

  const coverage = job ? qualificationCoverage(got.text, analyzePosting(job), record) : null;
  const ok = problems.length === 0 && claims.length === 0;
  return { ok, checked: true, problems, claims, extraction: { reader: got.reader, pages: got.pages ?? null, wordShare, lineShare, extra: extra.length }, coverage, readability: readability(expected) };
}

/**
 * Take out the lines that carry an unsupported claim: a bullet or summary
 * line naming a figure, credential or skill the record does not hold. Only
 * removes; returns null when nothing could be taken out.
 */
export function repairText(text, record, job = null) {
  const source = [recordText(record), job?.title, job?.company].filter(Boolean).join("\n");
  // Skills and posting terms by the record alone, the posting's title and employer named on a line set aside (as verifyExtracted).
  const own = recordText(record);
  const terms = postingClaimTerms(job);
  const lines = String(text ?? "").split("\n");
  let cut = 0;
  const out = lines.filter((l) => {
    const t = l.trim();
    if (!t || /^[A-Z][A-Z &]{2,}$/.test(t) || !(t.startsWith("- ") || t.length > 60 || /:/.test(t))) return true;
    const p = withoutPostingNames(t, { title: job?.title, company: job?.company });
    const lit = (text, n) => new RegExp(`(^|[^a-z0-9])${n.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(text.toLowerCase());
    const bad = unsupportedClaims(t, source).length > 0 || terms.some((x) => (sourceCarries(p, x) && !supportedBy(own, x)) || (sourceCarries(t, x) && !supportedBy(source, x))) || NAMED_TERMS.some((n) => n.length >= 3 && ((lit(p, n) && !supportedBy(own, n)) || (lit(t, n) && !supportedBy(source, n))));
    if (bad) cut++;
    return !bad;
  });
  return cut ? { text: out.join("\n"), cut } : null;
}

/**
 * Of several versions, each already verified, the strongest that passed:
 * most of the supported requirements shown (essential first), then the
 * easier read. Null when none passed.
 */
export function strongestValidated(candidates) {
  const passed = (candidates ?? []).filter((c) => c?.verification?.ok);
  if (!passed.length) return null;
  const k = (c) => [c.verification.coverage?.essential?.shown ?? 0, c.verification.coverage?.all?.shown ?? 0, c.verification.readability?.flesch ?? 0, -(c.order ?? 0)];
  return passed.sort((a, b) => {
    const x = k(a), y = k(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i];
    return 0;
  })[0];
}

/**
 * The resume that goes: the chosen page verified as printed; where it fails,
 * repaired (bounded) and verified again; where that fails too, the person's
 * own resume, verified. The strongest version that passed is returned. With
 * none passing, the person's own resume goes as it is — an application is
 * never held back by this check.
 *
 * `build(text, n)` prints a version and returns its file (n = 0 for the
 * first); `printed(file)` the text actually printed into it (the printer may
 * leave older bullets off to fit one page). Returns { text, pdf, outcome,
 * verification, tried, repairs }.
 */
export async function verifiedResume({ text, pdf, build, printed = () => null, ownText = "", record, job = null, profile = {}, maxRepairs = 2, verify = verifyResumePdf }) {
  const check = async (t, file) => verify({ pdf: file, expected: printed(file) ?? t, record, job, profile });
  const tried = [];
  let cur = { label: "chosen", text, pdf, order: 0 };
  cur.verification = await check(text, pdf);
  tried.push(cur);
  if (!cur.verification.checked) return { ...cur, outcome: "not checked", tried: 1, repairs: 0 };
  let repairs = 0;
  while (!cur.verification.ok && repairs < maxRepairs) {
    const fixed = cur.verification.claims.length ? repairText(cur.text, record, job) : null;
    // A read-back problem with no claim behind it is printed once more.
    const next = fixed?.text ?? (repairs === 0 && !cur.verification.claims.length ? cur.text : null);
    if (!next) break;
    repairs++;
    const file = await build(next, repairs).catch(() => null);
    if (!file) break;
    cur = { label: "repaired", text: next, pdf: file, order: repairs };
    cur.verification = await check(next, file);
    tried.push(cur);
  }
  if (!cur.verification.ok && ownText && ownText.trim() && ownText !== text) {
    const file = await build(ownText, 9).catch(() => null);
    if (file) {
      const own = { label: "own", text: ownText, pdf: file, order: 9 };
      own.verification = await check(ownText, file);
      tried.push(own);
    }
  }
  const best = strongestValidated(tried);
  if (best) return { ...best, outcome: best.label, tried: tried.length, repairs };
  // None passed. A version with no claim against the record goes before one
  // with a claim, and of those the one with fewest read-back problems (the
  // person's own on a tie); with a claim in every one, the person's own.
  const clean = tried.filter((c) => !c.verification.claims?.length).sort((a, b) => a.verification.problems.length - b.verification.problems.length || (b.label === "own") - (a.label === "own"));
  const pick = clean[0] ?? tried.find((c) => c.label === "own") ?? tried[0];
  return { ...pick, outcome: `${pick.label}, none passed`, tried: tried.length, repairs };
}

/**
 * The text with the email and phone number on file put under the name
 * where it carries neither — the same rule the applier applies to the
 * chosen page, for the person's own resume when it is the fallback.
 */
export function withContact(text, profile = {}) {
  const t = String(text ?? "");
  const hasMail = profile?.email && t.toLowerCase().includes(String(profile.email).toLowerCase());
  const tail = String(profile?.phone ?? "").replace(/\D/g, "").slice(-10);
  const hasPhone = tail.length === 10 && t.replace(/\D/g, "").includes(tail);
  const missing = [!hasMail && profile?.email, !hasPhone && tail.length === 10 && profile?.phone].filter(Boolean);
  if (!missing.length || !t.trim()) return t;
  const lines = t.split("\n");
  const at = Math.max(0, lines.findIndex((l) => l.trim())) + 1;
  lines.splice(at, 0, missing.join(" | "));
  return lines.join("\n");
}
