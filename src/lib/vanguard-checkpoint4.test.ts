import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const importEngine = (rel: string): Promise<any> => import(/* @vite-ignore */ rel);

describe("Checkpoint 4: End-to-End Discovery-to-Queue Integration & Metadata Preservation", () => {
  it("fetches Workday CXS POST API, preserves full listing metadata, unifies across channels, and ingests into public.jobs per member with strict isolation", async () => {
    process.env["FEEDS_IMPORT_ONLY"] = "1";
    const ds = await importEngine("../../discovery-scheduler.mjs");
    const feeds = await importEngine("../../feeds.mjs");
    const act = await importEngine("../../activation.mjs");

    const wdRes = await ds.fetchAtsBoard(
      { ats: "workday", token: "acme", pod: "wd5", site: "External" },
      {
        fetchImpl: async (url: string, init: { method?: string; body?: string }) => {
          expect(url).toBe("https://acme.wd5.myworkdayjobs.com/wday/cxs/acme/External/jobs");
          expect(init.method).toBe("POST");
          return {
            ok: true,
            status: 200,
            headers: new Headers({ etag: "\"wd-v1\"" }),
            json: async () => ({
              jobPostings: [
                { title: "Operations Manager", locationsText: "Newark, NJ", externalPath: "/job/Newark-NJ/Operations-Manager_R101", bulletFields: ["R101"] },
                { title: "Software Engineer Intern", locationsText: "Remote", externalPath: "/job/Remote/SWE-Intern_R102", bulletFields: ["R102"] },
              ],
            }),
          };
        },
      },
    );
    expect(wdRes.status).toBe(200);
    expect(wdRes.jobs).toHaveLength(2);
    expect(wdRes.jobs[0].apply_url).toBe("https://acme.wd5.myworkdayjobs.com/External/job/Newark-NJ/Operations-Manager_R101");

    // Unify across Workday + FreeHire (with one duplicate) and verify full metadata reaches jobs queue
    const unified = ds.unifyDiscoverySources({
      atsCatalog: [{ ...wdRes.jobs[0], ats: "workday", company: "Acme Logistics", source: "catalog:workday", salary_min: 85000, salary_max: 105000, employment_type: "full_time", description: "Lead regional operations.", posted_at: "2026-12-03T10:00:00Z" }],
      freehire: [
        { title: "Operations Manager", company: "Acme Logistics", location: "Newark, NJ", url: wdRes.jobs[0].url, apply_url: wdRes.jobs[0].apply_url, ats: "workday", source: "freehire:workday" },
        { title: "Account Manager", company: "Beacon Corp", location: "Edison, NJ", url: "https://boards.greenhouse.io/beacon/jobs/9", apply_url: "https://boards.greenhouse.io/beacon/jobs/9", ats: "greenhouse", source: "freehire:greenhouse", salary_min: 80000, employment_type: "full_time", description: "Manage enterprise accounts.", posted_at: "2026-12-03T11:00:00Z" },
      ],
    });
    expect(unified.duplicatesDropped).toBe(1);
    expect(unified.totalUnique).toBe(2);
    expect(unified.items[0].formVerified).toBe(false);
    expect(unified.items[0].directAtsSupported).toBe(true);

    const postedByMember: Record<string, Record<string, unknown>[]> = {};
    const mockDb = async (_path: string, init: { headers?: Record<string, string>; body?: string }) => {
      const who = init.headers?.["x-act-as"] ?? "owner";
      const rows = JSON.parse(init.body ?? "[]");
      (postedByMember[who] ??= []).push(...rows);
      return rows.map((_: unknown, i: number) => ({ id: `id-${i}` }));
    };

    const perMemberUnified = new Map([
      ["owner", unified.items],
      ["member-2", [unified.items[1]]],
    ]);
    const ingested = await feeds.ingestUnifiedJobsToQueue({ perMemberUnified, db: mockDb, apply: true });
    expect(ingested.rowsInserted).toBe(3);
    expect(postedByMember["owner"]).toHaveLength(2);
    expect(postedByMember["member-2"]).toHaveLength(1);
    const firstRow = postedByMember["owner"]?.[0] as Record<string, unknown>;
    expect(firstRow["status"]).toBe("new");
    expect(firstRow["title"]).toBe("Operations Manager");
    expect(firstRow["company"]).toBe("Acme Logistics");
    expect(firstRow["ats"]).toBe("workday");
    expect(firstRow["salary_min"]).toBe(85000);
    expect(firstRow["apply_url"]).toBe(wdRes.jobs[0].apply_url);
    expect(act.ATS_CAPABILITY_MATRIX.workday.discovery).toBe("cxs");
    expect(act.ATS_CAPABILITY_MATRIX.dayforce.formRecognition).toBe(false);
  });
});

