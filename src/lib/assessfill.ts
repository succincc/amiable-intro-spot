// ============================================================================
// assessfill.ts — what an assessment's record lacks and the person's own
// stored mail says: the link, the due date, the provider, the kind, and
// whether it was done.
//
// Production (30 Nov, assessreport): 15 assessments in 60 days, none with a
// due date on record, two with no link. Nine were recorded where an
// application stopped at the employer's own assessment step (source
// "portal"): their record has the posting's address and nothing else, while
// the employer's invitation, when one came, was filed under the same
// application. Six came by email; two of those were stored before the
// address behind an HTML button was kept (maillinks.ts), so their stored
// text names no place to go.
//
// `refill` reads, in order, the invitation itself, then later mail in its
// conversation or about the same application that is itself about an
// assessment (an invitation, a reminder, a provider's message), and fills
// only what the record lacks:
//
//   link       the first place to go any of them names (assessmentLink)
//   due        the EARLIEST time any of them puts to the reader, each read
//              from when it arrived (deadlineOf); never one before the
//              invitation, and never the employer's own promise
//   provider   from the link, the sender, or the words (providerOf)
//   kind       where the record says unknown (testKindOf), never a factual
//              questionnaire (only the invitation itself, read by the
//              agent's own pass, may send one to the form engine)
//   done       a later message in the conversation, about the application,
//              or from its provider, that says it was completed
//              (assessmentDone: a reminder is never a finish)
//
// It never replaces what the record holds, never reads anyone else's mail
// (it is handed the person's own rows), and is idempotent: a second run over
// the same rows fills nothing. The employer's words are data, matched by
// fixed rules; nothing here is handed to a model. Pure, relative imports
// only, so the reporter counts with the same code.
// ============================================================================

import { providerOf, testKindOf, type TestKind } from "./assessagent.ts";
import { assessmentDone } from "./assessment.ts";
import { deadlineOf } from "./deadline.ts";
import { assessmentLink } from "./moments.ts";

export type FillMail = {
  message_id: string;
  thread_id?: string | null;
  job_id?: string | null;
  direction?: string | null;
  from_addr?: string | null;
  subject?: string | null;
  body?: string | null;
  received_at?: string | null;
};

export type FillRecord = {
  id?: string;
  job_id?: string | null;
  message_id: string;
  source?: string | null;
  link?: string | null;
  due_at?: string | null;
  due_text?: string | null;
  provider?: string | null;
  provider_key?: string | null;
  test_kind?: string | null;
  kind?: string | null;
  status?: string | null;
  invited_at?: string | null;
};

export type Fill = {
  patch: Record<string, unknown>;
  /** What was filled, in words of this program's own, for the counts. */
  filled: Array<"link" | "due" | "provider" | "kind" | "done">;
  /** Where each came from. */
  from: Record<string, "invitation" | "later_mail">;
};

const ms = (iso: string | null | undefined) => {
  const t = Date.parse(String(iso ?? ""));
  return Number.isFinite(t) ? t : NaN;
};

/**
 * Kinds the form engine may be sent to (a factual questionnaire): never
 * filled from here. Only the invitation itself, read by the agent's own pass,
 * says that; a kind first read in other mail stays the person's.
 */
const ENGINE_KINDS = new Set<string>(["screening_questionnaire"]);

/** A message that is itself about an assessment: its subject or words say so. */
export const ABOUT_ASSESSMENT = /\b(?:assessment|skills? test|questionnaire|survey|online test|coding (?:challenge|test)|video interview|one[- ]way interview|hirevue|evaluation|exercise|challenge)\b/i;

/**
 * What to fill on one record from the person's own stored mail. `invite` is
 * the message the record was made from (null for one recorded at the
 * employer's own page); `related` is the rest: its conversation, mail about
 * the same application, and mail from its provider. `own` is the person's
 * address: what they or this program sent is never read as the employer's.
 */
