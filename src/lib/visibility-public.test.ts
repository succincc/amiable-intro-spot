// The public portfolio page shows the stored page only as what each field
// may be (fc/sec): the row is the person's own and can be written around
// publishVisibility, so a link is https only and text carries no markup.
import { describe, expect, it } from "vitest";

import { publicView } from "@/lib/visibility";

const row = (published: Record<string, unknown>, more: Record<string, unknown> = {}) => ({
  enabled: true,
  public_page: true,
  revoked_at: null,
  contact_opt_in: false,
  fields: { portfolio_url: true, github_url: true, linkedin_url: true, headline: true, roles: true, years_experience: true, relocation: true, email: true },
  published,
  ...more,
});

describe("public portfolio values held to their kind", () => {
  it("a link that is not https is dropped; an https one stays", () => {
    const v = publicView(
      row({ portfolio_url: "javascript:alert(document.cookie)", github_url: "data:text/html,<script>x</script>", linkedin_url: "https://www.linkedin.com/in/example-person" }),
      true,
    );
    expect(v).toEqual({ linkedin_url: "https://www.linkedin.com/in/example-person" });
  });
  it("text without markup, nothing nested, numbers and booleans as they are, contact only with opt-in", () => {
    const v = publicView(
      row({ headline: "<img src=x onerror=alert(1)>Operations Manager", roles: ["Analyst", "<b>Lead</b>", { x: 1 } as unknown as string], years_experience: 7, relocation: true, email: "a@example.test" }),
      true,
    );
    expect(v).toEqual({ headline: "img src=x onerror=alert(1) Operations Manager", roles: ["Analyst", "b Lead /b"], years_experience: 7, relocation: true });
    expect(JSON.stringify(v)).not.toMatch(/[<>]/);
  });
});
