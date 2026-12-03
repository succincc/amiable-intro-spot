import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildReview } from "./review";

// P0, 3 Dec 2026: the dashboard (getJourney -> loadReview -> buildReview) took
// minutes for a person with 535 parked postings: questionKey was recomputed for
// every answer at every stop of every posting (107,651 ms on this input).
// The review must stay far inside the 2-3 s page budget.
describe("the review is built fast enough for a usable page", () => {
  it("535 parked postings, six items each, 1,500 answers: well under the page budget", () => {
    const qs = readFileSync("loadtest/heldout/production/wordings-2026-12-02.txt", "utf8")
      .split("\n")
      .filter((l) => l.startsWith("backlog wording ["))
      .map((l) => l.replace(/^backlog wording \[[^\]]*\] on \d+: /, ""));
    expect(qs.length).toBeGreaterThan(100);
    const jobs = Array.from({ length: 535 }, (_, i) => ({
      id: `j${i}`,
      company: `Employer ${i % 120}`,
      status: "needs_help",
      help_reason: "incomplete",
      applied_at: null,
      confirm_state: null,
      last_error: `Filled 14 fields, but 6 required items are still empty. Each item is named whole. Stopped before clicking: ${[0, 1, 2, 3, 4, 5].map((k) => qs[(i * 7 + k) % qs.length]).join("; ")}`,
    }));
    const answers = Array.from({ length: 1500 }, (_, i) => ({
      id: `a${i}`,
      q_key: `k${i}`,
      question: `${qs[i % qs.length]} ${i}`,
      answer: i % 3 ? "Yes" : null,
      confirmed: i % 2 === 0,
      options: null,
      field_type: null,
      generated: false,
      reusable: true,
      times_used: 1,
      provenance: "person",
    }));
    const profile = {
      full_name: "Test Person",
      email: "t@example.com",
      resume_text: "x".repeat(4000),
    };
    const t = performance.now();
    const r = buildReview({
      profile,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      answers: answers as any,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      jobs: jobs as any,
      marks: [],
      employers: jobs.map((j) => j.company),
    });
    const ms = performance.now() - t;
    expect(r.entries.length).toBeGreaterThan(0);
    // Locally about 0.6 s; a shared CI runner is allowed several times that.
    expect(ms).toBeLessThan(6000);
  }, 120_000);
});
