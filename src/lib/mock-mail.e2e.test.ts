/* eslint-disable @typescript-eslint/no-explicit-any */
// The mock candidates' mail, end to end, with the production mail code
// unchanged (gmail.server.ts, google.server.ts, email.server.ts) and only
// Google's transport replaced: on this test stack (APN_TEST_STACK=1) the
// base addresses point at the loopback stand-in (loadtest/e2e/gmailstub.mjs),
// which captures everything sent. The clock's own mail turn (tick.ts):
// fetchMessages then ingestMessages, as each person. Then the connection's
// states (expired -> refreshed; revoked -> reconnect; reconnected through
// the callback's own state seal and code exchange), the test-account guard
// on sending, STOP, and the owner's removal of a person.
//
// Skipped unless E2E_MOCK=1 (loadtest/e2e/mock.mjs sets it, with the stack up).
import crypto from "node:crypto";
import fs from "node:fs";
import { spawnSync } from "node:child_process";

import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";

const ON = process.env["E2E_MOCK"] === "1";
const REST = process.env["E2E_REST_URL"];
const SECRET = process.env["E2E_JWT_SECRET"] ?? "";
const DB = process.env["E2E_DB"] ?? "";
const STUB = String(process.env["GMAIL_STANDIN_URL"] ?? "").replace(/\/gmail\/v1\/users\/me$/, "");
const N = 5;
const uid = (i: number) => `00000000-0000-4000-8000-${String(i + 2).padStart(12, "0")}`;
const email = (i: number) => `person${i + 2}@example.test`;
const KEYS = ["central-nj", "north-nj", "south-nj", "pennsylvania", "florida"];
const log: Array<{ who: string; name: string; ok: boolean; seconds: number; result: unknown }> = [];
const note = (who: string, name: string, ok: boolean, t0: number, result: unknown) =>
  log.push({ who, name, ok, seconds: Math.round((Date.now() - t0) / 100) / 10, result });

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function serviceJwt() {
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ role: "service_role", iss: "e2e", exp: Math.floor(Date.now() / 1000) + 3600 });
  return `${head}.${body}.${crypto.createHmac("sha256", SECRET).update(`${head}.${body}`).digest("base64url")}`;
}
function psql(sql: string) {
  const r = spawnSync(
    "psql",
    ["-U", "postgres", "-d", DB, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", sql],
    { encoding: "utf8" },
  );
  if (r.status !== 0) throw new Error(`psql: ${(r.stderr || r.stdout).slice(0, 300)}`);
  return r.stdout.trim();
}
const stub = async (p: string, body?: unknown) =>
  (
    await fetch(`${STUB}${p}`, body ? { method: "POST", body: JSON.stringify(body) } : undefined)
  ).json();

/** Every row of a person in every table that holds a person's id. */
function rowsOf(id: string): Record<string, number> {
  const tables = psql(
    "select table_name from information_schema.columns where table_schema = 'public' and column_name = 'user_id' and table_name in (select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE') order by 1",
  )
    .split("\n")
    .filter(Boolean);
  const out: Record<string, number> = {};
  for (const t of tables) {
    const n = Number(psql(`select count(*) from public.${t} where user_id = '${id}'`));
    if (n) out[t] = n;
  }
  const auth = Number(psql(`select count(*) from auth.users where id = '${id}'`));
  if (auth) out["auth.users"] = auth;
  return out;
}

describe.skipIf(!ON)("mock candidates: mail through the stand-in, guard, STOP, removal", () => {
  let admin: any;
  const ingested: Record<string, any> = {};
  beforeAll(() => {
    admin = createClient(String(REST), serviceJwt(), { auth: { persistSession: false } });
    process.env["GOOGLE_CLIENT_ID"] ??= "mock-client";
    process.env["GOOGLE_CLIENT_SECRET"] ??= "mock-secret";
  });

  it("each mailbox: the expired access token is refreshed at the stand-in, then the clock's mail turn files every message under its own person", async () => {
    const { forUser } = await import("@/lib/scope.server");
    const { getAccessToken } = await import("@/lib/google.server");
    const { fetchMessages } = await import("@/lib/gmail.server");
    const { ingestMessages } = await import("@/lib/email.server");
    const { tellOwner, assessmentsMoveOn } = await import("@/lib/moments.server");
    for (let i = 0; i < N; i++) {
      const t0 = Date.now();
      const scoped = forUser(admin, uid(i));
      const token = await getAccessToken(scoped);
      expect(token).toMatch(/^at-/);
      const msgs = await fetchMessages(scoped, "in:inbox newer_than:6h", 30);
      expect(msgs.length).toBeGreaterThan(0);
      expect(msgs.every((m) => m.to_addr === email(i))).toBe(true);
      const stats = await ingestMessages(scoped, msgs as any);
      await tellOwner(scoped, new Date()).catch(() => null);
      await assessmentsMoveOn(scoped, new Date()).catch(() => null);
      const { data: mine } = await admin
        .from("emails")
        .select("message_id, category, reply_state, job_id")
        .eq("user_id", uid(i));
      const { data: jobs } = await admin
        .from("jobs")
        .select("status, company")
        .eq("user_id", uid(i));
      const byStatus: Record<string, number> = {};
      for (const j of jobs ?? []) byStatus[j.status] = (byStatus[j.status] ?? 0) + 1;
      const cats: Record<string, number> = {};
      for (const e of mine ?? []) cats[e.category] = (cats[e.category] ?? 0) + 1;
      ingested[KEYS[i]!] = {
        fetched: msgs.length,
        filed: (mine ?? []).length,
        matchedToPosting: (mine ?? []).filter((e: any) => e.job_id).length,
        categories: cats,
        jobs: byStatus,
        stats,
      };
      expect((mine ?? []).length).toBe(msgs.length);
      note(
        KEYS[i]!,
        "mail fetched from the stand-in and filed (receipts, rejection, interview, assessment, offer)",
        true,
        t0,
        ingested[KEYS[i]!],
      );
    }
    // Nobody's mail under anybody else.
    const { data: all } = await admin.from("emails").select("user_id, to_addr");
    for (const e of all ?? []) {
      const i = Array.from({ length: N }, (_, k) => k).find((k) => uid(k) === e.user_id);
      if (i != null && e.to_addr) expect(e.to_addr).toBe(email(i));
    }
  }, 300_000);

  it("the assessment invitation with written permission is recorded, with the employer's words as evidence", async () => {
    const t0 = Date.now();
    const { data } = await admin.from("assessments").select("*").eq("user_id", uid(1));
    const a = (data ?? [])[0] ?? null;
    note(
      KEYS[1]!,
      "assessment invitation recorded (fixture link, AI + delegation stance)",
      !!a,
      t0,
      a
        ? {
            link: String(a.link ?? "").replace(/^https?:\/\/[^/]+/, "<portal>"),
            ai: a.ai_stance,
            delegation: a.delegation ?? null,
            executor: a.executor ?? null,
            evidence: (a.permission_evidence ?? []).map((e: any) => `${e.about}:${e.stance}`),
          }
        : "no row",
    );
    expect(a).not.toBeNull();
  });

  it("a reply to the employer's test address lands in the stand-in only; a reply to a real address is refused before anything leaves", async () => {
    const { forUser } = await import("@/lib/scope.server");
    const { sendReply } = await import("@/lib/gmail.server");
    const t0 = Date.now();
    const before = await stub("/_calls");
    const scoped = forUser(admin, uid(0));
    const ok = await sendReply(scoped, {
      to: "jordan.recruiter@quillfield-logistics-example-1.example.test",
      subject: "Interview invitation",
      body: "Thank you. Tuesday at 10:00 AM Eastern works for me.\n\nAvery",
    });
    expect(ok.ok).toBe(true);
    const refused = await sendReply(scoped, { to: "someone@gmail.com", subject: "x", body: "y" });
    expect(refused.ok).toBe(false);
    expect(String(refused.error)).toMatch(/test account/i);
    const after = await stub("/_calls");
    // Exactly one send reached the stand-in, and it refused nothing (the server's guard stopped the other first).
    expect((after.send ?? 0) - (before.send ?? 0)).toBe(1);
    expect(after.sendRefused ?? 0).toBe(before.sendRefused ?? 0);
    const sent = await stub("/_sent");
    expect(sent.every((s: any) => s.to.every((t: string) => /\.test$/.test(t)))).toBe(true);
    note(
      KEYS[0]!,
      "interview reply captured by the stand-in; real-address reply refused server-side",
      true,
      t0,
      { captured: sent.length, refused: refused.error },
    );
  });

  it("a revoked grant: no token, the reason stored for the panel's reconnect; reconnected through the callback's own sealed state and code exchange", async () => {
    const { forUser } = await import("@/lib/scope.server");
    const { getAccessToken, signState, readState, exchangeCode } =
      await import("@/lib/google.server");
    const t0 = Date.now();
    const i = 2;
    await stub("/_revoke", { email: email(i) });
    psql(
      `update public.google_tokens set expires_at = now() - interval '1 minute' where user_id = '${uid(i)}'`,
    );
    const scoped = forUser(admin, uid(i));
    expect(await getAccessToken(scoped)).toBeNull();
    const { data: row } = await admin
      .from("google_tokens")
      .select("last_error")
      .eq("user_id", uid(i))
      .single();
    expect(String(row.last_error)).toMatch(/revoked or expired/);
    // Reconnection: the state the panel sends to Google, read back as the callback reads it; the code exchanged at the stand-in.
    const state = await signState(uid(i));
    expect(await readState(state)).toBe(uid(i));
    expect(await readState(`${state}x`)).toBeNull();
    const fresh = await exchangeCode(`code-${email(i)}`);
    expect(fresh.refresh_token).toBe(`rt-${email(i)}`);
    await admin
      .from("google_tokens")
      .update({
        refresh_token: fresh.refresh_token,
        access_token: fresh.access_token,
        expires_at: new Date(Date.now() + 3_600_000).toISOString(),
        last_error: null,
      })
      .eq("user_id", uid(i));
    expect(await getAccessToken(scoped)).toBe(fresh.access_token);
    note(
      KEYS[i]!,
      "revoked -> reconnect reason stored -> reconnected (sealed state + code exchange at the stand-in; SIMULATED consent)",
      true,
      t0,
      { reason: String(row.last_error).slice(0, 60) },
    );
  });

  it("STOP: each candidate's switch turned off as the person", async () => {
    const t0 = Date.now();
    for (let i = 0; i < N; i++)
      psql(`update public.profile set autopilot = false where user_id = '${uid(i)}'`);
    const on = Number(
      psql(
        `select count(*) from public.profile where autopilot and user_id in (${Array.from({ length: N }, (_, i) => `'${uid(i)}'`).join(",")})`,
      ),
    );
    expect(on).toBe(0);
    note("all", "STOP recorded for all five", true, t0, { stillOn: on });
  });

  it("removal: the login alone leaves the person's rows behind (the defect); removal through memberpurge leaves nothing", async () => {
    const { purgePerson } = await import("@/lib/memberpurge.server");
    // Rows of the three loose tables, so both removals have something to take.
    for (const i of [3, 4]) {
      const [job] =
        (await admin.from("jobs").select("id").eq("user_id", uid(i)).limit(1)).data ?? [];
      psql(
        `insert into public.job_events (user_id, job_id, kind) values ('${uid(i)}', '${job.id}', 'mock')`,
      );
      psql(
        `insert into public.posting_seen (user_id, url_hash, why) values ('${uid(i)}', ${1000 + i}, 'mock')`,
      );
      psql(
        `insert into public.assessments (user_id, provider, link) values ('${uid(i)}', 'Fixture', 'http://127.0.0.1/assess/${i}') on conflict do nothing`,
      );
    }
    // Before: the removal as it was (the login deleted, nothing else).
    let t0 = Date.now();
    psql(`delete from auth.users where id = '${uid(3)}'`);
    const leftOld = rowsOf(uid(3));
    note(
      KEYS[3]!,
      "account removal as before the fix (login only)",
      Object.keys(leftOld).length === 0,
      t0,
      { left: leftOld },
    );
    // After: memberpurge, then the login (auth.admin.deleteUser's effect here: the auth row deleted).
    t0 = Date.now();
    const r = await purgePerson(admin, uid(4), async (id) => {
      psql(`delete from auth.users where id = '${id}'`);
      return { error: null };
    });
    const left = rowsOf(uid(4));
    note(
      KEYS[4]!,
      "account removal with the fix (memberpurge, then login)",
      r.ok && Object.keys(left).length === 0,
      t0,
      { purge: r, left },
    );
    expect(r.ok).toBe(true);
    expect(left).toEqual({});
    // The person removed the old way, cleaned up by the same purge (what the owner's retry now does).
    const again = await purgePerson(admin, uid(3), async () => ({ error: null }));
    expect(again.ok).toBe(true);
    expect(rowsOf(uid(3))).toEqual({});
    expect(Object.keys(leftOld).length).toBeGreaterThan(0);
  });

  it("writes its step log", () => {
    if (process.env["MOCK_STEPS"])
      fs.writeFileSync(
        String(process.env["MOCK_STEPS"]),
        JSON.stringify({ log, ingested }, null, 2),
      );
  });
});
