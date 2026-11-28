/* eslint-disable @typescript-eslint/no-explicit-any */
// ============================================================================
// thread.server.ts — a conversation as the person has had it so far.
//
// What they were sent, and what they sent back: a reply that went is kept on
// the message it answers (reply_draft, reply_state "sent"), so it is put
// back in the thread as theirs, at the time it went. The reply drafter reads
// this so it does not repeat itself or contradict what was agreed. Each
// person's own mail only: the caller's scoped client.
// ============================================================================

export type ThreadEntry = { direction: "in" | "out"; received_at: string; subject: string | null; body: string | null };

/** Turn a thread's rows into the conversation, the message being answered left out. */
export function conversation(rows: any[], answering: string | null): ThreadEntry[] {
  const out: ThreadEntry[] = [];
  for (const r of rows ?? []) {
    if (r.message_id !== answering && r.received_at) {
      out.push({ direction: r.direction === "out" ? "out" : "in", received_at: r.received_at, subject: r.subject ?? null, body: r.body ?? r.snippet ?? null });
    }
    if (r.reply_state === "sent" && r.reply_draft && (r.replied_at || r.received_at)) {
      out.push({ direction: "out", received_at: r.replied_at ?? r.received_at, subject: r.subject ? `Re: ${r.subject}` : null, body: r.reply_draft });
    }
  }
  return out.sort((a, b) => Date.parse(a.received_at) - Date.parse(b.received_at));
}

/** The thread of a message, from the person's own mail. Empty where it has none. */
export async function threadOf(supabase: any, threadId: string | null | undefined, messageId: string | null | undefined): Promise<ThreadEntry[]> {
  if (!threadId) return [];
  try {
    const { data } = await supabase
      .from("emails")
      .select("message_id, direction, received_at, subject, body, snippet, reply_state, reply_draft, replied_at")
      .eq("thread_id", threadId)
      .order("received_at", { ascending: true })
      .limit(20);
    return conversation(data ?? [], messageId ?? null);
  } catch {
    return [];
  }
}
