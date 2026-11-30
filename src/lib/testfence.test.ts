/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { googleBase, isTestEmail, testClaims, testSendAllowed } from "./testfence";
import { purgePerson, LOOSE_TABLES } from "./memberpurge.server";

// ============================================================================
// Test accounts on the server (testfence.ts): no email to a real address,
// no call, no workflow, the mail stand-in only on a test stack at a loopback
// address; and a real account unaffected. Then the owner's removal of a
// person (memberpurge.server.ts) taking the rows with no reference to the
// login and the person's files before the login.
// ============================================================================

describe("which accounts are test accounts", () => {
  it("reserved test domains and listed ones", () => {
    for (const e of [
      "a@example.test",
      "b@x.example",
      "c@y.invalid",
      "d@example.com",
      "e@example.net",
      "f@example.org",
      "g@dev.localhost",
      "Ann <h@example.test>",
    ])
      expect(isTestEmail(e, {})).toBe(true);
    for (const e of [
      "a@gmail.com",
      "b@examples.com",
      "c@example.co",
      "d@testing.com",
      "e@company.test.com",
      "",
      null,
      "nobody",
    ])
      expect(isTestEmail(e as any, {})).toBe(false);
    expect(isTestEmail("q@corp.dev", { TEST_ACCOUNT_DOMAINS: "corp.dev" })).toBe(true);
    expect(isTestEmail("q@corp.dev", {})).toBe(false);
    expect(isTestEmail("one@gmail.com", { TEST_ACCOUNT_EMAILS: "one@gmail.com" })).toBe(true);
    expect(testClaims({ email: "p@example.test" }, {})).toBe(true);
    expect(testClaims({ email: "p@gmail.com" }, {})).toBe(false);
    expect(testClaims(undefined, {})).toBe(false);
  });
  it("a test account sends only to test addresses; a real account is not asked", () => {
    expect(testSendAllowed(true, ["hr@example.test"], {})).toBe(true);
    expect(testSendAllowed(true, ["hr@example.test, boss@realco.com"], {})).toBe(false);
    expect(testSendAllowed(true, ["Recruiter <jobs@realco.com>"], {})).toBe(false);
    expect(testSendAllowed(true, [], {})).toBe(false);
    expect(testSendAllowed(false, ["jobs@realco.com"], {})).toBe(true);
  });
  it("the stand-in is used only on a test stack and only at a loopback address", () => {
    const real = "https://gmail.googleapis.com/gmail/v1/users/me";
    expect(
      googleBase(real, "GMAIL_STANDIN_URL", {
        GMAIL_STANDIN_URL: "http://127.0.0.1:56813/gmail/v1/users/me",
      }),
    ).toBe(real);
    expect(
      googleBase(real, "GMAIL_STANDIN_URL", {
        APN_TEST_STACK: "1",
        GMAIL_STANDIN_URL: "https://evil.example.com/x",
      }),
    ).toBe(real);
    expect(
      googleBase(real, "GMAIL_STANDIN_URL", {
        APN_TEST_STACK: "1",
        GMAIL_STANDIN_URL: "http://127.0.0.1:56813/gmail/v1/users/me/",
      }),
    ).toBe("http://127.0.0.1:56813/gmail/v1/users/me");
    expect(googleBase(real, "GMAIL_STANDIN_URL", { APN_TEST_STACK: "1" })).toBe(real);
  });
});

// A session's rows, as the send and call paths read them.
function session(email: string, tokenEmail = email) {
  const rows: Record<string, any> = {
    profile: { id: 1, email },
    google_tokens: {
      id: 1,
      email: tokenEmail,
      refresh_token: "r",
      access_token: "a",
      expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    },
    call_keys: { id: 1, voice_key: "k", phone_token: "p" },
  };
  const from = (t: string) => {
    const q: any = {
      select: () => q,
      eq: () => q,
      limit: () => q,
      update: () => q,
      maybeSingle: async () => ({ data: rows[t] ?? null, error: null }),
      then: (r: any) => r({ data: [], error: null }),
    };
    return q;
  };
  return { from, auth: { getUser: async () => ({ data: { user: { email } } }) } };
}

