/**
 * Secrets at rest, sealed with a key the database never holds.
 *
 * A stored secret (a Gmail refresh token, a person's own model key, a phone
 * service key) is kept as
 *
 *     sealed:v1:<key id>:<iv>:<ciphertext>
 *
 * AES-256-GCM, a fresh 12-byte IV per value, the table and column bound in as
 * associated data so a value cannot be moved to another column and still
 * open. The key is SEAL_KEY (32 random bytes, base64), held as a secret by
 * the panel's server and the runner, never in the database, never printed;
 * SEAL_KEY_PREVIOUS opens values sealed before a rotation. The key id is the
 * first 8 hex characters of the key's SHA-256: it says which key, not the key.
 *
 * Read-both: a value that is not sealed is returned as it is, so code that
 * opens is safe to ship before anything is sealed, and an unseal puts every
 * value back exactly. With no key set, seal() returns its input unchanged.
 *
 * src/lib/sealed.ts is the panel's twin; src/lib/sealed.test.ts holds both to
 * one format (each opens what the other seals).
 */

const PREFIX = "sealed:v1:";
const enc = new TextEncoder();
const dec = new TextDecoder();

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64url = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/") + "===".slice((String(s).length + 3) % 4)), (c) => c.charCodeAt(0));
const unb64 = (s) => Uint8Array.from(atob(String(s).trim()), (c) => c.charCodeAt(0));

export class SealError extends Error {}

/** Whether a stored value is sealed. */
export const isSealed = (v) => typeof v === "string" && v.startsWith(PREFIX);

async function keyFrom(b64) {
  const raw = unb64(b64);
  if (raw.length !== 32) throw new SealError("a sealing key must be 32 bytes");
  const id = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", raw))).slice(0, 4).map((b) => b.toString(16).padStart(2, "0")).join("");
  return { id, key: await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]) };
}

/** The keys this process holds: the current one first, then the previous one. */
export async function sealKeys(env = process.env) {
  const out = [];
  for (const name of ["SEAL_KEY", "SEAL_KEY_PREVIOUS"]) {
    const v = String(env[name] ?? "").trim();
    if (v) out.push(await keyFrom(v));
  }
  return out;
}

/** A secret sealed for table.column; unchanged when empty, already sealed, or no key is held. */
export async function seal(value, where, keys) {
  if (value == null || value === "" || isSealed(value)) return value;
  const [k] = keys ?? (await sealKeys());
  if (!k) return value;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(where) }, k.key, enc.encode(String(value)));
  return `${PREFIX}${k.id}:${b64url(iv)}:${b64url(ct)}`;
}

/** A stored value opened: as it is when not sealed; SealError when no key held opens it. */
export async function open(value, where, keys) {
  if (!isSealed(value)) return value;
  const [id, iv, ct] = value.slice(PREFIX.length).split(":");
  const k = (keys ?? (await sealKeys())).find((x) => x.id === id);
  if (!k) throw new SealError(`sealed with key ${id}, which this process does not hold`);
  try {
    return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64url(iv), additionalData: enc.encode(where) }, k.key, unb64url(ct)));
  } catch {
    throw new SealError("a sealed value did not open (wrong column, or altered)");
  }
}

/** Open, or null when it cannot be opened: for callers that treat an unreadable secret as none. */
export async function openOrNull(value, where, keys) {
  try { return await open(value, where, keys); } catch { return null; }
}

/** A request body for site_accounts with each row's password sealed; the body as it was when there is no key or no password. */
export async function sealPasswordsIn(body, keys) {
  if (typeof body !== "string" || !/"password"|"session_state"/.test(body) || !keys?.length) return body;
  let parsed;
  try { parsed = JSON.parse(body); } catch { return body; }
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  for (const r of rows) {
    if (r && typeof r.password === "string" && r.password) r.password = await seal(r.password, "site_accounts.password", keys);
    // A saved browser session (cookies): a JSON column, so it is kept as one
    // sealed string inside it; opened back into the same object on reading.
    if (r && r.session_state != null && !isSealed(r.session_state)) r.session_state = await seal(JSON.stringify(r.session_state), "site_accounts.session_state", keys);
  }
  return JSON.stringify(Array.isArray(parsed) ? rows : rows[0]);
}

/** Rows read from site_accounts with each sealed password and session opened; one that cannot be opened reads as null. */
export async function openPasswordsIn(rows, keys) {
  if (!Array.isArray(rows)) return rows;
  for (const r of rows) {
    if (r && isSealed(r.password)) r.password = await openOrNull(r.password, "site_accounts.password", keys);
    if (r && isSealed(r.session_state)) {
      const text = await openOrNull(r.session_state, "site_accounts.session_state", keys);
      try { r.session_state = text == null ? null : JSON.parse(text); } catch { r.session_state = null; }
    }
  }
  return rows;
}
