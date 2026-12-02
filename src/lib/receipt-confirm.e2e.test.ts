/* eslint-disable @typescript-eslint/no-explicit-any */
// Assurance (agent EXE, increment 4): from the press to the employer's receipt, on the real database API.
//
// Run only by loadtest/e2e/scenarios.mjs "receipt-confirms", after the real applier's round on the mock portal
// (E2E_PHASE=receipts, with the stack up). Each person's mock mailbox is read by the mail pipeline's own code
// (email.server.ts ingestMessages, through the per-person client the scheduled job uses). The mailbox holds:
//
//   own      a receipt naming the employer and title of one application this person sent
//   held     a receipt for one application whose Submit was pressed and whose confirmation was never read
//   nowhere  a receipt from an employer nobody applied to
//   others   a receipt naming an employer only ANOTHER person applied to (their held application that gets no
//            receipt of its own), delivered to this person
//
// What each did to the record is asserted by the scenario itself, from the database (which message was filed under
// which application, and each application's status and confirmation). Here: only that the pipeline read the mail.
// Gmail is a stand-in: nothing is sent anywhere. No model key: rules only.
import crypto from "node:crypto";

import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

const REST = process.env["E2E_REST_URL"];
const SECRET = process.env["E2E_JWT_SECRET"] ?? "";
const N = Number(process.env["E2E_PEOPLE"] ?? "2");
const WANTED =
  process.env["E2E_PHASE"] === "receipts" || process.env["E2E_PHASE"] === "receipts-again";

vi.mock("@/lib/gmail.server", () => ({
  sendToSelf: async () => ({ ok: true }),
  sendWithAttachment: async () => ({ ok: true }),
  ownAddress: async (sb: any) => `${String(sb.forUserId)}@example.test`,
  fetchMessages: async () => [],
  sendReply: async () => ({ ok: true }),
  messageIdHeader: async () => null,
  answeredInGmail: async () => false,
}));

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function serviceJwt() {
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ role: "service_role", iss: "e2e", exp: Math.floor(Date.now() / 1000) + 3600 });
  const sig = crypto.createHmac("sha256", SECRET).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}
const uid = (i: number) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
const postingOf = (url: string) => (String(url).match(/apply\/(\d+)/) ?? [])[1] ?? "";

type Row = {
  id: string;
  url: string;
  company: string;
  title: string;
  status: string;
  help_reason: string | null;
};

/** The first of a person's applications of a kind, by posting number: the one the scenario also names. */
const first = (rows: Row[], keep: (r: Row) => boolean) =>
  rows.filter(keep).sort((a, b) => Number(postingOf(a.url)) - Number(postingOf(b.url)))[0] ?? null;
// By the posting's own address, never by its state: the same mailbox is the same on a second reading.
const ordinary = (r: Row) => /apply\/\d+$/.test(r.url);
const pressedUnread = (r: Row) => /apply\/\d+\?flaky$/.test(r.url);

describe.skipIf(!REST || !WANTED)(
  `receipts for ${N} people, read by the mail pipeline's own code`,
  () => {
    it("each person's mailbox is read once, under that person", async () => {
      const admin: any = createClient(String(REST), serviceJwt(), {
        auth: { persistSession: false },
      });
      const { forUser } = await import("@/lib/scope.server");
      const { ingestMessages } = await import("@/lib/email.server");
      const now = Date.now();
      const jobs: Row[][] = [];
      for (let i = 0; i < N; i++) {
        const { data, error } = await admin
          .from("jobs")
          .select("id, url, company, title, status, help_reason")
          .eq("user_id", uid(i));
        expect(error).toBeNull();
        jobs.push((data ?? []) as Row[]);
      }
      for (let i = 0; i < N; i++) {
        const mine = jobs[i] ?? [];
        const own = first(mine, ordinary);
        const held = first(mine, pressedUnread);
        // Another person's SECOND held application: the one that gets no receipt of its own, at an employer whose name
        // shares no word with any of this person's.
        const theirs =
          (jobs[(i + 1) % N] ?? [])
            .filter(pressedUnread)
            .sort((a, b) => Number(postingOf(a.url)) - Number(postingOf(b.url)))[1] ?? null;
        const m = (k: string, subject: string, body: string, minutes: number) => ({
          message_id: `p${i + 1}-${k}`,
          thread_id: `p${i + 1}-t-${k}`,
          from_addr: "no-reply@ats.example.test",
          to_addr: `person${i + 1}@example.test`,
          subject,
          body,
          received_at: new Date(now - minutes * 60_000).toISOString(),
        });
        const receipt = (k: string, r: { company: string; title: string }, minutes: number) =>
          m(
            k,
            `Thank you for applying to ${r.company}`,
            `We have received your application for ${r.title} at ${r.company}. Our team will review it and contact you if there is a match.`,
            minutes,
          );
        const box = [
          ...(own ? [receipt(`own-${postingOf(own.url)}`, own, 4)] : []),
          ...(held ? [receipt(`held-${postingOf(held.url)}`, held, 3)] : []),
          receipt(
            "nowhere",
            { company: `Nowhere Trading Company ${i + 1}`, title: "Store Associate" },
            2,
          ),
          ...(theirs && N > 1 ? [receipt(`others-${postingOf(theirs.url)}`, theirs, 1)] : []),
        ];
        const stats = await ingestMessages(forUser(admin, uid(i)), box);
        expect(stats.received).toBe(box.length);
        expect(stats.errors).toBe(0);
      }
    }, 600_000);
  },
);
