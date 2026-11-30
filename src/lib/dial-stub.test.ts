/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";

// ============================================================================
// The live call, end to end, against a deterministic stub of the voice
// service: no real call is placed and nothing leaves this process. The stub
// takes the call exactly as dial.server.ts places it (the opening and the
// facts it sends), plays the assistant with caller.ts (the deterministic
// model of the brief) against a scripted employer, and answers the
// read-back with the transcript in the service's own shape.
// ============================================================================

const mail: Array<{ subject: string; body: string; ics?: boolean }> = [];
vi.mock("@/lib/gmail.server", () => ({
  sendToSelf: async (_s: unknown, subject: string, body: string) => {
    mail.push({ subject, body });
    return { ok: true };
  },
  sendWithAttachment: async (_s: unknown, m: { subject: string; body: string }) => {
    mail.push({ subject: m.subject, body: m.body, ics: true });
    return { ok: true };
  },
  ownAddress: async () => "owner@example.test",
}));
let busy: Array<{ start: string; end: string }> = [];
vi.mock("@/lib/calendar.server", () => ({ busyBetween: async () => busy }));
vi.mock("@/lib/sealed", () => ({ openOrNull: async (v: unknown) => v }));

const { runCalls } = await import("./dial.server");
const { reply, start } = await import("./caller");
const { cleanHolds } = await import("./availability");

// --- a small in-memory database, as PostgREST answers ----------------------
function fakeDb(tables: Record<string, any[]>) {
  const from = (name: string) => {
    const rows = (tables[name] ??= []);
    const filters: Array<(r: any) => boolean> = [];
    let patch: any = null;
    let cap = Infinity;
    const run = () => {
      const hit = rows.filter((r) => filters.every((f) => f(r)));
      if (patch) {
        for (const r of hit) Object.assign(r, structuredClone(patch));
        return { data: hit, error: null };
      }
      return { data: hit.slice(0, cap).map((r) => structuredClone(r)), error: null };
    };
    const q: any = {
      select: () => q,
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
      is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), q),
      not: (c: string, _op: string, v: unknown) => (filters.push((r) => (r[c] ?? null) !== v), q),
      gte: (c: string, v: string) => (filters.push((r) => String(r[c] ?? "") >= v), q),
      in: (c: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[c])), q),
      order: () => q,
      limit: (n: number) => ((cap = n), q),
      update: (p: any) => ((patch = p), q),
      maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
      then: (ok: any, bad: any) => Promise.resolve(run()).then(ok, bad),
    };
    return q;
  };
  return { from, tables };
}

