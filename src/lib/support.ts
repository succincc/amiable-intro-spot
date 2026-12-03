// ============================================================================
// support.ts: Beta "Report a Problem" (GENESIS, GEN-PANEL), pure. What a
// report may carry, cleaned on the server before anything is stored:
//   - the description: the member's own words, 1..2000 characters, with any
//     credential in it (a key, a token, a bearer header, a JWT) cut out;
//   - diag: what the panel attaches (route, build, browser, a few recent
//     error messages): no key that names a secret (token, cookie, session,
//     password, authorization, key...), no credential-shaped string, no e-mail
//     address other than the member's own, no SSN-shaped number; at most 4
//     levels, 40 keys a level, 500 characters a string, 12 KB in all;
//   - a screenshot: only a path in the member's own folder of the private
//     "support" bucket (<their id>/<uuid>.png|jpg|webp).
// ============================================================================

export const DESCRIPTION_MAX = 2000;
const DIAG_MAX_BYTES = 12_000;
const CUT = "[removed]";

const SECRET_KEY = /(token|cookie|secret|passw|pwd|authori[sz]ation|auth|session|jwt|bearer|api[-_]?key|apikey|private|credential|signature|sig$|^key$|_key$|-key$|refresh|access)/i;
const CREDENTIAL: RegExp[] = [
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g, // a JWT
  /\b(?:sk-ant-|sk-|gsk_|sb_secret_|sb_publishable_|ghp_|gho_|github_pat_|xox[abp]-|AIza)[A-Za-z0-9_-]{10,}/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\b(?:access_token|refresh_token|id_token|code|state)=[^&\s"']{8,}/gi,
  /\b[A-Fa-f0-9]{40,}\b/g, // long hex (hashes, secrets)
  /\b[A-Za-z0-9+/_-]{48,}={0,2}/g, // long base64 runs
];
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const SSN = /\b\d{3}-\d{2}-\d{4}\b/g;

/** A string with every credential-shaped run cut out (and, with `ownEmail`, every other address). Pure. */
export function scrubText(v: unknown, ownEmail: string | null = null, emails = true): string {
  let s = String(v ?? "");
  for (const re of CREDENTIAL) s = s.replace(re, CUT);
  s = s.replace(SSN, CUT);
  if (emails) {
    const own = String(ownEmail ?? "").trim().toLowerCase();
    s = s.replace(EMAIL, (m) => (own && m.toLowerCase() === own ? m : "[address removed]"));
  }
  return s;
}

type J = null | boolean | number | string | J[] | { [k: string]: J };

/** The diagnostics a report may keep. Pure. */
export function sanitizeDiag(raw: unknown, ownEmail: string | null): { [k: string]: J } {
  const walk = (v: unknown, depth: number): J | undefined => {
    if (v === null || typeof v === "boolean") return v;
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v === "string") return scrubText(v, ownEmail).slice(0, 500);
    if (depth >= 4) return undefined;
    if (Array.isArray(v)) return v.slice(0, 20).map((x) => walk(x, depth + 1)).filter((x): x is J => x !== undefined);
    if (typeof v === "object") {
      const out: { [k: string]: J } = {};
      let n = 0;
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        if (n >= 40) break;
        const key = String(k).slice(0, 60);
        if (SECRET_KEY.test(key)) continue;
        const w = walk(x, depth + 1);
        if (w === undefined) continue;
        out[key] = w;
        n++;
      }
      return out;
    }
    return undefined;
  };
  const got = walk(raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}, 0) as { [k: string]: J };
  let text = JSON.stringify(got);
  if (text.length <= DIAG_MAX_BYTES) return got;
  // Too large: the largest values go first, until it fits.
  const keys = Object.keys(got).sort((a, b) => JSON.stringify(got[b]).length - JSON.stringify(got[a]).length);
  for (const k of keys) {
    got[k] = "[too long]";
    text = JSON.stringify(got);
    if (text.length <= DIAG_MAX_BYTES) break;
  }
  return got;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** A screenshot path the member may attach: a file in their own folder of the support bucket, or null. Pure. */
export function ownScreenshot(path: unknown, userId: string): string | null {
  const p = String(path ?? "").trim();
  if (!p) return null;
  const m = new RegExp(`^(${UUID})/${UUID}\\.(png|jpg|webp)$`).exec(p);
  return m && m[1] === String(userId).toLowerCase() ? p : null;
}

export type ReportInput = { page?: unknown; appVersion?: unknown; description?: unknown; screenshotPath?: unknown; diag?: unknown };

/** The row a report stores, or why not. Pure. */
export function reportRow(d: ReportInput, who: { userId: string; email: string | null }):
  | { ok: true; row: { page: string | null; app_version: string | null; description: string; screenshot_path: string | null; diag: { [k: string]: J } } }
  | { ok: false; message: string } {
  const said = String(d.description ?? "").replace(/\u0000/g, "").trim();
  if (said.length > DESCRIPTION_MAX) return { ok: false, message: `Keep it under ${DESCRIPTION_MAX} characters.` };
  const description = scrubText(said, who.email, false).trim();
  if (!description) return { ok: false, message: "Say what went wrong, in a sentence or two." };
  const page = String(d.page ?? "").trim().replace(/[?#].*$/, "").slice(0, 300) || null;
  const appVersion = String(d.appVersion ?? "").trim().slice(0, 80) || null;
  const shot = d.screenshotPath ? ownScreenshot(d.screenshotPath, who.userId) : null;
  if (d.screenshotPath && !shot) return { ok: false, message: "The screenshot could not be attached; send the report without it." };
  return { ok: true, row: { page, app_version: appVersion, description, screenshot_path: shot, diag: sanitizeDiag(d.diag, who.email) } };
}

/** The owner's notice: where it came from, never what it says (that is read in the panel). Pure. */
export function ownerNotice(r: { id: string; page: string | null; app_version: string | null; screenshot_path: string | null }): { subject: string; body: string } {
  return {
    subject: "ApplyNow beta: a problem was reported",
    body:
      `A member reported a problem${r.page ? ` on ${r.page}` : ""}${r.app_version ? ` (build ${r.app_version})` : ""}${r.screenshot_path ? ", with a screenshot" : ""}.\n\n` +
      `Report ${r.id}. Read it in the panel's owner administration, under Reports.`,
  };
}

/** At most this many reports a member may send in an hour (the owner's mailbox is not a target). */
export const REPORTS_PER_HOUR = 5;
