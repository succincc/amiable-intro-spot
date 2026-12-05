// asr/life (deep scan of 0949b97, warnings: callingStatus, saveCallingKeys). A server function that
// works with the server's own key steps around row level security, so it must ask what row level
// security asks: is this an ACTIVE person? One helper hands that client out (activeperson.server.ts),
// only after the database has said so as the signed-in person. Here: the helper; the three calling
// functions through it (a revoked or held login is shown nothing and changes nothing); and a scan of
// every server function file, so the next one cannot reach the server's client another way.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { isActivePerson, NOT_ACTIVE, serverClientFor } from "./activeperson.server";

const session = (answer: unknown) => ({ rpc: vi.fn(async (fn: string) => (fn === "is_active_member" ? answer : { data: null, error: { message: "no such function" } })) });
const PERSON = "00000000-0000-4000-8000-00000000a001";

describe("the server's client is for an active person only", () => {
  it("active is what the database says of the signed-in person, and nothing else", async () => {
    expect(await isActivePerson(session({ data: true, error: null }))).toBe(true);
    for (const answer of [{ data: false, error: null }, { data: null, error: null }, { data: "true", error: null }, { data: true, error: { message: "refused" } }, null, undefined]) {
      expect(await isActivePerson(session(answer))).toBe(false);
    }
    expect(await isActivePerson({ rpc: async () => { throw new Error("the database did not answer"); } })).toBe(false);
  });

  it("hands the server's client, limited to that person, to an active person; null to a revoked or held one, without touching it", async () => {
    const admin = { from: vi.fn() };
    const forUser = vi.fn((a: unknown, who: string) => ({ admin: a, who }));
    const active = session({ data: true, error: null });
    expect(await serverClientFor({ supabase: active, userId: PERSON }, { admin, forUser })).toEqual({ admin, who: PERSON });
    expect(active.rpc).toHaveBeenCalledWith("is_active_member");
    forUser.mockClear();
    for (const answer of [{ data: false, error: null }, { data: null, error: { message: "x" } }]) {
      expect(await serverClientFor({ supabase: session(answer), userId: PERSON }, { admin, forUser })).toBeNull();
    }
    expect(forUser).not.toHaveBeenCalled();
    expect(admin.from).not.toHaveBeenCalled();
  });

  it("the calling functions read and save nothing for a login that is not active", () => {
    const src = readFileSync(join(__dirname, "calling.functions.ts"), "utf8");
    // Each of the three asks for the client through the helper and stops when there is none.
    const handlers = src.split("createServerFn({").slice(1);
    expect(handlers.length).toBe(3);
    for (const h of handlers) {
      expect(h).toMatch(/const supabaseAdmin = await own\(context\);\s*if \(!supabaseAdmin\) return notActive\(\);/);
      // Nothing is read or written before that line.
      expect(h.slice(0, h.indexOf("await own(context)"))).not.toMatch(/\.from\(/);
    }
    expect(src).toMatch(/async function own\(context: \{ supabase: unknown; userId: string \}\)[\s\S]{0,200}return serverClientFor\(context\);/);
    expect(src).not.toMatch(/client\.server/);
    expect(NOT_ACTIVE).toBe("This account is not active.");
  });

  it("no server function reaches the server's client for the signed-in person except through the helper", () => {
    const dir = __dirname;
    // Files that use the server's client for something else, each behind its own check, read here:
    //   members, provision, errorlog: the owner only (is_app_owner, asked as the signed-in person);
    //   companies: the shared catalogue, for the owner or an active member (catalogueAccess);
    //   visibility: a page the person chose to publish, read by its public address.
    const others: Record<string, RegExp> = {
      "members.functions.ts": /rpc\("is_app_owner"\)/,
      "provision.functions.ts": /rpc\("is_app_owner"\)/,
      "errorlog.functions.ts": /rpc\("is_app_owner"\)/,
      "companies.functions.ts": /catalogueAccess\(/,
      "visibility.functions.ts": /publicPortfolio\(supabaseAdmin, data\.slug\)/,
    };
    const bad: string[] = [];
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".functions.ts"))) {
      const src = readFileSync(join(dir, f), "utf8");
      if (!/client\.server/.test(src)) continue;
      if (others[f]) {
        if (!others[f]!.test(src) || /forUser\(supabaseAdmin/.test(src)) bad.push(`${f}: its own check is gone, or it scopes the server's client itself`);
        continue;
      }
      bad.push(`${f}: imports the server's client directly; use serverClientFor(context)`);
    }
    expect(bad).toEqual([]);
    // And nobody scopes the server's client to the signed-in person by hand.
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".functions.ts"))) {
      expect(readFileSync(join(dir, f), "utf8"), f).not.toMatch(/forUser\(supabaseAdmin,\s*context\.userId\)/);
    }
  });

  it("the panel's scorer runs on the server for an active person, never on the person's own session", () => {
    const src = readFileSync(join(__dirname, "engine.functions.ts"), "utf8");
    const scoring = src.slice(src.indexOf("export const runScoring"), src.indexOf("export const", src.indexOf("export const runScoring") + 10));
    expect(scoring).toMatch(/const scoped = await serverClientFor\(context\);\s*if \(!scoped\) return \{ ok: false as const, error: NOT_ACTIVE, message: NOT_ACTIVE \};\s*return runScore\(scoped\);/);
    expect(scoring).not.toMatch(/runScore\(await mine\(context\)\)/);
  });
});
