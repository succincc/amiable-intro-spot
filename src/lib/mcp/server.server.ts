/* eslint-disable @typescript-eslint/no-explicit-any */
// ============================================================================
// src/lib/mcp/server.server.ts — Official TypeScript SDK read-only MCP server
// for ApplyNow (Operation Vanguard Checkpoint 8).
//
// Design invariants:
// - Uses @modelcontextprotocol/sdk (McpServer + WebStandardStreamableHTTPServerTransport).
// - Strictly read-only at the server level: zero mutation tools, zero SQL/code
//   execution, zero application/email/call/config writes.
// - Every member read executes on caller.supabase (RLS-scoped to caller.userId).
// - Admin diagnostics (get_engine_diagnostics) are registered ONLY when
//   caller.isAdmin === true AND re-checked fail-closed inside the handler.
// - Never returns OAuth tokens, API keys, raw email bodies, or sensitive PII.
// ============================================================================

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { shapePress } from "@/lib/appevidence";
import { readHomeStats } from "@/lib/homestats.server";
import { readJourney } from "@/lib/journey.server";
import { shapeQueueWatch } from "@/lib/opswatch";
import { actionableQuestions } from "@/lib/questionsbadge.server";
import {
  authenticateMcpRequest,
  defaultMcpRateLimiter,
  sanitizeMcpText,
  type McpAuthDeps,
  type McpCaller,
  type McpRateLimiter,
} from "@/lib/mcp/auth.server";

export const MCP_SERVER_NAME = "applynow";
export const MCP_SERVER_VERSION = "1.0.0";

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export type McpServerDeps = {
  getAdminClient?: () => Promise<any>;
  now?: () => number;
};

function okResult(payload: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload) }],
    structuredContent: payload,
  };
}

function errResult(code: string, message: string) {
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: JSON.stringify({ error: code, message }) }],
  };
}

/**
 * Create a stateless, read-only McpServer bound to a verified ApplyNow caller.
 */
