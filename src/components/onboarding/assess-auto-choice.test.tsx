import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) } }));

import { AssessAutoChoice } from "./assess-auto-choice";
import { assessAutoOn, withAssessAuto } from "@/lib/standing";

const wrap = (node: React.ReactNode) => renderToString(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);

describe("Complete assessments for me (owner, 5 Dec 2026: on by default, on the consent screen)", () => {
  it("shows ticked, with What is this? closed until asked", () => {
    const html = wrap(<AssessAutoChoice />);
    expect(html).toContain("Complete assessments for me");
    expect(html).toContain("What is this?");
    expect(html).toMatch(/data-state="checked"|aria-checked="true"/);
    expect(html).not.toContain("pauses and emails you");
  });
  it("What is this? says what is done and what is always paused", () => {
    const html = wrap(<AssessAutoChoice defaultOpen />);
    expect(html).toContain("as soon as it arrives");
    expect(html).toContain("Your work style");
    expect(html).toContain("pauses and emails you");
  });
  it("is on unless the member said No", () => {
    expect(assessAutoOn({})).toBe(true);
    expect(assessAutoOn({ standing_answers: withAssessAuto({}, false, "2026-12-05T00:00:00Z") })).toBe(false);
    expect(assessAutoOn({ standing_answers: withAssessAuto({}, true) })).toBe(true);
    expect(assessAutoOn({ assess_delegate: false })).toBe(false);
  });
});
