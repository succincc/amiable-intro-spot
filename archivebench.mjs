// How small a person's archive files can be made, measured: the archive
// files archive.mjs writes (format 2: a header, one JSON line an entry), on
// made-up data shaped like the real thing, compressed each available way.
// Reproducible: a seeded generator, no database, no network, nothing read
// but this repository's own prose (docs/*.md, README.md: the words the
// made-up text is drawn from, two at a time, so it reads with English's
// statistics) and, for a control, the installed packages' README files
// (real English of many authors) when node_modules is there.
//
//   node archivebench.mjs [--rate light|measured|heavy] [--months 1] [--json]
//
// What it makes, a person a month at the rate (applications, alerts a day):
//   - postings as real ones are built: the employer's own paragraph and
//     benefits (the same on every posting of that employer), one of a few
//     equal-opportunity statements the systems share, duties and
//     requirements of the trade (drawn from the trade's own pool, with some
//     sentences of their own), about 7,000 bytes
//   - a base resume a person (about 3,500 bytes) and, for every
//     application, the tailored one: the summary written for the posting,
//     bullets reordered and a few rewritten, skills reordered
//   - mail as the systems send it: a receipt per application from the
//     system's template, rejections for a third, interview invitations for
//     one in twenty, job alerts (ten postings each)
//   - the score's reasoning and the keyword gaps
//   - an uploaded resume PDF (its streams deflated, a font of its own), as
//     the artifacts bucket holds it
// and writes the month's slim file and rows file exactly as archive.mjs
// shapes them (shapeLines2), then measures each codec and each order.
//
// Never real data: every name, employer and place is made up here.
import "./quiet.mjs";
import crypto from "node:crypto";
import fs from "node:fs";
import nodePath from "node:path";
import zlib from "node:zlib";

process.env.ARCHIVE_IMPORT_ONLY = "1";
const ar = await import("./archive.mjs");

const ROOT = nodePath.dirname(new URL(import.meta.url).pathname);
const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const RATE = { light: { apps: 3, alerts: 10 }, measured: { apps: 14, alerts: 18 }, heavy: { apps: 33, alerts: 25 } }[arg("rate", "measured")];
const MONTHS = Number(arg("months", 1));
// --only codecs,packs,dedupe: only those sections (every one by default).
const ONLY = arg("only", null)?.split(",") ?? null;
const want = (name) => !ONLY || ONLY.includes(name);
const RATE_LIGHT = { apps: 3, alerts: 10 };

