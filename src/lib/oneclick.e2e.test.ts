// One click on a structured answer (oneclick.server.ts) against the real database API (PostgREST behind the
// stand-in sign-in) over the production structure and its row-level security, with each person's own
// session wrapped as the panel wraps it (scope.server.ts forUser): idempotent, compare-and-set, the
// explicit confirmation of legal answers, concurrency, and nothing of one person reaching another.
//
// Skipped unless E2E_REST_URL, E2E_JWT_SECRET and E2E_DB are set (loadtest/e2e/paneltests.mjs sets them):
//   E2E_DB=x E2E_REST_URL=http://127.0.0.1:54417 E2E_JWT_SECRET=... npx vitest run src/lib/oneclick.e2e.test.ts
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";

import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";

import { saveOneClick, confirmedState, type OneClickDb } from "./oneclick.server";
import { questionsPage } from "./questionspage.server";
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
const as = (sub: string): OneClickDb =>
  forUser(
    createClient(String(REST), jwt({ sub, role: "authenticated" }), {
      auth: { persistSession: false },
      global: { headers: { Authorization: `Bearer ${jwt({ sub, role: "authenticated" })}` } },
    }),
    sub,
  ) as OneClickDb;

const OWNER = "00000000-0000-4000-8000-0000000c1c00";
const M = "00000000-0000-4000-8000-0000000c1c01";

function psql(sql: string) {
  const r = spawnSync(
    "psql",
    ["-U", "postgres", "-d", String(DB), "-qtA", "-v", "ON_ERROR_STOP=1", "-c", sql],
    { encoding: "utf8" },
  );
  if (r.status !== 0) throw new Error(`psql: ${(r.stderr || r.stdout).slice(0, 300)}`);
  return r.stdout.trim();
}
const col = (who: string, c: string) =>
  psql(`select coalesce(${c}::text, '') from public.profile where user_id = '${who}'`);

