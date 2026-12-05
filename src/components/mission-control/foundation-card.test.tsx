import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@tanstack/react-start", () => {
  // Any builder chain (createServerFn().middleware().handler(), createMiddleware().server()) the card's imports reach.
  const chain = (): unknown => new Proxy(function () {}, { get: () => chain(), apply: () => chain() });
  return { useServerFn: (f: unknown) => f, createServerFn: chain, createMiddleware: chain };
});
vi.mock("@/lib/foundation.functions", () => ({ getFoundation: async () => ({ ready: true, at: null, items: [] }) }));
vi.mock("@/lib/review.functions", () => ({ listReview: async () => ({ items: [] }), saveReview: async () => ({ ok: true }) }));
vi.mock("@/lib/resolveall.functions", () => ({ setStanding: async () => ({ ok: true }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({}) } }));

import { FoundationCard } from "./foundation-card";
import type { FoundationItem } from "@/lib/foundation.server";
import { SELFID, SELFID_CATEGORIES } from "@/lib/selfid";
import { STANDING, type StandingKey } from "@/lib/standing";

// As foundation.server.ts withUniversal lists them for a new member (foundation.test.ts holds that list).
const KEYS: StandingKey[] = ["reliable_transportation", "drivers_license", "english", "essential_functions", "lift_pounds", "drug_screen", "background_check", "text_messages", "contact_employer"];
const universal = (ask: string, label: string): FoundationItem => ({ ask, label, postings: 0, releases: 0, measured: false, atLeast: true, answeredSincePass: false, universal: true });
function withUniversal(_items: FoundationItem[], _answered: Map<string, number>, _dob: boolean, { selfId = true } = {}): FoundationItem[] {
  return [
    ...KEYS.map((k) => universal(`standing:${k}`, STANDING[k].label)),
    universal("profile:date_of_birth", "Your date of birth (optional)"),
    ...(selfId ? SELFID_CATEGORIES.map((c) => universal(`selfid:${c}`, SELFID[c].label)) : []),
  ];
}

function render(items: FoundationItem[]) {
  const qc = new QueryClient();
  qc.setQueryData(["foundation"], { ready: true, at: null, items });
  return renderToString(
    <QueryClientProvider client={qc}>
      <FoundationCard />
    </QueryClientProvider>,
  );
}

const count = (html: string, s: string) => html.split(s).length - 1;
const esc = (s: string) => s.replace(/'/g, "&#x27;").replace(/"/g, "&quot;");

describe("Confirm these once (Linda's report, 5 Dec 2026)", () => {
  it("asks a new member every screening question once, then the self-identification choices with Decline all", () => {
    const html = render(withUniversal([], new Map(), false));
    for (const k of KEYS)
      expect([k, count(html, `>${esc(STANDING[k].label)}<`)]).toEqual([k, 1]);
    expect(html).toContain("Voluntary self-identification");
    expect(count(html, "Decline all for me")).toBe(1);
    for (const l of ["Gender", "Race / ethnicity", "Veteran status"]) expect(html).toContain(l);
    // Nothing waits on these yet: no "Helps future applications" line under each.
    expect(html).not.toContain("Helps future applications");
  });

  it("shows no self-identification heading where none is asked", () => {
    const html = render(withUniversal([], new Map(), false, { selfId: false }));
    expect(html).not.toContain("Voluntary self-identification");
    expect(html).not.toContain("Decline all for me");
  });

  it("shows nothing once everything is answered", () => {
    expect(render([])).toBe("");
  });
});
