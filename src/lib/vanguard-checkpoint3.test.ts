import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import { getMemberExternalBearerToken } from "@/lib/external-accounts.server";
import { seal } from "@/lib/sealed";

const importEngine = (rel: string): Promise<any> => import(/* @vite-ignore */ rel);

describe("Checkpoint 3: Expanded MIT ATS Catalog & New Authorized Readers", () => {
  it("loads 115,000+ deduplicated employer boards across 24 ATS platforms", async () => {
    const { loadSeed, ALL_SUPPORTED, boardUrl } = await importEngine("../../seedboards.mjs");
    const list = loadSeed();
    expect(list.length).toBeGreaterThanOrEqual(110_000);
    const byAts = new Map<string, number>();
    for (const b of list) {
      byAts.set(b.ats, (byAts.get(b.ats) ?? 0) + 1);
      expect(ALL_SUPPORTED).toContain(b.ats);
    }
    for (const req of ["bamboohr", "paylocity", "icims", "adp", "ukg", "dayforce", "taleo", "avature", "cornerstone", "rippling", "breezy", "personio"]) {
      expect(byAts.get(req) ?? 0).toBeGreaterThan(100);
    }
    expect(boardUrl({ ats: "icims", token: "acme", pod: "careers-acme.icims.com", site: null })).toBe("https://careers-acme.icims.com/jobs/search");
    expect(boardUrl({ ats: "dayforce", token: "acme", pod: null, site: "CANDIDATEPORTAL" })).toBe("https://jobs.dayforcehcm.com/acme/CANDIDATEPORTAL");
    expect(fs.readFileSync("data/seedboards-NOTICE.txt", "utf8")).toContain("kalil0321/ats-scrapers");
  });

  it("parses public feeds and URLs for iCIMS, ADP, UKG, Dayforce, Taleo, Avature, BrassRing, Cornerstone", async () => {
    process.env["BOARDS_IMPORT_ONLY"] = "1";
    const {
      boardOf,
      pathBoardOf,
      readIcims,
      readAdp,
      readUkg,
      readDayforce,
      readTaleo,
      readAvature,
      readBrassRing,
      readCornerstone,
    } = await importEngine("../../boards.mjs");
    expect(boardOf("careers-acme.icims.com")?.ats).toBe("icims");
    expect(boardOf("acme.avature.net")?.ats).toBe("avature");
    expect(boardOf("acme.csod.com")?.ats).toBe("cornerstone");
    expect(pathBoardOf("https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=11111111-2222-3333-4444-555555555555&ccId=19000101_000001")?.ats).toBe("adp");
    expect(pathBoardOf("https://recruiting.ultipro.com/ACME100/JobBoard/11111111-2222-3333-4444-555555555555")?.ats).toBe("ukg");
    expect(pathBoardOf("https://jobs.dayforcehcm.com/en-US/acme/CANDIDATEPORTAL")?.ats).toBe("dayforce");
    expect(pathBoardOf("https://sjobs.brassring.com/TGnewUI/Search/Home/Home?partnerid=25000&siteid=5000")?.ats).toBe("brassring");

    expect(readIcims('<a href="/jobs/1234/software-engineer/job">Software Engineer</a>', "careers-acme.icims.com")).toHaveLength(1);
    expect(readAdp({ jobRequisitions: [{ clientRequisitionID: "R1", requisitionTitle: "Backend Engineer", requisitionLocations: [{ address: { cityName: "Austin", countrySubdivisionLevel1: { codeValue: "TX" }, countryCode: "US" } }] }] }, "cid1", "cc1")).toHaveLength(1);
    expect(readUkg({ opportunities: [{ Id: "U1", Title: "Data Engineer", Locations: [{ Address: { City: "Denver", State: { Code: "CO" }, Country: { Code: "US" } } }] }] }, "recruiting.ultipro.com/ACME", "B1")).toHaveLength(1);
    expect(readDayforce({ Data: [{ JobPostingId: 9, JobTitle: "Operations Manager", Location: "Chicago, IL", IsRemote: false }] }, "acme/CANDIDATEPORTAL")).toHaveLength(1);
    expect(readTaleo({ requisitionList: [{ contestNo: "T1", column: ["Product Manager", "Boston, MA"] }] }, "acme.taleo.net")).toHaveLength(1);
    expect(readAvature('<a href="/careers/JobDetail/Software-Engineer/42">Software Engineer</a>', "acme.avature.net")).toHaveLength(1);
    expect(readBrassRing({ Jobs: { Job: [{ Link: "https://sjobs.brassring.com/job/1", Questions: [{ QuestionName: "jobtitle", Value: "QA Engineer" }, { QuestionName: "location", Value: "Remote" }] }] } })).toHaveLength(1);
    expect(readCornerstone({ Data: { Requisitions: [{ RequisitionId: "C1", Title: "Systems Engineer", Locations: [{ City: "Seattle", State: "WA", Country: "US" }] }] } }, "acme.csod.com")).toHaveLength(1);
  });
});

