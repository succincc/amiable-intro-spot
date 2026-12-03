/* eslint-disable @typescript-eslint/no-explicit-any */
// ============================================================================
// redraft.server.ts — one more try at replies that were never written.
//
// A model refusing for quota used to mark a message "no draft was written"
// for good (fixed since: a refusal now leaves it for the next reading). The
// messages marked that way are tried exactly once more, each judged on its
// thread as it stands now (redraft.ts). Whatever is decided is written back,
// so nothing is tried a third time: "no draft was written (retried)" or
// "no reply needed: <why>". A draft that does come back is left as a draft
// for the person; it is never approved for sending from here.
// ============================================================================

import { retryVerdict, RETRY_DAYS } from "@/lib/redraft";

const MARK = "no draft was written";

export async function redraftHeld(
  supabase: any,
  opts: { deadline: number; most?: number; now?: Date },
): Promise<{ looked: number; drafted: number; plain: number; waiting: number; whyWaiting: Record<string, number>; skipped: Record<string, number> }> {
  const now = opts.now ?? new Date();
  const out = { looked: 0, drafted: 0, plain: 0, waiting: 0, whyWaiting: {} as Record<string, number>, skipped: {} as Record<string, number> };
  const { data: held } = await supabase
    .from("emails")
    .select(
      "message_id, thread_id, from_addr, to_addr, subject, body, category, job_id, received_at",
    )
    .eq("direction", "in")
    .eq("reply_error", MARK)
    .is("reply_draft", null)
    .order("received_at", { ascending: false })
    // A wider window than the model is asked about: judging a message and
    // writing a plain draft cost nothing, so a few messages only a model
    // can answer do not hold back the ones behind them.
    .limit(Math.max(opts.most ?? 4, 40));
  if (!held?.length) return out;

  const { isReplyable, replyPolicy, draftReply, DraftDeferred, plainReply } =
    await import("@/lib/classify.server");
  // Questions put to a model this reading, and why it last said not now.
  let asked = 0;
  let spent: string | null = null;
  const { data: profile } = await supabase.from("profile").select("*").limit(1).maybeSingle();
  let ownKey = "";
  let ownSecond = "";
  try {
    const { data: own } = await supabase
      .from("user_keys")
      .select("gemini_key, groq_key")
      .limit(1)
      .maybeSingle();
    const { openOrNull } = await import("@/lib/sealed");
    const k = String((await openOrNull(own?.gemini_key, "user_keys.gemini_key")) ?? "").trim();
    if (/^[A-Za-z0-9_-]{20,80}$/.test(k)) ownKey = k;
    const g = String((await openOrNull(own?.groq_key, "user_keys.groq_key")) ?? "").trim();
    if (/^gsk_[A-Za-z0-9]{20,120}$/.test(g)) ownSecond = g;
  } catch {
    ownKey = "";
    ownSecond = "";
  }
  const { keyFor } = await import("@/lib/allowance");
  const apiKey = keyFor(profile, ownKey, process.env["GEMINI_API_KEY"] ?? "");
  const secondKey = keyFor(profile, ownSecond, process.env["GROQ_API_KEY"] ?? "");

  for (const e of held) {
    if (Date.now() > opts.deadline - 3_000) break;
    out.looked++;
    const { data: thread } = e.thread_id
      ? await supabase
          .from("emails")
          .select("message_id, direction, received_at, reply_state")
          .eq("thread_id", e.thread_id)
          .limit(50)
      : { data: [] };
    let jobStatus: string | null = null;
    let job: any = null;
    if (e.job_id) {
      const { data } = await supabase
        .from("jobs")
        .select("id, company, title, status")
        .eq("id", e.job_id)
        .maybeSingle();
      job = data ?? null;
      jobStatus = data?.status ?? null;
    }
    const v = retryVerdict(e, thread ?? [], jobStatus, now, {
      answered: (c) => replyPolicy(c as any) !== "none",
      replyable: isReplyable,
    });
    // A time already set or a link to pick one goes to the person (moments.server.ts), not to a reply.
    if (v.retry && e.category === "interview") {
      const { momentOf } = await import("@/lib/moments");
      // The person's own zone (scheduling_prefs), not a profile column that does not exist.
      const { personZone } = await import("@/lib/schedprefs.server");
      const zone = await personZone(supabase, profile);
      if (momentOf({ category: "interview", subject: e.subject, body: e.body }, zone, now)) {
        v.retry = false;
        v.why = "goes to the person (a time or a link)";
      }
    }
    if (!v.retry) {
      out.skipped[v.why] = (out.skipped[v.why] ?? 0) + 1;
      await supabase
        .from("emails")
        .update({ reply_error: `no reply needed: ${v.why}` })
        .eq("message_id", e.message_id)
        .eq("reply_error", MARK);
      continue;
    }
    // The model already said not now, or this reading has asked it enough:
    // a plain draft where the message has one, else it waits its turn.
    if (spent || asked >= (opts.most ?? 4)) {
      const plain = plainReply({ category: e.category, job, profile: profile ?? {} });
      if (!plain) {
        out.waiting++;
        const why = spent ?? "its turn (a few each reading)";
        out.whyWaiting[why] = (out.whyWaiting[why] ?? 0) + 1;
        continue;
      }
      const { error } = await supabase
        .from("emails")
        .update({ reply_draft: plain, reply_state: "draft", reply_error: null })
        .eq("message_id", e.message_id)
        .eq("reply_error", MARK);
      if (!error) {
        out.drafted++;
        out.plain++;
      }
      continue;
    }
    asked++;
    let deferred: string | null = null;
    const draft = await draftReply({
      deadline: opts.deadline,
      email: e,
      category: e.category,
      job,
      profile: profile ?? {},
      apiKey,
      secondKey,
      thread: await (await import("@/lib/thread.server")).threadOf(supabase, e.thread_id, e.message_id),
      // Tried once more because it already waited: a plain draft rather
      // than waiting again, where the message is one that has a plain reply.
      plainIfSpent: true,
    }).catch((err: unknown) => {
      if (err instanceof DraftDeferred) deferred = (err as InstanceType<typeof DraftDeferred>).reason;
      return null;
    });
    // Out of allowance or time: this one is left for the next reading, and
    // the rest are given plain drafts where they have one.
    if (deferred) {
      spent = deferred;
      out.waiting++;
      out.whyWaiting[deferred] = (out.whyWaiting[deferred] ?? 0) + 1;
      continue;
    }
    if (!draft) {
      await supabase
        .from("emails")
        .update({ reply_error: `${MARK} (retried)` })
        .eq("message_id", e.message_id)
        .eq("reply_error", MARK);
      continue;
    }
    // Always a draft: an old message is never answered without the person.
    const { error } = await supabase
      .from("emails")
      .update({ reply_draft: draft, reply_state: "draft", reply_error: null })
      .eq("message_id", e.message_id)
      .eq("reply_error", MARK);
    if (!error) out.drafted++;
  }
  return out;
}

export { RETRY_DAYS };
