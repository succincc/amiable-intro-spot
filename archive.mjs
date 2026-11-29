// History out of the database as it fills, nothing lost (migrations
// 20261129070000_archive.sql and 20261129100000_adaptive_archive.sql;
// docs/STORAGE.md, "Adaptive archival").
//
//   MODE=report    (the default) the same as adaptive, a report: the
//                  policy (how full the database is, and so how soon each
//                  tier moves), and for each person what would move;
//                  changes nothing
//   MODE=adaptive  a report unless ARCHIVE_APPLY=1. Applied: the shared
//                  descriptions no whole posting refers to let go; then for
//                  each person, oldest first, each month the policy says is
//                  due written to the person's own private folder as gzip
//                  JSONL, read back and checked (size, SHA-256, every row's
//                  key and version), recorded, and only then acted on:
//                  slim (the row stays, its big text goes to the file) or
//                  rows (the row goes, its fingerprint and, if sent, a stub
//                  stay so nothing is applied to twice). Anything not
//                  verified stops that person. No new file once the store
//                  is nine tenths full.
//   MODE=archive   adaptive, applied (the earlier mode's name)
//   MODE=retrieve  a person's archive files read back for them (their own
//                  sign-in, or the owner's with AP_ACT_AS naming them),
//                  each checked against its recorded hash and written to
//                  OUT (a directory on this computer). Never on a runner:
//                  the contents are the person's own.
//
// Signs in as the owner, as storage.mjs does, and goes through the people
// as forusers.mjs does; people are counted, never named. Counts and sizes
// only are printed: an archive's contents go only to the person's own path
// in the private store.
import "./quiet.mjs";
import crypto from "node:crypto";
import fs from "node:fs";
import nodePath from "node:path";
import zlib from "node:zlib";
import { policyFor } from "./growth.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const MODE = String(process.env.MODE || "report");

/** The tables a year is archived from, in the order they are written. */
export const TABLES = ["jobs", "emails", "job_events", "assessments", "outreach", "runs"];
export const FORMAT = 1;
/** Adaptive archival's files: each row with its version (migration 20261129100000). */
export const FORMAT2 = 2;
/** One file's ceiling on the free plan (Supabase: 50 MB a file). */
export const MAX_FILE_BYTES = Number(process.env.ARCHIVE_MAX_MB || 50) * 1024 * 1024;
/** The free plan's file store, shared with resumes; kept a tenth clear. */
export const STORE_BYTES = Number(process.env.ARCHIVE_STORE_MB || 1024) * 1024 * 1024;

const mb = (b) => `${(Number(b) / 1024 / 1024).toFixed(1)} MB`;

/** As archive_period_state(): a calendar year (UTC) is due three years after it ends, early one year after. */
export function periodState(period, now = new Date()) {
  if (!/^\d{4}$/.test(String(period))) return "not yet";
  const end = Date.UTC(Number(period) + 1, 0, 1);
  const back = (years) => {
    const d = new Date(now);
    d.setUTCFullYear(d.getUTCFullYear() - years);
    return d.getTime();
  };
  if (end <= back(3)) return "due";
  if (end <= back(1)) return "early";
  return "not yet";
}

/**
 * What to do with each year the report lists: export it (due, or early when
 * asked), finish a removal already started, or nothing. A year already
 * removed, holding nothing, or not yet past is left.
 */
export function plan(periods, { early = false, now = new Date() } = {}) {
  const out = [];
  for (const p of periods ?? []) {
    const state = periodState(p.period, now);
    const rows = Object.values(p.rows ?? {}).reduce((a, n) => a + (Number(n) || 0), 0);
    if (p.ledger === "removed") continue;
    if (p.ledger === "removing") out.push({ period: p.period, action: "resume" });
    else if (rows > 0 && (state === "due" || (state === "early" && early))) out.push({ period: p.period, action: "export", rows, bytes: Number(p.bytes) || 0 });
  }
  return out;
}

/** The database's key order: uuids as lowercase text (byte order), event ids by number. */
export function sortKeys(table, ids) {
  const keys = ids.map((x) => String(x).toLowerCase());
  if (table === "job_events") return keys.sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0));
  return keys.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** As archive_digest(): each table's count and the MD5 of its keys in key order, joined by commas. */
