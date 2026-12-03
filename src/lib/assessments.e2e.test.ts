// The assessments list and "done" / "not needed" against the real database
// API (PostgREST) over a database with the production structure (both
// foreign keys from assessments to jobs: job_id and queued_job_id) and its
// row-level security. Two synthetic people; nothing real anywhere.
//
// Skipped unless E2E_REST_URL (a gateway in front of PostgREST, as
// loadtest/e2e/gateway.mjs), E2E_JWT_SECRET and E2E_DB (the database, which
// this test seeds with psql) are set:
//
//   E2E_DB=fxa_x E2E_REST_URL=http://127.0.0.1:56660 E2E_JWT_SECRET=... \
//     npx vitest run src/lib/assessments.e2e.test.ts
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";

import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";

import { markAssessment } from "./assessagent.server";
import { readAssessments } from "./assessments-read";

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
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const as = (sub: string): any =>
  createClient(String(REST), jwt({ sub, role: "authenticated" }), {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${jwt({ sub, role: "authenticated" })}` } },
  });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const list = (db: any) =>
  readAssessments((select) =>
    db.from("assessments").select(select).order("invited_at", { ascending: false }).limit(100),
  );

const A = "00000000-0000-4000-8000-00000000fa01";
const B = "00000000-0000-4000-8000-00000000fb02";
const jid = (n: number) => `00000000-0000-4000-9000-00000000f${String(n).padStart(3, "0")}`;
const aid = (n: number) => `00000000-0000-4000-a000-00000000f${String(n).padStart(3, "0")}`;

function psql(sql: string) {
  const r = spawnSync(
    "psql",
    ["-U", "postgres", "-d", String(DB), "-qtA", "-v", "ON_ERROR_STOP=1", "-c", sql],
    { encoding: "utf8" },
  );
  if (r.status !== 0) throw new Error(`psql: ${(r.stderr || r.stdout).slice(0, 300)}`);
  return r.stdout.trim();
}

describe.skipIf(!REST || !DB || !SECRET)(
  "assessments against the real database, two people",
  () => {
    beforeAll(() => {
      psql(`
      delete from public.assessments where user_id in ('${A}','${B}');
      delete from public.jobs where user_id in ('${A}','${B}');
      delete from public.members where user_id in ('${A}','${B}');
      delete from public.app_owner where user_id in ('${A}','${B}');
      delete from auth.users where id in ('${A}','${B}');
      insert into auth.users (id, email) values ('${A}', 'fxa-alpha@example.test'), ('${B}', 'fxa-bravo@example.test');
      insert into public.members (user_id, email, full_name, status) values
        ('${A}', 'fxa-alpha@example.test', 'Synthetic Alpha', 'approved'),
        ('${B}', 'fxa-bravo@example.test', 'Synthetic Bravo', 'approved');
      insert into public.jobs (id, user_id, url, title, company, status, help_reason) values
        ('${jid(1)}', '${A}', 'https://jobs.example.test/f1', 'Role F1', 'Employer F1', 'needs_help', 'assessment'),
        ('${jid(2)}', '${A}', 'https://jobs.example.test/f2', 'Role F2', 'Employer F2', 'queued', null),
        ('${jid(3)}', '${A}', 'https://jobs.example.test/f3', 'Role F3', 'Employer F3', 'needs_help', 'assessment'),
        ('${jid(11)}', '${B}', 'https://jobs.example.test/f11', 'Role F11', 'Employer F11', 'needs_help', 'assessment');
      insert into public.assessments (id, user_id, message_id, job_id, queued_job_id, provider, kind, link, due_text, due_at, status, invited_at) values
        ('${aid(1)}', '${A}', 'fxa-m1', '${jid(1)}', '${jid(2)}', 'ExampleAssess', 'skills', 'https://assess.example.test/f1', 'Friday', now() + interval '3 days', 'invited', now() - interval '1 hour'),
        ('${aid(2)}', '${A}', 'fxa-m2', '${jid(3)}', null, 'ExampleAssess', 'skills', 'https://assess.example.test/f3', 'Monday', now() + interval '6 days', 'reminded', now() - interval '2 hours'),
        ('${aid(11)}', '${B}', 'fxa-m11', '${jid(11)}', '${jid(11)}', 'ExampleAssess', 'skills', 'https://assess.example.test/f11', null, null, 'invited', now());
    `);
    });

    it("the old embed is ambiguous with both foreign keys; the named one is not", async () => {
      const old = await as(A).from("assessments").select("id,job:jobs(title,company)").limit(1);
      expect(old.error?.code).toBe("PGRST201");
      const r = await list(as(A));
      expect(r.ready).toBe(true);
      expect(r.rows.map((x) => x.id)).toEqual([aid(1), aid(2)]);
      const first = r.rows[0];
      // The posting it is for (job_id), never the one queued after it.
      expect(first?.job).toEqual({ title: "Role F1", company: "Employer F1" });
      expect(first?.link).toBe("https://assess.example.test/f1");
      expect(first?.due_text).toBe("Friday");
      expect(Date.parse(String(first?.due_at))).toBeGreaterThan(Date.now());
      // Every column of the newest level came through.
      expect(first).toHaveProperty("nudges", 0);
      expect(first).toHaveProperty("closed_reason", null);
      expect(r.rows[1]?.job).toEqual({ title: "Role F3", company: "Employer F3" });
    });

    it("each person reads only their own", async () => {
      const b = await list(as(B));
      expect(b.rows.map((x) => x.id)).toEqual([aid(11)]);
      expect(JSON.stringify(b)).not.toMatch(/Role F[123]\b|Employer F[123]\b/);
    });

    it("done marks the person's step only: the posting waiting on it does not move on their word; not needed sets it aside", async () => {
      expect((await markAssessment(as(B), aid(1), "done")).ok).toBe(false);
      expect(psql(`select status from public.assessments where id = '${aid(1)}'`)).toBe("invited");

      const done = await markAssessment(as(A), aid(1), "done");
      // Deep scan of 0949b97: a self-reported completion resumes nothing by itself (resumeReported does, on evidence).
      expect(done).toMatchObject({ ok: true, resumed: false });
      expect(
        psql(
          `select status || ':' || completed_by || ':' || (resumed_at is not null) from public.assessments where id = '${aid(1)}'`,
        ),
      ).toBe("completed:person:false");
      expect(
        psql(
          `select status || ':' || coalesce(help_reason, '-') from public.jobs where id = '${jid(1)}'`,
        ),
      ).toBe("needs_help:assessment");
      expect((await markAssessment(as(A), aid(1), "done")).ok).toBe(false);

      const aside = await markAssessment(as(A), aid(2), "not_needed");
      expect(aside.ok).toBe(true);
      expect(
        psql(
          `select status || ':' || closed_reason from public.assessments where id = '${aid(2)}'`,
        ),
      ).toBe("expired:not_needed");
      expect(psql(`select status from public.jobs where id = '${jid(3)}'`)).toBe("needs_help");

      const r = await list(as(A));
      expect(r.rows.map((x) => `${x.id}:${x.status}`)).toEqual([
        `${aid(1)}:completed`,
        `${aid(2)}:expired`,
      ]);
    });
  },
);
