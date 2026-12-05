import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";

vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f, createServerFn: () => ({}) }));
vi.mock("@/lib/places.functions", () => ({ searchAddresses: async () => ({ addresses: [] }), placeForZip: async () => ({ place: null }) }));

import { PayFields, HOURS_A_YEAR } from "./pay-fields";
import { AddressFields } from "./address-fields";

describe("onboarding fields render", () => {
  it("pay: a yearly minimum shows its hourly rate (2,080 hours a year)", () => {
    expect(HOURS_A_YEAR).toBe(2080);
    const html = renderToString(<PayFields yearly={52000} onYearly={() => {}} />);
    expect(html).toContain('value="25"');
    expect(html).toContain('value="52000"');
    expect(renderToString(<PayFields yearly={null} onYearly={() => {}} />)).toContain("Hourly");
  });
  it("address: the five boxes with what is on file", () => {
    const html = renderToString(
      <AddressFields values={{ address: "1 Main St", city: "Freehold", state: "NJ", postal_code: "07728", country: "United States" }} set={() => {}} />,
    );
    for (const v of ["1 Main St", "Freehold", "NJ", "07728", "United States"]) expect(html).toContain(`value="${v}"`);
    expect(html).toContain('role="combobox"');
  });
});