export function digestOf(rowsByTable) {
  const out = {};
  for (const t of TABLES) {
    const keys = sortKeys(t, (rowsByTable[t] ?? []).map((r) => r.id));
    out[t] = { rows: keys.length, md5: crypto.createHash("md5").update(keys.join(",")).digest("hex") };
  }
  return out;
}

export const sha256Hex = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

export function archivePath(user, period) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(String(user)) || !/^\d{4}$/.test(String(period))) throw new Error("not an archive path");
  return `${user}/${period}.jsonl.gz`;
}

/**
 * The file's lines: a header saying what it is and how many rows of each
 * table follow, then one line a row, {"t": table, "r": row}, the row as the
 * database gave it.
 */
export function shapeLines(period, rowsByTable, madeAt = new Date().toISOString()) {
  const rows = Object.fromEntries(TABLES.map((t) => [t, (rowsByTable[t] ?? []).length]));
  const lines = [JSON.stringify({ archive: "applynow history", format: FORMAT, period: String(period), made_at: madeAt, rows })];
  for (const t of TABLES) for (const r of rowsByTable[t] ?? []) lines.push(JSON.stringify({ t, r }));
  return lines;
}

/**
 * How a file is compressed (migration 20261129120000 adds brotli). gzip:
 * every tool opens it, but it sees only the last 32 KB, so a month's
 * near-identical tailored resumes and one employer's repeated paragraphs
 * are each stored again. brotli with a 16 MB window sees the whole month;
 * quality 10, not 11: 11 is a few percent smaller and three times slower
 * (archivebench.mjs measures each). Either way the hash recorded is of the
 * text inside.
 */
export const CODECS = {
  gzip: { ext: "gz", type: "application/gzip", compress: (raw) => zlib.gzipSync(raw, { level: 9 }) },
  br: {
    ext: "br",
    type: "application/octet-stream",
    compress: (raw) => zlib.brotliCompressSync(raw, {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: 10,
        [zlib.constants.BROTLI_PARAM_LGWIN]: 24,
        [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length,
      },
    }),
  },
};

/** Lines compressed; the hash is of the text inside, which a reader can check whatever compressed it. */
export function pack(lines, codec = "gzip") {
  if (!CODECS[codec]) throw new Error("not an archive codec");
  const raw = Buffer.from(`${lines.join("\n")}\n`, "utf8");
  const gz = CODECS[codec].compress(raw);
  return { gz, codec, sha256: sha256Hex(raw), rawBytes: raw.length, bytes: gz.length };
}

/** A stored file's text: gzip by its first two bytes, otherwise brotli. Throws on anything else. */
export function decompress(buf) {
  const b = Buffer.from(buf);
  if (b[0] === 0x1f && b[1] === 0x8b) return zlib.gunzipSync(b);
  try {
    return zlib.brotliDecompressSync(b);
  } catch {
    throw new Error("not an archive file");
  }
}

/** A file back to its rows, with the hash of its text. Throws on anything that is not one of these files. */
export function unpack(gz) {
  const raw = decompress(gz);
  const text = raw.toString("utf8");
  const lines = text.split("\n").filter((l) => l.length);
  const header = JSON.parse(lines[0] ?? "null");
  if (!header || header.archive !== "applynow history" || (header.format !== FORMAT && header.format !== FORMAT2)) throw new Error("not an archive file");
  const tables = Object.fromEntries(TABLES.map((t) => [t, []]));
  for (const l of lines.slice(1)) {
    const { t, ...rest } = JSON.parse(l);
    if (!tables[t]) throw new Error("an unknown table in the file");
    // Format 1: the row. Format 2: the row's version with the row (rows) or with the text moved (slim).
    tables[t].push(header.format === FORMAT ? rest.r : rest);
  }
  for (const t of TABLES) if (tables[t].length !== Number(header.rows?.[t] ?? 0)) throw new Error("the file is not whole");
  return { header, tables, raw, sha256: sha256Hex(raw), rawBytes: raw.length };
}

