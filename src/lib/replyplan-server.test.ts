/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";

// The calendar's free/busy is the one thing read from Google here.
const busy = { value: [] as Array<{ start: string; end: string }> | null };
vi.mock("@/lib/calendar.server", () => ({ busyBetween: async () => busy.value }));

const { planReply, bookConfirmed, storedPlan, AUTO_PER_DAY } = await import("./replyplan.server");
const { readSwitches } = await import("./replykind");

// Sunday, 29 November 2026, 10:00 in New York.
const NOW = new Date("2026-11-29T15:00:00Z");

/** A stand-in for the person's own client: what each table answers, and what was written. */
function fake(opts: { sentToday?: number; thread?: any[]; marks?: any[]; holds?: any[] } = {}) {
  const writes: Array<{ table: string; patch: any }> = [];
  const state = { holds: opts.holds ?? [] };
  const chain = (result: () => any): any => {
    const self: any = {
      maybeSingle: async () => result(),
      then: (ok: any, bad: any) => Promise.resolve(result()).then(ok, bad),
    };
    for (const m of ["select", "eq", "in", "gte", "is", "not", "order", "limit"])
      self[m] = () => self;
    return self;
  };
  const supabase = {
    from(table: string) {
      if (table === "emails")
        return {
          select: (_c: string, o?: any) =>
            o?.head
              ? chain(() => ({ count: opts.sentToday ?? 0, error: null }))
              : chain(() => ({ data: opts.thread ?? [], error: null })),
        };
      if (table === "review_marks")
        return { select: () => chain(() => ({ data: opts.marks ?? [], error: null })) };
      if (table === "profile")
        return {
          select: () => chain(() => ({ data: { interview_holds: state.holds }, error: null })),
          update: (patch: any) => {
            writes.push({ table, patch });
            if (patch.interview_holds) state.holds = patch.interview_holds;
            return chain(() => ({ error: null }));
          },
        };
      return { select: () => chain(() => ({ data: null, error: null })) };
    },
  };
  return { supabase, writes, state };
}

const on = (k: string) => readSwitches({ [k]: true });
const job = {
  id: "job-1",
  company: "Northwind Retail",
  title: "Store Associate",
  status: "applied",
};
const profile = {
  full_name: "Sam Rivera",
  phone: "555-0100",
  autopilot: true,
  auto_reply: true,
  timezone: "America/New_York",
  availability: "Weekdays between 9am and 5pm",
  availability_slots: [],
  interview_holds: [],
  work_authorized: "Yes",
  needs_sponsorship: "No",
};
const mail = (category: string, body: string, extra: Record<string, unknown> = {}) => ({
  message_id: "m-1",
  thread_id: "t-1",
  from_addr: "jordan.lee@northwind-retail.test",
  subject: "About your application",
  body,
  received_at: NOW.toISOString(),
  category,
  ...extra,
});
const ASK_TIMES =
  "We would like to schedule an interview for the Store Associate role. Could you let us know your availability this week?";
const PROPOSE =
  "Would Tuesday, December 1 at 10:00 AM or Wednesday, December 2 at 2:00 PM ET work for a 30-minute phone screen?";

beforeEach(() => {
  busy.value = [];
});

