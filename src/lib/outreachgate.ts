/**
 * What the panel itself decides before a follow-up note leaves a person's
 * mailbox (2 Dec 2026, security finding lov_finding_78e9fe5431274fd8). The
 * engine's key alone never decides who is written to or what is attached:
 *   - the note belongs to one application of this person's that was sent, and
 *     whose send is confirmed (sendConfirmed below): status alone is not enough;
 *   - the employer's name and the subject come from that application;
 *   - the address is one published on the employer's own site: its domain is
 *     the site's, and the site is the posting's, the employer's on file, or
 *     named after the employer; never a mailbox provider's;
 *   - the text carries no link or address but the person's own;
 *   - the file is a PDF of ordinary size.
 * Pure: the route reads the records and asks here.
 */

const ADDRESS = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

/** Mailbox providers and shared hosts: never an employer's own address. */
const SHARED_MAIL = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "aol.com",
  "icloud.com", "me.com", "mac.com", "proton.me", "protonmail.com", "pm.me", "gmx.com", "gmx.net", "mail.com", "zoho.com",
  "yandex.com", "yandex.ru", "qq.com", "163.com", "fastmail.com", "hey.com", "tutanota.com", "comcast.net", "verizon.net", "att.net",
]);

/** Hiring systems and boards: a posting there says nothing about whose site an address is on. */
const SYSTEM_HOSTS =
  /(^|\.)(myworkdayjobs\.com|workday\.com|greenhouse\.io|lever\.co|ashbyhq\.com|smartrecruiters\.com|icims\.com|oraclecloud\.com|taleo\.net|successfactors\.(com|eu)|sapsf\.(com|eu)|ukg\.(com|net)|ultipro\.com|adp\.com|paylocity\.com|paycomonline\.net|bamboohr\.com|jazzhr?\.com|applytojob\.com|workable\.com|jobvite\.com|eightfold\.ai|pinpointhq\.com|recruitee\.com|teamtailor\.com|breezy\.hr|linkedin\.com|indeed\.com|ziprecruiter\.com|glassdoor\.com|monster\.com|google\.com)$/;

const TWO_PART_TLD = /\.(co|com|org|net|gov|ac|edu)\.[a-z]{2}$/;

/** The registrable domain of a host ("careers.acme.co.uk" -> "acme.co.uk"). */
export function siteOf(host: string): string {
  const h = String(host ?? "").toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  const parts = h.split(".").filter(Boolean);
  if (parts.length <= 2) return parts.join(".");
  return parts.slice(TWO_PART_TLD.test(h) ? -3 : -2).join(".");
}