/** A written file and what was read back are the same file. */
export function sameFile(written, back, digest) {
  const why = [];
  if (back.bytes !== written.bytes) why.push("size");
  if (back.sha256 !== written.sha256) why.push("hash");
  if (JSON.stringify(digestOf(back.tables)) !== JSON.stringify(digest)) why.push("rows");
  return why;
}

/** Every row of one table of a person's year, a page at a time. */
export async function readTable(rpc, user, period, table, pageSize = 500) {
  const out = [];
  let after = null;
  for (let i = 0; i < 100000; i++) {
    const page = await rpc("archive_rows", { p_user: user, p_period: period, p_table: table, p_after: after, p_limit: pageSize });
    if (!Array.isArray(page) || !page.length) break;
    out.push(...page);
    after = String(page[page.length - 1].id);
    if (page.length < pageSize) break;
  }
  return out;
}

/** Remove a recorded year's rows in batches until none is left. */
export async function removeAll(rpc, user, period, maxRows = 2000) {
  const total = Object.fromEntries([...TABLES, "fingerprints", "texts"].map((t) => [t, 0]));
  for (let i = 0; i < 1000; i++) {
    const r = await rpc("archive_remove", { p_user: user, p_period: period, max_rows: maxRows });
    for (const k of Object.keys(total)) total[k] += Number(r?.[k]) || 0;
    if (r?.state === "removed") return { ...total, state: "removed" };
  }
  return { ...total, state: "removing" };
}

/**
 * One person's year, out of the database: read, written, read back and
 * compared, recorded, removed. Nothing is recorded unless the file read back
 * is the file written and holds exactly the rows read; nothing is removed
 * unless it was recorded (and the database checks both again).
 *
 * storage: { put(path, buffer), get(path) -> buffer }
 */
export async function archivePeriod({ rpc, storage, user, period, early = false, pageSize = 500, maxRows = 2000, room = Infinity }) {
  const rowsByTable = {};
  for (const t of TABLES) rowsByTable[t] = await readTable(rpc, user, period, t, pageSize);
  const digest = digestOf(rowsByTable);
  const written = pack(shapeLines(period, rowsByTable));
  if (written.bytes > MAX_FILE_BYTES) return { period, state: "too large", bytes: written.bytes };
  if (written.bytes > room) return { period, state: "no room", bytes: written.bytes };
  const path = archivePath(user, period);
  await storage.put(path, written.gz);
  const gz = await storage.get(path);
  let back;
  try {
    back = { ...unpack(gz), bytes: gz.length };
  } catch (e) {
    return { period, state: "not verified", why: [String(e?.message ?? e)] };
  }
  const why = sameFile(written, back, digest);
  if (why.length) return { period, state: "not verified", why };
  await rpc("archive_record", {
    p_user: user, p_period: period, p_digest: digest, p_bytes: written.bytes, p_raw_bytes: written.rawBytes,
    p_sha256: written.sha256, p_path: path, p_early: Boolean(early),
  });
  const removed = await removeAll(rpc, user, period, maxRows);
  return { period, state: removed.state, bytes: written.bytes, rawBytes: written.rawBytes, rows: Object.fromEntries(TABLES.map((t) => [t, digest[t].rows])), removed };
}

/** A person's archived year, read back and checked against its ledger row. */
export async function retrieve(storage, ledgerRow) {
  const gz = await storage.get(ledgerRow.path);
  const back = unpack(gz);
  if (back.sha256 !== ledgerRow.sha256) throw new Error("the file is not the one recorded");
  return back;
}

// ---------------------------------------------------------------------------
// Adaptive archival (migration 20261129100000; docs/STORAGE.md, "Adaptive
// archival"): how full the database is sets how soon a record is slimmed
// (its big text to a file, the row kept) or archived (the row to a file, a
// fingerprint and a stub kept), by how much the record matters.
// ---------------------------------------------------------------------------

// The policy's levels and ages live in growth.mjs (no side effects), so the
// projection and this program read the same ones.
export { LEVELS, LIMIT_BYTES, policyFor, TARGET_BYTES } from "./growth.mjs";

/** The tables a slim file holds text of. */
export const SLIM_TABLES = ["jobs", "emails"];

