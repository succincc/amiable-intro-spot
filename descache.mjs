/**
 * descache.mjs: what the engine has read of postings' public text, kept
 * between scripts and runs so that the text itself is read once per change,
 * not once per script per run (fc/dbeff; Lovable's diagnostics of 1 Dec 2026:
 * fitwrite, measure and cohorts each read every queued posting's
 * full_description, every run).
 *
 * How a change is seen without reading the text: `rpc/text_stamps`
 * (migration 20261204100000) answers a short stamp of each posting's text: when the shared catalogue last changed it
 * (posting_texts.last_seen, which only a change of text moves) and a digest
 * of the posting's own copy where it keeps one. Feature-detected: on a
 * database without it, nothing is kept and every reader reads the text as
 * before.
 *
 * What is kept, per posting id: the stamp, the employer, and what readers
 * worked out from the text alone (never anything of the person): the
 * ranking's sections and terms (fitrank.mjs textInfo), the states a remote
 * posting keeps itself to (measure.mjs). Public posting data only, and
 * still sealed (AES-256-GCM, cadence.mjs seal) with the engine's secret in a
 * file in DESC_CACHE_DIR, one per person, named by a digest: unreadable
 * without the key. With no key or no folder it lives in this process only.
 */
import { memberActAs } from "./enginecreds.mjs";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { seal, unseal } from "./cadence.mjs";

/** Ids per read of texts by id: short URLs (37 bytes an id), small IN lists. */
export const TEXT_CHUNK = 100;
/** Postings kept per person at most (the oldest go first). */
export const MAX_ENTRIES = 20000;
/** A posting not asked about for this long is let go at the next save. */
export const KEEP_DAYS = 14;

/** The file for this person, or null where nothing is to be written. */
export function cacheFile(env = process.env) {
  const dir = env.DESC_CACHE_DIR, key = env.DESC_CACHE_KEY;
  if (!dir || !key) return null;
  const who = crypto.createHash("sha256").update(`${key}\n${memberActAs(env) || "owner"}`).digest("hex").slice(0, 20);
  return path.join(dir, `desc-${who}.bin`);
}

/**
 * Each of the person's postings' text stamp (rpc text_stamps, migration
 * 20261204100000), in pages of 1,000 by id: Map id -> stamp. Null where the
 * database has no such function (or cannot answer): then nothing is kept.
 */
export async function readStamps(db, statuses, remote = null) {
  const out = new Map();
  let after = null;
  for (let n = 0; n < 50; n++) {
    let rows;
    try {
      rows = await db("rpc/text_stamps", { method: "POST", body: JSON.stringify({ p_statuses: statuses, p_remote: remote, p_after: after }) });
    } catch {
      return null;
    }
    if (!Array.isArray(rows)) return null;
    for (const r of rows) out.set(r.id, r.stamp);
    if (rows.length < 1000) break;
    after = rows[rows.length - 1].id;
  }
  return out;
}

export class DescCache {
  constructor(state = null) {
    this.e = state && typeof state.e === "object" && state.e ? state.e : {};
    this.dirty = false;
    this.hits = 0;
    this.misses = 0;
  }

  static open(env = process.env) {
    const file = cacheFile(env);
    let state = null;
    if (file && fs.existsSync(file)) { try { state = unseal(fs.readFileSync(file), env.DESC_CACHE_KEY); } catch { state = null; } }
    const c = new DescCache(state);
    c.file = file;
    c.key = env.DESC_CACHE_KEY;
    return c;
  }

  /** The kept entry when its stamp and employer still hold; otherwise null (and it is let go). */
  get(id, stamp, company) {
    const x = this.e[id];
    if (!stamp) { this.misses++; return null; }
    if (x && x.s === stamp && x.c === String(company ?? "")) { this.hits++; x.t = Date.now(); this.dirty = true; return x; }
    if (x) { delete this.e[id]; this.dirty = true; }
    this.misses++;
    return null;
  }

  /** Keep what was worked out of this text (merged into what is kept already for the same stamp). */
  put(id, stamp, company, fields) {
    if (!stamp) return;
    const c = String(company ?? "");
    const x = this.e[id];
    this.e[id] = x && x.s === stamp && x.c === c ? { ...x, ...fields, t: Date.now() } : { s: stamp, c, ...fields, t: Date.now() };
    this.dirty = true;
  }

  /** How many postings are kept. */
  size() { return Object.keys(this.e).length; }

  save() {
    if (!this.file || !this.dirty) return false;
    const old = Date.now() - KEEP_DAYS * 86_400_000;
    for (const [id, x] of Object.entries(this.e)) if (!(x.t > old)) delete this.e[id];
    let ids = Object.keys(this.e);
    if (ids.length > MAX_ENTRIES) {
      ids.sort((a, b) => (this.e[b].t ?? 0) - (this.e[a].t ?? 0));
      for (const id of ids.slice(MAX_ENTRIES)) delete this.e[id];
    }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, seal({ v: 1, e: this.e }, this.key));
    fs.renameSync(tmp, this.file);
    this.dirty = false;
    return true;
  }
}

/** Texts by id, in chunks of TEXT_CHUNK ids: Map id -> description. `filter` is extra PostgREST filters. */
export async function readTexts(db, ids, filter = "") {
  const out = new Map();
  const list = [...new Set(ids)].sort();
  for (let i = 0; i < list.length; i += TEXT_CHUNK) {
    const part = list.slice(i, i + TEXT_CHUNK);
    const rows = (await db(`jobs?id=in.(${part.join(",")})${filter}&select=id,description:full_description`).catch(() => null)) ?? [];
    for (const r of rows) out.set(r.id, r.description ?? null);
  }
  return out;
}
