/* eslint-disable @typescript-eslint/no-explicit-any */
// The mail pipeline end to end, for many synthetic people at once, against
// the real database API (PostgREST, built from the production structure by
// loadtest/e2e/run.mjs): each person's mail filed, an assessment invitation
// recorded, an interview request answered with a draft, an offer told, a
// rejection marked, a reply never written tried once more, each through the
// same per-person client the scheduled job uses (scope.server.ts forUser).
// Gmail is a recording stand-in: nothing is sent anywhere. No model key:
// rules and the plain interview reply only.
//
// Skipped unless E2E_REST_URL is set (run.mjs sets it with the stack up).
import crypto from "node:crypto";

import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it, vi } from "vitest";

/** A deadline the invitation states, five days after the test's own clock (a fixed date expires the invitation). */
const inDays = (from: Date, d: number) => new Date(from.getTime() + d * 86_400_000).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/New_York" });

const REST = process.env["E2E_REST_URL"];
const SECRET = process.env["E2E_JWT_SECRET"] ?? "";
const N = Number(process.env["E2E_PEOPLE"] ?? "2");

const notices: Array<{ who: string; subject: string; body: string }> = [];
vi.mock("@/lib/gmail.server", () => ({
  sendToSelf: async (sb: any, subject: string, body: string) => {
    notices.push({ who: String(sb.forUserId), subject, body: String(body ?? "") });
    return { ok: true };
  },
  sendWithAttachment: async (sb: any, o: any) => {
    notices.push({
      who: String(sb.forUserId),
      subject: String(o?.subject ?? ""),
      body: String(o?.body ?? o?.text ?? ""),
    });
    return { ok: true };
  },
  ownAddress: async (sb: any) => `${String(sb.forUserId)}@example.test`,
  fetchMessages: async () => [],
  // Replies "sent" are recorded here, never sent.
  sendReply: async (sb: any, o: any) => {
    replies.push({ who: String(sb.forUserId), threadId: String(o?.threadId ?? "") });
    return { ok: true };
  },
  messageIdHeader: async () => null,
  // Nothing written from Gmail itself in these conversations.
  answeredInGmail: async () => false,
}));
const replies: Array<{ who: string; threadId: string }> = [];

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function serviceJwt() {
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ role: "service_role", iss: "e2e", exp: Math.floor(Date.now() / 1000) + 3600 });
  const sig = crypto.createHmac("sha256", SECRET).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}
const uid = (i: number) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;

/** One person's mail: an assessment, an interview request, an offer, a rejection, a receipt, a reply never written. */
function mailFor(i: number, now: Date) {
  const n = i * 1000;
  const at = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
  const m = (k: string, from: string, subject: string, body: string, h: number) => ({
    message_id: `p${i + 1}-${k}`,
    thread_id: `p${i + 1}-t-${k}`,
    from_addr: from,
    to_addr: `person${i + 1}@example.test`,
    subject,
    body,
    received_at: at(h),
  });
  return [
    m(
      "assessment",
      "no-reply@hirevue.example.test",
      `Synthetic Employer ${n}: complete your HireVue assessment for Store Associate`,
      `Thank you for applying to Synthetic Employer ${n}. As a next step, please complete your HireVue video assessment by ${inDays(now, 5)}. ` +
        `The use of AI tools such as ChatGPT is not permitted. The assessment must be completed by you. Start here: https://app.hirevue.example.test/i/${n}`,
      3,
    ),
    m(
      "interview",
      `recruiter${i + 1}@employer${n}.example.test`,
      `Interview request: Store Associate at Synthetic Employer ${n}`,
      `Hi, thank you for your application to Synthetic Employer ${n}. We would like to schedule an interview with you for the Store Associate role. ` +
        "Could you let us know your availability over the next few days?",
      2,
    ),
    m(
      "offer",
      `hiring${i + 1}@employer${n}.example.test`,
      `Offer of employment: Store Associate, Synthetic Employer ${n}`,
      `We are pleased to offer you the position of Store Associate at Synthetic Employer ${n}. The starting pay is $18.00 per hour and the start date is December 8. ` +
        "Please reply to accept this offer.",
      1,
    ),
    m(
      "rejection",
      "no-reply@ats.example.test",
      `Your application to Synthetic Employer ${n + 1}`,
      `Thank you for your interest in Synthetic Employer ${n + 1}. Unfortunately, we have decided to move forward with other candidates for the Store Associate position.`,
      4,
    ),
    m(
      "receipt",
      "no-reply@ats.example.test",
      `Thank you for applying to Synthetic Employer ${n + 2}`,
      `We have received your application for Store Associate at Synthetic Employer ${n + 2}. Our team will review it.`,
      5,
    ),
  ];
}