/** A file entry's key: the row's (rows) or the entry's own (slim). */
export const entryKey = (e) => String(e?.r?.id ?? e?.id);

/** As archive_digest2(): each table's count and the MD5 of "key:version" in key order, joined by commas. */
export function digest2(entriesByTable) {
  const out = {};
  for (const t of TABLES) {
    const byKey = new Map((entriesByTable[t] ?? []).map((e) => [entryKey(e).toLowerCase(), String(e.v)]));
    const keys = sortKeys(t, [...byKey.keys()]);
    out[t] = { rows: keys.length, md5: crypto.createHash("md5").update(keys.map((k) => `${k}:${byKey.get(k)}`).join(",")).digest("hex") };
  }
  return out;
}

/** As archive_object_path(): <user>/<period>[.slim][.p<part>].jsonl.gz (or .jsonl.br). */
export function objectPath(user, kind, period, part = 1, codec = "gzip") {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(String(user))
      || !/^\d{4}(-(0[1-9]|1[0-2]))?$/.test(String(period)) || !["rows", "slim"].includes(kind) || !CODECS[codec]
      || !Number.isInteger(Number(part)) || Number(part) < 1 || Number(part) > 9999) throw new Error("not an archive path");
  return `${user}/${period}${kind === "slim" ? ".slim" : ""}${Number(part) > 1 ? `.p${Number(part)}` : ""}.jsonl.${CODECS[codec].ext}`;
}

/**
 * The codec a run writes: brotli once the database takes it (migration
 * 20261129120000 says so in the policy), else gzip; ARCHIVE_CODEC=gzip
 * keeps gzip.
 */
export function chooseCodec(policy, env = process.env) {
  const takes = Array.isArray(policy?.codecs) ? policy.codecs : ["gzip"];
  const want = String(env.ARCHIVE_CODEC || "br");
  return takes.includes(want) && CODECS[want] ? want : "gzip";
}

/**
 * A stored file read back and checked against its ledger row: the stored
 * bytes are the size recorded and the text inside hashes to the SHA-256
 * recorded. Null when the row does not say (a database before migration
 * 20261129120000); otherwise the reasons it is not the file (none: it is).
 */
export async function verifyStored(storage, row) {
  if (!row?.path || !row?.sha256) return null;
  let buf;
  try {
    buf = Buffer.from(await storage.get(row.path));
  } catch (e) {
    return [`not read back (${String(e?.message ?? e).slice(0, 60)})`];
  }
  const why = [];
  if (row.bytes != null && buf.length !== Number(row.bytes)) why.push("size");
  try {
    if (sha256Hex(decompress(buf)) !== row.sha256) why.push("hash");
  } catch {
    why.push("not an archive file");
  }
  return why;
}

/** A format 2 file's lines: a header, then one line an entry, {"t": table, ...entry}. */
export function shapeLines2(kind, period, part, entriesByTable, madeAt = new Date().toISOString()) {
  const rows = Object.fromEntries(TABLES.map((t) => [t, (entriesByTable[t] ?? []).length]));
  const lines = [JSON.stringify({ archive: "applynow history", format: FORMAT2, kind, period: String(period), part: Number(part), made_at: madeAt, rows })];
  for (const t of TABLES) for (const e of entriesByTable[t] ?? []) lines.push(JSON.stringify({ t, ...e }));
  return lines;
}

/** A written file and what was read back are the same file, holding exactly the rows read. */
export function sameFile2(written, back, digest) {
  const why = [];
  if (back.bytes !== written.bytes) why.push("size");
  if (back.sha256 !== written.sha256) why.push("hash");
  if (back.header?.format !== FORMAT2) why.push("format");
  if (JSON.stringify(digest2(back.tables)) !== JSON.stringify(digest)) why.push("rows");
  return why;
}

/** Every entry of one table of a person's period for one tier, a page at a time. */
export async function readTable2(rpc, user, period, kind, cut, table, pageSize = 500) {
  const out = [];
  let after = null;
  for (let i = 0; i < 100000; i++) {
    const page = await rpc("archive_rows2", { p_user: user, p_period: period, p_kind: kind, p_cut: cut, p_table: table, p_after: after, p_limit: pageSize });
    if (!Array.isArray(page) || !page.length) break;
    out.push(...page);
    after = entryKey(page[page.length - 1]);
    if (page.length < pageSize) break;
  }
  return out;
}

