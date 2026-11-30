// Which application a receipt the name matcher could not place belongs to.
//
// matchJob (classify.server.ts) looks for the employer's name, split into
// words, in the sender's domain and the mail's words. Two shapes of real
// receipt pass it by:
//
//   - the employer's name written another way: the record says "Acmecorp"
//     (a hiring system's address) and the receipt "Acme Corp", or the other
//     way round; or the name is only in the sender's mailbox at the hiring
//     system ("acmecorp@myworkday.com"), which matchJob never reads;
//   - a receipt that names nobody ("Thank you for your application") sent
//     by the hiring system minutes after the one application sent through it.
//
// Both are placed only when exactly one application fits. A receipt that
// names another employer, comes from free webmail or a job board, or could
// be one of two applications stays where it is: unmatched is visibly
// incomplete; a wrong match corrupts the record (and a receipt confirms a
// held, uncertain application — never resends one).
import { withoutLinks } from "./maillinks.ts";

export type SentApp = {
  id: string;
  company?: string | null;
  title?: string | null;
  ats?: string | null;
  applied_at?: string | null;
  submitted_at?: string | null;
};
export type ReceiptMail = { from_addr?: string | null; subject?: string | null; body?: string | null; received_at?: string | null };
export type ReceiptPlace = { id: string; how: "name_joined" | "sender_mailbox" | "system_and_time" };

/** A receipt answers an application sent at most this long before it arrived. */
export const RECEIPT_WINDOW_MS = 45 * 60_000;
const CLOCK_SLACK_MS = 2 * 60_000;

// The same words matchJob drops from a company name, so the two agree on what a name is.
const NOISE =
  /\b(inc|llc|ltd|limited|corp|corporation|company|co|group|holdings|plc|llp|the|and|of|usa|us|global|international|services|solutions|systems|technologies|partners|gmbh|mbh|agentur|ag|kgaa|sarl|bvba|holding|marketing|performance|media|digital|agency|consulting|consultants|staffing|recruiting|recruitment|talent|careers?|jobs|enterprises|industries|associates|worldwide|national|ventures|labs|studio|brands|team|people)\b/g;
const WEBMAIL =
  /^(?:gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|icloud|me|mac|aol|proton|protonmail|pm|gmx|mail|zoho|yandex|fastmail|hey)\.[a-z.]+$/;
const BOARDS =
  /(?:^|\.)(?:ziprecruiter|indeed|linkedin|glassdoor|monster|dice|simplyhired|careerbuilder|jooble|talent|adzuna|lensa)\.[a-z.]+$/;
const GENERIC_BOX = /^(?:no-?reply|do-?not-?reply|donotreply|notifications?|notify|mailer|careers?|jobs|recruiting|talent|hr|apply|applications?|system|admin|info|support|hello|team|alerts?|wd\d*|myworkday|messages?)$/;

/** Each hiring system and the domains its mail comes from. */
const SYSTEM_SENDERS: Array<[string, RegExp]> = [
  ["greenhouse", /(?:^|\.)greenhouse(?:-mail)?\.io$/],
  ["workday", /(?:^|\.)(?:myworkday|myworkdaysite|workday)\.com$/],
  ["ashby", /(?:^|\.)ashbyhq\.com$/],
  ["lever", /(?:^|\.)(?:lever\.co|hire\.lever\.co)$/],
  ["oracle", /(?:^|\.)(?:oracle|oraclecloud)\.com$|(?:^|\.)taleo\.net$/],
  ["successfactors", /(?:^|\.)(?:successfactors\.(?:com|eu)|sapsf\.(?:com|eu))$/],
  ["eightfold", /(?:^|\.)eightfold\.ai$/],
  ["smartrecruiters", /(?:^|\.)smartrecruiters(?:mail)?\.com$/],
  ["icims", /(?:^|\.)icims\.com$/],
  ["jobvite", /(?:^|\.)jobvite\.com$/],
  ["bamboohr", /(?:^|\.)bamboohr\.com$/],
  ["workable", /(?:^|\.)workable(?:mail)?\.com$/],
  ["jazzhr", /(?:^|\.)(?:jazzhr|applytojob)\.com$/],
];

/** The hiring system a sender address belongs to, or null. */
export function systemOfSender(from?: string | null): string | null {
  const domain = String(from ?? "").toLowerCase().match(/@([a-z0-9.-]+)/)?.[1] ?? "";
  if (!domain) return null;
  for (const [sys, re] of SYSTEM_SENDERS) if (re.test(domain)) return sys;
  return null;
}

