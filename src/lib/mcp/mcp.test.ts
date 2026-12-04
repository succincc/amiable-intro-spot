/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  authenticateMcpRequest,
  extractBearerToken,
  McpRateLimiter,
  sanitizeMcpText,
} from "@/lib/mcp/auth.server";
import { createApplyNowMcpServer, handleMcpHttpRequest } from "@/lib/mcp/server.server";

type MemberFixture = {
  userId: string;
  token: string;
  active: boolean;
  isAdmin: boolean;
  expired?: boolean;
  rpcThrows?: boolean;
  jobs: any[];
  evidence: any[];
  assessments: any[];
  notices: any[];
  bookings: any[];
  emails: any[];
  emailSync: any[];
};

const VALID_JWT = (tag: string) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(tag).toString("base64url")}.sig_${tag}`;

/**
 * Minimal RLS-enforcing in-memory Supabase fake scoped to one member's userId.
 * Fails loudly if any write method (insert/update/delete/upsert) is ever called.
 */
function makeScopedDb(
  fixture: MemberFixture,
  allMembers: MemberFixture[],
  opts: { writeSpy?: string[]; adminMode?: boolean } = {},
) {
  const tables: Record<string, any[]> = {
    jobs: opts.adminMode ? allMembers.flatMap((m) => m.jobs) : fixture.jobs,
    application_evidence: opts.adminMode ? allMembers.flatMap((m) => m.evidence) : fixture.evidence,
    assessments: opts.adminMode ? allMembers.flatMap((m) => m.assessments) : fixture.assessments,
    urgent_notices: opts.adminMode ? allMembers.flatMap((m) => m.notices) : fixture.notices,
    booking_requests: opts.adminMode ? allMembers.flatMap((m) => m.bookings) : fixture.bookings,
    emails: opts.adminMode ? allMembers.flatMap((m) => m.emails) : fixture.emails,
    email_sync: opts.adminMode ? allMembers.flatMap((m) => m.emailSync) : fixture.emailSync,
    members: allMembers.map((m) => ({ user_id: m.userId, status: m.active ? "approved" : "denied" })),
    runs: [
      {
        id: "run-1",
        kind: "apply",
        status: "ok",
        found: 12,
        processed: 10,
        errors: 0,
        started_at: "2026-12-03T20:00:00Z",
        ended_at: "2026-12-03T20:05:00Z",
      },
    ],
    panel_summary: [
      {
        user_id: fixture.userId,
        as_of: "2026-12-03T20:05:00Z",
        body: { as_of: "2026-12-03T20:05:00Z", counts: { queued: 5, blocked: 2 } },
      },
    ],
    profile: [
      {
        user_id: fixture.userId,
        autopilot: true,
        auto_discover: true,
        auto_apply: true,
        full_name: `Member ${fixture.userId}`,
        email: `${fixture.userId}@example.test`,
        resume_text: "Sample resume text",
        resume_uploaded_at: "2026-12-01T00:00:00Z",
      },
    ],
    search_config: [{ user_id: fixture.userId, titles: ["Operations Manager"], locations: ["Remote"] }],
    answers: [],
    job_events: [],
  };

  function makeQuery(table: string) {
    let rows = [...(tables[table] ?? [])];
    let headOnly = false;
    let wantCount = false;

    const builder: any = {
      select(_cols?: string, options?: { count?: string; head?: boolean }) {
        if (options?.count) wantCount = true;
        if (options?.head) headOnly = true;
        return builder;
      },
      insert() {
        opts.writeSpy?.push(`insert:${table}`);
        throw new Error("MCP server must never perform database writes");
      },
      update() {
        opts.writeSpy?.push(`update:${table}`);
        throw new Error("MCP server must never perform database writes");
      },
      delete() {
        opts.writeSpy?.push(`delete:${table}`);
        throw new Error("MCP server must never perform database writes");
      },
      upsert() {
        opts.writeSpy?.push(`upsert:${table}`);
        throw new Error("MCP server must never perform database writes");
      },
      eq(col: string, val: unknown) {
        rows = rows.filter((r) => r[col] === val);
        return builder;
      },
      neq(col: string, val: unknown) {
        rows = rows.filter((r) => r[col] !== val);
        return builder;
      },
      in(col: string, vals: unknown[]) {
        rows = rows.filter((r) => vals.includes(r[col]));
        return builder;
      },
      is(col: string, val: unknown) {
        rows = rows.filter((r) => (val === null ? r[col] == null : r[col] === val));
        return builder;
      },
      not(col: string, op: string, val: unknown) {
        if (op === "is" && val === null) rows = rows.filter((r) => r[col] != null);
        return builder;
      },
      gte(col: string, val: string) {
        rows = rows.filter((r) => r[col] != null && String(r[col]) >= val);
        return builder;
      },
      or() {
        return builder;
      },
      order() {
        return builder;
      },
      range(from: number, to: number) {
        const sliced = rows.slice(from, to + 1);
        return Promise.resolve({ data: headOnly ? null : sliced, count: wantCount ? rows.length : null, error: null });
      },
      limit(n: number) {
        rows = rows.slice(0, n);
        return builder;
      },
      maybeSingle() {
        return Promise.resolve({ data: rows[0] ?? null, error: null });
      },
      single() {
        return Promise.resolve({ data: rows[0] ?? null, error: null });
      },
      then(resolve: any, reject?: any) {
        return Promise.resolve({
          data: headOnly ? null : rows,
          count: wantCount ? rows.length : null,
          error: null,
        }).then(resolve, reject);
      },
    };
    return builder;
  }

  return {
    auth: {
      async getUser(token: string) {
        if (fixture.expired || token !== fixture.token) {
          return { data: { user: null }, error: { message: "JWT expired or revoked" } };
        }
        return { data: { user: { id: fixture.userId } }, error: null };
      },
    },
    rpc(name: string) {
      if (fixture.rpcThrows) return Promise.reject(new Error("RPC unavailable"));
      if (name === "is_active_member") return Promise.resolve({ data: fixture.active, error: null });
      if (name === "is_app_owner") return Promise.resolve({ data: fixture.isAdmin, error: null });
      return Promise.resolve({ data: null, error: { message: `Unknown RPC ${name}` } });
    },
    from: makeQuery,
  };
}

function buildMemberFixture(index: number, overrides: Partial<MemberFixture> = {}): MemberFixture {
  const userId = `member-${String(index).padStart(2, "0")}`;
  const tag = `m${index}`;
  const companyA = `Acme-${tag} Corp`;
  const companyB = `Beacon-${tag} Labs`;
  return {
    userId,
    token: VALID_JWT(tag),
    active: true,
    isAdmin: false,
    jobs: [
      {
        id: `job-${tag}-applied`,
        user_id: userId,
        company: companyA,
        title: `Engineer ${tag}`,
        status: "applied",
        ats: "greenhouse",
        apply_mode: null,
        applied_at: "2026-12-03T18:00:00Z",
        submitted_at: "2026-12-03T17:59:50Z",
        confirm_state: "confirmed",
        confirmed_at: "2026-12-03T18:05:00Z",
        help_reason: null,
        send_hold: null,
        score: 88,
        updated_at: "2026-12-03T18:05:00Z",
        call_state: "VOICEMAIL",
        call_at: "2026-12-03T19:00:00Z",
      },
      {
        id: `job-${tag}-blocked`,
        user_id: userId,
        company: companyB,
        title: `Analyst ${tag}`,
        status: "needs_help",
        ats: "workday",
        apply_mode: null,
        applied_at: null,
        submitted_at: null,
        confirm_state: null,
        confirmed_at: null,
        help_reason: "captcha",
        send_hold: null,
        score: 81,
        updated_at: "2026-12-03T19:30:00Z",
        call_state: null,
        call_at: null,
      },
      {
        id: `job-${tag}-interview`,
        user_id: userId,
        company: `Vertex-${tag} Inc`,
        title: `Lead ${tag}`,
        status: "interview",
        ats: "lever",
        apply_mode: null,
        applied_at: "2026-12-02T12:00:00Z",
        submitted_at: "2026-12-02T11:59:00Z",
        confirm_state: "confirmed",
        confirmed_at: "2026-12-02T12:10:00Z",
        help_reason: null,
        send_hold: null,
        score: 94,
        updated_at: "2026-12-03T15:00:00Z",
        call_state: null,
        call_at: null,
      },
    ],
    evidence: [
      {
        id: `ev-${tag}-1`,
        job_id: `job-${tag}-applied`,
        user_id: userId,
        at: "2026-12-03T17:59:50Z",
        stage: "submit",
        field_count: 3,
        fields: [
          { q: "Full Name", a: `Candidate ${tag}`, t: "text" },
          { q: "Social Security Number", a: "123-45-6789", t: "text" },
          { q: "Work Authorized", a: "Yes", t: "choice" },
        ],
      },
    ],
    assessments: [
      {
        id: `as-${tag}-1`,
        job_id: `job-${tag}-applied`,
        user_id: userId,
        provider: `TestGorilla-${tag}`,
        test_kind: "skills_test",
        executor: "person",
        status: "open",
        completed_at: null,
        due_at: "2026-12-06T12:00:00Z",
        due_text: "in 3 days",
      },
    ],
    notices: [
      {
        id: `un-${tag}-1`,
        job_id: `job-${tag}-interview`,
        user_id: userId,
        kind: "interview_request",
        action: `Confirm interview slot for ${tag}`,
        due_at: "2026-12-05T12:00:00Z",
        state: "open",
      },
    ],
    bookings: [
      {
        id: `bk-${tag}-1`,
        job_id: `job-${tag}-interview`,
        user_id: userId,
        provider: "calendly",
        state: "requested",
        slot_start: "2026-12-05T15:00:00Z",
        slot_end: "2026-12-05T15:30:00Z",
        stop_reason: null,
      },
    ],
    emails: [
      {
        id: `em-${tag}-1`,
        user_id: userId,
        category: "interview",
        direction: "inbound",
        reply_kind: "scheduling",
        reply_state: "draft",
        received_at: "2026-12-03T14:00:00Z",
        body: `PRIVATE CORRESPONDENCE FOR ${tag} Bearer eyJhbGciOiJIUzI1NiJ9.secretpayload.sig`,
        refresh_token: "ya29.secret_refresh_token",
      },
    ],
    emailSync: [
      {
        user_id: userId,
        source: "gmail",
        last_status: "ok",
        last_run_at: "2026-12-03T19:50:00Z",
        seen_count: 14,
      },
    ],
    ...overrides,
  };
}

describe("ApplyNow MCP Server (Operation Vanguard Checkpoint 8)", () => {
  it("extracts valid Bearer JWTs and rejects malformed headers", () => {
    expect(extractBearerToken(new Headers())).toBeNull();
    expect(extractBearerToken(new Headers({ authorization: "Basic abc" }))).toBeNull();
    expect(extractBearerToken(new Headers({ authorization: "Bearer not-a-jwt" }))).toBeNull();
    expect(extractBearerToken(new Headers({ authorization: "Bearer a..c" }))).toBeNull();
    const jwt = VALID_JWT("ok");
    expect(extractBearerToken(new Headers({ authorization: `Bearer ${jwt}` }))).toBe(jwt);
  });

  it("rejects unauthorized, expired, revoked, and RPC-failing callers (fail-closed)", async () => {
    const expired = buildMemberFixture(1, { expired: true });
    const revoked = buildMemberFixture(2, { active: false });
    const broken = buildMemberFixture(3, { rpcThrows: true });

    // Missing header -> 401
    const noAuth = await authenticateMcpRequest(new Request("https://applynow.lol/mcp", { method: "POST" }));
    expect(noAuth.ok).toBe(false);
    if (!noAuth.ok) expect(noAuth.status).toBe(401);

    // Expired/revoked JWT -> 401
    const expRes = await authenticateMcpRequest(
      new Request("https://applynow.lol/mcp", {
        method: "POST",
        headers: { authorization: `Bearer ${expired.token}` },
      }),
      { createUserClient: () => makeScopedDb(expired, [expired]) },
    );
    expect(expRes.ok).toBe(false);
    if (!expRes.ok) expect(expRes.status).toBe(401);

    // Inactive/revoked member -> 403
    const revRes = await authenticateMcpRequest(
      new Request("https://applynow.lol/mcp", {
        method: "POST",
        headers: { authorization: `Bearer ${revoked.token}` },
      }),
      { createUserClient: () => makeScopedDb(revoked, [revoked]) },
    );
    expect(revRes.ok).toBe(false);
    if (!revRes.ok) expect(revRes.status).toBe(403);

    // RPC failure -> fail-closed 403
    const failRes = await authenticateMcpRequest(
      new Request("https://applynow.lol/mcp", {
        method: "POST",
        headers: { authorization: `Bearer ${broken.token}` },
      }),
      { createUserClient: () => makeScopedDb(broken, [broken]) },
    );
    expect(failRes.ok).toBe(false);
    if (!failRes.ok) expect(failRes.status).toBe(403);
  });

  it("serves all 6 read-only member tools via official MCP Client + InMemoryTransport with zero writes", async () => {
    const member = buildMemberFixture(1);
    const writeSpy: string[] = [];
    const db = makeScopedDb(member, [member], { writeSpy });
    const server = createApplyNowMcpServer(
      { userId: member.userId, isAdmin: false, supabase: db },
      { now: () => Date.parse("2026-12-03T20:00:00Z") },
    );

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "vanguard-test-client", version: "1.0.0" });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([
      "get_application_history",
      "get_campaign_status",
      "get_communication_activity",
      "get_interviews_and_offers",
      "get_outstanding_actions",
      "get_pending_and_blockers",
    ]);
    // Non-admin must NOT see admin diagnostics tool.
    expect(names).not.toContain("get_engine_diagnostics");

    // Every tool must declare read-only annotations.
    for (const t of tools) {
      expect(t.annotations?.readOnlyHint).toBe(true);
      expect(t.annotations?.destructiveHint).toBe(false);
    }

    // Call each tool and verify structured, accurate, sanitized results.
    const campaign = await client.callTool({ name: "get_campaign_status", arguments: { range: "7d" } });
    const campaignJson = JSON.parse((campaign.content as any[])[0].text);
    expect(typeof campaignJson.autopilot_running).toBe("boolean");
    expect(campaignJson.ready_steps.length).toBe(6);
    expect(campaignJson.metrics.confirmed_by_employer).toBe(2);

    const history = await client.callTool({ name: "get_application_history", arguments: { status: "all", limit: 10 } });
    const historyJson = JSON.parse((history.content as any[])[0].text);
    expect(historyJson.count).toBe(3);
    expect(historyJson.summary.evidence_recorded_count).toBe(1);
    expect(historyJson.summary.employer_confirmed_count).toBe(2);
    const applied = historyJson.applications.find((a: any) => a.id === "job-m1-applied");
    expect(applied.evidence_recorded).toBe(true);
    expect(applied.evidence_summary.withheld).toBe(1); // SSN field withheld by appevidence.ts
    expect(JSON.stringify(historyJson)).not.toContain("123-45-6789");

    const blockers = await client.callTool({ name: "get_pending_and_blockers", arguments: { limit: 10 } });
    const blockersJson = JSON.parse((blockers.content as any[])[0].text);
    expect(blockersJson.blocked_count).toBe(1);
    expect(blockersJson.blockers_by_reason.captcha).toBe(1);

    const actions = await client.callTool({ name: "get_outstanding_actions", arguments: {} });
    const actionsJson = JSON.parse((actions.content as any[])[0].text);
    expect(actionsJson.open_assessments_count).toBe(1);
    expect(actionsJson.open_urgent_notices_count).toBe(1);
    expect(actionsJson.manual_attention_jobs_count).toBe(1);

    const interviews = await client.callTool({ name: "get_interviews_and_offers", arguments: {} });
    const interviewsJson = JSON.parse((interviews.content as any[])[0].text);
    expect(interviewsJson.interview_count).toBe(1);
    expect(interviewsJson.booking_requests.length).toBe(1);

    const comms = await client.callTool({ name: "get_communication_activity", arguments: { days: 14 } });
    const commsJson = JSON.parse((comms.content as any[])[0].text);
    expect(commsJson.mailbox.connected).toBe(true);
    expect(commsJson.emails.by_category.interview).toBe(1);
    expect(commsJson.calls.by_state.VOICEMAIL).toBe(1);
    // Must NEVER leak raw email body, Bearer tokens, or OAuth refresh tokens.
    const commsRaw = JSON.stringify(commsJson);
    expect(commsRaw).not.toContain("PRIVATE CORRESPONDENCE");
    expect(commsRaw).not.toContain("secret_refresh_token");
    expect(commsRaw).not.toContain("secretpayload");

    // Direct call to admin tool by non-admin must fail.
    const forbidden = await client.callTool({ name: "get_engine_diagnostics", arguments: {} });
    expect(forbidden.isError).toBe(true);

    // Strict input schema must reject arbitrary unknown arguments.
    const badArgs = await client.callTool({
      name: "get_campaign_status",
      arguments: { range: "7d", sql: "SELECT * FROM profile" } as any,
    });
    expect(badArgs.isError).toBe(true);

    expect(writeSpy).toEqual([]);
    await client.close();
    await server.close();
  });

  it("enforces cross-member isolation across 30 synthetic members with zero leakage", async () => {
    const members = Array.from({ length: 30 }, (_, i) => buildMemberFixture(i + 1));

    for (const m of members) {
      const db = makeScopedDb(m, members);
      const server = createApplyNowMcpServer(
        { userId: m.userId, isAdmin: false, supabase: db },
        { now: () => Date.parse("2026-12-03T20:00:00Z") },
      );
      const [ct, st] = InMemoryTransport.createLinkedPair();
      const client = new Client({ name: `client-${m.userId}`, version: "1.0.0" });
      await Promise.all([server.connect(st), client.connect(ct)]);

      const history = await client.callTool({ name: "get_application_history", arguments: { status: "all", limit: 50 } });
      const text = (history.content as any[])[0].text;
      const parsed = JSON.parse(text);
      expect(parsed.count).toBe(3);

      const ownTag = `m${Number(m.userId.split("-")[1])}`;
      expect(text).toContain(`Acme-${ownTag} Corp`);
      // Verify no other member's company or job ID leaked into this member's response.
      for (const other of members) {
        if (other.userId === m.userId) continue;
        const otherTag = `m${Number(other.userId.split("-")[1])}`;
        expect(text).not.toContain(`Acme-${otherTag} Corp`);
        expect(text).not.toContain(`job-${otherTag}-applied`);
      }

      await client.close();
      await server.close();
    }
  });

  it("exposes aggregate engine diagnostics only to verified administrators without member PII", async () => {
    const members = [
      buildMemberFixture(1, { isAdmin: true }),
      buildMemberFixture(2, { isAdmin: false }),
    ];
    const admin = members[0]!;
    const adminScoped = makeScopedDb(admin, members);
    const adminFull = makeScopedDb(admin, members, { adminMode: true });

    const server = createApplyNowMcpServer(
      { userId: admin.userId, isAdmin: true, supabase: adminScoped },
      { getAdminClient: async () => adminFull },
    );
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "admin-client", version: "1.0.0" });
    await Promise.all([server.connect(st), client.connect(ct)]);

    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toContain("get_engine_diagnostics");

    const diag = await client.callTool({ name: "get_engine_diagnostics", arguments: {} });
    expect(diag.isError).not.toBe(true);
    const diagText = (diag.content as any[])[0].text;
    const diagJson = JSON.parse(diagText);
    expect(diagJson.authorized_role).toBe("admin");
    expect(diagJson.aggregate.approved_members).toBe(2);
    expect(diagJson.aggregate.total_applied_jobs).toBe(2);
    expect(diagJson.aggregate.recent_runs.length).toBe(1);
    // Must not expose individual member emails or secrets.
    expect(diagText).not.toContain("@example.test");
    expect(diagText).not.toContain("secret_refresh_token");

    await client.close();
    await server.close();
  });

  it("handles Streamable HTTP POST protocol, rejects non-POST methods, and enforces rate limiting", async () => {
    const member = buildMemberFixture(1);
    const limiter = new McpRateLimiter({ maxRequests: 2, windowMs: 60_000, now: () => 1_700_000_000_000 });
    const deps = {
      createUserClient: () => makeScopedDb(member, [member]),
      rateLimiter: limiter,
    };

    // Non-POST HTTP methods rejected with 405
    for (const method of ["GET", "PUT", "PATCH", "DELETE"]) {
      const res = await handleMcpHttpRequest(
        new Request("https://applynow.lol/mcp", { method }),
        deps,
      );
      expect(res.status).toBe(405);
    }

    // Valid Streamable HTTP initialize + tools/list
    const initRes = await handleMcpHttpRequest(
      new Request("https://applynow.lol/mcp", {
        method: "POST",
        headers: {
          authorization: `Bearer ${member.token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "http-fixture", version: "1.0.0" },
          },
        }),
      }),
      deps,
    );
    expect(initRes.status).toBe(200);
    const initBody = await initRes.json();
    expect(initBody.result?.serverInfo?.name).toBe("applynow");

    const listRes = await handleMcpHttpRequest(
      new Request("https://applynow.lol/mcp", {
        method: "POST",
        headers: {
          authorization: `Bearer ${member.token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
      }),
      deps,
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.result?.tools?.length).toBe(6);

    // 3rd request exceeds rate limit -> 429 with Retry-After
    const limitedRes = await handleMcpHttpRequest(
      new Request("https://applynow.lol/mcp", {
        method: "POST",
        headers: {
          authorization: `Bearer ${member.token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list", params: {} }),
      }),
      deps,
    );
    expect(limitedRes.status).toBe(429);
    expect(Number(limitedRes.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
  });

  it("redacts SSNs, Bearer tokens, and API secrets in sanitized MCP text", () => {
    const out = sanitizeMcpText("SSN 123-45-6789 key sk-live-secret1234567890 Bearer eyJhbGciOiJIUzI1NiJ9.abcdefghijkl.mnopqrstuvwx");
    expect(out).not.toContain("123-45-6789");
    expect(out).not.toContain("sk-live-secret1234567890");
    expect(out).not.toContain("abcdefghijkl");
  });
});