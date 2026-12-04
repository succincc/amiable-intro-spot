/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";
import { claimReserved, dueCallbacks, log, read, reserve, settle } from "./commactions.server";
import { checkEmployerRestrictions, isCallSuppressed, isVerifiedEmployerEmail } from "./representative.server";

// A store with the migration's rules: unique (job_id, kind, key), identity id, conditional update.
function store(opts: { fail?: boolean } = {}) {
  const rows: any[] = [];
  const from = () => {
    const filters: Array<(r: any) => boolean> = [];
    let op: "select" | "insert" | "update" = "select";
    let payload: any = null;
    const run = () => {
      if (opts.fail) return { data: null, error: { code: "PGRST000", message: "unavailable" } };
      if (op === "insert") {
        if (rows.some((r) => r.job_id === payload.job_id && r.kind === payload.kind && r.key === (payload.key ?? ""))) {
          return { data: null, error: { code: "23505" } };
        }
        const row = { id: rows.length + 1, key: "", state: "done", detail: {}, due_at: null, ...payload };
        rows.push(row);
        return { data: row, error: null };
      }
      const hit = rows.filter((r) => filters.every((f) => f(r)));
      if (op === "update") {
        hit.forEach((r) => Object.assign(r, payload));
        return { data: hit.map((r) => ({ id: r.id })), error: null };
      }
      return { data: hit.map((r) => ({ ...r })), error: null };
    };
    const q: any = {
      insert: (p: any) => ((op = "insert"), (payload = p), q),
      update: (p: any) => ((op = "update"), (payload = p), q),
      select: () => q,
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
      lte: (c: string, v: string) => (filters.push((r) => r[c] != null && r[c] <= v), q),
      order: () => q,
      limit: () => q,
      maybeSingle: async () => run(),
      then: (ok: any, bad: any) => Promise.resolve(run()).then(ok, bad),
    };
    return q;
  };
  return { from, rows };
}

describe("the communication record (communication_actions)", () => {
  it("reserves an action once: a second reservation of the same job, kind and key is refused", async () => {
    const db = store();
    const a = await reserve(db, "job-1", "referral_followup", "Recruiter@Acme.com");
    const b = await reserve(db, "job-1", "referral_followup", "recruiter@acme.com");
    expect(a.ok).toBe(true);
    expect(b).toEqual({ ok: false, reason: "taken" });
    expect((await reserve(db, "job-2", "referral_followup", "recruiter@acme.com")).ok).toBe(true);
  });

  it("an unreadable or unwritable record is never read as 'nothing happened'", async () => {
    const db = store({ fail: true });
    expect(await read(db, "job-1")).toBeNull();
    expect(await reserve(db, "job-1", "callback", "")).toEqual({ ok: false, reason: "error" });
  });

  it("a due callback is claimed exactly once, however many workers look", async () => {
    const db = store();
    const r = await reserve(db, "job-9", "callback", "", {}, "2026-12-04T10:00:00.000Z");
    expect(r.ok).toBe(true);
    const due = await dueCallbacks(db, new Date("2026-12-04T11:00:00Z"));
    expect(due.map((d: any) => d.id)).toEqual([(r as any).id]);
    expect(await claimReserved(db, (r as any).id)).toBe(true);
    expect(await claimReserved(db, (r as any).id)).toBe(false);
    expect(await dueCallbacks(db, new Date("2026-12-04T12:00:00Z"))).toEqual([]);
  });

  it("a callback not yet due is not returned", async () => {
    const db = store();
    await reserve(db, "job-9", "callback", "", {}, "2026-12-05T10:00:00.000Z");
    expect(await dueCallbacks(db, new Date("2026-12-04T11:00:00Z"))).toEqual([]);
  });

  it("settles an outcome, and logs events that reserve nothing", async () => {
    const db = store();
    const r = await reserve(db, "job-1", "referral_followup", "x@acme.com");
    expect(await settle(db, (r as any).id, "uncertain")).toBe(true);
    await log(db, "job-1", "call_completed", { outcome: "voicemail" });
    await log(db, "job-1", "call_completed", { outcome: "answered" });
    const rows = (await read(db, "job-1"))!;
    expect(rows.map((x) => [x.kind, x.state])).toEqual([["referral_followup", "uncertain"], ["call_completed", "done"], ["call_completed", "done"]]);
  });

  it("refuses kinds that are not a plain name", async () => {
    expect(await reserve(store(), "job-1", "DROP TABLE", "")).toEqual({ ok: false, reason: "error" });
  });
});

describe("call restrictions fail closed", () => {
  it("restrictions that cannot be read suppress the call", async () => {
    const broken = { from: () => { throw new Error("down"); } };
    const r = await checkEmployerRestrictions(broken, "+17325550100", "Acme");
    expect(r.unknown).toBe(true);
    expect(isCallSuppressed(r)).toBe(true);
  });
  it("readable and clean restrictions allow the call", async () => {
    const q: any = { select: () => q, not: () => q, or: () => q, then: (ok: any) => Promise.resolve({ data: [], error: null }).then(ok) };
    const r = await checkEmployerRestrictions({ from: () => q }, "+17325550100", "Acme");
    expect(isCallSuppressed(r)).toBe(false);
  });
});

describe("an autonomous follow-up goes only to an address the record proves is the employer's", () => {
  it("a site on record (careers site or the employer's own mail) is evidence; a name likeness or free mail is not", () => {
    expect(isVerifiedEmployerEmail("jane@acme.com", "Acme", ["https://careers.acme.com/jobs/1"])).toBe(true);
    expect(isVerifiedEmployerEmail("jane@acme.com", "Acme", ["recruiting@acme.com"])).toBe(true);
    expect(isVerifiedEmployerEmail("jane@acme.com", "Acme", [])).toBe(false);
    expect(isVerifiedEmployerEmail("jane@acmecareers-jobs.com", "Acme", ["https://careers.acme.com"])).toBe(false);
    expect(isVerifiedEmployerEmail("jane@gmail.com", "Acme", ["gmail.com"])).toBe(false);
  });
});