/** An employer's name with its spaces and generic words gone: "Acme Corp, Inc." -> "acme". */
export function joinedName(company?: string | null): string {
  return String(company ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(NOISE, " ")
    .replace(/[^a-z0-9]+/g, "");
}

const joined = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const at = (t?: string | null) => (t ? Date.parse(t) : NaN);
const sentAt = (a: SentApp) => {
  const x = at(a.applied_at);
  return Number.isFinite(x) ? x : at(a.submitted_at);
};

/** The employer a receipt says it is from, where it says so outright ("applying to Acme", "your application at Acme"). */
export function namedEmployer(text: string): string | null {
  const m = text.match(
    /\b(?:for|in)\s+(?:applying|your\s+(?:application|interest))\s+(?:to|at|with|for|in)\s+(?:the\s+\S+(?:\s+\S+){0,6}?\s+(?:role|position|job|opening)\s+(?:at|with)\s+)?([A-Z][A-Za-z0-9&.'-]*(?:[ \t]+[A-Z][A-Za-z0-9&.'-]*){0,4})/,
  );
  return m?.[1] ? m[1].trim() : null;
}

/** Two names for one employer by their joined forms (one inside the other, five letters at least). */
function sameName(a: string, b: string): boolean {
  if (a.length < 5 || b.length < 5) return a.length > 0 && a === b;
  return a.includes(b) || b.includes(a);
}

/**
 * The application a receipt answers, where matchJob found none and exactly
 * one fits; null otherwise. The caller has read the mail as a receipt; with
 * `byNameOnly`, any employer mail (a rejection, an invitation), placed only
 * by the employer's name written another way, never by the clock.
 */
export function placeReceipt(mail: ReceiptMail, sent: SentApp[], opts: { byNameOnly?: boolean; withinDays?: number } = {}): ReceiptPlace | null {
  const withinMs = (opts.withinDays ?? 14) * 24 * 3_600_000;
  const from = String(mail.from_addr ?? "").toLowerCase();
  const [box = "", domain = ""] = from.match(/[a-z0-9._%+-]+@[a-z0-9.-]+/)?.[0]?.split("@") ?? [];
  if (!domain || WEBMAIL.test(domain) || BOARDS.test(domain)) return null;
  const arrived = at(mail.received_at);
  if (!Number.isFinite(arrived)) return null;
  // Only applications sent before it arrived (a little clock slack), and not long before.
  const before = sent.filter((a) => {
    const t = sentAt(a);
    return Number.isFinite(t) && arrived - t >= -CLOCK_SLACK_MS && arrived - t <= withinMs;
  });
  if (!before.length) return null;
  const words = `${mail.subject ?? ""}\n${withoutLinks(mail.body).slice(0, 4000)}`;
  const hay = joined(words);
  const said = namedEmployer(words);
  const saidJoined = said ? joinedName(said) : "";
  const latest = (list: SentApp[]) => [...list].sort((x, y) => sentAt(y) - sentAt(x))[0] ?? null;
  const oneEmployer = (list: SentApp[]) => new Set(list.map((a) => joinedName(a.company))).size === 1;
  // A receipt that names an employer outright names this application's (its title, said the same way, is no other employer).
  const fits = (a: SentApp) => {
    if (!saidJoined) return true;
    const title = joined(String(a.title ?? ""));
    const plain = joined(said ?? "");
    return (
      sameName(saidJoined, joinedName(a.company)) ||
      sameName(plain, joined(String(a.company ?? ""))) ||
      sameName(plain, joinedName(a.company)) ||
      (title.length >= 5 && sameName(plain, title))
    );
  };

  // 1. The employer's name, written another way, in the words.
  {
    const hits = before.filter((a) => {
      const n = joinedName(a.company);
      return n.length >= 5 && hay.includes(n);
    });
    if (hits.length && oneEmployer(hits) && fits(hits[0]!)) {
      const pick = latest(hits);
      if (pick) return { id: pick.id, how: "name_joined" };
    }
  }
  // 2. The employer's name as the sender's mailbox at its hiring system.
  if (systemOfSender(from) && box && !GENERIC_BOX.test(box.replace(/[._+-]+$/, ""))) {
    const b = joined(box);
    const hits = b.length >= 4 ? before.filter((a) => { const n = joinedName(a.company); return n.length >= 4 && sameName(n, b); }) : [];
    if (hits.length && oneEmployer(hits) && fits(hits[0]!)) {
      const pick = latest(hits);
      if (pick) return { id: pick.id, how: "sender_mailbox" };
    }
  }
  // 3. Sent by the hiring system minutes after the one application sent through it (a receipt only: anything later names its employer or is left alone).
  const sys = systemOfSender(from);
  if (sys && !opts.byNameOnly) {
    const timed = before.filter((a) => {
      const d = arrived - sentAt(a);
      return d >= -CLOCK_SLACK_MS && d <= RECEIPT_WINDOW_MS;
    });
    // Any application at all sent in that window through another way could be the one it answers when the receipt names nobody.
    const through = timed.filter((a) => String(a.ats ?? "").toLowerCase() === sys);
    if (through.length === 1 && timed.length === 1) {
      const a = through[0]!;
      // A receipt that names an employer names this one, or it is not this one's.
      if (!fits(a)) return null;
      return { id: a.id, how: "system_and_time" };
    }
  }
  return null;
}