// ---------------------------------------------------------------------------
// A seeded generator and English-like text.
// ---------------------------------------------------------------------------
export function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Words two at a time from prose: a word's followers as the prose has them. */
export function chain(prose) {
  const words = prose.replace(/`[^`]*`|\[[^\]]*\]\([^)]*\)|[#>*|_~-]{2,}|\|/g, " ").split(/\s+/).filter((w) => /^[A-Za-z][A-Za-z'.,;:()-]*$/.test(w) && w.length < 20);
  const next = new Map();
  for (let i = 0; i + 1 < words.length; i++) {
    const k = words[i].toLowerCase();
    if (!next.has(k)) next.set(k, []);
    next.get(k).push(words[i + 1]);
  }
  return { words, next };
}

export function writer(model, rand) {
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const sentence = (min = 8, max = 22, extra = []) => {
    const n = min + Math.floor(rand() * (max - min));
    let w = pick(model.words);
    const out = [w[0].toUpperCase() + w.slice(1)];
    for (let i = 1; i < n; i++) {
      // A domain word now and then; otherwise the prose's own next word, and
      // a fresh start a tenth of the time so no long passage is copied.
      if (extra.length && rand() < 0.12) w = pick(extra);
      else {
        const f = model.next.get(w.toLowerCase().replace(/[.,;:()]+$/, ""));
        w = f && rand() > 0.1 ? pick(f) : pick(model.words);
      }
      out.push(w.replace(/[.;:]+$/, ""));
    }
    return `${out.join(" ").replace(/[,;:(]+$/, "")}.`;
  };
  const paragraph = (bytes, extra) => {
    let s = "";
    while (s.length < bytes) s += `${s ? " " : ""}${sentence(8, 22, extra)}`;
    return s;
  };
  return { pick, sentence, paragraph };
}

// ---------------------------------------------------------------------------
// The made-up world: trades, employers, systems, people.
// ---------------------------------------------------------------------------
const TRADES = {
  warehouse: ["forklift", "pallet", "inventory", "shipping", "receiving", "RF scanner", "pick and pack", "OSHA", "loading dock", "cycle counts"],
  retail: ["register", "merchandising", "customers", "point of sale", "stocking", "planogram", "returns", "loss prevention", "cash handling", "sales floor"],
  nursing: ["patient care", "charting", "vital signs", "medication", "EMR", "BLS", "telemetry", "care plan", "discharge", "infection control"],
  kitchen: ["food safety", "prep", "line cook", "ServSafe", "sanitation", "menu", "inventory", "plating", "catering", "HACCP"],
  office: ["scheduling", "data entry", "Excel", "calendar", "invoices", "filing", "phones", "Outlook", "records", "reports"],
  driving: ["CDL", "routes", "DOT", "deliveries", "logbook", "pre-trip inspection", "hazmat", "GPS", "manifest", "safety record"],
  maintenance: ["HVAC", "plumbing", "electrical", "work orders", "preventive maintenance", "boilers", "hand tools", "blueprints", "repairs", "lockout tagout"],
  customer: ["call center", "tickets", "CRM", "escalations", "chat support", "billing", "resolution", "Zendesk", "satisfaction", "inbound calls"],
  security: ["patrol", "access control", "CCTV", "incident reports", "guard card", "emergency response", "post orders", "visitor log", "alarm", "de-escalation"],
  teaching: ["lesson plans", "classroom", "curriculum", "IEP", "assessment", "parents", "tutoring", "grading", "literacy", "behavior management"],
};
const ATS = ["workday", "icims", "greenhouse", "lever", "successfactors", "taleo", "adp", "ukg"];

export function world(seed = 1) {
  const rand = prng(seed);
  const prose = ["README.md", "ROADMAP.md", ...fs.readdirSync(nodePath.join(ROOT, "docs")).filter((f) => f.endsWith(".md")).map((f) => `docs/${f}`)]
    .filter((f) => fs.existsSync(nodePath.join(ROOT, f))).map((f) => fs.readFileSync(nodePath.join(ROOT, f), "utf8")).join("\n");
  const w = writer(chain(prose), rand);
  const trades = Object.keys(TRADES);
  const tradePool = Object.fromEntries(trades.map((t) => [t, {
    duties: Array.from({ length: 200 }, () => w.sentence(9, 20, TRADES[t])),
    needs: Array.from({ length: 80 }, () => w.sentence(6, 14, TRADES[t])),
    titles: Array.from({ length: 12 }, (_, i) => `${w.pick(["Senior ", "", "", "Lead ", "Associate ", "Part-Time "])}${t[0].toUpperCase()}${t.slice(1)} ${w.pick(["Associate", "Specialist", "Technician", "Worker", "Coordinator", "Assistant", "Operator"])} ${i + 1}`),
  }]));
  const eeo = Array.from({ length: 5 }, () => w.paragraph(650));
  const employers = Array.from({ length: 400 }, (_, i) => ({
    name: `employer-${String(i).padStart(5, "0")}`,
    ats: ATS[i % ATS.length],
    about: w.paragraph(700 + Math.floor(rand() * 300)),
    benefits: w.paragraph(450 + Math.floor(rand() * 300)),
    eeo: eeo[Math.floor(rand() * eeo.length)],
  }));
  const templates = Object.fromEntries(ATS.map((a) => [a, {
    receipt: w.paragraph(1000),
    rejection: w.paragraph(850),
    alert: w.sentence(10, 16),
  }]));
  return { rand, w, trades, tradePool, employers, templates };
}

export function posting(W, trade, employer, n) {
  const p = W.tradePool[trade];
  // Postings of a trade share some of their sentences (four in ten here);
  // the rest are the employer's own.
  const duties = Array.from({ length: 9 + Math.floor(W.rand() * 6) }, () => (W.rand() < 0.4 ? W.w.pick(p.duties) : W.w.sentence(9, 20, TRADES[trade])));
  const needs = Array.from({ length: 5 + Math.floor(W.rand() * 4) }, () => (W.rand() < 0.4 ? W.w.pick(p.needs) : W.w.sentence(6, 14, TRADES[trade])));
  const title = W.w.pick(p.titles);
  const text = [
    title, `${employer.name} · Town ${n % 50}, ST`, "", "About us", employer.about, "",
    "What you will do", ...duties.map((d) => `- ${d}`), "",
    "What you bring", ...needs.map((d) => `- ${d}`), "",
    "A day in the role", W.w.paragraph(1200 + Math.floor(W.rand() * 1400), TRADES[trade]), "",
    "Benefits", employer.benefits, "", employer.eeo,
  ].join("\n");
  return { title, text, url: `https://jobs.example.test/${employer.ats}/${employer.name}/${n}` };
}

export function person(W, i) {
  const trade = W.trades[i % W.trades.length];
  const roles = Array.from({ length: 4 }, (_, r) => ({
    head: `${W.w.pick(W.tradePool[trade].titles)}, employer-${String(900 + i * 4 + r).padStart(5, "0")}, 20${10 + r * 3} to 20${12 + r * 3}`,
    bullets: Array.from({ length: 5 }, () => W.w.sentence(8, 16, TRADES[trade])),
  }));
  const skills = [...TRADES[trade]];
  const summary = W.w.paragraph(380, TRADES[trade]);
  const base = [`Candidate ${i}`, `Town ${i}, ST · candidate${i}@example.test`, "", "Summary", summary, "", "Experience",
    ...roles.flatMap((r) => [r.head, ...r.bullets.map((b) => `- ${b}`), ""]), "Skills", skills.join(", "), "", "Education", "High School Diploma, Town High School"].join("\n");
  return { i, trade, roles, skills, summary, base, id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}` };
}

/** A resume tailored to a posting: new summary, bullets reordered, a few rewritten, skills reordered. */
export function tailored(W, p, job) {
  const shuffle = (a) => a.map((x) => [W.rand(), x]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  return [`Candidate ${p.i}`, `Town ${p.i}, ST · candidate${p.i}@example.test`, "", "Summary",
    `${W.w.sentence(10, 18, TRADES[p.trade])} Applying for ${job.title} at ${job.employer}. ${W.w.sentence(8, 14, TRADES[p.trade])}`, "", "Experience",
    ...p.roles.flatMap((r) => [r.head, ...shuffle(r.bullets).map((b) => `- ${W.rand() < 0.15 ? W.w.sentence(8, 16, TRADES[p.trade]) : b}`), ""]),
    "Skills", shuffle(p.skills).join(", "), "", "Education", "High School Diploma, Town High School"].join("\n");
}

const uuid = (rand) => {
  const h = Array.from({ length: 32 }, () => "0123456789abcdef"[Math.floor(rand() * 16)]).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20)}`;
};
const iso = (ms) => new Date(ms).toISOString().replace("Z", "+00:00");

/**
 * One person's month as archive.mjs would file it: the slim entries (the
 * big text moved, as archive_rows2 gives them) and the rows entries (each
 * row as to_jsonb gives it, its text already moved by slim). Postings are
 * drawn from a shared list, so people of one trade apply to the same ones
 * as often as `share` says.
 */
export function month(W, p, { apps, alerts, start = Date.UTC(2025, 2, 1), days = 30, shared = null, share = 0 }) {
  const rand = W.rand;
  const slim = { jobs: [], emails: [] };
  const rows = { jobs: [], emails: [], job_events: [], assessments: [], outreach: [], runs: [] };
  let ev = 1000 * (p.i + 1);
  const used = new Set();
  for (let d = 0; d < days; d++) {
    for (let k = 0; k < apps; k++) {
      const at = start + d * 86400000 + k * 600000;
      const employer = W.w.pick(W.employers);
      // A shared posting is one another person of the trade may also apply to; each person applies to it once.
      let post = null;
      if (shared && rand() < share) {
        const k = shared[p.trade].findIndex((x) => !used.has(x.url));
        if (k >= 0) post = shared[p.trade].splice(k, 1)[0];
      }
      post ??= { ...posting(W, p.trade, employer, Math.floor(rand() * 1e9)), employer };
      used.add(post.url);
      const id = uuid(rand);
      const job = { title: post.title, employer: post.employer.name };
      const tr = tailored(W, p, job);
      const gaps = Array.from({ length: 2 + Math.floor(rand() * 3) }, () => W.w.pick(TRADES[p.trade]));
      slim.jobs.push({ v: String(800000 + slim.jobs.length), id, k: { url: post.url, title: post.title, company: post.employer.name, status: "applied", applied_at: iso(at) },
        f: { description: post.text, tailored_resume: tr, score_reason: `${W.w.sentence(12, 24, TRADES[p.trade])} ${W.w.sentence(10, 20)}`, ats_gaps: gaps } });
      rows.jobs.push({ v: String(900000 + rows.jobs.length), r: {
        id, url: post.url, apply_url: `${post.url}/apply`, title: post.title, company: post.employer.name, location: `Town ${Math.floor(rand() * 50)}, ST`, remote: false,
        salary_text: rand() < 0.4 ? `$${15 + Math.floor(rand() * 10)}.00 - $${25 + Math.floor(rand() * 10)}.00 an hour` : null, salary_min: null, salary_max: null,
        description: null, source: post.employer.ats, ats: post.employer.ats, score: 60 + Math.floor(rand() * 40), score_reason: null, scored_at: iso(at - 7200000),
        tailored_resume: null, tailored_at: iso(at - 3600000), status: rand() < 0.3 ? "rejected" : "applied", skip_reason: null, help_reason: null, applied_at: iso(at),
        confirmed_at: iso(at + 3600000), confirm_state: "confirmed", attempts: 1, last_error: null, posted_at: iso(at - 5 * 86400000), found_at: iso(at - 86400000),
        updated_at: iso(at + 3600000), lat: 40 + rand(), lon: -74 - rand(), distance_miles: Math.floor(rand() * 30), phone: null, call_state: null, call_note: null,
        call_at: null, call_ref: null, user_id: p.id, apply_mode: "cloud", ats_match: 50 + Math.floor(rand() * 50), ats_gaps: null, submit_confidence: "confirmed",
        employment_type: ["FULL_TIME"], submitted_at: iso(at - 60000), archive_ref: 1 } });
      const t = W.templates[post.employer.ats];
      const mail = (kind, category, body, when) => {
        const mid = uuid(rand);
        slim.emails.push({ v: String(700000 + slim.emails.length), id: mid, k: { message_id: `<${uuid(rand)}@mail.example.test>`, subject: `${kind}: ${post.title}`, received_at: iso(when), job_id: id }, f: { body } });
        rows.emails.push({ v: String(600000 + rows.emails.length), r: {
          id: mid, message_id: `<${uuid(rand)}@mail.example.test>`, from_addr: `no-reply@${post.employer.ats}.example.test`, subject: `${kind}: ${post.title}`,
          snippet: body.slice(0, 180), body: null, received_at: iso(when), category, job_id: id, is_read: true, created_at: iso(when + 60000), thread_id: uuid(rand).slice(0, 16),
          to_addr: `candidate${p.i}@example.test`, direction: "in", confidence: "high", classify_why: "template", reply_draft: null, reply_state: null, replied_at: null,
          reply_error: null, notified_at: null, moment: null, user_id: p.id, kind, archive_ref: 1 } });
      };
      mail("acknowledgement", "confirmation", `Dear Candidate ${p.i},\n\nThank you for applying for ${post.title} at ${post.employer.name}.\n\n${t.receipt}`, at + 3600000);
      if (rand() < 0.3) mail("rejection", "rejection", `Dear Candidate ${p.i},\n\nThank you for your interest in ${post.title}.\n\n${t.rejection}`, at + 14 * 86400000);
      if (rand() < 0.05) mail("interview_invitation", "interview", `Hello Candidate ${p.i},\n\n${W.w.paragraph(500)}`, at + 7 * 86400000);
      for (const kind of ["qualified", "applied", ...(rand() < 0.3 ? ["rejected"] : [])]) rows.job_events.push({ v: String(500000 + ev), r: { id: ev++, user_id: p.id, job_id: id, kind, at: iso(at) } });
    }
    for (let k = 0; k < alerts; k++) {
      const at = start + d * 86400000 + k * 900000;
      const body = [W.templates[W.w.pick(ATS)].alert, ...Array.from({ length: 10 }, () => {
        const e = W.w.pick(W.employers);
        return `${W.w.pick(W.tradePool[p.trade].titles)} · ${e.name} · Town ${Math.floor(rand() * 50)}, ST · https://jobs.example.test/${e.ats}/${e.name}/${Math.floor(rand() * 1e9)}`;
      })].join("\n");
      const mid = uuid(rand);
      slim.emails.push({ v: String(400000 + slim.emails.length), id: mid, k: { message_id: `<${uuid(rand)}@alerts.example.test>`, subject: "New jobs for you", received_at: iso(at), job_id: null }, f: { body } });
      rows.emails.push({ v: String(300000 + rows.emails.length), r: {
        id: mid, message_id: `<${uuid(rand)}@alerts.example.test>`, from_addr: "alerts@board.example.test", subject: "New jobs for you", snippet: body.slice(0, 180), body: null,
        received_at: iso(at), category: "other", job_id: null, is_read: false, created_at: iso(at + 60000), thread_id: uuid(rand).slice(0, 16), to_addr: `candidate${p.i}@example.test`,
        direction: "in", confidence: "low", classify_why: "alert", reply_draft: null, reply_state: null, replied_at: null, reply_error: null, notified_at: null, moment: null,
        user_id: p.id, kind: "other", archive_ref: 1 } });
    }
  }
  // The database gives each table in key order.
  for (const t of Object.keys(slim)) slim[t].sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const t of Object.keys(rows)) rows[t].sort((a, b) => (String(a.r.id) < String(b.r.id) ? -1 : 1));
  return { slim, rows };
}

