import { describe, expect, it } from "vitest";

import { forUser, OWN_TABLES, perPerson } from "@/lib/scope.server";

const ME = "22222222-2222-2222-2222-222222222222";

/** A stand-in for the all-seeing client that writes down what it was asked. */
function recorder() {
  const log: string[] = [];
  const chain = (start: string) => {
    const c: Record<string, unknown> = {};
    for (const m of ["eq", "is", "in", "gte", "order", "limit", "maybeSingle", "select"]) c[m] = (...a: unknown[]) => { log.push(`${m}(${a.map((x) => JSON.stringify(x)).join(",")})`); return c; };
    log.push(start);
    return c;
  };
  const admin = {
    from: (t: string) => ({
      select: (...a: unknown[]) => chain(`${t}.select(${a.map((x) => JSON.stringify(x)).join(",")})`),
      insert: (v: unknown) => chain(`${t}.insert(${JSON.stringify(v)})`),
      upsert: (v: unknown, o?: unknown) => chain(`${t}.upsert(${JSON.stringify(v)},${JSON.stringify(o)})`),
      update: (v: unknown) => chain(`${t}.update(${JSON.stringify(v)})`),
      delete: () => chain(`${t}.delete()`),
    }),
    auth: { admin: { marker: true } },
  };
  return { admin, log };
}

describe("the server working for one person", () => {
  it("limits every read, change and removal to that person", () => {
    const { admin, log } = recorder();
    const sb = forUser(admin, ME);
    sb.from("jobs").select("id").eq("status", "queued");
    sb.from("profile").update({ autopilot: true }).eq("id", 1);
    sb.from("emails").delete().eq("message_id", "m1");
    expect(log).toEqual([
      'jobs.select("id")', `eq("user_id","${ME}")`, 'eq("status","queued")',
      'profile.update({"autopilot":true})', `eq("user_id","${ME}")`, 'eq("id",1)',
      "emails.delete()", `eq("user_id","${ME}")`, 'eq("message_id","m1")',
    ]);
  });

  it("stamps every new row with that person, whatever the row said", () => {
    const { admin, log } = recorder();
    const sb = forUser(admin, ME);
    sb.from("jobs").insert([{ url: "a" }, { url: "b", user_id: "someone-else" }]);
    sb.from("jobs").upsert({ url: "a" }, { onConflict: "url", ignoreDuplicates: true });
    sb.from("call_keys").upsert({ id: 1, voice_key: "k" }, { onConflict: "id" });
    expect(log[0]).toBe(`jobs.insert([{"url":"a","user_id":"${ME}"},{"url":"b","user_id":"${ME}"}])`);
    expect(log[1]).toBe(`jobs.upsert({"url":"a","user_id":"${ME}"},{"onConflict":"user_id,url","ignoreDuplicates":true})`);
    expect(log[2]).toBe(`call_keys.upsert({"id":1,"voice_key":"k","user_id":"${ME}"},{"onConflict":"user_id"})`);
  });

  it("leaves shared tables alone, refuses a view, and refuses to work for nobody", () => {
    const { admin, log } = recorder();
    const sb = forUser(admin, ME);
    sb.from("geo_cache").select("*").eq("place", "x");
    expect(log).toEqual(['geo_cache.select("*")', 'eq("place","x")']);
    expect(() => sb.from("v_inbox")).toThrow(/does not read the view/);
    expect(sb.auth.admin.marker).toBe(true);
    expect(() => forUser(admin, "")).toThrow(/no person/);
    expect(() => forUser(admin, "not-an-id")).toThrow(/no person/);
  });

  it("asks for 'only one' per person", () => {
    expect([perPerson("url"), perPerson("id"), perPerson("ats,token,site"), perPerson("user_id,url"), perPerson(undefined)]).toEqual(["user_id,url", "user_id", "user_id,ats,token,site", "user_id,url", undefined]);
  });
});

describe("every table of people's own rows is limited to one person on the server", () => {
  it("each table with a user_id in the live structure is in OWN_TABLES, but the two that list people", async () => {
    const fs = await import("node:fs");
    const schema = JSON.parse(fs.readFileSync("supabase/baseline/schema.json", "utf8")) as {
      tables: Record<string, { columns: Array<{ name: string }> }>;
    };
    // Who the owner is, and who is approved: read across people on purpose.
    const ACROSS_PEOPLE = new Set(["app_owner", "members"]);
    const missing = Object.entries(schema.tables)
      .filter(([, t]) => t.columns.some((c) => c.name === "user_id"))
      .map(([name]) => name)
      .filter((name) => !ACROSS_PEOPLE.has(name) && !OWN_TABLES.has(name));
    expect(missing).toEqual([]);
  });

  it("each table a migration creates with a user_id is in OWN_TABLES too, before the baseline knows it", async () => {
    const fs = await import("node:fs");
    const ACROSS_PEOPLE = new Set(["app_owner", "members"]);
    const made = new Set<string>();
    for (const f of fs.readdirSync("supabase/migrations").filter((n: string) => n.endsWith(".sql"))) {
      const sql = fs.readFileSync(`supabase/migrations/${f}`, "utf8");
      for (const m of sql.matchAll(/create table (?:if not exists )?(?:public\.)?"?(\w+)"?\s*\(([\s\S]*?)\n\);/gi)) {
        if (/\buser_id\b/i.test(m[2] ?? "")) made.add(String(m[1]).toLowerCase());
      }
    }
    expect([...made].filter((t) => !ACROSS_PEOPLE.has(t) && !OWN_TABLES.has(t))).toEqual([]);
    expect(made.has("posting_seen") && made.has("job_events")).toBe(true);
  });
});
