import { describe, it, expect } from "vitest";
import {
  EXTERNAL_PROVIDERS,
  canRunForMember,
  detectCapabilities,
  needsTokenRefresh,
} from "@/lib/external-accounts";
import {
  buildAuthorizationStart,
  createOAuthState,
  createPkcePair,
  exchangeOAuthCode,
  verifyOAuthState,
} from "@/lib/external-accounts.server";

const importEngine = (rel: string): Promise<any> => import(/* @vite-ignore */ rel);

describe("Vanguard Checkpoint 2: Assessment Intelligence", () => {
  const NOW = Date.parse("2026-12-03T18:00:00Z");

  it("unwraps tracking links to discover the actual assessment destination and provider", async () => {
    const X = await importEngine("../../assessexec.mjs");
    const wrapped = "https://track.example.com/click?redirect=https%3A%2F%2Fapp.codesignal.com%2Fassessment%2Fabc123";
    const dest = X.discoverAssessmentDestination(wrapped);
    expect(dest.unwrapped).toBe(true);
    expect(dest.host).toBe("app.codesignal.com");
    expect(dest.provider?.key).toBe("codesignal");
  });

  it("detects reusable verified assessment results within provider validity windows", async () => {
    const X = await importEngine("../../assessexec.mjs");
    const incoming = { id: "a-new", provider_key: "codesignal", test_kind: "coding", link: "https://app.codesignal.com/t/2" };
    const completed = [
      { id: "a-old", status: "completed", provider_key: "codesignal", test_kind: "coding", completed_at: "2026-10-15T12:00:00Z" },
      { id: "a-expired", status: "completed", provider_key: "codesignal", test_kind: "coding", completed_at: "2025-01-01T12:00:00Z" },
    ];
    const hit = X.findReusableAssessmentResult(incoming, completed, NOW);
    expect(hit.reusable).toBe(true);
    expect(hit.sourceAssessmentId).toBe("a-old");
    expect(hit.daysRemaining).toBeGreaterThan(100);

    // Non-reusable video interview provider is never marked reusable
    const hirevue = X.findReusableAssessmentResult({ id: "hv-2", provider_key: "hirevue", test_kind: "video_interview" }, [], NOW);
    expect(hirevue.reusable).toBe(false);
  });

  it("resolves factual screening questions from Question Zero 2.0 while blocking sensitive questions", async () => {
    const X = await importEngine("../../assessexec.mjs");
    const qz = [
      { question: "Are you certified to operate a sit-down forklift?", answer: "Yes" },
      { question: "What is your race or ethnicity?", answer: "Prefer not to say" },
    ];
    const plan = X.planFor({
      assessment: { test_kind: "screening_questionnaire", ai_stance: "not stated", delegation: "not stated" },
      snap: {
        url: "https://careers.example.com/screen/1",
        text: "Screening questionnaire",
        fields: [
          { label: "Are you authorized to work in the US?", type: "radio", options: ["Yes", "No"], required: true },
          { label: "Are you certified to operate a sit-down forklift?", type: "radio", options: ["Yes", "No"], required: true },
        ],
      },
      facts: { work_authorized: true },
      qzAnswers: qz,
    });
    expect(plan.method).toBe("fill");
    expect(plan.answers).toHaveLength(2);
    expect(plan.answers[1]?.topic).toBe("question_zero");
    expect(plan.answers[1]?.value).toBe("Yes");

    // Sensitive question is NEVER answered even if present in qzAnswers
    const sensitive = X.questionZeroAnswer({ label: "What is your race or ethnicity?", type: "text" }, qz);
    expect(sensitive).toMatchObject({ left: "sensitive", topic: "sensitive" });
  });

  it("executes multi-page questionnaires, recovers from transient errors, halts on page-2 walls, and enforces STOP", async () => {
    const X = await importEngine("../../assessexec.mjs");
    const pages = [
      {
        actionKind: "next",
        snap: {
          url: "https://careers.example.com/q?page=1",
          text: "Step 1 of 2",
          fields: [{ label: "First Name", type: "text", required: true }],
        },
      },
      {
        actionKind: "submit",
        snap: {
          url: "https://careers.example.com/q?page=2",
          text: "Step 2 of 2",
          fields: [{ label: "Are you legally authorized to work in the US?", type: "radio", options: ["Yes", "No"], required: true }],
        },
      },
    ];
    let readAttempts = 0;
    const filledPages: number[] = [];
    const okRun = await X.runMultiPageSteps({
      assessment: { test_kind: "screening_questionnaire" },
      facts: { first_name: "Alex", work_authorized: true },
      readStep: async (i: number) => {
        readAttempts++;
        if (readAttempts === 1) throw new Error("Navigation timeout 503"); // recoverable transient error
        return pages[i];
      },
      fillStep: async (answers: any[], i: number) => {
        filledPages.push(i);
        return answers.length;
      },
      pressNext: async () => {},
    });
    expect(okRun.outcome).toBe("ready_to_submit");
    expect(okRun.pagesCompleted).toBe(2);
    expect(okRun.totalFieldsAnswered).toBe(2);
    expect(okRun.retries).toBe(1);
    expect(filledPages).toEqual([0, 1]);

    // Page 2 introduces proctoring wall -> hands off cleanly without submitting
    const wallRun = await X.runMultiPageSteps({
      assessment: { test_kind: "screening_questionnaire" },
      facts: { first_name: "Alex" },
      readStep: async (i: number) =>
        i === 0
          ? pages[0]
          : { actionKind: "submit", snap: { url: "https://careers.example.com/q?page=2", text: "Turn on your webcam for remote proctoring", fields: [{ label: "City", type: "text" }] } },
      fillStep: async (a: any[]) => a.length,
      pressNext: async () => {},
    });
    expect(wallRun.outcome).toBe("handoff");
    expect(wallRun.reason).toBe("proctored");

    // STOP pressed between pages halts immediately
    let running = true;
    const stopRun = await X.runMultiPageSteps({
      assessment: { test_kind: "screening_questionnaire" },
      facts: { first_name: "Alex" },
      autopilot: async () => running,
      readStep: async (i: number) => pages[i],
      fillStep: async (a: any[]) => {
        running = false;
        return a.length;
      },
      pressNext: async () => {},
    });
    expect(stopRun.outcome).toBe("stopped");

    // Deadline urgency & progress tracking
    const prog = X.assessmentProgress({
      assessment: { id: "a1", status: "invited", due_at: "2026-12-04T06:00:00Z" },
      pagesCompleted: 2,
      totalFieldsAnswered: 5,
      retries: 1,
      now: NOW,
    });
    expect(prog.urgency).toBe("urgent_24h");
    expect(prog.hoursRemaining).toBe(12);
  });
});

