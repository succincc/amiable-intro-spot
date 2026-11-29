/* eslint-disable @typescript-eslint/no-explicit-any */
// ============================================================================
// replyguard.server.ts — whether a reply may be written, and whether one may
// be sent, judged on the whole conversation and on who cleared it.
//
// One reply to one word from the employer, never two:
//   - a message is answered only while it is the newest word from its sender
//     in the conversation; an older one that a newer one overtook is not;
//   - nothing is written or sent where the conversation has a reply that
//     may already have gone (a send that died halfway, left "sending");
//   - nothing is written or sent to a message that has been answered since
//     it arrived (a reply sent at or after it, or mail out in the thread).
// And only by whoever may send it:
//   - a reply the engine approved (reply_by "auto") goes only while the
//     person's autopilot and auto-reply are both still on; otherwise it goes
//     back to being a draft for them, and is never sent from here;
//   - one the person approved themselves goes as they said, under the same
//     conversation rules.
// A held reply is put back to "draft" with why, so the person sees it and
// decides. Nothing here sends; email.server.ts does, after asking.
// ============================================================================

export type ThreadRow = {
  id?: string | null | undefined;
  message_id: string | null | undefined;
  direction: string | null | undefined;
  from_addr?: string | null | undefined;
  received_at: string | null | undefined;
  reply_state: string | null | undefined;
  reply_error?: string | null | undefined;
  replied_at?: string | null | undefined;
};

/** A message as the verdicts read it. */
export type Said = {
  message_id: string | null | undefined;
  thread_id?: string | null | undefined;
  from_addr?: string | null | undefined;
  received_at?: string | null | undefined;
};

export type Verdict = { ok: true } | { ok: false; why: string };

const at = (s: string | null | undefined) => {
  const t = Date.parse(String(s ?? ""));
  return Number.isFinite(t) ? t : NaN;
};
const addr = (s: string | null | undefined) => {
  const m = String(s ?? "")
    .toLowerCase()
    .match(/[a-z0-9._%+-]+@[a-z0-9.-]+/);
  return m ? m[0] : "";
};

/** What in a conversation stands against answering one of its messages. Shared by both verdicts. */
function conversationVerdict(m: Said, thread: ThreadRow[]): Verdict {
  const mine = at(m.received_at);
  const others = (thread ?? []).filter((t) => t && t.message_id !== m.message_id);
  if (others.some((t) => t.reply_state === "failed" && t.reply_error === "sending"))
    return {
      ok: false,
      why: "a reply in this conversation may already have gone (its send did not finish)",
    };
  // A reply waiting on another message is not, by itself, a reason: the
  // older of two is overtaken by the newer (below), and of two from
  // different people, the second waits until the first has gone and is
  // then answered-since. Holding both on each other would answer neither.
  if (Number.isFinite(mine)) {
    if (others.some((t) => t.reply_state === "sent" && at(t.replied_at ?? t.received_at) >= mine))
      return { ok: false, why: "answered in this conversation since it arrived" };
    if (others.some((t) => t.direction === "out" && at(t.received_at) >= mine))
      return { ok: false, why: "answered in this conversation since it arrived" };
    const from = addr(m.from_addr);
    if (
      from &&
      others.some(
        (t) => t.direction !== "out" && addr(t.from_addr) === from && at(t.received_at) > mine,
      )
    )
      return {
        ok: false,
        why: "a newer message from the same sender in this conversation is answered instead",
      };
  }
  return { ok: true };
}

/**
 * Whether to write a reply to this message now. `batch` is the other
 * messages being filed in the same reading (a newer one in the same thread,
 * from the same sender, takes the reply).
 */
export function mayDraft(m: Said, thread: ThreadRow[], batch: Said[] = []): Verdict {
  const same: ThreadRow[] = m.thread_id
    ? batch
        .filter((b) => b.thread_id === m.thread_id)
        .map((b) => ({
          message_id: b.message_id,
          direction: "in",
          from_addr: b.from_addr,
          received_at: b.received_at,
          reply_state: "none",
        }))
    : [];
  const seen = new Set((thread ?? []).map((t) => t.message_id));
  return conversationVerdict(m, [
    ...(thread ?? []),
    ...same.filter((s) => !seen.has(s.message_id)),
  ]);
}

/**
 * Whether an approved reply may be sent now. `origin` is reply_by ("auto"
 * for the engine's approval; empty for the person's own), or undefined where
 * the column is not there yet, which is taken as before.
 */
export function maySend(
  row: Said & { reply_draft?: string | null | undefined },
  thread: ThreadRow[],
  profile: { autopilot?: unknown; auto_reply?: unknown } | null | undefined,
  origin: string | null | undefined,
  kinds?: { kind: string | null | undefined; switches: Record<string, boolean> | null | undefined; facts?: unknown },
): Verdict {
  if (!String(row.reply_draft ?? "").trim()) return { ok: false, why: "nothing written to send" };
  if (origin === "auto" && !(profile?.autopilot === true && profile?.auto_reply === true))
    return {
      ok: false,
      why: "approved automatically, and autopilot or auto-reply is now off: left for the person",
    };
  // Once replies have kinds (20261129160000), an automatic one goes only as
  // one of them, with the person's switch for it still on, and resting on no
  // fact the person has not confirmed.
  if (origin === "auto" && kinds) {
    if (!kinds.kind)
      return { ok: false, why: "approved automatically without a kind of reply the person switched on: left for the person" };
    if (kinds.switches?.[kinds.kind] !== true)
      return { ok: false, why: "approved automatically, and its kind of reply is now switched off: left for the person" };
    if (Array.isArray(kinds.facts) && kinds.facts.some((f: any) => f?.cls !== "verified"))
      return { ok: false, why: "rests on a fact the person has not confirmed: left for the person" };
  }
  return conversationVerdict(row, thread);
}

/** May the engine approve a reply itself? Only with the person's auto-reply on and their autopilot on. */
export function mayAutoApprove(
  profile: { autopilot?: unknown; auto_reply?: unknown } | null | undefined,
): boolean {
  return profile?.autopilot === true && profile?.auto_reply === true;
}

/**
 * The conversation's rows that the verdicts read, from the person's own
 * mail. Empty where the message has no thread; null where the thread could
 * not be read, which the sender takes as a reason to hold, not to send.
 */
export async function threadRows(
  supabase: any,
  threadId: string | null | undefined,
): Promise<ThreadRow[] | null> {
  if (!threadId) return [];
  try {
    const { data, error } = await supabase
      .from("emails")
      .select(
        "id, message_id, direction, from_addr, received_at, reply_state, reply_error, replied_at",
      )
      .eq("thread_id", threadId)
      .order("received_at", { ascending: true })
      .limit(50);
    if (error) return null;
    return (data ?? []) as ThreadRow[];
  } catch {
    return null;
  }
}
