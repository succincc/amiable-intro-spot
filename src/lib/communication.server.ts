/* eslint-disable @typescript-eslint/no-explicit-any */
// ============================================================================
// communication.server.ts — the person's own switches for automatic replies
// (replykind.ts), read and changed with their own session, and what each one
// would need to work: shared by communication.functions.ts.
//
// The session is the person's own (own_rows): nobody reads or changes
// another's switches. What a switch does and never does is the copy in
// replykind.ts KIND_COPY, so the page says exactly what the engine does.
// ============================================================================

import {
  FACT_FIELDS,
  KIND_COPY,
  REPLY_KINDS,
  isReplyKind,
  readSwitches,
  statedWindow,
  type ReplyKind,
} from "@/lib/replykind";

export type KindState = {
  kind: ReplyKind;
  on: boolean;
  title: string;
  summary: string;
  will: string[];
  never: string[];
  /** In the last 30 days: replies sent automatically as this kind, and drafts that would have been, had it been on. */
  sent30: number;
  wouldHave30: number;
  /** What this kind still needs before it can answer anything; empty when nothing. */
  needs: string[];
};

export type Communication = {
  /** False until the database has reply switches (migration 20261129160000). */
  ready: boolean;
  /** Every kind needs both of these on as well. */
  autopilot: boolean;
  autoReply: boolean;
  kinds: KindState[];
  /** Whether the calendar's free/busy could be read just now (scheduling needs it). */
  calendarReadable: boolean;
  /** Whether availability is stated: windows marked on the calendar, or hours written with both ends. */
  availabilityStated: boolean;
  /** The facts an automatic reply may confirm, by name, and whether each is the person's own (verified). */
  facts: Array<{ field: string; verified: boolean }>;
};

export async function readCommunication(supabase: any, now = new Date()): Promise<Communication> {
  const { data: row, error } = await supabase
    .from("reply_switches")
    .select("*")
    .limit(1)
    .maybeSingle();
  const ready = !error;
  const switches = readSwitches(ready ? row : null);
  const { data: profile } = await supabase.from("profile").select("*").limit(1).maybeSingle();

  let calendarReadable = false;
  try {
    const { busyBetween } = await import("@/lib/calendar.server");
    calendarReadable =
      (await busyBetween(supabase, now, new Date(now.getTime() + 86_400_000))) !== null;
  } catch {
    calendarReadable = false;
  }
  const { cleanSlots } = await import("@/lib/availability");
  const availabilityStated =
    cleanSlots(profile?.availability_slots).length > 0 ||
    statedWindow(profile?.availability) !== null;

  let facts: Communication["facts"] = [];
  try {
    const { factClass } = await import("@/lib/review");
    const { data: marks } = await supabase
      .from("review_marks")
      .select("item, state, value")
      .limit(200);
    facts = FACT_FIELDS.map((field) => ({
      field,
      verified: factClass(field, profile ?? null, marks ?? [], now).cls === "verified",
    }));
  } catch {
    facts = FACT_FIELDS.map((field) => ({ field, verified: false }));
  }

  const counts: Record<string, { sent: number; would: number }> = {};
  if (ready) {
    const { data: mail } = await supabase
      .from("emails")
      .select("reply_kind, reply_by, reply_state, reply_plan")
      .not("reply_kind", "is", null)
      .gte("received_at", new Date(now.getTime() - 30 * 86_400_000).toISOString())
      .limit(1000);
    for (const e of mail ?? []) {
      const c = (counts[e.reply_kind] ??= { sent: 0, would: 0 });
      if (e.reply_by === "auto" && e.reply_state === "sent") c.sent++;
      if (
        e.reply_plan?.auto === false &&
        e.reply_plan?.why === "this kind of reply is switched off"
      )
        c.would++;
    }
  }

  const kinds = REPLY_KINDS.map((kind): KindState => {
    const needs: string[] = [];
    if (kind === "scheduling") {
      if (!calendarReadable)
        needs.push(
          "Google Calendar free/busy permission (reconnect Gmail in Settings and allow calendar availability)",
        );
      if (!availabilityStated)
        needs.push(
          'your interview availability: mark times on the calendar, or write hours like "weekdays 9am to 5pm"',
        );
    }
    if (kind === "verified_facts" && !facts.some((f) => f.verified))
      needs.push("confirm your details in the onboarding review");
    return {
      kind,
      on: switches[kind],
      ...KIND_COPY[kind],
      sent30: counts[kind]?.sent ?? 0,
      wouldHave30: counts[kind]?.would ?? 0,
      needs,
    };
  });

  return {
    ready,
    autopilot: profile?.autopilot === true,
    autoReply: profile?.auto_reply === true,
    kinds,
    calendarReadable,
    availabilityStated,
    facts,
  };
}

/** Switch one kind on or off for the signed-in person. */
export async function setReplyKind(
  supabase: any,
  input: { kind: string; on: boolean },
): Promise<{ ok: boolean; error?: string }> {
  if (!isReplyKind(input.kind)) return { ok: false, error: "not a kind of reply" };
  const patch = { [input.kind]: input.on === true };
  const { data: changed, error } = await supabase
    .from("reply_switches")
    .update(patch)
    .not("user_id", "is", null)
    .select("user_id");
  if (error) return { ok: false, error: "the switches could not be saved" };
  if (changed?.length) return { ok: true };
  const { error: made } = await supabase.from("reply_switches").insert(patch);
  if (!made) return { ok: true };
  // Made by another request meanwhile: change it.
  const { error: again } = await supabase
    .from("reply_switches")
    .update(patch)
    .not("user_id", "is", null);
  return again ? { ok: false, error: "the switches could not be saved" } : { ok: true };
}
