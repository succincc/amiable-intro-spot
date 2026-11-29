// History past its use, out of the database (migration
// 20261129070000_archive.sql; docs/STORAGE.md, "Beyond the first year").
//
//   MODE=report    (the default) for each person, what each step would
//                  touch; changes nothing
//   MODE=archive   for each person: sent applications over a year old
//                  slimmed to their record; alerts and unlinked "other"
//                  mail over 90 days old removed; each year that is due
//                  (three years past; one year with ARCHIVE_EARLY=1) written
//                  to the person's own private folder as gzip JSONL, read
//                  back and checked, recorded with its hash, and only then
//                  removed from the database, its postings' fingerprints
//                  kept so nothing is applied to twice
//   MODE=retrieve  a person's archived years read back for them (their own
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

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const MODE = String(process.env.MODE || "report");

/** The tables a year is archived from, in the order they are written. */
export const TABLES = ["jobs", "emails", "job_events", "assessments", "outreach", "runs"];
export const FORMAT = 1;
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

/** Lines to gzip; the hash is of the text inside, which a reader can check whatever compressed it. */
export function pack(lines) {
  const raw = Buffer.from(`${lines.join("\n")}\n`, "utf8");
  const gz = zlib.gzipSync(raw, { level: 9 });
  return { gz, sha256: sha256Hex(raw), rawBytes: raw.length, bytes: gz.length };
}

