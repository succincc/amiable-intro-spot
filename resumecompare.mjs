// The independent comparison the owner asked for before in-house-first
// tailoring may become the default (Workstream 6): the same fictional
// resumes x postings through
//   original    the person's own resume in the standard layout (mode A)
//   production  the path production runs today: the shared model writes the
//               page (tailor.mjs tailorResume, its own check against the
//               source), the in-house writer only when the model gives nothing
//   inhouse     in-house first (inhousefirst.mjs): resumecraft.mjs composes,
//               the judge decides whether the model is worth a request
//               (MODEL_RULE), the model's page is used only where it is
//               measurably better
// each through the applier's own last look (alignToPosting, tidyWriting, the
// claim and coverage swaps of apply.mjs), printed to PDF by the applier's
// own renderer, read back with pdfjs, and scored by resumejudge.mjs (which
// shares no code with any writer): factual support of every unit of the
// page, requirement coverage and prominence, recruiter readability, ATS
// read-back of the file, length and layout.
//
//   node resumecompare.mjs                       no model: production = its fall-back only, said so
//   RESUMECOMPARE_MODEL=live node resumecompare.mjs   the shared model, live (needs GEMINI_API_KEY;
//        at most RESUMECOMPARE_MAX_CALLS requests, default 80; RESUMECOMPARE_CASSETTE=path saves the replies)
//   RESUMECOMPARE_MODEL=replay RESUMECOMPARE_CASSETTE=path node resumecompare.mjs   the saved replies again
//   RESUMEBENCH_PDF=0   text only (no PDF, no read-back)
//
// Every person, employer and posting is made up; nothing private is read and
// nothing is written anywhere but the optional cassette.

import "./quiet.mjs";
import fs from "node:fs";
import { BENCH_PEOPLE } from "./resumebench.mjs";
import { POSTINGS } from "./resumebench2.mjs";
import { MORE_PEOPLE } from "./resumefixtures3.mjs";
import { buildRecord, resetRecordCaches } from "./resumerecord.mjs";
import { craftResume, resetCraftCaches } from "./resumecraft.mjs";
import { standardResume, tailorResume } from "./tailor.mjs";
import { alignToPosting } from "./ats.mjs";
import { tidyWriting, unsupportedClaims, requirementReport } from "./quality.mjs";
import { extractPdfText, verifyExtracted } from "./resumeverify.mjs";
import { judgeResume, atsReadBack } from "./resumejudge.mjs";
import { buildDocx, readDocxText } from "./resumedocx.mjs";
import { tailorFirst, recordSource, resetInHouse, INHOUSE, MODEL_RULE } from "./inhousefirst.mjs";

/** The applier's own last look (apply.mjs, the attach path), on text: what would be printed. */
export function lastLook(text, job, profile, ownMaterial, confirmed = [], { strict = false } = {}) {
  const aligned = alignToPosting(text, job.description ?? "", job.company ?? "", confirmed, { strict, title: job.title ?? "" });
  let final = aligned.text || text;
  final = tidyWriting(final).text;
  const own = standardResume(profile?.resume_text, profile) || String(profile?.resume_text ?? "");
  const ownPlain = () => tidyWriting(alignToPosting(own, job.description ?? "", job.company ?? "", confirmed, { strict, title: job.title ?? "" }).text || own).text;
  let swapped = null;
  if (unsupportedClaims(final, ownMaterial).length) {
    const plain = ownPlain();
    if (plain.trim() && !unsupportedClaims(plain, ownMaterial).length) { final = plain; swapped = "claim"; }
  }
  if (!swapped && (job.description ?? "").length > 300) {
    const plain = ownPlain();
    const ra = requirementReport(final, job.description, job.company ?? "");
    const rb = requirementReport(plain, job.description, job.company ?? "");
    const byName = ra.named.total >= 3;
    const a = byName ? ra.named : ra.required;
    const b = byName ? rb.named : rb.required;
    if (plain.trim() && plain !== final && a.total && b.covered > a.covered && !unsupportedClaims(plain, ownMaterial).length) { final = plain; swapped = "own-covers-more"; }
  }
  return { text: final, swapped };
}

