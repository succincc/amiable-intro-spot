import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { catalogueAccess, keeperCandidates, keeperId, keptCatalogue } from "./catalogueread.server";

const OWNER = "00000000-0000-4000-8000-000000000001";

/** A stand-in client that records every call and answers from `answers` by table. */
function fake(answers: Record<string, unknown> = {}, rpcs: Record<string, { data?: unknown; error?: unknown }> = {}) {
  const calls: string[] = [];
  const builder = (table: string) => {
    const b: Record<string, unknown> = {};
    const chain = (name: string) => (...args: unknown[]) => { calls.push(`${table}.${name}(${args.map((a) => JSON.stringify(a)).join(",")})`); return b; };
    for (const m of ["select", "eq", "limit", "order", "or", "ilike", "filter"]) b[m] = chain(m);
    b["maybeSingle"] = async () => { calls.push(`${table}.maybeSingle()`); return { data: answers[table] ?? null, error: null }; };
    return b;
  };
  return {
    calls,
    from: (t: string) => { calls.push(`from(${t})`); return builder(t); },
    rpc: async (name: string) => { calls.push(`rpc(${name})`); return rpcs[name] ?? { data: null, error: { message: "no" } }; },
  };
}

describe("the shared catalogue, the same read for every active member (catalogueread.server.ts)", () => {
  it("the owner and an active member may read it; anyone else may not; a failed check is a no", async () => {
    expect(await catalogueAccess(fake({}, { is_app_owner: { data: true } }))).toEqual({ owner: true, member: true });
    expect(await catalogueAccess(fake({}, { is_app_owner: { data: false }, is_active_member: { data: true } }))).toEqual({ owner: false, member: true });
    expect(await catalogueAccess(fake({}, { is_app_owner: { data: false }, is_active_member: { data: false } }))).toEqual({ owner: false, member: false });
    expect(await catalogueAccess(fake({}, { is_app_owner: { error: { message: "x" } }, is_active_member: { error: { message: "x" } } }))).toEqual({ owner: false, member: false });
  });

  it("the keeper is the owner's id from app_owner, and only a well-formed id", async () => {
    expect(await keeperId(fake({ app_owner: { user_id: OWNER } }))).toBe(OWNER);
    expect(await keeperId(fake({ app_owner: { user_id: "1 or 1=1" } }))).toBeNull();
    expect(await keeperId(fake({}))).toBeNull();
  });

  it("a member gets the catalogue part of the keeper's summary only: the owner's own counts are never fetched", async () => {
    const admin = fake({ panel_summary: { catalogue: { candidates: { total: 12 } } } });
    expect(await keptCatalogue(admin, OWNER)).toEqual({ candidates: { total: 12 } });
    expect(admin.calls).toEqual(["from(panel_summary)", 'panel_summary.select("catalogue:body->catalogue")', `panel_summary.eq("user_id","${OWNER}")`, "panel_summary.maybeSingle()"]);
    expect(admin.calls.join(" ")).not.toMatch(/mine|select\("body/);
    expect(await keptCatalogue(fake({ panel_summary: { catalogue: [1] } }), OWNER)).toBeNull();
    expect(await keptCatalogue(fake({}), OWNER)).toBeNull();
  });

  it("candidate rows are always pinned to the keeper: never another person's rows", () => {
    const admin = fake();
    keeperCandidates(admin, OWNER, "id,name,status,note,ats,checked_at", { count: "exact" });
    expect(admin.calls).toEqual(["from(company_candidates)", 'company_candidates.select("id,name,status,note,ats,checked_at",{"count":"exact"})', `company_candidates.eq("user_id","${OWNER}")`]);
  });

  it("the panel's functions use it: the member's list through the pinned query, the catalogue to the owner and members alike", () => {
    const src = readFileSync(new URL("./companies.functions.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/Only the owner can see this list/);
    expect(src).toMatch(/keeperCandidates\(admin, keeper, cols/);
    expect(src).toMatch(/if \(!access\.member\) return \{ ok: false/);
    expect(src).toMatch(/shapeSummary\(body, kept\.data\.as_of \?\? null, access\.member\)/);
    // No other table of a person is read with the service client here.
    const adminReads = [...src.matchAll(/supabaseAdmin[^;]*;/g)].map((m) => m[0]);
    expect(adminReads.every((r) => !/from\("(jobs|profile|answers|search_config|companies)"\)/.test(r))).toBe(true);
  });
});
