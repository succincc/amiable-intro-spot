/* eslint-disable @typescript-eslint/no-explicit-any */
import fs from "node:fs";

import { describe, expect, it } from "vitest";

import {
  buildFeed,
  canStart,
  journeySteps,
  placeOnFile,
  startPreconditions,
  stillToAdd,
  type JourneyFacts,
} from "./journey";
import { readActivity, readJourney, recordHandled, setRunning } from "./journey.server";
import { STATEMENT_LABELS } from "./questionnaire";

// ---------------------------------------------------------------------------
// A database with several people in it, read the way row-level security
// leaves it to a signed-in session: every table answers with the session's
// own rows only. A query the server function sends is answered as PostgREST
// would (the filters it uses), so what comes back is whatever the function's
// own query reaches inside that person's rows.
// ---------------------------------------------------------------------------
type Row = Record<string, any>;
type Store = Record<string, Row[]>;

function sessionOf(store: Store, me: string, standing: Record<string, string> = {}) {
  const writes: Array<{ table: string; patch: Row; ids: string[] }> = [];
  const query = (table: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    let patch: Row | null = null;
    let head = false;
    let counting = false;
    let returning = false;
    let limit = Infinity;
    let from = 0;
    let orderBy: { col: string; asc: boolean } | null = null;
    const own = () => (store[table] ??= []).filter((r) => r["user_id"] === me);
    const exec = async (single: boolean) => {
      const hit = own().filter((r) => filters.every((f) => f(r)));
      if (patch) {
        for (const r of hit) Object.assign(r, patch);
        writes.push({ table, patch, ids: hit.map((r) => String(r["id"])) });
        return { data: returning ? hit.map((r) => ({ ...r })) : null, error: null };
      }
      let out = [...hit];
      if (orderBy) {
        const { col, asc } = orderBy;
        out.sort((a, b) => (String(a[col] ?? "") < String(b[col] ?? "") ? -1 : 1) * (asc ? 1 : -1));
      }
      out = out.slice(from, Math.min(out.length, from + limit));
      if (head) return { data: null, count: hit.length, error: null };
      if (single) return { data: out[0] ? { ...out[0] } : null, error: null };
      return { data: out.map((r) => ({ ...r })), count: counting ? hit.length : null, error: null };
    };
    const q: any = {
      select: (_cols?: string, o?: { count?: string; head?: boolean }) => {
        if (patch) returning = true;
        if (o?.head) head = true;
        if (o?.count) counting = true;
        return q;
      },
      update: (p: Row) => {
        patch = p;
        return q;
      },
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
      neq: (c: string, v: unknown) => (filters.push((r) => r[c] !== v), q),
      in: (c: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[c])), q),
      // PostgREST's or=(a.like.x*,b.eq.y): the forms the Questions page's read uses (questionspage.server.ts).
      // PostgREST's or=(…): the forms the panel's reads use (questionspage.server.ts, journey.server.ts),
      // including in.(…), is.null, not.is.null and nested and(…) groups.
      or: (expr: string) => (filters.push((r) => pgOr(expr, r)), q),
      gte: (c: string, v: string) => (filters.push((r) => r[c] != null && String(r[c]) >= v), q),
      is: (c: string, v: unknown) => (
        filters.push((r) => (v === null ? r[c] == null : r[c] === v)),
        q
      ),
      order: (col: string, o?: { ascending?: boolean }) => (
        (orderBy = { col, asc: o?.ascending !== false }),
        q
      ),
      limit: (n: number) => ((limit = n), q),
      range: (a: number, b: number) => ((from = a), (limit = b - a + 1), q),
      maybeSingle: () => exec(true),
      then: (ok: any, bad: any) => exec(false).then(ok, bad),
    };
    return q;
  };
  return {
    writes,
    db: {
      from: query,
      rpc: async (fn: string) =>
        fn === "request_access"
          ? { data: standing[me] ?? "approved", error: null }
          : { data: null, error: { message: `function ${fn} does not exist` } },
    },
  };
}

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const job = (user: string, id: string, extra: Row): Row => ({
  id,
  user_id: user,
  title: `Role ${id.slice(-2)}`,
  company: `Employer ${user === A ? "Alpha" : "Bravo"} ${id.slice(-2)}`,
  status: "new",
  help_reason: null,
  send_hold: null,
  submitted_at: null,
  applied_at: null,
  confirm_state: null,
  confirmed_at: null,
  updated_at: ago(1),
  url: `https://jobs.example.test/${id}`,
  apply_url: null,
  ...extra,
});
const jid = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;

