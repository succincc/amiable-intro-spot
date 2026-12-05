import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { channel: () => ({ on: () => ({ subscribe: () => ({}) }) }), removeChannel: () => {} } }));

import { feedGap } from "./use-mission-control";

describe("refreshes brought on by database changes (5 Dec 2026 load fix)", () => {
  it("postings refresh the page at most every 30 seconds; other tables within 5", () => {
    expect(feedGap("jobs")).toBe(30_000);
    expect(feedGap("agent")).toBe(5_000);
    expect(feedGap("runs")).toBe(5_000);
  });
});
