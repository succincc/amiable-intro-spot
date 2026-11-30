/* eslint-disable @typescript-eslint/no-explicit-any */
// ============================================================================
// assessfill.server.ts — the backfill of open assessments from the person's
// own stored mail (assessfill.ts says what), run inside the assessment
// agent's hourly pass (assessagent.server.ts) for one person at a time.
//
//   1. Invitations stored before the address behind an HTML button was kept
//      (no "[Links in this message]" section): each is read again from the
//      person's Gmail ONCE, by its own id, with the read-only access the
//      mailbox reading already has, and its stored text is replaced by the
//      same text with its links beneath (or a note that it has none, so it
//      is never read again). Three a pass at most; only invitations of
//      assessments still open and lacking a link or a date.
//   2. Each open record: what it lacks and the mail says (refill).
//
// Idempotent: it fills only what is empty, and a message carries its links
// section after the first reading. Nothing is sent anywhere, nothing is
// given to a model, and no record is ever made the form engine's from here.
// What comes back is counts.
// ============================================================================

import { googleBase } from "@/lib/testfence";
import { ABOUT_ASSESSMENT, refill, type FillMail } from "@/lib/assessfill";
import { LINKS_MARK } from "@/lib/maillinks";

/** Invitations read again from Gmail in one pass, at most. */
export const RELINK_MOST = 3;

export type FillCounts = { relinked: number; filled: number; fields: Record<string, number>; /** The mail read, for the agent's own check of what was done. */ mail: FillMail[] };

