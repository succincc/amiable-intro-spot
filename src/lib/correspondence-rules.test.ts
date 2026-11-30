/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync } from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";

// The six automatic correspondence kinds (replykind.ts), each the person's
// own switch: off unless they turned it on, only with autopilot and
// auto-reply on, once a conversation, and never a commitment beyond what the
// kind is for. An offer is surfaced and asked about in writing, never
// accepted, declined or negotiated. Made-up mail; nothing is sent.
const busy = { value: [] as Array<{ start: string; end: string }> | null };
vi.mock("@/lib/calendar.server", () => ({ busyBetween: async () => busy.value }));

const { planReply } = await import("./replyplan.server");
const { readSwitches, REPLY_KINDS } = await import("./replykind");

const NOW = new Date("2026-11-29T15:00:00Z"); // Sunday, 10:00 in New York

function fake(opts: { thread?: any[] } = {}) {
  const state = { holds: [] as any[] };
  const chain = (result: () => any): any => {
    const self: any = { maybeSingle: async () => result(), then: (ok: any, bad: any) => Promise.resolve(result()).then(ok, bad) };
    for (const m of ["select", "eq", "in", "gte", "is", "not", "order", "limit"]) self[m] = () => self;
    return self;
  };
  return {
    from(table: string) {
      if (table === "emails") return { select: (_c: string, o?: any) => (o?.head ? chain(() => ({ count: 0, error: null })) : chain(() => ({ data: opts.thread ?? [], error: null }))) };
      if (table === "profile")
        return {
          select: () => chain(() => ({ data: { interview_holds: state.holds }, error: null })),
          update: (patch: any) => {
            if (patch.interview_holds) state.holds = patch.interview_holds;
            return chain(() => ({ error: null }));
          },
        };
      return { select: () => chain(() => ({ data: null, error: null })) };
    },
  };
}

const job = { id: "job-1", company: "Northwind Retail", title: "Store Associate", status: "applied" };
const profile = { full_name: "Sam Rivera", phone: "555-0100", autopilot: true, auto_reply: true, timezone: "America/New_York", availability: "Weekdays between 9am and 5pm", availability_slots: [], interview_holds: [], work_authorized: "Yes", needs_sponsorship: "No", fact_confirmations: { work_authorized: "2026-11-01", needs_sponsorship: "2026-11-01" } };
const mail = (category: string, body: string) => ({ message_id: "m-1", thread_id: "t-1", from_addr: "jordan.lee@northwind-retail.test", subject: "About your application", body, received_at: NOW.toISOString(), category });

// One message of each kind, as the engine's own tests read them.
const EACH: Record<string, { category: string; body: string; job?: any }> = {
  acknowledge: { category: "other", body: "Hi Sam, attached is our interview preparation guide. Please confirm receipt of this email.\n\nThanks!" },
  scheduling: { category: "interview", body: "We would like to schedule an interview for the Store Associate role. Could you let us know your availability this week?" },
  interview_details: { category: "interview", body: "Hello,\n\nWe would like to invite you to interview for the Store Associate role. Are you interested?\n\nThanks,\nJordan" },
  follow_up: { category: "other", body: "Hi, just checking in on your application for the Store Associate role. Are you still interested in the position?" },
  offer_details: { category: "offer", body: "Hi Sam,\n\nWe are pleased to extend you an offer for the Store Associate position. Our HR team will be in touch with the details.\n\nCongratulations,\nJordan", job: { ...job, status: "offer" } },
};
// Words that would commit the person to more than the kind is for.
const COMMITS = /\b(?:I accept|accept(?:ing)? (?:the|your|this) offer|I decline|declin(?:e|ing) (?:the|your|this) offer|counter[- ]?offer|my salary|salary expectations? (?:is|are)|I can start|start(?:ing)? date (?:of|is)|I agree|I will sign|signed)\b/i;

beforeEach(() => {
  busy.value = [];
});

