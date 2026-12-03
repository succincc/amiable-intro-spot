import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  PAGE_SIZE,
  afterFilter,
  classOf,
  cursorOf,
  filterOf,
  isMissing,
  pageOf,
  searchOf,
  shapeSummary,
  statusOf,
  type CompanySummary,
  type Cursor,
  type Json,
} from "@/lib/companylist";
import {
  catalogueAccess,
  keeperCandidates,
  keeperId,
  keptCatalogue,
} from "@/lib/catalogueread.server";

// ============================================================================
// companies.functions.ts: the Companies panel's numbers and lists without the
// database's 1,000-row cut (fc/dbeff, Workstream 22; companylist.ts).
//
//   getCompanySummary    one row (panel_summary, kept by the engine's
//                        catsummary.mjs with the measure round), each figure
//                        with its source and time; the shared catalogue for
//                        the owner and every active member (apx/perf,
//                        catalogueread.server.ts). Until that row exists: exact counts,
//                        a handful of HEAD queries, said to be live.
//   listCompanies        the person's own employer list, 50 a page by name,
//                        with a name search and a filter; the total on the
//                        first page.
//   listFailedEmployers  the catalogue's failed (or pending) candidates (the
//                        owner's and every active member's same read), 50 a
//                        page by name, with a name search and, where the
//                        structured failure class is stored, a class filter.
//
// Every query runs as the signed-in person (row-level security): a member
// sees only their own companies and counts.
// ============================================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = any;

async function exact(q: Sb): Promise<number | null> {
  const { count, error } = await q;
  return error ? null : (count ?? null);
}

export const getCompanySummary = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CompanySummary> => {
    const sb = context.supabase as Sb;
    // apx/perf: the catalogue for the owner and every active member alike; a member's comes from the keeper's (catalogueread.server.ts).
    const access = await catalogueAccess(sb);
    const owner = access.owner;
    const shared = async (): Promise<{ [k: string]: Json } | null> => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const keeper = await keeperId(supabaseAdmin);
      return keeper
        ? ((await keptCatalogue(supabaseAdmin, keeper)) as { [k: string]: Json } | null)
        : null;
    };
    const kept = await sb.from("panel_summary").select("body,as_of").maybeSingle();
    if (!kept.error && kept.data?.body?.mine) {
      const body = { ...kept.data.body };
      if (!owner && access.member && !body.catalogue) body.catalogue = await shared();
      return { ...shapeSummary(body, kept.data.as_of ?? null, access.member), owner };
    }
    // Not kept yet (or the table is not on this database): counted now, exactly, without reading rows.
    const head = (t: string) => sb.from(t).select("id", { count: "exact", head: true });
    const asOf = new Date().toISOString();
    // asr/life performance: the six counts at once (they were six round trips one after another).
    const [
      employer_records,
      monitored,
      hiring,
      with_errors,
      eligible_vacancies,
      applications_submitted,
    ] = await Promise.all([
      exact(head("companies")),
      exact(head("companies").eq("enabled", true)),
      exact(head("companies").eq("enabled", true).gt("job_count", 0)),
      exact(head("companies").not("last_error", "is", null)),
      exact(head("jobs").eq("status", "queued").is("submitted_at", null)),
      exact(
        head("jobs")
          .not("submitted_at", "is", null)
          .or("apply_mode.is.null,apply_mode.not.in.(by_hand,found_applied)"),
      ),
    ]);
    const mine = {
      source: "production measurement (live count)",
      as_of: asOf,
      employer_records,
      monitored,
      hiring,
      with_errors,
      eligible_vacancies,
      applications_submitted,
    };
    let catalogue: { [k: string]: Json } | null = null;
    if (owner) {
      const { data: stats } = await sb
        .from("v_candidate_stats")
        .select("total,pending,resolved,failed,skipped")
        .maybeSingle();
      catalogue = {
        cold: null,
        candidates: {
          source: "production measurement (live count)",
          ...(stats ?? {}),
          verified_careers_pages: await exact(head("company_candidates").eq("status", "ok")),
        },
        failed_by_class: null,
      };
    }
    if (!owner && access.member) catalogue = await shared();
    return { ...shapeSummary({ mine, catalogue }, asOf, access.member, "live"), owner };
  });

export type CompanyRow = {
  id: string;
  name: string;
  ats: string;
  token: string;
  enabled: boolean | null;
  last_pulled: string | null;
  job_count: number | null;
  careers_url: string | null;
  last_error: string | null;
  site: string | null;
  pod: string | null;
};

