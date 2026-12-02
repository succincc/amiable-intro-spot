/* eslint-disable @typescript-eslint/no-explicit-any */
// Interview scheduling through a controlled calendar (mock stack, fc-mock2):
// the production calendar code (calendar.server.ts) against the local
// Google stand-in (loadtest/e2e/gmailstub.mjs POST /calendar/v3/freeBusy),
// reached only because APN_TEST_STACK=1 names a loopback stand-in
// (testfence.ts googleBase). An interview invitation with times -> the
// mailbox's free/busy read at the stand-in -> times offered that avoid the
// busy blocks -> those times held as "offered" on the profile. Every request
// the code makes is recorded: none may leave loopback.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const STUB = "../../loadtest/e2e/gmailstub.mjs";
let stub: any;
let base = "";
const MAILBOX = "cand-cal@example.test";
const hosts: string[] = [];
const realFetch = globalThis.fetch;

/** The few calls the calendar code makes on its client, answered from memory. */
function fakeDb(row: any, profile: any, prefs: any = null) {
  const q = (table: string) => {
    const api: any = {
      select: () => api,
      eq: () => api,
      limit: () => api,
      maybeSingle: async () => ({
        data: table === "google_tokens" ? row : table === "profile" ? profile : table === "scheduling_prefs" ? prefs : null,
        error: null,
      }),
      single: async () => ({ data: table === "google_tokens" ? row : profile, error: null }),
      update: (patch: any) => ({
        eq: async () => {
          if (table === "profile") Object.assign(profile, patch);
          if (table === "google_tokens") Object.assign(row, patch);
          return { error: null };
        },
      }),
    };
    return api;
  };
  return { from: q };
}

