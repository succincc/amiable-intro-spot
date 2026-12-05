import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) } }));

import { ConsentAllChoice } from "./consent-all-choice";
import { consentAllOn, withConsentAll } from "@/lib/standing";

const wrap = (node: React.ReactNode) => renderToString(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);

describe("Consent to all options on my behalf (owner, 5 Dec 2026)", () => {
  it("offers the one choice with What is this? under it, closed until asked", () => {
    const html = wrap(<ConsentAllChoice />);
    expect(html).toContain("Consent to all options on my behalf");
    expect(html).toContain("What is this?");
    expect(html).not.toContain("never agrees to anything that costs you money");
  });
  it("What is this? explains the kinds of consent and that it never covers money", () => {
    const html = wrap(<ConsentAllChoice defaultOpen />);
    expect(html).toContain("consent to apply");
    expect(html).toContain("to be contacted");
    expect(html).toContain("how your data is used");
    expect(html).toContain("gives that consent for you on every application");
    expect(html).toContain("never agrees to anything that costs you money");
  });
  it("is kept as the member's dated answer beside their other answers", () => {
    const w = withConsentAll({ texts: { value: "No", at: "x" } }, true, "2026-12-05T00:00:00Z");
    expect(w).toEqual({ texts: { value: "No", at: "x" }, consent_all: { value: "Yes", at: "2026-12-05T00:00:00Z" } });
    expect(consentAllOn({ standing_answers: w })).toBe(true);
    expect(consentAllOn({ standing_answers: withConsentAll(w, false) })).toBe(false);
    expect(consentAllOn({ standing_answers: { consent_all: "Yes" } })).toBe(false);
  });
});