/** The decision rule, stated before any run: accuracy at least as good, quality within the margin. */
export const DECISION = { qualityMargin: 2, coverageMarginPts: 3 };
export function decide(prod, inh) {
  const why = [];
  if (inh.unsupportedUnits > prod.unsupportedUnits) why.push(`more unsupported units (${inh.unsupportedUnits} vs ${prod.unsupportedUnits})`);
  if (inh.postingsWithUnsupported > prod.postingsWithUnsupported) why.push(`more postings with an unsupported unit (${inh.postingsWithUnsupported} vs ${prod.postingsWithUnsupported})`);
  if (inh.productionClaims > prod.productionClaims) why.push(`more claims found by the production read-back (${inh.productionClaims} vs ${prod.productionClaims})`);
  const accuracyOk = !why.length;
  if (inh.quality < prod.quality - DECISION.qualityMargin) why.push(`composite quality ${inh.quality} < ${prod.quality} - ${DECISION.qualityMargin}`);
  if (inh.essentialPct < prod.essentialPct - DECISION.coverageMarginPts) why.push(`essential coverage ${inh.essentialPct}% < ${prod.essentialPct}% - ${DECISION.coverageMarginPts}`);
  if (inh.readBackPass < prod.readBackPass) why.push(`fewer files read back clean (${inh.readBackPass} vs ${prod.readBackPass})`);
  if (inh.formatPass < prod.formatPass) why.push(`fewer pages within the layout rules (${inh.formatPass} vs ${prod.formatPass})`);
  return { pass: !why.length, accuracyOk, why };
}

function summarize(rows) {
  const n = rows.length;
  const sum = (f) => rows.reduce((a, r) => a + (f(r) ?? 0), 0);
  const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : 100);
  const ess = [sum((r) => r.j.coverage.essential[0]), sum((r) => r.j.coverage.essential[1])];
  const top = [sum((r) => r.j.coverage.topEssential[0]), sum((r) => r.j.coverage.topEssential[1])];
  const pref = [sum((r) => r.j.coverage.preferred[0]), sum((r) => r.j.coverage.preferred[1])];
  return {
    n,
    unsupportedUnits: sum((r) => r.j.accuracy.unsupported),
    postingsWithUnsupported: rows.filter((r) => r.j.accuracy.unsupported > 0).length,
    weakUnits: sum((r) => r.j.accuracy.weak),
    productionClaims: sum((r) => r.v?.claims?.length ?? 0),
    essential: ess, essentialPct: pct(...ess), topThird: top, topThirdPct: pct(...top), preferred: pref, preferredPct: pct(...pref),
    readability: Math.round((10 * sum((r) => r.j.readability.score)) / n) / 10,
    flesch: Math.round((10 * sum((r) => r.j.readability.flesch)) / n) / 10,
    readBackPass: rows.filter((r) => r.j.ats.checked && r.j.ats.ok).length,
    readBackChecked: rows.filter((r) => r.j.ats.checked).length,
    minWords: Math.min(...rows.map((r) => (r.j.ats.checked ? r.j.ats.wordShare : 100))),
    docxPass: rows.filter((r) => r.docx?.own).length,
    docxPandoc: rows.some((r) => r.docx?.pandoc != null) ? `${rows.filter((r) => r.docx?.pandoc).length}/${rows.length}` : "not run",
    formatPass: rows.filter((r) => r.j.format.ok).length,
    maxPages: Math.max(0, ...rows.map((r) => r.pages ?? 0)),
    quality: Math.round((10 * sum((r) => r.j.quality)) / n) / 10,
    distinctSummaries: new Set(rows.map((r) => (r.text.split("\n").find((l, i, a) => a[i - 1]?.trim() === "SUMMARY") ?? ""))).size,
    modelRequests: sum((r) => r.requests ?? 0),
    swappedToOwn: rows.filter((r) => r.swapped).length,
    ms: Math.round((10 * sum((r) => r.ms ?? 0)) / n) / 10,
  };
}