/** A resume PDF as people upload them: deflated page streams and an embedded font (high entropy, as compressed fonts are). */
export function resumePdf(W, p) {
  const content = zlib.deflateSync(Buffer.from(p.base.split("\n").map((l, i) => `BT /F1 10 Tf 50 ${780 - i * 12} Td (${l.replace(/[()\\]/g, "")}) Tj ET`).join("\n")));
  const font = crypto.createHash("sha256").update(`font${p.i}`).digest();
  const fontBytes = Buffer.concat(Array.from({ length: 1400 }, (_, k) => crypto.createHash("sha256").update(font).update(String(k)).digest()));
  const parts = [Buffer.from("%PDF-1.7\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n"),
    Buffer.from(`4 0 obj << /Length ${content.length} /Filter /FlateDecode >> stream\n`), content, Buffer.from("\nendstream endobj\n"),
    Buffer.from(`5 0 obj << /Type /Font /Subtype /TrueType /FontFile2 6 0 R >> endobj\n6 0 obj << /Length ${fontBytes.length} /Filter /FlateDecode >> stream\n`), fontBytes,
    Buffer.from("\nendstream endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n")];
  return Buffer.concat(parts);
}

// ---------------------------------------------------------------------------
// Codecs.
// ---------------------------------------------------------------------------
const B = zlib.constants;
export const CODECS = {
  "gzip -9 (now)": (b) => zlib.gzipSync(b, { level: 9 }),
  "brotli q9, 16 MB window": (b) => zlib.brotliCompressSync(b, { params: { [B.BROTLI_PARAM_QUALITY]: 9, [B.BROTLI_PARAM_LGWIN]: 24, [B.BROTLI_PARAM_SIZE_HINT]: b.length, [B.BROTLI_PARAM_MODE]: B.BROTLI_MODE_TEXT } }),
  "brotli q10, 16 MB window (archive.mjs)": (b) => ar.CODECS.br.compress(b),
  "brotli q11, 16 MB window": (b) => zlib.brotliCompressSync(b, { params: { [B.BROTLI_PARAM_QUALITY]: 11, [B.BROTLI_PARAM_LGWIN]: 24, [B.BROTLI_PARAM_SIZE_HINT]: b.length, [B.BROTLI_PARAM_MODE]: B.BROTLI_MODE_TEXT } }),
};
if (typeof zlib.zstdCompressSync === "function") {
  CODECS["zstd 19, long window"] = (b) => zlib.zstdCompressSync(b, { params: { [B.ZSTD_c_compressionLevel]: 19, [B.ZSTD_c_enableLongDistanceMatching]: 1, [B.ZSTD_c_windowLog]: 27 } });
}

