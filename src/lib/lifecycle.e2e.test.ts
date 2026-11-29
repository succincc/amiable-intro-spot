/* eslint-disable @typescript-eslint/no-explicit-any */
// Ordinary autopilot from a new account to an answered mailbox, with no
// extension anywhere: the panel's own server code, each person with their
// own signed-in session, against the real database API (PostgREST) over the
// production structure (loadtest/e2e/noextension.mjs builds it, runs the
// real applier between the two phases, and reads the employers' record).
//
//   E2E_PHASE=start   every person stops, is refused START while something
//                     is missing, finishes onboarding (mailbox connected,
//                     every fact said on their behalf confirmed, a key of
//                     their own), and starts
//   (the applier's round runs here: forusers.mjs apply.mjs, no extension)
//   E2E_PHASE=after   the feed says what was sent, by ApplyNow; what waits
//                     on the person is theirs to do in any browser; the
//                     optional hand-off is recorded as theirs; the health
//                     check finds a living system with no extension
//                     heartbeat; and nobody's rows reach anybody else
//
// At no point does an agent row written by an extension exist: the only
// heartbeat is the one the cloud applier writes for itself.
//
// Skipped unless E2E_REST_URL, E2E_JWT_SECRET and E2E_PHASE are set.
import crypto from "node:crypto";

import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import { readActivity, readJourney, recordHandled, setRunning, type JourneyDb } from "./journey.server";

const REST = process.env["E2E_REST_URL"];
const SECRET = process.env["E2E_JWT_SECRET"] ?? "";
const PHASE = process.env["E2E_PHASE"] ?? "";
const N = Number(process.env["E2E_PEOPLE"] ?? "3");
const PER = Number(process.env["E2E_PER"] ?? "4");

