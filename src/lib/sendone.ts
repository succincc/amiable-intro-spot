// "Send this application": one application a person authorizes on its own, sent even while their autopilot is off
// (beta acceptance, Question Zero continuation). The engine's side is apply.mjs ONE_OFF; the key and the lapse are
// the same there (a unit check holds them equal). Pure: shared by the server and the page.

/** jobs.reoffered_for for an application the person authorized on its own (apply.mjs ONE_OFF_KEY). */
export const ONE_OFF_KEY = "member_go";
/** How long an authorization stands before it lapses (apply.mjs ONE_OFF_HOURS). */
export const ONE_OFF_HOURS = 24;

/** Hiring systems every real round holds (apply.yml HOLD_SYSTEMS): their Submit meets a picture challenge. */
export const HELD_SYSTEMS = ["ashby", "bamboohr", "jazzhr"];
/** No hiring system named: an employer's own site, which every real round holds (apply.mjs OWN_SITE_HOLD). */
const OWN_SITE = /^(|none|jobposting|unknown|other|custom|site|employer_site)$/;

export type SendOneRow = {
  status?: string | null;
  ats?: string | null;
  help_reason?: string | null;
  applied_at?: string | null;
  submitted_at?: string | null;
  confirm_state?: string | null;
  send_hold?: unknown;
  reoffered_for?: string | null;
  reoffered_at?: string | null;
};

export type SendOneVerdict = { may: true; pending: boolean } | { may: false; why: string };

/** Statuses an application may be sent from on its own: held for the person, or waiting in the queue. */
const FROM = new Set(["needs_help", "review", "queued"]);
/** What says Submit was or may have been pressed: never sent again. */
const PRESSED = new Set(["unconfirmed", "interrupted", "submitting", "pressing"]);

/** Whether this application may be authorized now, or is already authorized and waiting. Pure. */
export function sendOneVerdict(
  row: SendOneRow | null | undefined,
  now = Date.now(),
): SendOneVerdict {
  if (!row) return { may: false, why: "That application was not found." };
  if (row.applied_at || row.submitted_at || row.confirm_state)
    return { may: false, why: "This application has already been sent." };
  if (PRESSED.has(String(row.help_reason ?? "")) || row.send_hold)
    return {
      may: false,
      why: "This one may already have gone out, so it is never sent again. Check your email for the employer's confirmation.",
    };
  if (row.status === "applying")
    return { may: false, why: "This application is being sent right now." };
  if (!FROM.has(String(row.status ?? "")))
    return { may: false, why: "This application is no longer open." };
  const ats = String(row.ats ?? "")
    .toLowerCase()
    .trim();
  if (HELD_SYSTEMS.includes(ats) || OWN_SITE.test(ats))
    return {
      may: false,
      why: "ApplyNow does not send applications on this site by itself yet. Open the posting and apply there.",
    };
  return { may: true, pending: isPending(row, now) };
}

/** Whether the person's authorization is on this row and has not lapsed. Pure. */
export function isPending(row: SendOneRow | null | undefined, now = Date.now()): boolean {
  if (!row || row.reoffered_for !== ONE_OFF_KEY || row.status !== "queued") return false;
  const at = Date.parse(String(row.reoffered_at ?? ""));
  return Number.isFinite(at) && now - at <= ONE_OFF_HOURS * 3_600_000;
}