const fileText = (lines) => Buffer.from(`${lines.join("\n")}\n`, "utf8");

/** Each codec on a buffer: bytes, ratio, milliseconds to compress and to read back. */
export function measure(buf) {
  const out = {};
  for (const [name, fn] of Object.entries(CODECS)) {
    const t0 = performance.now();
    const c = fn(buf);
    const t1 = performance.now();
    const back = name.startsWith("gzip") ? zlib.gunzipSync(c) : name.startsWith("brotli") ? zlib.brotliDecompressSync(c) : zlib.zstdDecompressSync(c);
    const t2 = performance.now();
    if (!back.equals(buf)) throw new Error(`${name} did not read back whole`);
    out[name] = { bytes: c.length, ratio: buf.length / c.length, ms: Math.round(t1 - t0), read_ms: Math.round(t2 - t1) };
  }
  return out;
}

async function main() {
  const W = world(1);
  const people = Array.from({ length: 10 }, (_, i) => person(W, i));
  const report = { rate: RATE, months: MONTHS, node: process.version, codecs: Object.keys(CODECS), sets: {} };
  // Months of three people of different trades, as archive.mjs files them.
  if (want("codecs")) {
  const slimLines = [];
  const rowLines = [];
  const byEmployer = [];
  for (const p of people.slice(0, 3)) for (let m = 0; m < MONTHS; m++) {
    const mo = month(W, p, { ...RATE, start: Date.UTC(2025, m, 1) });
    const s = fileText(ar.shapeLines2("slim", `2025-${String(m + 1).padStart(2, "0")}`, 1, mo.slim));
    const r = fileText(ar.shapeLines2("rows", `2025-${String(m + 1).padStart(2, "0")}`, 1, mo.rows));
    slimLines.push(s);
    rowLines.push(r);
    // The same entries, ordered by employer then date (the digest does not depend on the order).
    const sorted = { jobs: [...mo.slim.jobs].sort((a, b) => a.k.company.localeCompare(b.k.company) || a.k.applied_at.localeCompare(b.k.applied_at)), emails: [...mo.slim.emails].sort((a, b) => String(a.k.subject).localeCompare(String(b.k.subject))) };
    byEmployer.push(fileText(ar.shapeLines2("slim", `2025-${String(m + 1).padStart(2, "0")}`, 1, sorted)));
  }
  const sum = (bufs) => {
    const each = bufs.map(measure);
    const out = { raw_bytes: bufs.reduce((a, b) => a + b.length, 0) };
    for (const c of Object.keys(CODECS)) out[c] = { bytes: each.reduce((a, e) => a + e[c].bytes, 0), ms: each.reduce((a, e) => a + e[c].ms, 0), read_ms: each.reduce((a, e) => a + e[c].read_ms, 0) };
    for (const c of Object.keys(CODECS)) out[c].ratio = out.raw_bytes / out[c].bytes;
    return out;
  };
  report.sets["slim files (key order, as written)"] = sum(slimLines);
  report.sets["slim files (by employer)"] = sum(byEmployer);
  report.sets["rows files"] = sum(rowLines);
  // Single texts, the shapes a file is made of.
  const one = month(W, people[0], { apps: 1, alerts: 1, days: 1 });
  report.sets["one job description"] = sum([Buffer.from(one.slim.jobs[0].f.description)]);
  report.sets["one tailored resume"] = sum([Buffer.from(one.slim.jobs[0].f.tailored_resume)]);
  report.sets["one receipt mail"] = sum([Buffer.from(one.slim.emails[0].f.body)]);
  report.sets["resume PDF (uploaded)"] = sum([resumePdf(W, people[0])]);
  // Control: real English of many authors (the installed packages' README files).
  const nm = nodePath.join(ROOT, "node_modules");
  if (fs.existsSync(nm)) {
    const texts = [];
    for (const d of fs.readdirSync(nm).sort()) {
      const f = nodePath.join(nm, d, "README.md");
      if (fs.existsSync(f)) texts.push(fs.readFileSync(f));
      if (texts.reduce((a, b) => a + b.length, 0) > 1_500_000) break;
    }
    if (texts.length) report.sets["control: real English (package READMEs)"] = sum([Buffer.concat(texts)]);
  }
  }
  // Each section its own seeded world, so each reads the same whichever are run.
  if (want("packs")) report.shared_descriptions = await sharedPacks(world(2));
  if (want("dedupe")) {
    const W3 = world(3);
    report.dedupe = dedupe(W3, person(W3, 0));
  }
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(report, null, 1));
    return;
  }
  const names = Object.keys(CODECS);
  if (want("codecs")) {
    console.log(`archive files, a person a month at ${RATE.apps} applications and ${RATE.alerts} alerts a day (${MONTHS} month${MONTHS > 1 ? "s" : ""} of 3 people); ${process.version}`);
    console.log(`| set | raw | ${names.join(" | ")} |`);
    console.log(`|---|---|${names.map(() => "---").join("|")}|`);
    for (const [set, v] of Object.entries(report.sets)) {
      console.log(`| ${set} | ${(v.raw_bytes / 1024).toFixed(0)} KB | ${names.map((c) => `${(v[c].bytes / 1024).toFixed(v[c].bytes < 10240 ? 1 : 0)} KB (${v[c].ratio.toFixed(2)}x, ${v[c].ms} ms)`).join(" | ")} |`);
    }
  }
  const kb = (b) => `${(b / 1024).toFixed(0)} KB`;
  const less = (b, of) => `${((1 - b / of) * 100).toFixed(1)}%`;
  if (report.shared_descriptions) {
    console.log("shared descriptions, nine people (three of each of three trades), a month at the light rate, slim files in brotli q10:");
    console.log("| sharing | applications to a posting another person also applied to | per-person files (now) | encrypted packs (built) | one plaintext pool, owner-only (not built) | plaintext pool of the shared ones, members-readable (not built) |");
    console.log("|---|---|---|---|---|---|");
    for (const [k, v] of Object.entries(report.shared_descriptions)) {
      console.log(`| ${k} | ${(v.held_shared * 100).toFixed(0)}% | ${kb(v.own)} | ${kb(v.built)} (${less(v.built, v.own)} less; ${v.entries} entries in ${v.packs} packs) | ${kb(v.pool_all)} (${less(v.pool_all, v.own)} less) | ${kb(v.pool_shared)} (${less(v.pool_shared, v.own)} less) |`);
    }
  }
  if (report.dedupe) {
    console.log(`identical blobs within a person's files, a person-month at ${RATE.apps} applications and ${RATE.alerts} alerts a day, brotli q10:`);
    console.log("| case | exact duplicates | as written | duplicates as SHA-256 references | saved |");
    console.log("|---|---|---|---|---|");
    for (const [k, v] of Object.entries(report.dedupe)) console.log(`| ${k} | ${v.duplicates} | ${kb(v.as_written)} | ${kb(v.deduped)} | ${less(v.deduped, v.as_written)} |`);
  }
}