export function createApplyNowMcpServer(caller: McpCaller, deps: McpServerDeps = {}): McpServer {
  const server = new McpServer(
    { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
    {
      instructions:
        "Read-only ApplyNow MCP server. Retrieve authenticated member campaign status, application history with verified evidence, pending blockers, outstanding actions, interviews/offers, and communication activity.",
    },
  );

  const db = caller.supabase;
  const now = deps.now ?? (() => Date.now());

  // 1. Member employment campaign status
  server.registerTool(
    "get_campaign_status",
    {
      title: "Campaign Status",
      description:
        "Retrieve the authenticated member's employment campaign status, autopilot state, onboarding readiness, and truthful application metrics.",
      inputSchema: z
        .object({
          range: z.enum(["today", "7d", "30d", "all"]).default("7d"),
        })
        .strict(),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ range }) => {
      const [journey, stats] = await Promise.all([
        readJourney(db),
        readHomeStats(db, range, { now: now() }),
      ]);
      const payload = {
        range,
        autopilot_running: journey.running,
        can_start: journey.canStart,
        ready_steps: journey.steps.map((s) => ({
          key: s.key,
          done: s.done,
          current: s.current,
          label: sanitizeMcpText(s.label, 80),
          missing: s.missing.map((m) => sanitizeMcpText(m, 60)),
        })),
        metrics: {
          sent_by_applynow: stats.applications.submitted,
          confirmed_by_employer: stats.applications.confirmed,
          sent_by_you: stats.applications.byYou,
          already_there: stats.applications.alreadyThere,
          uncertain_sends: stats.notApplications.uncertainNow,
          interviews: stats.employer.interviews,
          offers: stats.employer.offers,
          rejections: stats.employer.rejections,
          needs_you_total: stats.needsYou.total,
          questions_waiting: stats.needsYou.questions,
        },
        truthful_note:
          "sent_by_applynow excludes by_hand and found_applied entries; confirmed_by_employer counts only employer-verified receipts.",
      };
      return okResult(payload);
    },
  );

  // 2. Application history and verified outcomes
  server.registerTool(
    "get_application_history",
    {
      title: "Application History",
      description:
        "List the authenticated member's applications with verified confirmation state, submission mode, and sanitized application evidence counts.",
      inputSchema: z
        .object({
          status: z
            .enum(["applied", "interview", "offer", "rejected", "needs_help", "queued", "all"])
            .default("all"),
          limit: z.number().int().min(1).max(50).default(20),
          include_evidence_summary: z.boolean().default(true),
        })
        .strict(),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ status, limit, include_evidence_summary }) => {
      let q = db
        .from("jobs")
        .select(
          "id,company,title,status,ats,apply_mode,applied_at,submitted_at,confirm_state,confirmed_at,help_reason,send_hold,score",
        )
        .order("updated_at", { ascending: false })
        .limit(limit);
      if (status !== "all") q = q.eq("status", status);
      const { data: rows, error } = await q;
      if (error) return errResult("QUERY_FAILED", "Could not read application history.");

      const jobs = (rows ?? []) as any[];
      const evidenceByJob = new Map<string, { presses: number; latestStage: string | null; fieldCount: number; withheld: number }>();

      if (include_evidence_summary && jobs.length > 0) {
        const ids = jobs.map((j) => j.id).filter(Boolean);
        const ev = await db
          .from("application_evidence")
          .select("job_id,at,stage,field_count,fields")
          .in("job_id", ids)
          .order("at", { ascending: false })
          .limit(Math.min(200, ids.length * 4));
        if (!ev.error && Array.isArray(ev.data)) {
          for (const row of ev.data as any[]) {
            const jid = String(row.job_id ?? "");
            if (!jid) continue;
            const shaped = shapePress(row);
            const cur = evidenceByJob.get(jid);
            if (!cur) {
              evidenceByJob.set(jid, {
                presses: 1,
                latestStage: shaped.stage || null,
                fieldCount: shaped.fieldCount,
                withheld: shaped.withheld,
              });
            } else {
              cur.presses += 1;
              cur.withheld += shaped.withheld;
            }
          }
        }
      }

      const items = jobs.map((j) => {
        const ev = evidenceByJob.get(String(j.id));
        const confirmed = j.confirm_state === "confirmed" || Boolean(j.confirmed_at);
        const evidenceRecorded = Boolean(ev && ev.presses > 0);
        return {
          id: String(j.id),
          company: sanitizeMcpText(j.company, 100),
          title: sanitizeMcpText(j.title, 120),
          status: String(j.status ?? ""),
          ats: j.ats ? String(j.ats) : null,
          apply_mode: j.apply_mode ? String(j.apply_mode) : "autonomous",
          applied_at: j.applied_at ?? null,
          submitted_at: j.submitted_at ?? null,
          confirmed,
          confirm_state: j.confirm_state ?? null,
          confirmed_at: j.confirmed_at ?? null,
          evidence_recorded: evidenceRecorded,
          evidence_summary: ev ?? null,
          help_reason: j.help_reason ?? null,
          send_hold: j.send_hold ?? null,
          score: typeof j.score === "number" ? j.score : null,
        };
      });

      return okResult({
        count: items.length,
        summary: {
          applied_status_count: items.filter((i) => i.status === "applied").length,
          evidence_recorded_count: items.filter((i) => i.evidence_recorded).length,
          employer_confirmed_count: items.filter((i) => i.confirmed).length,
        },
        applications: items,
      });
    },
  );

  // 3. Pending applications and blockers
  server.registerTool(
    "get_pending_and_blockers",
    {
      title: "Pending Applications & Blockers",
      description:
        "Retrieve queued/in-progress applications and blocked applications grouped by blocker reason and ATS.",
      inputSchema: z
        .object({
          limit: z.number().int().min(1).max(50).default(25),
        })
        .strict(),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ limit }) => {
      const [pendingRes, blockedRes] = await Promise.all([
        db
          .from("jobs")
          .select("id,company,title,status,ats,score,found_at")
          .in("status", ["queued", "applying", "new", "review"])
          .order("score", { ascending: false })
          .limit(limit),
        db
          .from("jobs")
          .select("id,company,title,status,ats,help_reason,send_hold,updated_at")
          .in("status", ["needs_help", "failed"])
          .order("updated_at", { ascending: false })
          .limit(limit),
      ]);
      if (pendingRes.error || blockedRes.error) {
        return errResult("QUERY_FAILED", "Could not read pending or blocked applications.");
      }

      const pending = (pendingRes.data ?? []) as any[];
      const blocked = (blockedRes.data ?? []) as any[];
      const byReason: Record<string, number> = {};
      const byAts: Record<string, number> = {};
      for (const b of blocked) {
        const reason = String(b.help_reason ?? b.status ?? "unknown");
        byReason[reason] = (byReason[reason] ?? 0) + 1;
        const ats = String(b.ats ?? "unknown");
        byAts[ats] = (byAts[ats] ?? 0) + 1;
      }

      return okResult({
        pending_count: pending.length,
        blocked_count: blocked.length,
        blockers_by_reason: byReason,
        blockers_by_ats: byAts,
        pending: pending.map((j) => ({
          id: String(j.id),
          company: sanitizeMcpText(j.company, 100),
          title: sanitizeMcpText(j.title, 120),
          status: String(j.status ?? ""),
          ats: j.ats ?? null,
          score: typeof j.score === "number" ? j.score : null,
        })),
        blocked: blocked.map((j) => ({
          id: String(j.id),
          company: sanitizeMcpText(j.company, 100),
          title: sanitizeMcpText(j.title, 120),
          status: String(j.status ?? ""),
          ats: j.ats ?? null,
          help_reason: j.help_reason ?? null,
          send_hold: j.send_hold ?? null,
        })),
      });
    },
  );

  // 4. Outstanding member actions
  server.registerTool(
    "get_outstanding_actions",
    {
      title: "Outstanding Member Actions",
      description:
        "List unanswered questions, pending assessments, urgent notices, and manual-apply items awaiting the authenticated member.",
      inputSchema: z.object({}).strict(),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async () => {
      const [questionsCount, assessRes, noticeRes, manualRes] = await Promise.all([
        actionableQuestions(db).catch(() => 0),
        db
          .from("assessments")
          .select("id,job_id,provider,test_kind,executor,status,due_at,due_text")
          .is("completed_at", null)
          .order("due_at", { ascending: true })
          .limit(20),
        db
          .from("urgent_notices")
          .select("id,job_id,kind,action,due_at,due_text,state")
          .eq("state", "open")
          .order("due_at", { ascending: true })
          .limit(20),
        db
          .from("jobs")
          .select("id,company,title,help_reason")
          .eq("status", "needs_help")
          .in("help_reason", ["apply_yourself", "captcha", "login", "unconfirmed", "interrupted"])
          .order("updated_at", { ascending: false })
          .limit(20),
      ]);

      const assessments = (!assessRes.error && Array.isArray(assessRes.data) ? assessRes.data : []).map((a: any) => ({
        id: String(a.id),
        job_id: a.job_id ? String(a.job_id) : null,
        provider: sanitizeMcpText(a.provider, 80),
        test_kind: a.test_kind ?? "unknown",
        executor: a.executor ?? "person",
        status: a.status ?? "open",
        due_at: a.due_at ?? null,
        due_text: a.due_text ? sanitizeMcpText(a.due_text, 80) : null,
      }));

      const notices = (!noticeRes.error && Array.isArray(noticeRes.data) ? noticeRes.data : []).map((n: any) => ({
        id: String(n.id),
        job_id: n.job_id ? String(n.job_id) : null,
        kind: n.kind ?? "notice",
        action: sanitizeMcpText(n.action, 140),
        due_at: n.due_at ?? null,
        state: n.state ?? "open",
      }));

      const manualJobs = (!manualRes.error && Array.isArray(manualRes.data) ? manualRes.data : []).map((j: any) => ({
        id: String(j.id),
        company: sanitizeMcpText(j.company, 100),
        title: sanitizeMcpText(j.title, 120),
        help_reason: j.help_reason ?? null,
      }));

      return okResult({
        questions_waiting: questionsCount,
        open_assessments_count: assessments.length,
        open_urgent_notices_count: notices.length,
        manual_attention_jobs_count: manualJobs.length,
        assessments,
        urgent_notices: notices,
        manual_attention_jobs: manualJobs,
      });
    },
  );

  // 5. Interview and offer status
  server.registerTool(
    "get_interviews_and_offers",
    {
      title: "Interviews & Offers",
      description:
        "Retrieve active interview stages, offers, and scheduling booking requests for the authenticated member.",
      inputSchema: z.object({}).strict(),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async () => {
      const [jobsRes, bookingsRes] = await Promise.all([
        db
          .from("jobs")
          .select("id,company,title,status,applied_at,confirmed_at,updated_at")
          .in("status", ["interview", "offer"])
          .order("updated_at", { ascending: false })
          .limit(30),
        db
          .from("booking_requests")
          .select("id,job_id,provider,state,slot_start,slot_end,valid_until,stop_reason")
          .order("created_at", { ascending: false })
          .limit(20),
      ]);
      if (jobsRes.error) return errResult("QUERY_FAILED", "Could not read interview and offer status.");

      const rows = (jobsRes.data ?? []) as any[];
      const interviews = rows
        .filter((r) => r.status === "interview")
        .map((r) => ({
          id: String(r.id),
          company: sanitizeMcpText(r.company, 100),
          title: sanitizeMcpText(r.title, 120),
          updated_at: r.updated_at ?? null,
        }));
      const offers = rows
        .filter((r) => r.status === "offer")
        .map((r) => ({
          id: String(r.id),
          company: sanitizeMcpText(r.company, 100),
          title: sanitizeMcpText(r.title, 120),
          updated_at: r.updated_at ?? null,
        }));
      const bookings = (!bookingsRes.error && Array.isArray(bookingsRes.data) ? bookingsRes.data : []).map((b: any) => ({
        id: String(b.id),
        job_id: b.job_id ? String(b.job_id) : null,
        provider: b.provider ? sanitizeMcpText(b.provider, 60) : null,
        state: b.state ?? null,
        slot_start: b.slot_start ?? null,
        slot_end: b.slot_end ?? null,
        stop_reason: b.stop_reason ? sanitizeMcpText(b.stop_reason, 100) : null,
      }));

      return okResult({
        interview_count: interviews.length,
        offer_count: offers.length,
        interviews,
        offers,
        booking_requests: bookings,
      });
    },
  );

  // 6. Communication activity (metadata only — never raw email bodies or OAuth tokens)
  server.registerTool(
    "get_communication_activity",
    {
      title: "Communication Activity",
      description:
        "Retrieve mailbox sync health, classified email counts, and phone call outcome summaries without exposing raw correspondence or OAuth tokens.",
      inputSchema: z
        .object({
          days: z.number().int().min(1).max(90).default(14),
        })
        .strict(),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ days }) => {
      const since = new Date(now() - days * 86_400_000).toISOString();
      const [syncRes, emailsRes, callsRes] = await Promise.all([
        db.from("email_sync").select("source,last_status,last_run_at,seen_count").limit(5),
        db
          .from("emails")
          .select("id,category,direction,reply_kind,reply_state,received_at")
          .gte("received_at", since)
          .order("received_at", { ascending: false })
          .limit(200),
        db
          .from("jobs")
          .select("id,company,title,call_state,call_at")
          .not("call_state", "is", null)
          .gte("call_at", since)
          .order("call_at", { ascending: false })
          .limit(30),
      ]);

      const syncRows = (!syncRes.error && Array.isArray(syncRes.data) ? syncRes.data : []) as any[];
      const emailRows = (!emailsRes.error && Array.isArray(emailsRes.data) ? emailsRes.data : []) as any[];
      const callRows = (!callsRes.error && Array.isArray(callsRes.data) ? callsRes.data : []) as any[];

      const byCategory: Record<string, number> = {};
      const byReplyState: Record<string, number> = {};
      for (const e of emailRows) {
        const cat = String(e.category ?? "uncategorized");
        byCategory[cat] = (byCategory[cat] ?? 0) + 1;
        if (e.reply_state) {
          const rs = String(e.reply_state);
          byReplyState[rs] = (byReplyState[rs] ?? 0) + 1;
        }
      }

      const callsByState: Record<string, number> = {};
      for (const c of callRows) {
        const st = String(c.call_state ?? "unknown");
        callsByState[st] = (callsByState[st] ?? 0) + 1;
      }

      return okResult({
        window_days: days,
        mailbox: {
          connected: syncRows.length > 0,
          sources: syncRows.map((s) => ({
            source: s.source ?? "unknown",
            last_status: s.last_status ?? null,
            last_run_at: s.last_run_at ?? null,
            seen_count: typeof s.seen_count === "number" ? s.seen_count : 0,
          })),
        },
        emails: {
          total_in_window: emailRows.length,
          by_category: byCategory,
          by_reply_state: byReplyState,
        },
        calls: {
          total_in_window: callRows.length,
          by_state: callsByState,
          recent: callRows.slice(0, 10).map((c) => ({
            job_id: String(c.id),
            company: sanitizeMcpText(c.company, 80),
            call_state: String(c.call_state ?? ""),
            call_at: c.call_at ?? null,
          })),
        },
      });
    },
  );

  // 7. Administrator-only engine health & cross-member aggregate diagnostics
  if (caller.isAdmin === true) {
    server.registerTool(
      "get_engine_diagnostics",
      {
        title: "Engine Health & Diagnostics (Admin)",
        description:
          "Administrator-only aggregate engine health, queue watchdog summary, and recent run statuses. Never returns individual member PII or credentials.",
        inputSchema: z.object({}).strict(),
        annotations: READ_ONLY_ANNOTATIONS,
      },
      async () => {
        // Belt-and-suspenders fail-closed admin check inside the handler.
        if (caller.isAdmin !== true) {
          return errResult("FORBIDDEN", "Administrator authorization required.");
        }

        const kept = await db.from("panel_summary").select("body,as_of").maybeSingle();
        const watchdog = shapeQueueWatch(kept.error ? null : (kept.data?.body ?? null), true);

        let aggregate: Record<string, unknown> | null = null;
        try {
          const adminDb = deps.getAdminClient
            ? await deps.getAdminClient()
            : (await import("@/integrations/supabase/client.server")).supabaseAdmin;

          const [membersRes, queuedRes, appliedRes, blockedRes, runsRes] = await Promise.all([
            adminDb.from("members").select("user_id", { count: "exact", head: true }).eq("status", "approved"),
            adminDb.from("jobs").select("id", { count: "exact", head: true }).eq("status", "queued"),
            adminDb.from("jobs").select("id", { count: "exact", head: true }).eq("status", "applied"),
            adminDb.from("jobs").select("id", { count: "exact", head: true }).eq("status", "needs_help"),
            adminDb
              .from("runs")
              .select("id,kind,status,found,processed,errors,started_at,ended_at")
              .order("started_at", { ascending: false })
              .limit(10),
          ]);

          aggregate = {
            approved_members: membersRes.error ? null : (membersRes.count ?? 0),
            total_queued_jobs: queuedRes.error ? null : (queuedRes.count ?? 0),
            total_applied_jobs: appliedRes.error ? null : (appliedRes.count ?? 0),
            total_needs_help_jobs: blockedRes.error ? null : (blockedRes.count ?? 0),
            recent_runs: (!runsRes.error && Array.isArray(runsRes.data) ? runsRes.data : []).map((r: any) => ({
              id: String(r.id),
              kind: r.kind ?? null,
              status: r.status ?? null,
              found: typeof r.found === "number" ? r.found : 0,
              processed: typeof r.processed === "number" ? r.processed : 0,
              errors: typeof r.errors === "number" ? r.errors : 0,
              started_at: r.started_at ?? null,
              ended_at: r.ended_at ?? null,
            })),
          };
        } catch {
          aggregate = null;
        }

        return okResult({
          authorized_role: "admin",
          panel_summary_as_of: kept.error ? null : (kept.data?.as_of ?? null),
          watchdog,
          aggregate,
        });
      },
    );
  }

  return server;
}

