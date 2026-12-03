import { describe, it, expect } from "vitest";

const importEngine = (rel: string): Promise<any> => import(/* @vite-ignore */ rel);

describe("Vanguard Checkpoint 1: per-member ZipRecruiter search & board coverage", () => {
  const NOW = Date.parse("2026-12-03T18:00:00Z");

  it("preserves full listing metadata in zipmcp.jobsIn and filters by eligibility, geo, employment, salary, freshness, and duplicates", async () => {
    const zip = await importEngine("../../zipmcp.mjs");
    const payload = {
      structuredContent: {
        jobs: [
          {
            id: "zr-101",
            title: "Operations Manager",
            company: { name: "Acme Logistics" },
            location: { city: "Austin", state: "TX", country: "US" },
            workplace_type: "on-site",
            employment_type: "Full-time",
            salary_min: 85000,
            salary_max: 110000,
            salary_range: "$85,000 - $110,000 / year",
            description: "<b>Lead regional operations</b> across distribution centers.",
            posted_at: "2026-12-01T12:00:00Z",
            url: "https://www.ziprecruiter.com/jobs/acme/101",
            apply_url: "https://boards.greenhouse.io/acmelogistics/jobs/101",
          },
          {
            id: "zr-101", // duplicate id
            title: "Operations Manager",
            company: "Acme Logistics",
            location: "Austin, TX",
          },
          {
            id: "zr-102",
            title: "Operations Manager",
            company: "Commission Only Staffing",
            location: "Austin, TX",
            description: "100% commission unlimited earning potential!",
            posted_at: "2026-12-02T12:00:00Z",
          },
          {
            id: "zr-103",
            title: "Part-Time Operations Manager",
            company: "Beta Supply",
            location: "Austin, TX",
            employment_type: "Part-time",
            salary_min: 40000,
            salary_max: 50000,
            posted_at: "2026-12-02T12:00:00Z",
          },
          {
            id: "zr-104",
            title: "Operations Manager",
            company: "Old Co",
            location: "Austin, TX",
            posted_at: "2026-10-01T12:00:00Z", // stale (>30d)
          },
          {
            id: "zr-105",
            title: "Operations Manager",
            company: "North Co",
            location: "Toronto, Canada",
            posted_at: "2026-12-02T12:00:00Z",
          },
        ],
      },
    };

    const parsed = zip.jobsIn(payload);
    expect(parsed).toHaveLength(5); // duplicate zr-101 deduped in jobsIn
    expect(parsed[0]).toMatchObject({
      id: "zr-101",
      title: "Operations Manager",
      company: "Acme Logistics",
      location: "Austin, TX, US",
      remote: false,
      employment_type: "Full-time",
      salary_min: 85000,
      salary_max: 110000,
      salary_text: "$85,000 - $110,000 / year",
      description: "Lead regional operations across distribution centers.",
      url: "https://www.ziprecruiter.com/jobs/acme/101",
      apply_url: "https://boards.greenhouse.io/acmelogistics/jobs/101",
    });

    const prefs = {
      state: "TX",
      same_state_only: true,
      same_country_only: true,
      employment_types: ["full_time"],
      employment_unknown: false,
      salary_floor: 75000,
      no_go_patterns: ["100% commission"],
      exclude_companies: ["blocked corp"],
    };
    const seen = new Set<string>();
    const verdicts = parsed.map((h: any) => zip.filterZipListing(h, prefs, { now: NOW, seenKeys: seen }));
    expect(verdicts.map((v: any) => [v.keep, v.reason])).toEqual([
      [true, null],
      [false, "no_go"],
      [false, "employment_type"],
      [false, "stale"],
      [false, "country"],
    ]);
    // Re-checking the kept listing catches duplicate prevention
    expect(zip.filterZipListing(parsed[0], prefs, { now: NOW, seenKeys: seen })).toMatchObject({
      keep: false,
      reason: "duplicate",
    });
  });

  it("runs independent ZipRecruiter searches for 30 synthetic members with strict isolation, filtering, and bounded resources", async () => {
    process.env["FEEDS_IMPORT_ONLY"] = "1";
    const feeds = await importEngine("../../feeds.mjs");

    const states = ["TX", "CA", "NY", "FL", "IL", "WA", "CO", "GA", "NC", "OH"];
    const roles = [
      "Warehouse Supervisor",
      "Customer Success Manager",
      "Account Executive",
      "Data Analyst",
      "Project Coordinator",
      "Operations Manager",
    ];

    // Build 30 synthetic members with distinct preferences, locations, salaries, and toggles
    const members = Array.from({ length: 30 }, (_, idx) => {
      const n = idx + 1;
      const role = roles[idx % roles.length]!;
      const st = states[idx % states.length]!;
      const remoteOnly = idx % 5 === 0;
      const salaryFloor = 60000 + (idx % 6) * 10000;
      const enabled = n !== 29; // member 29 has ziprecruiter unchecked
      const autopilot = n !== 30; // member 30 has autopilot off
      return {
        id: `member-${String(n).padStart(2, "0")}`,
        autopilot,
        sources: enabled ? ["greenhouse", "ziprecruiter"] : ["greenhouse"],
        titles: [role],
        exclude_titles: ["intern", "director"],
        where: remoteOnly ? "Remote" : `City${n}, ${st}`,
        config: {
          state: st,
          radius_miles: 25 + (idx % 3) * 15,
          remote_only: remoteOnly,
          include_remote: true,
          same_state_only: !remoteOnly,
          same_country_only: true,
          employment_types: idx % 2 === 0 ? ["full_time"] : ["full_time", "contract"],
          employment_unknown: true,
          salary_floor: salaryFloor,
          exclude_companies: [`ExcludedCo${n}`],
          no_go_patterns: ["100% commission"],
        },
        existingKeys: new Set([`id:existing-${n}`]),
      };
    });

    const logsByMember = new Map<string, any[]>();
    const queriesByMember = new Map<string, any>();

    const summary = await feeds.zipSearchForMembers({
      members,
      env: { ZIPRECRUITER: "on" },
      maxMembers: 30,
      perMemberMaxCalls: 4,
      pauseMs: 0,
      ioFor: (id: string) => {
        const m = members.find((x) => x.id === id)!;
        const num = Number(id.split("-")[1]);
        const st = m.config.state;
        const role = m.titles[0]!;
        return {
          read: async () => logsByMember.get(id) ?? [],
          write: async (row: any) => {
            const arr = logsByMember.get(id) ?? [];
            arr.push({ ...row, at: new Date(NOW).toISOString() });
            logsByMember.set(id, arr);
          },
          stoppedThisRun: async () => null,
          noteStopped: async () => {},
          search: async (opts: any) => {
            queriesByMember.set(id, opts);
            return {
              outcome: "answered",
              http_status: 200,
              calls: 2,
              postings: 5,
              ms: 15,
              tool: "search_jobs",
              tools: ["search_jobs"],
              hits: [
                // 1. Valid listing matching this member only
                {
                  id: `job-${num}-ok`,
                  title: role,
                  company: `Employer${num} LLC`,
                  location: m.config.remote_only ? "Remote, US" : `City${num}, ${st}`,
                  remote: m.config.remote_only,
                  employment_type: "Full-time",
                  salary_min: m.config.salary_floor + 5000,
                  salary_max: m.config.salary_floor + 20000,
                  salary_text: `$${m.config.salary_floor + 5000} - $${m.config.salary_floor + 20000}`,
                  description: `Great ${role} role for member ${num}.`,
                  posted: "2026-12-02T12:00:00Z",
                  url: `https://www.ziprecruiter.com/jobs/employer${num}/1`,
                  apply_url: `https://boards.greenhouse.io/employer${num}/jobs/1`,
                },
                // 2. Duplicate of member's existing posting
                {
                  id: `existing-${num}`,
                  title: role,
                  company: `DupCo${num}`,
                  location: `City${num}, ${st}`,
                  posted: "2026-12-02T12:00:00Z",
                },
                // 3. Below salary floor
                {
                  id: `job-${num}-lowpay`,
                  title: role,
                  company: `LowPay${num}`,
                  location: m.config.remote_only ? "Remote" : `City${num}, ${st}`,
                  remote: m.config.remote_only,
                  salary_min: 30000,
                  salary_max: 40000,
                  posted: "2026-12-02T12:00:00Z",
                },
                // 4. Excluded company for this member
                {
                  id: `job-${num}-excomp`,
                  title: role,
                  company: `ExcludedCo${num}`,
                  location: m.config.remote_only ? "Remote" : `City${num}, ${st}`,
                  remote: m.config.remote_only,
                  posted: "2026-12-02T12:00:00Z",
                },
                // 5. Wrong state (or non-remote when remote_only)
                {
                  id: `job-${num}-wronggeo`,
                  title: role,
                  company: `FarAway${num}`,
                  location: st === "AK" ? "Anchorage, HI" : "Anchorage, AK",
                  remote: false,
                  posted: "2026-12-02T12:00:00Z",
                },
              ],
            };
          },
        };
      },
    });

    // 28 active members with ziprecruiter on; 2 skipped (member-29 source off, member-30 autopilot off)
    expect(summary.membersEligible).toBe(28);
    expect(summary.membersSearched).toBe(28);
    expect(summary.membersSkipped).toBe(2);
    expect(summary.membersStoodAside).toBe(0);
    expect(summary.totalCalls).toBe(56); // 28 * 2 calls
    expect(summary.totalPostingsRead).toBe(140); // 28 * 5 postings
    expect(summary.totalKept).toBe(28); // exactly 1 valid listing per active member
    expect(summary.ms).toBeLessThan(2000);

    // Strict member isolation & full listing preservation check
    for (let n = 1; n <= 28; n++) {
      const id = `member-${String(n).padStart(2, "0")}`;
      const entry = summary.perMember[id];
      expect(entry.kept).toBe(1);
      expect(entry.hits[0].name).toBe(`Employer${n} LLC`);
      expect(entry.hits[0].link).toBe(`https://boards.greenhouse.io/employer${n}`);
      expect(entry.hits[0].listing.id).toBe(`job-${n}-ok`);
      expect(entry.hits[0].listing.salary_min).toBeGreaterThanOrEqual(60000);
      expect(logsByMember.get(id)).toHaveLength(1);
      expect(queriesByMember.get(id).where).toBe(members[n - 1]!.where);
    }
    expect(summary.perMember["member-29"]).toBeUndefined();
    expect(summary.perMember["member-30"]).toBeUndefined();
    expect(logsByMember.has("member-29")).toBe(false);
    expect(logsByMember.has("member-30")).toBe(false);
  });

  it("halts all remaining members cleanly when ZipRecruiter returns HTTP 403 on member 1", async () => {
    process.env["FEEDS_IMPORT_ONLY"] = "1";
    const feeds = await importEngine("../../feeds.mjs");

    const members = Array.from({ length: 30 }, (_, idx) => ({
      id: `m-${idx + 1}`,
      autopilot: true,
      sources: ["ziprecruiter"],
      titles: ["Operations Manager"],
      exclude_titles: [],
      where: "Austin, TX",
      config: {},
    }));

    let networkCalls = 0;
    const logs = new Map<string, any[]>();
    const res = await feeds.zipSearchForMembers({
      members,
      env: { ZIPRECRUITER: "on" },
      pauseMs: 0,
      ioFor: (id: string) => ({
        read: async () => logs.get(id) ?? [],
        write: async (row: any) => {
          const arr = logs.get(id) ?? [];
          arr.push(row);
          logs.set(id, arr);
        },
        stoppedThisRun: async () => null,
        noteStopped: async () => {},
        search: async () => {
          networkCalls++;
          return {
            outcome: "refused",
            http_status: 403,
            calls: 1,
            postings: 0,
            hits: [],
            ms: 20,
            tool: null,
            tools: [],
            said: 'HTTP 403 from cloudflare: {"error":"Forbidden"}',
          };
        },
      }),
    });

    expect(networkCalls).toBe(1); // NEVER hammered after 403
    expect(res.membersSearched).toBe(1);
    expect(res.membersStoodAside).toBe(29);
    expect(logs.get("m-1")?.[0]?.outcome).toBe("refused");
    expect(logs.get("m-2")?.[0]?.outcome).toBe("not_asked_refused");
    expect(logs.get("m-30")?.[0]?.outcome).toBe("not_asked_refused");
  });

  it("measures per-member and per-board coverage in boardreport.memberBoardSummary", async () => {
    process.env["BOARDREPORT_IMPORT_ONLY"] = "1";
    const rp = await importEngine("../../boardreport.mjs");
    const summary = rp.memberBoardSummary(
      [
        {
          memberKey: "m1",
          jobs: [
            { id: "j1", url: "https://www.ziprecruiter.com/jobs/a/1", apply_url: "https://boards.greenhouse.io/a/jobs/1", ats: "ziprecruiter", status: "applied", applied_at: "2026-12-01T00:00:00Z" },
            { id: "j2", url: "https://www.indeed.com/viewjob?jk=2", ats: "indeed", status: "needs_help", help_reason: "apply_yourself" },
          ],
          routes: [
            { job_id: "j1", route: "direct", via: "apply_url" },
            { job_id: "j2", route: "handoff", opened_at: "2026-12-02T00:00:00Z" },
          ],
          searchLog: [{ at: "2026-12-03T12:00:00Z", outcome: "refused" }],
        },
        {
          memberKey: "m2",
          jobs: [
            { id: "j3", url: "https://www.linkedin.com/jobs/view/3", ats: "linkedin", status: "queued" },
            { id: "j4", url: "https://www.monster.com/job-openings/4", ats: "monster", status: "applied", applied_at: "2026-12-02T00:00:00Z", last_error: "Applied by the person in their own browser." },
          ],
          routes: [{ job_id: "j4", route: "handoff", opened_at: "2026-12-02T00:00:00Z" }],
          searchLog: [],
        },
      ],
      NOW,
    );

    expect(summary.members).toBe(2);
    expect(summary.byBoard.ziprecruiter).toMatchObject({ found: 1, direct: 1, appliedDirect: 1, handoff: 0, unresolved: 0 });
    expect(summary.byBoard.indeed).toMatchObject({ found: 1, direct: 0, handoff: 1, unresolved: 0 });
    expect(summary.byBoard.linkedin).toMatchObject({ found: 1, direct: 0, handoff: 0, unresolved: 1 });
    expect(summary.byBoard.monster).toMatchObject({ found: 1, handoff: 1, appliedByPerson: 1, sentOnBoard: 0 });
    expect(summary.perMember[0]?.search.last?.outcome).toBe("refused");
  });
});