describe("each automatic kind is the person's own, once, and commits to nothing more", () => {
  it("all six are off unless plainly on", () => {
    const off = readSwitches({});
    for (const k of REPLY_KINDS) expect(off[k], k).toBe(false);
    expect(readSwitches({ follow_up: "true" }).follow_up).toBe(false);
  });

  for (const [kind, m] of Object.entries(EACH)) {
    it(`${kind}: nothing automatic with its switch off, or autopilot or auto-reply off; with all on, automatic and without a commitment; never twice in one conversation`, async () => {
      const input = (over: any = {}) => ({ email: mail(m.category, m.body), job: m.job ?? job, profile, switches: readSwitches({ [kind]: true }), now: NOW, ...over });
      expect((await planReply(fake(), input({ switches: readSwitches({}) }))).auto).toBe(false);
      for (const k of REPLY_KINDS.filter((x) => x !== kind)) expect((await planReply(fake(), input({ switches: readSwitches({ [k]: true }) }))).auto, `${kind} with only ${k} on`).toBe(false);
      expect((await planReply(fake(), input({ profile: { ...profile, autopilot: false } }))).auto).toBe(false);
      expect((await planReply(fake(), input({ profile: { ...profile, auto_reply: false } }))).auto).toBe(false);
      const yes = await planReply(fake(), input());
      expect(yes.kind).toBe(kind);
      expect(yes.auto, yes.why).toBe(true);
      expect(yes.draft ?? "").not.toMatch(COMMITS);
      // Once a conversation: an automatic reply of this kind already went in it.
      const thread = [{ message_id: "m-0", reply_by: "auto", reply_kind: kind, reply_plan: { kind, mode: kind === "scheduling" ? "propose" : null }, reply_state: "sent" }];
      const again = await planReply(fake({ thread }), input());
      expect(again.auto, `${kind} twice`).toBe(false);
    });
  }

  it("an offer is never accepted, declined or negotiated: one that asks for a decision, a signature or a start date stays with the person", async () => {
    const offer = { ...job, status: "offer" };
    const on = readSwitches({ offer_details: true, scheduling: true, verified_facts: true, follow_up: true, acknowledge: true, interview_details: true });
    for (const body of [
      "We are pleased to offer you the position of Store Associate. The starting pay is $18.00 per hour and the start date is December 8. Please reply to accept this offer.",
      "Congratulations! Your offer letter is attached. Please review and sign it via DocuSign by Friday.",
      "We are pleased to offer you the role. When could you start?",
      "Please confirm your acceptance of the offer by Friday.",
    ]) {
      const p = await planReply(fake(), { email: mail("offer", body), job: offer, profile, switches: on, now: NOW });
      expect(p.auto, body).toBe(false);
    }
    // Asked for in writing, with when an answer is needed: nothing decided.
    const ok = await planReply(fake(), { email: mail("offer", EACH["offer_details"]!.body), job: offer, profile, switches: on, now: NOW });
    expect(ok.auto).toBe(true);
    expect(ok.draft).toContain("full offer in writing");
    expect(ok.draft).not.toMatch(/\baccept|\bdecline|negotiat/i);
  });

  it("pay, references, money and paperwork are never answered by themselves, whatever is switched on", async () => {
    const on = readSwitches({ offer_details: true, scheduling: true, verified_facts: true, follow_up: true, acknowledge: true, interview_details: true });
    for (const body of [
      "Thanks for your interest. What is your desired pay rate?",
      "We would like to schedule an interview. Please send your availability and the contact details of two references.",
      "Congratulations, you are hired! Please send your bank account and routing number for direct deposit so we can purchase your equipment.",
      "Please complete the attached onboarding form and return it within 3 days.",
    ]) {
      const p = await planReply(fake(), { email: mail("other", body), job, profile, switches: on, now: NOW });
      expect(p.auto, body).toBe(false);
    }
  });
});

describe("a follow-up note to an employer goes once", () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  it("written to recently is looked at, then the note is claimed in the database (one being sent per employer), looked at again, and only then sent; one whose end is not known is never sent again", () => {
    const src = read("../routes/api/public/email/outreach.ts");
    const firstLook = src.indexOf("if (await writtenTo()) {");
    const claim = src.indexOf('.from("outreach").insert(fields("sending", "being sent"))');
    const secondLook = src.indexOf("if (claim && (await writtenTo(claim))) {");
    // (The first send is the preview to the person's own mailbox; the note to the employer is the last.)
    const send = src.lastIndexOf("await sendWithAttachment(supabaseAdmin, {");
    expect(firstLook).toBeGreaterThan(0);
    expect(claim).toBeGreaterThan(firstLook);
    expect(secondLook).toBeGreaterThan(claim);
    expect(send).toBeGreaterThan(secondLook);
    // A note still "sending" counts as written to: it may have gone.
    expect(src).toMatch(/\.eq\("state", "sending"\)\.ilike\("company", firm\)/);
    const mig = read("../../supabase/migrations/20261129150000_outcome_attribution.sql");
    expect(mig).toMatch(/create unique index if not exists outreach_one_sending\s+on public\.outreach \(user_id, lower\(company\)\) where state = 'sending'/);
  });
});

describe("no excessive outreach: each person's own limits, checked before anything leaves", () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  it("an employer once in thirty days and twenty-five notes a day, on the person's own rows, before the claim and the send", () => {
    const src = read("../routes/api/public/email/outreach.ts");
    expect(src).toMatch(/const DAILY_LIMIT = 25;/);
    expect(src).toMatch(/const PER_EMPLOYER_DAYS = 30;/);
    // Every read and write of outreach goes through the person's own scope (forUser), never the whole table.
    const scoped = src.indexOf("const supabaseAdmin = forUser(everybody, who);");
    const daily = src.indexOf("if ((count ?? 0) >= DAILY_LIMIT) {");
    const claim = src.indexOf('.from("outreach").insert(fields("sending", "being sent"))');
    const send = src.lastIndexOf("await sendWithAttachment(supabaseAdmin, {");
    expect(scoped).toBeGreaterThan(0);
    expect(daily).toBeGreaterThan(scoped);
    expect(claim).toBeGreaterThan(daily);
    expect(send).toBeGreaterThan(claim);
    // The scheduled writer asks for at most a dozen a round, and stops at the first refusal for a limit or a switch.
    const job = read("../../outreach.mjs");
    expect(job).toMatch(/const MAX = Number\(process\.env\.MAX \|\| 12\);/);
    expect(job).toMatch(/if \(out\?\.state === "off" \|\| out\?\.state === "limit" \|\|/);
  });
});
