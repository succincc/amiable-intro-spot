// What the Applications page calls each application, in plain words.
//
// An application is a posting ApplyNow actually sent: status applied,
// interview, offer or rejected, with applied_at set, and not one the person
// sent themselves (apply_mode by_hand) or found already with the employer
// (found_applied). That is exactly what Home counts (homestats.ts), so the two
// pages always agree. Everything else is not an application: a posting parked
// on a question (needs_help), queued, applying, failed or skipped is never
// listed or counted here; a parked posting that needs the person is in Needs
// your attention and Questions instead. "Sent, awaiting confirmation" and
// "Confirmed" are kept apart: only a receipt the mailbox reader matched
// (confirm_state = 'confirmed') is called confirmed. No application is ever
// labelled "Needs you".

export type AppStage = "awaiting" | "confirmed" | "interview" | "offer" | "not_selected";

export type AppJob = {
  status: string | null;
  applied_at: string | null;
  confirm_state: string | null;
  apply_mode?: string | null;
};

export const SENT_STATUSES = ["applied", "interview", "offer", "rejected"] as const;
export const NOT_OURS = ["by_hand", "found_applied"] as const;

export const STAGE_WORDS: Record<AppStage, string> = {
  awaiting: "Sent, awaiting confirmation",
  confirmed: "Confirmed",
  interview: "Interview",
  offer: "Offer",
  not_selected: "Not selected",
};

/** The order the filters show. */
export const STAGE_ORDER: readonly AppStage[] = [
  "awaiting",
  "confirmed",
  "interview",
  "offer",
  "not_selected",
];

/** Whether a posting is an application ApplyNow sent (the Home definition). */
export function isSentApplication(j: AppJob): boolean {
  return (
    (SENT_STATUSES as readonly string[]).includes(String(j.status ?? "")) &&
    Boolean(j.applied_at) &&
    !(NOT_OURS as readonly string[]).includes(String(j.apply_mode ?? ""))
  );
}

/** The stage of one application, or null when the posting is not an application. */
export function stageOf(j: AppJob): AppStage | null {
  if (!isSentApplication(j)) return null;
  const status = String(j.status);
  if (status === "offer") return "offer";
  if (status === "interview") return "interview";
  if (status === "rejected") return "not_selected";
  return j.confirm_state === "confirmed" ? "confirmed" : "awaiting";
}

export function isAppStage(v: unknown): v is AppStage {
  return typeof v === "string" && (STAGE_ORDER as readonly string[]).includes(v);
}