/** Two people: A ready to start, B with nothing but a different set of postings. */
function world(): Store {
  return {
    profile: [
      {
        id: 1,
        user_id: A,
        full_name: "Synthetic Alpha",
        email: "alpha@example.test",
        phone: "(201) 555-1234",
        resume_text: "x".repeat(400),
        city: "Exampleton",
        state: "EX",
        autopilot: false,
        auto_reply: false,
        veteran_status: null,
        // The two U.S. questions START asks, answered (decision 4b).
        work_authorized: "Yes",
        needs_sponsorship: "No",
      },
      {
        id: 1,
        user_id: B,
        full_name: "Synthetic Bravo",
        email: "bravo@example.test",
        phone: "",
        resume_text: "",
        autopilot: true,
        auto_reply: true,
      },
    ],
    google_tokens: [
      {
        id: 1,
        user_id: A,
        refresh_token: "synthetic-refresh",
        email: "alpha@example.test",
        connected_at: ago(30),
      },
      {
        id: 1,
        user_id: B,
        refresh_token: "synthetic-refresh-b",
        email: "someone-else@example.test",
        connected_at: ago(30),
      },
    ],
    email_sync: [{ id: 1, user_id: A, last_run_at: ago(0.5) }],
    search_config: [
      {
        id: 1,
        user_id: A,
        titles: ["store associate"],
        remote_ok: false,
        employment_types: ["full_time"],
        radius_miles: 25,
        daily_cap: 300,
      },
      {
        id: 1,
        user_id: B,
        titles: [],
        remote_ok: false,
        employment_types: null,
        radius_miles: null,
        daily_cap: 50,
      },
    ],
    user_keys: [{ user_id: A, gemini_key: "sealed:synthetic" }],
    answers: [],
    // A has answered every statement in the review and both U.S. questions; B none.
    review_marks: [
      ...Object.keys(STATEMENT_LABELS).map((id) => ({
        user_id: A,
        item: `statement:${id}`,
        state: "confirmed",
        value: "Yes",
        at: ago(40),
      })),
      { user_id: A, item: "fact:work_authorized", state: "confirmed", value: "Yes", at: ago(40) },
      { user_id: A, item: "fact:needs_sponsorship", state: "confirmed", value: "No", at: ago(40) },
    ],
    jobs: [
      job(A, jid(1), { status: "applied", applied_at: ago(5) }),
      job(A, jid(2), {
        status: "applied",
        applied_at: ago(30),
        confirm_state: "confirmed",
        confirmed_at: ago(20),
      }),
      job(A, jid(3), {
        status: "needs_help",
        help_reason: "captcha",
        apply_url: "https://apply.example.test/3",
      }),
      job(A, jid(4), {
        status: "needs_help",
        help_reason: "unconfirmed",
        send_hold: "uncertain",
        submitted_at: ago(3),
      }),
      job(A, jid(5), { status: "interview", applied_at: ago(48) }),
      job(B, jid(11), { status: "applied", applied_at: ago(2) }),
      job(B, jid(12), { status: "needs_help", help_reason: "login" }),
      job(B, jid(13), { status: "offer", applied_at: ago(80) }),
      // An assessment the posting stopped on, with its invitation on file: shown once, from the invitation.
      job(B, jid(14), { status: "needs_help", help_reason: "assessment" }),
      // One with no invitation on file: shown from the posting.
      job(A, jid(6), {
        status: "needs_help",
        help_reason: "assessment",
        apply_url: "https://apply.example.test/6",
      }),
    ],
    emails: [
      {
        id: "e1",
        user_id: A,
        direction: "in",
        category: "action_needed",
        subject: "Please send your availability",
        reply_state: "draft",
        received_at: ago(2),
        job_id: jid(1),
      },
      {
        id: "e2",
        user_id: A,
        direction: "in",
        category: "interview",
        subject: "Interview for Role 05",
        reply_state: "none",
        received_at: ago(4),
        job_id: jid(5),
      },
      {
        id: "e11",
        user_id: B,
        direction: "in",
        category: "offer",
        subject: "Offer for Role 13",
        reply_state: "none",
        received_at: ago(1),
        job_id: jid(13),
      },
    ],
    assessments: [
      {
        id: "a11",
        user_id: B,
        status: "invited",
        due_at: null,
        due_text: "Dec 3",
        invited_at: ago(6),
        link: "https://assess.example.test/b",
        job_id: jid(14),
        provider: "synthetic",
      },
    ],
  };
}

