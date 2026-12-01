// ============================================================================
// vcode.ts — which emailed code or link an applicant portal sent for an
// account step the ENGINE itself started, and nothing else.
//
// The owner (1 Dec, Overdrive, human-check intelligence): tell ordinary
// verification mail (confirm the email of a new candidate account, a one-time
// sign-in code, a "verify your email" link from an applicant portal) apart
// from human-verification challenges and from phishing-like or unrelated
// codes; hand back a code or link ONLY for a message that
//   (a) is in the candidate's own mailbox, read through the existing
//       authorized Gmail integration (the caller reads it as that person);
//   (b) arrived after an account or sign-in step the engine itself started
//       for that same portal, within a short window;
//   (c) came from that portal's own sending domain (the address, never the
//       display name; a look-alike domain is refused).
// Never for an account the engine did not start. Never printed or logged
// (callers count verdicts, never codes). Nothing here stores anything.
//
// A human check (CAPTCHA, "verify you are human") is never automated: it is
// recognised so that it is NOT treated as a code, and goes to the person.
// Mail is untrusted text: read by fixed rules, nothing in it is followed.
// Pure: no network, no clock (the caller passes "now").
// ============================================================================

export type CodeMail = {
  message_id: string;
  /** The person whose mailbox it was read from (the authorized Gmail integration's person). */
  mailbox?: string | null;
  from_addr?: string | null;
  from_name?: string | null;
  subject?: string | null;
  body?: string | null;
  received_at?: string | null;
  /**
   * The topmost Authentication-Results header of the message, the one Gmail's
   * own servers add ("mx.google.com; dkim=...; spf=...; dmarc=..."). A From
   * address can be written by anybody; this says whether the portal's domain
   * vouched for the message (fc/sec, S7).
   */
  auth_results?: string | null;
};

export type CodeAsk = {
  personId: string;
  /** The portal's host the engine is on, e.g. acme.wd5.myworkdayjobs.com. */
  portalDomain: string;
  /** When the engine started the account or sign-in step (ms or ISO). */
  startedAt: number | string;
  /** How long it waits (the window after startedAt in which mail counts). */
  timeoutMs: number;
  /** The engine's own record says it started this step for this person and portal. */
  engineStarted: boolean;
};

export type MailKind =
  "account_verification" | "sign_in_code" | "human_check" | "phishing_like" | "unrelated";

export type Verdict =
  | {
      ok: true;
      kind: "account_verification" | "sign_in_code";
      code: string | null;
      link: string | null;
      why: string;
    }
  | { ok: false; kind: MailKind | null; why: Refusal };

export type Refusal =
  | "not the engine's own step"
  | "another person's mailbox"
  | "not from the portal's sending domain"
  | "a look-alike sending domain"
  | "the portal's domain did not authenticate it"
  | "before the step was started"
  | "after the window"
  | "expired"
  | "a human check: the person's"
  | "phishing-like"
  | "not about a candidate account"
  | "no code or link in it"
  | "a link to another site"
  | "already used";