export function refill(a: FillRecord, invite: FillMail | null, related: FillMail[], opts: { zone: string; now: Date; own?: string | undefined }): Fill {
  const out: Fill = { patch: {}, filled: [], from: {} };
  const own = String(opts.own ?? "").toLowerCase();
  const invited = ms(a.invited_at) || ms(invite?.received_at) || opts.now.getTime();
  const theirs = (m: FillMail) =>
    m.direction !== "out" &&
    !(own && String(m.from_addr ?? "").toLowerCase().includes(own)) &&
    !/^\s*(?:applypilot|applynow):/i.test(String(m.subject ?? ""));
  const text = (m: FillMail) => `${m.subject ?? ""}\n${m.body ?? ""}`;
  // Later mail that is about an assessment, from the day before the record (an
  // invitation can arrive just before the application's page stops) to now.
  const seen = new Set<string>([String(a.message_id), String(invite?.message_id ?? "")]);
  const later = related
    .filter((m) => m && !seen.has(String(m.message_id)) && theirs(m))
    .filter((m) => {
      const t = ms(m.received_at);
      return Number.isFinite(t) && t >= invited - 86_400_000 && t <= opts.now.getTime();
    })
    .filter((m) => ABOUT_ASSESSMENT.test(text(m)))
    .sort((x, y) => ms(x.received_at) - ms(y.received_at));
  const sources: Array<{ m: FillMail; where: "invitation" | "later_mail" }> = [
    ...(invite && theirs(invite) ? [{ m: invite, where: "invitation" as const }] : []),
    ...later.map((m) => ({ m, where: "later_mail" as const })),
  ];
  const open = a.status === "invited" || a.status === "reminded";

  // The link.
  let link = a.link ?? null;
  if (!link) {
    for (const s of sources) {
      const l = assessmentLink(text(s.m));
      if (l && /^https:\/\//i.test(l) && l.length <= 2000) {
        link = l;
        out.patch["link"] = l;
        out.filled.push("link");
        out.from["link"] = s.where;
        break;
      }
    }
  }

  // The due date: the earliest any of them states, after the invitation.
  if (!a.due_at && open) {
    let best: { at: Date; text: string; where: "invitation" | "later_mail" } | null = null;
    for (const s of sources) {
      const got = new Date(ms(s.m.received_at) || invited);
      const d = deadlineOf(text(s.m), got, opts.zone);
      if (!d?.at || !(d.at.getTime() > invited) || d.at.getTime() - got.getTime() > 120 * 86_400_000) continue;
      if (!best || d.at.getTime() < best.at.getTime()) best = { at: d.at, text: d.text, where: s.where };
    }
    if (best) {
      out.patch["due_at"] = best.at.toISOString();
      if (!a.due_text) out.patch["due_text"] = best.text.slice(0, 120);
      out.filled.push("due");
      out.from["due"] = best.where;
    }
  }

  // The provider, and the kind.
  let provider = null as ReturnType<typeof providerOf>;
  if (!a.provider_key) {
    for (const s of [{ m: null as FillMail | null, where: "invitation" as const }, ...sources]) {
      provider = providerOf({ link, from: s.m?.from_addr ?? null, text: s.m ? text(s.m) : "" });
      if (provider) {
        out.patch["provider_key"] = provider.key;
        if (!a.provider) out.patch["provider"] = provider.name;
        out.filled.push("provider");
        out.from["provider"] = s.m ? s.where : "invitation";
        break;
      }
    }
  }
  if (!a.test_kind || a.test_kind === "unknown") {
    for (const s of sources) {
      const k: TestKind = testKindOf(text(s.m), provider, null);
      if (k !== "unknown" && !ENGINE_KINDS.has(k)) {
        out.patch["test_kind"] = k;
        out.filled.push("kind");
        out.from["kind"] = s.where;
        break;
      }
    }
    if (!out.patch["test_kind"] && provider && !ENGINE_KINDS.has(provider.kind)) {
      out.patch["test_kind"] = provider.kind;
      out.filled.push("kind");
      out.from["kind"] = "invitation";
    }
  }

  // Done: a later message that says so.
  if (open) {
    const done = later.find((m) => ms(m.received_at) > invited && assessmentDone(m.subject, m.body));
    if (done) {
      out.patch["status"] = "completed";
      out.patch["completed_at"] = new Date(Math.min(ms(done.received_at), opts.now.getTime())).toISOString();
      out.patch["completed_by"] = provider && provider.hosts.some((h) => String(done.from_addr ?? "").toLowerCase().includes(h)) ? "provider_email" : "employer_email";
      out.filled.push("done");
      out.from["done"] = "later_mail";
    }
  }
  return out;
}
