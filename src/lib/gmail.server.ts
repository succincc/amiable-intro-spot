/* eslint-disable @typescript-eslint/no-explicit-any */
// ============================================================================
// gmail.server.ts — reading and sending, once OAuth has a token.
//
// Everything that decides what a message MEANS already exists in
// classify.server.ts and email.server.ts, built for the Apps Script bridge.
// This only changes where the messages come from, so the rules, the job
// matching and the reply drafting are reused rather than rewritten.
// ============================================================================

import { getAccessToken } from "@/lib/google.server";
import { withLinks, withoutLinks } from "@/lib/maillinks";
import { addressesIn, googleBase, testSendAllowed, TEST_REFUSAL } from "@/lib/testfence";
import { isTestAccount } from "@/lib/testfence.server";

const REAL_API = "https://gmail.googleapis.com/gmail/v1/users/me";
// The local stand-in only on a test stack with a loopback address (testfence.ts).
const api = () => googleBase(REAL_API, "GMAIL_STANDIN_URL");

/** The To, Cc and Bcc addresses of a raw message, read from its own headers. */
export function rawRecipients(raw: string): string[] {
  const text = Buffer.from(String(raw).replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
  const head = text.split(/\r?\n\r?\n/)[0] ?? "";
  const unfolded = head.replace(/\r?\n[ \t]+/g, " ");
  const out: string[] = [];
  for (const line of unfolded.split(/\r?\n/)) {
    const m = /^(to|cc|bcc)\s*:\s*(.*)$/i.exec(line);
    if (m) out.push(...addressesIn(m[2]));
  }
  return out;
}

/**
 * A test account sends only to test addresses (testfence.ts): read from the
 * message's own headers, whatever built it. A reason, or null to send.
 */
async function testSendRefusal(supabase: any, raw: string): Promise<string | null> {
  if (!(await isTestAccount(supabase))) return null;
  return testSendAllowed(true, rawRecipients(raw)) ? null : TEST_REFUSAL;
}

async function gmail(token: string, path: string, init?: RequestInit) {
  // A fetch with no timeout can hang forever, and because the panel's button
  // waits on the whole sync, one stalled request leaves it reading "syncing…"
  // with no error and no end. Fifteen seconds is far longer than Gmail needs
  // and far shorter than a user will stare at a spinner.
  const res = await fetch(`${api()}${path}`, {
    ...init,
    signal: AbortSignal.timeout(15_000),
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    throw new Error(`Gmail HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  return res.json();
}

/** Gmail returns bodies base64url-encoded, and often nested several parts deep. */
function decodeBody(data?: string): string {
  if (!data) return "";
  try {
    return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
  } catch {
    return "";
  }
}

/**
 * The plain-text body of a message.
 *
 * Prefers text/plain and falls back to stripping the HTML, because a good
 * number of ATS send HTML only — and the classifier reads words, so an
 * unstripped body of markup would match nothing.
 *
 * Either way, the addresses behind the HTML's links and buttons are kept
 * beneath the text (maillinks.ts): "Complete your questionnaire" is a
 * button, and its address is the only way to say where to go.
 */
export function extractText(payload: any, max = 20000): string {
  if (!payload) return "";
  // Room is kept for the links: a long message is cut in its words, not in its addresses.
  const room = Math.max(1000, max - 2500);
  const walk = (part: any, want: string): string => {
    if (!part) return "";
    if (part.mimeType === want && part.body?.data) return decodeBody(part.body.data);
    for (const child of part.parts ?? []) {
      const found = walk(child, want);
      if (found) return found;
    }
    return "";
  };

  const plain = walk(payload, "text/plain");
  const html = walk(payload, "text/html");
  if (plain.trim()) return withLinks(plain.slice(0, room), html).slice(0, max);

  if (html.trim()) {
    return withLinks(
      html
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/(p|div|tr|li|h[1-6])>/gi, "\n")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/[ \t]{2,}/g, " ")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
        .slice(0, room),
      html,
    ).slice(0, max);
  }
  return decodeBody(payload.body?.data);
}

function header(payload: any, name: string): string {
  const found = (payload?.headers ?? []).find(
    (h: any) => String(h.name).toLowerCase() === name.toLowerCase(),
  );
  return found?.value ?? "";
}

/** "Sarah Chen <sarah@target.com>" -> "sarah@target.com" */
export function parseAddress(raw: string): string {
  const match = String(raw ?? "").match(/<([^>]+)>/);
  return (match?.[1] ?? String(raw ?? "")).trim().toLowerCase();
}

export type FetchedMessage = {
  message_id: string;
  thread_id: string;
  from_addr: string;
  // The sender as the mail names it — "FirstEnergy Careers" — which is the
  // only place some portals say whose code this is.
  from_name?: string;
  to_addr: string;
  subject: string;
  body: string;
  received_at: string;
  /** Gmail's own Authentication-Results (the topmost one), for vcode.ts's sender check. */
  auth_results?: string;
};

/**
 * Recent inbox messages, in the shape ingestMessages() already expects.
 *
 * `query` is Gmail's own search syntax, which keeps the filtering on Google's
 * side: asking for the last two days costs one request instead of pulling a
 * mailbox and discarding most of it.
 */
export async function fetchMessages(
  supabase: any,
  query = "in:inbox newer_than:2d",
  max = 40,
): Promise<FetchedMessage[]> {
  const token = await getAccessToken(supabase);
  if (!token) return [];

  const list = await gmail(token, `/messages?q=${encodeURIComponent(query)}&maxResults=${max}`);
  const ids: string[] = (list.messages ?? []).map((m: any) => m.id);
  const out: FetchedMessage[] = [];

  // One request per message, so fifty messages read one at a time is fifty
  // round trips — slow enough on a phone to look broken. Ten at a time turns
  // that into five rounds, and allSettled keeps one unreadable message from
  // abandoning the sync.
  const BATCH = 10;
  for (let i = 0; i < ids.length; i += BATCH) {
    const settled = await Promise.allSettled(
      ids.slice(i, i + BATCH).map(async (id): Promise<FetchedMessage> => {
        const msg = await gmail(token, `/messages/${id}?format=full`);
        const payload = msg.payload;
        return {
          message_id: id,
          thread_id: msg.threadId,
          from_addr: parseAddress(header(payload, "From")),
          from_name: String(header(payload, "From") ?? "").replace(/<[^>]*>/g, " ").replace(/["']/g, "").trim().slice(0, 120),
          to_addr: parseAddress(header(payload, "To")),
          subject: header(payload, "Subject"),
          body: extractText(payload).slice(0, 20000),
          received_at: new Date(Number(msg.internalDate ?? Date.now())).toISOString(),
          auth_results: header(payload, "Authentication-Results").slice(0, 2000),
        };
      }),
    );
    for (const result of settled) {
      if (result.status === "fulfilled") out.push(result.value);
    }
  }
  return out;
}

/**
 * fc-resilience (mailcatchup.server.ts): every message id a search matches, page by page (Gmail answers at
 * most 500 a page), up to `cap`. Ids only: nothing of a message is read here.
 */
export async function listMessageIds(supabase: any, query: string, cap = 500): Promise<{ ids: string[]; more: boolean } | null> {
  const token = await getAccessToken(supabase);
  if (!token) return null;
  const ids: string[] = [];
  let page = "";
  for (;;) {
    const list = await gmail(token, `/messages?q=${encodeURIComponent(query)}&maxResults=${Math.min(500, cap)}${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`);
    for (const m of list.messages ?? []) ids.push(String(m.id));
    page = list.nextPageToken ?? "";
    if (!page) return { ids: ids.slice(0, cap), more: ids.length > cap };
    if (ids.length >= cap) return { ids: ids.slice(0, cap), more: true };
  }
}

/** fc-resilience: the given messages, read in full, in the shape ingestMessages() expects; an unreadable one is left out. */
export async function fetchMessagesById(supabase: any, ids: string[]): Promise<FetchedMessage[]> {
  const token = await getAccessToken(supabase);
  if (!token) return [];
  const out: FetchedMessage[] = [];
  const BATCH = 10;
  for (let i = 0; i < ids.length; i += BATCH) {
    const settled = await Promise.allSettled(
      ids.slice(i, i + BATCH).map(async (id): Promise<FetchedMessage> => {
        const msg = await gmail(token, `/messages/${id}?format=full`);
        const payload = msg.payload;
        return {
          message_id: id,
          thread_id: msg.threadId,
          from_addr: parseAddress(header(payload, "From")),
          from_name: String(header(payload, "From") ?? "").replace(/<[^>]*>/g, " ").replace(/["']/g, "").trim().slice(0, 120),
          to_addr: parseAddress(header(payload, "To")),
          subject: header(payload, "Subject"),
          body: extractText(payload).slice(0, 20000),
          received_at: new Date(Number(msg.internalDate ?? Date.now())).toISOString(),
        };
      }),
    );
    for (const r of settled) if (r.status === "fulfilled") out.push(r.value);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Verification codes
// ---------------------------------------------------------------------------

/**
 * Pull a one-time code out of an email body.
 *
 * Deliberately narrow. A recruiting inbox is full of numbers — salaries,
 * requisition ids, phone numbers, years — and typing a req number into a
 * verification box fails the signup silently. So a run of digits only counts
 * when the surrounding words say it is a code.
 */
export function extractCode(text: string): string | null {
  // A code is in the message's words, never in the addresses kept beneath them.
  const body = withoutLinks(text);

  const patterns: RegExp[] = [
    // The real Greenhouse message reads "Copy and paste this code into the
    // security code field on your application:" and then the digits. That
    // puts 29 characters between "security code" and the number — one short
    // of the 30 this allowed, so it passed by a single space. It is an HTML
    // email, and the whitespace left by converting one to text pushed the
    // same message to 31 and returned nothing. A limit that a real message
    // clears by one character is not a limit, it is a coincidence.
    // Oracle's reads "the one-time pass code: 478145".
    /\b(?:verification|security|confirmation|one[-\s]?time|access)\s+(?:pass\s*)?code[^0-9]{0,80}?(\d{4,8})\b/i,
    /\bpass\s*code[^0-9]{0,40}?(\d{4,8})\b/i,
    /\bcopy\s+and\s+paste\s+(?:this\s+)?code[^0-9]{0,80}?(\d{4,8})\b/i,
    /\bcode\s*(?:is|:)\s*(\d{4,8})\b/i,
    /\b(\d{4,8})\s+is\s+your\s+(?:verification|security|confirmation|one[-\s]?time)\s+code\b/i,
    /\benter\s+(?:the\s+|this\s+)?code[^0-9]{0,40}?(\d{4,8})\b/i,
    /\byour\s+code[^0-9]{0,40}?(\d{4,8})\b/i,
  ];

  for (const pattern of patterns) {
    const found = body.match(pattern);
    if (found?.[1]) return found[1];
  }
  return null;
}

/**
 * The most recent verification code sent by a portal.
 *
 * Scoped to the last fifteen minutes. A code from an hour ago has almost
 * certainly expired, and entering a stale one looks exactly like a wrong
 * password — the account gets locked rather than created.
 */
/** A company name reduced to what two spellings of it have in common. */
function companyKey(name?: string | null): string {
  return String(name ?? "")
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|limited|corp|corporation|co|plc|gmbh|holdings|group|the)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const GENERIC_NAME_WORD =
  /^(american|national|international|united|general|global|first|new|north|south|east|west|us|usa|company|companies|services|solutions|systems|health|healthcare|group|careers|jobs|bank|financial|energy|technologies|technology)$/;
/** The whole employer key, and its first word where that word names it alone (4+ letters, not a generic word). Pure. */
export function employerNames(key: string): string[] {
  const k = String(key ?? "").trim();
  if (!k) return [];
  const first = k.split(" ")[0] ?? "";
  return first !== k && first.length >= 4 && !GENERIC_NAME_WORD.test(first) ? [k, first] : [k];
}

export async function findVerificationCode(
  supabase: any,
  portalHost: string,
  company?: string | null,
  // Only messages received after this moment, when the caller knows it.
  since?: number | null,
): Promise<string | null> {
  const brand = portalHost
    .replace(/^(www|careers?|jobs|apply|myworkdayjobs)\./, "")
    .split(".")
    .filter((p) => p.length > 3 && !/^(com|org|net|wd\d+)$/.test(p))[0];

  // in:anywhere — ADP says of its own code "check Spam, Social, Promotions",
  // and a plain search leaves Spam out.
  const query = `in:anywhere newer_than:1h (${brand ?? portalHost} OR verification OR code)`;
  // Six newest, not fifteen. Each one is a full read, the applier asks every
  // ten seconds while it waits, and four applications wait at once: Google
  // answered "quota exceeded" and a code that had arrived could not be read.
  const messages = await fetchMessages(supabase, query, 6);
  // The number in the message and the employer's name in it are both read
  // below — from the body as well as the subject. What neither can say is
  // WHICH application a code belongs to when one employer has sent several:
  // AutoZone's all read "Confirm Your Identity for AutoZone" with six digits.
  // The time can. A code that arrived before this application asked for one
  // is not its code.
  const cutoff = Math.max(Date.now() - 15 * 60_000, since ?? 0);

  const found: { code: string; text: string; at: number }[] = [];
  for (const message of messages) {
    const at = new Date(message.received_at).getTime();
    if (at < cutoff) continue;
    const text = `${message.subject}\n${message.body}`;
    const code = extractCode(text);
    // Oracle's "Confirm your identity" names the employer nowhere but in
    // the sender's name; two of them a minute apart could not be told
    // apart, and neither application got its code.
    // Whose code it is, is read from the message's own words, as the code is.
    if (code) found.push({ code, text: `${message.from_name ?? ""}\n${withoutLinks(text)}`, at });
  }
  if (!found.length) return null;

  // Which of these is for THIS employer?
  //
  // Four workers apply in parallel and every Greenhouse form is on
  // job-boards.greenhouse.io, so the host tells them apart not at all: the
  // brand works out to "job-boards" for all four. Taking the newest code in
  // the window therefore hands the worker applying to Block whichever code
  // arrived last, which may be Airbnb's. A wrong code is not a near miss —
  // it reads as a failed verification on an application that had already
  // gone through.
  //
  // The employer is in the subject: "Security code for your application to
  // Block". Match on that.
  const want = companyKey(company);
  if (want) {
    // The whole name, or its first distinctive word (6 Dec 2026, a beta tester's inbox: "Marriott International"
    // against the sender "Marriott Careers", "Caesars Entertainment" against "Caesars Careers"; four Oracle
    // employers' codes at once, none tied to its employer by the whole name).
    const names = employerNames(want);
    const mine = found.filter((f) => {
      const text = companyKey(f.text);
      return names.some((n) => {
        const escaped = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`).test(text);
      });
    });
    const newest = mine.sort((a, b) => b.at - a.at)[0];
    if (newest) return newest.code;
  }

  // Nothing named this employer. One code in the window is unambiguous and
  // is almost certainly it. Several are not, and entering another
  // application's code is worse than entering none: this one can be finished
  // by hand, whereas a wrong code spends the attempt and tells the portal
  // the applicant failed verification.
  if (found.length === 1) return found[0]!.code;
  return null;
}

