// A company row's board token, Workday tenant, pod and site go into the
// address the panel's server asks (discover.server.ts): one that could end
// the host or the path would send the request to another site (fc/sec).
import { describe, expect, it } from "vitest";

import { safeAddressPart } from "@/lib/discover.server";

describe("board tokens that go into an address", () => {
  it("real tokens, tenants, pods and sites pass", () => {
    for (const v of ["target", "wd5", "External_Careers", "acme-co", "blackrock.careers", "WD1"]) expect(safeAddressPart(v)).toBe(true);
  });
  it("anything that could change the host or the path is refused", () => {
    for (const v of ["evil.example/x#", "a@evil.example", "x?y=1", "a b", "evil.example:8080", "..%2f", "", "a\\b", "x".repeat(121), 7, null])
      expect(safeAddressPart(v)).toBe(false);
  });
});
