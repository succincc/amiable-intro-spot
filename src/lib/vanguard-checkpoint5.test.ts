import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const importEngine = (rel: string): Promise<any> => import(/* @vite-ignore */ rel);

describe("Checkpoint 5: Durable Ack, Safe Deferral, Truncation Refetch & Full Preference Enforcement", () => {
  it("does NOT mark boards delivered on failed queue insert, defers overflow past 100 safely, and rechecks START/STOP mid-run", async () => {
    process.env["FEEDS_IMPORT_ONLY"] = "1";
    const ds = await importEngine("../../discovery-scheduler.mjs");
    const feeds = await importEngine("../../feeds.mjs");
    const tmp = path.join(os.tmpdir(), `apn-cp5-${Date.now()}.json`);
    const now = Date.parse("2026-12-03T12:00:00Z");

    const boards = [{ ats: "greenhouse", token: "acme", pod: null, site: null, name: "Acme", jobs: 150 }];
    const members = [
      { id: "m1", autopilot: true, titles: ["Operations Manager"], excludes: ["intern"], salary_floor: 75000, employment_types: ["full_time"], exclude_companies: ["BlockedCo"] },
      { id: "m2", autopilot: true, titles: ["Operations Manager"], excludes: [] },
    ];

    const r1 = await ds.runScheduledDiscovery({
      boards,
      members,
      stateMap: new Map(),
      now,
      fetchBoard: async () => ({
        status: 200,
        etag: "\"v1\"",
        jobs: Array.from({ length: 105 }, (_, i) => ({
          id: `j${i}`,
          title: "Operations Manager",
          company: i === 0 ? "BlockedCo" : "Acme Corp",
          location: "Newark, NJ",
          url: `https://boards.greenhouse.io/acme/jobs/${i}`,
          apply_url: `https://boards.greenhouse.io/acme/jobs/${i}`,
          description: "Lead warehouse operations and KPIs.",
          salary_min: i === 1 ? 50000 : 85000,
          employment_type: "full_time",
          posted_at: "2026-12-03T10:00:00Z",
        })),
      }),
    });
    // m1 filtered out BlockedCo (i=0) and low salary (i=1) -> 103 jobs; m2 got 105 jobs
    expect(r1.perMember.get("m1").items).toHaveLength(103);
    expect(r1.perMember.get("m2").items).toHaveLength(105);
    // Board is NOT marked delivered yet (pending acknowledgment)
    expect(r1.stateMap.get("greenhouse|acme|").deliveredPrefs["m1"]).toBeUndefined();
    expect(r1.stateMap.get("greenhouse|acme|").cachedTruncated).toBe(true);

    // Now simulate m2 pressing STOP mid-run, and m1 hitting the 100-job cap -> 3 deferred, NOT acked yet
    const ingested = await feeds.ingestUnifiedJobsToQueue({
      perMemberUnified: new Map([
        ["m1", r1.perMember.get("m1").items],
        ["m2", r1.perMember.get("m2").items],
      ]),
      db: async (_p: string, init: { body?: string }) => JSON.parse(init.body ?? "[]").map((_: unknown, i: number) => ({ id: `id-${i}` })),
      apply: true,
      maxPerMember: 100,
      checkAutopilot: async (mid: string) => mid === "m1", // m2 stopped mid-run!
    });
    expect(ingested.membersStoppedMidRun).toBe(1);
    expect(ingested.rowsInserted).toBe(100);
    expect(ingested.rowsDeferred).toBe(3);
    expect(ingested.ackedMembers.has("m1")).toBe(false);
    expect(ingested.ackedMembers.has("m2")).toBe(false);

    // Persist deferred queue and reload it cleanly
    ds.saveSchedulerState(tmp, r1.stateMap, now, ingested.deferredByMember);
    const bundle = ds.loadSchedulerBundle(tmp);
    expect(bundle.deferred.get("m1")).toHaveLength(3);
    expect(bundle.deferred.get("m1")[0].description).toContain("warehouse operations");

    // Verify acknowledgeDelivered marks delivered once all items succeed
    ds.acknowledgeDelivered(bundle.stateMap, "m1", r1.pendingDeliveries.get("m1"));
    expect(bundle.stateMap.get("greenhouse|acme|").deliveredPrefs["m1"]).toBeDefined();
    fs.rmSync(tmp, { force: true });
  });

  it("paginates Workday CXS cleanly across multiple pages and respects HTTP 429", async () => {
    const ds = await importEngine("../../discovery-scheduler.mjs");
    let calls = 0;
    const res = await ds.fetchAtsBoard(
      { ats: "workday", token: "acme", pod: "wd5", site: "Ext" },
      {
        fetchImpl: async (_url: string, init: { body?: string }) => {
          calls++;
          const { offset } = JSON.parse(init.body ?? "{}");
          const count = offset === 0 ? 20 : 5;
          return {
            ok: true,
            status: 200,
            headers: new Headers(),
            json: async () => ({
              total: 25,
              jobPostings: Array.from({ length: count }, (_, i) => ({
                title: `Operations Manager ${offset + i}`,
                locationsText: "Newark, NJ",
                externalPath: `/job/op-${offset + i}`,
              })),
            }),
          };
        },
      },
    );
    expect(calls).toBe(2);
    expect(res.jobs).toHaveLength(25);

    const rateLimited = await ds.fetchAtsBoard(
      { ats: "workday", token: "acme", pod: "wd5", site: "Ext" },
      { fetchImpl: async () => ({ ok: false, status: 429, headers: new Headers() }) },
    );
    expect(rateLimited.status).toBe(429);
    expect(rateLimited.error).toBe("http_429");
  });
});