describe.skipIf(!REST || !DB || !SECRET)(
  "one click on a structured answer, on the real database",
  () => {
    let owner: string;
    beforeAll(() => {
      psql(`
      delete from public.review_marks where user_id in ('${OWNER}','${M}');
      delete from public.answers where user_id in ('${OWNER}','${M}');
      delete from public.profile where user_id in ('${OWNER}','${M}');
      delete from public.members where user_id in ('${OWNER}','${M}');
      delete from auth.users where id in ('${OWNER}','${M}');
      insert into auth.users (id, email) values ('${OWNER}', 'oc-owner@example.test'), ('${M}', 'oc-member@example.test');
      insert into public.app_owner (user_id) select '${OWNER}' where not exists (select 1 from public.app_owner);
      insert into public.members (user_id, email, full_name, status) values ('${M}', 'oc-member@example.test', 'Synthetic Member', 'approved');
      insert into public.profile (id, user_id, full_name, email, work_authorized, education_level, autopilot)
        values (1, '${M}', 'Synthetic Member', 'oc-member@example.test', 'Yes', 'High school', false);
      insert into public.review_marks (user_id, item, state, value, at) values
        ('${M}', 'fact:work_authorized', 'confirmed', 'Yes', '2026-12-01T00:00:00Z'),
        ('${M}', 'fact:education_level', 'confirmed', 'High school', '2026-12-01T00:00:00Z');
      insert into public.answers (user_id, q_key, question, answer, confirmed, generated, provenance, field_type)
        values ('${M}', 'how many years of python experience do you have', 'How many years of Python experience do you have?', '3', true, false, 'person', 'text');
    `);
      owner = psql("select user_id from public.app_owner limit 1");
      // The owner's own profile, so a save in the owner's session has a row of its own to (not) reach.
      psql(`insert into public.profile (id, user_id, full_name, education_level) select 1, '${owner}', 'Synthetic Owner', 'Doctorate'
          where not exists (select 1 from public.profile where user_id = '${owner}')`);
    });

    it("the same answer again: saved, unchanged, nothing written", async () => {
      const db = as(M);
      const st = await confirmedState(db, "fact:work_authorized");
      expect(st.ok && st.value).toBe("Yes");
      const before = psql(
        `select at from public.review_marks where user_id = '${M}' and item = 'fact:work_authorized'`,
      );
      const r = await saveOneClick(db, { key: "fact:work_authorized", answer: "Yes" });
      expect(r).toMatchObject({ state: "saved", unchanged: true, value: "Yes" });
      expect(
        psql(
          `select at from public.review_marks where user_id = '${M}' and item = 'fact:work_authorized'`,
        ),
      ).toBe(before);
    });

    it("a legal answer is not written on the first click; confirmed, it is", async () => {
      const db = as(M);
      const st = await confirmedState(db, "fact:work_authorized");
      if (!st.ok) throw new Error(st.message);
      const first = await saveOneClick(db, {
        key: "fact:work_authorized",
        answer: "No",
        seen: st.version,
      });
      expect(first).toMatchObject({ state: "confirm", reason: "sensitive", value: "No" });
      expect(col(M, "work_authorized")).toBe("Yes");
      const second = await saveOneClick(db, {
        key: "fact:work_authorized",
        answer: "No",
        seen: st.version,
        confirm: true,
      });
      expect(second).toMatchObject({ state: "saved", unchanged: false, value: "No" });
      expect(col(M, "work_authorized")).toBe("No");
      expect(
        psql(
          `select value from public.review_marks where user_id = '${M}' and item = 'fact:work_authorized'`,
        ),
      ).toBe("No");
      // The stale version (the one shown before this save) is refused, and nothing changes.
      const stale = await saveOneClick(db, {
        key: "fact:work_authorized",
        answer: "Yes",
        seen: st.version,
        confirm: true,
      });
      expect(stale).toMatchObject({ state: "conflict", current: "No" });
      expect(col(M, "work_authorized")).toBe("No");
    });

    it("an ordinary choice saves on one click; two clicks at once: exactly one wins, the other is told", async () => {
      const db = as(M);
      const st = await confirmedState(db, "fact:education_level");
      if (!st.ok) throw new Error(st.message);
      const [a, b] = await Promise.all([
        saveOneClick(as(M), {
          key: "fact:education_level",
          answer: "Bachelor's degree",
          seen: st.version,
        }),
        saveOneClick(as(M), {
          key: "fact:education_level",
          answer: "Master's degree",
          seen: st.version,
        }),
      ]);
      const states = [a.state, b.state].sort();
      expect(states).toEqual(["conflict", "saved"]);
      const won = a.state === "saved" ? a : b;
      expect(col(M, "education_level")).toBe(won.state === "saved" ? won.value : "?");
      // Replacing the person's value without saying which version was seen: refused.
      const blind = await saveOneClick(db, { key: "fact:education_level", answer: "Doctorate" });
      expect(blind.state).toBe("conflict");
    });

    it("a confirmed answer of the person's: compare-and-set on the row", async () => {
      const db = as(M);
      const key = "answer:how many years of python experience do you have";
      const st = await confirmedState(db, key);
      if (!st.ok) throw new Error(st.message);
      expect(st.value).toBe("3");
      const r = await saveOneClick(db, { key, answer: "5", seen: st.version });
      expect(r).toMatchObject({ state: "saved", value: "5" });
      const again = await saveOneClick(db, { key, answer: "5", seen: st.version });
      expect(again).toMatchObject({ state: "saved", unchanged: true });
      const stale = await saveOneClick(db, { key, answer: "7", seen: st.version });
      expect(stale).toMatchObject({ state: "conflict", current: "5" });
      expect(
        psql(
          `select answer from public.answers where user_id = '${M}' and q_key = 'how many years of python experience do you have'`,
        ),
      ).toBe("5");
    });

    it("an item no longer waiting is settled, with nothing written", async () => {
      const r = await saveOneClick(as(M), {
        key: "q:a question nobody is waiting on",
        answer: "Yes",
      });
      expect(r.state).toBe("settled");
    });

    it("the owner's own session saves only the owner's row: the member's stays as it is", async () => {
      const memberBefore = col(M, "education_level");
      const db = as(owner);
      const st = await confirmedState(db, "fact:education_level");
      if (!st.ok) throw new Error(st.message);
      const r = await saveOneClick(db, {
        key: "fact:education_level",
        answer: "Some college",
        seen: st.version,
      });
      expect(r.state).toBe("saved");
      expect(col(owner, "education_level")).toBe("Some college");
      expect(col(M, "education_level")).toBe(memberBefore);
      // And the member's answer is not even on file for the owner's session.
      const other = await confirmedState(
        db,
        "answer:how many years of python experience do you have",
      );
      expect(other.ok).toBe(false);
    });

    it("the Questions page lists the person's confirmed information with the versions a click compares", async () => {
      const db = as(M);
      const b = await questionsPage(db, { section: "B", limit: 50 });
      expect(b.counts).toBeNull();
      const keys = b.page.items.map((i) => i.key);
      expect(keys).toEqual(
        expect.arrayContaining([
          "fact:work_authorized",
          "fact:education_level",
          "answer:how many years of python experience do you have",
        ]),
      );
      const wa = b.page.items.find((i) => i.key === "fact:work_authorized");
      const st = await confirmedState(db, "fact:work_authorized");
      expect(st.ok && wa?.version).toBe(st.ok ? st.version : "");
      expect(wa?.explicit).toBe("sensitive");
      // The listed version is the one a click compares: a save with it goes through.
      const edu = b.page.items.find((i) => i.key === "fact:education_level");
      const r = await saveOneClick(db, {
        key: "fact:education_level",
        answer: "Associate degree",
        seen: edu?.version ?? null,
      });
      expect(r.state).toBe("saved");
      // Section A: the counts come back reconciled, and nothing of the owner's is listed for the member.
      const a = await questionsPage(db, { section: "A" });
      expect(a.counts).not.toBeNull();
      expect(a.counts?.uniqueQuestions).toBe(a.counts ? a.counts.facts + a.counts.questions : -1);
      const ownerPage = await questionsPage(as(owner), { section: "B", limit: 50 });
      expect(
        ownerPage.page.items.some((i) => i.key.startsWith("answer:how many years of python")),
      ).toBe(false);
    });
  },
);