function hostOf(url: string | null | undefined): string | null {
  try {
    const u = new URL(String(url ?? ""));
    return u.protocol === "https:" || u.protocol === "http:" ? u.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** A name as letters and digits only, without the company forms ("Acme Stores, Inc." -> "acmestores"). */
export function nameKey(name: string): string {
  return String(name ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\b(incorporated|inc|llc|l\.l\.c|ltd|limited|corp|corporation|co|company|plc|gmbh|group|holdings?|the)\b\.?/g, " ")
    .replace(/[^a-z0-9]+/g, "");
}

/** Whether a site is the employer's: the posting's own, one on file for the employer, or named after it. */
export function employersSite(site: string, employer: string, known: (string | null | undefined)[]): boolean {
  if (!site || SHARED_MAIL.has(site) || SYSTEM_HOSTS.test(site)) return false;
  for (const k of known) {
    const h = hostOf(k);
    if (h && !SYSTEM_HOSTS.test(h) && siteOf(h) === site) return true;
  }
  const label = (site.split(".")[0] ?? "").replace(/[^a-z0-9]/g, "");
  const key = nameKey(employer);
  if (label.length < 4 || key.length < 4) return false;
  return key === label || key.startsWith(label) || label.startsWith(key);
}

/** The application a note is about, as the route reads it. */
export type OutreachJob = {
  id: string;
  company: string | null;
  title: string | null;
  status: string | null;
  url?: string | null;
  apply_url?: string | null;
  /** The engine's own record of the press (submitgate begin_submit). */
  submitted_at?: string | null;
  /** The employer's receipt, matched to this application. */
  confirmed_at?: string | null;
  /** "by_hand": the person applied themselves and said so. "found_applied": the portal showed an earlier application. */
  apply_mode?: string | null;
};

/**
 * Whether the send of an application is confirmed (2 Dec 2026: six notes on record were for
 * applications that were never sent). "applied" in the status column is not proof by itself:
 * a posting can carry it from an earlier application found on the portal, or lose it later.
 * Confirmed means one of: the press is on record, the employer's receipt is matched to it, or
 * the person applied by hand and said so. Pure; a missing column reads as not confirmed.
 */
export function sendConfirmed(job: OutreachJob | null | undefined): boolean {
  if (!job || job.status !== "applied") return false;
  const when = (v: unknown) => typeof v === "string" && Number.isFinite(Date.parse(v));
  return when(job.submitted_at) || when(job.confirmed_at) || job.apply_mode === "by_hand";
}

export type OutreachAsk = {
  job: OutreachJob | null;
  to: string;
  cc?: string | null;
  foundOn: string | null;
  body: string;
  /** The first bytes of the file, decoded, and its size in bytes. */
  fileHead: string;
  fileBytes: number;
  /** The employer's sites on file for this person (careers pages, websites). */
  knownSites: (string | null | undefined)[];
  /** The person's own address and links: the only ones the text may carry. */
  ownAddresses: string[];
  ownLinks: string[];
  /** A note already sent, or being sent, for this application. */
  alreadyForJob: boolean;
};

export type OutreachVerdict = { ok: true; company: string; subjectFor: (fullName: string) => string } | { ok: false; why: string };

const LINK = /\bhttps?:\/\/[^\s<>"')]+|\bwww\.[^\s<>"')]+/gi;
const MAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

export function authorizeOutreach(a: OutreachAsk): OutreachVerdict {
  const job = a.job;
  if (!job || !job.id) return { ok: false, why: "no application of this person's is named" };
  const company = String(job.company ?? "").trim();
  if (!company) return { ok: false, why: "the application names no employer" };
  if (job.status !== "applied") return { ok: false, why: "the application was not sent" };
  if (!sendConfirmed(job)) return { ok: false, why: "the application's send is not confirmed (no press on record, no receipt, not applied by hand)" };
  if (a.alreadyForJob) return { ok: false, why: "a note for this application was already sent" };

  const to = String(a.to ?? "").toLowerCase();
  if (!ADDRESS.test(to)) return { ok: false, why: "not an address" };
  const toSite = siteOf((to.split("@")[1] ?? ""));
  const foundHost = hostOf(a.foundOn);
  if (!foundHost) return { ok: false, why: "no page of the employer's is named for the address" };
  const foundSite = siteOf(foundHost);
  if (toSite !== foundSite) return { ok: false, why: "the address is not on the site it was found on" };
  if (!employersSite(toSite, company, [job.url, job.apply_url, ...a.knownSites])) {
    return { ok: false, why: "the address is not on a site known to be this employer's" };
  }
  if (a.cc) {
    const cc = String(a.cc).toLowerCase();
    if (!ADDRESS.test(cc) || siteOf((cc.split("@")[1] ?? "")) !== toSite) return { ok: false, why: "the copied address is not the employer's" };
  }

  const body = String(a.body ?? "");
  if (body.length < 40 || body.length > 3000) return { ok: false, why: "the note is not of a note's length" };
  const own = new Set(a.ownAddresses.map((x) => String(x).toLowerCase()).filter(Boolean));
  for (const m of body.match(MAIL) ?? []) if (!own.has(m.toLowerCase())) return { ok: false, why: "the note carries an address that is not the person's" };
  const links = a.ownLinks.map((l) => String(l ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "")).filter((l) => l.length > 6);
  const text = body.replace(MAIL, " ");
  for (const m of text.match(LINK) ?? []) {
    const l = m.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/.,;:!?]+$/, "");
    if (!links.some((o) => l === o || l.startsWith(`${o}/`))) return { ok: false, why: "the note carries a link that is not the person's" };
  }

  if (!a.fileHead.startsWith("%PDF-")) return { ok: false, why: "the file is not a PDF" };
  if (a.fileBytes < 2000 || a.fileBytes > 3_000_000) return { ok: false, why: "the file is not of a resume's size" };

  const title = String(job.title ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, 120);
  return {
    ok: true,
    company,
    subjectFor: (fullName: string) => `Application for ${title || "the position"} - ${String(fullName ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, 60)}`.slice(0, 200),
  };
}

/** The answer for a note the panel refuses: an authorization refusal, said in words. */
export function refusedNote(state: "skipped" | "off", why: string): Response {
  return Response.json({ ok: false, state, error: why }, { status: 403 });
}