/** One message's text as the mail reader now keeps it (links beneath), from Gmail by its id; null on any doubt. */
async function readAgain(supabase: any, gmailId: string): Promise<string | null> {
  try {
    const { getAccessToken } = await import("@/lib/google.server");
    const { extractText } = await import("@/lib/gmail.server");
    const token = await getAccessToken(supabase);
    if (!token) return null;
    const res = await fetch(`${googleBase("https://gmail.googleapis.com/gmail/v1/users/me", "GMAIL_STANDIN_URL")}/messages/${encodeURIComponent(gmailId)}?format=full`, {
      signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const msg = await res.json();
    return extractText(msg?.payload).slice(0, 20000);
  } catch {
    return null;
  }
}

/**
 * Read again, once each, the stored invitations that have no links section.
 * `read` is the Gmail reader (given in tests). Returns how many were stored again.
 */
export async function relinkInvitations(supabase: any, invites: any[], read: (id: string) => Promise<string | null> = (id) => readAgain(supabase, id)): Promise<number> {
  let n = 0;
  for (const e of invites.filter((x) => x?.message_id && typeof x.body === "string" && !x.body.includes(LINKS_MARK)).slice(0, RELINK_MOST)) {
    const text = await read(String(e.message_id));
    if (text === null) continue;
    // The same words, read the way new mail is; a message with no links says so, so it is never read again.
    const body = text.includes(LINKS_MARK) ? text : `${text.trimEnd()}${LINKS_MARK}(none)`;
    // By its id alone: a filter on the whole old text would put it in the request's address.
    const { data, error } = await supabase.from("emails").update({ body }).eq("message_id", e.message_id).select("message_id");
    if (!error && data?.length) {
      e.body = body;
      n++;
    }
  }
  return n;
}

/**
 * Fill each open record from the stored mail: what it lacks only. `open` is
 * the agent's own list of open records (changed in place, so the rest of its
 * pass sees what was filled); `invites` its invitations by message id;
 * `related` the rest of the mail it read (conversations, provider mail);
 * mail about the same applications is read here.
 */
export async function backfillAssessments(
  supabase: any,
  open: any[],
  inviteOf: Map<string, any>,
  related: any[],
  opts: { zone: string; now: Date; own?: string | undefined; read?: ((id: string) => Promise<string | null>) | undefined },
): Promise<FillCounts> {
  const out: FillCounts = { relinked: 0, filled: 0, fields: {}, mail: [] };
  if (!open.length) return out;
  const needs = open.filter((a) => !a.link || !a.due_at || !a.provider_key || !a.test_kind || a.test_kind === "unknown");

  // 1. Invitations stored before links were kept, read again once.
  const stale = needs.filter((a) => !a.link || !a.due_at).map((a) => inviteOf.get(a.message_id)).filter(Boolean);
  if (stale.length) out.relinked = await relinkInvitations(supabase, stale, opts.read).catch(() => 0);

  // 2. Mail about the same applications, besides the conversations the agent read.
  const jobIds = [...new Set(open.map((a) => a.job_id).filter(Boolean))];
  const since = new Date(Math.min(...open.map((a) => Date.parse(a.invited_at) || opts.now.getTime())) - 86_400_000).toISOString();
  // Light rows first (no text); the text only of those whose subject is
  // about an assessment, twenty at most: this runs every hour for everybody,
  // and the free plan's egress is shared.
  const { data: lightJobs } = jobIds.length
    ? await supabase.from("emails").select("message_id, thread_id, job_id, direction, from_addr, subject, received_at").in("job_id", jobIds).eq("direction", "in").gte("received_at", since).limit(300)
    : { data: [] };
  const wanted = (lightJobs ?? []).filter((m: any) => ABOUT_ASSESSMENT.test(String(m.subject ?? ""))).map((m: any) => String(m.message_id)).slice(0, 20);
  const { data: aboutJobs } = wanted.length
    ? await supabase.from("emails").select("message_id, thread_id, job_id, direction, from_addr, subject, body, received_at").in("message_id", wanted).limit(wanted.length)
    : { data: [] };
  const pool = new Map<string, FillMail>();
  for (const m of [...(aboutJobs ?? []), ...related]) if (m?.message_id && !pool.has(String(m.message_id))) pool.set(String(m.message_id), m);
  out.mail = [...pool.values()];

  for (const a of needs) {
    const invite = inviteOf.get(a.message_id) ?? null;
    const mine = [...pool.values()].filter((m) => (a.job_id && m.job_id === a.job_id) || (invite?.thread_id && m.thread_id === invite.thread_id));
    const f = refill(a, invite, mine, { zone: opts.zone, now: opts.now, own: opts.own });
    // Done is the agent's own to settle (it also resumes the application); only the record's gaps are filled here.
    const patch = { ...f.patch };
    delete patch["status"];
    delete patch["completed_at"];
    delete patch["completed_by"];
    const fields = f.filled.filter((k) => k !== "done");
    if (!fields.length) continue;
    if (patch["due_at"]) patch["due_from"] = "stated";
    let { data, error } = await supabase.from("assessments").update(patch).eq("id", a.id).in("status", ["invited", "reminded"]).select("id");
    // Before 20261130222000 there is no due_from column: the rest is kept without it.
    if (error && /due_from/.test(String(error.message ?? ""))) {
      delete patch["due_from"];
      ({ data, error } = await supabase.from("assessments").update(patch).eq("id", a.id).in("status", ["invited", "reminded"]).select("id"));
    }
    if (error || !data?.length) continue;
    Object.assign(a, patch);
    out.filled++;
    for (const k of fields) out.fields[k] = (out.fields[k] ?? 0) + 1;
  }
  return out;
}

/** Later mail about the same application that says the assessment was done (refill's own reading), for the agent's step 5. */
export function doneInMail(a: any, invite: any, related: FillMail[], opts: { zone: string; now: Date; own?: string | undefined }): { at: string; by: string } | null {
  const mine = related.filter((m) => (a.job_id && m.job_id === a.job_id) || (invite?.thread_id && m.thread_id === invite.thread_id));
  const f = refill({ ...a, link: a.link ?? "x", due_at: a.due_at ?? "x", provider_key: a.provider_key ?? "x", test_kind: a.test_kind ?? "x" }, invite, mine, opts);
  return f.patch["status"] === "completed" ? { at: String(f.patch["completed_at"]), by: String(f.patch["completed_by"]) } : null;
}