/** Act on a recorded file in batches until nothing is left. */
export async function applyAll(rpc, user, kind, period, part, maxRows = 2000) {
  const keys = [...TABLES, "fingerprints", "stubs", "texts", "kept"];
  const total = Object.fromEntries(keys.map((t) => [t, 0]));
  for (let i = 0; i < 1000; i++) {
    const r = await rpc("archive_apply", { p_user: user, p_kind: kind, p_period: period, p_part: part, max_rows: maxRows });
    for (const k of keys) total[k] += Number(r?.[k]) || 0;
    if (r?.state === "removed") return { ...total, state: "removed" };
  }
  return { ...total, state: "removing" };
}

/**
 * One file of a person's period, one tier: read, written, read back and
 * compared, recorded, acted on. Nothing is recorded unless the file read
 * back is the file written and holds exactly the rows read, each at the
 * version read; nothing is acted on unless it was recorded (the database
 * checks the file's size and every row's key and version again, and each
 * batch the version once more).
 *
 * storage: { put(path, buffer), get(path) -> buffer }
 */
export async function archivePart({ rpc, storage, user, kind, period, part, cut, pageSize = 500, maxRows = 2000, room = Infinity, act = true, codec = "gzip" }) {
  const tables = kind === "slim" ? SLIM_TABLES : TABLES;
  const entries = {};
  for (const t of tables) entries[t] = await readTable2(rpc, user, period, kind, cut, t, pageSize);
  const digest = digest2(entries);
  const counts = Object.fromEntries(TABLES.map((t) => [t, digest[t].rows]));
  if (!Object.values(counts).some(Boolean)) return { kind, period, state: "nothing" };
  const written = pack(shapeLines2(kind, period, part, entries), codec);
  if (written.bytes > MAX_FILE_BYTES) return { kind, period, state: "too large", bytes: written.bytes };
  if (written.bytes > room) return { kind, period, state: "no room", bytes: written.bytes };
  const path = objectPath(user, kind, period, part, codec);
  await storage.put(path, written.gz);
  const gz = Buffer.from(await storage.get(path));
  let back;
  try {
    back = { ...unpack(gz), bytes: gz.length };
  } catch (e) {
    return { kind, period, state: "not verified", why: [String(e?.message ?? e)] };
  }
  const why = sameFile2(written, back, digest);
  if (!gz.equals(written.gz)) why.push("bytes");
  if (why.length) return { kind, period, state: "not verified", why };
  await rpc("archive_record2", {
    p_user: user, p_kind: kind, p_period: period, p_cut: cut, p_digest: digest,
    p_bytes: written.bytes, p_raw_bytes: written.rawBytes, p_sha256: written.sha256, p_path: path,
    // Named only when not gzip, so a database before 20261129120000 is asked as before.
    ...(codec === "gzip" ? {} : { p_codec: codec }),
  });
  if (!act) return { kind, period, state: "recorded", bytes: written.bytes, rawBytes: written.rawBytes, rows: counts, path, codec };
  // Read back once more, now that it is recorded and just before the first
  // removal locks it as the only copy: still the very bytes written.
  const again = Buffer.from(await storage.get(path));
  if (!again.equals(written.gz)) return { kind, period, state: "not verified", why: ["changed after it was recorded"], path, codec };
  const done = await applyAll(rpc, user, kind, period, part, maxRows);
  return { kind, period, state: done.state, bytes: written.bytes, rawBytes: written.rawBytes, rows: counts, done, path, codec };
}

/**
 * What a run does for one person, from archive_plan(): files left half
 * done first, then slim files, then archives of rows, oldest first; no new
 * file when the store has no room.
 */
