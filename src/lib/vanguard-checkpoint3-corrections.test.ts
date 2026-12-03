import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { OWN_TABLES, forUser } from "@/lib/scope.server";
import { handleOAuthCallback } from "@/routes/api/public/accounts/callback";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const importEngine = (rel: string): Promise<any> => import(/* @vite-ignore */ rel);

describe("Checkpoint 3 Corrections: ALL_SUPPORTED Catalog Activation", () => {
  it("routes 6 core ATS platforms to companies and extended supported ATS platforms to company_candidates", async () => {
    const sb = await importEngine("../../seedboards.mjs");
    const seed = [
      { ats: "greenhouse", token: "acme-gh", pod: null, site: null, name: "Acme GH", jobs: 40 },
      { ats: "bamboohr", token: "acme-bam", pod: null, site: null, name: "Acme Bamboo", jobs: 35 },
      { ats: "icims", token: "acme-icims", pod: "careers-acme.icims.com", site: null, name: "Acme iCIMS", jobs: 30 },
      { ats: "rippling", token: "acme-rip", pod: null, site: null, name: "Acme Rippling", jobs: 25 },
      { ats: "breezy", token: "acme-brz", pod: null, site: null, name: "Acme Breezy", jobs: 20 },
      { ats: "dayforce", token: "acme-df", pod: null, site: "CANDIDATEPORTAL", name: "Acme Dayforce", jobs: 15 },
      { ats: "unsupported_xyz", token: "nope", pod: null, site: null, name: "Nope", jobs: 99 },
    ];
    const postedCompanies: unknown[] = [];
    const postedCandidates: unknown[] = [];
    const db = async (p: string, init: { method?: string; body?: string } = {}) => {
      if (init.method === "POST" && init.body) {
        const rows = JSON.parse(init.body);
        if (p.startsWith("companies")) postedCompanies.push(...rows);
        else if (p.startsWith("company_candidates")) postedCandidates.push(...rows);
      }
      return null;
    };
    const allRows = async () => [];
    const res = await sb.seedBoards({ db, allRows, apply: true, env: { SEED_BOARDS_CAP: "10" }, seed, log: () => {} });
    expect(res.mode).toBe("save");
    expect(res.added).toBe(6);
    expect(res.addedCompanies).toBe(1);
    expect(res.addedCandidates).toBe(5);
    expect(postedCompanies).toHaveLength(1);
    expect(postedCandidates).toHaveLength(5);
    expect(Object.keys(res.by)).not.toContain("unsupported_xyz");
  });
});

describe("Checkpoint 3 Corrections: Persistent Scheduler State & 5-Channel Unification", () => {
  it("persists ETag/backoff state across runs and short-circuits 304 on the next scheduled round", async () => {
    const ds = await importEngine("../../discovery-scheduler.mjs");
    const tmpFile = path.join(os.tmpdir(), `apn-sched-${Date.now()}.json`);
    const now = Date.parse("2026-12-03T12:00:00Z");
    const boards = [
      { ats: "greenhouse", token: "acme", pod: null, site: null, name: "Acme", jobs: 20 },
      { ats: "bamboohr", token: "beta", pod: null, site: null, name: "Beta", jobs: 10 },
    ];
    const members = [
      { id: "m1", autopilot: true, titles: ["Operations Manager"], excludes: ["intern"], include_remote: false, same_country_only: true },
      { id: "m2", autopilot: false, titles: ["Operations Manager"], excludes: [] },
    ];

    const r1 = await ds.runScheduledDiscovery({
      boards,
      members,
      stateMap: ds.loadSchedulerState(tmpFile),
      now,
      fetchBoard: async (b: { token: string }) =>
        b.token === "acme"
          ? { status: 200, etag: "\"v1\"", jobs: [{ id: "1", title: "Operations Manager", location: "Newark, NJ", url: "https://boards.greenhouse.io/acme/jobs/1", posted_at: "2026-12-03T10:00:00Z" }] }
          : { status: 404, error: "http_404", jobs: [] },
    });
    expect(r1.stats.qualifiedListings).toBe(1);
    expect(r1.perMember.get("m2").skipped).toBe(true);
    expect(ds.saveSchedulerState(tmpFile, r1.stateMap, now)).toBe(true);

    // Reload persisted state 7 hours later: acme sends If-None-Match "v1" and gets 304; beta is still in backoff
    const reloaded = ds.loadSchedulerState(tmpFile);
    const seenHeaders: Record<string, string> = {};
    const r2 = await ds.runScheduledDiscovery({
      boards,
      members,
      stateMap: reloaded,
      now: now + 7 * 3_600_000,
      fetchBoard: async (b: { token: string }, { headers }: { headers: Record<string, string> }) => {
        seenHeaders[b.token] = headers["If-None-Match"] ?? "";
        return { notModified: true, status: 304, jobs: [] };
      },
    });
    expect(seenHeaders["acme"]).toBe("\"v1\"");
    expect(r2.stats.notModified).toBe(1);
    fs.rmSync(tmpFile, { force: true });
  });

  it("unifies and deduplicates opportunities across all 5 discovery channels", async () => {
    const ds = await importEngine("../../discovery-scheduler.mjs");
    const unified = ds.unifyDiscoverySources({
      atsCatalog: [{ company: "Acme Corp", title: "Account Manager", location: "Edison, NJ", url: "https://boards.greenhouse.io/acme/jobs/10", posted_at: "2026-12-03T11:00:00Z" }],
      freehire: [
        { company: "Acme Corp", title: "Account Manager", location: "Edison, NJ", url: "https://boards.greenhouse.io/acme/jobs/10", posted_at: "2026-12-03T11:00:00Z" },
        { company: "Beacon Health", title: "Operations Analyst", location: "Princeton, NJ", url: "https://jobs.lever.co/beacon/22", posted_at: "2026-12-03T10:00:00Z" },
      ],
      employerDirect: [{ company: "Cedar Logistics", title: "Branch Manager", location: "Trenton, NJ", url: "https://cedar.com/careers/99", posted_at: "2026-12-03T09:00:00Z" }],
      externalFeeds: [{ company: "Delta Retail", title: "Store Manager", location: "Cherry Hill, NJ", url: "https://delta.com/jobs/5" }],
      coldCatalog: [{ name: "Echo Manufacturing", careers_url: "https://echo.example.com/careers" }],
    });
    expect(unified.duplicatesDropped).toBe(1);
    expect(unified.totalUnique).toBe(5);
    expect(unified.byChannel).toEqual({
      ats_catalog: 1,
      employer_direct: 1,
      freehire: 1,
      external_feeds: 1,
      cold_catalog: 1,
    });
    expect(unified.items[0].routeResolved).toBe(true);
    expect(unified.items[0].formVerified).toBe(false);
  });
});

