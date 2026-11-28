// ============================================================================
// redraft.ts — whether a message whose reply was never written should be
// tried once more, judged on the conversation as it stands now, not as it
// stood when the first attempt failed.
//
// Tried again only when all hold:
//   - it still asks for an answer (its category is answered at all, and the
//     sender is a person who can receive one);
//   - it is recent (within RETRY_DAYS): an answer days late is not sent;
//   - it is the newest word in its thread, and nothing has been sent in the
//     thread since: otherwise it was answered or overtaken;
//   - no reply is already drafted, approved or sent in the thread;
//   - the application it belongs to has not been closed (rejected).
// A retried draft is always left as a draft for the person to read: an old
// message is never answered automatically, whatever auto-reply says.
// ============================================================================

export const RETRY_DAYS = 5;

export type HeldEmail = {
  message_id: string;
  thread_id: string | null;
  from_addr: string | null;
  category: string | null;
  received_at: string;
};

export type ThreadEmail = {
  message_id: string;
  direction: string | null;
  received_at: string;
  reply_state: string | null;
};

export function retryVerdict(
  e: HeldEmail,
  thread: ThreadEmail[],
  jobStatus: string | null,
  now: Date,
  rules: { answered: (category: string) => boolean; replyable: (from: string | null) => boolean },
): { retry: boolean; why: string } {
  if (!rules.answered(String(e.category ?? ""))) return { retry: false, why: "informational" };
  if (!rules.replyable(e.from_addr)) return { retry: false, why: "automated sender" };
  if (now.getTime() - Date.parse(e.received_at) > RETRY_DAYS * 86_400_000)
    return { retry: false, why: "stale" };
  if (jobStatus === "rejected") return { retry: false, why: "already resolved" };
  const others = thread.filter((t) => t.message_id !== e.message_id);
  if (others.some((t) => ["draft", "approved", "sent"].includes(String(t.reply_state))))
    return { retry: false, why: "already answered" };
  const after = others.filter((t) => Date.parse(t.received_at) > Date.parse(e.received_at));
  if (after.some((t) => t.direction === "out")) return { retry: false, why: "already answered" };
  if (after.some((t) => t.direction === "in")) return { retry: false, why: "duplicate" };
  return { retry: true, why: "needs an answer" };
}