/** Run every fixture through the three versions. `print(text)` -> { pdf, printed } or null (text only). */
export async function runCompare({ print = null, ask = null, maxCalls = 80, gapMs = 0 } = {}) {
  const people = [...BENCH_PEOPLE.map((p) => ({ ...p, postings: POSTINGS[p.key] })), ...MORE_PEOPLE];
  const out = { original: [], production: [], inhouse: [] };
  const paired = [];
  let calls = 0;
  const limitedAsk = ask && (async (prompt, ...rest) => {
    if (calls >= maxCalls) throw new Error("the comparison's call limit is reached");
    calls++;
    if (gapMs) await new Promise((r) => setTimeout(r, gapMs));
    return ask(prompt, ...rest);
  });
  resetInHouse();
  for (const person of people) {
    const profile = person.profile;
    const roleRows = person.bank ?? [];
    const source = recordSource(profile, roleRows, []);
    const record = buildRecord(profile, roleRows, []);
    for (const job of person.postings) {
      resetRecordCaches();
      resetCraftCaches();
      const versions = {};
      let t0 = performance.now();
      versions.original = { text: standardResume(profile.resume_text, profile) || profile.resume_text, ms: performance.now() - t0, requests: 0 };
      // Production today: the model first; the in-house writer when it gives nothing (apply.mjs ensureTailored).
      t0 = performance.now();
      let made = null;
      if (limitedAsk) {
        const ownAsk = (prompt) => limitedAsk(prompt, job.id);
        made = await tailorResume({ job, profile, roles: "", apiKey: "comparison", ask: ownAsk }).catch((e) => ({ text: null, why: String(e?.message ?? e) }));
      }
      const fallback = made?.text ? null : craftResume(record, job, profile)?.text;
      versions.production = { text: made?.text ?? fallback ?? versions.original.text, ms: performance.now() - t0, requests: limitedAsk ? 1 : 0, byModel: Boolean(made?.text) };
      // In-house first.
      resetCraftCaches();
      t0 = performance.now();
      const first = await tailorFirst({ job, profile, roleRows, confirmed: [], roles: "", apiKey: limitedAsk ? "comparison" : null, model: limitedAsk ? (a) => tailorResume({ ...a, ask: (prompt) => limitedAsk(prompt, job.id) }) : undefined });
      versions.inhouse = { text: first.text ?? versions.original.text, ms: performance.now() - t0, requests: first.modelRequests ?? 0, mode: first.mode, why: first.why };
      const pair = { job: job.id };
      for (const [arm, v] of Object.entries(versions)) {
        // In-house first runs the stricter last look (only the page's own words for a posting term); the others as production does today.
        const look = lastLook(v.text, job, profile, source, [], { strict: arm === "inhouse" });
        let readBack = null, pages = null, verification = null, printed = look.text;
        if (print) {
          const got = await print(look.text);
          readBack = await extractPdfText(got.pdf);
          pages = readBack.pages ?? null;
          // What the renderer printed (it may leave a bullet of an older role off to fit one page).
          printed = got.printed ?? look.text;
          verification = verifyExtracted({ got: readBack, expected: printed, record, job, profile });
        }
        const j = judgeResume({ text: printed, source, job, profile, readBack });
        // The same page as a .docx (resumedocx.mjs), read back by unzipping and, where pandoc is installed
        // (RESUMECOMPARE_PANDOC=1), by an independent reader, both held to the judge's read-back test.
        const docxBuf = await buildDocx(printed, profile);
        const docx = { own: atsReadBack(printed, await readDocxText(docxBuf), profile).ok, pandoc: null };
        if (process.env.RESUMECOMPARE_PANDOC === "1") {
          try {
            const { execFileSync } = await import("node:child_process");
            const plain = execFileSync("pandoc", ["-f", "docx", "-t", "plain", "--wrap=none"], { input: docxBuf, encoding: "utf8", timeout: 20_000 });
            const lines = plain.split("\n").map((l) => l.replace(/^[-*]\s+/, "").trim()).filter(Boolean);
            docx.pandoc = atsReadBack(printed, { text: lines.join("\n"), lines }, profile).ok;
          } catch { docx.pandoc = false; }
        }
        out[arm].push({ job: job.id, text: printed, swapped: look.swapped, j, v: verification, pages, ms: v.ms, requests: v.requests, byModel: v.byModel, mode: v.mode, docx });
        pair[arm] = j.quality;
      }
      paired.push(pair);
    }
  }
  return { out, paired, calls, inhouse: { ...INHOUSE } };
}