describe("Checkpoint 3: FreeHire Public Search Adapter & 30-Member Shared Cache", () => {
  it("keeps employer-direct ATS listings, excludes restricted job boards, and shares queries across 30 members", async () => {
    const { normalizeFreehireJob, filterFreehireListing, runSharedFreehireDiscovery } = await importEngine("../../freehire.mjs");
    const calls: string[] = [];
    const mockFetch = vi.fn(async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify({
        meta: { total: 3 },
        data: [
          { public_slug: "s1", source: "greenhouse", title: "Software Engineer", company: "Acme", location: "Austin, TX, US", countries: ["us"], work_mode: "remote", posted_at: new Date().toISOString(), apply_url: "https://boards.greenhouse.io/acme/jobs/1" },
          { public_slug: "s2", source: "linkedin", title: "Software Engineer", company: "BoardOnly", location: "Austin, TX, US", countries: ["us"], posted_at: new Date().toISOString(), apply_url: "https://www.linkedin.com/jobs/view/1" },
          { public_slug: "s3", source: "adp", title: "Senior Software Engineer", company: "Beta Corp", location: "New York, NY, US", countries: ["us"], posted_at: new Date().toISOString(), apply_url: "https://workforcenow.adp.com/job/2" },
        ],
      }), { status: 200, headers: { "x-ratelimit-remaining": "295" } });
    });

    const members = Array.from({ length: 30 }, (_, i) => ({
      id: `m-${i}`,
      autopilot: i < 28,
      titles: ["Software Engineer"],
      excludes: [],
      same_country_only: true,
    }));

    const res = await runSharedFreehireDiscovery({ members, fetchImpl: mockFetch as unknown as typeof fetch });
    expect(res.networkCalls).toBe(1);
    expect(res.cacheHits).toBe(27);
    expect(res.perMember.get("m-0")?.items).toHaveLength(2);
    expect(res.perMember.get("m-0")?.filteredBy.restricted_board).toBe(1);
    expect(res.perMember.get("m-29")?.skipped).toBe(true);

    const norm = normalizeFreehireJob({ source: "icims", title: "DevOps Engineer", company: "Gamma", location: "Remote", countries: ["us"] });
    expect(filterFreehireListing(norm, { titles: ["DevOps Engineer"] }).keep).toBe(true);
  });
});

describe("Checkpoint 3: Discovery Scheduler Performance & 30-Member Fan-Out", () => {
  it("enforces bounded concurrency, ETag 304 short-circuit, inactive backoff, and single-fetch 30-member fan-out", async () => {
    const { runScheduledDiscovery, recordBoardOutcome, selectDueBoards } = await importEngine("../../discovery-scheduler.mjs");
    const boards = [
      { ats: "greenhouse", token: "acme", pod: null, site: null, name: "Acme", jobs: 25 },
      { ats: "bamboohr", token: "deadco", pod: null, site: null, name: "DeadCo", jobs: 1 },
      { ats: "lever", token: "cachedco", pod: null, site: null, name: "CachedCo", jobs: 10 },
    ];
    const stateMap = new Map();
    stateMap.set("lever|cachedco|", { etag: '"v1"', lastCheckedAt: Date.now() - 10 * 3_600_000, tier: "warm", inactive: false });

    let inflight = 0;
    let maxInflight = 0;
    const fetchBoard = vi.fn(async (board: { token: string }, { headers }: { headers: Record<string, string> }) => {
      inflight++;
      maxInflight = Math.max(maxInflight, inflight);
      await new Promise((r) => setTimeout(r, 5));
      inflight--;
      if (board.token === "deadco") return { status: 404, error: "not_found", jobs: [] };
      if (board.token === "cachedco" && headers["If-None-Match"] === '"v1"') return { notModified: true, status: 304, jobs: [] };
      return {
        status: 200,
        etag: '"v2"',
        jobs: [
          { id: "j1", title: "Software Engineer", url: "https://boards.greenhouse.io/acme/jobs/1", location: "Austin, TX", remote: true, country: "US", posted_at: new Date().toISOString() },
        ],
      };
    });

    const members = Array.from({ length: 30 }, (_, i) => ({
      id: `u-${i}`,
      autopilot: i < 25,
      titles: ["Software Engineer"],
      excludes: [],
    }));

    const run = await runScheduledDiscovery({ boards, members, stateMap, fetchBoard, maxConcurrency: 2 });
    expect(maxInflight).toBeLessThanOrEqual(2);
    expect(run.stats.fetched).toBe(3);
    expect(run.stats.notModified).toBe(1);
    expect(run.stats.inactiveDetected).toBe(1);
    expect(run.stats.uniqueListings).toBe(1);
    expect(run.stats.qualifiedListings).toBe(25);
    expect(run.stats.routeResolvedListings).toBe(25);
    expect(stateMap.get("bamboohr|deadco|").inactive).toBe(true);

    // Dead board is excluded from immediate re-selection
    const nextDue = selectDueBoards(boards, stateMap, { now: Date.now() + 1000 });
    expect(nextDue.some((d: any) => d.board.token === "deadco")).toBe(false);

    const nextOutcome = recordBoardOutcome(null, { status: 410, error: "gone" });
    expect(nextOutcome.inactive).toBe(true);
  });
});

