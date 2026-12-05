// Where Google sends the browser back after consent (api/public/google/callback).
//
// Isolated: Google's token exchange, the database, the sealing and the first
// mailbox reading are stand-ins, so no account is touched. What is proved:
// every answer is a redirect to the panel's own Settings on the request's
// own origin; a refusal or a forged return never exchanges a code; text from
// the address is never echoed back; a good return stores sealed tokens.
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
let stored: Record<string, unknown> | null = null;
let haveRefresh = false;
let token: Record<string, unknown> = {};

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
vi.mock("@/lib/scope.server", () => ({
  personFor: async (_db: unknown, r: Request) => r.headers.get("x-act-as"),
  forUser: () => ({
    from: () => ({
      upsert: async (row: Record<string, unknown>) => {
        calls.push("stored");
        stored = row;
        return { error: null };
      },
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { refresh_token: haveRefresh ? "sealed:old" : null } }),
        }),
      }),
    }),
  }),
}));
vi.mock("@/lib/google.server", () => ({
  readState: async (s: string | null) =>
    s === "good-state" || s === "passed-on-state" ? "11111111-2222-3333-4444-555555555555" : null,
  // The browser that pressed connect holds the cookie; a consent address
  // passed on to somebody else arrives without it (fc/sec).
  stateBound: async (s: string | null, cookie: string | null) =>
    s === "good-state" ? true : s === "passed-on-state" ? /apn_gconnect=mine/.test(cookie ?? "") : false,
  exchangeCode: async () => {
    calls.push("exchanged");
    return token;
  },
  expiryFrom: () => "2026-11-30T20:00:00.000Z",
}));
vi.mock("@/lib/sealed", () => ({ seal: async (v: string) => `sealed:${v.length}` }));
vi.mock("@/lib/gmail.server", () => ({
  fetchMessages: async () => {
    calls.push("first reading");
    return [];
  },
}));
vi.mock("@/lib/email.server", () => ({ ingestMessages: async () => undefined }));

type Handler = (c: { request: Request }) => Promise<Response>;
let GET: Handler;

const ask = (q: string, cookie?: string) =>
  GET({
    request: new Request(`https://applynow.test/api/public/google/callback?${q}`, {
      headers: cookie ? { cookie } : {},
    }),
  });
const where = (r: Response) => new URL(r.headers.get("location") ?? "about:blank");

beforeEach(async () => {
  calls.length = 0;
  stored = null;
  haveRefresh = false;
  token = {
    access_token: "at-not-real",
    refresh_token: "rt-not-real",
    expires_in: 3599,
    scope: "s",
  };
  vi.stubGlobal("fetch", async () => {
    calls.push("userinfo");
    return Response.json({ email: "person@example.test" });
  });
  const { Route } = await import("@/routes/api/public/google/callback");
  GET = (Route as unknown as { options: { server: { handlers: { GET: Handler } } } }).options.server
    .handlers.GET;
});