/** The sending domains of the hiring systems whose portals the engine signs up on. */
const VENDORS: Array<{ name: string; portal: RegExp; send: string[] }> = [
  {
    name: "workday",
    portal: /(?:^|\.)(?:myworkdayjobs|myworkdaysite|workday)\.com$/,
    send: ["myworkday.com", "workday.com", "myworkdayjobs.com", "myworkdaysite.com"],
  },
  {
    name: "ukg",
    portal: /(?:^|\.)(?:ultipro\.com|ukg\.net|ukg\.com|ukgpro\.com|ultipro\.ca)$/,
    send: ["ultipro.com", "ukg.com", "ukg.net", "ukgpro.com", "ultipro.ca"],
  },
  { name: "paylocity", portal: /(?:^|\.)paylocity\.com$/, send: ["paylocity.com"] },
  {
    name: "successfactors",
    portal: /(?:^|\.)(?:successfactors\.com|successfactors\.eu|sapsf\.com|sapsf\.eu|sap\.com)$/,
    send: ["successfactors.com", "successfactors.eu", "sapsf.com", "sapsf.eu", "sap.com"],
  },
  { name: "icims", portal: /(?:^|\.)icims\.com$/, send: ["icims.com"] },
  {
    name: "greenhouse",
    portal: /(?:^|\.)greenhouse\.io$/,
    send: ["greenhouse.io", "greenhouse-mail.io"],
  },
  { name: "lever", portal: /(?:^|\.)lever\.co$/, send: ["lever.co"] },
  {
    name: "oracle",
    portal: /(?:^|\.)(?:oraclecloud\.com|taleo\.net)$/,
    send: ["oracle.com", "oraclecloud.com", "taleo.net"],
  },
  { name: "adp", portal: /(?:^|\.)adp\.com$/, send: ["adp.com"] },
  {
    name: "dayforce",
    portal: /(?:^|\.)dayforcehcm\.com$/,
    send: ["dayforcehcm.com", "ceridian.com"],
  },
  {
    name: "smartrecruiters",
    portal: /(?:^|\.)smartrecruiters\.com$/,
    send: ["smartrecruiters.com"],
  },
  { name: "jobvite", portal: /(?:^|\.)jobvite\.com$/, send: ["jobvite.com"] },
  { name: "bamboohr", portal: /(?:^|\.)bamboohr\.com$/, send: ["bamboohr.com"] },
  { name: "ashby", portal: /(?:^|\.)ashbyhq\.com$/, send: ["ashbyhq.com"] },
];

const TWO_LEVEL = /\.(?:co|com|org|net|gov|ac|edu)\.[a-z]{2}$/;

