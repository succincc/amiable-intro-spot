/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, describe, expect, it } from "vitest";
import { runSeal } from "./seal-all.server";
import { isSealed } from "./sealed";

const keyB64 = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));

/** A database of three tables and two people, enough for the calls runSeal makes. */
function fakeDb(rows: any) {
  const tables: any = structuredClone(rows);
  return {
    tables,
    from(table: string) {
      const list: any[] = tables[table] ?? [];
      return {
        select: () => ({
          range: async (a: number, b: number) => ({
            data: list.slice(a, b + 1).map((r) => ({ ...r })),
            error: null,
          }),
          eq: (c: string, v: string) => ({
            maybeSingle: async () => ({ data: list.find((r) => r[c] === v) ?? null }),
          }),
        }),
        update: (patch: Record<string, any>) => ({
          eq: async (c: string, v: string) => {
            for (const r of list.filter((x) => x[c] === v)) Object.assign(r, patch);
            return { error: null };
          },
        }),
      };
    },
  };
}

const ORIGINAL: any = {
  google_tokens: [
    { user_id: "u1", refresh_token: "1//refresh-one", access_token: "ya29.access-one" },
    { user_id: "u2", refresh_token: "1//refresh-two", access_token: null },
  ],
  user_keys: [
    { user_id: "u1", gemini_key: "AIzaSyExampleExampleExample123", groq_key: "" },
    { user_id: "u2", gemini_key: null, groq_key: "gsk_exampleexampleexample123" },
  ],
  call_keys: [{ user_id: "u1", voice_key: null, phone_token: null }],
  // Several sign-ins per person: each row sealed on its own.
  site_accounts: [
    {
      id: "a1",
      user_id: "u1",
      password: "portal-one",
      session_state: { cookies: [{ name: "sid", value: "session-cookie-one" }], captured_at: "t" },
    },
    { id: "a2", user_id: "u1", password: "portal-two", session_state: null },
    { id: "a3", user_id: "u2", password: "", session_state: { cookies: [], captured_at: "t2" } },
  ],
};

afterEach(() => {
  delete process.env["SEAL_KEY"];
  delete process.env["SEAL_KEY_PREVIOUS"];
});

describe("every stored secret sealed, and back again", () => {
  it("report counts and changes nothing", async () => {
    process.env["SEAL_KEY"] = keyB64();
    const db = fakeDb(ORIGINAL);
    const out = await runSeal(db, "report");
    expect(out.ok).toBe(true);
    expect(db.tables).toEqual(ORIGINAL);
    expect(out.columns?.["google_tokens.refresh_token"]?.plain).toBe(2);
    expect(out.columns?.["user_keys.groq_key"]?.empty).toBe(1);
  });
  it("seal then unseal gives back exactly what was there", async () => {
    process.env["SEAL_KEY"] = keyB64();
    const db = fakeDb(ORIGINAL);
    const sealed = await runSeal(db, "seal");
    expect(sealed.ok).toBe(true);
    expect(isSealed(db.tables.google_tokens[0].refresh_token)).toBe(true);
    expect(isSealed(db.tables.user_keys[1].groq_key)).toBe(true);
    expect(db.tables.user_keys[0].groq_key).toBe(""); // empty stays empty
    expect(JSON.stringify(db.tables)).not.toContain("refresh-one");
    expect(JSON.stringify(db.tables)).not.toContain("portal-one");
    expect(sealed.columns?.["site_accounts.password"]?.written).toBe(2);
    expect(db.tables.site_accounts[0].password).not.toBe(db.tables.site_accounts[1].password);
    expect(sealed.columns?.["google_tokens.refresh_token"]?.written).toBe(2);
    // Saved browser sessions: sealed as one string each, the empty one left.
    expect(sealed.columns?.["site_accounts.session_state"]?.written).toBe(2);
    expect(isSealed(db.tables.site_accounts[0].session_state)).toBe(true);
    expect(db.tables.site_accounts[1].session_state).toBe(null);
    expect(JSON.stringify(db.tables)).not.toContain("session-cookie-one");
    // Sealing again is a no-op.
    const again = await runSeal(db, "seal");
    expect(again.columns?.["google_tokens.refresh_token"]?.written).toBe(0);
    const back = await runSeal(db, "unseal");
    expect(back.ok).toBe(true);
    expect(db.tables).toEqual(ORIGINAL);
  });
  it("a rotation re-seals with the new key and opens the old", async () => {
    const oldK = keyB64();
    process.env["SEAL_KEY"] = oldK;
    const db = fakeDb(ORIGINAL);
    await runSeal(db, "seal");
    process.env["SEAL_KEY"] = keyB64();
    process.env["SEAL_KEY_PREVIOUS"] = oldK;
    const out = await runSeal(db, "reseal");
    expect(out.ok).toBe(true);
    expect(out.columns?.["google_tokens.refresh_token"]?.written).toBe(2);
    const report = await runSeal(db, "report");
    expect(report.columns?.["google_tokens.refresh_token"]?.current).toBe(2);
    delete process.env["SEAL_KEY_PREVIOUS"];
    await runSeal(db, "unseal");
    expect(db.tables).toEqual(ORIGINAL);
  });
  it("a session read back with its keys in another order is not taken for a failure", async () => {
    process.env["SEAL_KEY"] = keyB64();
    const db = fakeDb(ORIGINAL);
    await runSeal(db, "seal");
    // The database keeps JSON keys in its own order: read back reversed.
    const reorder = (v: any): any =>
      v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(
            Object.keys(v)
              .reverse()
              .map((k) => [k, reorder(v[k])]),
          )
        : v;
    const plain = db.from.bind(db);
    db.from = (table: string) => {
      const t = plain(table);
      const select = t.select;
      t.select = () => {
        const q = select();
        const eq = q.eq;
        q.eq = (c: string, v: string) => ({
          maybeSingle: async () => {
            const r = await eq(c, v).maybeSingle();
            return { data: r.data && reorder(r.data) };
          },
        });
        return q;
      };
      return t;
    };
    const back = await runSeal(db, "unseal");
    expect(back.ok).toBe(true);
    expect(back.columns?.["site_accounts.session_state"]?.written).toBe(2);
    expect(db.tables).toEqual(ORIGINAL);
  });
  it("without a key nothing is written", async () => {
    const db = fakeDb(ORIGINAL);
    const out = await runSeal(db, "seal");
    expect(out.ok).toBe(false);
    expect(db.tables).toEqual(ORIGINAL);
  });
});