export function adaptiveSteps(personPlan, { mayWrite = true } = {}) {
  const steps = (personPlan?.resume ?? []).filter((r) => Number(r.format) === FORMAT2)
    .map((r) => ({ action: "resume", kind: r.kind, period: r.period, part: Number(r.part), path: r.path, sha256: r.sha256, bytes: r.bytes }));
  if (!mayWrite) return steps;
  const order = { slim: 0, rows: 1 };
  const todo = [...(personPlan?.todo ?? [])]
    .filter((t) => Object.values(t.rows ?? {}).some((n) => Number(n) > 0))
    .sort((a, b) => order[a.kind] - order[b.kind] || String(a.period).localeCompare(String(b.period)));
  for (const t of todo) steps.push({ action: "export", kind: t.kind, period: t.period, part: Number(t.part), rows: t.rows, bytes: Number(t.bytes) || 0 });
  return steps;
}

/** The file name a retrieved file is written under. */
export const retrievedName = (row) => `${row.period}${row.kind === "slim" ? ".slim" : ""}${Number(row.part) > 1 ? `.p${Number(row.part)}` : ""}.jsonl`;

/**
 * Every file of a person's ledger read back, each checked against its row
 * (the stored size and the SHA-256 of the text inside), and written to
 * `out` as the JSONL inside. Anything not the recorded file stops it.
 */
export async function retrieveAll({ ledger, storage, out, log = console.log }) {
  fs.mkdirSync(out, { recursive: true, mode: 0o700 });
  const written = [];
  for (const row of ledger) {
    const buf = Buffer.from(await storage.get(row.path));
    if (row.bytes != null && buf.length !== Number(row.bytes)) throw new Error("the file is not the size recorded");
    const back = await retrieve({ get: async () => buf }, row);
    const file = nodePath.join(out, retrievedName(row));
    fs.writeFileSync(file, back.raw, { mode: 0o600 });
    written.push(file);
    log(`${retrievedName(row)}: checked against its recorded hash; ${TABLES.map((t) => `${t} ${back.tables[t].length}`).join(", ")}; written`);
  }
  log(`${ledger.length} archive files read back`);
  return written;
}

const sumTodo = (todo, kind, key) => todo.filter((t) => t.kind === kind).reduce((a, t) => a + (key === "bytes" ? Number(t.bytes) || 0 : Object.values(t.rows ?? {}).reduce((x, n) => x + (Number(n) || 0), 0)), 0);

/**
 * One person's run, as the weekly workflow makes it: the plan; then, when
 * applying, files left half done finished first (each stored file read back
 * and checked against its ledger row before another row is removed against
 * it), then each due month written, verified, recorded, verified again and
 * acted on, oldest first. Anything not verified stops this person (failed).
 * Counts and sizes only are logged.
 */
export async function runPerson({ rpc, storage, user, who = "person", policy, room = Infinity, apply = false, codec = "gzip", log = console.log, pageSize = 500, maxRows = 2000 }) {
  let failed = 0;
  const pl = await rpc("archive_plan", { p_user: user });
  const todo = pl.todo ?? [];
  log(`${who}: would slim ${sumTodo(todo, "slim", "rows")} rows in ${todo.filter((t) => t.kind === "slim").length} months (${mb(sumTodo(todo, "slim", "bytes"))} of text); archive ${sumTodo(todo, "rows", "rows")} rows in ${todo.filter((t) => t.kind === "rows").length} months (${mb(sumTodo(todo, "rows", "bytes"))}); ${(pl.resume ?? []).length} files half done; archived so far ${pl.archived?.files ?? 0} files (${mb(pl.archived?.bytes ?? 0)}), ${pl.stubs ?? 0} application stubs, ${pl.fingerprints ?? 0} fingerprints`);
  if (!apply) return { failed, room };
  for (const st of adaptiveSteps(pl, { mayWrite: Boolean((policy ?? pl.policy)?.may_write) && room > 0 })) {
    if (st.action === "resume") {
      const why = await verifyStored(storage, st);
      if (why?.length) {
        log(`${who}: ${st.kind} ${st.period} part ${st.part}, not verified (${why.join(", ")}): nothing more removed against it`);
        failed++;
        break;
      }
      const done = await applyAll(rpc, user, st.kind, st.period, st.part, maxRows);
      log(`${who}: ${st.kind} ${st.period} part ${st.part}, finished${why ? " (stored file checked against its ledger row)" : ""}: ${done.state}; ${TABLES.map((x) => `${x} ${done[x]}`).join(", ")}; ${done.kept} changed since, kept`);
      continue;
    }
    const done = await archivePart({ rpc, storage, user, kind: st.kind, period: st.period, part: st.part, cut: pl.policy.cut, room, codec, pageSize, maxRows });
    if (done.bytes && (done.state === "removed" || done.state === "removing")) room -= done.bytes;
    log(`${who}: ${st.kind} ${st.period} part ${st.part}, ${done.state}${done.why ? ` (${done.why.join(", ")})` : ""}${done.bytes ? `; file ${mb(done.bytes)} (${mb(done.rawBytes ?? 0)} of text, ${done.codec ?? codec})` : ""}${done.done ? `; ${TABLES.map((x) => `${x} ${done.done[x]}`).join(", ")}, ${done.done.fingerprints} fingerprints and ${done.done.stubs} stubs kept, ${done.done.texts} shared descriptions let go, ${done.done.kept} changed since and kept` : ""}`);
    if (done.state === "nothing") continue;
    if (done.state !== "removed") {
      // Anything not verified, too large or out of room stops this person here.
      failed++;
      break;
    }
  }
  return { failed, room };
}