const agentRuns: Array<{ state: string }> = [];

describe.skipIf(!REST)(`the mail pipeline for ${N} people at once`, () => {
  let admin: any;
  const now = new Date();
  beforeAll(async () => {
    admin = createClient(String(REST), serviceJwt(), { auth: { persistSession: false } });
    // A reply that was never written, from before the quota fix.
    for (let i = 0; i < N; i++) {
      await admin.from("emails").insert({
        user_id: uid(i),
        message_id: `p${i + 1}-held`,
        thread_id: `p${i + 1}-t-held`,
        direction: "in",
        category: "action_needed",
        from_addr: `coordinator${i + 1}@employer${i * 1000}.example.test`,
        subject: "Please send your availability",
        body: "Could you send us the days you are available next week?",
        received_at: new Date(now.getTime() - 20 * 3_600_000).toISOString(),
        reply_state: "none",
        reply_error: "no draft was written",
      });
    }
    const { forUser } = await import("@/lib/scope.server");
    const { ingestMessages } = await import("@/lib/email.server");
    const { tellOwner, assessmentsMoveOn } = await import("@/lib/moments.server");
    const { redraftHeld } = await import("@/lib/redraft.server");
    // Six at a time, as the scheduled job's six mail groups.
    const people = Array.from({ length: N }, (_, i) => i);
    for (let g = 0; g < people.length; g += 6) {
      await Promise.all(
        people.slice(g, g + 6).map(async (i) => {
          const scoped = forUser(admin, uid(i));
          await ingestMessages(scoped, mailFor(i, now));
          await tellOwner(scoped, now);
          await assessmentsMoveOn(scoped, now);
          // The assessment agent, where its migration is applied. The page
          // reader is given nothing: no employer site is reached from here.
          const { runAssessmentAgent } = await import("@/lib/assessagent.server");
          agentRuns.push(await runAssessmentAgent(scoped, now, { readPage: async () => ({ ok: false, why: "failed" }), send: async () => ({ ok: true }) }));
          await redraftHeld(scoped, { deadline: Date.now() + 20_000, most: 4, now });
        }),
      );
    }
  }, 600_000);

  it("every person's mail is filed under them, and nobody else's", async () => {
    for (let i = 0; i < N; i++) {
      const { data } = await admin.from("emails").select("message_id").eq("user_id", uid(i));
      const ids = (data ?? []).map((r: any) => String(r.message_id));
      expect(ids.length).toBe(6);
      expect(ids.every((id: string) => id.startsWith(`p${i + 1}-`))).toBe(true);
    }
  });

  it("each person's assessment invitation is recorded under them, with what it says about AI and about handing it over", async () => {
    const { data } = await admin
      .from("assessments")
      .select("user_id, provider, ai_stance, due_at, link");
    expect((data ?? []).length).toBe(N);
    for (let i = 0; i < N; i++) {
      const mine = (data ?? []).filter((a: any) => a.user_id === uid(i));
      expect(mine.length).toBe(1);
      expect(mine[0].provider).toBe("HireVue");
      expect(mine[0].ai_stance).toBe("prohibited");
      expect(String(mine[0].link)).toContain(`/i/${i * 1000}`);
    }
  });

  it("the assessment agent keeps each person's HireVue interview theirs, with the employer's words as evidence, and the database refuses to hand it to anyone else", async () => {
    // Before migration 20261130130000 the agent does nothing, and says so.
    if (agentRuns.every((r) => r.state === "not migrated")) return;
    const { data } = await admin
      .from("assessments")
      .select("id, user_id, provider_key, test_kind, executor, executor_reason, ai_stance, delegation, permission_evidence, brief");
    for (let i = 0; i < N; i++) {
      const mine = (data ?? []).filter((a: any) => a.user_id === uid(i));
      expect(mine.length).toBe(1);
      expect(mine[0]).toMatchObject({ provider_key: "hirevue", test_kind: "video_interview", executor: "person", executor_reason: "measures_the_person", ai_stance: "prohibited", delegation: "prohibited" });
      expect(mine[0].permission_evidence.map((e: any) => `${e.about}:${e.where}:${e.stance}`).sort()).toEqual(["ai:invitation:prohibited", "delegation:invitation:prohibited"]);
      expect(mine[0].brief).toMatchObject({ yours: true, time_from: "provider" });
      const { error } = await admin.from("assessments").update({ executor: "agent" }).eq("id", mine[0].id);
      expect(String(error?.message ?? "")).toMatch(/assessments_agent_needs_both/);
    }
  });

  it("an interview request is answered with a draft, left for the person: never sent", async () => {
    for (let i = 0; i < N; i++) {
      const { data } = await admin
        .from("emails")
        .select("reply_state, reply_draft")
        .eq("message_id", `p${i + 1}-interview`)
        .single();
      expect(data.reply_state).toBe("draft");
      expect(String(data.reply_draft ?? "")).not.toBe("");
    }
  });

  it("the offer and the assessment are told to their own person only, never another's", async () => {
    for (let i = 0; i < N; i++) {
      const mine = notices.filter((x) => x.who === uid(i));
      expect(mine.length).toBeGreaterThanOrEqual(2);
      const others = Array.from({ length: N }, (_, k) => k)
        .filter((k) => k !== i)
        .map((k) => `Synthetic Employer ${k * 1000}`);
      for (const x of mine)
        for (const o of others)
          expect(
            `${x.subject}\n${x.body}`.includes(`${o} `) || `${x.subject}\n${x.body}`.endsWith(o),
          ).toBe(false);
    }
  });

  it("a reply never written is tried once more and, still needing an answer, left as a draft", async () => {
    for (let i = 0; i < N; i++) {
      const { data } = await admin
        .from("emails")
        .select("reply_state, reply_error")
        .eq("message_id", `p${i + 1}-held`)
        .single();
      expect(
        data.reply_state === "draft" ||
          String(data.reply_error).startsWith("no draft was written (retried)"),
      ).toBe(true);
      expect(data.reply_state).not.toBe("approved");
    }
  });

  it("an approved reply goes once per word from the employer: the older of two in a conversation, and the engine's own approval with autopilot off, go back to drafts", async () => {
    const { forUser } = await import("@/lib/scope.server");
    const { sendApprovedReplies } = await import("@/lib/email.server");
    const at = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
    // Who cleared a reply is a newer column (20261129150000). On a database
    // without it, the conversation rules are checked and the origin is not.
    const origin = !(await admin.from("emails").select("reply_by").limit(1)).error;
    // And, once replies have kinds (20261129160000), the engine's own goes
    // only as a kind the person switched on: "engine" is one switched on for
    // everyone but person 1; "unswitched" is a kind nobody switched on.
    const kinds = origin && !(await admin.from("emails").select("reply_kind").limit(1)).error;
    for (let i = 0; i < N; i++) {
      const row = (k: string, thread: string, h: number, by: string | null, kind: string | null = null) => ({
        user_id: uid(i),
        message_id: `p${i + 1}-send-${k}`,
        thread_id: `p${i + 1}-send-${thread}`,
        direction: "in",
        category: "interview",
        from_addr: `talent${i + 1}@employer${i * 1000}.example.test`,
        subject: "Interview",
        body: "When are you free?",
        received_at: at(h),
        reply_state: "approved",
        reply_draft: "Thank you. I am free on Tuesday.",
        ...(origin ? { reply_by: by } : {}),
        ...(kinds ? { reply_kind: kind } : {}),
      });
      await admin
        .from("emails")
        .insert([
          row("old", "same", 3, "auto", "scheduling"),
          row("new", "same", 2, "auto", "scheduling"),
          row("mine", "own", 2, null),
          row("engine", "engine", 2, "auto", "scheduling"),
          ...(kinds ? [row("unswitched", "unswitched", 2, "auto", "follow_up")] : []),
        ]);
      if (kinds && i > 0)
        await admin.from("reply_switches").upsert({ user_id: uid(i), scheduling: true }, { onConflict: "user_id" });
    }
    // Person 1's autopilot is off: the engine's approvals are theirs to send, not ours.
    const { data: before } = await admin.from("profile").select("user_id, autopilot, auto_reply");
    await admin
      .from("profile")
      .update({ autopilot: false, auto_reply: true })
      .eq("user_id", uid(0));
    for (let i = 1; i < N; i++)
      await admin
        .from("profile")
        .update({ autopilot: true, auto_reply: true })
        .eq("user_id", uid(i));
    replies.length = 0;
    for (let i = 0; i < N; i++) await sendApprovedReplies(forUser(admin, uid(i)));
    // A second pass, as the next reading of the mailbox would: nothing more goes.
    for (let i = 0; i < N; i++) await sendApprovedReplies(forUser(admin, uid(i)));
    for (let i = 0; i < N; i++) {
      const { data } = await admin
        .from("emails")
        .select("message_id, reply_state, reply_error")
        .eq("user_id", uid(i))
        .like("message_id", `p${i + 1}-send-%`);
      const by = Object.fromEntries(
        (data ?? []).map((r: any) => [
          String(r.message_id).replace(/^p\d+-send-/, ""),
          r.reply_state,
        ]),
      );
      const sent = replies
        .filter((r) => r.who === uid(i))
        .map((r) => r.threadId.replace(/^p\d+-send-/, ""))
        .sort();
      expect(by["old"]).toBe("draft");
      expect(by["mine"]).toBe("sent");
      if (kinds) expect(by["unswitched"]).toBe("draft");
      if (i === 0 && origin) {
        expect(by["new"]).toBe("draft");
        expect(by["engine"]).toBe("draft");
        expect(sent).toEqual(["own"]);
      } else {
        expect(by["new"]).toBe("sent");
        expect(by["engine"]).toBe("sent");
        expect(sent).toEqual(["engine", "own", "same"]);
      }
    }
    // The Gmail bridge's road: what it is handed is claimed first, so the
    // panel's own sender cannot send it as well, and a claim the bridge
    // never answers is not sent again by anyone.
    const { pendingReplies } = await import("@/lib/email.server");
    for (let i = 0; i < N; i++) {
      await admin.from("emails").insert({
        user_id: uid(i),
        message_id: `p${i + 1}-bridge`,
        thread_id: `p${i + 1}-bridge`,
        direction: "in",
        category: "interview",
        from_addr: `talent${i + 1}@employer${i * 1000}.example.test`,
        subject: "Interview",
        body: "When are you free?",
        received_at: at(1),
        reply_state: "approved",
        reply_draft: "Thank you. I am free on Tuesday.",
      });
      const handed = (await pendingReplies(forUser(admin, uid(i)))).replies.map(
        (r: any) => r.message_id,
      );
      expect(handed).toEqual([`p${i + 1}-bridge`]);
    }
    replies.length = 0;
    for (let i = 0; i < N; i++) await sendApprovedReplies(forUser(admin, uid(i)));
    for (let i = 0; i < N; i++) {
      expect((await pendingReplies(forUser(admin, uid(i)))).replies).toEqual([]);
      const { data } = await admin
        .from("emails")
        .select("reply_state, reply_error")
        .eq("message_id", `p${i + 1}-bridge`)
        .single();
      expect([data.reply_state, data.reply_error]).toEqual(["failed", "sending"]);
    }
    expect(replies).toEqual([]);
    // The switches as they were.
    for (const p of before ?? [])
      await admin
        .from("profile")
        .update({ autopilot: p.autopilot, auto_reply: p.auto_reply })
        .eq("user_id", p.user_id);
  });
});
