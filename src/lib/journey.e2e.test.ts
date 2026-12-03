// The default journey's server functions against the real database API
// (PostgREST) over a database with the production structure and its
// row-level security: two synthetic people, each read and switched with
// their own signed-in session, and nothing of one reaching the other.
//
// Skipped unless E2E_REST_URL (a gateway in front of PostgREST, as
// loadtest/e2e/gateway.mjs), E2E_JWT_SECRET and E2E_DB (the database, which
// this test seeds with psql) are set:
//
//   E2E_DB=v2u_x E2E_REST_URL=http://127.0.0.1:54417 E2E_JWT_SECRET=... \
//     npx vitest run src/lib/journey.e2e.test.ts
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";

import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";

import {
  readActivity,
  readJourney,
  recordHandled,
  setRunning,
  type JourneyDb,
} from "./journey.server";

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
const as = (sub: string): JourneyDb =>
  createClient(String(REST), jwt({ sub, role: "authenticated" }), {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${jwt({ sub, role: "authenticated" })}` } },
  }) as unknown as JourneyDb;

const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000b2";
const jid = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;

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
  "the journey against the real database, two people",
  () => {
    beforeAll(() => {
      psql(`
      delete from public.board_routes where user_id in ('${A}','${B}');
      delete from public.job_events where user_id in ('${A}','${B}');
      delete from public.jobs where user_id in ('${A}','${B}');
      delete from public.emails where user_id in ('${A}','${B}');
      delete from public.profile where user_id in ('${A}','${B}');
      delete from public.search_config where user_id in ('${A}','${B}');
      delete from public.google_tokens where user_id in ('${A}','${B}');
      delete from public.members where user_id in ('${A}','${B}');
      delete from public.app_owner where user_id in ('${A}','${B}');
      delete from auth.users where id in ('${A}','${B}');
      insert into auth.users (id, email) values ('${A}', 'alpha@example.test'), ('${B}', 'bravo@example.test');
      insert into public.app_owner (user_id) select '${A}' where not exists (select 1 from public.app_owner);
      insert into public.members (user_id, email, full_name, status) values ('${B}', 'bravo@example.test', 'Synthetic Bravo', 'approved');
      insert into public.profile (id, user_id, full_name, email, phone, city, state, resume_text, autopilot, auto_reply)
        values (1, '${A}', 'Synthetic Alpha', 'alpha@example.test', '5550100', 'Exampleton', 'EX', repeat('x', 400), false, false),
               (1, '${B}', 'Synthetic Bravo', 'bravo@example.test', '', null, null, '', true, true);
      insert into public.search_config (id, user_id, titles, daily_cap, radius_miles) values (1, '${A}', array['Store Associate'], 300, 25), (1, '${B}', array[]::text[], 300, null);
      insert into public.google_tokens (id, user_id, refresh_token, email, connected_at) values (1, '${A}', 'synthetic', 'alpha@example.test', now());
      insert into public.jobs (id, user_id, url, title, company, status, help_reason, applied_at) values
        ('${jid(1)}', '${A}', 'https://jobs.example.test/1', 'Role 01', 'Employer Alpha 01', 'applied', null, now() - interval '5 hours'),
        ('${jid(3)}', '${A}', 'https://jobs.example.test/3', 'Role 03', 'Employer Alpha 03', 'needs_help', 'captcha', null),
        ('${jid(11)}', '${B}', 'https://jobs.example.test/11', 'Role 11', 'Employer Bravo 11', 'applied', null, now() - interval '2 hours'),
        ('${jid(12)}', '${B}', 'https://jobs.example.test/12', 'Role 12', 'Employer Bravo 12', 'needs_help', 'login', null),
        -- Job-board postings on each person's Apply-yourself list (board_routes below).
        ('${jid(4)}', '${A}', 'https://boards.example.test/a4', 'Role 04', 'Employer Alpha 04', 'needs_help', 'apply_yourself', null),
        ('${jid(5)}', '${A}', 'https://boards.example.test/a5', 'Role 05', 'Employer Alpha 05', 'needs_help', 'apply_yourself', null),
        ('${jid(14)}', '${B}', 'https://boards.example.test/b14', 'Role 14', 'Employer Bravo 14', 'needs_help', 'apply_yourself', null);
      insert into public.board_routes (user_id, job_id, board, route, reason, handoff) values
        ('${A}', '${jid(4)}', 'indeed', 'handoff', 'only on the board', '{"open_url":"https://boards.example.test/a4","resume":"on_file","ready":[],"to_answer":[]}'),
        ('${A}', '${jid(5)}', 'linkedin', 'handoff', 'only on the board', '{"open_url":"https://boards.example.test/a5","resume":"on_file","ready":[],"to_answer":[]}'),
        ('${B}', '${jid(14)}', 'indeed', 'handoff', 'only on the board', '{"open_url":"https://boards.example.test/b14","resume":"on_file","ready":[],"to_answer":[]}');
    `);
    });

    it("each session reads only its own journey and feed", async () => {
      const a = await readJourney(as(A));
      expect(a.steps.find((s) => s.key === "account")?.detail).toBe("signed in and approved");
      expect(a.steps.slice(0, 4).every((s) => s.done)).toBe(true);
      const b = await readJourney(as(B));
      expect(b.steps.filter((s) => !s.done).map((s) => s.key)).toEqual(
        expect.arrayContaining(["resume", "email", "preferences"]),
      );

      const fa = await readActivity(as(A));
      const fb = await readActivity(as(B));
      expect(fa.counts).toMatchObject({ sent: 1, handoff: 1 });
      expect(fb.counts).toMatchObject({ sent: 1, handoff: 1 });
      expect(JSON.stringify(fa)).not.toMatch(/Bravo|Role 1[12]/);
      expect(JSON.stringify(fb)).not.toMatch(/Alpha|Role 0[13]/);
    });

    it("START is held to the preconditions, STOP and START change only the caller's switch", async () => {
      const refused = await setRunning(as(B), true);
      expect(refused.ok).toBe(false);
      await setRunning(as(B), false);
      expect(
        psql(
          `select user_id || ':' || autopilot || ':' || auto_reply from public.profile where user_id in ('${A}','${B}') order by user_id`,
        ),
      ).toBe(`${A}:false:false\n${B}:false:false`);
    });

    it("a hand-off is recorded only on the caller's own waiting posting", async () => {
      expect((await recordHandled(as(B), jid(3), "applied")).ok).toBe(false);
      expect(
        psql(
          `select status || ':' || help_reason || ':' || (submitted_at is null) from public.jobs where id = '${jid(3)}'`,
        ),
      ).toBe("needs_help:captcha:true");
      expect((await recordHandled(as(A), jid(3), "applied")).ok).toBe(true);
      expect(
        psql(
          `select status || ':' || confirm_state || ':' || (submitted_at is not null) from public.jobs where id = '${jid(3)}'`,
        ),
      ).toBe("applied:pending:true");
      // Recorded once: the database holds it as pressed from now on.
      expect((await recordHandled(as(A), jid(3), "applied")).ok).toBe(false);
      expect(psql(`select count(*) from public.job_events where job_id = '${jid(3)}'`)).not.toBe(
        "0",
      );
    });

    it("the Apply-yourself list is read with the page's own query, each person their own", async () => {
      // Exactly what src/components/mission-control/apply-yourself-card.tsx sends.
      const list = (who: string) =>
        (as(who) as unknown as ReturnType<typeof createClient>)
          .from("jobs")
          .select(
            "id,title,company,tailored_resume,last_error,board_routes!board_routes_job_id_fkey(board,handoff,opened_at)",
          )
          .eq("status", "needs_help")
          .eq("help_reason", "apply_yourself")
          .order("found_at", { ascending: false })
          .range(0, 999);
      const a = await list(A);
      expect(a.error).toBeNull();
      const rows = (a.data ?? []) as Array<{
        id: string;
        board_routes: Array<{ board: string; handoff: { open_url?: string } | null }>;
      }>;
      expect(rows.map((r) => r.id).sort()).toEqual([jid(4), jid(5)]);
      expect(rows.every((r) => /^https:\/\/boards\.example\.test\/a[45]$/.test(String(r.board_routes[0]?.handoff?.open_url)))).toBe(true);
      const b = await list(B);
      expect(((b.data ?? []) as Array<{ id: string }>).map((r) => r.id)).toEqual([jid(14)]);
    });

    it("\"I applied\" on the Apply-yourself list is recorded as the person's own, never as sent by ApplyNow", async () => {
      const before = await readActivity(as(A));
      expect(before.applyYourself).toBe(2);
      // B cannot record A's; a held or pressed one is not a by-hand record.
      expect((await recordHandled(as(B), jid(4), "applied")).ok).toBe(false);
      expect((await recordHandled(as(A), jid(4), "applied")).ok).toBe(true);
      expect((await recordHandled(as(A), jid(5), "not_applying")).ok).toBe(true);
      expect(
        psql(
          `select status || ':' || coalesce(apply_mode,'-') || ':' || (submitted_at is not null) || ':' || coalesce(skip_reason,'-') from public.jobs where id in ('${jid(4)}','${jid(5)}') order by id`,
        ),
      ).toBe(
        "applied:by_hand:true:-\nskipped:-:false:the person chose not to apply",
      );
      // The database's own record of the send says whose it was.
      expect(
        psql(
          `select detail ->> 'apply_mode' from public.job_events where job_id = '${jid(4)}' and kind = 'sent'`,
        ),
      ).toBe("by_hand");
      // jid(3) (the human check, above) and jid(4) are the person's own: the
      // feed counts them apart, and ApplyNow's own count has not moved.
      const after = await readActivity(as(A));
      expect(after.counts.sent).toBe(before.counts.sent);
      expect(after.byYou.sent).toBe(before.byYou.sent + 1);
      expect(after.applyYourself).toBe(0);
      expect(after.items.find((i) => i.jobId === jid(4))).toMatchObject({
        kind: "sent",
        by: "you",
        title: "Applied by you: Role 04",
      });
      // Held like any pressed posting: no update puts it back in the queue.
      await (as(A) as unknown as ReturnType<typeof createClient>)
        .from("jobs")
        .update({ status: "queued", attempts: 0 } as never)
        .eq("id", jid(4));
      expect(psql(`select status from public.jobs where id = '${jid(4)}'`)).toBe("applied");
      // B's list and counts are untouched by any of it.
      const b = await readActivity(as(B));
      expect(b.applyYourself).toBe(1);
      expect(b.byYou).toEqual({ sent: 0, confirmed: 0 });
    });

    it("the day's cap is the engine's own where migration 20261130170000 is applied", async () => {
      const has = psql(
        `select (pg_get_functiondef('public.applications_today()'::regprocedure) like '%by_hand%')::text`,
      );
      const today = await (as(A) as unknown as { rpc: JourneyDb["rpc"] }).rpc("applications_today");
      expect(today.error).toBeNull();
      // The day the function counts: since 20261210100000 the person's own day (here nobody set a
      // zone: America/New_York), before it the UTC day. Counted the same way here, or this fails
      // every night between midnight UTC and midnight Eastern (e2e 46999168134, 00:17 UTC: 1, not 0).
      const day = `(case when to_regprocedure('public.person_day_start()') is not null
                         then date_trunc('day', now() at time zone 'America/New_York') at time zone 'America/New_York'
                         else date_trunc('day', now()) end)`;
      const onRecord = Number(
        psql(
          `select count(*) from public.jobs where user_id = '${A}' and applied_at >= ${day}`,
        ),
      );
      const own = Number(
        psql(
          `select count(*) from public.jobs where user_id = '${A}' and applied_at >= ${day} and apply_mode = 'by_hand'`,
        ),
      );
      expect(own).toBe(2);
      // With the migration: the person's two are left out. Without it (an
      // older database): they still count, which errs toward fewer sends.
      expect(Number(today.data)).toBe(has === "true" ? onRecord - own : onRecord);
    });
  },
);
