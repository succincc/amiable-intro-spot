// ============================================================================
// mailstatus.ts — which application a decisive message belongs to, and what
// it may do to that application's status.
//
// A rejection moves an application to "rejected"; filed under the wrong
// application, it closes a live one. So a rejection (or a withdrawn job) is
// given an application only on firm evidence, in this order:
//
//   thread        the same Gmail conversation already holds exactly one
//                 application (at that employer)
//   requisition   the message quotes the application's requisition number
//   title         the message names the application's title, and only one
//                 application at the employer has it
//   only          the employer has exactly one application
//
// Otherwise it stays with no application ("several applications at this
// employer, the message names none"): visibly incomplete, never quietly
// wrong.
//
// STATUS PRECEDENCE. offer > interview > rejected > applied / waiting.
//
//   - A rejection never touches an offer.
//   - A rejection for the SAME application that arrived after every interview
//     or offer message of that application, and after it was last moved to
//     interview, closes it: a rejection after interview. One that arrived
//     before is older news and changes nothing.
//   - A rejection for another application never touches this one: it is
//     never given this application (above).
//   - Only an application that was sent (applied, waiting, interview) is
//     moved; anything else is left as it is.
//
// The database applies the same rule (sync_job_from_email, migration
// 20261201160000); rejectaudit.mjs applies it to mail already on file.
// Pure: no database, no clock.
// ============================================================================

import { matchJob, requisitionIds, sameEmployer } from "./classify.server.ts";
import { joinedName, placeReceipt } from "./receiptmatch.ts";
import { withoutLinks } from "./maillinks.ts";

export type App = {
  id: string;
  company?: string | null;
  title?: string | null;
  url?: string | null;
  status?: string | null;
  applied_at?: string | null;
  submitted_at?: string | null;
  ats?: string | null;
  location?: string | null;
};
export type Mail = {
  message_id: string;
  thread_id?: string | null;
  job_id?: string | null;
  from_addr?: string | null;
  subject?: string | null;
  body?: string | null;
  received_at?: string | null;
  category?: string | null;
};
export type Basis = "thread" | "requisition" | "title" | "only";
export type Placement = { id: string | null; basis: Basis | null; why: string; candidates: number };

const t = (iso?: string | null) => {
  const x = Date.parse(String(iso ?? ""));
  return Number.isFinite(x) ? x : NaN;
};

