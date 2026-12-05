import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) } }));

import { WorkStyleChoice } from "./work-style-choice";
import { ratingsOf, TRAITS, withWorkStyle } from "@/lib/workstyle";

const wrap = (node: React.ReactNode) => renderToString(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);

describe("Your work style (owner, 5 Dec 2026): personality questionnaires answered the way the member describes themselves", () => {
  it("offers every trait with Me and Not me, and says what it is for", () => {
    const html = wrap(<WorkStyleChoice />);
    expect(html).toContain("Your work style");
    expect(html).toContain("ApplyNow");
    for (const [, word] of TRAITS) expect(html).toContain(word);
    expect(html.match(/>Me</g)?.length).toBe(TRAITS.length);
    expect(html.replace(/<!-- -->/g, "")).toContain("0 of 40 answered");
  });
  it("is kept as the member's dated answer beside their others, only known traits and answers", () => {
    const w = withWorkStyle({ consent_all: { value: "Yes", at: "x" } }, { organized: "me", shy: "me" as never, calm: "not_me" }, "2026-12-05T00:00:00Z");
    expect(w).toEqual({ consent_all: { value: "Yes", at: "x" }, work_style: { value: { organized: "me", calm: "not_me" }, at: "2026-12-05T00:00:00Z" } });
    expect(ratingsOf({ standing_answers: w })).toEqual({ organized: "me", calm: "not_me" });
  });
});
