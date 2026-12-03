import { afterEach, describe, expect, it, vi } from "vitest";
import { callGemini } from "./gemini.server";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a model call with a deadline is never held past it", () => {
  it("a quota answer is not waited out", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", async () => {
      calls++;
      return new Response('{"error":{"message":"quota"}}', { status: 429 });
    });
    const t0 = Date.now();
    await expect(
      callGemini({ workload: "ranking", prompt: "x", apiKey: "k", deadline: Date.now() + 30_000 }),
    ).rejects.toMatchObject({ kind: "rate_limit" });
    // No 12 s back-off: one request and the model check, in well under a second.
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(calls).toBeLessThanOrEqual(3);
  });

  it("a request that hangs is cut off at the deadline", async () => {
    vi.stubGlobal(
      "fetch",
      (_url: string, init?: { signal?: AbortSignal }) =>
        new Promise((_ok, bad) =>
          init?.signal?.addEventListener("abort", () =>
            bad(new DOMException("timed out", "TimeoutError")),
          ),
        ),
    );
    const t0 = Date.now();
    await expect(
      callGemini({ workload: "ranking", prompt: "x", apiKey: "k", deadline: Date.now() + 1_500 }),
    ).rejects.toMatchObject({ status: 0 });
    expect(Date.now() - t0).toBeLessThan(4_000);
  });
});