/**
 * Copies of nothing (migration 20261129120000): files stored with no ledger
 * row a day or more, and records never acted on for a week. Reported;
 * applied, removed through the store (which refuses any file rows were
 * removed against). Counts only.
 */
export async function letGoOrphans({ rpc, storage, apply = false, log = console.log }) {
  const r = await rpc("archive_orphans", { p_dry: !apply });
  let removed = 0;
  if (apply) {
    for (const name of r.names ?? []) {
      await storage.remove(name);
      removed++;
    }
  }
  log(`  copies of nothing in the store: ${r.files} files (${mb(r.bytes)}) with no ledger row, ${r.stale_records} records never acted on for a week${apply ? `; ${r.records_let_go} records and ${removed} files let go` : ""}`);
  return { ...r, removed };
}

const SQLSTATES = { "57014": "past the time limit", "42883": "function not there", PGRST202: "function not there", "42501": "not permitted", P0001: "refused by the function" };

async function main() {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const session = await sign.json();
  const me = String(session.user?.id ?? "");
  const auth = { apikey: ANON_KEY, Authorization: `Bearer ${session.access_token}` };
  const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
  const rpc = async (name, body = {}) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) {
      const text = await res.text();
      let code = "";
      let msg = "";
      try {
        const j = JSON.parse(text);
        code = String(j.code ?? "");
        msg = String(j.message ?? "");
      } catch {
        code = "";
      }
      // The functions' own refusals are this program's words; anything else is told by its class only.
      const own = /^(owner only|period not due|period not yet past|the archive file is not stored|the stored file is not the size written|the file does not hold exactly this year's rows|nothing to archive|already archived and removed|no archive recorded for this period|changed since it was archived: archive it again|not this person's archive path|cutoffs missing|cutoffs later than the policy allows|the file does not hold exactly these rows|not an archive period|not an archive codec)$/.test(msg) ? `: ${msg}` : "";
      const state = /^[0-9A-Z]{5,8}$/.test(code) ? ` SQLSTATE ${code}${SQLSTATES[code] ? ` (${SQLSTATES[code]})` : ""}` : "";
      throw new Error(`${name}: ${res.status}${state}${own}`);
    }
    return res.json();
  };
  const objectUrl = (path) => `${SUPABASE_URL}/storage/v1/object/archive/${path.split("/").map(encodeURIComponent).join("/")}`;
  const storage = {
    async put(path, buf) {
      const type = path.endsWith(".br") ? CODECS.br.type : CODECS.gzip.type;
      const res = await fetch(objectUrl(path), { method: "POST", headers: { ...auth, "Content-Type": type, "x-upsert": "true" }, body: buf });
      if (!res.ok) throw new Error(`storing the file: ${res.status}`);
    },
    async remove(path) {
      const res = await fetch(objectUrl(path), { method: "DELETE", headers: auth });
      if (!res.ok && res.status !== 404) throw new Error(`removing the file: ${res.status}`);
    },
    async get(path) {
      const res = await fetch(objectUrl(path), { headers: auth });
      if (!res.ok) throw new Error(`reading the file back: ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    },
  };

  if (MODE === "retrieve") {
    if (process.env.GITHUB_ACTIONS === "true") throw new Error("retrieve runs on the person's own computer, never on a runner");
    const out = process.env.OUT;
    if (!out) throw new Error("OUT: the directory to write the person's archive to");
    let res = await fetch(`${SUPABASE_URL}/rest/v1/archive_ledger?select=period,kind,part,path,sha256,bytes,state&order=period.asc,kind.asc,part.asc`, { headers: { ...auth, ...ACT_AS } });
    // Before migration 20261129100000 the ledger has no kind or part.
    if (res.status === 400) res = await fetch(`${SUPABASE_URL}/rest/v1/archive_ledger?select=period,path,sha256,bytes,state&order=period.asc`, { headers: { ...auth, ...ACT_AS } });
    if (!res.ok) throw new Error(`reading the ledger: ${res.status}`);
    await retrieveAll({ ledger: await res.json(), storage, out });
    return;
  }

  // Adaptive: a report unless ARCHIVE_APPLY=1 (MODE=archive is the same,
  // applied). The policy decides what is due; this program only does what
  // the database's own checks then allow.
  const apply = MODE === "archive" || (MODE === "adaptive" && process.env.ARCHIVE_APPLY === "1");
  let policy;
  try {
    policy = await rpc("archive_policy", {});
  } catch (e) {
    console.log(`adaptive archival: not available yet (${String(e?.message ?? e).slice(0, 80)})`);
    return;
  }
  const codec = chooseCodec(policy);
  const days = (p) => `slim after ${p.slim_days} days, applications archived after ${p.evidence_days}, the rest after ${p.low_days}`;
  console.log(`adaptive archival (${apply ? "doing it" : "report only, changes nothing"}; new files ${codec}):`);
  console.log(`  database ${mb(policy.db_bytes)} of a ${mb(policy.target_bytes)} target (free limit ${mb(policy.limit_bytes)}): level ${policy.level}, ${days(policy)}`);
  console.log(`  file store ${mb(policy.store_bytes)} of ${mb(policy.store_limit_bytes)}${policy.may_write ? "" : ": no room for another file (a tenth kept clear); nothing is archived until there is"}`);

  let failed = 0;
  try {
    const gc = await rpc("posting_texts_gc", { p_max: 5000, p_dry: true });
    console.log(`  shared descriptions no whole posting refers to: ${gc.candidates} (${mb(gc.bytes)})`);
    if (apply && Number(gc.candidates) > 0) {
      let removed = 0;
      for (let k = 0; k < 200; k++) {
        const r = await rpc("posting_texts_gc", { p_max: 5000, p_dry: false });
        removed += Number(r.removed) || 0;
        if (!Number(r.removed)) break;
      }
      console.log(`  shared descriptions let go: ${removed}`);
    }
  } catch (e) {
    failed++;
    console.log(`  shared descriptions: not done (${String(e?.message ?? e).slice(0, 120)})`);
  }

  process.env.FORUSERS_IMPORT_ONLY = "1";
  const { others } = await import("./forusers.mjs");
  const people = [me, ...(await others())].filter((u, i, a) => u && a.indexOf(u) === i);
  let room = STORE_BYTES * 0.9 - Number(policy.store_bytes || 0);
  for (let i = 0; i < people.length; i++) {
    const who = `person ${i + 1} of ${people.length}`;
    try {
      const r = await runPerson({ rpc, storage, user: people[i], who, policy, room, apply, codec });
      room = r.room;
      failed += r.failed;
    } catch (e) {
      failed++;
      console.log(`${who}: not done (${String(e?.message ?? e).slice(0, 160)})`);
    }
  }
  // After everybody: copies of nothing (before migration 20261129120000, not there yet).
  try {
    await letGoOrphans({ rpc, storage, apply });
  } catch (e) {
    if (!/function not there/.test(String(e?.message))) failed++;
    console.log(`  copies of nothing: not done (${String(e?.message ?? e).slice(0, 100)})`);
  }
  if (failed) process.exitCode = 1;
}

if (process.env.ARCHIVE_IMPORT_ONLY !== "1") await main();