/** The first part of a host that names the employer ("comcast" of comcast.wd5.myworkdayjobs.com), past generic ones. Pure. */
export function employerWord(host: string): string {
  const parts = String(host ?? "").toLowerCase().replace(/^www\./, "").split(".").filter(Boolean);
  const generic = /^(careers?|jobs?|apply|recruiting|talent|hr|myjobs|join|work|wd\d+)$/;
  const word = parts.find((x) => !generic.test(x)) ?? parts[0] ?? "";
  return word.replace(/[^a-z0-9-]/g, "");
}

/**
 * The Gmail searches for a portal's emailed link, most specific first (Tim's and Linda's Workday applications,
 * 5 Dec 2026). The lookup used to read the eight newest messages of the last hour from the whole mailbox: with a
 * round under way those were "we saved a draft", "thank you for applying" and job alerts, the verification mail was
 * not among them, and reading eight whole messages on every check spent the mailbox's query allowance ("Quota
 * exceeded for quota metric 'Total Query Cost'"). Now: that employer's verification mail by name, then any recent
 * mail whose subject is a verification, a few at a time. Pure.
 */
export function verificationQueries(host: string, kind: "activate" | "reset" = "activate"): { q: string; max: number }[] {
  const word = employerWord(host);
  const what = kind === "reset" ? "(reset OR password)" : "(verify OR verification OR confirm OR activate OR activation)";
  const subject = kind === "reset" ? "subject:(reset OR password)" : 'subject:(verify OR verification OR confirm OR activate OR activation OR "candidate account")';
  const when = kind === "reset" ? "newer_than:1d" : "newer_than:2d";
  const out: { q: string; max: number }[] = [];
  if (word) out.push({ q: `in:anywhere ${when} ${word} ${what}`, max: 5 });
  out.push({ q: `in:anywhere ${when} ${subject}`, max: 12 });
  return out;
}

