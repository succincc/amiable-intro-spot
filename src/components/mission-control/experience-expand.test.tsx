import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f, createServerFn: () => ({}) }));
vi.mock("@/lib/expand.functions", () => ({ expandJob: async () => null }));
vi.mock("@/lib/setup.functions", () => ({ afterResume: async () => ({}) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }), order: async () => ({ data: [], error: null }) }) }) } }));

import { ExperienceBlock } from "./experience-block";
import { ResumeUpload } from "./resume-upload";

const wrap = (node: React.ReactNode) => renderToString(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);

describe("make the unhireable hireable: Expand this job and Build my resume", () => {
  it("the work-history editor offers Expand this job beside the role being entered", () => {
    const html = wrap(<ExperienceBlock open />);
    expect(html).toContain("Expand this job");
    expect(html).toContain("A few words is enough");
  });
  it("with no resume, the resume box offers to build one; with one, it does not", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const none = wrap(<ResumeUpload initial={{ resume_text: "" } as any} open />);
    expect(none).toContain("I don&#x27;t have a resume — build one for me");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const has = wrap(<ResumeUpload initial={{ resume_text: "Sam Example\nEXPERIENCE\nCashier" } as any} open />);
    expect(has).not.toContain("build one for me");
  });
});