export type McpHttpDeps = McpAuthDeps &
  McpServerDeps & {
    rateLimiter?: McpRateLimiter;
  };

/**
 * Handle an incoming Streamable HTTP MCP request (stateless JSON-RPC over POST).
 * Enforces HTTP method restriction, live Bearer JWT + active-member auth,
 * per-caller rate limiting, and read-only server execution.
 */
export async function handleMcpHttpRequest(request: Request, deps: McpHttpDeps = {}): Promise<Response> {
  if (request.method !== "POST") {
    return Response.json(
      {
        jsonrpc: "2.0",
        error: { code: -32000, message: "Method Not Allowed. Use POST for stateless read-only MCP." },
        id: null,
      },
      { status: 405, headers: { Allow: "POST, OPTIONS" } },
    );
  }

  const limiter = deps.rateLimiter ?? defaultMcpRateLimiter;

  // Authenticate caller first (fail-closed).
  const auth = await authenticateMcpRequest(request, deps);
  if (!auth.ok) {
    // Also rate-limit repeated unauthenticated failures by caller IP header if present.
    const ip = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for") ?? "anon";
    const anonCheck = limiter.check(`unauth:${ip.slice(0, 64)}`);
    if (!anonCheck.allowed) {
      return Response.json(
        { jsonrpc: "2.0", error: { code: -32000, message: "Rate limit exceeded." }, id: null },
        { status: 429, headers: { "Retry-After": String(anonCheck.retryAfterSeconds) } },
      );
    }
    return Response.json(
      { jsonrpc: "2.0", error: { code: -32001, message: auth.message }, id: null },
      { status: auth.status, headers: { "WWW-Authenticate": 'Bearer realm="ApplyNow MCP"' } },
    );
  }

  // Per-authenticated-member rate limit.
  const limit = limiter.check(`user:${auth.caller.userId}`);
  if (!limit.allowed) {
    return Response.json(
      { jsonrpc: "2.0", error: { code: -32000, message: "Rate limit exceeded." }, id: null },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  const server = createApplyNowMcpServer(auth.caller, deps);
  const transport = new WebStandardStreamableHTTPServerTransport({
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } finally {
    await transport.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}