async function printer() {
  if (process.env.RESUMEBENCH_PDF === "0") return { print: null, close: async () => {} };
  process.env.APPLY_SELFTEST = "1";
  const port = Number(process.env.RESUMEBENCH_PORT || 56941);
  const http = await import("node:http");
  const stub = http.createServer((req, res) => { res.setHeader("content-type", "application/json"); res.end(req.url.includes("/auth/") ? JSON.stringify({ access_token: "stub", refresh_token: "stub", expires_in: 3600 }) : "[]"); });
  await new Promise((ok) => stub.listen(port, "127.0.0.1", ok));
  stub.unref();
  for (const k of ["SUPABASE_URL", "SUPABASE_ANON_KEY", "APPLYPILOT_EMAIL", "APPLYPILOT_PASSWORD"]) if (!process.env[k] || k === "SUPABASE_URL") process.env[k] = k === "SUPABASE_URL" ? `http://127.0.0.1:${port}` : "unused";
  const { renderResumePdf, PRINTED } = await import("./apply.mjs");
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const os = await import("node:os");
  const dir = fs.mkdtempSync(`${os.tmpdir()}/resumecompare-`);
  let n = 0;
  const print = async (text) => {
    const path = `${dir}/r${n++}.pdf`;
    const log = console.log;
    console.log = () => {};
    try { await renderResumePdf(page, text, "x", path); } finally { console.log = log; }
    return { pdf: path, printed: PRINTED.get(path) ?? null };
  };
  return { print, close: async () => { await browser.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

async function main() {
  const mode = process.env.RESUMECOMPARE_MODEL || "none";
  const cassettePath = process.env.RESUMECOMPARE_CASSETTE || "";
  let ask = null;
  let cassette = {};
  if (mode === "replay") {
    cassette = JSON.parse(fs.readFileSync(cassettePath, "utf8"));
    ask = async (prompt, id) => { if (!(id in cassette)) throw new Error("no saved reply"); return cassette[id]; };
  } else if (mode === "live") {
    if (!process.env.GEMINI_API_KEY) { console.log("resumecompare: RESUMECOMPARE_MODEL=live needs the shared model's key; nothing run"); process.exit(1); }
    const { geminiForTitles } = await import("./answers.mjs");
    ask = async (prompt, id) => { const raw = await geminiForTitles(prompt, process.env.GEMINI_API_KEY, 8192, "resume"); cassette[id] = raw; return raw; };
  }
  const { print, close } = await printer();
  const t0 = Date.now();
  const { out, paired, calls, inhouse } = await runCompare({ print, ask, maxCalls: Number(process.env.RESUMECOMPARE_MAX_CALLS || 80), gapMs: mode === "live" ? Number(process.env.RESUMECOMPARE_GAP_MS || 4000) : 0 });
  await close();
  if (mode === "live" && cassettePath) fs.writeFileSync(cassettePath, JSON.stringify(cassette));
  const S = Object.fromEntries(Object.entries(out).map(([k, rows]) => [k, summarize(rows)]));
  const byModel = out.production.filter((r) => r.byModel).length;
  console.log(`resume comparison: ${out.original.length} fictional resume x posting pairs (${BENCH_PEOPLE.length + MORE_PEOPLE.length} people), ${Date.now() - t0} ms; reader ${print ? "pdfjs" : "text only"}; model: ${mode}${ask ? ` (${calls} request(s); production pages written by the model ${byModel}/${out.production.length})` : " (production column = its model-unavailable fall-back only)"}`);
  console.log("version | unsupported units (judge) | postings with one | weak units | claims (production read-back) | essential shown | essential in top third | preferred shown | readability (0-100) | Flesch | read back clean | min words back | layout ok | pages max | composite (0-100) | distinct summaries | swapped to own | model requests | ms mean | .docx read back (own / pandoc)");
  for (const [k, s] of Object.entries(S)) {
    console.log([k, s.unsupportedUnits, s.postingsWithUnsupported, s.weakUnits, s.productionClaims, `${s.essential[0]}/${s.essential[1]} (${s.essentialPct}%)`, `${s.topThird[0]}/${s.topThird[1]} (${s.topThirdPct}%)`, `${s.preferred[0]}/${s.preferred[1]} (${s.preferredPct}%)`, s.readability, s.flesch, `${s.readBackPass}/${s.readBackChecked}`, `${s.minWords}%`, `${s.formatPass}/${s.n}`, s.maxPages, s.quality, `${s.distinctSummaries}/${s.n}`, s.swappedToOwn, s.modelRequests, s.ms, `${s.docxPass}/${s.n} / ${s.docxPandoc}`].join(" | "));
  }
  const wins = paired.filter((p) => p.inhouse >= p.production).length;
  console.log(`paired: in-house first scores at least as high as production on ${wins}/${paired.length} postings; below by more than ${DECISION.qualityMargin} points on ${paired.filter((p) => p.inhouse < p.production - DECISION.qualityMargin).length}`);
  console.log(`in-house first: model rule (essential < ${MODEL_RULE.essentialBelow * 100}%, top third < ${MODEL_RULE.topThirdBelow * 100}%, a layout or factual problem; used only if better by ${MODEL_RULE.margin}): ${JSON.stringify(inhouse)}`);
  const d = decide(S.production, S.inhouse);
  console.log(`decision (accuracy at least as good; quality within ${DECISION.qualityMargin} points, coverage within ${DECISION.coverageMarginPts} points): ${d.pass ? "PASS" : "FAIL"}${d.why.length ? ` — ${d.why.join("; ")}` : ""}${ask && byModel ? (byModel < out.production.length ? ` [the model wrote ${byModel}/${out.production.length} production pages; the rest are its fall-back]` : "") : " [production column is its fall-back only: the model-written production path was NOT run here]"}`);
  for (const [k, rows] of Object.entries(out)) for (const r of rows) if (r.j.accuracy.unsupported || (r.v && !r.v.ok) || (r.j.ats.checked && !r.j.ats.ok) || !r.j.format.ok) console.log(`  ${r.job} ${k}: ${[...r.j.accuracy.reasons, ...(r.v?.claims ?? []), ...(r.v?.problems ?? []), ...(r.j.ats.checked ? r.j.ats.problems : []), ...r.j.format.problems].slice(0, 6).join("; ")}`);
  if (process.env.RESUMECOMPARE_SHOW) for (const [k, rows] of Object.entries(out)) for (const r of rows) if (r.job === process.env.RESUMECOMPARE_SHOW) console.log(`----- ${k}\n${r.text}`);
}

if (process.argv[1]?.endsWith("resumecompare.mjs")) main().catch((e) => { console.error(`resumecompare: ${String(e?.stack ?? e).slice(0, 400)}`); process.exit(1); });