// --- the voice service, as a deterministic stub ----------------------------
type Turn = { say: string; interrupt?: boolean };
const NOW = new Date("2026-12-01T15:30:00Z"); // a Tuesday, 10:30 in New York
const ZONE = "America/New_York";
function voiceStub(db: ReturnType<typeof fakeDb>, scripts: Record<string, Turn[]>) {
  const placed: Array<{ to: string; vars: Record<string, string> }> = [];
  const calls = new Map<string, { job: any; vars: Record<string, string> }>();
  const patched: unknown[] = [];
  const fetcher = async (url: string, init: any) => {
    const path = url.replace("https://api.elevenlabs.io/v1/convai", "");
    const body = init?.body ? JSON.parse(init.body) : undefined;
    const json = (j: unknown, status = 200) => ({ status, json: async () => j });
    if (path === "/agents/create") return json({ agent_id: "agent-1" });
    if (init?.method === "PATCH") return patched.push(body), json({ agent_id: "agent-1" });
    if (path === "/phone-numbers") return json({ phone_number_id: "line-1" });
    if (path === "/twilio/outbound-call") {
      const id = `conv-${placed.length + 1}`;
      const job = db.tables["jobs"]!.find((j) => `+1${String(j.phone).replace(/\D/g, "")}` === body.to_number);
      placed.push({ to: body.to_number, vars: body.conversation_initiation_client_data.dynamic_variables });
      calls.set(id, { job, vars: body.conversation_initiation_client_data.dynamic_variables });
      return json({ success: true, conversation_id: id });
    }
    const m = path.match(/^\/conversations\/(.+)$/);
    if (m) {
      const c = calls.get(decodeURIComponent(m[1]!))!;
      // The assistant's open times are the ones held for this employer when the call was placed.
      const offered = cleanHolds(db.tables["profile"]![0].interview_holds, NOW).filter((h) => h.ref === c.job.id && h.state === "offered");
      const me: any = { full_name: c.vars["applicant_name"], phone: c.vars["callback_number"], resume_text: db.tables["profile"]![0].resume_text, earliest_start: c.vars["start"] === "ask directly" ? null : c.vars["start"], availability: c.vars["availability"] === "ask directly" ? null : c.vars["availability"], work_authorized: /authorized/.test(c.vars["work_authorized"]!) ? "Yes" : null };
      const open = offered.length ? c.vars["open_times"]! : null;
      let call = start(c.job, me, open, { zone: ZONE, now: NOW.toISOString(), slots: offered });
      // What the service sent as the first message is what the assistant said first.
      call.lines[0]!.said = c.vars["opening"]!;
      const transcript: Array<{ role: string; message: string; interrupted?: boolean }> = [{ role: "agent", message: call.lines[0]!.said }];
      for (const turn of scripts[c.job.id] ?? []) {
        if (call.stage === "done") break;
        if (turn.interrupt) {
          // Barge-in: the assistant stops mid-sentence; what was not said is not said.
          const last = transcript.at(-1)!;
          last.message = `${last.message.split(" ").slice(0, 8).join(" ")} -`;
          last.interrupted = true;
        }
        transcript.push({ role: "user", message: turn.say });
        call = reply(call, turn.say, c.job, me);
        if (call.lines.at(-1)?.who === "assistant") transcript.push({ role: "agent", message: call.lines.at(-1)!.said });
      }
      return json({ status: "done", transcript, analysis: { transcript_summary: `outcome ${call.outcome}` } });
    }
    return json({ error: "unknown" }, 404);
  };
  return { fetcher, placed, patched };
}

const RESUME = "Helped customers on a busy sales floor and kept inventory counts accurate for two years.";
function world(over: { profile?: any; keys?: any; jobs?: any[]; marks?: any[] } = {}) {
  return fakeDb({
    profile: [
      {
        id: 1,
        full_name: "Sam Sample",
        phone: "(732) 555-0100",
        resume_text: RESUME,
        timezone: ZONE,
        calls_enabled: true,
        autopilot: true,
        calls_min_score: 7,
        // At the column defaults and never confirmed: not the call's to state.
        work_authorized: "Yes",
        earliest_start: "Immediately",
        availability: null,
        availability_slots: [
          { day: "2026-12-03", from: 14 * 60, to: 16 * 60, kinds: ["in_person"] },
          { day: "2026-12-04", from: 10 * 60, to: 13 * 60, kinds: ["in_person"] },
        ],
        interview_holds: [],
        ...over.profile,
      },
    ],
    call_keys: [{ id: 1, voice_key: "k", voice_id: "v", phone_sid: "s", phone_token: "t", phone_number: "(732) 555-0199", agent_id: null, phone_id: null, call_jurisdiction: "CA", ...over.keys }],
    jobs: over.jobs ?? [
      { id: "job-a", title: "Sales Associate", company: "Example Office Supply", location: "Exampleton, NJ", description: "• Experience helping customers and managing inventory on the sales floor", phone: "732-555-0111", status: "applied", call_state: null, score: 9, applied_at: "2026-11-30T12:00:00Z" },
    ],
    review_marks: over.marks ?? [],
  });
}

const lines = (note: string) => note.split("\n").filter((l) => /^(ASSISTANT|THEM): /.test(l));
const assistant = (note: string) => lines(note).filter((l) => l.startsWith("ASSISTANT: ")).map((l) => l.slice(11));

