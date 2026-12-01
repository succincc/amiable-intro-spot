// An assessment invitation that gives express written permission for AI
// assistance AND for an assistant to complete it, read by the production
// ingest (moments.server.ts assessmentsMoveOn -> recordMissedAssessments ->
// moments.ts aiPolicy + assessment.ts delegationPolicy), on the mock stack
// (loadtest/e2e/mock2.mjs). The invitation's words are the stand-in's own
// (gmailstub.mjs correspondence "assessment"); its link is the controlled
// employer's fixture assessment. Also: the same invitation without the
// permission sentence records "not stated" for both.
//
// Skipped unless E2E_MOCK2=1 (mock2.mjs sets it, with the stack up).
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

const ON = process.env["E2E_MOCK2"] === "1";
const REST = String(process.env["E2E_REST_URL"] ?? "");
const SECRET = String(process.env["E2E_JWT_SECRET"] ?? "");
const DB = String(process.env["E2E_DB"] ?? "");
const UID = String(process.env["M2_UID"] ?? "");
const PORTAL = String(process.env["M2_PORTAL"] ?? "");
const STUB = "../../loadtest/e2e/gmailstub.mjs";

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
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

describe.skipIf(!ON)(
  "assessment invitation with written permission, through the production ingest",
  () => {
    it("permission for AI and delegation is read and recorded; without it, both are 'not stated'", async () => {
      const { correspondence } = await import(/* @vite-ignore */ STUB);
      const { forUser } = await import("@/lib/scope.server");
      const { assessmentsMoveOn } = await import("@/lib/moments.server");
      const admin = createClient(REST, serviceJwt(), { auth: { persistSession: false } });
      const person = psql(
        `select email || '|' || full_name from public.members where user_id = ${lit(UID)}`,
      ).split("|");
      const made: Array<[string, string, string]> = [];
      for (const [n, permitted] of [
        [1, true],
        [2, false],
      ] as const) {
        const posting = 77000 + n;
        const company = `Fixture Employer ${posting}`;
        const job =
          psql(`insert into public.jobs (user_id, url, apply_url, title, company, location, remote, description, source, ats, score, status, help_reason, posted_at, found_at, applied_at)
        values (${lit(UID)}, ${lit(`${PORTAL}/apply/${posting}`)}, ${lit(`${PORTAL}/apply/${posting}`)}, 'Operations Coordinator', ${lit(company)}, 'Remote', true, 'Fixture posting.', 'fixture', 'none', 8, 'needs_help', 'assessment', now() - interval '3 days', now() - interval '3 days', now() - interval '2 days') returning id`)
            .split("\n")
            .at(-1)!;
        const [mail] = correspondence(
          { email: person[0], first: String(person[1]).split(" ")[0] },
          [],
          [["assessment", { company, title: "Operations Coordinator" }]],
          { assessUrl: `${PORTAL}/assess/${permitted ? n : 900 + n}` },
        );
        const body = permitted
          ? mail.body
          : mail.body.replace(/ [^.]*expressly permits[^.]*\./, "");
        const id = `m2-assess-${n}`;
        psql(`insert into public.emails (user_id, message_id, direction, subject, body, category, moment, job_id, received_at)
        values (${lit(UID)}, ${lit(id)}, 'in', ${lit(mail.subject)}, ${lit(body)}, 'action_needed', 'assessment', ${lit(job)}, now() - interval '1 hour')`);
        made.push([id, job, permitted ? "permitted" : "not stated"]);
      }
      await assessmentsMoveOn(forUser(admin, UID), new Date());
      for (const [id, job, want] of made) {
        const row = psql(
          `select ai_stance || '|' || coalesce(delegation, '') || '|' || coalesce(link, '') || '|' || coalesce(job_id::text, '') || '|' || status from public.assessments where user_id = ${lit(UID)} and message_id = ${lit(id)}`,
        );
        const [ai, delegation, link, jobId, status] = row.split("|");
        expect(ai).toBe(want);
        expect(delegation).toBe(want);
        expect(link).toMatch(/\/assess\/\d+$/);
        expect(jobId).toBe(job);
        expect(status).toBe("invited");
      }
    });
  },
);