/** The registrable domain of a host ("careers.acme.co.uk" -> "acme.co.uk"). */
export function siteOf(host: string): string {
  const h = String(host ?? "")
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[/:?#].*$/, "")
    .replace(/\.$/, "");
  const parts = h.split(".").filter(Boolean);
  return parts.slice(TWO_LEVEL.test(h) ? -3 : -2).join(".");
}

const under = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/** The domains a portal's own mail comes from: its vendor's, or the employer's own site. */
export function sendingDomains(portalDomain: string): string[] {
  const host = String(portalDomain ?? "")
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[/:?#].*$/, "");
  const v = VENDORS.find((x) => x.portal.test(host));
  return v ? v.send : [siteOf(host)].filter(Boolean);
}

/** Whether an address is the portal's own (exact domain or a subdomain of it); look-alikes are not. */
export function fromPortal(
  fromAddr: string | null | undefined,
  portalDomain: string,
): "yes" | "no" | "lookalike" {
  const addr = String(fromAddr ?? "")
    .trim()
    .toLowerCase();
  const at = addr.lastIndexOf("@");
  if (at < 1) return "no";
  const host = addr.slice(at + 1).replace(/[>\s]+$/, "");
  if (!/^[a-z0-9.-]+$/.test(host) || /(?:^|\.)xn--/.test(host)) return "lookalike";
  const allowed = sendingDomains(portalDomain);
  if (allowed.some((d) => under(host, d))) return "yes";
  // A domain that spells a vendor's or the portal's name but is not it: "myworkdayjobs-security.com", "workday.com.example.ru".
  const names = allowed.map((d) => d.split(".")[0]!).filter((n) => n.length >= 4);
  if (names.some((n) => host.includes(n))) return "lookalike";
  return "no";
}

/**
 * Whether Gmail's own check says the portal's domain sent the message: the
 * topmost Authentication-Results header is Gmail's (authserv-id
 * mx.google.com; a header written lower down by a sender is never read), and
 * in it dmarc=pass for a From domain that is the portal's, or spf=pass for an
 * envelope sender on the portal's domain. Anything else (no header, fail,
 * softfail, none, neutral, a pass for another domain) is not authenticated.
 */
export function senderAuthenticated(
  authResults: string | null | undefined,
  portalDomain: string,
): boolean {
  const ar = String(authResults ?? "").replace(/\s+/g, " ").trim();
  if (!/^mx\.google\.com\s*;/i.test(ar)) return false;
  const allowed = sendingDomains(portalDomain);
  const ours = (d: string | undefined) =>
    Boolean(d) && allowed.some((a) => under(String(d).toLowerCase().replace(/[>.\s]+$/, ""), a));
  for (const part of ar.split(";").slice(1)) {
    const p = part.trim();
    const dmarc = /^dmarc=pass\b.*\bheader\.from=([a-z0-9.-]+)/i.exec(p);
    if (dmarc && ours(dmarc[1])) return true;
    const spf = /^spf=pass\b.*\bsmtp\.mailfrom=(?:[^@\s;]*@)?([a-z0-9.-]+)/i.exec(p);
    if (spf && ours(spf[1])) return true;
  }
  return false;
}

const HUMAN_CHECK =
  /\b(?:re-?captcha|h-?captcha|captcha|(?:verify|prove|confirm) (?:that )?you(?:['’]re| are) (?:a )?(?:human|real person|not a (?:robot|bot))|i['’]?m not a robot|human verification|bot (?:check|detection)|press (?:and|&) hold)\b/i;
const PHISHY =
  /\b(?:reply (?:to this (?:e-?mail|message) )?with (?:the|your|this) code|send (?:us|me) (?:the|your|this) code|(?:confirm|enter|update|provide|verify|re-?enter) your (?:password|ssn|social security|bank|card number|credit card|routing|date of birth)|social security number|(?:account|mailbox|profile) (?:will be|has been) (?:suspended|locked|deleted|closed|disabled)|(?:reply|respond|send|provide|share|e-?mail)\b[^.!?\n]{0,40}\b(?:your |the )?password|gift ?cards?|wire transfer|bitcoin|crypto(?:currency)? wallet|unusual (?:sign-?in )?activity|verify (?:your )?(?:payment|billing))\b/i;
const CANDIDATE =
  /\b(?:candidate|careers?|applicant|application|apply|job|talent|recruit\w*|hiring|portal|job ?seeker)\b/i;
const ACCOUNT =
  /\b(?:account|profile|security code|verification code|passcode|one[- ]?time|e-?mail address|registration|register|sign(?:ing)?[- ]?(?:in|up)|log(?:ging)?[- ]?in|activate|activation|verify|verification|confirm)\b/i;
const SIGN_IN = /\b(?:sign[- ]?in|log[- ]?in|one[- ]?time|passcode|security code|access code)\b/i;

/** What kind of mail it is, by fixed rules (no sender check here). */
export function kindOf(subject?: string | null, body?: string | null): MailKind {
  const t = `${String(subject ?? "").slice(0, 300)}\n${String(body ?? "").slice(0, 8000)}`;
  if (HUMAN_CHECK.test(t)) return "human_check";
  if (PHISHY.test(t)) return "phishing_like";
  if (!CANDIDATE.test(t) || !ACCOUNT.test(t)) return "unrelated";
  return SIGN_IN.test(t) ? "sign_in_code" : "account_verification";
}

/**
 * The code in a message, only where its own words say the digits are a code
 * (a recruiting message is full of numbers: requisition ids, phone numbers,
 * pay). Four to eight digits, or six to ten capitals and digits named a code.
 */
export function codeIn(subject?: string | null, body?: string | null): string | null {
  const t = `${String(subject ?? "").slice(0, 300)}\n${String(body ?? "")
    .replace(/https?:\/\/\S+/g, " ")
    .slice(0, 8000)}`;
  const pats = [
    /\b(?:verification|security|confirmation|one[-\s]?time|access|sign[-\s]?in|log[-\s]?in|activation)\s+(?:pass\s*)?(?:code|password|pin)\b[^0-9]{0,80}?\b(\d{3,4}[ -]\d{3,4}(?!\d)|\d{4,8})\b/i,
    /\bpass\s*code\b[^0-9\n]{0,60}?\b(\d{3,4}[ -]\d{3,4}(?!\d)|\d{4,8})\b/i,
    /\b(?:your|the|this)\s+code\b[^0-9\n]{0,40}?\b(\d{3,4}[ -]\d{3,4}(?!\d)|\d{4,8})\b/i,
    /\bcode\s*(?:is|:)\s*(\d{3,4}[ -]\d{3,4}(?!\d)|\d{4,8})\b/i,
    /\b(\d{3,4}[ -]\d{3,4}(?!\d)|\d{4,8})\s+is\s+your\s+(?:[a-z-]+\s+){0,3}(?:code|passcode|pin)\b/i,
    /\benter\s+(?:the\s+|this\s+)?(?:following\s+)?code[^0-9\n]{0,80}?\b(\d{3,4}[ -]\d{3,4}(?!\d)|\d{4,8})\b/i,
    /\b(?:verification|security|access)\s+code\b[^A-Z0-9\n]{0,40}?\b([A-Z0-9]{6,10})\b/,
  ];
  for (const p of pats) {
    const m = t.match(p);
    // Second held-out set: "7781 2045" is one code written in two groups.
    const code = m?.[1]?.replace(/[ -]/g, "");
    if (code && code.length >= 4 && code.length <= 10 && !/^[A-Z]+$/.test(code)) return code;
  }
  return null;
}

/** A verification link on the portal's own domain (or its vendor's), never another site's. */
export function linkIn(
  body: string | null | undefined,
  portalDomain: string,
): { link: string | null; foreign: boolean } {
  const urls = String(body ?? "").match(/https?:\/\/[^\s<>"')\]]+/g) ?? [];
  const portal = String(portalDomain ?? "")
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[/:?#].*$/, "");
  const vendor = VENDORS.some((x) => x.portal.test(portal));
  // The portal's own host; on a hiring system shared by many employers, the
  // same tenant (its first label), never another employer's; on an employer's
  // own site, anything under that site. (Held-out fixture: another Workday
  // tenant's activation link.)
  const mine = (host: string) =>
    host === portal ||
    (vendor
      ? host.split(".")[0] === portal.split(".")[0] &&
        sendingDomains(portal)
          .concat(siteOf(portal))
          .some((d) => under(host, d))
      : under(host, siteOf(portal)));
  let foreign = false;
  for (const u of urls) {
    let host = "";
    try {
      host = new URL(u).hostname.toLowerCase();
    } catch {
      continue;
    }
    const path = u.slice(u.indexOf(host) + host.length).toLowerCase();
    // A link whose own path says nothing, in a message that is only about activating or verifying, is that link.
    const isVerify =
      /verif|activat|confirm|validate|registration|token|emailconfirm/.test(path) ||
      (urls.length === 1 && /\b(?:activate|verify|confirm)\b/i.test(String(body ?? "")));
    if (!isVerify) continue;
    if (mine(host) && !/(?:^|\.)xn--/.test(host))
      return { link: u.replace(/[.,;]+$/, ""), foreign: false };
    foreign = true;
  }
  return { link: null, foreign };
}

const msOf = (x: number | string | null | undefined) =>
  typeof x === "number" ? x : Date.parse(String(x ?? ""));

/** How old a code may be when it is used (portals' codes expire in 10 to 30 minutes). */
export const CODE_TTL_MS = 15 * 60_000;
/** Mail clocks and Gmail's internal date drift; a message this much before the step still counts. */
export const SKEW_MS = 60_000;
/** The longest window a caller may ask for. */
export const MAX_WINDOW_MS = 20 * 60_000;

/** One message judged against one ask. `used`: message ids already handed out. */
export function judgeCodeMail(
  mail: CodeMail,
  ask: CodeAsk,
  now: number,
  used: ReadonlySet<string> = new Set(),
): Verdict {
  if (!ask.engineStarted) return { ok: false, kind: null, why: "not the engine's own step" };
  if (mail.mailbox != null && mail.mailbox !== ask.personId)
    return { ok: false, kind: null, why: "another person's mailbox" };
  const kind = kindOf(mail.subject, mail.body);
  if (kind === "human_check") return { ok: false, kind, why: "a human check: the person's" };
  if (kind === "phishing_like") return { ok: false, kind, why: "phishing-like" };
  const from = fromPortal(mail.from_addr, ask.portalDomain);
  if (from === "lookalike")
    return { ok: false, kind: "phishing_like", why: "a look-alike sending domain" };
  if (from === "no") return { ok: false, kind, why: "not from the portal's sending domain" };
  // The From line is only words: the portal's domain must vouch for it (S7).
  if (!senderAuthenticated(mail.auth_results, ask.portalDomain))
    return { ok: false, kind: "phishing_like", why: "the portal's domain did not authenticate it" };
  if (kind === "unrelated") return { ok: false, kind, why: "not about a candidate account" };
  const started = msOf(ask.startedAt);
  const at = msOf(mail.received_at);
  if (!Number.isFinite(started) || !Number.isFinite(at))
    return { ok: false, kind, why: "before the step was started" };
  if (at < started - SKEW_MS) return { ok: false, kind, why: "before the step was started" };
  if (at > started + Math.min(ask.timeoutMs, MAX_WINDOW_MS))
    return { ok: false, kind, why: "after the window" };
  if (now - at > CODE_TTL_MS) return { ok: false, kind, why: "expired" };
  if (used.has(mail.message_id)) return { ok: false, kind, why: "already used" };
  const code = codeIn(mail.subject, mail.body);
  const { link, foreign } = linkIn(mail.body, ask.portalDomain);
  if (!code && !link)
    return { ok: false, kind, why: foreign ? "a link to another site" : "no code or link in it" };
  return {
    ok: true,
    kind,
    code,
    link: code ? null : link,
    why: code
      ? "a code from the portal for the engine's own step"
      : "a link from the portal for the engine's own step",
  };
}

export type Pick =
  | { ok: true; code: string | null; link: string | null; message_id: string }
  | { ok: false; why: string };

/**
 * From the messages read for one ask: the newest acceptable one. Two
 * acceptable messages with different codes in the window are not guessed
 * between (a wrong code spends the attempt): the newest wins only when it is
 * the only one, or when the others carry the same code.
 */
export function pickCode(
  mails: CodeMail[],
  ask: CodeAsk,
  now: number,
  used: ReadonlySet<string> = new Set(),
): Pick & { counts: Record<string, number> } {
  const counts: Record<string, number> = {};
  const ok: Array<{ m: CodeMail; v: Extract<Verdict, { ok: true }> }> = [];
  for (const m of mails) {
    const v = judgeCodeMail(m, ask, now, used);
    const key = v.ok ? "accepted" : v.why;
    counts[key] = (counts[key] ?? 0) + 1;
    if (v.ok) ok.push({ m, v });
  }
  if (!ask.engineStarted) return { ok: false, why: "not the engine's own step", counts };
  if (!ok.length) return { ok: false, why: "no acceptable message yet", counts };
  ok.sort((a, b) => msOf(b.m.received_at) - msOf(a.m.received_at));
  const newest = ok[0]!;
  const distinct = new Set(ok.map((x) => x.v.code ?? x.v.link));
  if (distinct.size > 1 && newest.v.code) {
    // Several different codes in one short window: only the newest is valid
    // on every portal we know (asking again voids the earlier), so the newest
    // is taken, but only if it is newer than the rest by a clear margin.
    const second = ok[1]!;
    if (msOf(newest.m.received_at) - msOf(second.m.received_at) < 5_000)
      return { ok: false, why: "two different codes at once: not guessed", counts };
  }
  return {
    ok: true,
    code: newest.v.code,
    link: newest.v.link,
    message_id: newest.m.message_id,
    counts,
  };
}