describe("sending, calling: refused for a test account, unchanged for a real one", () => {
  const calls: string[] = [];
  beforeEach(() => {
    calls.length = 0;
    vi.stubGlobal("fetch", async (u: any) => {
      calls.push(String(u));
      return new Response(JSON.stringify({ id: "m1", emailAddress: "me@x" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("a test account's reply to a real address is refused before anything leaves", async () => {
    const { sendReply, sendWithAttachment } = await import("./gmail.server");
    const r = await sendReply(session("cand@example.test"), {
      to: "recruiter@realco.com",
      subject: "Hi",
      body: "x",
    });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/test account/i);
    const a = await sendWithAttachment(session("cand@example.test"), {
      to: "hr@example.test",
      cc: "boss@realco.com",
      subject: "s",
      body: "b",
      attachment: { filename: "a.ics", mime: "text/calendar", base64: "QQ==" },
    });
    expect(a.ok).toBe(false);
    expect(calls).toEqual([]);
  });
  it("a profile on a test domain is enough, even with a real-looking mailbox", async () => {
    const { sendReply } = await import("./gmail.server");
    const r = await sendReply(session("cand@example.test", "someone@gmail.com"), {
      to: "recruiter@realco.com",
      subject: "Hi",
      body: "x",
    });
    expect(r.ok).toBe(false);
    expect(calls).toEqual([]);
  });
  it("a test account's reply to a test address goes to the stand-in on a test stack", async () => {
    vi.stubEnv("APN_TEST_STACK", "1");
    vi.stubEnv("GMAIL_STANDIN_URL", "http://127.0.0.1:56813/gmail/v1/users/me");
    const { sendReply } = await import("./gmail.server");
    const r = await sendReply(session("cand@example.test"), {
      to: "recruiter@employer.example.test",
      subject: "Hi",
      body: "x",
    });
    expect(r.ok).toBe(true);
    expect(calls).toEqual(["http://127.0.0.1:56813/gmail/v1/users/me/messages/send"]);
  });
  it("a real account is unaffected: its reply goes to Gmail itself", async () => {
    vi.stubEnv("APN_TEST_STACK", "1");
    vi.stubEnv("GMAIL_STANDIN_URL", "https://attacker.example.net/x");
    const { sendReply } = await import("./gmail.server");
    const r = await sendReply(session("person@gmail.com"), {
      to: "recruiter@realco.com",
      subject: "Hi",
      body: "x",
    });
    expect(r.ok).toBe(true);
    expect(calls).toEqual(["https://gmail.googleapis.com/gmail/v1/users/me/messages/send"]);
  });
  it("a test account places no call", async () => {
    const { runCalls } = await import("./dial.server");
    const r = await runCalls(session("cand@example.test"));
    expect(r).toMatchObject({ state: "test account", placed: 0 });
    expect(calls).toEqual([]);
  });
});

describe("removing a person takes everything of theirs", () => {
  function admin(opts: { files?: Record<string, string[]>; failTable?: string } = {}) {
    const deleted: Array<[string, string]> = [];
    const removed: string[] = [];
    const listed = opts.files ?? {
      artifacts: ["u/P/resume/abc.pdf"],
      archive: ["P/2026.jsonl.gz"],
    };
    return {
      deleted,
      removed,
      from: (t: string) => ({
        delete: () => ({
          eq: async (_c: string, v: string) => {
            if (t === opts.failTable) return { error: { message: "permission denied" } };
            if (t === "posting_seen")
              return { error: { message: 'relation "public.posting_seen" does not exist' } };
            deleted.push([t, v]);
            return { error: null, count: 2 };
          },
        }),
      }),
      storage: {
        from: (b: string) => ({
          list: async (dir: string) => {
            const files = (listed[b] ?? []).filter((f) => f.startsWith(`${dir}/`));
            const here = new Map<string, boolean>();
            for (const f of files) {
              const rest = f.slice(dir.length + 1);
              const [head, ...more] = rest.split("/");
              here.set(head!, more.length === 0);
            }
            return {
              data: [...here].map(([name, file]) => ({ name, id: file ? "x" : null })),
              error: null,
            };
          },
          remove: async (paths: string[]) => {
            removed.push(...paths.map((p) => `${b}:${p}`));
            return { error: null };
          },
        }),
      },
    };
  }
  it("loose rows and files first, then the login", async () => {
    const a = admin({
      files: {
        artifacts: ["u/P/resume/abc.pdf", "u/P/tailored/t1.pdf"],
        archive: ["P/2026.jsonl.gz"],
      },
    });
    const order: string[] = [];
    const r = await purgePerson(a, "P", async (id) => {
      order.push(`login:${id}`, `rows:${a.deleted.length}`, `files:${a.removed.length}`);
      return { error: null };
    });
    expect(r.ok).toBe(true);
    expect(a.deleted.map(([t]) => t)).toEqual(LOOSE_TABLES.filter((t) => t !== "posting_seen"));
    expect(a.deleted.every(([, v]) => v === "P")).toBe(true);
    expect(a.removed.sort()).toEqual([
      "archive:P/2026.jsonl.gz",
      "artifacts:u/P/resume/abc.pdf",
      "artifacts:u/P/tailored/t1.pdf",
    ]);
    expect(order).toEqual(["login:P", "rows:2", "files:3"]);
  });
  it("a row that cannot be removed keeps the login, and says why", async () => {
    let asked = false;
    const r = await purgePerson(admin({ failTable: "assessments" }), "P", async () => {
      asked = true;
      return { error: null };
    });
    expect(r.ok).toBe(false);
    expect(asked).toBe(false);
    expect(r.problems.join(" ")).toMatch(/assessments/);
  });
  it("a login that cannot be deleted is reported", async () => {
    const r = await purgePerson(admin(), "P", async () => ({
      error: { message: "Database error deleting user" },
    }));
    expect(r.ok).toBe(false);
    expect(r.problems).toEqual(["Database error deleting user"]);
  });
});