describe("Checkpoint 3 Corrections: ZipRecruiter External Auth Wiring", () => {
  it("forwards per-member readExternalAuth through makeExternalAuthReader and zipSearchForMembers", async () => {
    process.env["FEEDS_IMPORT_ONLY"] = "1";
    const feeds = await importEngine("../../feeds.mjs");
    const mockFetch = vi.fn(async (_url: string, init: { headers: Record<string, string> }) => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, token: `tok_${init.headers["x-act-as"] ?? "owner"}`, scopes: ["mcp:search"] }),
    }));
    const seenTokens: string[] = [];
    const res = await feeds.zipSearchForMembers({
      members: [
        { id: "m1", autopilot: true, sources: ["ziprecruiter"], titles: ["Operations Manager"], where: "Newark, NJ", config: {} },
        { id: "m2", autopilot: false, sources: ["ziprecruiter"], titles: ["Operations Manager"], where: "Newark, NJ", config: {} },
      ],
      env: { ZIPRECRUITER: "on" },
      pauseMs: 0,
      ioFor: (id: string) => ({
        read: async () => [],
        write: async () => {},
        stoppedThisRun: async () => null,
        noteStopped: async () => {},
        readExternalAuth: feeds.makeExternalAuthReader({ panelUrl: "https://applynow.lol", engineKey: "k_test", actAs: id, fetchImpl: mockFetch }),
        search: async (opts: { bearerToken?: string }) => {
          if (opts.bearerToken) seenTokens.push(opts.bearerToken);
          return { outcome: "answered", http_status: 200, calls: 1, postings: 0, hits: [], tools: [] };
        },
      }),
    });
    expect(res.membersEligible).toBe(1);
    expect(seenTokens).toEqual(["tok_m1"]);
  });
});

describe("Checkpoint 3 Corrections: OAuth Callback Persistence & Error Handling", () => {
  it("includes external_account_connections in OWN_TABLES so forUser stamps user_id", () => {
    expect(OWN_TABLES.has("external_account_connections")).toBe(true);
    let stamped: Record<string, unknown> | null = null;
    const fakeAdmin = {
      from: () => ({
        upsert: (row: Record<string, unknown>) => { stamped = row; return Promise.resolve({ error: null }); },
      }),
    };
    const scoped = forUser(fakeAdmin, "11111111-1111-4111-8111-111111111111");
    scoped.from("external_account_connections").upsert({ provider: "ziprecruiter" }, { onConflict: "user_id,provider" });
    expect(stamped?.["user_id"]).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("never reports connected when the database upsert returns an error", async () => {
    const cookie = encodeURIComponent(JSON.stringify({ state: "st_1", verifier: "ver_1" }));
    const req = new Request("https://applynow.lol/api/public/accounts/callback?code=c1&state=st_1", {
      headers: { cookie: `apn_ext_oauth=${cookie}` },
    });
    const res = await handleOAuthCallback(req, {
      verifyOAuthState: async () => ({ userId: "11111111-1111-4111-8111-111111111111", provider: "ziprecruiter" }),
      exchangeOAuthCode: async () => ({ ok: true, access_token: "acc_1", scope: "mcp:search" }),
      seal: async (v) => `sealed:${v}`,
      resolveUser: async () => ({
        who: "11111111-1111-4111-8111-111111111111",
        db: {
          from: () => ({
            upsert: async () => ({ data: null, error: { code: "23502", message: "null value in column user_id" } }),
          }),
        },
      }),
    });
    const loc = res.headers.get("Location") ?? "";
    expect(res.status).toBe(302);
    expect(loc).toContain("ext=failed");
    expect(loc).not.toContain("ext=connected");
  });
});