describe("Google's return after consent", () => {
  it("the person pressed Cancel: back to Settings, told so, nothing exchanged", async () => {
    const r = await ask("error=access_denied&state=good-state");
    expect(r.status).toBe(302);
    const u = where(r);
    expect(u.origin).toBe("https://applynow.test");
    expect(u.pathname).toBe("/settings");
    expect(u.searchParams.get("gmail")).toBe("failed");
    expect(u.searchParams.get("detail")).toBe("You cancelled the connection.");
    expect(calls).toEqual([]);
  });

  it("only Google's short error code is passed on; free text in the address never is", async () => {
    expect(where(await ask("error=invalid_scope")).searchParams.get("detail")).toBe(
      "Google refused the connection (invalid_scope).",
    );
    const odd = where(
      await ask(
        `error=${encodeURIComponent("Your account is locked. Call +1 555 0100 <b>now</b>")}`,
      ),
    );
    expect(odd.searchParams.get("detail")).toBe("Google refused the connection.");
    expect(odd.searchParams.get("gmail")).toBe("failed");
    expect(calls).toEqual([]);
  });

  it("no code: failed, nothing exchanged", async () => {
    const u = where(await ask("state=good-state"));
    expect(u.searchParams.get("gmail")).toBe("failed");
    expect(u.searchParams.get("detail")).toBe("Google sent no authorisation code.");
    expect(calls).toEqual([]);
  });

  it("a forged or stale state: failed before the code is exchanged", async () => {
    for (const q of ["code=c&state=forged", "code=c", "code=c&state="]) {
      const u = where(await ask(q));
      expect(u.searchParams.get("gmail")).toBe("failed");
      expect(u.searchParams.get("detail")).toMatch(/not started from your panel/);
    }
    expect(calls).toEqual([]);
  });

  it("a good return: tokens stored sealed, the mailbox read once, Settings told which address", async () => {
    const r = await ask("code=c&state=good-state");
    const u = where(r);
    expect(u.origin).toBe("https://applynow.test");
    expect(u.searchParams.get("gmail")).toBe("connected");
    expect(u.searchParams.get("detail")).toBe("Connected person@example.test");
    expect(calls).toEqual(["exchanged", "userinfo", "stored", "first reading"]);
    expect(stored?.["access_token"]).toBe("sealed:11");
    expect(stored?.["refresh_token"]).toBe("sealed:11");
    expect(JSON.stringify(stored)).not.toContain("not-real");
  });

  it("Google gave no refresh token and none is on file: failed, with what to do", async () => {
    token = { access_token: "at-not-real", expires_in: 3599 };
    const u = where(await ask("code=c&state=good-state"));
    expect(u.searchParams.get("gmail")).toBe("failed");
    expect(u.searchParams.get("detail")).toMatch(/did not return a refresh token/);
    expect(stored && "refresh_token" in stored).toBe(false);
  });

  it("a later grant without a refresh token keeps the one on file", async () => {
    token = { access_token: "at-not-real", expires_in: 3599 };
    haveRefresh = true;
    const u = where(await ask("code=c&state=good-state"));
    expect(u.searchParams.get("gmail")).toBe("connected");
    expect(stored && "refresh_token" in stored).toBe(false);
  });

  it("a consent address passed on to somebody else (no connect cookie, or another): nothing exchanged or stored; the browser that pressed connect is connected; the cookie is cleared every time", async () => {
    for (const cookie of [undefined, "apn_gconnect=theirs", "other=mine"]) {
      const r = await ask("code=c&state=passed-on-state", cookie);
      expect(where(r).searchParams.get("gmail")).toBe("failed");
      expect(where(r).searchParams.get("detail")).toMatch(/not started from your panel/);
      expect(r.headers.get("set-cookie")).toMatch(/^apn_gconnect=; Path=\/api\/public\/google\/callback; Max-Age=0/);
    }
    expect(calls).toEqual([]);
    const ok = await ask("code=c&state=passed-on-state", "a=1; apn_gconnect=mine");
    expect(where(ok).searchParams.get("gmail")).toBe("connected");
    expect(ok.headers.get("set-cookie")).toMatch(/Max-Age=0/);
  });

  it("the exchange refused: failed, with Google's own reason", async () => {
    token = { error: "invalid_grant", error_description: "Bad Request" };
    const u = where(await ask("code=c&state=good-state"));
    expect(u.searchParams.get("gmail")).toBe("failed");
    expect(u.searchParams.get("detail")).toBe("invalid_grant: Bad Request");
    expect(calls).toEqual(["exchanged"]);
  });
});

describe("back to the page that pressed connect (oauthreturn.ts)", () => {
  it("onboarding: the browser lands on the onboarding step after Gmail, told it connected; the return cookie is cleared", async () => {
    const r = await ask(
      "code=c&state=passed-on-state",
      `apn_gconnect=mine; apn_greturn=${encodeURIComponent("/onboarding?step=boards")}`,
    );
    const u = where(r);
    expect(u.origin).toBe("https://applynow.test");
    expect(u.pathname).toBe("/onboarding");
    expect(u.searchParams.get("step")).toBe("boards");
    expect(u.searchParams.get("gmail")).toBe("connected");
    expect(u.searchParams.get("detail")).toBe("Connected person@example.test");
    expect(r.headers.get("set-cookie")).toMatch(/apn_greturn=; Path=\/api\/public\/google\/callback; Max-Age=0/);
  });

  it("a cancelled consent from onboarding goes back to onboarding too", async () => {
    const u = where(await ask("error=access_denied", "apn_greturn=%2Fonboarding%3Fstep%3Dboards"));
    expect(u.pathname).toBe("/onboarding");
    expect(u.searchParams.get("gmail")).toBe("failed");
  });

  it("never another site: a return cookie naming another host, a scheme or a page not allowed goes to Settings", async () => {
    for (const bad of [
      "//evil.example/x",
      "https://evil.example/onboarding",
      "/\\evil.example",
      "javascript:alert(1)",
      "/admin",
      "/onboarding/../admin",
      "%2F%2Fevil.example",
    ]) {
      const u = where(await ask("code=c&state=good-state", `apn_greturn=${encodeURIComponent(bad)}`));
      expect(u.origin, bad).toBe("https://applynow.test");
      expect(u.pathname, bad).toBe("/settings");
    }
  });
});