beforeAll(async () => {
  const { makeStub } = await import(/* @vite-ignore */ STUB);
  stub = makeStub();
  await new Promise<void>((r) => stub.server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${stub.server.address().port}`;
  vi.stubEnv("APN_TEST_STACK", "1");
  vi.stubEnv("GOOGLE_CALENDAR_STANDIN_URL", `${base}/calendar/v3`);
  vi.stubEnv("GOOGLE_TOKEN_STANDIN_URL", `${base}/token`);
  vi.stubEnv("SEAL_KEY", "");
  globalThis.fetch = (async (input: any, init?: any) => {
    hosts.push(new URL(typeof input === "string" ? input : input.url).hostname);
    return realFetch(input, init);
  }) as typeof fetch;
});
afterAll(async () => {
  globalThis.fetch = realFetch;
  vi.unstubAllEnvs();
  await new Promise((r) => stub.server.close(r));
});

describe("calendar through the stand-in", () => {
  it("the calendar address is Google's unless a loopback stand-in is named on a test stack", async () => {
    const { calendarApi } = await import("./calendar.server");
    expect(calendarApi()).toBe(`${base}/calendar/v3`);
    vi.stubEnv("APN_TEST_STACK", "");
    expect(calendarApi()).toBe("https://www.googleapis.com/calendar/v3");
    vi.stubEnv("APN_TEST_STACK", "1");
    vi.stubEnv("GOOGLE_CALENDAR_STANDIN_URL", "https://calendar.example.com/v3");
    expect(calendarApi()).toBe("https://www.googleapis.com/calendar/v3");
    vi.stubEnv("GOOGLE_CALENDAR_STANDIN_URL", `${base}/calendar/v3`);
  });

  it("invitation with times -> free/busy at the stand-in -> offered times avoid busy -> held as offered", async () => {
    const { busyBetween, timesFromWindows, timesToOffer } = await import("./calendar.server");
    const now = new Date("2026-12-01T14:00:00Z"); // Tuesday 9:00 Eastern
    // Busy Wednesday 10:00-12:00 and Thursday 14:00-15:00 Eastern.
    const busy = [
      { start: "2026-12-02T15:00:00Z", end: "2026-12-02T17:00:00Z" },
      { start: "2026-12-03T19:00:00Z", end: "2026-12-03T20:00:00Z" },
    ];
    await realFetch(`${base}/_busy`, {
      method: "POST",
      body: JSON.stringify({ email: MAILBOX, busy }),
    });
    const tok = await (
      await realFetch(`${base}/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: `grant_type=authorization_code&code=code-${MAILBOX}`,
      })
    ).json();
    const row = {
      id: 1,
      email: MAILBOX,
      refresh_token: tok.refresh_token,
      access_token: tok.access_token,
      expires_at: new Date(Date.now() + 3_000_000).toISOString(),
    };
    const profile: any = {
      availability: "weekdays between 9am and 5pm",
      timezone: "America/New_York",
      interview_holds: [],
      availability_slots: [
        { day: "2026-12-02", from: 9 * 60, to: 17 * 60, kinds: ["phone", "virtual"] },
        { day: "2026-12-03", from: 9 * 60, to: 17 * 60, kinds: ["phone", "virtual"] },
      ],
    };
    const db = fakeDb(row, profile);

    const read = await busyBetween(db, now, new Date(now.getTime() + 7 * 86_400_000));
    expect(read).toEqual(busy);

    const words = await timesToOffer(db, profile, now);
    expect(words).toBeTruthy();

    const invite =
      "We would like to invite you to a 30-minute phone interview. Are you available Wednesday or Thursday? Please reply with times that work.";
    const offered = await timesFromWindows(
      db,
      profile,
      { text: invite, ref: "msg-interview-1" },
      now,
    );
    expect(offered).toBeTruthy();
    const holds = profile.interview_holds as Array<{
      start: string;
      end: string;
      state: string;
      ref: string;
    }>;
    expect(holds.length).toBeGreaterThan(0);
    for (const h of holds) {
      expect(h.state).toBe("offered");
      expect(h.ref).toBe("msg-interview-1");
      for (const b of busy)
        expect(
          Date.parse(h.start) < Date.parse(b.end) && Date.parse(h.end) > Date.parse(b.start),
        ).toBe(false);
    }
    // The stand-in saw the asks; nothing left loopback.
    expect(stub.freebusy.length).toBeGreaterThanOrEqual(3);
    expect(stub.freebusy.every((f: any) => f.email === MAILBOX)).toBe(true);
    expect(hosts.length).toBeGreaterThan(0);
    expect(hosts.every((h) => h === "127.0.0.1")).toBe(true);
  });

  it("times are offered and named in the person's own zone (scheduling_prefs), not a profile column that does not exist", async () => {
    const { timesToOffer } = await import("./calendar.server");
    const now = new Date("2026-12-01T14:00:00Z");
    const tok = await (
      await realFetch(`${base}/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: `grant_type=authorization_code&code=code-${MAILBOX}`,
      })
    ).json();
    const row = { id: 1, email: MAILBOX, refresh_token: tok.refresh_token, access_token: tok.access_token, expires_at: new Date(Date.now() + 3_000_000).toISOString() };
    // The profile as production has it: no timezone column at all.
    const profile: any = { availability: "weekdays between 9am and 5pm" };
    const pacific = await timesToOffer(fakeDb(row, profile, { timezone: "America/Los_Angeles" }), profile, now);
    const eastern = await timesToOffer(fakeDb(row, profile, null), profile, now);
    const badRow = await timesToOffer(fakeDb(row, profile, { timezone: "Not/AZone" }), profile, now);
    expect(pacific).toMatch(/\((PST|PDT|Pacific[^)]*)\)$/);
    expect(eastern).toMatch(/\((EST|EDT|Eastern[^)]*)\)$/);
    // A row that cannot be relied on narrows nothing and moves no zone: Eastern, as before.
    expect(badRow).toMatch(/\((EST|EDT|Eastern[^)]*)\)$/);
    // The same hours of the day, three hours apart on the clock: the slots themselves moved, not only the label.
    expect(pacific).not.toBe(String(eastern).replace(/\([^)]*\)$/, "").concat(String(pacific).match(/\([^)]*\)$/)?.[0] ?? ""));
  });

  it("a revoked grant: no calendar, no times named, nothing sent anywhere else", async () => {
    const { timesToOffer } = await import("./calendar.server");
    await realFetch(`${base}/_revoke`, {
      method: "POST",
      body: JSON.stringify({ email: MAILBOX }),
    });
    const row = {
      id: 1,
      email: MAILBOX,
      refresh_token: `rt-${MAILBOX}`,
      access_token: null,
      expires_at: new Date(0).toISOString(),
    };
    const profile: any = { availability: "weekdays 9 to 5", timezone: "America/New_York" };
    expect(
      await timesToOffer(fakeDb(row, profile), profile, new Date("2026-12-01T14:00:00Z")),
    ).toBeNull();
    expect(hosts.every((h) => h === "127.0.0.1")).toBe(true);
  });
});