const BR = (b) => ar.CODECS.br.compress(b);
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

/**
 * Shared description packs, measured with archive.mjs's own steps
 * (packTexts, withRefs, packLines, shapeLines3): nine people, three of each
 * of three trades; a share of each person's applications go to postings the
 * other people of their trade (one metro: both others; three metros: one
 * other) also apply to. People are archived one after another, as the
 * weekly run does, each finding the entries recorded before it. Against:
 * each person's files as now, and two pools not built (one plaintext pack
 * of every description, readable only by the owner, so a person's own
 * retrieval would lack them; one of the shared ones, readable by every
 * member, which would say what others applied to).
 */
export async function sharedPacks(W) {
  const out = {};
  const secret = crypto.createHash("sha256").update("archivebench secret").digest("base64");
  for (const [label, share, holders] of [["one metro (77%; three apply to each shared posting)", 0.77, 3], ["three metros (32%; two apply)", 0.32, 2]]) {
    const crowd = [0, 1, 2, 10, 11, 12, 20, 21, 22].map((i) => person(W, i));
    const N = RATE_LIGHT.apps * 30;
    const pools = {};
    for (const t of new Set(crowd.map((p) => p.trade))) {
      pools[t] = Array.from({ length: Math.ceil((share * N * 3) / holders) + 10 }, (_, n) => {
        const e = W.employers[(n * 7 + t.length) % W.employers.length];
        return { ...posting(W, t, e, 5_000_000 + n), employer: e, holders: new Set(Array.from({ length: holders }, (_, h) => (n + h) % 3)) };
      });
    }
    const slot = new Map();
    const months = crowd.map((p) => {
      const j = slot.get(p.trade) ?? 0;
      slot.set(p.trade, j + 1);
      return { p, mo: month(W, p, { ...RATE_LIGHT, shared: { [p.trade]: pools[p.trade].filter((x) => x.holders.has(j)) }, share }) };
    });
    const urlsOf = months.map(({ mo }) => new Set(mo.slim.jobs.map((x) => x.k.url)));
    const heldBy = (url, i) => urlsOf.some((s, k) => k !== i && s.has(url));
    const apps = months.reduce((a, { mo }) => a + mo.slim.jobs.length, 0);
    const heldShared = months.reduce((a, { mo }, i) => a + mo.slim.jobs.filter((x) => heldBy(x.k.url, i)).length, 0);
    const r = { apps, held_shared: heldShared / apps, own: 0, built: 0, entries: 0, packs: 0, pool_all: 0, pool_shared: 0 };
    const recorded = new Map();
    const every = new Map();
    const sharedOnes = new Map();
    let refsAll = 0;
    let refsShared = 0;
    for (const [i, { p, mo }] of months.entries()) {
      r.own += BR(fileText(ar.shapeLines2("slim", "2025-03", 1, mo.slim))).length;
      // archive.mjs's own choice, the database's answers made from the crowd.
      const rpc = async (name, body) => {
        if (name === "archive_pack_lookup") return Object.fromEntries(body.p_entries.filter((e) => recorded.has(e)).map((e) => [e, recorded.get(e)]));
        if (name === "archive_pack_shared") return Object.fromEntries(body.p_urls.map((u) => [u, urlsOf.filter((x, k) => k !== i && x.has(u)).length]).filter(([, n]) => n > 0));
        throw new Error(name);
      };
      const pt = await ar.packTexts({ rpc, user: p.id, entries: mo.slim, secret });
      let newSha = null;
      if (pt.newEntries.size) {
        const pw = ar.pack(ar.packLines(pt.newEntries), "br");
        newSha = pw.sha256;
        for (const e of pt.newEntries.keys()) recorded.set(e, newSha);
        r.built += pw.bytes;
        r.entries += pt.newEntries.size;
        r.packs++;
      }
      const wr = ar.withRefs(mo.slim, pt.chosen ?? [], pt.found ?? {}, newSha);
      r.built += BR(fileText(wr.packs.length ? ar.shapeLines3("slim", "2025-03", 1, wr.entries, wr.packs) : ar.shapeLines2("slim", "2025-03", 1, wr.entries))).length;
      // The pools not built: a reference by hash in place of the text.
      const byHash = (pick) => ({ ...mo.slim, jobs: mo.slim.jobs.map((x) => {
        if (!pick(x)) return x;
        const { description, ...rest } = x.f;
        return { ...x, f: rest, p: { "f.description": { h: sha(description) } } };
      }) });
      for (const x of mo.slim.jobs) {
        every.set(sha(x.f.description), x.f.description);
        if (heldBy(x.k.url, i)) sharedOnes.set(sha(x.f.description), x.f.description);
      }
      refsAll += BR(fileText(ar.shapeLines2("slim", "2025-03", 1, byHash(() => true)))).length;
      refsShared += BR(fileText(ar.shapeLines2("slim", "2025-03", 1, byHash((x) => heldBy(x.k.url, i))))).length;
    }
    r.pool_all = refsAll + BR(Buffer.from([...every.values()].join("\n"))).length;
    r.pool_shared = refsShared + BR(Buffer.from([...sharedOnes.values()].join("\n"))).length;
    out[label] = r;
  }
  return out;
}