async function placeAndReadBack(db: ReturnType<typeof fakeDb>, scripts: Record<string, Turn[]>) {
  const stub = voiceStub(db, scripts);
  vi.stubGlobal("fetch", stub.fetcher);
  const first = await runCalls(db, NOW);
  const second = await runCalls(db, new Date(NOW.getTime() + 10 * 60_000));
  vi.unstubAllGlobals();
  return { stub, first, second };
}

beforeEach(() => {
  mail.length = 0;
  // Friday 10:00 to 11:00 in New York is taken on the calendar.
  busy = [{ start: "2026-12-04T15:00:00Z", end: "2026-12-04T16:00:00Z" }];
});

describe("the live call, against a deterministic stub of the voice service", () => {
  it("discloses once, at the start, with the recording notice the jurisdiction calls for; never introduces itself again; agrees only to an offered time", async () => {
    const db = world();
    const { stub, first, second } = await placeAndReadBack(db, {
      "job-a": [
        { say: "Hold on, let me get the manager." },
        { say: "Hi, this is Dana, the manager." },
        { say: "Could he come in Friday at 10 am for an interview?" },
        { say: "Okay, Thursday at 2 pm works for an interview then." },
        { say: "Ask for Dana." },
      ],
    });
    expect(first).toMatchObject({ state: "done", placed: 1 });
    expect(second).toMatchObject({ read: 1, booked: 1 });

    // The opening the service was given: the one disclosure, then the notice (CA: every party must agree).
    const vars = stub.placed[0]!.vars;
    expect(vars["opening"]).toMatch(/^Hi, this is an automated assistant calling on behalf of Sam Sample\b/);
    expect(vars["opening"]).toContain("The call is recorded and transcribed; just say if you'd rather it wasn't.");
    // Only confirmed facts: the defaults nobody confirmed are not the call's to state.
    expect([vars["work_authorized"], vars["start"], vars["availability"]]).toEqual(["ask directly", "ask directly", "ask directly"]);
    // Times inside the marked windows and clear of the calendar: Friday 10:00 is busy, so not offered.
    expect(vars["open_times"]).toMatch(/Thursday, December 3 at 2:00\sPM/);
    expect(vars["open_times"]).not.toMatch(/December 4 at 10:00/);

    const note = String(db.tables["jobs"]![0].call_note);
    const said = assistant(note);
    console.log(`\n--- stub transcript (CA, transfer, a time not offered, then one that is) ---\n${lines(note).join("\n")}\n`);
    // Disclosed in the first line; once more, briefly, only to the new person after the hold.
    expect(said[0]).toBe(vars["opening"]);
    expect(said.filter((s) => /automated assistant/.test(s)).length).toBe(2);
    expect(said[2]).toMatch(/^Hi, I'm an automated assistant calling on behalf of Sam Sample\. /);
    expect(said.slice(1).some((s) => s.includes(vars["opening"]!))).toBe(false);
    // Never the applicant, and no sentence said twice.
    expect(said.join(" ")).not.toMatch(/\b(I applied|my experience|my resume|I can start|I'm Sam)\b/i);
    expect(new Set(said).size).toBe(said.length);
    // Friday 10 am was refused, Thursday 2 pm agreed.
    expect(said[3]).toMatch(/^That time isn't one Sam has open/);
    expect(said[4]).toMatch(/^(?:Great, t|T)hat works\. Sam will confirm it with you directly/);

    // The agreed time is booked on the owner's calendar of windows, and sent with a calendar file.
    const holds = cleanHolds(db.tables["profile"]![0].interview_holds, NOW);
    expect(holds.filter((h) => h.ref === "job-a" && h.state === "booked").map((h) => h.start)).toEqual(["2026-12-03T19:00:00.000Z"]);
    expect(mail.filter((m) => m.ics).map((m) => m.subject)).toEqual([expect.stringMatching(/^ApplyNow: a time was agreed on the phone/)]);
  });

  it("a time the owner did not offer is never booked, and the owner is told it was only mentioned", async () => {
    const db = world({ profile: { availability_slots: [] } });
    const { stub } = await placeAndReadBack(db, { "job-a": [{ say: "Speaking." }, { say: "Have him come in Thursday at 2 pm for an interview." }, { say: "Okay." }] });
    expect(stub.placed[0]!.vars["open_times"]).toMatch(/^none are open/);
    const said = assistant(String(db.tables["jobs"]![0].call_note));
    expect(said.join(" ")).not.toMatch(/That works/);
    expect(cleanHolds(db.tables["profile"]![0].interview_holds, NOW).filter((h) => h.state === "booked")).toEqual([]);
    expect(mail.map((m) => m.subject)).toEqual([expect.stringMatching(/^ApplyNow: a time was mentioned on a call that you did not offer/)]);
    expect(mail.some((m) => m.ics)).toBe(false);
  });

  it("ends the call when the employer does not want it recorded", async () => {
    const db = world();
    await placeAndReadBack(db, { "job-a": [{ say: "I don't want this call recorded." }, { say: "Hello?" }] });
    const note = String(db.tables["jobs"]![0].call_note);
    const said = assistant(note);
    expect(said.at(-1)).toMatch(/^Of course\. I'll end the call now\. Sam can be reached at \(732\) 555-0100\./);
    expect(lines(note).at(-1)).toMatch(/^ASSISTANT: /);
    expect(note).toMatch(/outcome no_consent/);
  });

  it("stops when talked over, and answers what was said without starting again", async () => {
    const db = world();
    await placeAndReadBack(db, { "job-a": [{ say: "Speaking." }, { say: "Sorry, what's the name on the application?", interrupt: true }, { say: "Is he authorized to work here?" }] });
    const note = String(db.tables["jobs"]![0].call_note);
    console.log(`\n--- stub transcript (barge-in, an unconfirmed fact asked) ---\n${lines(note).join("\n")}\n`);
    const said = assistant(note);
    expect(said[1]).toMatch(/ -$/);
    expect(said[2]).toBe("The name on the application is Sam Sample.");
    // The cut sentence is not started over.
    expect(said.slice(2).some((s) => /strong fit/.test(s))).toBe(false);
    // Work authorization at its default, never confirmed: not stated on the call.
    expect(said[3]).toBe("Sam can answer that directly.");
  });

  it("states a fact the person confirmed, and gives the plain notice where one party's consent is the rule", async () => {
    const db = world({ keys: { call_jurisdiction: "TX" }, marks: [{ item: "fact:work_authorized", state: "confirmed", value: "Yes" }] });
    const { stub } = await placeAndReadBack(db, { "job-a": [{ say: "Speaking." }, { say: "Is he authorized to work here?" }] });
    expect(stub.placed[0]!.vars["opening"]).toContain("The call is recorded and transcribed. ");
    expect(stub.placed[0]!.vars["opening"]).not.toContain("rather it wasn't");
    expect(assistant(String(db.tables["jobs"]![0].call_note)).at(-1)).toBe("Yes, authorized to work in the US.");
  });

  it("with no jurisdiction in the call setup, the strictest notice", async () => {
    const db = world({ keys: { call_jurisdiction: null } });
    const { stub } = await placeAndReadBack(db, { "job-a": [{ say: "Not interested, thanks." }] });
    expect(stub.placed[0]!.vars["opening"]).toContain("just say if you'd rather it wasn't");
  });

  it("brings an assistant set up from an older brief up to date before it calls, and calls nobody while calls or autopilot are off", async () => {
    const db = world({ keys: { agent_id: "agent-old", phone_id: "line-old", agent_version: "v1-old" } });
    const { stub } = await placeAndReadBack(db, { "job-a": [{ say: "Not interested." }] });
    expect(stub.patched.length).toBe(1);
    expect(JSON.stringify(stub.patched[0])).toContain("disable_first_message_interruptions");
    expect(db.tables["call_keys"]![0].agent_version).toMatch(/^v2-/);

    for (const off of [{ calls_enabled: false }, { autopilot: false }]) {
      const quiet = world({ profile: off });
      const s = await placeAndReadBack(quiet, {});
      expect(s.stub.placed.length).toBe(0);
      expect(s.first.state).toBe("off");
    }
  });
});