const notices: Array<{ who: string; subject: string }> = [];
vi.mock("@/lib/gmail.server", () => ({
  // Nothing is sent anywhere: what would be sent is counted.
  sendToSelf: async (sb: any, subject: string) => {
    notices.push({ who: String(sb.forUserId ?? ""), subject });
    return { ok: true };
  },
}));

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function jwt(claims: Record<string, unknown>) {
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ iss: "e2e", exp: Math.floor(Date.now() / 1000) + 3600, ...claims });
  return `${head}.${body}.${crypto.createHmac("sha256", SECRET).update(`${head}.${body}`).digest("base64url")}`;
}
const uid = (i: number) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
/** One person's own session, as the panel has it once they are signed in. */
const as = (i: number) => {
  const token = jwt({ sub: uid(i), role: "authenticated", aud: "authenticated" });
  return createClient(String(REST), token, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
};
const db = (i: number) => as(i) as unknown as JourneyDb;
/** The server's own key, used only where the real server uses it (the clock route's turns), scoped to one person. */
const admin = () => createClient(String(REST), jwt({ role: "service_role" }), { auth: { persistSession: false } });
const people = Array.from({ length: N }, (_, i) => i);

describe.skipIf(!REST || !SECRET || PHASE !== "start")("onboarding to START, with no extension", () => {
  it("nobody has a heartbeat: no extension, and no round yet", async () => {
    const { data, error } = await admin().from("agent").select("user_id,version,last_seen");
    expect(error).toBeNull();
    expect((data ?? []).filter((r: any) => r.last_seen)).toEqual([]);
  });

  it("each person stops, and is refused START with the reasons while onboarding is unfinished", async () => {
    for (const i of people) {
      // The first thing the panel does for a person let in: their own workspace.
      const made = await (as(i) as any).rpc("ensure_workspace");
      expect(made.error).toBeNull();
      expect(made.data).toBe("ready");
      expect(await setRunning(db(i), false)).toMatchObject({ ok: true, running: false });
      const j = await readJourney(db(i));
      expect(j.running).toBe(false);
      expect(j.steps.find((s) => s.key === "account")?.done).toBe(true);
      expect(j.steps.find((s) => s.key === "resume")?.done).toBe(true);
      expect(j.steps.find((s) => s.key === "preferences")?.done).toBe(true);
      // No mailbox connected yet: START is refused, and says so.
      expect(j.steps.find((s) => s.key === "email")?.done).toBe(false);
      expect(j.canStart).toBe(false);
      const refused = await setRunning(db(i), true);
      expect(refused.ok).toBe(false);
      if (!refused.ok) expect(refused.unmet.map((u) => u.key)).toContain("email");
      // No precondition names a device, an install or the extension.
      expect(JSON.stringify(j.preconditions)).not.toMatch(/extension|chrome|install|computer|device/i);
    }
    const { data } = await admin().from("profile").select("autopilot");
    expect((data ?? []).every((p: any) => p.autopilot === false)).toBe(true);
  });

  it("each finishes onboarding with their own session, in a browser alone, and starts", async () => {
    const { saveReviewItem, loadReview } = await import("@/lib/review.server");
    for (const i of people) {
      const mine = as(i);
      // The mailbox, as Google's consent leaves it (the callback stores the
      // token for the signed-in person; a made-up one here).
      const tok = await mine.from("google_tokens").upsert(
        { id: 1, refresh_token: `e2e-refresh-${i + 1}`, email: `person${i + 1}@example.test`, connected_at: new Date().toISOString() } as never,
        { onConflict: "user_id" },
      );
      expect(tok.error).toBeNull();
      // A writing key of their own (everyone but the owner must have one).
      if (i > 0) {
        const key = await mine.from("user_keys").upsert({ gemini_key: `e2eOwnKeyPerson${i + 1}NotReal` } as never, { onConflict: "user_id" });
        expect(key.error).toBeNull();
      }
      // Everything said on their behalf, confirmed by them, one item at a time.
      for (let pass = 0; pass < 40; pass++) {
        const { review } = await loadReview(mine as never);
        const item = review.entries.find(
          (e) => e.source === "fact" || e.source === "statement" || (e.source === "answer" && e.conflicting),
        );
        if (!item) break;
        const answer = item.onFile ?? item.options[0] ?? "Yes";
        const saved = await saveReviewItem(mine as never, { key: item.key, answer, skip: false });
        if (!saved.ok && item.skippable) {
          expect((await saveReviewItem(mine as never, { key: item.key, answer: "", skip: true })).ok).toBe(true);
        } else expect(saved, `person ${i + 1}: ${item.source} ${item.reason}`).toMatchObject({ ok: true });
      }
      const j = await readJourney(db(i));
      expect(j.preconditions.filter((p) => !p.met).map((p) => p.key)).toEqual([]);
      expect(j.canStart).toBe(true);
      const started = await setRunning(db(i), true, async () => true);
      expect(started).toMatchObject({ ok: true, running: true, backfill: "started" });
      expect((await readJourney(db(i))).running).toBe(true);
    }
    const { data } = await admin().from("profile").select("autopilot");
    expect((data ?? []).filter((p: any) => p.autopilot === true)).toHaveLength(N);
    // Still no heartbeat from anything: START needed none.
    const hb = await admin().from("agent").select("last_seen");
    expect((hb.data ?? []).filter((r: any) => r.last_seen)).toEqual([]);
  });
});

describe.skipIf(!REST || !SECRET || PHASE !== "after")("after the server's round, with no extension", () => {
  it("the only heartbeat is the cloud applier's own", async () => {
    const { data, error } = await admin().from("agent").select("user_id,version,last_seen");
    expect(error).toBeNull();
    const seen = (data ?? []).filter((r: any) => r.last_seen);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((r: any) => r.version === "cloud-agent")).toBe(true);
  });

  it("each person's feed says what was sent, by ApplyNow, and what is theirs to do", async () => {
    for (const i of people) {
      const a = await readActivity(db(i), 14);
      expect(a.running).toBe(true);
      // Every ordinary posting went, and each is said as sent by ApplyNow.
      const ordinary = PER - (PER > 2 ? 1 : 0) - (PER > 3 ? 1 : 0);
      expect(a.counts.sent).toBe(ordinary);
      expect(a.byYou).toEqual({ sent: 0, confirmed: 0 });
      expect(a.items.filter((x) => x.kind === "sent").every((x) => x.by === "applynow")).toBe(true);
      // The posting whose employer wanted a person waits for them (set out
      // as a human check, or held as a send that may have gone): theirs to
      // decide, in the panel, on any device. Never the extension's.
      const theirs = a.items.filter((x) => x.kind === "handoff" || x.kind === "uncertain");
      expect(theirs).toHaveLength(PER > 2 ? 1 : 0);
      for (const h of theirs) {
        expect(h.needsYou).toBe(true);
        expect(String(h.action)).not.toMatch(/extension|install/i);
      }
      // The job-board posting on their Apply-yourself list was left alone by the round.
      expect(a.applyYourself).toBe(1);
      // Nobody else's posting or employer is in it.
      const others = people.filter((p) => p !== i).map((p) => `Synthetic Employer ${p * 1000}`);
      for (const o of others) expect(JSON.stringify(a)).not.toContain(`${o}"`);
    }
  });

  it("the optional hand-off is recorded as the person's own, apart from what ApplyNow sent", async () => {
    const before = await readActivity(db(0), 14);
    // The board posting on person 1's list, as their own page reads it.
    const list = await as(0)
      .from("jobs")
      .select("id,attempts,board_routes!board_routes_job_id_fkey(board,handoff)")
      .eq("status", "needs_help")
      .eq("help_reason", "apply_yourself");
    expect(list.error).toBeNull();
    const row = (list.data ?? [])[0] as any;
    expect(row?.id).toBeTruthy();
    // The engine never opened it: a board is never applied on.
    expect(row.attempts ?? 0).toBe(0);
    expect(row.board_routes?.[0]?.handoff?.open_url).toMatch(/^https:\/\//);
    // Another person cannot record it.
    expect((await recordHandled(db(1), String(row.id), "applied")).ok).toBe(false);
    expect(await recordHandled(db(0), String(row.id), "applied")).toMatchObject({ ok: true, state: "applied" });
    const after = await readActivity(db(0), 14);
    expect(after.counts.sent).toBe(before.counts.sent);
    expect(after.byYou.sent).toBe(1);
    expect(after.applyYourself).toBe(0);
    expect(after.items.find((x) => x.jobId === row.id)).toMatchObject({ kind: "sent", by: "you" });
    const { data } = await admin().from("jobs").select("apply_mode,status,submitted_at").eq("id", String(row.id)).maybeSingle();
    expect(data).toMatchObject({ apply_mode: "by_hand", status: "applied" });
    expect((data as any)?.submitted_at).toBeTruthy();
    // Its "sent" event says whose it was; every other person's list is untouched.
    const ev = await admin().from("job_events").select("detail").eq("job_id", String(row.id)).eq("kind", "sent").maybeSingle();
    expect((ev.data as any)?.detail?.apply_mode).toBe("by_hand");
    expect((await readActivity(db(1), 14)).applyYourself).toBe(1);
  });

  it("the health check finds a living system by the server's own round, with no extension heartbeat", async () => {
    const { forUser } = await import("@/lib/scope.server");
    const { healthCheck } = await import("@/lib/moments.server");
    for (const i of people) {
      const mine = forUser(admin(), uid(i));
      // The mailbox read, as the clock's mail turn leaves it.
      const read = await mine.from("email_sync").upsert({ id: 1, last_run_at: new Date().toISOString(), last_status: "ok", last_error: null }, { onConflict: "id" });
      expect(read.error).toBeNull();
      // No heartbeat at all: the last round on record is proof enough.
      await mine.from("agent").update({ last_seen: null }).eq("id", 1);
      const round = await mine.from("runs").select("started_at").eq("kind", "apply").order("started_at", { ascending: false }).limit(1).maybeSingle();
      expect(round.data?.started_at, `person ${i + 1}: the applier's round is on record`).toBeTruthy();
      const h = await healthCheck(mine, new Date());
      const { data } = await mine.from("profile").select("health_state").eq("id", 1).maybeSingle();
      expect(String(data?.health_state ?? "")).not.toMatch(/No application round/);
      expect(h.problems, String(data?.health_state ?? "")).toBe(0);
    }
    expect(notices.filter((n) => /needs a look/.test(n.subject))).toEqual([]);
  });
});