export const listCompanies = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { q?: string; filter?: string; after?: Cursor | null }) => ({
    q: searchOf(d?.q),
    filter: filterOf(d?.filter),
    after: cursorOf(d?.after),
  }))
  .handler(
    async ({
      context,
      data,
    }): Promise<{
      ok: boolean;
      rows: CompanyRow[];
      next: Cursor | null;
      total: number | null;
      message?: string;
    }> => {
      const sb = context.supabase as Sb;
      const first = !data.after;
      let q = sb
        .from("companies")
        .select(
          "id,name,ats,token,enabled,last_pulled,job_count,careers_url,last_error,site,pod",
          first ? { count: "exact" } : undefined,
        );
      if (data.q) q = q.ilike("name", `%${data.q}%`);
      if (data.filter === "monitored") q = q.eq("enabled", true);
      if (data.filter === "hiring") q = q.eq("enabled", true).gt("job_count", 0);
      if (data.filter === "paused") q = q.eq("enabled", false);
      if (data.filter === "errors") q = q.not("last_error", "is", null);
      if (data.after) q = q.or(afterFilter(data.after));
      const {
        data: rows,
        error,
        count,
      } = await q
        .order("name", { ascending: true })
        .order("id", { ascending: true })
        .limit(PAGE_SIZE + 1);
      if (error)
        return {
          ok: false,
          rows: [],
          next: null,
          total: null,
          message: "The list could not be read.",
        };
      const page = pageOf<CompanyRow>(rows);
      return { ok: true, ...page, total: first ? (count ?? null) : null };
    },
  );

export type CandidateRow = {
  id: string;
  name: string;
  status: string;
  note: string | null;
  ats: string | null;
  checked_at: string | null;
  failure_class: string | null;
};

export const listFailedEmployers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: { q?: string; status?: string; failureClass?: string | null; after?: Cursor | null }) => ({
      q: searchOf(d?.q),
      status: statusOf(d?.status),
      failureClass: classOf(d?.failureClass),
      after: cursorOf(d?.after),
    }),
  )
  .handler(
    async ({
      context,
      data,
    }): Promise<{
      ok: boolean;
      rows: CandidateRow[];
      next: Cursor | null;
      total: number | null;
      classFilter: "applied" | "none" | "unavailable";
      message?: string;
    }> => {
      const sb = context.supabase as Sb;
      // apx/perf: the owner reads as before; an active member reads the same catalogue rows, pinned to the keeper (catalogueread.server.ts).
      const access = await catalogueAccess(sb);
      if (!access.member)
        return {
          ok: false,
          rows: [],
          next: null,
          total: null,
          classFilter: "none",
          message: "Only an active member can see this list.",
        };
      let keeper: string | null = null;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let admin: any = null;
      if (!access.owner) {
        ({ supabaseAdmin: admin } = await import("@/integrations/supabase/client.server"));
        keeper = await keeperId(admin);
        if (!keeper)
          return {
            ok: false,
            rows: [],
            next: null,
            total: null,
            classFilter: "none",
            message: "The list could not be read.",
          };
      }
      const first = !data.after;
      const run = async (withClass: boolean) => {
        const cols = `id,name,status,note,ats,checked_at${withClass ? ",failure_class:discovery->fail->>cls" : ""}`;
        let q = (
          access.owner || !keeper
            ? sb.from("company_candidates").select(cols, first ? { count: "exact" } : undefined)
            : keeperCandidates(admin, keeper, cols, first ? { count: "exact" } : undefined)
        ).eq("status", data.status);
        if (data.q) q = q.ilike("name", `%${data.q}%`);
        if (withClass && data.failureClass)
          q = q.filter("discovery->fail->>cls", "eq", data.failureClass);
        if (data.after) q = q.or(afterFilter(data.after));
        return q
          .order("name", { ascending: true })
          .order("id", { ascending: true })
          .limit(PAGE_SIZE + 1);
      };
      // The structured class (fc/cov, company_candidates.discovery) where this database has it.
      let res = await run(true);
      let classFilter: "applied" | "none" | "unavailable" = data.failureClass ? "applied" : "none";
      if (res.error && isMissing(res.error)) {
        res = await run(false);
        if (data.failureClass) classFilter = "unavailable";
      }
      if (res.error)
        return {
          ok: false,
          rows: [],
          next: null,
          total: null,
          classFilter,
          message: "The list could not be read.",
        };
      const page = pageOf<CandidateRow>(
        (res.data ?? []).map((r: CandidateRow) => ({
          ...r,
          failure_class: r.failure_class ?? null,
        })),
      );
      return { ok: true, ...page, total: first ? (res.count ?? null) : null, classFilter };
    },
  );
