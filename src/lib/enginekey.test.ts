// The engine's key on the routes under /api/public (30 Nov 2026).
//
// Isolated: the database client, the per-person scope and fetch are all
// stand-ins, so no mailbox is read, no GitHub job is woken and no message is
// sent. What is proved: without the key the clock route answers 401 before
// it so much as loads the database client; with the key it does its work.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const touched: string[] = [];

vi.mock("@/integrations/supabase/client.server", () => {
  touched.push("database client loaded");
  // Every turn's claim finds nothing due: the heartbeat update matches no row.
  type Chain = {
    update: () => Chain;
    eq: () => Chain;
    lt: () => Chain;
    select: () => Promise<unknown>;
  };
  const chain: Chain = {
    update: () => chain,
    eq: () => chain,
    lt: () => chain,
    select: async () => {
      touched.push("heartbeat claimed");
      return { data: [], error: null };
    },
  };
  return { supabaseAdmin: { from: () => chain } };
});
vi.mock("@/lib/scope.server", () => ({
  forUser: () => ({}),
  everyone: async () => {
    touched.push("people listed");
    return [];
  },
}));

import { engineKeyOk, unauthorized } from "./enginekey.server";

const KEY = "test-key-0123456789abcdef";
const withKey = (k?: string, body?: unknown) =>
  new Request("https://applynow.test/api/public/cron/tick", {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(k === undefined ? {} : { "x-engine-key": k }),
      "Content-Type": "application/json",
    },
    body: body === undefined ? null : JSON.stringify(body),
  });

describe("engineKeyOk", () => {
  it("accepts only the exact key", () => {
    expect(engineKeyOk(new Headers({ "x-engine-key": KEY }), KEY)).toBe(true);
    expect(engineKeyOk(new Headers({ "x-engine-key": KEY + "x" }), KEY)).toBe(false);
    expect(engineKeyOk(new Headers({ "x-engine-key": KEY.slice(0, -1) }), KEY)).toBe(false);
    expect(engineKeyOk(new Headers({ "x-engine-key": KEY.toUpperCase() }), KEY)).toBe(false);
    expect(engineKeyOk(new Headers({}), KEY)).toBe(false);
    expect(engineKeyOk(new Headers({ "x-engine-key": "" }), KEY)).toBe(false);
  });
  it("refuses everything when the server holds no key", () => {
    expect(engineKeyOk(new Headers({ "x-engine-key": "" }), "")).toBe(false);
    expect(engineKeyOk(new Headers({ "x-engine-key": "anything" }), undefined)).toBe(false);
    expect(engineKeyOk(new Headers({}), "")).toBe(false);
  });
  it("does not read the key from the address", () => {
    const r = new Request(`https://applynow.test/api/public/cron/tick?x-engine-key=${KEY}`);
    expect(engineKeyOk(r.headers, KEY)).toBe(false);
  });
  it("answers 401 with nothing about what is there", async () => {
    const r = unauthorized();
    expect(r.status).toBe(401);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.text()).toBe("Unauthorized");
  });
});