describe("Vanguard Checkpoint 2: External Account Connectivity Engine", () => {
  it("enforces honest provider capabilities: ZipRecruiter mcp:apply stays disabled until verified", () => {
    expect(EXTERNAL_PROVIDERS.ziprecruiter.applySupported).toBe(false);
    expect(EXTERNAL_PROVIDERS.ziprecruiter.clientIdMetadataSupported).toBe(true);
    const zrCaps = detectCapabilities("ziprecruiter", ["mcp:search", "mcp:apply"], false);
    expect(zrCaps).toEqual({ searchCapable: true, applyCapable: false });
    // Even if caller passes verifiedApplyAllowed=true, applySupported=false still keeps applyCapable false
    expect(detectCapabilities("ziprecruiter", ["mcp:search", "mcp:apply"], true).applyCapable).toBe(false);
    expect(detectCapabilities("indeed", ["job_seeker:search"], false)).toEqual({ searchCapable: true, applyCapable: false });
    expect(detectCapabilities("linkedin", ["openid", "profile"], false)).toEqual({ searchCapable: false, applyCapable: false });
  });

  it("generates PKCE S256 challenges, signs/verifies per-member OAuth state, and rejects tampered or expired state across 30 members", async () => {
    const pkce = await createPkcePair();
    expect(pkce.verifier.length).toBeGreaterThanOrEqual(40);
    expect(pkce.challenge.length).toBeGreaterThanOrEqual(40);
    expect(pkce.challenge).not.toBe(pkce.verifier);

    const now = Date.parse("2026-12-03T18:00:00Z");
    for (let i = 1; i <= 30; i++) {
      const uid = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
      const state = await createOAuthState(uid, "ziprecruiter", now);
      const ok = await verifyOAuthState(state, now + 60_000);
      expect(ok).toEqual({ userId: uid, provider: "ziprecruiter" });
      // Expired after 20 min
      expect(await verifyOAuthState(state, now + 25 * 60_000)).toBeNull();
      // Tampered member id rejected
      const tampered = state.replace(uid, "99999999-0000-4000-8000-000000000099");
      expect(await verifyOAuthState(tampered, now + 1000)).toBeNull();
    }
  });

  it("distinguishes awaiting_approval from configured OAuth start, exchanges tokens, checks refresh, and honors START/STOP", async () => {
    delete process.env["ZIPRECRUITER_OAUTH_ENABLED"];
    delete process.env["ZIPRECRUITER_OAUTH_CLIENT_ID"];
    const unconfigured = await buildAuthorizationStart("u-1", "ziprecruiter");
    expect(unconfigured.ok).toBe(false);
    if (!unconfigured.ok) expect(unconfigured.status).toBe("awaiting_approval");

    process.env["ZIPRECRUITER_OAUTH_ENABLED"] = "on";
    const started = await buildAuthorizationStart("u-1", "ziprecruiter");
    expect(started.ok).toBe(true);
    if (started.ok) {
      const u = new URL(started.url);
      expect(u.origin + u.pathname).toBe("https://www.ziprecruiter.com/oauth2/authorize");
      expect(u.searchParams.get("scope")).toBe("mcp:search");
      expect(u.searchParams.get("code_challenge_method")).toBe("S256");
      expect(u.searchParams.get("client_id")).toContain("/api/public/oauth-client-metadata");
    }

    const exchanged = await exchangeOAuthCode("ziprecruiter", "auth-code-123", "verifier-xyz", (async () =>
      new Response(JSON.stringify({ access_token: "tok_live_1", refresh_token: "ref_1", expires_in: 3600, scope: "mcp:search" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })) as unknown as typeof fetch);
    expect(exchanged).toMatchObject({ ok: true, access_token: "tok_live_1", refresh_token: "ref_1", scope: "mcp:search" });
    delete process.env["ZIPRECRUITER_OAUTH_ENABLED"];

    // Refresh detection & START/STOP enforcement
    const now = Date.parse("2026-12-03T18:00:00Z");
    expect(needsTokenRefresh("2026-12-03T18:03:00Z", now)).toBe(true);
    expect(needsTokenRefresh("2026-12-03T18:30:00Z", now)).toBe(false);

    const conn = { status: "connected", search_enabled: true, apply_enabled: false, respect_autopilot: true };
    expect(canRunForMember(conn, true, "search")).toEqual({ allowed: true, reason: "ok" });
    expect(canRunForMember(conn, false, "search")).toEqual({ allowed: false, reason: "autopilot_stopped" });
    expect(canRunForMember(conn, true, "apply")).toEqual({ allowed: false, reason: "apply_disabled" });
  });
});