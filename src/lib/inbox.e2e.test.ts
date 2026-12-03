// The Inbox's reads (inbox.server.ts) against the real database API (PostgREST behind the stand-in sign-in)
// over the production structure: headers only, counts per category, pages, a message opened and marked read,
// and nothing of one person's mail reaching another. Skipped unless E2E_REST_URL, E2E_JWT_SECRET and E2E_DB
// are set (loadtest/e2e/paneltests.mjs sets them).
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";

import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";

import { inboxPage, openMessage, type InboxDb } from "./inbox.server";
import { forUser } from "./scope.server";

const REST = process.env["E2E_REST_URL"];
const SECRET = process.env["E2E_JWT_SECRET"] ?? "";
const DB = process.env["E2E_DB"];
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function jwt(claims: Record<string, unknown>) {
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({
    iss: "e2e",
    aud: "authenticated",
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...claims,
  });
  return `${head}.${body}.${crypto.createHmac("sha256", SECRET).update(`${head}.${body}`).digest("base64url")}`;
}
const as = (sub: string): InboxDb =>
  forUser(
    createClient(String(REST), jwt({ sub, role: "authenticated" }), {
      auth: { persistSession: false },
      global: { headers: { Authorization: `Bearer ${jwt({ sub, role: "authenticated" })}` } },
    }),
    sub,
  ) as InboxDb;
function psql(sql: string) {
  const r = spawnSync(
    "psql",
    ["-U", "postgres", "-d", String(DB), "-qtA", "-v", "ON_ERROR_STOP=1", "-c", sql],
    { encoding: "utf8" },
  );
  if (r.status !== 0) throw new Error(`psql: ${(r.stderr || r.stdout).slice(0, 300)}`);
  return r.stdout.trim();
}
const P = "00000000-0000-4000-8000-0000000e1b01";
const Q = "00000000-0000-4000-8000-0000000e1b02";

describe.skipIf(!REST || !DB || !SECRET)("the Inbox's reads, on the real database", () => {
  beforeAll(() => {
    psql(`
      delete from public.emails where user_id in ('${P}','${Q}');
      delete from public.members where user_id in ('${P}','${Q}');
      delete from auth.users where id in ('${P}','${Q}');
      insert into auth.users (id, email) values ('${P}', 'ib-p@example.test'), ('${Q}', 'ib-q@example.test');
      insert into public.members (user_id, email, full_name, status) values
        ('${P}', 'ib-p@example.test', 'Synthetic P', 'approved'), ('${Q}', 'ib-q@example.test', 'Synthetic Q', 'approved');
      insert into public.emails (user_id, message_id, direction, subject, body, category, is_read, received_at)
        select '${P}', 'ib-' || g, 'in', 'Subject ' || g, repeat('body text ', 500), (array['interview','offer','action_needed','rejection','confirmation','other'])[1 + g % 6], g % 3 = 0, now() - (g || ' minutes')::interval
        from generate_series(1, 130) g;
      insert into public.emails (user_id, message_id, direction, subject, body, category) values ('${Q}', 'ib-q1', 'in', 'Q private subject', 'Q private body', 'interview');
    `);
  });

  it("a page of headers, no body; counts per category; the next page; pinned first", async () => {
    const p1 = await inboxPage(as(P), { category: null, offset: 0, limit: 50 });
    expect(p1.rows.length).toBe(50);
    expect(p1.next).toBe(50);
    expect(JSON.stringify(p1)).not.toContain("body text");
    expect(Object.values(p1.counts).reduce((a, c) => a + c.total, 0)).toBe(130);
    expect(p1.counts["interview"]?.total).toBe(21);
    expect(p1.counts["interview"]?.unread).toBe(0);
    expect(p1.counts["offer"]).toEqual({ total: 22, unread: 22 });
    expect(p1.pinned.length).toBe(20);
    expect(
      p1.pinned.every((r) => ["interview", "offer", "action_needed"].includes(String(r.category))),
    ).toBe(true);
    const p3 = await inboxPage(as(P), { category: null, offset: 100, limit: 50 });
    expect(p3.rows.length).toBe(30);
    expect(p3.next).toBeNull();
    expect(p3.pinned.length).toBe(0);
    const offers = await inboxPage(as(P), { category: "offer", offset: 0, limit: 100 });
    expect(offers.rows.length).toBe(22);
    expect(offers.rows.every((r) => r.category === "offer")).toBe(true);
    expect(JSON.stringify(p1).length).toBeLessThan(40_000);
  });

  it("a message opened: its body, and marked read", async () => {
    const id = psql(`select id from public.emails where user_id = '${P}' and message_id = 'ib-1'`);
    const m = await openMessage(as(P), id);
    expect(m?.body).toContain("body text");
    expect(m?.is_read).toBe(true);
    expect(psql(`select is_read from public.emails where id = '${id}'`)).toBe("t");
  });

  it("nobody else's mail, by list or by id", async () => {
    const qPage = await inboxPage(as(Q), { category: null, offset: 0, limit: 100 });
    expect(qPage.rows.map((r) => r.subject)).toEqual(["Q private subject"]);
    const pId = psql(`select id from public.emails where user_id = '${P}' and message_id = 'ib-2'`);
    expect(await openMessage(as(Q), pId)).toBeNull();
    expect(psql(`select is_read from public.emails where id = '${pId}'`)).toBe("f");
    const pPage = await inboxPage(as(P), { category: "interview", offset: 0, limit: 100 });
    expect(pPage.rows.some((r) => r.subject === "Q private subject")).toBe(false);
  });
});
