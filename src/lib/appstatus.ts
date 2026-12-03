// What the Applications page calls each job, in plain words.
//
// An application is something that was sent: a job with applied_at, or one the
// employer has since answered (interview, offer). An attempt (queued,
// applying, failed, skipped, a form that stopped half-way) is never counted
// as an application; a job that stopped and needs the person is listed apart,
// as "Needs you", and is not counted either. "Sent, awaiting confirmation" and
// "Confirmed" are kept apart: only a confirmation the mailbox reader matched
// (confirm_state = 'confirmed') is called confirmed.

export type AppStage =
  "needs_you" | "awaiting" | "confirmed" | "interview" | "offer" | "not_selected";

export type AppJob = {
  status: string | null;
  applied_at: string | null;
  confirm_state: string | null;
};

export const STAGE_WORDS: Record<AppStage, string> = {
  needs_you: "Needs you",
  awaiting: "Sent, awaiting confirmation",
  confirmed: "Confirmed",
  interview: "Interview",
  offer: "Offer",
  not_selected: "Not selected",
};

/** The order the filters and summary show. */
export const STAGE_ORDER: readonly AppStage[] = [
  "needs_you",
  "awaiting",
  "confirmed",
  "interview",
  "offer",
  "not_selected",
];

/** The stage of one job, or null when it is not an application (and not waiting on the person). */
export function stageOf(j: AppJob): AppStage | null {
  const status = String(j.status ?? "");
  if (status === "offer") return "offer";
  if (status === "interview") return "interview";
  const sent = Boolean(j.applied_at);
  if (status === "rejected") return sent ? "not_selected" : null;
  if (status === "needs_help")
    return sent ? (j.confirm_state === "confirmed" ? "confirmed" : "awaiting") : "needs_you";
  if (!sent) return null;
  return j.confirm_state === "confirmed" ? "confirmed" : "awaiting";
}

/** Whether a stage counts as an application sent (needs_you never does). */
export const isApplication = (s: AppStage | null): boolean => s !== null && s !== "needs_you";

/**
 * The PostgREST filter that reads exactly the jobs stageOf can place: sent
 * ones, interviews, offers and those waiting on the person.
 */
export const APPLICATIONS_FILTER = "applied_at.not.is.null,status.in.(interview,offer,needs_help)";

/** Why a job is waiting on the person, in plain words (the same wording as the Jobs page). */
export const HELP_WORDS: Record<string, string> = {
  no_form: "No application form on this page",
  captcha: "A human check stopped us; apply yourself",
  login: "This employer requires signing in; apply yourself",
  incomplete: "Waiting on an answer from you",
  unknown_question: "Waiting on an answer from you",
  private_detail: "Needs a personal detail only you can enter",
  email_verification: "Waiting on an email verification code",
  assessment: "Employer sent an assessment for you to complete",
  unconfirmed: "Submitted, but no confirmation was seen",
  interrupted: "Stopped before finishing; check whether it was sent",
  apply_yourself: "Apply on the job board yourself",
  error: "Could not submit automatically",
  dry_run: "Checked in test mode only",
  submitting: "Submitting application",
};