describe("the clock route (cron/tick)", () => {
  const fetched: string[] = [];
  let handlers: {
    GET: (c: { request: Request }) => Promise<Response>;
    POST: (c: { request: Request }) => Promise<Response>;
  };

  beforeEach(async () => {
    touched.length = 0;
    fetched.length = 0;
    vi.stubEnv("ENGINE_API_KEY", KEY);
    vi.stubEnv("GITHUB_TOKEN", "not-a-real-token");
    vi.stubEnv("GITHUB_REPO", "nobody/nothing");
    vi.stubGlobal("fetch", async (url: string) => {
      fetched.push(String(url));
      return new Response(null, { status: 204 });
    });
    const { Route } = await import("@/routes/api/public/cron/tick");
    handlers = (Route as unknown as { options: { server: { handlers: typeof handlers } } }).options
      .server.handlers;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  for (const [what, req] of [
    ["GET without a key", () => withKey()],
    ["GET with a wrong key", () => withKey("wrong-key-0123456789abcdef")],
    ["POST without a key", () => withKey(undefined, { patient: true })],
    [
      "POST with an empty key",
      () => withKey("", { patient: true, rest: true, shard: 0, shards: 3 }),
    ],
    ["POST with a wrong key", () => withKey(KEY + "0", { patient: true })],
  ] as const) {
    it(`${what}: 401, nothing touched`, async () => {
      const r = req();
      const res = await (r.method === "GET" ? handlers.GET : handlers.POST)({ request: r });
      expect(res.status).toBe(401);
      expect(touched).not.toContain("heartbeat claimed");
      expect(touched).not.toContain("people listed");
      expect(fetched).toEqual([]);
    });
  }

  it("refuses even the right header when the server holds no key", async () => {
    vi.stubEnv("ENGINE_API_KEY", "");
    const res = await handlers.POST({ request: withKey("", { patient: true }) });
    expect(res.status).toBe(401);
    expect(touched).not.toContain("heartbeat claimed");
    expect(fetched).toEqual([]);
  });

  it("with the key: the turns are claimed (here none is due) and nothing is sent", async () => {
    const res = await handlers.POST({ request: withKey(KEY, { patient: true }) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; mail: string; watch: string };
    expect(body.ok).toBe(true);
    expect(body.watch).toBe("not due");
    expect(body.mail).toBe("not due");
    expect(touched).toContain("heartbeat claimed");
    expect(fetched).toEqual([]);
  });

  it("a GET with the key is answered too", async () => {
    const res = await handlers.GET({ request: withKey(KEY) });
    expect(res.status).toBe(200);
    expect(touched).toContain("heartbeat claimed");
  });
});

describe("every route under /api/public", () => {
  const root = join(__dirname, "../routes/api/public");
  const files = readdirSync(root, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(".ts"));
  // Public by design, each with its own guard: a sign-up request (rate
  // limited, creates nothing until the owner approves), Google's return
  // from consent (the sealed state names the person), a job platform's
  // return from consent (accounts/callback.ts: an HMAC-signed, expiring state
  // matched to this browser's one-time cookie, then an approved-member check;
  // proven in "the platform callback's own guard" below) and the OAuth client
  // metadata document (static, no data, nothing written).
  const open = new Set(["access/request.ts", "google/callback.ts", "accounts/callback.ts", "oauth-client-metadata.ts"]);

  it("are the ones this test knows", () => {
    expect(files.sort()).toEqual(
      [
        "access/request.ts",
        "accounts/callback.ts",
        "accounts/token.ts",
        "cron/seal.ts",
        "cron/sweep.ts",
        "cron/tick.ts",
        "email/ingest.ts",
        "email/outreach.ts",
        "email/summary.ts",
        "email/sync.ts",
        "email/verify-code.ts",
        "email/verify-link.ts",
        "google/callback.ts",
        "oauth-client-metadata.ts",
      ].sort(),
    );
  });

  for (const f of files.filter((f) => !open.has(f))) {
    it(`${f}: every handler asks for the engine's key first`, () => {
      const src = readFileSync(join(root, f), "utf8");
      const handlers = [
        ...src.matchAll(
          /\b(GET|POST|PUT|PATCH|DELETE): async \(\{ request \}\) => \{\n([\s\S]*?)\n/g,
        ),
      ];
      expect(handlers.length).toBeGreaterThan(0);
      for (const h of handlers) {
        const body = src.slice(h.index!, h.index! + 400);
        const lines = body.split("\n").slice(1, 3).join("\n");
        expect(lines, `${f} ${h[1]}`).toMatch(
          /engineKeyOk\(request\.headers\)\) return unauthorized\(\)/,
        );
      }
      expect(src).not.toMatch(/!== expected/);
    });
  }
});

describe("the platform callback's own guard (accounts/callback.ts)", () => {
  const src = readFileSync(join(__dirname, "../routes/api/public/accounts/callback.ts"), "utf8");
  it("refuses without a code and a state, and without this browser's one-time cookie matching the state", () => {
    expect(src).toMatch(/if \(!code \|\| !state\) return back\(false/);
    expect(src).toMatch(/cookieData\.state !== state/);
  });
  it("checks the signed state before naming anybody, and names only an approved member, never by the act-as header", () => {
    const verified = src.indexOf("const verified = await verifyFn(state);");
    const named = src.indexOf("memberNamed(everybody, verified.userId)");
    expect(verified).toBeGreaterThan(-1);
    expect(named).toBeGreaterThan(verified);
    expect(src).not.toMatch(/x-act-as|personFor\(/);
  });
  it("seals the platform's tokens before they are stored, and never stores application submission as enabled", () => {
    expect(src).toMatch(/sealFn\(token\.access_token, "external_account_connections\.access_token"\)/);
    expect(src).toMatch(/apply_enabled: false/);
  });
});

describe("the OAuth client metadata document (oauth-client-metadata.ts)", () => {
  const src = readFileSync(join(__dirname, "../routes/api/public/oauth-client-metadata.ts"), "utf8");
  it("reads no database and no secret", () => {
    expect(src).not.toMatch(/supabase|client\.server|process\.env\[?["'][A-Z_]*(SECRET|KEY|TOKEN)/);
  });
});