describe("Checkpoint 3: assessrun.mjs Wired to runMultiPageSteps + Question Zero + Reuse", () => {
  it("executes multi-page questionnaire via runMultiPageSteps, enforces STOP, submits once via beginSubmit, and resumes job", async () => {
    const { runLane } = await importEngine("../../assessrun.mjs");
    let step = 0;
    const pages = [
      {
        url: "https://portal.example.com/q/step1",
        text: "Screening questionnaire step 1",
        fields: [{ key: "#f1", tag: "input", type: "text", label: "Years of experience with TypeScript", required: true, options: [], value: "" }],
        btn: "Next",
      },
      {
        url: "https://portal.example.com/q/step2",
        text: "Screening questionnaire step 2",
        fields: [{ key: "#f2", tag: "input", type: "email", label: "Email address", required: true, options: [], value: "" }],
        btn: "Submit",
      },
    ];
    let submitted = false;
    // The lane reads every frame (assesswidgets.mjs): this page has one, its main frame, which reads and types as the
    // page does; what is typed is kept so the read-back sees it.
    const typed: Record<string, string> = {};
    const mockPage: any = {
      addInitScript: vi.fn(async () => {}),
      goto: vi.fn(async () => ({ status: () => 200 })),
      waitForTimeout: vi.fn(async () => {}),
      waitForLoadState: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
      mainFrame: vi.fn(() => ({})),
      keyboard: {},
      $: vi.fn(async () => null),
      on: vi.fn(() => {}),
      evaluate: vi.fn(async (fn: unknown) => {
        const src = String(fn);
        const cur = pages[step]!;
        if (src.includes("innerText?.slice(0, 8000)")) return submitted ? "Thank you! Your response has been submitted." : cur.text;
        if (src.includes("querySelectorAll")) {
          return { url: cur.url, text: cur.text, fields: cur.fields, hasCaptcha: false, hasPassword: false, askedCamera: false };
        }
        return { ok: true };
      }),
      locator: vi.fn((sel: string) => {
        const item: any = {
          fill: vi.fn(async (v: string) => { typed[sel] = v; }),
          evaluate: vi.fn(async () => (sel in typed ? typed[sel] : false)),
          selectOption: vi.fn(async () => {}),
          count: vi.fn(async () => (sel.includes("button") ? 1 : 0)),
          isVisible: vi.fn(async () => true),
          innerText: vi.fn(async () => pages[step]!.btn),
          getAttribute: vi.fn(async () => ""),
          click: vi.fn(async () => {
            if (step === 0) step = 1;
            else submitted = true;
          }),
        };
        const loc: any = { ...item, first: () => item, nth: () => item, filter: () => loc };
        return loc;
      }),
    };
    // A page with no human check on it: the check's own reading of the frame finds none.
    const frame = { url: () => pages[step]!.url, evaluate: (fn: unknown) => (/captcha|turnstile|hcaptcha/i.test(String(fn)) ? Promise.resolve(null) : mockPage.evaluate(fn)), locator: (sel: string) => mockPage.locator(sel) };
    mockPage.frames = vi.fn(() => [frame]);
    mockPage.url = vi.fn(() => pages[step]!.url);
    mockPage.mainFrame = vi.fn(() => frame);
    const mockContext: any = {
      addInitScript: vi.fn(async () => {}),
      pages: vi.fn(() => []),
      on: vi.fn(() => {}),
      route: vi.fn(async () => {}),
      unroute: vi.fn(async () => {}),
      newPage: vi.fn(async () => mockPage),
    };
    let resumed = false;
    let completed = false;
    const db = {
      autopilot: vi.fn(async () => true),
      openAssessments: vi.fn(async () => [
        { id: "a1", job_id: "j1", provider_key: "generic", test_kind: "screening_questionnaire", link: "https://portal.example.com/q/step1", status: "invited" },
      ]),
      completedAssessments: vi.fn(async () => []),
      questionZeroAnswers: vi.fn(async () => [{ question_key: "years of experience with typescript", answer: "6" }]),
      taskJob: vi.fn(async () => ({ id: "task-1", status: "queued" })),
      claim: vi.fn(async () => true),
      release: vi.fn(async () => {}),
      beginSubmit: vi.fn(async () => "go"),
      finishJob: vi.fn(async () => {}),
      complete: vi.fn(async () => { completed = true; return true; }),
      handOff: vi.fn(async () => {}),
      resume: vi.fn(async () => { resumed = true; return true; }),
    };

    const res = await runLane({
      db,
      context: mockContext,
      mode: "on",
      profile: { email: "candidate@example.com", full_name: "Alex Taylor" },
    });

    expect(res.multiPage).toBe(1);
    expect(res.sent).toBe(1);
    expect(res.confirmed).toBe(1);
    expect(res.resumed).toBe(1);
    expect(completed).toBe(true);
    expect(resumed).toBe(true);
    expect(db.beginSubmit).toHaveBeenCalledTimes(1);
  });
});