describe("Checkpoint 4: HTTP 304 Member Fairness, 30-Member Isolation & START/STOP", () => {
  it("replays cached open jobs on HTTP 304 to newly onboarded or preference-updated active members while respecting START/STOP", async () => {
    const ds = await importEngine("../../discovery-scheduler.mjs");
    const tmp = path.join(os.tmpdir(), `apn-304-${Date.now()}.json`);
    const now = Date.parse("2026-12-03T12:00:00Z");
    const boards = [{ ats: "greenhouse", token: "acme", pod: null, site: null, name: "Acme", jobs: 25 }];

    // Round 1: only member 1 is active
    const m1 = { id: "m1", autopilot: true, titles: ["Operations Manager"], excludes: ["intern"], include_remote: false, same_country_only: true };
    const r1 = await ds.runScheduledDiscovery({
      boards,
      members: [m1],
      stateMap: ds.loadSchedulerState(tmp),
      now,
      fetchBoard: async () => ({
        status: 200,
        etag: "\"e1\"",
        jobs: [
          { id: "1", title: "Operations Manager", location: "Newark, NJ", url: "https://boards.greenhouse.io/acme/jobs/1", posted_at: "2026-12-03T10:00:00Z" },
          { id: "2", title: "Marketing Manager", location: "Edison, NJ", url: "https://boards.greenhouse.io/acme/jobs/2", posted_at: "2026-12-03T10:00:00Z" },
        ],
      }),
    });
    ds.saveSchedulerState(tmp, r1.stateMap, now);
    expect(r1.perMember.get("m1").items).toHaveLength(1);

    // Round 2 (7h later, 304 Not Modified): 29 more members join (m2..m28 active with Marketing Manager, m29..m30 stopped)
    const members30 = [
      { ...m1, titles: ["Operations Manager", "Marketing Manager"] }, // m1 updated preferences!
      ...Array.from({ length: 27 }, (_, i) => ({
        id: `m${i + 2}`,
        autopilot: true,
        titles: ["Marketing Manager"],
        excludes: ["intern"],
        include_remote: false,
        same_country_only: true,
      })),
      { id: "m29", autopilot: false, titles: ["Marketing Manager"], excludes: [] },
      { id: "m30", autopilot: false, titles: ["Operations Manager"], excludes: [] },
    ];
    const r2 = await ds.runScheduledDiscovery({
      boards,
      members: members30,
      stateMap: ds.loadSchedulerState(tmp),
      now: now + 7 * 3_600_000,
      fetchBoard: async () => ({ notModified: true, status: 304, jobs: [] }),
    });
    expect(r2.stats.notModified).toBe(1);
    // m1 (preference-updated) gets both jobs; m2..m28 (newly onboarded) get Marketing Manager; m29..m30 stay skipped
    expect(r2.perMember.get("m1").items).toHaveLength(2);
    expect(r2.perMember.get("m2").items).toHaveLength(1);
    expect(r2.perMember.get("m28").items).toHaveLength(1);
    expect(r2.perMember.get("m29").skipped).toBe(true);
    expect(r2.perMember.get("m30").skipped).toBe(true);
    expect(r2.stats.notModifiedReplayed).toBe(29);
    fs.rmSync(tmp, { force: true });
  });
});

describe("Checkpoint 4: Employer Activation, Failure Recovery & Conversion Intelligence", () => {
  it("distinguishes permanent vs recoverable failures, prioritizes active states, and computes conversion & throughput", async () => {
    const act = await importEngine("../../activation.mjs");
    expect(act.classifyCandidateFailure({ careers_url: "https://dead.example.com/jobs", note: "HTTP 404 not found" }).kind).toBe("permanent");
    expect(act.classifyCandidateFailure({ careers_url: "https://acme.breezy.hr/", note: "unsupported platform" }).kind).toBe("recoverable");
    expect(act.classifyCandidateFailure({ careers_url: "https://busy.example.com/careers", note: "HTTP 429 rate limit" }).retryable).toBe(true);

    const batch = act.prioritizeActivationCandidates(
      [
        { name: "Dead Co", careers_url: "https://dead.example.com/jobs", status: "failed", note: "HTTP 404 not found" },
        { name: "New Breezy Co", careers_url: "https://acme.breezy.hr/", status: "failed", note: "unsupported", state: "NJ", openings: 12 },
        { name: "Pending Local", careers_url: "https://local.example.com/careers", status: "pending", state: "NJ", openings: 5 },
      ],
      { activeStates: ["NJ"], maxBatch: 10 },
    );
    expect(batch).toHaveLength(2);
    // Supported ATS + active state + higher openings ranks first
    expect(batch[0].candidate.name).toBe("New Breezy Co");
    expect(batch[1].candidate.name).toBe("Pending Local");

    const funnel = act.computeConversionFunnel([
      { status: "skipped", help_reason: null },
      { status: "queued", help_reason: null },
      { status: "needs_help", help_reason: "incomplete" },
      { status: "needs_help", help_reason: "unconfirmed" },
      { id: "j-applied", status: "applied", help_reason: null },
    ], { evidenceJobIds: ["j-applied"] });
    expect(funnel.discovered).toBe(5);
    expect(funnel.qualified).toBe(4);
    expect(funnel.submission_attempted).toBe(2);
    expect(funnel.submission_verified).toBe(1);

    const proj = act.computeThroughputProjection({ prioritizedPool: 10_000, boardsPerRun: 200, runsPerDay: 2 });
    expect(proj.monitoredPerDay).toBe(400);
    expect(proj.cycleDays).toBe(25);
    expect(proj.mandatoryMonthlyCostUsd).toBe(0);
  });
});