describe("the journey, read with the person's own session", () => {
  it("each person sees their own six steps", async () => {
    const store = world();
    const a = await readJourney(sessionOf(store, A).db);
    expect(a.steps.map((s) => [s.n, s.key, s.done])).toEqual([
      [1, "account", true],
      [2, "resume", true],
      [3, "email", true],
      [4, "preferences", true],
      [5, "confirm", true],
      [6, "start", false],
    ]);
    expect(a.canStart).toBe(true);
    expect(a.steps.find((s) => s.current)?.key).toBe("start");

    const b = await readJourney(sessionOf(store, B, { [B]: "approved" }).db);
    expect(b.steps.filter((s) => !s.done).map((s) => s.key)).toEqual([
      "resume",
      "email",
      "preferences",
      "confirm",
    ]);
    // B's mailbox is not the address B's applications go out as.
    expect(b.steps.find((s) => s.key === "email")?.missing).toEqual([
      "the mailbox applications are sent as",
    ]);
    // No key of their own is asked for (zero technical configuration).
    expect(b.preconditions.find((p) => p.key === "aikey")).toBeUndefined();
    expect(b.canStart).toBe(false);
    // Nothing of A's is in B's answer.
    expect(JSON.stringify(b)).not.toMatch(/Alpha|alpha@/);
  });

  // Work authorization and sponsorship are START's own two questions now (decision 4b); two other defaults stand in here.
  it("a fact still at its default, never confirmed, holds step 5 (the review's own reading)", async () => {
    const store = world();
    Object.assign(
      store["profile"]!.find((p) => p["user_id"] === A)!,
      { can_background_check: "Yes" },
    );
    const a = await readJourney(sessionOf(store, A).db);
    expect(a.steps.find((s) => s.key === "confirm")).toMatchObject({
      done: false,
      current: true,
      to: "/review",
    });
    expect(a.canStart).toBe(false);
    store["review_marks"]!.push({
      user_id: A,
      item: "fact:can_background_check",
      state: "confirmed",
      value: "Yes",
      at: ago(1),
    });
    expect((await readJourney(sessionOf(store, A).db)).canStart).toBe(true);
    // B confirming the same fact confirms nothing of A's.
    Object.assign(
      store["profile"]!.find((p) => p["user_id"] === A)!,
      { willing_to_relocate: "No" },
    );
    store["review_marks"]!.push({
      user_id: B,
      item: "fact:willing_to_relocate",
      state: "confirmed",
      value: "No",
      at: ago(1),
    });
    expect((await readJourney(sessionOf(store, A).db)).canStart).toBe(false);
  });

  it("START waits for a home city and state unless remote only was chosen; somebody already running keeps running and is asked for it", async () => {
    const store = world();
    const me = store["profile"]!.find((p) => p["user_id"] === A)!;
    delete me["city"];
    delete me["state"];
    Object.assign(me, { home_city: "Exampleton" }); // a city with no state the geo code can place
    const refused = await setRunning(sessionOf(store, A).db, true);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.unmet.map((u) => u.why)).toEqual([expect.stringMatching(/home city and state \(or choose remote only\)/)]);
    expect(me["autopilot"]).toBe(false);
    // Remote ok, everybody's default, is not remote only.
    Object.assign(store["search_config"]!.find((c) => c["user_id"] === A)!, { remote_ok: true });
    expect((await readJourney(sessionOf(store, A).db)).canStart).toBe(false);
    Object.assign(store["search_config"]!.find((c) => c["user_id"] === A)!, { remote_only: true });
    expect((await readJourney(sessionOf(store, A).db)).canStart).toBe(true);
    // Running already, with no home and no remote-only choice: still running, asked to add it.
    Object.assign(store["search_config"]!.find((c) => c["user_id"] === A)!, { remote_only: false });
    Object.assign(me, { autopilot: true });
    const j = await readJourney(sessionOf(store, A).db);
    expect(j.running).toBe(true);
    expect(j.stillToAdd).toEqual([expect.stringMatching(/^Add your home city and state/)]);
    expect(me["autopilot"]).toBe(true);
    Object.assign(me, { home_city: "Exampleton, EX" });
    expect((await readJourney(sessionOf(store, A).db)).stillToAdd).toEqual([]);
  });

  it("START asks the two U.S. questions apart, takes nothing for an answer that is only the former default, and a running person keeps running and is asked once", async () => {
    const store = world();
    const me = store["profile"]!.find((p) => p["user_id"] === A)!;
    store["review_marks"] = store["review_marks"]!.filter((m) => !String(m["item"]).startsWith("fact:"));
    delete me["needs_sponsorship"];
    // work_authorized "Yes" with no confirmation is the column's former default: not the person's word.
    const refused = await setRunning(sessionOf(store, A).db, true);
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      const why = refused.unmet.map((u) => u.why).join(" | ");
      expect(why).toMatch(/Are you currently authorized to work in the United States\?/);
      expect(why).toMatch(/Will you now or in the future require employer sponsorship for employment authorization\?/);
    }
    store["review_marks"]!.push({ user_id: A, item: "fact:work_authorized", state: "confirmed", value: "Yes", at: ago(1) });
    const one = await readJourney(sessionOf(store, A).db);
    expect(one.canStart).toBe(false);
    expect(one.preconditions.find((p) => p.key === "confirm")?.why).not.toMatch(/authorized to work/);
    expect(one.preconditions.find((p) => p.key === "confirm")?.why).toMatch(/employer sponsorship/);
    // Already running, sponsorship never said: still running, asked once, nothing stopped.
    Object.assign(me, { autopilot: true });
    const running = await readJourney(sessionOf(store, A).db);
    expect(running.running).toBe(true);
    expect(running.stillToAdd).toEqual([expect.stringMatching(/^Answer two questions once/)]);
    Object.assign(me, { needs_sponsorship: "Yes" }); // set by the person in Settings: theirs
    expect((await readJourney(sessionOf(store, A).db)).stillToAdd).toEqual([]);
    expect(me["autopilot"]).toBe(true);
  });

  it("START is refused with the reasons until every precondition is met; STOP never is", async () => {
    const store = world();
    const b = sessionOf(store, B);
    const refused = await setRunning(b.db, true);
    expect(refused.ok).toBe(false);
    if (!refused.ok)
      expect(refused.unmet.map((u) => u.key)).toEqual([
        "resume",
        "email",
        "preferences",
        "confirm",
      ]);
    expect(b.writes).toEqual([]);

    const stopped = await setRunning(b.db, false);
    expect(stopped).toMatchObject({ ok: true, running: false });
    expect(store["profile"]!.find((p) => p["user_id"] === B)).toMatchObject({
      autopilot: false,
      auto_reply: false,
    });
    // A's switch is untouched by B's STOP.
    expect(store["profile"]!.find((p) => p["user_id"] === A)).toMatchObject({ autopilot: false });

    const a = sessionOf(store, A);
    let woke = 0;
    const started = await setRunning(a.db, true, async () => (woke++, true));
    expect(started).toMatchObject({ ok: true, running: true, backfill: "started" });
    expect(woke).toBe(1);
    // START pressed again while running: no second full reading is asked for.
    const again = await setRunning(a.db, true, async () => (woke++, true));
    expect(again).toMatchObject({ ok: true, running: true, backfill: "not started" });
    expect(woke).toBe(1);
    expect(store["profile"]!.find((p) => p["user_id"] === A)).toMatchObject({
      autopilot: true,
      auto_reply: true,
      daily_summary: true,
      notify_moments: true,
    });
    expect(store["profile"]!.find((p) => p["user_id"] === B)).toMatchObject({ autopilot: false });
    expect(a.writes.every((w) => w.table === "profile")).toBe(true);
  });

  it("STOP never says stopped when no row of the person's was written (apx/ux)", async () => {
    const store = world();
    const nobody = sessionOf(store, "33333333-3333-4333-8333-333333333333");
    const r = await setRunning(nobody.db, false);
    expect(r).toMatchObject({ ok: false, running: false });
    expect(r.said).toMatch(/could not be recorded/);
    expect(store["profile"]!.find((p) => p["user_id"] === A)).toMatchObject({ autopilot: false });
  });

  it("the activity feed is the person's own: sent, confirmed, and what needs them first", async () => {
    const store = world();
    const a = await readActivity(sessionOf(store, A).db, 14);
    expect(a.counts).toMatchObject({
      sent: 3,
      confirmed: 1,
      handoff: 1,
      uncertain: 1,
      interview: 1,
      message: 1,
      offer: 0,
      assessment: 1,
    });
    expect(a.items.find((i) => i.kind === "assessment")?.link).toBe("https://apply.example.test/6");
    // What needs the person comes first. (needsYou counts things, a question per question the page asks, since
    // asr/rec3's badge; the feed shows the questions as one item: the items that need them lead.)
    const leading = a.items.filter((i) => i.needsYou).length;
    // asr/rec4: the Questions badge is the Questions page's own count of unique questions (questionspage.server.ts).
    {
      const { questionsPage } = await import("./questionspage.server");
      const page = await questionsPage(sessionOf(store, A).db, { section: "A", limit: 1 });
      expect(a.counts.question).toBe(page.counts?.uniqueQuestions ?? 0);
    }
    expect(leading).toBeGreaterThan(0);
    expect(a.items.slice(0, leading).every((i) => i.needsYou)).toBe(true);
    expect(a.needsYou).toBeGreaterThanOrEqual(leading);
    expect(a.items.find((i) => i.kind === "handoff")?.link).toBe("https://apply.example.test/3");
    expect(a.items.find((i) => i.kind === "message")?.action).toMatch(/drafted/);
    // The interview is shown once, from its posting, not again from its email.
    expect(a.items.filter((i) => i.kind === "interview")).toHaveLength(1);
    expect(JSON.stringify(a)).not.toMatch(/Bravo|Role 1[123]|assess\.example/);

    const b = await readActivity(sessionOf(store, B).db, 14);
    expect(b.counts).toMatchObject({
      sent: 2,
      handoff: 1,
      offer: 1,
      assessment: 1,
      interview: 0,
      message: 0,
    });
    // One assessment, from its invitation, though its posting stopped on it too.
    expect(b.items.filter((i) => i.kind === "assessment").map((i) => i.link)).toEqual([
      "https://assess.example.test/b",
    ]);
    expect(JSON.stringify(b)).not.toMatch(/Alpha|Role 0\d|apply\.example\.test\/[36]/);
  });

  it("a hand-off done in the person's own browser is recorded only on their own waiting posting", async () => {
    const store = world();
    const b = sessionOf(store, B);
    // B names A's waiting posting: nothing of A's changes.
    expect(await recordHandled(b.db, jid(3), "applied")).toMatchObject({
      ok: false,
      state: "not_waiting",
    });
    expect(store["jobs"]!.find((j) => j["id"] === jid(3))).toMatchObject({
      status: "needs_help",
      help_reason: "captcha",
      submitted_at: null,
    });

    const a = sessionOf(store, A);
    // A held, uncertain posting is not a hand-off: only reconsiderPosting moves it.
    expect(await recordHandled(a.db, jid(4), "applied")).toMatchObject({ ok: false });
    expect(store["jobs"]!.find((j) => j["id"] === jid(4))).toMatchObject({
      status: "needs_help",
      send_hold: "uncertain",
    });

    expect(await recordHandled(a.db, jid(3), "applied")).toMatchObject({
      ok: true,
      state: "applied",
    });
    const done = store["jobs"]!.find((j) => j["id"] === jid(3))!;
    expect(done).toMatchObject({
      status: "applied",
      apply_mode: "by_hand",
      confirm_state: "pending",
      help_reason: null,
    });
    expect(done["submitted_at"]).toBeTruthy();
    // Once recorded, never recorded twice.
    expect(await recordHandled(a.db, jid(3), "applied")).toMatchObject({ ok: false });

    expect(await recordHandled(b.db, jid(12), "not_applying")).toMatchObject({
      ok: true,
      state: "not_applying",
    });
    expect(store["jobs"]!.find((j) => j["id"] === jid(12))).toMatchObject({ status: "skipped" });
  });

  it("a job board's posting on the Apply-yourself list takes \"I applied\" and \"Not applying\"", async () => {
    const store = world();
    store["jobs"]!.push(
      job(A, jid(7), { status: "needs_help", help_reason: "apply_yourself" }),
      job(A, jid(8), { status: "needs_help", help_reason: "apply_yourself" }),
      // Pressed before, or held: never a by-hand record, whatever its reason.
      job(A, jid(9), { status: "needs_help", help_reason: "apply_yourself", submitted_at: ago(2) }),
      job(A, jid(10), { status: "needs_help", help_reason: "apply_yourself", send_hold: "uncertain" }),
      // A question, an assessment, a fault: not the person's to mark as applied from here.
      job(A, jid(20), { status: "needs_help", help_reason: "incomplete" }),
      job(A, jid(21), { status: "needs_help", help_reason: "assessment" }),
      job(A, jid(22), { status: "queued" }),
    );
    const a = sessionOf(store, A);
    const b = sessionOf(store, B);
    expect(await recordHandled(b.db, jid(7), "applied")).toMatchObject({ ok: false });
    expect(await recordHandled(a.db, jid(7), "applied")).toMatchObject({ ok: true, state: "applied" });
    expect(store["jobs"]!.find((j) => j["id"] === jid(7))).toMatchObject({
      status: "applied",
      apply_mode: "by_hand",
      confirm_state: "pending",
      help_reason: null,
    });
    expect(await recordHandled(a.db, jid(8), "not_applying")).toMatchObject({
      ok: true,
      state: "not_applying",
    });
    const set = store["jobs"]!.find((j) => j["id"] === jid(8))!;
    expect(set).toMatchObject({ status: "skipped", help_reason: null });
    expect(set["apply_mode"] ?? null).toBeNull();
    expect(set["applied_at"]).toBeNull();
    for (const n of [9, 10, 20, 21, 22]) {
      const before = { ...store["jobs"]!.find((j) => j["id"] === jid(n))! };
      expect(await recordHandled(a.db, jid(n), "applied"), `posting ${n}`).toMatchObject({
        ok: false,
        state: "not_waiting",
      });
      expect(store["jobs"]!.find((j) => j["id"] === jid(n))).toEqual(before);
    }
  });

  it("an application the person made is recorded as theirs and never counted as one ApplyNow sent", async () => {
    const store = world();
    store["jobs"]!.push(
      job(A, jid(7), { status: "needs_help", help_reason: "apply_yourself" }),
      job(A, jid(8), { status: "needs_help", help_reason: "apply_yourself" }),
      // Found already with the employer when the engine opened it: not a send of that round.
      job(A, jid(9), { status: "applied", apply_mode: "found_applied", applied_at: ago(6) }),
    );
    const a = sessionOf(store, A);
    const before = await readActivity(a.db, 14);
    expect(before.counts).toMatchObject({ sent: 3, confirmed: 1 });
    expect(before).toMatchObject({
      byYou: { sent: 0, confirmed: 0 },
      alreadyThere: 1,
      applyYourself: 2,
    });
    // The list itself is optional work: it does not raise "needs you"; nor do hand-offs since 5 Dec 2026 (owner).
    expect(before.needsYou).toBe(
      before.counts.question +
        before.counts.uncertain +
        before.counts.message +
        before.counts.assessment +
        before.counts.interview +
        before.counts.offer,
    );

    // The captcha hand-off and one board posting, both applied to by the person.
    await recordHandled(a.db, jid(3), "applied");
    await recordHandled(a.db, jid(7), "applied");
    for (const n of [3, 7])
      expect(store["jobs"]!.find((j) => j["id"] === jid(n))).toMatchObject({
        status: "applied",
        apply_mode: "by_hand",
      });
    // The same press sent again (a retry after an answer lost offline), or
    // the other button pressed late: nothing changes, nothing counts twice.
    const was = { ...store["jobs"]!.find((j) => j["id"] === jid(7))! };
    const retried = await recordHandled(a.db, jid(7), "applied");
    const late = await recordHandled(a.db, jid(7), "not_applying");
    expect([retried.ok, late.ok]).toEqual([false, false]);
    expect(store["jobs"]!.find((j) => j["id"] === jid(7))).toEqual(was);
    const after = await readActivity(a.db, 14);
    // ApplyNow's own count has not moved; the person's two are theirs.
    expect(after.counts).toMatchObject({ sent: 3, confirmed: 1, handoff: 0 });
    expect(after).toMatchObject({
      byYou: { sent: 2, confirmed: 0 },
      alreadyThere: 1,
      applyYourself: 1,
    });
    const mine = after.items.filter((i) => i.by === "you");
    expect(mine.map((i) => i.title).sort()).toEqual([
      "Applied by you: Role 03",
      "Applied by you: Role 07",
    ]);
    expect(after.items.find((i) => i.by === "already")?.title).toBe(
      "Already with the employer: Role 09",
    );
    expect(after.items.filter((i) => i.kind === "sent" && i.by === "applynow")).toHaveLength(1);
    expect(after.items.some((i) => /^Applied: Role 0[37]$/.test(i.title))).toBe(false);

    // The employer's receipt for one the person sent is the person's confirmation.
    Object.assign(store["jobs"]!.find((j) => j["id"] === jid(7))!, {
      confirm_state: "confirmed",
      confirmed_at: ago(0.1),
    });
    const later = await readActivity(a.db, 14);
    expect(later.counts).toMatchObject({ sent: 3, confirmed: 1 });
    expect(later.byYou).toEqual({ sent: 2, confirmed: 1 });
    expect(later.items.find((i) => i.jobId === jid(7))).toMatchObject({
      kind: "confirmed",
      by: "you",
      title: "Confirmed by the employer: Role 07 (you applied)",
    });
  });

  it("interviews with a time settled are listed soonest first, each with its own posting, and only the person's own", async () => {
    const store = world();
    const at = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
    Object.assign(store["profile"]!.find((p) => p["user_id"] === A)!, {
      interview_holds: [
        { start: at(50), end: at(51), kind: "virtual", ref: jid(5), state: "booked" },
        { start: at(26), end: at(27), kind: "phone", ref: jid(1), state: "booked" },
        // Offered, not settled; and one already past: neither is an interview to go to.
        { start: at(30), end: at(31), kind: "phone", ref: jid(2), state: "offered" },
        { start: at(-5), end: at(-4), kind: "phone", ref: jid(2), state: "booked" },
        // Booked from a message linked to no posting.
        { start: at(80), end: at(81), kind: null, ref: "thread-xyz", state: "booked" },
      ],
    });
    Object.assign(store["profile"]!.find((p) => p["user_id"] === B)!, {
      interview_holds: [{ start: at(10), end: at(11), kind: "in_person", ref: jid(13), state: "booked" }],
    });
    const a = await readActivity(sessionOf(store, A).db, 14);
    expect(a.booked.map((b) => [b.jobId, b.title, b.employer, b.kind])).toEqual([
      [jid(1), "Role 01", "Employer Alpha 01", "phone"],
      [jid(5), "Role 05", "Employer Alpha 05", "virtual"],
      [null, null, null, null],
    ]);
    expect(a.booked[0]!.start < a.booked[1]!.start).toBe(true);
    const b = await readActivity(sessionOf(store, B).db, 14);
    expect(b.booked.map((x) => x.title)).toEqual(["Role 13"]);
    expect(JSON.stringify(b.booked)).not.toMatch(/Alpha/);
    // Nobody with nothing booked has an empty list, not an error.
    expect((await readActivity(sessionOf(world(), A).db, 14)).booked).toEqual([]);
  });

  it("takes no person from the caller and never reaches for the server's own key", () => {
    for (const f of ["journey.server.ts", "journey.functions.ts", "journey.ts"]) {
      const src = fs.readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
      expect(src, f).not.toMatch(/client\.server|supabaseAdmin|service_role|forUser\(/);
      expect(src, f).not.toMatch(/user_id\s*[:=]\s*(data|input|d)\b/);
    }
    const fns = fs.readFileSync(new URL("./journey.functions.ts", import.meta.url), "utf8");
    expect(fns.match(/createServerFn\(/g)?.length).toBe(
      fns.match(/\.middleware\(\[requireSupabaseAuth\]\)/g)?.length,
    );
  });
});

