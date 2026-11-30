import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { MEMBER_LEFTOVER_TABLES, removalRefusal, removeLeftovers } from "./memberremoval";

const A = "00000000-0000-4000-8000-00000000000a";
const O = "00000000-0000-4000-8000-000000000001";

function fakeAdmin(fail: string[] = []) {
  const calls: Array<[string, string, string]> = [];
  return {
    calls,
    from: (t: string) => ({
      delete: () => ({
        eq: async (c: string, v: string) => {
          calls.push([t, c, v]);
          return { error: fail.includes(t) ? { message: "x" } : null };
        },
      }),
    }),
  };
}

describe("removing a person", () => {
  it("never removes the owner, by id or by the owner table", () => {
    expect(removalRefusal(O, O, false, true)).toMatch(/owner/);
    expect(removalRefusal(O, O.toUpperCase(), false, true)).toMatch(/owner/);
    expect(removalRefusal(A, O, true, true)).toMatch(/owner/);
  });
  it("only a listed person with a real id", () => {
    expect(removalRefusal(O, "not-a-uuid", false, true)).toMatch(/Not a person/);
    expect(removalRefusal(O, "", false, true)).toMatch(/Not a person/);
    expect(removalRefusal(O, A, false, false)).toMatch(/Not a person/);
    expect(removalRefusal(O, A, false, true)).toBeNull();
  });
  it("empties exactly the person's leftover rows, by user_id only", async () => {
    const fake = fakeAdmin();
    expect(await removeLeftovers(fake, A)).toEqual([]);
    expect(fake.calls).toEqual(MEMBER_LEFTOVER_TABLES.map((t) => [t, "user_id", A]));
    expect(MEMBER_LEFTOVER_TABLES).not.toContain("app_owner");
  });
  it("says which could not be emptied, and refuses a non-id", async () => {
    expect(await removeLeftovers(fakeAdmin(["job_events"]), A)).toEqual(["job_events"]);
    await expect(removeLeftovers(fakeAdmin(), "*")).rejects.toThrow();
  });
  it("removeMember checks the owner table, then purges (loose rows and files, then the login), then the leftovers once more", () => {
    const src = readFileSync(new URL("./members.functions.ts", import.meta.url), "utf8");
    expect(src).toMatch(/from\("app_owner"\)/);
    const refusal = src.indexOf("removalRefusal(context.userId, id, !!isOwner, !!row)");
    const purge = src.indexOf(
      "purgePerson(admin, id, (who) => supabaseAdmin.auth.admin.deleteUser(who))",
    );
    const leftovers = src.indexOf("removeLeftovers(admin, id)");
    expect(refusal).toBeGreaterThan(0);
    expect(purge).toBeGreaterThan(refusal);
    expect(leftovers).toBeGreaterThan(purge);
    // The login itself is deleted only inside the purge, after the loose rows and files.
    expect(src.match(/deleteUser\(/g)?.length).toBe(1);
  });
  it("the SQL test lists the same leftover tables", () => {
    const sql = readFileSync(new URL("../../loadtest/removal.test.sql", import.meta.url), "utf8");
    for (const t of MEMBER_LEFTOVER_TABLES)
      expect(sql).toContain(`delete from public.${t} where user_id`);
  });
});