/** A title as an employer writes it: no "(Remote)", no " - Austin, TX", no requisition number. */
export function coreTitle(title?: string | null): string {
  return String(title ?? "")
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/\s[-–—|,]\s.*$/, " ")
    .replace(/\b(?:j?r|req(?:uisition)?|job[\s_-]?id)[\s#:_-]{0,3}\d{4,}\b/g, " ")
    .replace(/[^a-z0-9+#&/ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const flat = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9+#&/ ]+/g, " ")
    .replace(/\s+/g, " ");

/** The applications at the employer a message is from or names: by the matchers' own rules. */
export function employerOf(mail: Mail, apps: App[]): App[] {
  const best =
    matchJob(mail, apps) ??
    placeReceipt(mail, apps, { byNameOnly: true, withinDays: 3650 })?.id ??
    null;
  const anchor = best ? apps.find((a) => a.id === best) : null;
  if (!anchor) return [];
  const key = joinedName(anchor.company);
  return apps.filter(
    (a) =>
      a.id === anchor.id ||
      sameEmployer(a.company, anchor.company) ||
      (key.length >= 4 && joinedName(a.company) === key),
  );
}

/**
 * The one application a decisive message is about, on firm evidence only.
 * `threadJobs`: the applications other messages of its conversation are filed under.
 */
export function placeDecisive(mail: Mail, apps: App[], threadJobs: string[] = []): Placement {
  const group = employerOf(mail, apps);
  const inThread = [...new Set(threadJobs.filter(Boolean))];
  // The conversation, where it holds one application and that one is at this employer (or no employer is named).
  if (inThread.length === 1) {
    const held = apps.find((a) => a.id === inThread[0]);
    if (held && (!group.length || group.some((g) => g.id === held.id)))
      return {
        id: held.id,
        basis: "thread",
        why: "the conversation's own application",
        candidates: Math.max(1, group.length),
      };
  }
  if (!group.length)
    return { id: null, basis: null, why: "names no employer applied to", candidates: 0 };
  const words = `${mail.subject ?? ""}\n${withoutLinks(mail.body).slice(0, 6000)}`;
  // The requisition number quoted.
  {
    const said = new Set<string>();
    for (const m of words.matchAll(
      /(?:^|[^a-z0-9])(?:j?r|req(?:uisition)?|job[\s_-]?id|job\s+(?:number|no\.?))[\s#:._-]{0,3}(\d{4,})(?![0-9])/gi,
    ))
      said.add(String(Number(m[1])));
    if (said.size) {
      const hits = group.filter((a) => requisitionIds(a).some((id) => said.has(id)));
      if (hits.length === 1)
        return {
          id: hits[0]!.id,
          basis: "requisition",
          why: "quotes its requisition number",
          candidates: group.length,
        };
    }
  }
  // The title named, where only one application at the employer has it.
  {
    const hay = flat(words);
    const named = group.filter((a) => {
      const full = flat(String(a.title ?? "")).trim();
      const core = coreTitle(a.title);
      return (full.length >= 8 && hay.includes(full)) || (core.length >= 8 && hay.includes(core));
    });
    const titles = new Set(named.map((a) => coreTitle(a.title)));
    if (
      named.length === 1 ||
      (named.length > 1 &&
        titles.size === 1 &&
        group.filter((a) => coreTitle(a.title) === [...titles][0]).length === 1)
    )
      return { id: named[0]!.id, basis: "title", why: "names its title", candidates: group.length };
    if (named.length > 1) {
      // Several applications at the employer with the title it names: one
      // is still placed where the message also names what tells it from the
      // others: its employer's full name as written on it (the others' not),
      // or its place (fc/sec, R4). Two the message cannot tell apart stay
      // with none: never a guess.
      const padded = ` ${hay} `;
      const says = (phrase: string) => phrase.length >= 4 && padded.includes(` ${phrase} `);
      const fullName = (a: App) => flat(String(a.company ?? "")).trim();
      const place = (a: App) => flat(String(a.location ?? "").split(",")[0] ?? "").trim();
      for (const [evidence, of] of [
        ["its employer's full name", fullName],
        ["its location", place],
      ] as const) {
        const told = named.filter((a) => says(of(a)));
        const distinct = new Set(named.map(of)).size === named.length;
        if (told.length === 1 && distinct)
          return {
            id: told[0]!.id,
            basis: "title",
            why: `names its title and ${evidence}`,
            candidates: group.length,
          };
      }
      return {
        id: null,
        basis: null,
        why: "names a title several applications at this employer share",
        candidates: group.length,
      };
    }
  }
  if (group.length === 1)
    return {
      id: group[0]!.id,
      basis: "only",
      why: "the only application at this employer",
      candidates: 1,
    };
  return {
    id: null,
    basis: null,
    why: "several applications at this employer, the message names none",
    candidates: group.length,
  };
}

export type Ruling =
  { to: "rejected"; from: string; afterInterview: boolean } | { to: null; held: string };

/**
 * What a rejection received at `at` may do to an application, by the
 * precedence above. `history`: the application's other inbound messages
 * (category, received_at); `interviewAt`: when it was last moved to
 * interview (job_events), where known.
 */
export function ruling(
  app: Pick<App, "status"> | null | undefined,
  at: string | null | undefined,
  history: Array<{
    category?: string | null;
    received_at?: string | null;
    message_id?: string | null;
  }> = [],
  interviewAt: string | null = null,
  self: string | null = null,
  strong = true,
): Ruling {
  if (!app) return { to: null, held: "no application" };
  const status = String(app.status ?? "");
  if (status === "offer") return { to: null, held: "an offer stands" };
  if (status === "rejected") return { to: null, held: "already rejected" };
  if (status === "applied" || status === "needs_help")
    return { to: "rejected", from: status, afterInterview: false };
  if (status === "interview") {
    // Only a strongly worded rejection closes an interview (classify.server.ts REJECT_SOFT).
    if (!strong)
      return { to: null, held: "a softer wording against an interview: left for the person" };
    const when = t(at);
    const later = [
      ...history
        .filter(
          (h) =>
            (h.category === "interview" || h.category === "offer") &&
            (!self || h.message_id !== self),
        )
        .map((h) => t(h.received_at)),
      t(interviewAt),
    ].filter((x) => Number.isFinite(x));
    if (!Number.isFinite(when)) return { to: null, held: "the rejection's time is not known" };
    if (later.some((x) => x >= when)) return { to: null, held: "older than the interview" };
    return { to: "rejected", from: status, afterInterview: true };
  }
  return { to: null, held: "not an application that was sent" };
}