/** The link for a portal among messages, by the rules below; null where none. Pure. */
export function pickVerificationLink(
  messages: { subject: string; body: string; received_at: string }[],
  portalHost: string,
  cutoff: number,
  kind: "activate" | "reset" = "activate",
): string | null {
  const host = String(portalHost ?? "").toLowerCase().replace(/^www\./, "");
  if (!host) return null;
  // The tenant, e.g. "comcast" from comcast.wd115.myworkdayjobs.com — the
  // mail can arrive from a different Workday host than the one registered on.
  const tenant = host.split(".")[0] ?? "";
  const newest = [...messages].sort((a, b) => Date.parse(b.received_at) - Date.parse(a.received_at));
  for (const message of newest) {
    if (new Date(message.received_at).getTime() < cutoff) continue;
    const text = `${message.subject}\n${message.body}`;
    // Links in plain-text mail wrap across lines; join them back up before
    // matching or every URL is truncated at the first newline.
    const unwrapped = text.replace(/\r?\n(?=[^\s])/g, "");
    const urls = unwrapped.match(/https?:\/\/[^\s<>"')]+/g) ?? [];

    for (const raw of urls) {
      const url = raw.replace(/[.,;:]+$/, "");
      const lower = url.toLowerCase();
      if (!lower.includes(host) && !(tenant && lower.includes(tenant))) continue;
      // activate / verify / confirm is what these links are called; anything
      // else on that host is the posting itself or a privacy page.
      // A reset link is asked for by name and never returned otherwise: an
      // activation lookup must not open a link that changes a password.
      const isReset = /reset|forgot|password/i.test(lower.replace(host, ""));
      if (kind === "reset" ? !isReset : isReset) continue;
      if (kind !== "reset" && !/\/(activate|verify|confirm|activation|email-verif|verification)/i.test(lower)) continue;
      return url;
    }
  }
  return null;
}

/**
 * A portal's emailed activation or reset link, from the connected mailbox. An activation link is good for a day
 * (Workday: 24 hours), so one sent earlier is still found; a reset link only within `withinMinutes`.
 */
export async function findVerificationLink(
  supabase: any,
  portalHost: string,
  withinMinutes = 30,
  kind: "activate" | "reset" = "activate",
): Promise<string | null> {
  const host = String(portalHost ?? "").toLowerCase().replace(/^www\./, "");
  if (!host) return null;
  const cutoff = Date.now() - (kind === "reset" ? withinMinutes : Math.max(withinMinutes, 24 * 60)) * 60_000;
  for (const { q, max } of verificationQueries(host, kind)) {
    const messages = await fetchMessages(supabase, q, max);
    const url = pickVerificationLink(messages, host, cutoff, kind);
    if (url) return url;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

/**
 * A header value on one line (fc/sec). The address, the subject and the
 * thread reference come from the employer's own message: a line break in
 * any of them would add headers of the sender's choosing (a Bcc, another
 * To, a body) to the person's reply.
 */
export const oneLine = (value: string | null | undefined): string => String(value ?? "").replace(/[\r\n\u0000-\u001f\u007f]+/g, " ").trim();

/** RFC 2822, base64url, which is all the Gmail send endpoint accepts. */
export function buildRaw(to: string, subject: string, body: string, threadRef?: string): string {
  const lines = [`To: ${oneLine(to)}`, `Subject: ${encodeHeader(oneLine(subject))}`, "Content-Type: text/plain; charset=UTF-8"];
  // Without these the reply starts a new conversation rather than continuing
  // the recruiter's, which is how it gets lost.
  const ref = oneLine(threadRef);
  if (ref) {
    lines.push(`In-Reply-To: ${ref}`, `References: ${ref}`);
  }
  lines.push("", body);
  return Buffer.from(lines.join("\r\n"), "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function sendReply(
  supabase: any,
  opts: { to: string; subject: string; body: string; threadId?: string; messageIdHeader?: string },
): Promise<{ ok: boolean; error?: string }> {
  const token = await getAccessToken(supabase);
  if (!token) return { ok: false, error: "Gmail is not connected" };

  const subject = /^re:/i.test(opts.subject) ? opts.subject : `Re: ${opts.subject}`;
  try {
    const raw = buildRaw(opts.to, subject, opts.body, opts.messageIdHeader);
    const refused = await testSendRefusal(supabase, raw);
    if (refused) return { ok: false, error: refused };
    await gmail(token, "/messages/send", {
      method: "POST",
      body: JSON.stringify({
        raw,
        ...(opts.threadId ? { threadId: opts.threadId } : {}),
      }),
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e as Error).message).slice(0, 300) };
  }
}

/**
 * Whether the person has written in this conversation from their own Gmail
 * since `after` (a message in the thread carrying Gmail's SENT label, dated
 * at or after it). The inbox reading never stores sent mail, so a reply the
 * person wrote in Gmail itself is seen only here. Only labels and dates are
 * asked for (format=minimal), never a word of any message. Null when the
 * conversation cannot be read: the caller decides what that means.
 */
export async function answeredInGmail(supabase: any, threadId: string | null | undefined, after: string | null | undefined): Promise<boolean | null> {
  const since = Date.parse(String(after ?? ""));
  if (!threadId || !Number.isFinite(since)) return null;
  const token = await getAccessToken(supabase);
  if (!token) return null;
  try {
    const t = await gmail(token, `/threads/${encodeURIComponent(threadId)}?format=minimal`);
    const msgs: any[] = Array.isArray(t?.messages) ? t.messages : [];
    return msgs.some((m) => Array.isArray(m?.labelIds) && m.labelIds.includes("SENT") && Number(m.internalDate) >= since);
  } catch {
    return null;
  }
}

/**
 * The Message-ID header of a stored message, which a reply has to quote for
 * the recipient's mail program to file it under the same conversation.
 * Null when it cannot be read; the reply is then sent on the thread alone.
 */
export async function messageIdHeader(supabase: any, gmailId: string): Promise<string | null> {
  const token = await getAccessToken(supabase);
  if (!token || !gmailId) return null;
  try {
    const msg = await gmail(token, `/messages/${encodeURIComponent(gmailId)}?format=metadata&metadataHeaders=Message-ID`);
    const value = header(msg?.payload, "Message-ID");
    return value ? String(value).trim() : null;
  } catch {
    return null;
  }
}

/**
 * A plain message to the owner's own mailbox, and nowhere else.
 *
 * There is no address to pass: it goes to whoever the connected Gmail
 * account is. Used for the daily summary.
 */
export async function sendToSelf(
  supabase: any,
  subject: string,
  body: string,
): Promise<{ ok: boolean; error?: string }> {
  const token = await getAccessToken(supabase);
  if (!token) return { ok: false, error: "Gmail is not connected" };
  try {
    const me = await gmail(token, "/profile");
    const to = typeof me?.emailAddress === "string" ? me.emailAddress : "";
    if (!to) return { ok: false, error: "could not read the connected address" };
    const raw = buildRaw(to, subject.replace(/[\r\n]+/g, " ").slice(0, 150), body);
    const refused = await testSendRefusal(supabase, raw);
    if (refused) return { ok: false, error: refused };
    await gmail(token, "/messages/send", {
      method: "POST",
      body: JSON.stringify({ raw }),
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e as Error).message).slice(0, 300) };
  }
}

// ---------------------------------------------------------------------------
// Sending a new message with a file attached
// ---------------------------------------------------------------------------

const b64url = (buf: Buffer) =>
  buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** A header value with anything outside ASCII encoded, as mail requires. */
function encodeHeader(value: string): string {
  return /^[\x20-\x7e]*$/.test(value)
    ? value
    : `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

/**
 * RFC 2822 with one attachment: a plain-text part and the file, base64 in
 * lines of 76 as the standard asks.
 */
export function buildRawWithAttachment(
  to: string,
  subject: string,
  body: string,
  attachment: { filename: string; mime: string; base64: string },
  cc?: string | null,
  threadRef?: string | null,
): string {
  const boundary = `ap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const name = oneLine(attachment.filename).replace(/"/g, "").slice(0, 120) || "Resume.pdf";
  const file = attachment.base64.replace(/[^A-Za-z0-9+/=]/g, "").replace(/(.{76})/g, "$1\r\n");
  const lines = [
    `To: ${oneLine(to)}`,
    ...(oneLine(cc) ? [`Cc: ${oneLine(cc)}`] : []),
    `Subject: ${encodeHeader(oneLine(subject))}`,
    ...(oneLine(threadRef) ? [`In-Reply-To: ${oneLine(threadRef)}`, `References: ${oneLine(threadRef)}`] : []),
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(body, "utf8").toString("base64").replace(/(.{76})/g, "$1\r\n"),
    "",
    `--${boundary}`,
    `Content-Type: ${oneLine(attachment.mime)}; name="${name}"`,
    `Content-Disposition: attachment; filename="${name}"`,
    "Content-Transfer-Encoding: base64",
    "",
    file,
    "",
    `--${boundary}--`,
    "",
  ];
  return b64url(Buffer.from(lines.join("\r\n"), "utf8"));
}

/** The address of the connected mailbox itself. */
export async function ownAddress(supabase: any): Promise<string | null> {
  const token = await getAccessToken(supabase);
  if (!token) return null;
  try {
    const me = await gmail(token, "/profile");
    return typeof me?.emailAddress === "string" ? me.emailAddress : null;
  } catch {
    return null;
  }
}

/** A new message, not a reply, with one file attached. */
export async function sendWithAttachment(
  supabase: any,
  opts: {
    to: string;
    subject: string;
    body: string;
    attachment: { filename: string; mime: string; base64: string };
    cc?: string | null;
    threadId?: string | null;
    messageIdHeader?: string | null;
  },
): Promise<{ ok: boolean; error?: string }> {
  const token = await getAccessToken(supabase);
  if (!token) return { ok: false, error: "Gmail is not connected" };
  try {
    const raw = buildRawWithAttachment(opts.to, opts.subject, opts.body, opts.attachment, opts.cc, opts.messageIdHeader);
    const refused = await testSendRefusal(supabase, raw);
    if (refused) return { ok: false, error: refused };
    const payload: Record<string, string> = { raw };
    if (opts.threadId) payload["threadId"] = opts.threadId;
    await gmail(token, "/messages/send", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e as Error).message).slice(0, 300) };
  }
}