/**
 * Identical blobs in one person's files, and what keying them by SHA-256
 * would save over brotli with a 16 MB window (which already finds a repeat
 * anywhere in the same file). Cases: the month as made (tailored resumes are
 * each written for their posting: no two alike); three in ten applications
 * sent with a resume identical to one already sent that month; two in ten
 * mails a reply quoting the mail before it whole; and the same resumes again
 * in the next month's file, where one file cannot see the other.
 */
export function dedupe(W, p) {
  const out = {};
  const mo = month(W, p, { ...RATE });
  const as = (slim) => BR(fileText(ar.shapeLines2("slim", "2025-03", 1, slim))).length;
  /** Every f field seen before in these entries (by SHA-256) replaced by a reference. */
  const keyed = (lists, seen = new Map()) => {
    let dups = 0;
    const res = lists.map((slim) => Object.fromEntries(Object.entries(slim).map(([t, list]) => [t, list.map((en) => {
      const f = { ...en.f };
      const p2 = {};
      for (const [k, v] of Object.entries(en.f ?? {})) {
        if (typeof v !== "string" || v.length < 256) continue;
        const h = sha(v);
        if (seen.has(h)) {
          delete f[k];
          p2[`f.${k}`] = { h };
          dups++;
        } else seen.set(h, true);
      }
      return Object.keys(p2).length ? { ...en, f, p: p2 } : en;
    })])));
    return { res, dups };
  };
  const plain = keyed([mo.slim]);
  out["the month as made"] = { duplicates: plain.dups, as_written: as(mo.slim), deduped: as(plain.res[0]) };
  // Three in ten resumes the same as one sent before in the month.
  const rep = structuredClone(mo.slim);
  for (let i = 1; i < rep.jobs.length; i++) if (W.rand() < 0.3) rep.jobs[i].f.tailored_resume = rep.jobs[Math.floor(W.rand() * i)].f.tailored_resume;
  // Two in ten mails a reply quoting the one before whole.
  for (let i = 1; i < rep.emails.length; i++) if (W.rand() < 0.2) rep.emails[i].f.body = `${W.w.sentence(8, 16)}\n\nOn an earlier day, someone wrote:\n${rep.emails[i - 1].f.body.split("\n").map((l) => `> ${l}`).join("\n")}`;
  const r1 = keyed([rep]);
  out["3 in 10 resumes repeated, 2 in 10 mails quoting the last (one file)"] = { duplicates: r1.dups, as_written: as(rep), deduped: as(r1.res[0]) };
  // The next month: half its resumes the same as this month's.
  const next = month(W, p, { ...RATE, start: Date.UTC(2025, 3, 1) }).slim;
  for (const j of next.jobs) if (W.rand() < 0.5) j.f.tailored_resume = W.w.pick(rep.jobs).f.tailored_resume;
  const two = keyed([rep, next]);
  out["the next month's file, half its resumes the same as this month's (two files)"] = { duplicates: two.dups - r1.dups, as_written: as(rep) + as(next), deduped: as(two.res[0]) + as(two.res[1]) };
  return out;
}

if (process.env.ARCHIVEBENCH_IMPORT_ONLY !== "1") await main();
