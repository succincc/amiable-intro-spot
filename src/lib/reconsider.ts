// ============================================================================
// reconsider.ts: the person's own, deliberate decision to offer one of their
// postings to the applier again (reconsider_posting, migration
// 20261129171000), and the warning they are shown first where it may
// already be with the employer. Pure: reconsider.server.ts calls the
// database with the person's own session.
// ============================================================================

export type ReconsiderInfo = {
  state: "warning" | "requeued" | "refused" | "gone" | "unavailable";
  /** Whether it may already have been sent: held, Submit pressed, unconfirmed, interrupted, or a note that says so. */
  uncertain?: boolean;
  held?: boolean;
  helpReason?: string | null;
  /** When the final Submit was pressed, where that is on record. */
  pressedAt?: string | null;
  /** Confirmation emails on file for this posting, and others from its employer linked to no posting. */
  confirmationsForPosting?: number;
  confirmationsFromEmployer?: number;
  reason?: string;
};

export type ReconsiderResult = ReconsiderInfo & {
  /** What the panel shows before asking for the confirmation, word for word. */
  warning: string | null;
  /** The words of the box the person ticks to confirm. */
  confirmLabel: string | null;
  message: string;
};

export const CONFIRM_LABEL = "I understand this may send a second application";

const when = (iso: string | null | undefined) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? null
    : d.toLocaleString("en-US", {
        timeZone: "America/New_York",
        dateStyle: "medium",
        timeStyle: "short",
      });
};

/** The duplicate-risk warning for a posting that may already have been sent. */
export function warningText(i: ReconsiderInfo): string {
  const linked = Number(i.confirmationsForPosting ?? 0);
  const loose = Number(i.confirmationsFromEmployer ?? 0);
  const pressed = when(i.pressedAt);
  const lines = [
    "This application may already be with the employer.",
    pressed
      ? `Submit was pressed on ${pressed}.`
      : i.helpReason === "interrupted"
        ? "The run working on it stopped before it finished, so whether Submit was pressed is not known."
        : "Whether it was sent is not known.",
    linked > 0
      ? `The employer has sent ${linked} confirmation email${linked === 1 ? "" : "s"} for this application.`
      : "No confirmation email from the employer is on file for this application.",
    loose > 0
      ? `${loose} other confirmation email${loose === 1 ? "" : "s"} from this employer ${loose === 1 ? "is" : "are"} on file, not matched to any application.`
      : null,
    "Offering it again may send a second application to this employer. Check your inbox, or the employer's portal, before you do.",
  ].filter(Boolean);
  return lines.join(" ");
}

/** What the person is told, for each answer of the database. */
export function resultOf(i: ReconsiderInfo): ReconsiderResult {
  if (i.state === "warning")
    return {
      ...i,
      warning: warningText(i),
      confirmLabel: CONFIRM_LABEL,
      message: "Confirm to offer it again.",
    };
  const message =
    i.state === "requeued"
      ? "Back in the queue: the applier will try it on its next round."
      : i.state === "refused"
        ? i.reason === "sent"
          ? "This application was sent: it is not offered again."
          : "It is already in the queue."
        : i.state === "unavailable"
          ? "This cannot be offered again until the database is updated (migration 20261129171000)."
          : "That posting is not one of yours, or is gone.";
  return { ...i, warning: null, confirmLabel: null, message };
}
