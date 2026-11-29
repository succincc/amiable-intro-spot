/* eslint-disable @typescript-eslint/no-explicit-any */
// The panel's own re-seal after a sealing key is rotated (seal-all.server.ts
// runSeal, as api/public/cron/seal runs it), against the real database API
// built from the production structure (loadtest/e2e/scenarios.mjs,
// key-rotation). The scenario runs this with SEAL_KEY the new key and
// SEAL_KEY_PREVIOUS the old one, after a round of the engine on both.
// Synthetic people and made-up secrets only; values are compared in memory
// and never printed.
//
// Skipped unless E2E_REST_URL is set.
import crypto from "node:crypto";

import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { runSeal } from "@/lib/seal-all.server";
import { open, ROW_KEY, SEALED_COLUMNS, sealKeys, type SealKey } from "@/lib/sealed";

const REST = process.env["E2E_REST_URL"];
const SECRET = process.env["E2E_JWT_SECRET"] ?? "";

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function serviceJwt() {
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ role: "service_role", iss: "e2e", exp: Math.floor(Date.now() / 1000) + 3600 });
  const sig = crypto.createHmac("sha256", SECRET).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}

/** Every stored secret opened with `keys`: where -> value, and how many would not open. */
async function openAll(admin: any, keys: SealKey[]) {
  const values = new Map<string, string>();
  let unopened = 0;
  for (const [table, cols] of Object.entries(SEALED_COLUMNS)) {
    const key = ROW_KEY[table] ?? "user_id";
    const { data, error } = await admin.from(table).select([key, ...cols].join(","));
    if (error) throw new Error(`${table}: ${error.message}`);
    for (const row of data ?? []) {
      for (const col of cols) {
        const v = row[col];
        if (v == null || v === "") continue;
        try {
          values.set(
            `${table}.${col}:${row[key]}`,
            String(await open(String(v), `${table}.${col}`, keys)),
          );
        } catch {
          unopened++;
        }
      }
    }
  }
  return { values, unopened };
}

const tally = (out: any, k: "previous" | "current" | "unknown" | "plain") =>
  Object.values(out.columns as Record<string, any>).reduce(
    (a, t) => a + Math.max(0, Number(t[k] ?? 0)),
    0,
  );

describe.skipIf(!REST)("re-sealing every stored secret after the sealing key is rotated", () => {
  it("counts the old key's values, re-seals each with the new key, and the old key can then be dropped", async () => {
    const admin = createClient(String(REST), serviceJwt(), { auth: { persistSession: false } });
    const both = await sealKeys();
    expect(both.length).toBe(2);
    const before = await openAll(admin, both);
    expect(before.unopened).toBe(0);
    expect(before.values.size).toBeGreaterThan(0);

    const counted = await runSeal(admin, "report");
    expect(counted.ok).toBe(true);
    expect(tally(counted, "previous")).toBeGreaterThan(0);
    expect(tally(counted, "unknown")).toBe(0);
    expect(tally(counted, "plain")).toBe(0);

    const resealed = await runSeal(admin, "reseal");
    expect(resealed.ok).toBe(true);

    const after = await runSeal(admin, "report");
    expect(tally(after, "previous")).toBe(0);
    expect(tally(after, "unknown")).toBe(0);
    expect(tally(after, "current")).toBe(before.values.size);

    // The new key alone opens everything, and every value is as it was.
    const onlyNew = await sealKeys({ SEAL_KEY: process.env["SEAL_KEY"] });
    const later = await openAll(admin, onlyNew);
    expect(later.unopened).toBe(0);
    const same = [...before.values].filter(([k, v]) => later.values.get(k) === v).length;
    expect(same).toBe(before.values.size);
  }, 120_000);
});