describe("the journey's rules", () => {
  const ready: JourneyFacts = {
    standing: "approved",
    profile: {
      exists: true,
      hasName: true,
      hasEmail: true,
      hasPhone: true,
      resumeChars: 500,
      hasResumeFile: true,
      hasPlace: true,
      workAuth: { authorized: "Yes", sponsorship: "No" },
      autopilot: false,
      autoReply: false,
    },
    mail: { connected: true, mismatch: false, lastReadAt: null, connectedAt: null },
    prefs: {
      exists: true,
      titles: 2,
      remoteOk: false,
      employmentTypes: null,
      radiusMiles: 25,
      dailyCap: 300,
    },
    review: {
      ready: true,
      factsToConfirm: 0,
      conflicting: 0,
      questionsWaiting: 3,
      postingsWaiting: 4,
    },
    ownKey: true,
    mustHaveOwnKey: true,
  };
  it("questions parked on postings do not hold START; facts said on the person's behalf do", () => {
    expect(canStart(startPreconditions(ready))).toBe(true);
    const facts = { ...ready, review: { ...ready.review, factsToConfirm: 2, conflicting: 1 } };
    const pre = startPreconditions(facts);
    expect(canStart(pre)).toBe(false);
    expect(pre.find((p) => p.key === "confirm")?.why).toMatch(/2 facts .*1 contradicting/);
  });
  it("a pending sign-up or a mailbox not the sending address each hold START", () => {
    for (const f of [
      { ...ready, standing: "pending" as const },
      { ...ready, mail: { ...ready.mail, mismatch: true } },
      { ...ready, profile: { ...ready.profile, resumeChars: 150 } },
      { ...ready, prefs: { ...ready.prefs, titles: 0 } },
    ])
      expect(canStart(startPreconditions(f))).toBe(false);
  });
  it("START without a personal key: no key of their own never holds START, for anyone", () => {
    for (const f of [
      { ...ready, ownKey: false },
      { ...ready, ownKey: undefined },
      { ...ready, ownKey: false, mustHaveOwnKey: true },
      { ...ready, standing: "approved" as const, ownKey: false, mustHaveOwnKey: true },
    ]) {
      const pre = startPreconditions(f);
      expect(canStart(pre)).toBe(true);
      expect(pre.map((p) => p.key)).not.toContain("aikey");
    }
  });
  it("only an explicit choice of remote work only stands in for a home place; remote ok (everybody's default) does not", () => {
    const f = { ...ready, profile: { ...ready.profile, hasPlace: false } };
    const prefsDone = (x: JourneyFacts) => journeySteps(x).find((s) => s.key === "preferences")?.done;
    expect(prefsDone(f)).toBe(false);
    expect(prefsDone({ ...f, prefs: { ...f.prefs, remoteOk: true } })).toBe(false);
    expect(canStart(startPreconditions({ ...f, prefs: { ...f.prefs, remoteOk: true } }))).toBe(false);
    expect(startPreconditions(f).find((p) => p.key === "preferences")?.why).toMatch(/home city and state \(or choose remote only\)/);
    expect(prefsDone({ ...f, prefs: { ...f.prefs, remoteOk: true, remoteOnly: true } })).toBe(true);
    expect(canStart(startPreconditions({ ...f, prefs: { ...f.prefs, remoteOnly: true } }))).toBe(true);
  });
  it("a home the geo code can place is a city (or a geocoded point) with its state", () => {
    expect(placeOnFile({ home_city: "Edison, NJ" })).toBe(true);
    expect(placeOnFile({ home_city: "Edison", home_state: "NJ" })).toBe(true);
    expect(placeOnFile({ city: "Edison", state: "NJ" })).toBe(true);
    expect(placeOnFile({ home_lat: 40.52, home_lon: -74.41, home_state: "NJ" })).toBe(true);
    expect(placeOnFile({ home_city: "Edison" })).toBe(false);
    expect(placeOnFile({ state: "NJ" })).toBe(false);
    expect(placeOnFile({ home_lat: null, home_lon: null, home_state: "NJ" })).toBe(false);
    expect(placeOnFile({})).toBe(false);
    expect(placeOnFile(null)).toBe(false);
  });
  it("somebody already running without a home keeps running and is asked for it; nobody else is", () => {
    const running = { ...ready, profile: { ...ready.profile, hasPlace: false, autopilot: true } };
    expect(journeySteps(running).find((s) => s.key === "start")?.done).toBe(true);
    expect(stillToAdd(running)).toEqual([expect.stringMatching(/^Add your home city and state/)]);
    expect(stillToAdd({ ...running, prefs: { ...running.prefs, remoteOnly: true } })).toEqual([]);
    expect(stillToAdd({ ...running, profile: { ...running.profile, hasPlace: true } })).toEqual([]);
    expect(stillToAdd({ ...running, profile: { ...running.profile, autopilot: false } })).toEqual([]);
  });
  it("a link offered in the feed is the posting's own web address, never anything else", () => {
    const feed = buildFeed({
      jobs: [
        {
          id: "j1",
          title: "A",
          company: "E",
          status: "needs_help",
          help_reason: "captcha",
          applied_at: null,
          confirm_state: null,
          confirmed_at: null,
          updated_at: null,
          url: "javascript:alert(1)",
          apply_url: null,
        },
      ],
      emails: [],
      assessments: [
        {
          id: "a",
          status: "invited",
          due_at: null,
          due_text: null,
          invited_at: null,
          link: "data:text/html,x",
          job_id: null,
          provider: null,
        },
      ],
      questions: { waiting: 0, postings: 0 },
      since: ago(24),
    });
    expect(feed.items.find((i) => i.kind === "handoff")?.link).toBeNull();
    expect(feed.items.find((i) => i.kind === "assessment")?.link).toBe("/inbox");
  });
});

/** Top-level comma split that respects brackets. */
function pgSplit(expr: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of expr) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function pgTerm(term: string, r: any): boolean {
  if (term.startsWith("and(")) return pgSplit(term.slice(4, -1)).every((t) => pgTerm(t, r));
  if (term.startsWith("or(")) return pgSplit(term.slice(3, -1)).some((t) => pgTerm(t, r));
  const [c = "", ...rest] = term.split(".");
  let negate = false;
  if (rest[0] === "not") {
    negate = true;
    rest.shift();
  }
  const op = rest.shift();
  const v = rest.join(".");
  const x = r[c];
  let hit = false;
  if (op === "like")
    hit = new RegExp(`^${v.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`).test(String(x ?? ""));
  else if (op === "eq") hit = String(x ?? "") === v;
  else if (op === "neq") hit = String(x ?? "") !== v;
  else if (op === "in") hit = v.replace(/^\(|\)$/g, "").split(",").includes(String(x ?? ""));
  else if (op === "is") hit = v === "null" ? x == null : String(x) === v;
  return negate ? !hit : hit;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function pgOr(expr: string, r: any): boolean {
  return pgSplit(expr).some((t) => pgTerm(t, r));
}
