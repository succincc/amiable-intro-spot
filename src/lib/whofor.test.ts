import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { nobodyHere } from "./whofor.server";

const db = (error: unknown, throws = false) => ({
  from: () => ({
    select: () => ({
      limit: () =>
        throws ? Promise.reject(new Error("fetch failed")) : Promise.resolve({ data: [], error }),
    }),
  }),
});

describe("a runner's request that names nobody (G5)", () => {
  it("is told 503 when the database cannot answer, 403 only when it can", async () => {
    const down = await nobodyHere(db({ message: "upstream connect error", code: "522" }));
    expect(down.status).toBe(503);
    expect(down.headers.get("Retry-After")).toBe("300");
    expect((await nobodyHere(db(null, true))).status).toBe(503);
    const nobody = await nobodyHere(db(null));
    expect(nobody.status).toBe(403);
    expect(await nobody.json()).toEqual({ ok: false, error: "not a person with a workspace" });
  });

  it("is what every engine route but tick answers", () => {
    const base = new URL("../routes/api/public/", import.meta.url);
    const routes = [
      "cron/sweep.ts",
      "email/outreach.ts",
      "email/ingest.ts",
      "email/sync.ts",
      "email/summary.ts",
      "email/verify-link.ts",
      "email/verify-code.ts",
    ];
    for (const r of routes) {
      const src = readFileSync(new URL(r, base), "utf8");
      expect(src, r).toMatch(
        /if \(!who\) return \(await import\("@\/lib\/whofor\.server"\)\)\.nobodyHere\(everybody\);/,
      );
      expect(src, r).not.toMatch(/status: 403/);
    }
    expect(readdirSync(new URL("cron/", base))).toContain("tick.ts");
  });
});