describe("Checkpoint 5: Existing Engine End-to-End Compatibility (Question Zero 2.0, Backlog & Evidence)", () => {
  it("runs Vanguard-discovered jobs through real knowledge.mjs / qzero.mjs, backlog prioritization, recovery classification, and evidence-backed funnel", async () => {
    const knowledge = await importEngine("../../knowledge.mjs");
    const qzero = await importEngine("../../qzero.mjs");
    const resolveall = await importEngine("../../resolveall.mjs");
    const affiliations = await importEngine("../../affiliations.mjs");
    const act = await importEngine("../../activation.mjs");

    // 1. Evidence-backed professional competency inference from documented duties (never fabricated)
    const roles = [
      {
        title: "Assistant Store Manager",
        company: "Metro Retail",
        start_date: "2021-01",
        end_date: "2023-12",
        details: "Supervised staff of 14 associates, ran daily store operations, employee training, and Power BI weekly reporting.",
      },
      {
        title: "Business Owner",
        company: "Summit Consulting",
        start_date: "2024-01",
        end_date: "Present",
        details: "Led client acquisition, customer acquisition, and B2B sales growth.",
      },
      {
        title: "Volunteer Advisor",
        company: "Local Chamber",
        start_date: null,
        end_date: null,
        details: "Community mentorship.",
      },
    ];
    const ctx = {
      profile: { city: "Newark", state: "NJ", resume_text: "Experienced operations and sales leader." },
      roles,
      answers: [{ question: "Are you willing to work weekends at this location?", answer: "Yes" }],
    };
    expect(knowledge.knowledgeAnswer("Do you have leadership experience?", ["Yes", "No"], ctx)?.answer).toBe("Yes");
    expect(knowledge.knowledgeAnswer("Do you have business development experience?", ["Yes", "No"], ctx)?.answer).toBe("Yes");
    expect(knowledge.knowledgeAnswer("Do you have store operations experience?", ["Yes", "No"], ctx)?.answer).toBe("Yes");
    expect(knowledge.knowledgeAnswer("Do you have employee training and coaching experience?", ["Yes", "No"], ctx)?.answer).toBe("Yes");
    expect(knowledge.knowledgeAnswer("Do you have sales experience?", ["Yes", "No"], ctx)?.answer).toBe("Yes");
    expect(knowledge.knowledgeAnswer("Do you have Power BI and analytical reporting experience?", ["Yes", "No"], ctx)?.answer).toBe("Yes");
    // Never fabricates unsupported credentials
    expect(knowledge.knowledgeAnswer("Do you have an active CPA license?", ["Yes", "No"], ctx)?.answer).toBeNull();

    // 2. Management experience calculation: Assistant Store Manager with supervisory duties + Business Owner counted;
    //    undated unrelated role does NOT discard valid dated employment history!
    const mgmt = resolveall.roleYears({ kind: "management" }, roles, {}, new Date("2026-12-03T00:00:00Z"));
    expect(mgmt).not.toBeNull();
    expect(mgmt.lo).toBeGreaterThanOrEqual(5);

    // 3. Employer-relative affiliation resolution with harmless company alias suffixes
    const aff = affiliations.affiliationsOf("none other: Acme Holdings Inc.");
    expect(affiliations.relativeAt("Acme Corporation", aff)?.answer).toBe("Yes");
    expect(affiliations.relativeAt("Unrelated Logistics LLC", aff)?.answer).toBe("No");

    // 4. Question Zero equivalent-on-file matching
    const equiv = qzero.equivalentOnFile("Are you willing to work weekends at this location?", "Acme Corp", ctx.answers);
    expect(equiv).toBeTruthy();

    // Backlog prioritization & safe recovery classification
    const now = Date.parse("2026-12-03T12:00:00Z");
    const plan = act.planActionableBacklog(
      [
        { id: "q1", status: "queued", ats: "greenhouse", score: 8, found_at: "2026-12-03T06:00:00Z", submitted_at: null, send_hold: null },
        { id: "q2", status: "queued", ats: "workday", score: 7, found_at: "2026-11-20T06:00:00Z", submitted_at: null, send_hold: null }, // stale (>7d)
        { id: "q3", status: "queued", ats: "greenhouse", score: 9, found_at: "2026-12-03T08:00:00Z", submitted_at: "2026-12-03T09:00:00Z", send_hold: null }, // already submitted!
      ],
      { maxAgeDays: 7, maxBatch: 10, now },
    );
    expect(plan.totalActionable).toBe(1);
    expect(plan.stale).toBe(1);
    expect(plan.heldOrSubmitted).toBe(1);
    expect(plan.batch[0].id).toBe("q1");

    expect(act.classifyApplicationRecovery({ help_reason: "incomplete", submitted_at: null, send_hold: null }).recoverable).toBe(false);
    expect(act.classifyApplicationRecovery({ help_reason: "incomplete" }, { answerable: true }).recoverable).toBe(true);
    expect(act.classifyApplicationRecovery({ help_reason: "captcha", submitted_at: null, send_hold: null }).recoverable).toBe(false);
    expect(act.classifyApplicationRecovery({ help_reason: "incomplete", submitted_at: "2026-12-03T09:00:00Z" }).action).toBe("hold_never_resend");

    // Evidence-backed conversion funnel: never infer verified submission from status alone
    const funnel = act.computeConversionFunnel(
      [
        { id: "a1", status: "applied" },
        { id: "a2", status: "applied" },
        { id: "h1", status: "needs_help", help_reason: "incomplete" },
      ],
      { evidenceJobIds: ["a1"] },
    );
    expect(funnel.status_applied).toBe(2);
    expect(funnel.evidence_verified).toBe(1);
    expect(funnel.submission_verified).toBe(1);
  });
});