/** A file back to its rows, with the hash of its text. Throws on anything that is not one of these files. */
export function unpack(gz) {
  const raw = zlib.gunzipSync(gz);
  const text = raw.toString("utf8");
  const lines = text.split("\n").filter((l) => l.length);
  const header = JSON.parse(lines[0] ?? "null");
  if (!header || header.archive !== "applynow history" || header.format !== FORMAT) throw new Error("not an archive file");
  const tables = Object.fromEntries(TABLES.map((t) => [t, []]));
  for (const l of lines.slice(1)) {
    const { t, r } = JSON.parse(l);
    if (!tables[t]) throw new Error("an unknown table in the file");
    tables[t].push(r);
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
      const own = /^(owner only|period not due|period not yet past|the archive file is not stored|the stored file is not the size written|the file does not hold exactly this year's rows|nothing to archive|already archived and removed|no archive recorded for this period|changed since it was archived: archive it again|not this person's archive path)$/.test(msg) ? `: ${msg}` : "";
      const state = /^[0-9A-Z]{5,8}$/.test(code) ? ` SQLSTATE ${code}${SQLSTATES[code] ? ` (${SQLSTATES[code]})` : ""}` : "";
      throw new Error(`${name}: ${res.status}${state}${own}`);
    }
    return res.json();
  };
  const objectUrl = (path) => `${SUPABASE_URL}/storage/v1/object/archive/${path.split("/").map(encodeURIComponent).join("/")}`;
  const storage = {
    async put(path, buf) {
      const res = await fetch(objectUrl(path), { method: "POST", headers: { ...auth, "Content-Type": "application/gzip", "x-upsert": "true" }, body: buf });
      if (!res.ok) throw new Error(`storing the file: ${res.status}`);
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
    const res = await fetch(`${SUPABASE_URL}/rest/v1/archive_ledger?select=period,path,sha256,bytes,state&order=period.asc`, { headers: { ...auth, ...ACT_AS } });
    if (!res.ok) throw new Error(`reading the ledger: ${res.status}`);
    const ledger = await res.json();
    fs.mkdirSync(out, { recursive: true, mode: 0o700 });
    for (const row of ledger) {
      const back = await retrieve(storage, row);
      const file = nodePath.join(out, `${row.period}.jsonl`);
      fs.writeFileSync(file, back.raw, { mode: 0o600 });
      console.log(`year ${row.period}: checked against its recorded hash; ${TABLES.map((t) => `${t} ${back.tables[t].length}`).join(", ")}; written`);
    }
    console.log(`${ledger.length} archived years read back`);
    return;
  }

  let report;
  try {
    report = await rpc("archive_report", {});
  } catch (e) {
    console.log(`archival: not available yet (${String(e?.message ?? e).slice(0, 80)})`);
    return;
  }
  const early = process.env.ARCHIVE_EARLY === "1";
  console.log(`archival (${MODE === "archive" ? "doing it" : "report only, changes nothing"}${early ? "; early years too" : ""}):`);
  console.log(`  file store: ${mb(report.storage_bytes)} of ${mb(STORE_BYTES)}; archived ${report.archived?.files ?? 0} years of ${report.archived?.people ?? 0} people (${mb(report.archived?.bytes ?? 0)}), ${report.fingerprints ?? 0} postings remembered for good`);

  const years = (report.periods ?? []).map((p) => `${p.period} ${p.state} (${p.people} people)`);
  console.log(`  everybody: would slim ${report.slim?.rows ?? 0} applications (${mb(report.slim?.bytes ?? 0)}), remove ${report.mail?.rows ?? 0} old alerts (${mb(report.mail?.bytes ?? 0)}); years a year past: ${years.length ? years.join(", ") : "none"}`);
  process.env.FORUSERS_IMPORT_ONLY = "1";
  const { others } = await import("./forusers.mjs");
  const people = [me, ...(await others())].filter((u, i, a) => u && a.indexOf(u) === i);
  let room = STORE_BYTES * 0.9 - Number(report.storage_bytes || 0);
  let failed = 0;
  for (let i = 0; i < people.length; i++) {
    const user = people[i];
    const who = `person ${i + 1} of ${people.length}`;
    try {
      const r = await rpc("archive_report", { p_user: user });
      const todo = plan(r.periods, { early });
      const years = (r.periods ?? []).map((p) => `${p.period} ${p.state}${p.ledger ? ` (${p.ledger})` : ""}: ${TABLES.map((t) => `${t} ${p.rows?.[t] ?? 0}`).join(", ")}, ${mb(p.bytes)} in the database`);
      console.log(`${who}: would slim ${r.slim?.rows ?? 0} applications over a year old (${mb(r.slim?.bytes ?? 0)}); remove ${r.mail?.rows ?? 0} old alerts (${mb(r.mail?.bytes ?? 0)}); ${years.length ? `years a year past: ${years.join("; ")}` : "no year a year past"}; ${todo.length ? `would archive ${todo.map((t) => t.period).join(", ")}` : "nothing to archive"}`);
      if (MODE !== "archive") continue;

      let slim = 0;
      for (let k = 0; k < 200; k++) {
        const n = Number(await rpc("archive_slim", { p_user: user, max_rows: 2000 })) || 0;
        slim += n;
        if (!n) break;
      }
      let mail = 0;
      for (let k = 0; k < 200; k++) {
        const n = Number(await rpc("archive_mail", { p_user: user, max_rows: 2000 })) || 0;
        mail += n;
        if (!n) break;
      }
      console.log(`${who}: slimmed ${slim}, removed ${mail} old alerts`);
      for (const t of todo) {
        if (t.action === "resume") {
          const done = await removeAll(rpc, user, t.period);
          console.log(`${who}: year ${t.period}, removal ${done.state}: ${TABLES.map((x) => `${x} ${done[x]}`).join(", ")}`);
          continue;
        }
        const done = await archivePeriod({ rpc, storage, user, period: t.period, early, room });
        if (done.bytes && done.state === "removed") room -= done.bytes;
        if (done.state !== "removed") failed++;
        console.log(`${who}: year ${t.period}, ${done.state}${done.why ? ` (${done.why.join(", ")})` : ""}${done.bytes ? `; file ${mb(done.bytes)} (${mb(done.rawBytes ?? 0)} of text)` : ""}${done.removed ? `; removed ${TABLES.map((x) => `${x} ${done.removed[x]}`).join(", ")}, ${done.removed.fingerprints} fingerprints kept, ${done.removed.texts} shared descriptions let go` : ""}`);
      }
    } catch (e) {
      failed++;
      console.log(`${who}: not done (${String(e?.message ?? e).slice(0, 160)})`);
    }
  }
  if (failed) process.exitCode = 1;
}

if (process.env.ARCHIVE_IMPORT_ONLY !== "1") await main();
