// ============================================================================
// sealed.ts — secrets at rest, sealed with a key the database never holds.
//
// The panel's twin of the engine's sealed.mjs (sealed.test.ts holds the two
// to one format). A stored secret is kept as
//     sealed:v1:<key id>:<iv>:<ciphertext>
// AES-256-GCM, a fresh IV per value, table.column bound in as associated
// data. SEAL_KEY (32 random bytes, base64) is a server secret, never in the
// database or the browser; SEAL_KEY_PREVIOUS opens values from before a
// rotation. Read-both: a plain value is returned as it is, and with no key
// set seal() changes nothing, so this ships before anything is sealed.
// ============================================================================

const PREFIX = "sealed:v1:";
const enc = new TextEncoder();
const dec = new TextDecoder();

const b64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const unb64url = (s: string) =>
  Uint8Array.from(
    atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)),
    (c) => c.charCodeAt(0),
  );
const unb64 = (s: string) => Uint8Array.from(atob(s.trim()), (c) => c.charCodeAt(0));

export class SealError extends Error {}

export type SealKey = { id: string; key: CryptoKey };

/** Whether a stored value is sealed. */
export const isSealed = (v: unknown): v is string => typeof v === "string" && v.startsWith(PREFIX);

async function keyFrom(b64: string): Promise<SealKey> {
  const raw = unb64(b64);
  if (raw.length !== 32) throw new SealError("a sealing key must be 32 bytes");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", raw));
  const id = Array.from(digest.slice(0, 4))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return {
    id,
    key: await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]),
  };
}

/** The keys this server holds: the current one first, then the previous one. */
export async function sealKeys(
  env: Record<string, string | undefined> = process.env,
): Promise<SealKey[]> {
  const out: SealKey[] = [];
  for (const name of ["SEAL_KEY", "SEAL_KEY_PREVIOUS"]) {
    const v = String(env[name] ?? "").trim();
    if (v) out.push(await keyFrom(v));
  }
  return out;
}

/** A secret sealed for table.column; unchanged when empty, already sealed, or no key is held. */
export async function seal<T extends string | null | undefined>(
  value: T,
  where: string,
  keys?: SealKey[],
): Promise<T> {
  if (value == null || value === "" || isSealed(value)) return value;
  const [k] = keys ?? (await sealKeys());
  if (!k) return value;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: enc.encode(where) },
    k.key,
    enc.encode(String(value)),
  );
  return `${PREFIX}${k.id}:${b64url(iv)}:${b64url(ct)}` as T;
}

/** A stored value opened: as it is when not sealed; SealError when no key held opens it. */
export async function open<T extends string | null | undefined>(
  value: T,
  where: string,
  keys?: SealKey[],
): Promise<T> {
  if (!isSealed(value)) return value;
  const [id = "", iv = "", ct = ""] = value.slice(PREFIX.length).split(":");
  const k = (keys ?? (await sealKeys())).find((x) => x.id === id);
  if (!k) throw new SealError(`sealed with key ${id}, which this server does not hold`);
  try {
    return dec.decode(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: unb64url(iv), additionalData: enc.encode(where) },
        k.key,
        unb64url(ct),
      ),
    ) as T;
  } catch {
    throw new SealError("a sealed value did not open (wrong column, or altered)");
  }
}

/** Open, or null when it cannot be opened: for callers that treat an unreadable secret as none. */
export async function openOrNull(
  value: string | null | undefined,
  where: string,
  keys?: SealKey[],
): Promise<string | null> {
  try {
    return (await open(value, where, keys)) ?? null;
  } catch {
    return null;
  }
}

/** Every column holding a secret this panel seals, as table -> columns. */
export const SEALED_COLUMNS: Record<string, string[]> = {
  google_tokens: ["refresh_token", "access_token"],
  user_keys: ["gemini_key", "groq_key", "more_keys"],
  call_keys: ["voice_key", "phone_token"],
  site_accounts: ["password", "session_state"],
  external_account_connections: ["access_token", "refresh_token"],
};

/**
 * Columns that hold JSON rather than text (a saved browser session): the
 * value is sealed as its JSON text and stored as one sealed string inside
 * the column; opened, it is parsed back into the same object.
 */
export const JSON_COLUMNS = new Set(["site_accounts.session_state"]);

/** The column that names one row of each table: a person has one row of most, many of site_accounts. */
export const ROW_KEY: Record<string, string> = {
  google_tokens: "user_id",
  user_keys: "user_id",
  call_keys: "user_id",
  site_accounts: "id",
  external_account_connections: "id",
};