describe("Checkpoint 3: Connected-Account Credentials Reach Discovery Safely", () => {
  it("passes unsealed member bearer token to ZipRecruiter MCP while keeping 403 refusal honest", async () => {
    process.env["FEEDS_IMPORT_ONLY"] = "1";
    const { runSearch: runZipSearch } = await importEngine("../../zipmcp.mjs");
    const { zipSearch } = await importEngine("../../feeds.mjs");
    const seenHeaders: Record<string, string>[] = [];
    const mockFetch = vi.fn(async (_url: string, init?: RequestInit) => {
      seenHeaders.push((init?.headers ?? {}) as Record<string, string>);
      return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 });
    });

    const res = await runZipSearch({
      titles: ["Software Engineer"],
      where: "Austin, TX",
      bearerToken: "zp_test_token_123",
      fetchImpl: mockFetch as unknown as typeof fetch,
      pause: async () => {},
    });
    expect(res.auth_mode).toBe("member_oauth");
    expect(res.outcome).toBe("refused");
    expect(res.http_status).toBe(403);
    expect(seenHeaders[0]?.["Authorization"]).toBe("Bearer zp_test_token_123");

    // Verify feeds.zipSearch forwards io.readExternalAuth token
    let forwardedToken: string | null = null;
    const tally = new Proxy<Record<string, unknown>>({ boards: 0 }, {
      get(target, prop: string) {
        if (!(prop in target)) target[prop] = [];
        return target[prop];
      },
    });
    await zipSearch({
      titles: ["Software Engineer"],
      excludes: [],
      where: "Austin, TX",
      tally,
      sources: ["ziprecruiter"],
      env: { ZIPRECRUITER: "on" },
      io: {
        read: async () => [],
        write: async () => {},
        stoppedThisRun: async () => null,
        noteStopped: async () => {},
        readExternalAuth: async () => ({ ok: true, token: "zp_member_tok" }),
        search: async (opts: { bearerToken?: string }) => {
          forwardedToken = opts.bearerToken ?? null;
          return { outcome: "refused", http_status: 403, calls: 1, postings: 0, hits: [], ms: 10, said: "HTTP 403" };
        },
      },
    });
    expect(forwardedToken).toBe("zp_member_tok");
  });

  it("enforces START/STOP and search_enabled before unsealing bearer token in server helper", async () => {
    const sealedTok = await seal("secret_oauth_token", "external_account_connections.access_token");
    const makeDb = (row: Record<string, unknown>) => ({
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: row }),
            }),
          }),
        }),
      }),
    });
    const stopped = await getMemberExternalBearerToken("u1", "ziprecruiter", {
      autopilotOn: false,
      dbOverride: makeDb({ status: "connected", access_token: sealedTok, search_enabled: true, respect_autopilot: true, scopes: ["mcp:search"] }),
    });
    expect(stopped.ok).toBe(false);
    expect(stopped.reason).toBe("autopilot_stopped");

    const allowed = await getMemberExternalBearerToken("u1", "ziprecruiter", {
      autopilotOn: true,
      dbOverride: makeDb({ status: "connected", access_token: sealedTok, search_enabled: true, respect_autopilot: true, scopes: ["mcp:search"] }),
    });
    expect(allowed.ok).toBe(true);
    expect(allowed.token).toBe("secret_oauth_token");
  });
});