describe("an automatic reply, only where everything allows it", () => {
  it("nothing is automatic with the kind switched off, or autopilot or auto-reply off; the kind is still said", async () => {
    const { supabase } = fake();
    const off = await planReply(supabase, {
      email: mail("interview", ASK_TIMES),
      job,
      profile,
      switches: readSwitches({}),
      now: NOW,
    });
    expect([off.kind, off.auto, off.why]).toEqual([
      "scheduling",
      false,
      "this kind of reply is switched off",
    ]);
    for (const p of [
      { ...profile, autopilot: false },
      { ...profile, auto_reply: false },
    ]) {
      const r = await planReply(supabase, {
        email: mail("interview", ASK_TIMES),
        job,
        profile: p,
        switches: on("scheduling"),
        now: NOW,
      });
      expect(r.auto).toBe(false);
    }
    const unread = await planReply(supabase, {
      email: mail("interview", ASK_TIMES),
      job,
      profile,
      switches: null,
      now: NOW,
    });
    expect(unread.auto).toBe(false);
  });

  it("writes the same right times for the person to send where the kind is off, never as automatic", async () => {
    const { supabase, state } = fake();
    const r = await planReply(supabase, {
      email: mail("interview", ASK_TIMES),
      job,
      profile: { ...profile, auto_reply: false },
      switches: readSwitches({}),
      now: NOW,
      forDraft: true,
    });
    expect([r.auto, r.mode]).toEqual([false, "propose"]);
    expect(r.draft).toContain("I am available");
    expect(state.holds.length).toBe(r.times!.length);
    // Still never outside the stated hours.
    const none = await planReply(fake().supabase, {
      email: mail("interview", ASK_TIMES),
      job,
      profile: { ...profile, availability: "" },
      switches: null,
      now: NOW,
      forDraft: true,
    });
    expect(none.draft).toBeNull();
  });

  it("not for mail that matches no application, or an application turned down", async () => {
    const { supabase } = fake();
    expect(
      (
        await planReply(supabase, {
          email: mail("interview", ASK_TIMES),
          job: null,
          profile,
          switches: on("scheduling"),
          now: NOW,
        })
      ).auto,
    ).toBe(false);
    expect(
      (
        await planReply(supabase, {
          email: mail("interview", ASK_TIMES),
          job: { ...job, status: "rejected" },
          profile,
          switches: on("scheduling"),
          now: NOW,
        })
      ).auto,
    ).toBe(false);
  });

  it("offers times inside the stated hours, clear of the calendar and of another employer's held times, and holds them", async () => {
    // Tuesday 10-11 is busy; Wednesday 10:00 is held for someone else.
    busy.value = [{ start: "2026-12-01T14:00:00Z", end: "2026-12-01T17:00:00Z" }];
    const other = {
      start: "2026-12-02T14:00:00Z",
      end: "2026-12-02T15:00:00Z",
      kind: "phone",
      ref: "job-9",
      state: "offered",
    };
    const { supabase, state } = fake({ holds: [other] });
    const r = await planReply(supabase, {
      email: mail("interview", ASK_TIMES),
      job,
      profile,
      switches: on("scheduling"),
      now: NOW,
    });
    expect(r.auto, r.why).toBe(true);
    expect(r.mode).toBe("propose");
    for (const t of r.times ?? []) {
      const at = Date.parse(t);
      const h = Number(
        new Intl.DateTimeFormat("en-US", {
          timeZone: "America/New_York",
          hour: "numeric",
          hour12: false,
        }).format(at),
      );
      expect(h).toBeGreaterThanOrEqual(9);
      expect(h + 1).toBeLessThanOrEqual(17);
      expect(
        at >= Date.parse("2026-12-01T14:00:00Z") - 3_600_000 &&
          at < Date.parse("2026-12-01T17:15:00Z"),
      ).toBe(false);
      expect(Math.abs(at - Date.parse(other.start)) >= 75 * 60_000).toBe(true);
    }
    expect(r.draft).toContain("I am available");
    // Held for this employer, the other employer's hold kept.
    expect(state.holds.filter((h: any) => h.ref === "job-1").length).toBe(r.times!.length);
    expect(state.holds.some((h: any) => h.ref === "job-9")).toBe(true);
  });

  it("does not offer times where the calendar cannot be read, or no availability is stated", async () => {
    busy.value = null;
    const { supabase } = fake();
    expect(
      (
        await planReply(supabase, {
          email: mail("interview", ASK_TIMES),
          job,
          profile,
          switches: on("scheduling"),
          now: NOW,
        })
      ).why,
    ).toBe("the calendar's free/busy could not be read");
    busy.value = [];
    const r = await planReply(supabase, {
      email: mail("interview", ASK_TIMES),
      job,
      profile: { ...profile, availability: "flexible" },
      switches: on("scheduling"),
      now: NOW,
    });
    expect(r.why).toBe("no availability stated");
  });

  it("confirms the first proposed time that is inside the availability and free; never one outside it", async () => {
    const { supabase } = fake();
    const r = await planReply(supabase, {
      email: mail("interview", PROPOSE),
      job,
      profile,
      switches: on("scheduling"),
      now: NOW,
    });
    expect(r.auto, r.why).toBe(true);
    expect(r.mode).toBe("confirm");
    expect(r.times).toEqual(["2026-12-01T15:00:00.000Z"]);
    expect(r.draft).toContain("Tuesday, December 1 at 10:00 AM Eastern Time works for me");
    // Tuesday busy: Wednesday's is taken.
    busy.value = [{ start: "2026-12-01T14:30:00Z", end: "2026-12-01T16:00:00Z" }];
    const w = await planReply(fake().supabase, {
      email: mail("interview", PROPOSE),
      job,
      profile,
      switches: on("scheduling"),
      now: NOW,
    });
    expect(w.times).toEqual(["2026-12-02T19:00:00.000Z"]);
    // Only mornings: neither fits, and nothing is turned down by itself.
    busy.value = [];
    const n = await planReply(fake().supabase, {
      email: mail("interview", PROPOSE.replace("10:00 AM", "7:00 PM")),
      job,
      profile: { ...profile, availability: "Weekdays 9am to 12pm" },
      switches: on("scheduling"),
      now: NOW,
    });
    expect([n.auto, n.why]).toEqual([
      false,
      "none of the proposed times is inside the availability and free",
    ]);
  });

  it("uses the marked windows, and their kinds, where the person marked any", async () => {
    const slots = [{ day: "2026-12-02", from: 13 * 60, to: 16 * 60, kinds: ["virtual"] }];
    const phone = await planReply(fake().supabase, {
      email: mail("interview", PROPOSE),
      job,
      profile: { ...profile, availability_slots: slots },
      switches: on("scheduling"),
      now: NOW,
    });
    expect(phone.auto).toBe(false);
    const video = await planReply(fake().supabase, {
      email: mail("interview", PROPOSE.replace("phone screen", "video interview on Zoom")),
      job,
      profile: { ...profile, availability_slots: slots },
      switches: on("scheduling"),
      now: NOW,
    });
    expect(video.times).toEqual(["2026-12-02T19:00:00.000Z"]);
  });

  it("answers facts only from what the person confirmed; a default nobody confirmed is a draft", async () => {
    const ask =
      "Before we move ahead: are you legally authorized to work in the United States? Will you require sponsorship?";
    const unconfirmed = await planReply(fake().supabase, {
      email: mail("action_needed", ask),
      job,
      profile,
      switches: on("verified_facts"),
      now: NOW,
    });
    expect(unconfirmed.auto).toBe(false);
    expect(unconfirmed.why).toMatch(/not one the person confirmed/);
    const marks = [
      { item: "fact:work_authorized", state: "confirmed", value: "Yes" },
      { item: "fact:needs_sponsorship", state: "confirmed", value: "No" },
    ];
    const r = await planReply(fake({ marks }).supabase, {
      email: mail("action_needed", ask),
      job,
      profile,
      switches: on("verified_facts"),
      now: NOW,
    });
    expect(r.auto, r.why).toBe(true);
    expect(r.facts).toEqual([
      { field: "work_authorized", cls: "verified" },
      { field: "needs_sponsorship", cls: "verified" },
    ]);
    expect(r.draft).toContain(
      "I am authorized to work in the United States. I do not require visa sponsorship.",
    );
    // Confirmed once, changed since: no longer the value confirmed.
    const changed = await planReply(fake({ marks }).supabase, {
      email: mail("action_needed", ask),
      job,
      profile: { ...profile, needs_sponsorship: "No " },
      switches: on("verified_facts"),
      now: NOW,
    });
    expect(changed.auto).toBe(true); // "No " is not the default "No": somebody chose it
  });

  it("holds to the day's and the conversation's limits", async () => {
    const full = await planReply(fake({ sentToday: AUTO_PER_DAY }).supabase, {
      email: mail("other", "Just checking in: are you still interested in the role?"),
      job,
      profile,
      switches: on("follow_up"),
      now: NOW,
    });
    expect(full.why).toBe("the day's automatic replies are used up");
    const thread = [
      {
        message_id: "m-0",
        reply_by: "auto",
        reply_kind: "scheduling",
        reply_plan: { mode: "propose" },
        reply_state: "sent",
      },
    ];
    const again = await planReply(fake({ thread }).supabase, {
      email: mail("interview", ASK_TIMES),
      job,
      profile,
      switches: on("scheduling"),
      now: NOW,
    });
    expect(again.why).toBe("times were offered in this conversation already");
  });

  it("asks for the written offer, never more", async () => {
    const r = await planReply(fake().supabase, {
      email: mail(
        "offer",
        "We are pleased to extend you an offer for the Store Associate position. HR will follow up with the details.",
      ),
      job: { ...job, status: "offer" },
      profile,
      switches: on("offer_details"),
      now: NOW,
    });
    expect(r.auto).toBe(true);
    expect(r.draft).toContain("full offer in writing");
    expect(r.draft).not.toMatch(/accept|decline/i);
  });

  it("books a confirmed time once its reply has gone, letting the others go", async () => {
    const holds = [
      {
        start: "2026-12-01T15:00:00.000Z",
        end: "2026-12-01T15:30:00.000Z",
        kind: "phone",
        ref: "job-1",
        state: "offered",
      },
      {
        start: "2026-12-03T15:00:00.000Z",
        end: "2026-12-03T16:00:00.000Z",
        kind: "phone",
        ref: "job-1",
        state: "offered",
      },
    ];
    const { supabase, state } = fake({ holds });
    const ok = await bookConfirmed(
      supabase,
      {
        message_id: "m-1",
        reply_plan: {
          kind: "scheduling",
          mode: "confirm",
          times: ["2026-12-01T15:00:00.000Z"],
          minutes: 30,
          ref: "job-1",
        },
      },
      NOW,
    );
    expect(ok).toBe(true);
    expect(state.holds).toEqual([
      {
        start: "2026-12-01T15:00:00.000Z",
        end: "2026-12-01T15:30:00.000Z",
        kind: "phone",
        ref: "job-1",
        state: "booked",
      },
    ]);
  });

  it("stores what it rested on, never the text", () => {
    const s = storedPlan(
      { kind: "follow_up", auto: false, why: "this kind of reply is switched off", draft: "Hello" },
      "Hello",
    );
    expect(Object.keys(s).sort()).toEqual(["auto", "kind", "mark", "why"]);
  });
});
